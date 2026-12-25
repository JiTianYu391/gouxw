import cvReady from '@techstark/opencv-js'
import type { SheetTemplate } from '../sheet/types'
import { type Options, type Outcome, recognizePage } from './recognize'

export interface Job { id: number; bitmap: ImageBitmap; templates: SheetTemplate[]; options: Options }
export type Result = Outcome extends infer O ? (O extends { view: unknown } ? Omit<O, 'view'> : O) : never
export interface Reply { id: number; result?: Result; image?: Blob; error?: string }

/** 输入图像的长边上限；A4 长边 297 mm，约 270 DPI */
const LONG_EDGE = 3200

async function run({ bitmap, templates, options }: Job): Promise<Omit<Reply, 'id'>> {
  const cv = await cvReady
  const k = Math.min(1, LONG_EDGE / Math.max(bitmap.width, bitmap.height))
  const canvas = new OffscreenCanvas(Math.round(bitmap.width * k), Math.round(bitmap.height * k))
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.imageSmoothingQuality = 'high'
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  const outcome = recognizePage(cv, ctx.getImageData(0, 0, canvas.width, canvas.height), (id) => templates.find((t) => t.cardId === id), options)
  // 失败时留下原图，成功时留下矫正后的图
  if (!outcome.ok) return { result: outcome, image: await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.85 }) }
  const { view, ...result } = outcome
  const out = new OffscreenCanvas(view!.width, view!.height)
  out.getContext('2d')!.putImageData(new ImageData(view!.data as Uint8ClampedArray<ArrayBuffer>, view!.width, view!.height), 0, 0)
  return { result, image: await out.convertToBlob({ type: 'image/jpeg', quality: 0.85 }) }
}

self.onmessage = async (e: MessageEvent<Job>) => {
  const { id } = e.data
  try {
    self.postMessage({ id, ...(await run(e.data)) } satisfies Reply)
  } catch (error) {
    self.postMessage({ id, error: error instanceof Error ? error.message : String(error) } satisfies Reply)
  }
}
