import jsQR from 'jsqr'
import { type PageCode, parsePageCode } from '../sheet/code'
import { brackets } from '../sheet/layout'
import { A4, QR_SPOTS } from '../sheet/metrics'
import type { Rect, SheetTemplate } from '../sheet/types'
import { apply, center, distance, fitHomography, type Homography, nearest, type Point, round } from './geometry'
import { type Cv, findBlobs, findPartialPoses, findPoses, flatten, type Keep, looksLikeScan, type Mat, mismatch, type Pose, WHITE } from './locate'
import type { ChoiceIssue, ChoiceReading, FailureCode, Pixels, PageReading, ScoreReading } from './types'

/** 矫正后图像的分辨率，约 203 DPI */
export const PX_PER_MM = 8

/** 判定阈值。墨量为 0（纸面）到 1（与定位块一样黑），已减去印刷字母的底墨 */
export const RULES = {
  /** 已涂：墨量不低于此值，且不低于本题最深选项的一半 */
  marked: 0.28,
  markedRatio: 0.5,
  /** 可疑：未到已涂，但墨量高于此值且不低于最深选项的三成，例如没擦干净或只画了勾 */
  doubtful: 0.1,
  doubtfulRatio: 0.3,
  /** 多选题里淡的一笔可能是真选了，放严到两成 */
  doubtfulRatioMany: 0.2,
  /** 红色程度（R 比 G、B 中较大者高出多少）的门槛：噪声的倍数，以及上下限 */
  redNoise: 6,
  redMin: 16,
  redMax: 60,
  /** 红线至少纵贯打分条的比例 */
  strokeSpan: 0.6,
  /** 低于上面比例但超过此比例的红色痕迹算可疑 */
  partialSpan: 0.3,
  /** 单根红线的最大横向粗细，mm；更粗视为涂抹或重叠 */
  strokeWidth: 2.2,
  /** 红线中点离格线小于此距离（mm）时不自动判分 */
  borderGap: 0.5,
  /** 红线在同一格内的最小比例 */
  insideShare: 0.7,
  /** 定位残差上限，mm */
  residual: 2,
  /** 印刷边缘的模糊宽度上限，mm；扫描件没有失焦和手抖，边缘发糊只因分辨率低，放宽一些 */
  blur: { photo: 1, scan: 1.8 },
  /** 最低分辨率，像素/mm（约 100 DPI）；只约束照片 */
  minScale: 4,
  /** 印刷线条淡于全页中位数的这个比例，视为被反光或异物盖住 */
  washed: 0.4,
  /** 作答区里过曝亮斑达到此面积（mm²）即视为反光 */
  glareArea: 300,
} as const

export type Outcome =
  | { ok: true; code: PageCode; reading: PageReading; view: Pixels | null }
  | { ok: false; failure: FailureCode; code: PageCode | null; kind: 'scan' | 'photo'; detail?: string }

export interface Options {
  /** 二维码读不出时由人指定是哪一份的哪一页 */
  code?: PageCode
  /** 当场拍的照片，一律按照片的要求检查 */
  photo?: boolean
  /** 是否返回矫正后的图像，默认返回 */
  view?: boolean
}

