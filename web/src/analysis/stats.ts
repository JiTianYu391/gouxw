import type { PaperItem } from '../exam/compose'
import type { Sheet } from '../scan/sheets'
import type { SheetTemplate } from '../sheet/types'

/** done 已出总分，absent 缺考，open 还有待复核或待阅，missing 名单里有但没收到答卷 */
export type State = 'done' | 'absent' | 'open' | 'missing'
export const STATE_TEXT: Record<State, string> = { done: '', absent: '缺考', open: '没有完成', missing: '没有答卷' }

export interface Entry {
  key: string
  examNo: string | null
  name: string
  department: string
  state: State
  sheet: Sheet | null
  total: number | null
  /** 全体名次和部门名次。同分同名次，后面的名次空出来：1、2、2、4 */
  rank: number | null
  deptRank: number | null
}

const rankIn = (all: number[], v: number) => all.filter((x) => x > v).length + 1

/** 每人一行：先按名次，再是没有总分的人 */
export function entriesOf(sheets: Sheet[], who: (examNo: string) => { name: string; department: string } | undefined, missing: string[]): Entry[] {
  const info = (examNo: string | null) => {
    const p = examNo === null ? undefined : who(examNo)
    return { examNo, name: p?.name ?? '', department: p?.department ?? '' }
  }
  const list: Entry[] = [
    ...sheets.map((s) => ({ key: `s${s.copy}`, ...info(s.grade.examNo), sheet: s, total: s.total, state: (s.total !== null ? 'done' : s.grade.absent && !s.todo.length ? 'absent' : 'open') as State, rank: null, deptRank: null })),
    ...missing.map((no) => ({ key: `m${no}`, ...info(no), sheet: null, total: null, state: 'missing' as State, rank: null, deptRank: null })),
  ]
  const done = list.filter((e) => e.total !== null)
  const totals = done.map((e) => e.total!)
  for (const e of done) {
    e.rank = rankIn(totals, e.total!)
    if (e.department) e.deptRank = rankIn(done.filter((x) => x.department === e.department).map((x) => x.total!), e.total!)
  }
  const order: State[] = ['done', 'open', 'absent', 'missing']
  return list.sort((a, b) => order.indexOf(a.state) - order.indexOf(b.state) || (b.total ?? 0) - (a.total ?? 0) || (a.examNo ?? '').localeCompare(b.examNo ?? ''))
}

export const DEFAULT_PASS = 60
export const passScore = (full: number, percent: number) => (full * percent) / 100
export const isPass = (total: number, full: number, percent: number) => total >= passScore(full, percent) - 1e-9

export interface Summary { count: number; mean: number; median: number; max: number; min: number; passed: number; passRate: number }
/** 只算出了总分的人；一个都没有时为 null */
export function summarize(totals: number[], full: number, percent: number): Summary | null {
  const n = totals.length
  if (!n) return null
  const v = [...totals].sort((a, b) => a - b)
  const passed = v.filter((x) => isPass(x, full, percent)).length
  return { count: n, mean: v.reduce((a, b) => a + b, 0) / n, median: (v[(n - 1) >> 1] + v[n >> 1]) / 2, max: v[n - 1], min: v[0], passed, passRate: passed / n }
}

export interface Band { from: number; to: number; count: number }
/** 分数段含下限、不含上限，最后一段含满分。段宽取整，最多 12 段 */
export function bandsOf(totals: number[], full: number): Band[] {
  const step = [1, 2, 5, 10, 15, 20, 25, 50].find((s) => full / s <= 12) ?? Math.ceil(full / 10)
  const out: Band[] = []
  for (let from = 0; from < full; from += step) out.push({ from, to: Math.min(full, from + step), count: 0 })
  for (const v of totals) out[Math.min(out.length - 1, Math.floor(v / step))].count++
  return out
}
export const bandText = (b: Band, full: number) => (b.to === full ? `${b.from} 至 ${b.to} 分` : `${b.from} 至不满 ${b.to} 分`)

export interface QuestionStat {
  no: number
  /** 所在大题，例如“一、单项选择题”；不知道时为空 */
  section: string
  full: number
  /** 选择题的正确答案 */
  answer: string | null
  mean: number
  rate: number
  /** 没得满分的人，得分低的在前 */
  lost: Lost[]
  /** 选择题每个选项有几人选；多选题一人可以计入几个选项 */
  picks: { value: string; count: number }[]
  blank: number
  /** 试卷上的原题，单独新建的答题卡没有 */
  item: PaperItem | undefined
}
export interface Lost { entry: Entry; no: number; score: number; full: number; /** 选择题涂的选项，空串为没有作答；其他题为 null */ value: string | null }

/** 试卷上的一题，带所在大题 */
export type Original = PaperItem & { section: string }
/** 每题得分率 = 平均得分 ÷ 满分。只算出了总分的人 */
export function questionStats(t: SheetTemplate, entries: Entry[], original: Map<number, Original>): QuestionStat[] {
  const done = entries.filter((e) => e.state === 'done')
  const stat = (no: number, full: number, section: string, answer: string | null, options: string[], read: (e: Entry) => { score: number; value: string | null }): QuestionStat => {
    const got = done.map((entry) => ({ entry, no, full, ...read(entry) }))
    const mean = got.length ? got.reduce((a, g) => a + g.score, 0) / got.length : 0
    return {
      no, full, answer, mean, rate: mean / full,
      section: original.get(no)?.section ?? section,
      item: original.get(no),
      lost: got.filter((g) => g.score < full).sort((a, b) => a.score - b.score),
      picks: options.map((value) => ({ value, count: got.filter((g) => g.value?.includes(value)).length })),
      blank: got.filter((g) => g.value === '').length,
    }
  }
  return [
    ...t.objective.map((q, i) => stat(q.no, q.score, t.sections.find((s) => s.nos.includes(q.no))?.title ?? '', done[0]?.sheet!.grade.objective[i].answer ?? '', q.options.map((o) => o.value), (e) => {
      const g = e.sheet!.grade.objective[i]
      return { score: g.score!, value: g.value }
    })),
    ...t.subjective.map((q, i) => stat(q.no, q.score, '', null, [], (e) => ({ score: e.sheet!.grade.subjective[i].score!, value: null }))),
  ]
}

/** 每个人没得满分的题，按题号排 */
export function lostByPerson(stats: QuestionStat[]): Map<string, { stat: QuestionStat; lost: Lost }[]> {
  const out = new Map<string, { stat: QuestionStat; lost: Lost }[]>()
  for (const stat of stats) for (const lost of stat.lost) out.set(lost.entry.key, [...(out.get(lost.entry.key) ?? []), { stat, lost }])
  return out
}

/** 判断题的 A、B 后面注明含义 */
export const isJudge = (s: QuestionStat) => (s.item ? s.item.question.type === 'judge' : s.section.includes('判断'))
export const choiceText = (s: QuestionStat, value: string) => (value === '' ? '没有作答' : isJudge(s) ? `${value}（${value === 'A' ? '正确' : '错误'}）` : value)
export const percent = (v: number) => `${Math.round(v * 1000) / 10}%`
export const round2 = (v: number) => Math.round(v * 100) / 100
