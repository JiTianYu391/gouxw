import type { SheetTemplate } from '../sheet/types'
import type { Options } from './recognize'
import type { Job, Reply, Result } from './worker'

let worker: Worker | null = null
let next = 0
const waiting = new Map<number, { resolve: (r: Reply) => void; reject: (e: Error) => void }>()

function start(): Worker {
  const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
  w.onmessage = (e: MessageEvent<Reply>) => {
    waiting.get(e.data.id)?.resolve(e.data)
    waiting.delete(e.data.id)
  }
  // 线程崩溃（例如内存不足）时让等待中的任务都报错，下次重新启动
  w.onerror = (e) => {
    waiting.forEach((p) => p.reject(new Error(e.message || '识别程序出错')))
    waiting.clear()
    w.terminate()
    worker = null
  }
  return w
}

/** 在后台线程识别一页，不卡住页面 */
export async function recognizeInWorker(bitmap: ImageBitmap, templates: SheetTemplate[], options: Options): Promise<{ result: Result; image: Blob }> {
  worker ??= start()
  const id = next++
  const reply = await new Promise<Reply>((resolve, reject) => {
    waiting.set(id, { resolve, reject })
    worker!.postMessage({ id, bitmap, templates: JSON.parse(JSON.stringify(templates)), options } satisfies Job, [bitmap])
  })
  if (!reply.result || !reply.image) throw new Error(reply.error ?? '识别程序出错')
  return { result: reply.result, image: reply.image }
}