/** 识别一页。照片达不到要求时返回失败原因，不勉强给结果 */
export function recognizePage(cv: Cv, image: Pixels, findTemplate: (cardId: string) => SheetTemplate | undefined, options: Options = {}): Outcome {
  const mats: { delete(): void }[] = []
  const keep: Keep = (m) => (mats.push(m), m)
  let kind: 'scan' | 'photo' = 'photo'
  const fail = (failure: FailureCode, code: PageCode | null = null, detail?: string): Outcome => ({ ok: false, failure, code, kind, detail })
  try {
    const rgb = keep(new cv.Mat())
    cv.cvtColor(keep(cv.matFromImageData(image as unknown as ImageData)), rgb, cv.COLOR_RGBA2RGB)
    const flat = flatten(cv, keep, rgb)
    const gray = keep(new cv.Mat())
    cv.cvtColor(flat, gray, cv.COLOR_RGB2GRAY)

    // 1. 四角
    const longEdge = Math.max(image.width, image.height)
    const blobs = findBlobs(cv, keep, gray)
    const read = (poses: Pose[]) => {
      for (const pose of poses) {
        const code = readPageCode(cv, keep, gray, pose.h)
        if (code) return { pose, code }
      }
      return null
    }
    const whole = findPoses(blobs, longEdge)
    let hit = read(whole)
    if (!hit && !whole.length) {
      const partial = findPartialPoses(blobs, longEdge)
      const seen = read(partial)
      const pose = seen?.pose ?? partial[0]
      if (!pose) return fail('no-locator')
      kind = !options.photo && looksLikeScan(pose.h, image.width, image.height) ? 'scan' : 'photo'
      // 照片缺角一律重拍；扫描件缺一个角仍有足够的定位点
      if (kind === 'photo') return seen ? fail('missing-corner', null, `缺${pose.missing[0]}`) : fail('no-locator')
      hit = seen
      if (!hit) whole.push(pose)
    }
    const pose = hit?.pose ?? whole[0]
    kind = !options.photo && looksLikeScan(pose.h, image.width, image.height) ? 'scan' : 'photo'
    const scaleOf = (h: Homography) => {
      const { w, h: ph } = A4.paper
      return Math.min(...[[0, 0], [w - 10, 0], [0, ph - 10], [w - 10, ph - 10]].map(([x, y]) => Math.min(distance(apply(h, { x, y }), apply(h, { x: x + 10, y })), distance(apply(h, { x, y }), apply(h, { x, y: y + 10 }))) / 10))
    }
    if (kind === 'photo' && scaleOf(pose.h) < RULES.minScale) return fail('low-resolution')

    const code = options.code ?? hit?.code
    if (!code) return measureBlur(cv, keep, gray, pose) > RULES.blur[kind] ? fail('blurred') : fail('no-qr')
    const template = findTemplate(code.cardId)
    const page = template?.pages.find((p) => p.no === code.page)
    if (!template || !page) return fail('unknown-card', code)
    const front = page.no === 1
    const barred = template.subjective.flatMap((q) => (q.bar && q.page === page.no ? [{ no: q.no, bar: q.bar }] : []))

    // 2. 用打分条两侧或页面左侧的小块再校正一次
    const pairs = [...pose.pairs]
    for (const m of [...page.markers, ...barred.flatMap((q) => q.bar.markers)]) {
      const c = center(m)
      const near = nearest(blobs.filter((b) => mismatch(b, m, pose.h, 0.35) !== null), apply(pose.h, c), 6 * scaleOf(pose.h))
      if (near) pairs.push([c, near])
    }
    const h = pairs.length > pose.pairs.length ? (fitHomography(pairs) ?? pose.h) : pose.h
    const scale = scaleOf(h)
    const residual = Math.max(...pairs.map(([t, p]) => distance(apply(h, t), p))) / scale
    if (residual > RULES.residual) return fail('distorted', code)

    // 3. 模糊
    const blur = measureBlur(cv, keep, gray, pose)
    if (blur > RULES.blur[kind]) return fail('blurred', code)

    // 4. 矫正透视
    const area = { x: 0, y: 0, ...template.paper }
    const warped = keep(warp(cv, keep, flat, h, area, PX_PER_MM))
    const pageGray = keep(new cv.Mat())
    cv.cvtColor(warped, pageGray, cv.COLOR_RGB2GRAY)
    // 以定位块为“纯黑”参照，低对比度也能用同一套阈值；取中位数，缺一个角不受影响
    const blacks = page.locators.map((r) => meanGray(pageGray, r, 0.6)).sort((a, b) => a - b)
    const contrast = WHITE - (blacks[1] + blacks[2]) / 2
    const ink = (r: Rect, d: Point) => (WHITE - meanGray(pageGray, { ...r, x: r.x + d.x, y: r.y + d.y }, 0.35)) / contrast

    // 5. 各区域按印刷线条对齐，抵消镜头畸变和纸张起伏；线条看不见说明有反光或遮挡
    const examLines = (front ? template.examNo.digits : []).map((d) => {
      const bottom = Math.max(...d.options.map((o) => o.y + o.h))
      const { x, y, w, h: wh } = d.write
      return [...outline(d.write), seg(x, y + wh, x, bottom), seg(x + w, y + wh, x + w, bottom)]
    })
    const exam = align(pageGray, examLines)
    const shape = template.bubble === 'box' ? outline : brackets
    const groups = front ? groupChoices(template) : []
    const choice = groups.map((g) => align(pageGray, g.flatMap((q) => q.options.map(shape))))
    const shiftOf = new Map(groups.flatMap((g, i) => g.map((q) => [q.no, choice[i].shift] as const)))
    const bars = barred.map((q) => align(pageGray, q.bar.cells.map(outline)))
    if ([exam, ...choice, ...bars].some((a) => a.atLimit)) return fail('distorted', code)
    // 框线和选项的粗细不同，先各自除以同类的中位数；某一类整体淡掉时，用全页的水平兜底
    const kinds = [[exam, ...bars], choice].map((list) => list.flatMap((a) => a.strengths))
    const overall = median(kinds.flat())
    const strengths = kinds.flatMap((list) => { const typical = Math.max(median(list), overall * 0.4); return list.map((v) => v / typical) })
    const answers = template.subjective.flatMap((q) => (q.no === q.task ? q.regions.filter((r) => r.page === page.no) : []))
    const washed = strengths.filter((v) => v < RULES.washed).length
    const view = kind === 'photo' || options.view !== false ? keep(warp(cv, keep, rgb, h, area, PX_PER_MM)) : null
    if (washed > (kind === 'photo' ? 0 : 2) || (kind === 'photo' && glareArea(view!, answers) > RULES.glareArea)) return fail('glare', code)

    // 6. 读数
    const calm = keep(new cv.Mat())
    cv.GaussianBlur(warped, calm, new cv.Size(3, 3), 0.8)
    const color = hasColor(image)
    const origin = apply(h, { x: 0, y: 0 })
    const right = apply(h, { x: area.w, y: 0 })
    let pixels: Pixels | null = null
    if (options.view !== false && view) {
      const out = keep(new cv.Mat())
      // 照片给出去掉阴影的版本，扫描件保留原样
      cv.cvtColor(kind === 'photo' ? warped : view, out, cv.COLOR_RGB2RGBA)
      pixels = { data: new Uint8ClampedArray(out.data), width: out.cols, height: out.rows }
    }
    return {
      ok: true,
      code,
      view: pixels,
      reading: {
        kind,
        quality: {
          dpi: Math.round(scale * 25.4),
          skew: round((Math.atan2(right.y - origin.y, right.x - origin.x) * 180) / Math.PI, 2),
          residual: round(residual, 2),
          blur: round(blur, 2),
          corners: pose.pairs.length,
          color,
        },
        examNo: front ? readExamNo(template, (r) => ink(r, exam.shift)) : null,
        absent: front && template.absent ? readAbsent(ink(template.absent, align(pageGray, [outline(template.absent)], exam.shift).shift)) : false,
        objective: front ? readObjective(template, (r, no) => ink(r, shiftOf.get(no)!)) : [],
        subjective: barred.map((q, i) => readBar(cv, keep, calm, q, bars[i].shift, color, contrast)),
      },
    }
  } finally {
    mats.forEach((m) => m.delete())
  }
}

