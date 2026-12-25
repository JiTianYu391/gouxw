import { type DBSchema, openDB } from 'idb'
import { DEFAULT_COMMUNITY } from './org'
import type { Resolved } from './scan/grade'
import type { FailureCode, PageReading } from './scan/types'
import type { PageCode } from './sheet/code'
import { newCardId, sampleSpec } from './sheet/defaults'
import { validateSpec } from './sheet/layout'
import type { SheetSpec, SheetTemplate } from './sheet/types'

export interface Card {
  id: string
  spec: SheetSpec
  createdAt: number
  updatedAt: number
  /** 首次下载的时间；有值即结构已锁定 */
  lockedAt: number | null
  /** 锁定时的坐标模板。以后程序改了版式，已印出的卡仍按它识别 */
  template: SheetTemplate | null
  /** 已印到第几份，下次接着编号 */
  issued: number
  /** 单选答案，锁定后仍可改 */
  answers: string[]
  /** 从别的设备导入的卡只用于识别，不能再印，否则编号会重复 */
  imported: boolean
  copiedFrom: string | null
}

/** 识别成功的一页 */
export interface Scan extends PageCode {
  id: string
  fileName: string
  createdAt: number
  /** 矫正后的图像，JPEG */
  view: Blob
  reading: PageReading
  resolved: Resolved
}

/** 识别失败的一页，留着原图以便指定后重试 */
export interface Failed {
  id: string
  fileName: string
  createdAt: number
  failure: FailureCode
  detail: string | null
  code: PageCode | null
  source: Blob | null
}

interface Schema extends DBSchema {
  cards: { key: string; value: Card }
  settings: { key: string; value: string }
  scans: { key: string; value: Scan; indexes: { cardId: string } }
  failed: { key: string; value: Failed }
}

const db = openDB<Schema>('gouxw', 2, {
  async upgrade(d, from, _, tx) {
    if (from < 1) {
      d.createObjectStore('cards', { keyPath: 'id' })
      d.createObjectStore('settings')
    } else {
      // 第 1 版是 A3 卡，没有正式印过，改成 A4 后按草稿处理
      const cards = tx.objectStore('cards')
      for (const c of await cards.getAll()) await cards.put({ ...c, lockedAt: null, template: null, issued: 0, answers: [], imported: false })
    }
    d.createObjectStore('scans', { keyPath: 'id' }).createIndex('cardId', 'cardId')
    d.createObjectStore('failed', { keyPath: 'id' })
  },
})

const plain = <T>(v: T): T => JSON.parse(JSON.stringify(v))

export async function listCards(): Promise<Card[]> {
  return (await (await db).getAll('cards')).sort((a, b) => b.createdAt - a.createdAt)
}

/** 已锁定的卡在存储层也拒绝改结构，不只依赖界面禁用 */
export async function saveCard(card: Card): Promise<void> {
  const tx = (await db).transaction('cards', 'readwrite')
  const old = await tx.store.get(card.id)
  if (old?.lockedAt && JSON.stringify(old.spec) !== JSON.stringify(card.spec)) {
    await tx.done
    throw new Error('这张卡已下载并锁定，请复制为新卡后再改')
  }
  await tx.store.put(plain(card))
  await tx.done
}

/** 领取接下来的 n 个份号，返回第一个。在一个事务里读写，两个标签页同时下载也不会重号 */
export async function issueCopies(id: string, n: number): Promise<number> {
  const tx = (await db).transaction('cards', 'readwrite')
  const card = await tx.store.get(id)
  if (!card) throw new Error('这张卡已被删除')
  const first = card.issued + 1
  card.issued += n
  await tx.store.put(card)
  await tx.done
  return first
}

export async function removeCard(id: string): Promise<void> {
  const tx = (await db).transaction(['cards', 'scans'], 'readwrite')
  await tx.objectStore('cards').delete(id)
  for (const key of await tx.objectStore('scans').index('cardId').getAllKeys(id)) await tx.objectStore('scans').delete(key)
  await tx.done
}

export async function countScans(cardId: string): Promise<number> {
  return (await db).countFromIndex('scans', 'cardId', cardId)
}

export async function listScans(cardId: string): Promise<Scan[]> {
  return (await (await db).getAllFromIndex('scans', 'cardId', cardId)).sort((a, b) => a.createdAt - b.createdAt)
}
export async function addScan(scan: Scan): Promise<void> {
  await (await db).put('scans', scan)
}
export async function saveResolved(id: string, resolved: Resolved): Promise<void> {
  const tx = (await db).transaction('scans', 'readwrite')
  const scan = await tx.store.get(id)
  if (scan) await tx.store.put({ ...scan, resolved: plain(resolved) })
  await tx.done
}
export async function removeScan(id: string): Promise<void> {
  await (await db).delete('scans', id)
}

export async function listFailed(): Promise<Failed[]> {
  return (await (await db).getAll('failed')).sort((a, b) => a.createdAt - b.createdAt)
}
export async function addFailed(f: Failed): Promise<void> {
  await (await db).put('failed', f)
}
export async function removeFailed(id: string): Promise<void> {
  await (await db).delete('failed', id)
}

export async function getCommunity(): Promise<string> {
  return (await (await db).get('settings', 'community')) ?? DEFAULT_COMMUNITY
}
export async function setCommunity(name: string): Promise<void> {
  await (await db).put('settings', name, 'community')
}

export function createCard(from?: Card): Card {
  const now = Date.now()
  const spec = from ? plain(from.spec) : sampleSpec()
  return { id: newCardId(), spec, createdAt: now, updatedAt: now, lockedAt: null, template: null, issued: 0, answers: [], imported: false, copiedFrom: from?.id ?? null }
}

/** 由另一台设备下载的坐标模板还原出一张只用于识别的卡 */
export function cardFromTemplate(text: string): Card {
  let t: SheetTemplate
  try {
    t = JSON.parse(text)
  } catch {
    throw new Error('这不是坐标模板文件')
  }
  if (t?.schema !== 'gouxw.sheet-template/2') throw new Error('这不是坐标模板文件，或版本不对')
  if (!/^[2-9A-HJ-NP-Z]{8}$/.test(t.cardId) || !t.spec || validateSpec(t.spec).length || !t.pages?.length || !t.objective || !t.subjective) throw new Error('坐标模板内容不完整')
  const now = Date.now()
  return { id: t.cardId, spec: t.spec, createdAt: now, updatedAt: now, lockedAt: now, template: t, issued: 0, answers: [], imported: true, copiedFrom: null }
}
