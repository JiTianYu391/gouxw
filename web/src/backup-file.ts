import { type Lock, seal, unseal } from './crypto'
import type { Row } from './store'

/**
 * 备份文件：文件头（明文，含各账号的加密锁，不含密码）+ 逐条加密的记录 + 结尾标记。
 * 记录用主密钥加密，要用备份时的管理员密码或恢复码才能打开；少了、换了顺序或改了一处都会被发现。
 */
const MAGIC = 'GOUXW-BACKUP-1\n'

export interface Header { id: string; version: number; at: number; staff: { name: string; admin: boolean; lock: Lock }[]; recovery: Lock | null }

type Bin = { $bin: number; type?: string }
/** 把含图片和字节的对象拆成 JSON 加几段字节 */
export async function pack(value: unknown): Promise<Uint8Array<ArrayBuffer>> {
  const parts: Uint8Array[] = []
  const walk = async (v: unknown): Promise<unknown> => {
    if (v instanceof Uint8Array) return { $bin: parts.push(v) - 1 } satisfies Bin
    if (v instanceof Blob) {
      const i = parts.push(new Uint8Array(await v.arrayBuffer())) - 1
      return { $bin: i, type: v.type } satisfies Bin
    }
    if (Array.isArray(v)) return Promise.all(v.map(walk))
    if (v && typeof v === 'object') return Object.fromEntries(await Promise.all(Object.entries(v).map(async ([k, x]) => [k, await walk(x)] as const)))
    return v
  }
  const body = await walk(value)
  const head = new TextEncoder().encode(JSON.stringify({ body, sizes: parts.map((p) => p.length) }))
  return join([u32(head.length), head, ...parts])
}
export function unpack(data: Uint8Array): unknown {
  const n = new DataView(data.buffer, data.byteOffset).getUint32(0)
  const { body, sizes } = JSON.parse(new TextDecoder().decode(data.subarray(4, 4 + n))) as { body: unknown; sizes: number[] }
  let at = 4 + n
  const parts = sizes.map((s) => data.slice(at, (at += s)))
  const walk = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(walk)
    if (v && typeof v === 'object') {
      if ('$bin' in v) {
        const { $bin, type } = v as Bin
        return type === undefined ? parts[$bin] : new Blob([parts[$bin]], { type })
      }
      return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]))
    }
    return v
  }
  return walk(body)
}
function u32(n: number) {
  const b = new Uint8Array(4)
  new DataView(b.buffer).setUint32(0, n)
  return b
}
function join(parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0))
  let at = 0
  for (const p of parts) (out.set(p, at), (at += p.length))
  return out
}

export async function encode(header: Header, key: CryptoKey, rows: AsyncIterable<Row>): Promise<Blob> {
  const head = await pack(header)
  let parts: BlobPart[] = [MAGIC, u32(head.length), head]
  let n = 0
  let size = 0
  const add = async (v: unknown) => {
    const { iv, data } = await seal(key, await pack(v), `${header.id}:${n++}`)
    parts.push(u32(data.length), iv, data)
    // 攒到一定大小就交给浏览器管理，图片多时不会撑爆内存
    if ((size += data.length) > 32e6) ((parts = [new Blob(parts)]), (size = 0))
  }
  for await (const r of rows) await add(r)
  await add({ end: n })
  return new Blob(parts)
}

export async function readHeader(file: Blob): Promise<{ header: Header; start: number }> {
  const bad = new Error('这不是本系统的备份文件')
  const m = MAGIC.length
  if ((await file.slice(0, m).text()) !== MAGIC) throw bad
  const n = await size(file, m)
  try {
    return { header: unpack(new Uint8Array(await file.slice(m + 4, m + 4 + n).arrayBuffer())) as Header, start: m + 4 + n }
  } catch {
    throw bad
  }
}
const size = async (file: Blob, at: number) => {
  const b = await file.slice(at, at + 4).arrayBuffer()
  if (b.byteLength < 4) throw new Error('备份文件不完整')
  return new DataView(b).getUint32(0)
}
export async function* decode(file: Blob, header: Header, start: number, key: CryptoKey): AsyncGenerator<Row> {
  let at = start
  for (let n = 0; ; n++) {
    const len = await size(file, at)
    const block = new Uint8Array(await file.slice(at + 4, at + 16 + len).arrayBuffer())
    at += 16 + len
    let v: Row | { end: number }
    try {
      v = unpack(await unseal(key, { iv: block.slice(0, 12), data: block.slice(12) }, `${header.id}:${n}`)) as typeof v
    } catch {
      throw new Error('备份文件不完整，或者被改动过')
    }
    if ('end' in v) {
      if (v.end !== n || at !== file.size) throw new Error('备份文件不完整，或者被改动过')
      return
    }
    yield v
  }
}