/** 取出模板坐标中的一块，放正到 scale 像素/mm */
function warp(cv: Cv, keep: Keep, src: Mat, h: Homography, area: Rect, scale: number): Mat {
  const s = 1 / scale
  // 输出像素中心 → 模板 mm → 源图像素中心
  const ox = area.x + 0.5 * s
  const oy = area.y + 0.5 * s
  const m: number[] = []
  for (let r = 0; r < 3; r++) {
    const [a, b, c] = h.slice(r * 3, r * 3 + 3)
    m.push(a * s, b * s, a * ox + b * oy + c)
  }
  const out = new cv.Mat()
  cv.warpPerspective(src, out, keep(cv.matFromArray(3, 3, cv.CV_64F, m)), new cv.Size(Math.round(area.w * scale), Math.round(area.h * scale)), cv.INTER_LINEAR | cv.WARP_INVERSE_MAP, cv.BORDER_CONSTANT, new cv.Scalar(255, 255, 255, 255))
  return out
}

/** 各版式和正反面的二维码位置不同，逐处试 */
function readPageCode(cv: Cv, keep: Keep, gray: Mat, h: Homography): PageCode | null {
  for (const q of QR_SPOTS) {
    // 二维码越小，取样越密
    const scales = [240 / q.size, 150 / q.size].map((v) => Math.min(18, Math.round(v)))
    const pad = q.size * 0.15
    for (const scale of scales) {
      const crop = keep(warp(cv, keep, gray, h, { x: q.x - pad, y: q.y - pad, w: q.size + 2 * pad, h: q.size + 2 * pad }, scale))
      for (const binarize of [false, true]) {
        const one = keep(crop.clone())
        if (binarize) {
          cv.GaussianBlur(one, one, new cv.Size(5, 5), 0)
          cv.threshold(one, one, 0, 255, cv.THRESH_BINARY + cv.THRESH_OTSU)
        }
        const rgba = keep(new cv.Mat())
        cv.cvtColor(one, rgba, cv.COLOR_GRAY2RGBA)
        const text = jsQR(new Uint8ClampedArray(rgba.data), rgba.cols, rgba.rows, { inversionAttempts: 'dontInvert' })?.data
        const code = text && parsePageCode(text)
        if (code) return code
      }
    }
  }
  return null
}

