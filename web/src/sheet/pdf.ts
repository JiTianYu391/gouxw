import fontkit from '@pdf-lib/fontkit'
import {
  LineCapStyle, PDFDocument, type PDFFont, type PDFPage, popGraphicsState, pushGraphicsState, rgb,
  setLineWidth, setStrokingGrayscaleColor, setTextRenderingMode, TextRenderingMode,
} from 'pdf-lib'
import { BOLD_STROKE, type FontFile } from './fonts'
import type { Prim, SheetLayout } from './types'

const PT = 72 / 25.4
const BLACK = rgb(0, 0, 0)

export class MissingGlyphError extends Error {
  constructor(public chars: string[]) {
    super(`字库里没有这些字：${chars.join(' ')}`)
  }
}

/** 生成矢量 PDF：线条和色块为矢量，文字嵌入子集字体。每份占一到两页，双面打印时正反面相对 */
export async function renderPdf(layouts: SheetLayout[], load: (id: FontFile) => Promise<Uint8Array>): Promise<Uint8Array> {
  const { paper, title, cardId } = layouts[0].template
  const doc = await PDFDocument.create()
  doc.registerFontkit(fontkit)
  doc.setTitle(`${title} 答题卡`, { showInWindowTitleBar: true })
  doc.setSubject(cardId)
  const Y = (mm: number) => (paper.h - mm) * PT

  const embedded = new Map<FontFile, { font: PDFFont; set: Set<number> }>()
  const use = async (id: FontFile) => {
    let f = embedded.get(id)
    if (!f) {
      const font = await doc.embedFont(await load(id), { subset: true })
      embedded.set(id, (f = { font, set: new Set(font.getCharacterSet()) }))
    }
    return f
  }

  const missing = new Set<string>()
  const draw = async (page: PDFPage, p: Prim) => {
    if (p.t === 'fill') {
      const { x, y, w, h } = p.rect
      page.drawRectangle({ x: x * PT, y: Y(y + h), width: w * PT, height: h * PT, color: BLACK })
    } else if (p.t === 'box') {
      const { x, y, w, h } = p.rect
      page.drawRectangle({ x: x * PT, y: Y(y + h), width: w * PT, height: h * PT, borderColor: BLACK, borderWidth: p.sw * PT })
    } else if (p.t === 'line') {
      page.drawLine({ start: { x: p.x1 * PT, y: Y(p.y1) }, end: { x: p.x2 * PT, y: Y(p.y2) }, thickness: p.sw * PT, color: BLACK, lineCap: LineCapStyle.Butt })
    } else {
      // 按字体切段：基本字库没有的字改用扩展字库
      const runs: { font: PDFFont; text: string }[] = []
      for (const ch of p.text) {
        const cp = ch.codePointAt(0)!
        let f = await use(p.font === 'serif' ? 'serif' : 'base')
        if (!f.set.has(cp)) {
          f = await use('ext')
          if (!f.set.has(cp)) {
            missing.add(ch)
            continue
          }
        }
        const last = runs[runs.length - 1]
        if (last?.font === f.font) last.text += ch
        else runs.push({ font: f.font, text: ch })
      }
      const size = p.size * PT
      const width = runs.reduce((s, r) => s + r.font.widthOfTextAtSize(r.text, size), 0)
      let x = p.x * PT - (p.anchor === 'middle' ? width / 2 : p.anchor === 'end' ? width : 0)
      if (p.bold) {
        page.pushOperators(pushGraphicsState(), setTextRenderingMode(TextRenderingMode.FillAndOutline), setLineWidth(size * BOLD_STROKE), setStrokingGrayscaleColor(0))
      }
      for (const r of runs) {
        page.drawText(r.text, { x, y: Y(p.y), size, font: r.font, color: BLACK })
        x += r.font.widthOfTextAtSize(r.text, size)
      }
      if (p.bold) page.pushOperators(popGraphicsState())
    }
  }
  for (const prims of layouts.flatMap((l) => l.pages)) {
    const page = doc.addPage([paper.w * PT, paper.h * PT])
    for (const p of prims) await draw(page, p)
  }
  if (missing.size) throw new MissingGlyphError([...missing])
  return doc.save()
}
