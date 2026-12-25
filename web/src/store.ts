import { openDB, type DBSchema } from 'idb'
import { newCardId, sampleSpec } from './sheet/defaults'
import type { SheetSpec } from './sheet/types'

export interface Card {
  id: string
  spec: SheetSpec
  createdAt: number
  updatedAt: number
  /** 首次下载的时间；有值即结构已锁定 */
  lockedAt: number | null
  copiedFrom: string | null
}

interface Schema extends DBSchema {
  cards: { key: string; value: Card }
  settings: { key: string; value: string }
}

const db = openDB<Schema>('gouxw', 1, {
  upgrade(d) {
    d.createObjectStore('cards', { keyPath: 'id' })
    d.createObjectStore('settings')
  },
})

export const DEFAULT_COMMUNITY = '【社区名称】'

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

export async function removeCard(id: string): Promise<void> {
  await (await db).delete('cards', id)
}

export async function getCommunity(): Promise<string> {
  return (await (await db).get('settings', 'community')) ?? DEFAULT_COMMUNITY
}

export async function setCommunity(name: string): Promise<void> {
  await (await db).put('settings', name, 'community')
}

export function createCard(community: string, from?: Card): Card {
  const now = Date.now()
  const spec = from ? plain(from.spec) : sampleSpec()
  if (!from) spec.queryLine = spec.queryLine.replaceAll(DEFAULT_COMMUNITY, community)
  return { id: newCardId(), spec, createdAt: now, updatedAt: now, lockedAt: null, copiedFrom: from?.id ?? null }
}
