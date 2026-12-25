import qrcode from 'qrcode-generator'
import { copyText, MAX_COPY, pageCode } from './code'
import { A4, MONTHLY_HEAD, STYLES, UNIFIED_HEAD, WRITING } from './metrics'
import type { ObjectiveRow, FontId, PageRect, Prim, Rect, ScoreCell, SheetLayout, SheetSpec, SheetTemplate, SubjectiveRow } from './types'

export class LayoutError extends Error {}

const MONTHLY_NOTICE = ['注意事项：', '1. 答题前请填写姓名、部门，并填涂准考证号。', '2. 选择题用2B铅笔填涂，解答题用黑色签字笔书写。', '3. 请在对应题号的框内作答，超出框线的内容无效。']
const UNIFIED_NOTICE = ['1. 答题前请将姓名、部门、准考证号填写清楚。', '2. 选择题必须使用2B铅笔填涂，修改时用橡皮擦干净。', '3. 非选择题必须使用黑色签字笔书写。', '4. 必须在题号对应的答题区域内作答，超出区域书写无效。', '5. 保持答卷清洁、完整。']

export const MAX_ONLINE_SCORE = 60
export const MAX_BAR_SCORE = A4.subjective.cells - 2
/** 卷标的最大宽度，mm */
const MAX_PART_WIDTH = 120
export const MIN_HEIGHT = A4.subjective.minSplit

/** 宋体为汉字 1em、ASCII 0.5em 的等宽排布 */
export function songWidth(text: string, size: number): number {
  let em = 0
  for (const ch of text) em += ch.codePointAt(0)! < 0x80 ? 0.5 : 1
  return em * size
}

export const objectiveCount = (spec: SheetSpec) => spec.objective.reduce((s, r) => s + r.count, 0)
export const totalScore = (spec: SheetSpec) => spec.objective.reduce((s, r) => s + r.count * r.score, 0) + spec.subjective.reduce((s, r) => s + r.count * r.score, 0)
/** 这一行题目用打分条给分 */
export const hasBar = (spec: SheetSpec, row: SubjectiveRow) => spec.bars && row.kind !== 'blank'

/** 标题后面的小字；没有标题就没有地方印 */
const noteOf = (r: ObjectiveRow) => (r.title.trim() && r.note?.trim()) || ''
const noteX = (title: string) => A4.x0 + A4.heading.x + songWidth(title, A4.heading.size) + A4.heading.noteGap

export function blankHeight(row: SubjectiveRow): number {
  const b = WRITING.blank
  return b.firstDy + (Math.ceil(row.count / row.perRow) - 1) * b.pitch + b.padBottom
}

