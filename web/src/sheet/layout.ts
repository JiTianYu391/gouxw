import qrcode from 'qrcode-generator'
import { copyText, MAX_COPY, pageCode } from './code'
import { A4 as m } from './metrics'
import type { FontId, Prim, Rect, ScoreCell, SheetLayout, SheetSpec, SheetTemplate } from './types'

export class LayoutError extends Error {}

const NOTICE = [
  '注意事项：',
  '1. 答题前请填写姓名、部门，并填涂准考证号。',
  '2. 选择题用2B铅笔填涂，解答题用黑色签字笔书写。',
  '3. 请在对应题号的框内作答，超出框线的内容无效。',
]

/** 宋体为汉字 1em、ASCII 0.5em 的等宽排布 */
export function songWidth(text: string, size: number): number {
  let em = 0
  for (const ch of text) em += ch.codePointAt(0)! < 0x80 ? 0.5 : 1
  return em * size
}

export function objectiveGroups(spec: SheetSpec): number {
  const o = m.objective
  const span = (spec.objective.options - 1) * o.optionPitch
  const width = m.x1 - m.x0
  return Math.floor((width - o.firstDx - span - o.optionW / 2 - 2) / (o.groupGap + span)) + 1
}

export function totalScore(spec: SheetSpec): number {
  return spec.objective.count * spec.objective.score + spec.subjective.reduce((s, q) => s + q.score, 0)
}

export function validateSpec(spec: SheetSpec): string[] {
  const errors: string[] = []
  const int = (v: number, lo: number, hi: number) => Number.isInteger(v) && v >= lo && v <= hi
  const maxScore = m.subjective.cells - 2
  if (!spec.title.trim()) errors.push('请填写考试标题')
  if (!int(spec.examNoDigits, 4, 10)) errors.push('准考证号位数须为 4 到 10 位')
  if (!int(spec.objective.count, 0, 100)) errors.push('单选题数量须为 0 到 100')
  if (!int(spec.objective.options, 2, 8)) errors.push('选项个数须为 2 到 8')
  if (!(spec.objective.score > 0)) errors.push('单选题每题分值须大于 0')
  if (spec.objective.count + spec.subjective.length === 0) errors.push('至少需要一道题')
  spec.subjective.forEach((q, i) => {
    const no = spec.objective.count + i + 1
    if (!int(q.score, 1, maxScore)) errors.push(`第 ${no} 题满分须为 1 到 ${maxScore} 的整数，打分条共 ${m.subjective.cells} 格`)
    if (!(q.height >= m.subjective.minSplit && q.height <= 500)) errors.push(`第 ${no} 题高度须在 ${m.subjective.minSplit} 到 500 mm 之间`)
  })
  return errors
}