// ---------- 图像质量 ----------

/** 定位块边缘从白到黑过渡的宽度，取四角、横竖两个方向中最糊的一个；手抖只糊一个方向 */
function measureBlur(cv: Cv, keep: Keep, gray: Mat, pose: Pose): number {
  const k = 10
  let worst = 0
  for (const r of Object.values(A4.locators)) {
    if (!pose.pairs.some(([t]) => distance(t, center(r)) < 0.01)) continue
    const pad = 1.6
    const crop = keep(warp(cv, keep, gray, pose.h, { x: r.x - pad, y: r.y - pad, w: r.w + 2 * pad, h: r.h + 2 * pad }, k))
    const { data, cols, rows } = crop
    // 沿边取中段平均，得到横、竖两条剖面
    const px = Array.from({ length: cols }, (_, x) => average((rows * 0.4) | 0, (rows * 0.6) | 0, (y) => data[y * cols + x]))
    const py = Array.from({ length: rows }, (_, y) => average((cols * 0.4) | 0, (cols * 0.6) | 0, (x) => data[y * cols + x]))
    for (const p of [px, py]) worst = Math.max(worst, transition(p) / k)
  }
  return worst
}

function average(from: number, to: number, f: (i: number) => number): number {
  let s = 0
  for (let i = from; i < to; i++) s += f(i)
  return s / Math.max(1, to - from)
}

/** 剖面两侧 15%–85% 过渡段的平均长度（像素） */
function transition(p: number[]): number {
  const lo = Math.min(...p)
  const hi = Math.max(...p)
  const cross = (level: number, from: number, step: number) => {
    const v = hi - (hi - lo) * level
    for (let i = from; i >= 0 && i < p.length; i += step) if (p[i] <= v) return i - (step * (v - p[i])) / Math.max(1e-6, (p[i - step] ?? hi) - p[i])
    return from
  }
  const n = p.length - 1
  return (cross(0.85, 0, 1) - cross(0.15, 0, 1) + cross(0.15, n, -1) - cross(0.85, n, -1)) / 2
}

/**
 * 作答区里过曝亮斑的面积，mm²。填涂和打分区有印刷线条可查，作答区的字被盖住却看不出来，只能看亮斑。
 * 纸面整体就很亮时无从区分，返回 0。
 */
function glareArea(view: Mat, regions: Rect[]): number {
  const { data, cols, rows } = view
  // 每 2 mm 取一点，看周围五个像素里最暗的通道
  const level = (mx: number, my: number) => {
    const x = Math.round(mx * PX_PER_MM)
    const y = Math.round(my * PX_PER_MM)
    let low = 255
    for (const [dx, dy] of [[0, 0], [-5, -5], [5, -5], [-5, 5], [5, 5]]) {
      const i = (y + dy) * cols + x + dx
      for (let c = 0; c < 3; c++) low = Math.min(low, data[i * 3 + c])
    }
    return low
  }
  const grid = (r: Rect) => {
    const levels: number[] = []
    for (let y = r.y + 1; y < r.y + r.h - 1; y += 2) for (let x = r.x + 1; x < r.x + r.w - 1; x += 2) levels.push(level(x, y))
    return levels
  }
  const paper = grid({ x: 2, y: 2, w: cols / PX_PER_MM - 4, h: rows / PX_PER_MM - 4 }).sort((a, b) => a - b)
  if (paper[paper.length >> 1] > 236) return 0
  return regions.flatMap(grid).filter((v) => v >= 251).length * 4
}

