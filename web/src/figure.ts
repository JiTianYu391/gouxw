import type { Figure } from './exam/question'

/** 配图的长边上限；印在试卷上最宽 100 mm，这个尺寸约 300 DPI */
const LONG = 1200

/** 图片缩到够用的大小，存成 data 地址，跟着题目走 */
export async function readFigure(file: File): Promise<Figure> {
  let image: ImageBitmap
  try {
    image = await createImageBitmap(file)
  } catch {
    throw new Error('打不开这张图，请用 PNG 或 JPG')
  }
  const k = Math.min(1, LONG / Math.max(image.width, image.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(image.width * k)
  canvas.height = Math.round(image.height * k)
  const ctx = canvas.getContext('2d')!
  ctx.imageSmoothingQuality = 'high'
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
  image.close()
  // 截图用 PNG 清楚，照片用 JPEG 省空间
  return { src: file.type === 'image/png' ? canvas.toDataURL('image/png') : canvas.toDataURL('image/jpeg', 0.88), w: canvas.width, h: canvas.height }
}
