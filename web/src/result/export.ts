import type { Sheet } from '../scan/sheets'
import { A4 } from '../sheet/metrics'
import type { SheetTemplate } from '../sheet/types'
import { openImage } from '../store'
import { INK_OPACITY } from './ink'
import { overlay } from './overlay'

/** 导出图的分辨率，与识别后保存的图相同 */
const SCALE = 8

/** 把批改痕迹画到一页扫描图上 */
async function drawPage(ctx: CanvasRenderingContext2D, t: SheetTemplate, sheet: Sheet, page: number, x: number) {
  const scan = sheet.pages[page - 1][0]
  const { w, h } = A4.paper
  ctx.setTransform(SCALE, 0, 0, SCALE, x * SCALE, 0)
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, w, h)
  if (scan) {
    const image = await createImageBitmap(await openImage(scan.view))
    ctx.drawImage(image, 0, 0, w, h)
    image.close()
  }
  ctx.globalAlpha = INK_OPACITY
  ctx.lineCap = ctx.lineJoin = 'round'
  for (const s of overlay(t, sheet.grade, sheet.total, page)) {
    ctx.strokeStyle = s.color
    ctx.lineWidth = s.width
    ctx.stroke(new Path2D(s.d))
  }
  ctx.globalAlpha = 1
}

function canvasOf(w: number, h: number) {
  const canvas = document.createElement('canvas')
  canvas.width = w * SCALE
  canvas.height = h * SCALE
  return canvas
}
const toJpeg = (c: HTMLCanvasElement) => new Promise<Blob>((ok, bad) => c.toBlob((b) => (b ? ok(b) : bad(new Error('图片生成失败'))), 'image/jpeg', 0.88))

/** 一份答卷的结果图，正反面左右并排，与样张的样子相同 */
export async function resultImage(t: SheetTemplate, sheet: Sheet): Promise<Blob> {
  const canvas = canvasOf(A4.paper.w * sheet.pages.length, A4.paper.h)
  const ctx = canvas.getContext('2d')!
  for (let i = 0; i < sheet.pages.length; i++) await drawPage(ctx, t, sheet, i + 1, i * A4.paper.w)
  return toJpeg(canvas)
}

/** 全部结果图合成一个 PDF，每面一页 */
export async function resultPdf(t: SheetTemplate, sheets: Sheet[], progress: (done: number) => void): Promise<Blob> {
  const { PDFDocument } = await import('pdf-lib')
  const doc = await PDFDocument.create()
  doc.setTitle(`${t.title} 结果图`)
  const canvas = canvasOf(A4.paper.w, A4.paper.h)
  const ctx = canvas.getContext('2d')!
  const pt = 72 / 25.4
  const size: [number, number] = [A4.paper.w * pt, A4.paper.h * pt]
  for (const [i, sheet] of sheets.entries()) {
    for (let p = 1; p <= sheet.pages.length; p++) {
      if (!sheet.pages[p - 1][0]) continue
      await drawPage(ctx, t, sheet, p, 0)
      const image = await doc.embedJpg(await (await toJpeg(canvas)).arrayBuffer())
      doc.addPage(size).drawImage(image, { x: 0, y: 0, width: size[0], height: size[1] })
    }
    progress(i + 1)
  }
  return new Blob([(await doc.save()) as BlobPart], { type: 'application/pdf' })
}