// ---------- 局部对齐 ----------

type Segment = [x1: number, y1: number, x2: number, y2: number]
const seg = (x1: number, y1: number, x2: number, y2: number): Segment => [x1, y1, x2, y2]
const outline = (r: Rect): Segment[] => [seg(r.x, r.y, r.x + r.w, r.y), seg(r.x, r.y + r.h, r.x + r.w, r.y + r.h), seg(r.x, r.y, r.x, r.y + r.h), seg(r.x + r.w, r.y, r.x + r.w, r.y + r.h)]

/**
 * 在小范围内平移，使印刷线条对得最准；strengths 是每个图形线条的墨量。
 * 给了 from 就只在它附近找，用于自己线条太少、要借邻近区域定大概位置的图形
 */
function align(gray: Mat, shapes: Segment[][], from?: Point): { shift: Point; strengths: number[]; atLimit: boolean } {
  const { data, cols, rows } = gray
  const points = shapes.map((lines) =>
    lines.flatMap(([x1, y1, x2, y2]) => {
      const n = Math.max(2, Math.round(Math.hypot(x2 - x1, y2 - y1) / 0.4))
      return Array.from({ length: n }, (_, i) => {
        const t = (i + 0.5) / n
        return [Math.floor((x1 + (x2 - x1) * t) * PX_PER_MM), Math.floor((y1 + (y2 - y1) * t) * PX_PER_MM)]
      })
    }),
  )
  const sum = (pts: number[][], dx: number, dy: number) => {
    let s = 0
    for (const [x, y] of pts) {
      const px = x + dx
      const py = y + dy
      if (px >= 0 && py >= 0 && px < cols && py < rows) s += WHITE - Math.min(WHITE, data[py * cols + px])
    }
    return s
  }
  const all = points.flat()
  const limit = Math.round(1.6 * PX_PER_MM)
  const x0 = Math.round((from?.x ?? 0) * PX_PER_MM)
  const y0 = Math.round((from?.y ?? 0) * PX_PER_MM)
  let best = { dx: x0, dy: y0, v: sum(all, x0, y0) }
  const search = (cx: number, cy: number, r: number, step: number) => {
    for (let dy = cy - r; dy <= cy + r; dy += step)
      for (let dx = cx - r; dx <= cx + r; dx += step) {
        const v = sum(all, dx, dy)
        if (v > best.v) best = { dx, dy, v }
      }
  }
  search(x0, y0, from ? 6 : limit, 2)
  search(best.dx, best.dy, 1, 1)
  // 纸张弯曲时组内各处的偏移不同，每个图形再单独找一次最准的位置
  const slack = [-4, -3, -2, -1, 0, 1, 2, 3, 4]
  const near = slack.flatMap((x) => slack.map((y) => [x, y]))
  return {
    shift: { x: best.dx / PX_PER_MM, y: best.dy / PX_PER_MM },
    strengths: points.map((p) => Math.max(...near.map(([x, y]) => sum(p, best.dx + x, best.dy + y))) / p.length),
    atLimit: Math.abs(best.dx) >= limit || Math.abs(best.dy) >= limit,
  }
}

// ---------- 填涂 ----------

/** 框内平均亮度，inset 用来避开印刷边框 */
function meanGray(gray: Mat, r: Rect, inset: number): number {
  const x0 = Math.round((r.x + inset) * PX_PER_MM)
  const x1 = Math.round((r.x + r.w - inset) * PX_PER_MM)
  const y0 = Math.round((r.y + inset) * PX_PER_MM)
  const y1 = Math.round((r.y + r.h - inset) * PX_PER_MM)
  const { data, cols } = gray
  let sum = 0
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) sum += Math.min(WHITE, data[y * cols + x])
  return sum / ((x1 - x0) * (y1 - y0))
}

/** 没涂的位置占多数，取偏低的分位数作为印刷字母的底墨 */
function baseline(levels: number[]): number {
  const s = [...levels].sort((a, b) => a - b)
  return s[Math.floor(s.length * 0.3)] ?? 0
}

