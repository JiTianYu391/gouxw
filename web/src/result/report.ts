import { ROLE_TEXT } from '../scan/marks'
import type { Sheet } from '../scan/sheets'
import type { SheetTemplate } from '../sheet/types'

export interface ScoreRow { key: string; name: string; full: number; score: number | null; note: string }

/** 得分明细：选择题按大题，其他题逐题 */
export function scoreRows(t: SheetTemplate, { grade: g }: Sheet): ScoreRow[] {
  const full = new Map(t.objective.map((q) => [q.no, q.score]))
  const result = new Map(g.objective.map((q) => [q.no, q.result]))
  return [
    ...t.sections.map((x, i) => {
      const wrong = x.nos.filter((no) => result.get(no) === 'wrong' || result.get(no) === 'partial')
      return { key: '', name: x.title || '选择题', full: x.nos.reduce((a, no) => a + full.get(no)!, 0), score: g.sections[i], note: wrong.length ? `没得满分：第 ${wrong.join('、')} 题` : '' }
    }),
    ...t.subjective.map((q, i) => {
      const r = g.tasks.find((k) => k.task === q.task)?.result
      const marks = r && ([1, 2, 3] as const).flatMap((role) => (r.marks[role] ? [`${ROLE_TEXT[role]} ${r.marks[role]!.by} ${r.marks[role]!.scores[q.no]} 分`] : []))
      return { key: `q${q.no}`, name: `第 ${q.no} 题`, full: q.score, score: g.subjective[i].score, note: g.subjective[i].manual ? '人工改分' : marks ? marks.join('，') || '待阅' : '红笔打分条' }
    }),
  ]
}

/** 发给考生的成绩单 */
export interface Report {
  title: string
  date: string
  examNo: string
  name: string
  department: string
  absent: boolean
  total: number | null
  full: number
  rows: ScoreRow[]
}
/** 考生只看得到自己的得分和错了哪几题，看不到谁评的、每人给了几分 */
export const forCandidate = (rows: ScoreRow[]): ScoreRow[] => rows.map((r) => ({ ...r, key: '', note: r.key ? '' : r.note }))