export function validateSpec(spec: SheetSpec): string[] {
  const errors: string[] = []
  const int = (v: number, lo: number, hi: number) => Number.isInteger(v) && v >= lo && v <= hi
  const st = STYLES[spec.style]
  if (!st) return ['版式不对']
  if (!spec.title.trim()) errors.push('请填写考试标题')
  if (!int(spec.examNoDigits, 4, st.maxDigits)) errors.push(`准考证号位数须为 4 到 ${st.maxDigits} 位`)
  for (const [side, p] of [['正面', spec.parts.front], ['反面', spec.parts.back]] as const) {
    if (spec.style !== 'unified' || !p.show) continue
    if (!p.text.trim()) errors.push(`请填写${side}卷标的文字，不需要就关掉`)
    else if (songWidth(p.text.trim(), UNIFIED_HEAD.parts.size) > MAX_PART_WIDTH) errors.push(`${side}卷标太长，最多约 ${Math.floor(MAX_PART_WIDTH / UNIFIED_HEAD.parts.size)} 个汉字`)
  }
  spec.objective.forEach((r, i) => {
    const name = `第 ${i + 1} 组选择题`
    if (!int(r.count, 1, 100)) errors.push(`${name}的题数须为 1 到 100`)
    if (!int(r.options, r.kind === 'multiple' ? 3 : 2, 8)) errors.push(`${name}的选项数须为 ${r.kind === 'multiple' ? 3 : 2} 到 8`)
    if (!int(r.rows, 1, 10)) errors.push(`${name}的每列题数须为 1 到 10`)
    if (!(r.score > 0)) errors.push(`${name}的每题分值须大于 0`)
    if (noteOf(r) && noteX(r.title.trim()) + songWidth(noteOf(r), A4.heading.noteSize) > A4.x1) errors.push(`${name}标题后的小字太长，印不下`)
  })
  if (!spec.objective.length && !spec.subjective.length) errors.push('至少需要一道题')
  let no = objectiveCount(spec)
  for (const r of spec.subjective) {
    const name = `第 ${no + 1} 题`
    const max = hasBar(spec, r) ? MAX_BAR_SCORE : MAX_ONLINE_SCORE
    if (!int(r.score, 1, max)) errors.push(`${name}满分须为 1 到 ${max} 的整数${hasBar(spec, r) ? `，打分条共 ${A4.subjective.cells} 格` : ''}`)
    if (r.kind === 'blank') {
      if (!int(r.count, 1, 40)) errors.push(`${name}起的空数须为 1 到 40`)
      if (!int(r.perRow, 1, 5)) errors.push(`${name}起的每行空数须为 1 到 5`)
    } else {
      if (r.count !== 1) errors.push(`${name}的题数须为 1`)
      if (!(r.height >= MIN_HEIGHT && r.height <= 500)) errors.push(`${name}高度须在 ${MIN_HEIGHT} 到 500 mm 之间`)
      if (r.lineGap !== undefined && !(r.lineGap >= 6 && r.lineGap <= 30)) errors.push(`${name}的横线间距须在 6 到 30 mm 之间`)
    }
    no += r.count
  }
  return errors
}