export function judgeMarks(levels: number[], many = false): { marked: number[]; issue: ChoiceIssue | null } {
  const top = Math.max(...levels)
  const marked = levels.flatMap((v, i) => (v >= RULES.marked && v >= top * RULES.markedRatio ? [i] : []))
  const doubtful = levels.some((v, i) => !marked.includes(i) && v >= RULES.doubtful && v >= top * (many ? RULES.doubtfulRatioMany : RULES.doubtfulRatio))
  const issue = marked.length > 1 && !many ? 'multiple' : doubtful ? 'unclear' : marked.length === 0 ? 'blank' : null
  return { marked, issue }
}

function readExamNo(t: SheetTemplate, ink: (r: Rect) => number): PageReading['examNo'] {
  const levels = t.examNo.digits.map((d) => d.options.map(ink))
  const base = baseline(levels.flat())
  const judged = levels.map((l) => judgeMarks(l.map((v) => v - base)))
  const digits = judged.map((j, i) => (j.issue ? null : t.examNo.digits[i].options[j.marked[0]].value))
  const issues = judged.map((j) => j.issue)
  const issue = (['multiple', 'unclear', 'blank'] as const).find((k) => issues.includes(k)) ?? null
  return { digits, value: issue ? null : digits.join(''), issue }
}

function readObjective(t: SheetTemplate, ink: (r: Rect, no: number) => number): ChoiceReading[] {
  const levels = t.objective.map((q) => q.options.map((o) => ink(o, q.no)))
  const base = baseline(levels.flat())
  return t.objective.map((q, i) => {
    const { marked, issue } = judgeMarks(levels[i].map((v) => v - base), q.type === 'multiple')
    const names = marked.map((k) => q.options[k].value)
    return { no: q.no, value: issue ? null : names.join(''), marked: names, issue }
  })
}

/** 缺考标记：true 已涂，false 没涂，null 拿不准。框里没有印字，不用减底墨 */
function readAbsent(level: number): boolean | null {
  return level >= RULES.marked ? true : level >= RULES.doubtful ? null : false
}

/**
 * 按列分组对齐。一列的选项太少时，容易被涂黑的痕迹带偏，就与同一排相邻的列合在一起
 */
function groupChoices(t: SheetTemplate): SheetTemplate['objective'][] {
  const groups: SheetTemplate['objective'][] = []
  const size = (g: SheetTemplate['objective']) => g.reduce((n, q) => n + q.options.length, 0)
  const top = (g: SheetTemplate['objective']) => g[0].options[0].y
  for (const s of t.sections) {
    const columns: SheetTemplate['objective'][] = []
    let last: SheetTemplate['objective'][number] | null = null
    for (const no of s.nos) {
      const q = t.objective.find((o) => o.no === no)!
      const same = last && Math.abs(last.options[0].x - q.options[0].x) < 0.1 && q.options[0].y > last.options[0].y && q.options[0].y - last.options[0].y < q.options[0].h * 2.5
      if (same) columns[columns.length - 1].push(q)
      else columns.push([q])
      last = q
    }
    let open: SheetTemplate['objective'] | null = null
    for (const c of columns) {
      if (open && Math.abs(top(open) - top(c)) < 0.1 && (size(open) < 12 || size(c) < 12)) open.push(...c)
      else groups.push((open = [...c]))
    }
  }
  return groups
}

const median = (list: number[]) => [...list].sort((a, b) => a - b)[list.length >> 1] ?? 0

// ---------- 打分条 ----------

/** 灰度扫描存成彩色文件时三个通道相等。大片过曝时红线很少，所以数有色像素的个数，不看平均值 */
function hasColor({ data }: Pixels): boolean {
  let n = 0
  for (let i = 0; i + 2 < data.length; i += 4 * 7)
    if (Math.max(data[i], data[i + 1], data[i + 2]) - Math.min(data[i], data[i + 1], data[i + 2]) > 12 && ++n > 5) return true
  return false
}

