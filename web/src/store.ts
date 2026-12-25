import { type DBSchema, openDB, type StoreNames } from 'idb'
import type { Lock, Sealed } from './crypto'
import type { Exam } from './exam/compose'
import type { PersonInfo } from './exam/person'
import type { Question } from './exam/question'
import { DEFAULT_COMMUNITY, DEPARTMENTS } from './org'
import type { Resolved } from './scan/grade'
import { DEFAULT_RULES, type Mark, type Rules } from './scan/marks'
import type { FailureCode, PageReading } from './scan/types'
import type { PageCode } from './sheet/code'
import { DEFAULT_SPEC, newCardId } from './sheet/defaults'
import { validateSpec } from './sheet/layout'
import type { SheetSpec, SheetTemplate, StyleId } from './sheet/types'
import { upgradeSpec, upgradeTemplate } from './sheet/upgrade'
import { openImage, sealImage } from './vault'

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
  /** 及格线，占满分的百分比；不填为 60 */
  passLine?: number
  /** 从别的设备导入的卡只用于识别，不能再印，否则编号会重复 */
  imported: boolean
  copiedFrom: string | null
  /** 由哪场考试生成；单独新建的卡为 null */
  examId: string | null
}

/** 识别成功的一页 */
export interface Scan extends PageCode {
  id: string
  fileName: string
  createdAt: number
  /** 矫正后的图像，JPEG，加密存放；阶段④以前存的是没加密的 Blob */
  view: Sealed | Blob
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
  source: Sealed | Blob | null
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

export type StaffRole = 'admin' | 'author' | 'marker'
export const ROLE_NAME: Record<StaffRole, string> = { admin: '管理员', author: '出卷人', marker: '阅卷人' }
export interface Staff {
  /** 用户名，也是日志里的操作人 */
  name: string
  roles: StaffRole[]
  /** 用密码包住的主密钥 */
  lock: Lock
  /** 下次登录必须改密码 */
  mustChange: boolean
  createdAt: number
}
export interface Person extends PersonInfo {
  /** 用密码包住的考生密钥，这位考生的成绩用它加密 */
  lock: Lock
  /** 同一把考生密钥，用主密钥包住：发布成绩和重置密码时要用 */
  key: Sealed
  mustChange: boolean
  createdAt: number
}
/** 已发布给一位考生的成绩，用考生自己的密钥加密 */
export interface Published { id: string; examId: string; examNo: string; at: number; report: Sealed; image: Sealed | null }

export const DB_VERSION = 4
interface Schema extends DBSchema {
  cards: { key: string; value: Card }
  settings: { key: string; value: string | string[] | number | Lock }
  scans: { key: string; value: Scan; indexes: { cardId: string } }
  failed: { key: string; value: Failed }
  marks: { key: string; value: Mark; indexes: { cardId: string } }
  logs: { key: number; value: Log; indexes: { cardId: string } }
  staff: { key: string; value: Staff }
  people: { key: string; value: Person }
  questions: { key: string; value: Question }
  exams: { key: string; value: Exam }
  published: { key: string; value: Published; indexes: { examId: string; examNo: string } }
}

const db = openDB<Schema>('gouxw', DB_VERSION, {
  async upgrade(d, from, _, tx) {
    if (from < 1) {
      d.createObjectStore('cards', { keyPath: 'id' })
      d.createObjectStore('settings')
    }
    if (from < 2) {
      d.createObjectStore('scans', { keyPath: 'id' }).createIndex('cardId', 'cardId')
      d.createObjectStore('failed', { keyPath: 'id' })
    }
    if (from < 3) {
      d.createObjectStore('marks', { keyPath: 'id' }).createIndex('cardId', 'cardId')
      d.createObjectStore('logs', { keyPath: 'id', autoIncrement: true }).createIndex('cardId', 'cardId')
    }
    d.createObjectStore('staff', { keyPath: 'name' })
    d.createObjectStore('people', { keyPath: 'examNo' })
    d.createObjectStore('questions', { keyPath: 'id' })
    d.createObjectStore('exams', { keyPath: 'id' })
    const published = d.createObjectStore('published', { keyPath: 'id' })
    published.createIndex('examId', 'examId')
    published.createIndex('examNo', 'examNo')
    const cards = tx.objectStore('cards')
    for (const c of await cards.getAll()) {
      // 第 1 版是 A3 卡，没有正式印过，改成 A4 后按草稿处理；第 2 版的卡已经印出，保留原来的坐标
      const draft = from < 2 ? { lockedAt: null, template: null, issued: 0, answers: [], imported: false } : { template: c.template && upgradeTemplate(c.template) }
      await cards.put({ ...c, rules: c.rules ?? { ...DEFAULT_RULES }, spec: upgradeSpec(c.spec), examId: null, ...draft })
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
export async function addScan({ view, ...scan }: Omit<Scan, 'view'> & { view: Blob }): Promise<Scan> {
  const sealed = { ...scan, view: await sealImage(view) }
  await (await db).put('scans', sealed)
  return sealed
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
  await (await db).put('failed', { ...f, source: f.source instanceof Blob ? await sealImage(f.source) : f.source })
}
/** 给阶段④以前存的图补上加密。逐张处理，中断了下次登录接着补 */
export async function sealOldImages(): Promise<void> {
  const d = await db
  for (const s of await d.getAll('scans')) {
    if (!(s.view instanceof Blob)) continue
    const view = await sealImage(s.view)
    const tx = d.transaction('scans', 'readwrite')
    const now = await tx.store.get(s.id)
    if (now?.view instanceof Blob) await tx.store.put({ ...now, view })
    await tx.done
  }
  for (const f of await d.getAll('failed')) if (f.source instanceof Blob) await addFailed(f)
}
export { openImage }
export async function removeFailed(id: string): Promise<void> {
  await (await db).delete('failed', id)
}

export async function getCommunity(): Promise<string> {
  return ((await (await db).get('settings', 'community')) as string | undefined) ?? DEFAULT_COMMUNITY
}
export async function setCommunity(name: string): Promise<void> {
  await (await db).put('settings', name, 'community')
}

export async function getDepartments(): Promise<string[]> {
  return ((await (await db).get('settings', 'departments')) as string[] | undefined) ?? [...DEPARTMENTS]
}
export async function setDepartments(list: string[]): Promise<void> {
  await (await db).put('settings', [...list], 'departments')
}
/** 阶段③里自己填的阅卷人姓名，建第一个账号时用作默认值 */
export const getOldReviewer = async () => ((await (await db).get('settings', 'reviewer')) as string | undefined) ?? ''
export const getRecovery = async () => (await (await db).get('settings', 'recovery')) as Lock | undefined
export const setRecovery = async (lock: Lock) => void (await (await db).put('settings', lock, 'recovery'))
export const getBackupTime = async () => (await (await db).get('settings', 'backupAt')) as number | undefined
export const setBackupTime = async (at: number) => void (await (await db).put('settings', at, 'backupAt'))

export const listStaff = async () => (await (await db).getAll('staff')).sort((a, b) => a.createdAt - b.createdAt)
export const getStaff = async (name: string) => (await db).get('staff', name)
export const saveStaff = async (s: Staff) => void (await (await db).put('staff', { ...s, roles: [...s.roles] }))
/** 建新账号，同名的不覆盖 */
export async function addStaff(s: Staff, recovery?: Lock): Promise<void> {
  const tx = (await db).transaction(['staff', 'settings'], 'readwrite')
  const staff = tx.objectStore('staff')
  if (await staff.get(s.name)) {
    await tx.done
    throw new Error(`已经有叫“${s.name}”的账号`)
  }
  await staff.put(s)
  if (recovery) await tx.objectStore('settings').put(recovery, 'recovery')
  await tx.done
}
export const removeStaff = async (name: string) => void (await (await db).delete('staff', name))

export const listPeople = async () => (await db).getAll('people')
export const getPerson = async (examNo: string) => (await db).get('people', examNo)
export const savePerson = async (p: Person) => void (await (await db).put('people', { ...p }))
/** 一次加入一批考生，有一个号已被占用就全部不加 */
export async function addPeople(list: Person[], updated: PersonInfo[] = []): Promise<void> {
  const tx = (await db).transaction('people', 'readwrite')
  for (const p of list) {
    if (await tx.store.get(p.examNo)) {
      tx.abort()
      await tx.done.catch(() => {})
      throw new Error(`准考证号 ${p.examNo} 刚刚被占用了，请重新导入`)
    }
    await tx.store.put(p)
  }
  for (const u of updated) {
    const old = await tx.store.get(u.examNo)
    if (old) await tx.store.put({ ...old, name: u.name, department: u.department })
  }
  await tx.done
}
/** 删除考生，连同发给他的成绩 */
export async function removePerson(examNo: string): Promise<void> {
  const tx = (await db).transaction(['people', 'published'], 'readwrite')
  await tx.objectStore('people').delete(examNo)
  const published = tx.objectStore('published')
  for (const key of await published.index('examNo').getAllKeys(examNo)) await published.delete(key)
  await tx.done
}

export const listQuestions = async () => (await (await db).getAll('questions')).sort((a, b) => b.createdAt - a.createdAt)
export async function saveQuestions(list: Question[]): Promise<void> {
  const tx = (await db).transaction('questions', 'readwrite')
  for (const q of list) await tx.store.put(plain(q))
  await tx.done
}
export const removeQuestion = async (id: string) => void (await (await db).delete('questions', id))

export const listExams = async () => (await (await db).getAll('exams')).sort((a, b) => b.createdAt - a.createdAt)
export const getExam = async (id: string) => (await db).get('exams', id)
/** 定稿后只能改考生名单和发布时间，试卷内容在存储层也锁住 */
export async function saveExam(exam: Exam): Promise<void> {
  const tx = (await db).transaction('exams', 'readwrite')
  const old = await tx.store.get(exam.id)
  const content = (e: Exam) => JSON.stringify([e.title, e.date, e.minutes, e.style, e.sections, e.paper])
  if (old?.cardId && content(old) !== content(exam)) {
    await tx.done
    throw new Error('试卷已经定稿，不能再改。要改请先撤回定稿，或复制为新考试')
  }
  await tx.store.put(plain(exam))
  await tx.done
}
/** 定稿：试卷和答题卡在一个事务里存下 */
export async function finalizeExam(exam: Exam, card: Card): Promise<void> {
  const tx = (await db).transaction(['exams', 'cards'], 'readwrite')
  await tx.objectStore('exams').put(plain({ ...exam, cardId: card.id }))
  await tx.objectStore('cards').put(plain(card))
  await tx.done
}
/** 撤回定稿。答题卡下载过就不行，印出的卡会对不上 */
export async function reopenExam(exam: Exam): Promise<void> {
  const tx = (await db).transaction(['exams', 'cards'], 'readwrite')
  const card = exam.cardId ? await tx.objectStore('cards').get(exam.cardId) : undefined
  if (card?.lockedAt) {
    await tx.done
    throw new Error('答题卡已经下载，不能撤回。要改请复制为新考试')
  }
  if (card) await tx.objectStore('cards').delete(card.id)
  await tx.objectStore('exams').put(plain({ ...exam, cardId: null, paper: null }))
  await tx.done
}
export async function removeExam(exam: Exam): Promise<void> {
  await unpublish(exam.id)
  if (exam.cardId) await removeCard(exam.cardId)
  await (await db).delete('exams', exam.id)
}

export const savePublished = async (p: Published) => void (await (await db).put('published', p))
export const listPublished = async (examNo: string) => (await (await db).getAllFromIndex('published', 'examNo', examNo)).sort((a, b) => b.at - a.at)
/** 撤下一场考试的成绩；keep 里的考生保留 */
export async function unpublish(examId: string, keep: Set<string> = new Set()): Promise<void> {
  const tx = (await db).transaction('published', 'readwrite')
  for (const p of await tx.store.index('examId').getAll(examId)) if (!keep.has(p.examNo)) await tx.store.delete(p.id)
  await tx.done
}

/** 备份和恢复用：逐条读出、整库换掉 */
export const STORES = ['cards', 'settings', 'scans', 'failed', 'marks', 'logs', 'staff', 'people', 'questions', 'exams', 'published'] as const satisfies StoreNames<Schema>[]
export interface Row { store: (typeof STORES)[number]; key: IDBValidKey; value: unknown }
export async function* dumpAll(): AsyncGenerator<Row> {
  const d = await db
  for (const store of STORES) {
    for (const key of await d.getAllKeys(store)) {
      const value = await d.get(store, key as never)
      if (value !== undefined) yield { store, key, value }
    }
  }
}
export const countAll = async () => {
  const d = await db
  let n = 0
  for (const store of STORES) n += await d.count(store)
  return n
}
/** 中途被打断时留下记号，下次打开会提示重新恢复 */
export const isRestoring = async () => (await (await db).get('settings', 'restoring')) !== undefined
export async function replaceAll(rows: AsyncIterable<Row>): Promise<void> {
  const d = await db
  const wipe = d.transaction([...STORES], 'readwrite')
  for (const s of STORES) await wipe.objectStore(s).clear()
  await wipe.objectStore('settings').put(1, 'restoring')
  await wipe.done
  let batch: Row[] = []
  const flush = async () => {
    const tx = d.transaction([...STORES], 'readwrite')
    // settings 的键不在记录里，要单独给出
    for (const r of batch) await (r.store === 'settings' ? tx.objectStore('settings').put(r.value as never, r.key as string) : tx.objectStore(r.store).put(r.value as never))
    await tx.done
    batch = []
  }
  for await (const r of rows) {
    if (r.store === 'settings' && r.key === 'restoring') continue
    batch.push(r)
    if (batch.length >= 50) await flush()
  }
  await flush()
  await d.delete('settings', 'restoring')
}

export function createCard(from: Card | StyleId | { spec: SheetSpec; answers: string[]; examId: string }): Card {
  const now = Date.now()
  const base = { id: newCardId(), createdAt: now, updatedAt: now, lockedAt: null, template: null, issued: 0, imported: false }
  if (typeof from === 'string') return { ...base, spec: DEFAULT_SPEC[from](), answers: [], rules: { ...DEFAULT_RULES }, copiedFrom: null, examId: null }
  if ('id' in from) return { ...base, spec: plain(from.spec), answers: [], rules: { ...from.rules }, passLine: from.passLine, copiedFrom: from.id, examId: null }
  return { ...base, spec: plain(from.spec), answers: [...from.answers], rules: { ...DEFAULT_RULES }, copiedFrom: null, examId: from.examId }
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
  if (/^gouxw\.sheet-template\/[23]$/.test(t?.schema) && t.spec) t = upgradeTemplate(t)
  else throw new Error('这不是坐标模板文件，或版本不对')
  if (!/^[2-9A-HJ-NP-Z]{8}$/.test(t.cardId) || !t.spec || validateSpec(t.spec).length || !t.pages?.length || !t.objective || !t.subjective) throw new Error('坐标模板内容不完整')
  const now = Date.now()
  return { id: t.cardId, spec: t.spec, createdAt: now, updatedAt: now, lockedAt: now, template: t, issued: 0, answers: [], rules: { ...DEFAULT_RULES }, imported: true, copiedFrom: null, examId: null }
}
