import { type DBSchema, openDB } from 'idb'
import { DEFAULT_COMMUNITY } from './org'
import type { Resolved } from './scan/grade'
import { DEFAULT_RULES, type Mark, type Rules } from './scan/marks'
import type { FailureCode, PageReading } from './scan/types'
import type { PageCode } from './sheet/code'
import { DEFAULT_SPEC, newCardId } from './sheet/defaults'
import { validateSpec } from './sheet/layout'
import type { SheetSpec, SheetTemplate, StyleId } from './sheet/types'
import { upgradeSpec, upgradeTemplate } from './sheet/upgrade'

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
  /** 选择题答案，锁定后仍可改；多选题为按字母顺序排列的多个字母 */
  answers: string[]
  rules: Rules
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

/** 改分日志，只增不改。copy 为 0 表示影响整场，例如改标准答案 */
export interface Log {
  id?: number
  cardId: string
  copy: number
  at: number
  by: string
  /** 哪一项，例如“第 31 题”“考号” */
  item: string
  from: string
  to: string
  reason: string
}
export type LogEntry = Omit<Log, 'id' | 'at'>

interface Schema extends DBSchema {
  cards: { key: string; value: Card }
  settings: { key: string; value: string }
  scans: { key: string; value: Scan; indexes: { cardId: string } }
  failed: { key: string; value: Failed }
  marks: { key: string; value: Mark; indexes: { cardId: string } }
  logs: { key: number; value: Log; indexes: { cardId: string } }
}

const db = openDB<Schema>('gouxw', 3, {
  async upgrade(d, from, _, tx) {
    if (from < 1) {
      d.createObjectStore('cards', { keyPath: 'id' })
      d.createObjectStore('settings')
    }
    if (from < 2) {
      d.createObjectStore('scans', { keyPath: 'id' }).createIndex('cardId', 'cardId')
      d.createObjectStore('failed', { keyPath: 'id' })
    }
    d.createObjectStore('marks', { keyPath: 'id' }).createIndex('cardId', 'cardId')
    d.createObjectStore('logs', { keyPath: 'id', autoIncrement: true }).createIndex('cardId', 'cardId')
    const cards = tx.objectStore('cards')
    for (const c of await cards.getAll()) {
      // 第 1 版是 A3 卡，没有正式印过，改成 A4 后按草稿处理；第 2 版的卡已经印出，保留原来的坐标
      const draft = from < 2 ? { lockedAt: null, template: null, issued: 0, answers: [], imported: false } : { template: c.template && upgradeTemplate(c.template) }
      await cards.put({ ...c, rules: { ...DEFAULT_RULES }, spec: upgradeSpec(c.spec), ...draft })
    }
  },
  blocked: () => alert('请先关闭本系统的其他标签页，再刷新这一页'),
  // 另一个标签页要升级数据库时让出来，否则它打不开
  blocking: (_, __, e) => (e.target as IDBDatabase).close(),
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
  const tx = (await db).transaction(['cards', 'scans', 'marks', 'logs'], 'readwrite')
  await tx.objectStore('cards').delete(id)
  for (const name of ['scans', 'marks', 'logs'] as const) for (const key of await tx.objectStore(name).index('cardId').getAllKeys(id)) await tx.objectStore(name).delete(key as never)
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
/** 改人工结论，同时记日志；两者在一个事务里，不会只成一半 */
export async function saveResolved(id: string, resolved: Resolved, log: LogEntry): Promise<void> {
  const tx = (await db).transaction(['scans', 'logs'], 'readwrite')
  const scans = tx.objectStore('scans')
  const scan = await scans.get(id)
  if (scan) {
    await scans.put({ ...scan, resolved: plain(resolved) })
    await tx.objectStore('logs').add({ ...log, at: Date.now() })
  }
  await tx.done
}
export async function removeScan(id: string): Promise<void> {
  await (await db).delete('scans', id)
}

export async function listMarks(cardId: string): Promise<Mark[]> {
  return (await db).getAllFromIndex('marks', 'cardId', cardId)
}
/** 存一次评分。另一个标签页里别人已经评过同一项时拒绝，不覆盖 */
export async function saveMark(mark: Mark, log: LogEntry): Promise<void> {
  const tx = (await db).transaction(['marks', 'logs'], 'readwrite')
  const marks = tx.objectStore('marks')
  const old = await marks.get(mark.id)
  if (old && old.by !== mark.by) {
    await tx.done
    throw new Error(`这一份刚刚已由 ${old.by} 评过，没有覆盖`)
  }
  await marks.put(plain(mark))
  await tx.objectStore('logs').add({ ...log, at: Date.now() })
  await tx.done
}
export async function listLogs(cardId: string): Promise<Log[]> {
  return (await (await db).getAllFromIndex('logs', 'cardId', cardId)).reverse()
}
export async function addLog(log: LogEntry): Promise<void> {
  await (await db).add('logs', { ...log, at: Date.now() })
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

export async function getReviewer(): Promise<string> {
  return (await (await db).get('settings', 'reviewer')) ?? ''
}
export async function setReviewer(name: string): Promise<void> {
  await (await db).put('settings', name, 'reviewer')
}

export function createCard(from: Card | StyleId): Card {
  const now = Date.now()
  const copy = typeof from === 'string' ? null : from
  const spec = copy ? plain(copy.spec) : DEFAULT_SPEC[from as StyleId]()
  return { id: newCardId(), spec, createdAt: now, updatedAt: now, lockedAt: null, template: null, issued: 0, answers: [], rules: copy ? { ...copy.rules } : { ...DEFAULT_RULES }, imported: false, copiedFrom: copy?.id ?? null }
}

/** 由另一台设备下载的坐标模板还原出一张只用于识别的卡 */
export function cardFromTemplate(text: string): Card {
  let t: SheetTemplate
  try {
    t = JSON.parse(text)
  } catch {
    throw new Error('这不是坐标模板文件')
  }
  // 阶段②下载的模板是第 2 版，换成现在的格式再用
  if (/^gouxw\.sheet-template\/[23]$/.test(t?.schema)) t = upgradeTemplate(t)
  else throw new Error('这不是坐标模板文件，或版本不对')
  if (!/^[2-9A-HJ-NP-Z]{8}$/.test(t.cardId) || !t.spec || validateSpec(t.spec).length || !t.pages?.length || !t.objective || !t.subjective) throw new Error('坐标模板内容不完整')
  const now = Date.now()
  return { id: t.cardId, spec: t.spec, createdAt: now, updatedAt: now, lockedAt: now, template: t, issued: 0, answers: [], rules: { ...DEFAULT_RULES }, imported: true, copiedFrom: null }
}