/** 由同一份数据同时生成绘图指令和识别模板，两者不会错开。copy 为份号，只影响印出的编号和二维码 */
export function layoutSheet(cardId: string, spec: SheetSpec, copy = 1): SheetLayout {
  const errors = validateSpec(spec)
  if (errors.length) throw new LayoutError(errors.join('；'))
  if (!Number.isInteger(copy) || copy < 1 || copy > MAX_COPY) throw new LayoutError(`份号须为 1 到 ${MAX_COPY}`)

  let prims: Prim[] = []
  const pages = [prims]
  const fill = (rect: Rect) => prims.push({ t: 'fill', rect })
  const box = (rect: Rect, sw: number = m.line) => prims.push({ t: 'box', rect, sw })
  const line = (x1: number, y1: number, x2: number, y2: number) => prims.push({ t: 'line', x1, y1, x2, y2, sw: m.line })
  /** cy 为字形的视觉中线 */
  const text = (s: string, x: number, cy: number, size: number, opt: { font?: FontId; bold?: boolean; anchor?: 'start' | 'middle' | 'end' } = {}) => {
    const font = opt.font ?? 'song'
    prims.push({ t: 'text', x, y: cy + size * (font === 'song' ? 0.373 : 0.331), text: s, size, font, bold: opt.bold ?? false, anchor: opt.anchor ?? 'start' })
  }

  const serial = `${cardId}-${copyText(copy)}`
  const template: SheetTemplate['pages'] = []
  /** 每页都有四角定位块和二维码 */
  const startPage = (qr: { x: number; y: number; size: number }) => {
    const no = pages.length
    const locators = (['TL', 'TR', 'BL', 'BR'] as const).map((id) => ({ id, ...m.locators[id] }))
    locators.forEach(({ x, y, w, h }) => fill({ x, y, w, h }))
    drawQr(pageCode({ cardId, copy, page: no }), qr, fill)
    template.push({ no, locators, qr: { x: qr.x, y: qr.y, w: qr.size, h: qr.size } })
  }
  startPage(m.qr)

  // 页眉
  if (spec.showQueryLine && spec.queryLine.trim()) text(spec.queryLine.trim(), m.query.cx, m.query.cy, m.query.size, { anchor: 'middle' })

  const e = m.examNo
  const examLeft = e.x1 - spec.examNoDigits * e.colW
  const title = spec.title.trim()
  const titleRoom = 2 * Math.min(m.title.cx - m.x0, examLeft - 3 - m.title.cx)
  const titleSize = Math.min(m.title.size, titleRoom / songWidth(title, 1))
  if (titleSize < m.title.minSize) throw new LayoutError('考试标题过长，放不进准考证号左侧的位置，请缩短')
  text(title, m.title.cx, m.title.cy, titleSize, { bold: true, anchor: 'middle' })

  ;['姓名:', '部门:', '考号:'].forEach((s, i) => text(s, m.person.x, m.person.cy[i], m.person.size, { bold: true }))

  // 准考证号
  const examW = spec.examNoDigits * e.colW
  const writeTop = e.top + e.titleRow
  const bubbleTop = writeTop + e.writeRow
  box({ x: examLeft, y: e.top, w: examW, h: e.bottom - e.top })
  line(examLeft, writeTop, e.x1, writeTop)
  line(examLeft, bubbleTop, e.x1, bubbleTop)
  text('准考证号', examLeft + examW / 2, e.top + e.titleRow / 2, e.titleSize, { anchor: 'middle' })
  const digits: SheetTemplate['examNo']['digits'] = []
  for (let d = 0; d < spec.examNoDigits; d++) {
    const x = examLeft + d * e.colW
    const cx = x + e.colW / 2
    if (d > 0) line(x, writeTop, x, e.bottom)
    const options = Array.from({ length: 10 }, (_, value) => {
      const cy = e.firstCy + value * e.pitch
      const half = e.bubble.w / 2
      text('[', cx - half - 0.2 * e.bubbleSize, cy, e.bubbleSize)
      text(String(value), cx, cy, e.bubbleSize, { anchor: 'middle' })
      text(']', cx + half - 0.3 * e.bubbleSize, cy, e.bubbleSize)
      return { value, x: cx - half, y: cy - e.bubble.h / 2, w: e.bubble.w, h: e.bubble.h }
    })
    digits.push({ index: d, write: { x, y: writeTop, w: e.colW, h: e.writeRow }, options })
  }

  // 单选题
  const o = m.objective
  const objective: SheetTemplate['objective'] = []
  let cursor = o.top as number
  if (spec.objective.count > 0) {
    const groups = objectiveGroups(spec)
    const perBatch = groups * o.rowsPerGroup
    const groupPitch = o.groupGap + (spec.objective.options - 1) * o.optionPitch
    let lastCy = 0
    for (let i = 0; i < spec.objective.count; i++) {
      const batch = Math.floor(i / perBatch)
      const group = Math.floor((i % perBatch) / o.rowsPerGroup)
      const row = i % o.rowsPerGroup
      const ax = m.x0 + o.firstDx + group * groupPitch
      const cy = o.top + o.firstDy + batch * o.batchPitch + row * o.rowPitch
      lastCy = Math.max(lastCy, cy)
      text(String(i + 1), ax + o.numberDx, cy + o.numberDy, o.numberSize, { anchor: 'end' })
      const options = Array.from({ length: spec.objective.options }, (_, k) => {
        const cx = ax + k * o.optionPitch
        const r = { x: cx - o.optionW / 2, y: cy - o.optionH / 2, w: o.optionW, h: o.optionH }
        const value = String.fromCharCode(65 + k)
        box(r, 0.2)
        text(value, cx, cy, o.letterSize, { anchor: 'middle' })
        return { value, ...r }
      })
      objective.push({ no: i + 1, type: 'single', score: spec.objective.score, options })
    }
    const bottom = lastCy + o.padBottom
    if (bottom > m.bottom) throw new LayoutError('单选题超出正面，请减少题量')
    text('单选题', m.x0 + o.headingX, o.top + o.headingDy, o.headingSize, { bold: true })
    box({ x: m.x0, y: o.top, w: m.x1 - m.x0, h: bottom - o.top })
    cursor = bottom + m.subjective.gapBefore
  }

  // 解答题
  const s = m.subjective
  const subjective: SheetTemplate['subjective'] = []
  let headingPending = spec.subjective.length > 0
  const nextPage = () => {
    if (pages.length === 2) throw new LayoutError('内容超出一张 A4 的正反面，请减小解答题高度或题量')
    pages.push((prims = []))
    startPage(m.back.qr)
    cursor = m.back.top
  }
  const room = () => m.bottom - cursor
  spec.subjective.forEach((q, i) => {
    const no = spec.objective.count + i + 1
    if (q.height > room() + 0.05 && room() < s.minSplit) nextPage()
    if (headingPending) {
      // 标题在框外上方；换到背面时给它让出位置
      if (pages.length > 1) cursor += 8
      text('解答题', m.x0 + o.headingX, cursor + s.headingDy, o.headingSize, { bold: true })
      headingPending = false
    }
    const { x0, x1 } = m
    const page = pages.length
    const barTop = cursor
    const barBottom = barTop + s.barH
    const barCy = barTop + s.barH / 2
    const cellW = (x1 - x0) / s.cells
    line(x0, barBottom, x1, barBottom)
    const cells: ScoreCell[] = []
    for (let k = 0; k < s.cells; k++) {
      const x = x0 + k * cellW
      if (k > 0) line(x, barTop, x, barBottom)
      const v = s.cells - 2 - k
      const value = v >= 0 && v <= q.score ? v : null
      if (value !== null) text(String(value), x + cellW / 2, barCy + s.digitDy, s.digitSize, { font: 'serif', anchor: 'middle' })
      cells.push({ value, x, y: barTop, w: cellW, h: s.barH })
    }
    const markers = [x0 - s.markerDx, x1 + s.markerDx].map((cx) => ({ x: cx - s.markerW / 2, y: barCy - s.markerH / 2, w: s.markerW, h: s.markerH }))
    markers.forEach(fill)
    const labelCy = barBottom + s.labelDy
    let lx = x0 + s.labelDx
    for (const [t, font] of [[`${no}.`, 'serif'], ['（', 'song'], [String(q.score), 'serif'], ['分', 'song'], ['）', 'song']] as const) {
      text(t, lx, labelCy, s.labelSize, { font })
      lx += (font === 'serif' ? serifWidth(t, s.labelSize) : s.labelSize) + s.labelGap
    }

    const regions: SheetTemplate['subjective'][number]['regions'] = []
    let rest = q.height
    let answerTop = barBottom
    for (;;) {
      const h = Math.min(rest, room())
      box({ x: x0, y: cursor, w: x1 - x0, h })
      regions.push({ page: pages.length, x: x0, y: answerTop, w: x1 - x0, h: cursor + h - answerTop })
      cursor += h
      rest -= h
      if (rest <= 0.05) break
      nextPage()
      answerTop = cursor
    }
    subjective.push({ no, score: q.score, bar: { page, x: x0, y: barTop, w: s.cells * cellW, h: s.barH, cells, markers }, regions })
  })

  // 样张没有的内容，默认关闭，都印在正面
  prims = pages[0]
  if (spec.showNotice) NOTICE.forEach((t, i) => text(t, m.extras.notice.x, m.extras.notice.cy + i * m.extras.notice.pitch, m.extras.notice.size, { bold: i === 0 }))
  if (spec.showExample) {
    const { x, cy, size } = m.extras.example
    text('填涂示例：正确', x, cy, size)
    const bx = x + songWidth('填涂示例：正确', size) + 1.2
    fill({ x: bx, y: cy - o.optionH / 2, w: o.optionW, h: o.optionH })
    text('错误', bx + o.optionW + 3, cy, size)
    const wx = bx + o.optionW + 3 + songWidth('错误', size) + 1.2
    const wrong = [0, 1, 2].map((k) => ({ x: wx + k * o.optionPitch, y: cy - o.optionH / 2, w: o.optionW, h: o.optionH }))
    wrong.forEach((r) => box(r, 0.2))
    line(wrong[0].x + 1.2, cy, wrong[0].x + 2.2, cy + 0.8)
    line(wrong[0].x + 2.2, cy + 0.8, wrong[0].x + 3.8, cy - 0.8)
    line(wrong[1].x + 1.5, cy - 0.8, wrong[1].x + 3.4, cy + 0.8)
    line(wrong[1].x + 3.4, cy - 0.8, wrong[1].x + 1.5, cy + 0.8)
    line(wrong[2].x + 0.8, cy, wrong[2].x + 4.1, cy)
  }

  pages.forEach((page, i) => {
    prims = page
    text(`第${i + 1}页 共${pages.length}页`, m.footer.cx, m.footer.cy, m.footer.size, { anchor: 'middle' })
    text(serial, i ? m.back.qr.x - 2 : m.x1, m.footer.cy, m.footer.noteSize, { anchor: 'end' })
  })

  return {
    pages,
    copy,
    template: {
      schema: 'gouxw.sheet-template/2',
      cardId,
      title,
      unit: 'mm',
      origin: 'page-top-left',
      paper: { ...m.paper },
      totalScore: totalScore(spec),
      pages: template,
      examNo: { digits },
      objective,
      subjective,
      spec: JSON.parse(JSON.stringify(spec)),
    },
  }
}

/** Times 数字 0.5em，句点 0.25em */
function serifWidth(text: string, size: number): number {
  let em = 0
  for (const ch of text) em += ch === '.' ? 0.25 : 0.5
  return em * size
}

function drawQr(payload: string, at: { x: number; y: number; size: number }, fill: (r: Rect) => void) {
  // 版本 2（25×25）与样张一致，H 级纠错
  const qr = qrcode(2, 'H')
  qr.addData(payload, 'Alphanumeric')
  qr.make()
  const n = qr.getModuleCount()
  const u = at.size / n
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (!qr.isDark(r, c)) continue
      let end = c
      while (end + 1 < n && qr.isDark(r, end + 1)) end++
      // 纵向略加高，避免相邻行之间出现细白缝
      fill({ x: at.x + c * u, y: at.y + r * u, w: (end - c + 1) * u, h: u + (r + 1 < n ? 0.02 : 0) })
      c = end
    }
  }
}