function readBar(cv: Cv, keep: Keep, rgb: Mat, q: { no: number; bar: NonNullable<SheetTemplate['subjective'][number]['bar']> }, shift: Point, color: boolean, contrast: number): ScoreReading {
  const none = (issue: ScoreReading['issue'], lines: number[] = []): ScoreReading => ({ no: q.no, score: null, lines, issue })
  if (!color) return none('gray')
  const edge = 0.35
  const bx = q.bar.x + shift.x
  const x0 = Math.round(bx * PX_PER_MM)
  const y0 = Math.round((q.bar.y + shift.y + edge) * PX_PER_MM)
  const w = Math.round(q.bar.w * PX_PER_MM)
  const h = Math.round((q.bar.h - 2 * edge) * PX_PER_MM)

  // OpenCV.js 每次读 data 都会新建视图，循环前先取出
  const { data, cols } = rgb
  const red = new Int16Array(w * h)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = ((y0 + y) * cols + x0 + x) * 3
      red[y * w + x] = data[i] - Math.max(data[i + 1], data[i + 2])
    }
  // 红线只占打分条很小一部分，中位数和绝对偏差中位数反映的是底色和噪声
  const sorted = Int16Array.from(red).sort()
  const middle = sorted[sorted.length >> 1]
  const spread = Int16Array.from(red, (v) => Math.abs(v - middle)).sort()[sorted.length >> 1] * 1.48
  const c = contrast / WHITE
  const minRed = Math.max(RULES.redMin * c, Math.min(RULES.redMax * c, middle + RULES.redNoise * spread))

  const mask = keep(cv.Mat.zeros(h, w, cv.CV_8U))
  const bits = mask.data
  for (let i = 0; i < red.length; i++) if (red[i] > minRed) bits[i] = 255
  // 先去掉孤立噪点；红线压在黑色数字上会断开，再纵向接起来
  cv.morphologyEx(mask, mask, cv.MORPH_OPEN, keep(cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(2, 3))))
  cv.morphologyEx(mask, mask, cv.MORPH_CLOSE, keep(cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(5, 21))))

  const labels = keep(new cv.Mat())
  const stats = keep(new cv.Mat())
  const n = cv.connectedComponentsWithStats(mask, labels, stats, keep(new cv.Mat()), 8, cv.CV_32S)
  const label = labels.data32S
  const strokes: { mid: number; at: (y: number) => number }[] = []
  let doubtful = false
  for (let k = 1; k < n; k++) {
    const top = stats.intAt(k, cv.CC_STAT_TOP)
    const height = stats.intAt(k, cv.CC_STAT_HEIGHT)
    if (height < h * RULES.partialSpan) continue
    if (height < h * RULES.strokeSpan) {
      doubtful = true
      continue
    }
    // 逐行取中点，拟合直线 x = a + b·y
    const pts: Point[] = []
    let widest = 0
    for (let y = top; y < top + height; y++) {
      let lo = -1
      let hi = -1
      for (let x = 0; x < w; x++) if (label[y * w + x] === k) (lo < 0 && (lo = x), (hi = x))
      if (lo < 0) continue
      pts.push({ x: (lo + hi) / 2, y })
      widest = Math.max(widest, hi - lo + 1)
    }
    if (widest > RULES.strokeWidth * PX_PER_MM) {
      doubtful = true
      continue
    }
    const my = pts.reduce((s, p) => s + p.y, 0) / pts.length
    const mx = pts.reduce((s, p) => s + p.x, 0) / pts.length
    const b = pts.reduce((s, p) => s + (p.y - my) * (p.x - mx), 0) / (pts.reduce((s, p) => s + (p.y - my) ** 2, 0) || 1)
    // 换回模板坐标，与格线位置可直接比较
    const at = (y: number) => (x0 + mx + b * (y - my) + 0.5) / PX_PER_MM - shift.x
    strokes.push({ mid: at(h / 2), at })
  }

  const lines = strokes.map((s) => round(s.mid, 2)).sort((a, b) => a - b)
  if (strokes.length > 1) return none('multiple', lines)
  if (doubtful) return none('unclear', lines)
  if (!strokes.length) return none('none')
  const [s] = strokes
  const cell = q.bar.cells.find((r) => s.mid >= r.x && s.mid < r.x + r.w)
  if (!cell) return none('outside', lines)
  let inside = 0
  for (let y = 0; y < h; y++) if (s.at(y) >= cell.x && s.at(y) < cell.x + cell.w) inside++
  const gap = Math.min(s.mid - cell.x, cell.x + cell.w - s.mid)
  if (gap < RULES.borderGap || inside / h < RULES.insideShare) return none('border', lines)
  if (cell.value === null) return none('outside', lines)
  return { no: q.no, score: cell.value, lines, issue: null }
}
