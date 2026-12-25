import type { SheetTemplate } from '../sheet/types'

/** 多选漏选（选的都对但没选全）怎么给分 */
export type PartialMode = 'zero' | 'half' | 'fixed' | 'share'

/** 阅卷规则。不影响卡面，印出后仍可改 */
export interface Rules {
  partial: PartialMode
  /** partial 为 fixed 时的分数 */
  partialScore: number
  /** 双评：每题由两人各评一次 */
  double: boolean
  /** 两人分差超过此值进入仲裁 */
  gap: number
  /** 有打分条的题也在屏幕上阅，不看红笔 */
  online: boolean
}

export const DEFAULT_RULES: Rules = { partial: 'half', partialScore: 1, double: false, gap: 2, online: false }

/** 一评、二评、仲裁 */
export type Role = 1 | 2 | 3
export const ROLE_TEXT: Record<Role, string> = { 1: '一评', 2: '二评', 3: '仲裁' }

/** 一个人给一份答卷的一道题（或一组填空题）的评分 */
export interface Mark {
  id: string
  cardId: string
  copy: number
  /** 该组第一题的题号 */
  task: number
  role: Role
  by: string
  at: number
  /** 每题得分，填空题有多项 */
  scores: Record<number, number>
}
export const markId = (cardId: string, copy: number, task: number, role: Role) => `${cardId}-${copy}-${task}-${role}`

/** 屏幕上一次评一项：一道解答题、一篇作文，或一组填空题 */
export interface Task { task: number; items: SheetTemplate['subjective']; full: number; label: string }

export function listTasks(t: SheetTemplate, rules: Rules): Task[] {
  const out: Task[] = []
  for (const q of t.subjective) {
    if (q.bar && !rules.online) continue
    const last = out[out.length - 1]
    if (last?.task === q.task) last.items.push(q)
    else out.push({ task: q.task, items: [q], full: 0, label: '' })
  }
  for (const k of out) {
    k.full = k.items.reduce((s, q) => s + q.score, 0)
    k.label = k.items.length > 1 ? `第 ${k.items[0].no}–${k.items[k.items.length - 1].no} 题` : `第 ${k.task} 题`
  }
  return out
}

/** todo 还没评，second 等二评，judge 等仲裁，done 已定分 */
export type TaskState = 'todo' | 'second' | 'judge' | 'done'
export interface TaskResult { state: TaskState; scores: Record<number, number> | null; marks: Partial<Record<Role, Mark>>; gap: number }

/** 各小题分差之和；只有一题时就是两人的分差 */
const difference = (a: Mark, b: Mark, nos: number[]) => nos.reduce((s, no) => s + Math.abs(a.scores[no] - b.scores[no]), 0)
/** 平均分精确到 0.5，不足 0.5 的进上去 */
const average = (a: number, b: number) => Math.ceil(((a + b) / 2) * 2 - 1e-9) / 2

export function settle(task: Task, marks: Mark[], rules: Rules): TaskResult {
  const by: TaskResult['marks'] = Object.fromEntries(marks.map((m) => [m.role, m]))
  const nos = task.items.map((q) => q.no)
  const [a, b, judge] = [by[1], by[2], by[3]]
  if (!a) return { state: 'todo', scores: null, marks: by, gap: 0 }
  if (!rules.double) return { state: 'done', scores: a.scores, marks: by, gap: 0 }
  if (!b) return { state: 'second', scores: null, marks: by, gap: 0 }
  const gap = difference(a, b, nos)
  if (gap <= rules.gap) return { state: 'done', scores: Object.fromEntries(nos.map((no) => [no, average(a.scores[no], b.scores[no])])), marks: by, gap }
  return judge ? { state: 'done', scores: judge.scores, marks: by, gap } : { state: 'judge', scores: null, marks: by, gap }
}

/** 这个人现在能以什么身份评这一项；不能评返回 null。同一人不能既一评又二评，也不能仲裁自己评过的 */
export function roleFor(result: TaskResult, name: string): Role | null {
  const { state, marks } = result
  if (state === 'todo') return 1
  if (state === 'second') return marks[1]!.by === name ? null : 2
  if (state === 'judge') return marks[1]!.by === name || marks[2]!.by === name ? null : 3
  return null
}

/** 选择题得分。返回 partial 表示多选漏选 */
export function scoreChoice(type: 'single' | 'multiple', full: number, answer: string, value: string, rules: Rules): { result: 'right' | 'partial' | 'wrong'; score: number } {
  if (value === answer) return { result: 'right', score: full }
  if (type === 'single' || !value || [...value].some((c) => !answer.includes(c))) return { result: 'wrong', score: 0 }
  const down = (v: number) => Math.floor(v * 2 + 1e-9) / 2
  const score = { zero: 0, half: down(full / 2), fixed: Math.min(rules.partialScore, full), share: down((full / answer.length) * value.length) }[rules.partial]
  return { result: 'partial', score }
}