/** 由同一份数据同时生成绘图指令和识别模板，两者不会错开。copy 为份号，只影响印出的编号和二维码 */
export function layoutSheet(cardId: string, spec: SheetSpec, copy = 1): SheetLayout {
  const errors = validateSpec(spec)
  if (errors.length) throw new LayoutError(errors.join('；'))
  if (!Number.isInteger(copy) || copy < 1 || copy > MAX_COPY) throw new LayoutError(`份号须为 1 到 ${MAX_COPY}`)

  const st = STYLES[spec.style]
  const isUnified = spec.style === 'unified'
  const { x0, x1 } = A4
  let prims: Prim[] = []
  const pages = [prims]
  const fill = (rect: Rect) => prims.push({ t: 'fill', rect })
  const box = (rect: Rect, sw: number = A4.line) => prims.push({ t: 'box', rect, sw })
  const line = (ax: number, ay: number, bx: number, by: number, sw: number = A4.line) => prims.push({ t: 'line', x1: ax, y1: ay, x2: bx, y2: by, sw })
  /** cy 为字形的视觉中线 */
  const text = (s: string, x: number, cy: number, size: number, opt: { font?: FontId; bold?: boolean; anchor?: 'start' | 'middle' | 'end' } = {}) => {
    const font = opt.font ?? 'song'
    prims.push({ t: 'text', x, y: cy + size * (font === 'song' ? 0.373 : 0.331), text: s, size, font, bold: opt.bold ?? false, anchor: opt.anchor ?? 'start' })
  }
  const heading = (s: string, y: number) => text(s, x0 + A4.heading.x, y, A4.heading.size, { bold: true })

  const serial = `${cardId}-${copyText(copy)}`
  const template: SheetTemplate['pages'] = []
  /** 每页都有四角定位块和二维码；统考版左侧另有一列竖条 */
  const startPage = (qr: { x: number; y: number; size: number }) => {
    const no = pages.length
    const locators = (['TL', 'TR', 'BL', 'BR'] as const).map((id) => ({ id, ...A4.locators[id] }))
    const mk = UNIFIED_HEAD.marks
    const markers = isUnified ? mk.cy.map((cy) => ({ x: mk.x, y: cy - mk.h / 2, w: mk.w, h: mk.h })) : []
    for (const { x, y, w, h } of [...locators, ...markers]) fill({ x, y, w, h })
    drawQr(pageCode({ cardId, copy, page: no }), qr, fill)
    template.push({ no, locators, qr: { x: qr.x, y: qr.y, w: qr.size, h: qr.size }, markers })
  }
  startPage(st.qr)

  // 卡头
  const e = A4.examNo
  const examLeft = e.x1 - spec.examNoDigits * e.colW
  const title = spec.title.trim()
  // 月考版的标题在考号左边，统考版的标题在考号上方
  const titleRoom = 2 * Math.min(st.title.cx - st.title.left, (isUnified ? x1 : examLeft - 3) - st.title.cx)
  const titleSize = Math.min(st.title.size, titleRoom / songWidth(title, 1))
  if (titleSize < st.title.minSize) throw new LayoutError('考试标题过长，放不下，请缩短')
  text(title, st.title.cx, st.title.cy, titleSize, { bold: true, anchor: 'middle' })
  const query = spec.showQueryLine ? spec.queryLine.trim() : ''
  const absent = isUnified ? unifiedHead(query) : (monthlyHead(query), null)

  // 准考证号
  const digits: SheetTemplate['examNo']['digits'] = []
  {
    const top = st.examTop
    const w = spec.examNoDigits * e.colW
    const writeTop = top + e.titleRow
    const bubbleTop = writeTop + e.writeRow
    const bottom = top + e.height
    box({ x: examLeft, y: top, w, h: e.height })
    line(examLeft, writeTop, e.x1, writeTop)
    line(examLeft, bubbleTop, e.x1, bubbleTop)
    text('准考证号', examLeft + w / 2, top + e.titleRow / 2, e.titleSize, { anchor: 'middle' })
    for (let d = 0; d < spec.examNoDigits; d++) {
      const x = examLeft + d * e.colW
      const cx = x + e.colW / 2
      if (d > 0) line(x, writeTop, x, bottom)
      const options = Array.from({ length: 10 }, (_, value) => {
        const cy = top + e.firstDy + value * e.pitch
        const half = e.bubble.w / 2
        text('[', cx - half - 0.2 * e.bubbleSize, cy, e.bubbleSize)
        text(String(value), cx, cy, e.bubbleSize, { anchor: 'middle' })
        text(']', cx + half - 0.3 * e.bubbleSize, cy, e.bubbleSize)
        return { value, x: cx - half, y: cy - e.bubble.h / 2, w: e.bubble.w, h: e.bubble.h }
      })
      digits.push({ index: d, write: { x, y: writeTop, w: e.colW, h: e.writeRow }, options })
    }
  }

  // 选择题
  const objective: SheetTemplate['objective'] = []
  const sections: SheetTemplate['sections'] = []
  let cursor: number = st.objective.top
  /** 上一框的下沿；下一框有标题时要隔开 */
  let used = false
  {
    const o = { ...A4.objective, ...st.objective }
    let no = 0
    const groups: { title: string; rows: { row: (typeof spec.objective)[number]; index: number }[] }[] = []
    spec.objective.forEach((row, index) => {
      const t = row.title.trim()
      if (t || !groups.length) groups.push({ title: t, rows: [] })
      groups[groups.length - 1].rows.push({ row, index })
    })
    for (const g of groups) {
      if (used) cursor += o.gap
      const top = cursor
      const nos: number[] = []
      let ax = x0 + o.firstDx
      let y = top + o.firstDy
      let tallest = 0
      let lastCy = y
      for (const { row, index } of g.rows) {
        const span = (row.options - 1) * o.optionPitch
        for (let start = 0; start < row.count; start += row.rows) {
          const n = Math.min(row.rows, row.count - start)
          if (ax + span + o.optionW / 2 > x1 - 2) {
            ax = x0 + o.firstDx
            y += tallest * o.rowPitch + o.batchGap
            tallest = 0
          }
          // 换排的距离按整列算，最后一列不满时也一样
          tallest = Math.max(tallest, row.rows)
          for (let r = 0; r < n; r++) {
            const cy = y + r * o.rowPitch
            lastCy = Math.max(lastCy, cy)
            nos.push(++no)
            text(String(no), ax + o.numberDx, cy + o.numberDy, o.numberSize, { anchor: 'end' })
            const options = Array.from({ length: row.options }, (_, k) => {
              const cx = ax + k * o.optionPitch
              const rect = { x: cx - o.optionW / 2, y: cy - o.optionH / 2, w: o.optionW, h: o.optionH }
              const value = String.fromCharCode(65 + k)
              if (st.bubble === 'box') box(rect, 0.2)
              else brackets(rect).forEach(([ax1, ay1, ax2, ay2]) => line(ax1, ay1, ax2, ay2, 0.16))
              text(value, cx, cy, o.letterSize, { anchor: 'middle' })
              return { value, ...rect }
            })
            objective.push({ no, type: row.kind, row: index, score: row.score, options })
          }
          ax += o.groupGap + span
        }
      }
      const bottom = lastCy + o.padBottom
      if (bottom > A4.bottom) throw new LayoutError('选择题超出正面，请减少题量')
      if (g.title) {
        heading(g.title, top + o.headingDy)
        const note = noteOf(g.rows[0].row)
        if (note) text(note, noteX(g.title), top + o.headingDy, A4.heading.noteSize)
      }
      const rect = { x: x0, y: top, w: x1 - x0, h: bottom - top }
      box(rect)
      sections.push({ title: g.title, box: rect, nos })
      cursor = bottom
      used = true
    }
    if (isUnified && spec.parts.front.show && spec.objective.length) text(spec.parts.front.text.trim(), UNIFIED_HEAD.parts.cx, UNIFIED_HEAD.parts.frontCy, UNIFIED_HEAD.parts.size, { bold: true, anchor: 'middle' })
  }

  // 解答题、填空题、作文
  const s = { ...A4.subjective, ...st.subjective }
  const subjective: SheetTemplate['subjective'] = []
  const room = () => A4.bottom - cursor
  const nextPage = () => {
    if (pages.length === 2) throw new LayoutError('内容超出一张 A4 的正反面，请减小高度或题量')
    pages.push((prims = []))
    startPage(A4.back.qr)
    cursor = A4.top
    used = false
  }
  /** 统考版的反面卷标：非选择题另起一面，顶上印卷标 */
  const startPart = () => {
    const p = UNIFIED_HEAD.parts
    if (pages.length === 1 && objective.length) nextPage()
    if (pages.length === 1) return
    text(spec.parts.back.text.trim(), p.cx, p.backCy, p.size, { bold: true, anchor: 'middle' })
    cursor += p.room
  }
  if (isUnified && spec.parts.back.show && spec.subjective.length) startPart()

  let no = objective.length
  for (const row of spec.subjective) {
    const rowTitle = row.title.trim()
    const height = row.kind === 'blank' ? blankHeight(row) : row.height
    const gap = rowTitle ? (used ? s.gap : pages.length > 1 ? A4.headingRoom : 0) : 0
    const need = gap + height
    // 解答题剩余高度够大时可以拆到背面，填空和作文整块移过去
    if (need > room() + 0.05 && (row.kind !== 'answer' || room() - gap < s.minSplit)) nextPage()
    if (rowTitle) {
      cursor += used ? s.gap : pages.length > 1 ? A4.headingRoom : 0
      heading(rowTitle, cursor + s.headingDy)
    }
    if (row.kind !== 'answer' && height > room() + 0.05) throw new LayoutError(`第 ${no + 1} 题${row.kind === 'blank' ? '起的填空题' : ''}一面放不下，请减小高度或题量`)
    used = true
    const page = pages.length
    const top = cursor

    if (row.kind === 'blank') {
      const w = WRITING.blank
      box({ x: x0, y: top, w: x1 - x0, h: height })
      const regions = [{ page, x: x0, y: top, w: x1 - x0, h: height }]
      const cellW = (x1 - x0 - 2 * w.padX) / row.perRow
      const task = no + 1
      for (let i = 0; i < row.count; i++) {
        no++
        const cx = x0 + w.padX + (i % row.perRow) * cellW
        const base = top + w.firstDy + Math.floor(i / row.perRow) * w.pitch
        const label = `${no}.`
        text(label, cx, base - 1.6, s.labelSize, { font: 'serif' })
        line(cx + serifWidth(label, s.labelSize) + 0.8, base, cx + cellW - w.gap, base)
        const above = i < row.perRow ? w.firstDy - 1 : w.pitch - 3
        subjective.push({ no, task, kind: row.kind, score: row.score, page, bar: null, regions, cell: { x: cx - 0.5, y: base - above, w: cellW - w.gap + 1.5, h: above + 3 } })
      }
      cursor += height
      continue
    }

    no++
    let answerTop = top
    let bar: SheetTemplate['subjective'][number]['bar'] = null
    if (hasBar(spec, row)) {
      bar = drawBar(top, row.score)
      answerTop = top + s.barH
    }
    // 题号和分值
    let lx = x0 + s.labelDx
    for (const [t, font] of [[`${no}.`, 'serif'], ['（', 'song'], [String(row.score), 'serif'], ['分', 'song'], ['）', 'song']] as const) {
      text(t, lx, answerTop + s.labelDy, s.labelSize, { font })
      lx += (font === 'serif' ? serifWidth(t, s.labelSize) : s.labelSize) + s.labelGap
    }
    if (row.kind === 'essay') {
      const w = WRITING.essay
      const step = row.lineGap ?? w.lineGap
      for (let y = answerTop + w.top + step; y <= top + height - w.padBottom + 0.01; y += step) line(x0 + w.padX, y, x1 - w.padX, y)
    }
    const regions: PageRect[] = []
    let rest = height
    for (;;) {
      const h = Math.min(rest, room())
      box({ x: x0, y: cursor, w: x1 - x0, h })
      regions.push({ page: pages.length, x: x0, y: answerTop, w: x1 - x0, h: cursor + h - answerTop })
      cursor += h
      rest -= h
      if (rest <= 0.05) break
      nextPage()
      used = true
      answerTop = cursor
    }
    subjective.push({ no, task: no, kind: row.kind, score: row.score, page, bar, regions, cell: null })
  }

  pages.forEach((page, i) => {
    prims = page
    text(`第${i + 1}页 共${pages.length}页`, A4.footer.cx, A4.footer.cy, A4.footer.size, { anchor: 'middle' })
    text(serial, i ? A4.back.qr.x - 2 : x1, A4.footer.cy, A4.footer.noteSize, { anchor: 'end' })
  })

  return {
    pages,
    copy,
    template: {
      schema: 'gouxw.sheet-template/3',
      cardId,
      title,
      unit: 'mm',
      origin: 'page-top-left',
      paper: { ...A4.paper },
      totalScore: totalScore(spec),
      bubble: st.bubble,
      pages: template,
      examNo: { digits },
      absent,
      sections,
      objective,
      subjective,
      spec: JSON.parse(JSON.stringify(spec)),
    },
  }

  function drawBar(top: number, score: number) {
    const bottom = top + s.barH
    const cy = top + s.barH / 2
    const cellW = (x1 - x0) / s.cells
    line(x0, bottom, x1, bottom)
    const cells: ScoreCell[] = []
    for (let k = 0; k < s.cells; k++) {
      const x = x0 + k * cellW
      if (k > 0) line(x, top, x, bottom)
      const v = s.cells - 2 - k
      const value = v >= 0 && v <= score ? v : null
      if (value !== null) text(String(value), x + cellW / 2, cy + s.digitDy, s.digitSize, { font: 'serif', anchor: 'middle' })
      cells.push({ value, x, y: top, w: cellW, h: s.barH })
    }
    const markers = [x0 - s.markerDx, x1 + s.markerDx].map((cx) => ({ x: cx - s.markerW / 2, y: cy - s.markerH / 2, w: s.markerW, h: s.markerH }))
    markers.forEach(fill)
    return { x: x0, y: top, w: s.cells * cellW, h: s.barH, cells, markers }
  }

  function monthlyHead(query: string) {
    const h = MONTHLY_HEAD
    const o = st.objective
    if (query) text(query, h.query.cx, h.query.cy, h.query.size, { anchor: 'middle' })
    ;['姓名:', '部门:', '考号:'].forEach((t, i) => text(t, h.person.x, h.person.cy[i], h.person.size, { bold: true }))
    // 样张没有的内容，默认关闭
    if (spec.showNotice) MONTHLY_NOTICE.forEach((t, i) => text(t, h.notice.x, h.notice.cy + i * h.notice.pitch, h.notice.size, { bold: i === 0 }))
    if (spec.showExample) {
      const { x, cy, size } = h.example
      text('填涂示例：正确', x, cy, size)
      const bx = x + songWidth('填涂示例：正确', size) + 1.2
      fill({ x: bx, y: cy - o.optionH / 2, w: o.optionW, h: o.optionH })
      text('错误', bx + o.optionW + 3, cy, size)
      const wx = bx + o.optionW + 3 + songWidth('错误', size) + 1.2
      const wrong = [0, 1, 2].map((k) => ({ x: wx + k * A4.objective.optionPitch, y: cy - o.optionH / 2, w: o.optionW, h: o.optionH }))
      wrong.forEach((r) => box(r, 0.2))
      line(wrong[0].x + 1.2, cy, wrong[0].x + 2.2, cy + 0.8)
      line(wrong[0].x + 2.2, cy + 0.8, wrong[0].x + 3.8, cy - 0.8)
      line(wrong[1].x + 1.5, cy - 0.8, wrong[1].x + 3.4, cy + 0.8)
      line(wrong[1].x + 3.4, cy - 0.8, wrong[1].x + 1.5, cy + 0.8)
      line(wrong[2].x + 0.8, cy, wrong[2].x + 4.1, cy)
    }
  }

  /** 返回缺考标记框的位置 */
  function unifiedHead(query: string): Rect | null {
    const h = UNIFIED_HEAD
    if (query) {
      // 括号里的说明另起一行，与样张相同
      const cut = query.search(/[(（]/)
      const lines = cut > 0 ? [query.slice(0, cut), query.slice(cut)] : [query]
      lines.forEach((t, i) => text(t, h.query.cx, h.query.cy + i * h.query.pitch, h.query.size, { anchor: 'middle' }))
    }
    const p = h.person
    const labelW = songWidth('姓名:', p.size) + 0.5
    ;(['姓名:', '部门:', '考号:'] as const).forEach((t, i) => {
      const x = p.x + (i % 2) * (labelW + p.line + p.gap)
      const cy = p.cy[i >> 1]
      text(t, x, cy, p.size, { bold: true })
      line(x + labelW, cy + 2.1, x + labelW + p.line, cy + 2.1)
    })
    if (spec.showNotice) {
      const n = h.notice
      box({ x: n.x, y: n.y, w: n.w, h: n.h })
      text('注意事项', n.x + n.w / 2, n.titleCy, 4, { bold: true, anchor: 'middle' })
      UNIFIED_NOTICE.forEach((t, i) => text(t, n.x + 1.5, n.cy + i * n.pitch, n.size))
    }
    if (!spec.showExample && !spec.showAbsent) return null
    const x = h.example
    const cy = x.y + x.h / 2
    box({ x: x.x, y: x.y, w: x.w, h: x.h })
    if (spec.showExample) {
      text('正确填涂', x.x + 0.8, cy, 3.2, { bold: true })
      fill({ x: x.okX, y: cy - x.boxH / 2, w: x.boxW, h: x.boxH })
    }
    if (!spec.showAbsent) return null
    text('缺考标记', x.absentX, cy, 3.2, { bold: true })
    text('考生禁填', x.absentX + 14, cy, 2.4)
    const rect = { x: x.absentBoxX, y: cy - x.boxH / 2, w: x.boxW, h: x.boxH }
    box(rect, 0.2)
    return rect
  }
}

/** 方括号画成线，识别时可以按它对齐：左右两条竖线和上下的短横 */
export function brackets(r: Rect): [number, number, number, number][] {
  const lip = 0.8
  const [l, t, rr, b] = [r.x, r.y, r.x + r.w, r.y + r.h]
  return [[l, t, l, b], [rr, t, rr, b], [l, t, l + lip, t], [l, b, l + lip, b], [rr - lip, t, rr, t], [rr - lip, b, rr, b]]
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
