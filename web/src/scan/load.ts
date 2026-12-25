/** 按文件内容判断类型，逐页给出图像；PDF 每页一张 */
export async function* loadPages(file: Blob): AsyncGenerator<{ page: number; count: number; bitmap: ImageBitmap }> {
  const head = new TextDecoder('latin1').decode(await file.slice(0, 1024).arrayBuffer())
  if (!head.includes('%PDF-')) {
    // 手机照片的方向记在 EXIF 里
    yield { page: 1, count: 1, bitmap: await createImageBitmap(file, { imageOrientation: 'from-image' }) }
    return
  }
  const [pdfjs, { default: workerSrc }] = await Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')])
  pdfjs.GlobalWorkerOptions.workerSrc = workerSrc
  // 扫描仪常用的 JBIG2、JPEG 2000 压缩要靠这些 wasm 解码
  const wasmUrl = new URL('pdfjs/', document.baseURI).href
  const task = pdfjs.getDocument({ data: await file.arrayBuffer(), wasmUrl })
  const doc = await task.promise
  try {
    for (let page = 1; page <= doc.numPages; page++) {
      const p = await doc.getPage(page)
      const base = p.getViewport({ scale: 1 })
      const viewport = p.getViewport({ scale: 3200 / Math.max(base.width, base.height) })
      const canvas = document.createElement('canvas')
      canvas.width = Math.round(viewport.width)
      canvas.height = Math.round(viewport.height)
      await p.render({ canvas, viewport }).promise
      yield { page, count: doc.numPages, bitmap: await createImageBitmap(canvas) }
      p.cleanup()
    }
  } finally {
    await task.destroy()
  }
}
