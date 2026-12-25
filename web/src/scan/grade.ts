import type { SheetTemplate } from '../sheet/types'
import type { ChoiceIssue, PageReading, ScoreIssue } from './types'

/** 人工复核的结论。选择题空串表示按未作答计 0 分 */
export type Resolved = Record<string, { value: string; at: number }>

export interface Pending { key: string; page: number; label: string; reason: string }

export interface Grade {
  examNo: string | null
  objective: { no: number; value: string | null; correct: boolean | null; score: number | null; manual: boolean }[]
  subjective: { no: number; score: number | null; manual: boolean }[]
  objectiveScore: number | null
  /** 还有待复核项、缺页或答案没设全时为 null，不给出看似完整的总分 */
  total: number | null
  pending: Pending[]
  missingPages: number[]
  missingAnswers: number
}

const CHOICE_TEXT: Record<ChoiceIssue, string> = { blank: '没有填涂', multiple: '涂了多个', unclear: '填涂不清楚' }
const SCORE_TEXT: Record<ScoreIssue, string> = {
  none: '没有找到打分红线',
  gray: '灰度扫描，分不出红笔',
  multiple: '有多道红线',
  outside: '红线画在空白格',
  border: '红线压在两格之间',
  unclear: '红笔痕迹不清楚',
}

/** pages 按页码排列，没有收到的页为 undefined */
export function gradeSheet(t: SheetTemplate, answers: string[], pages: (PageReading | undefined)[], resolved: Resolved): Grade {
  const pending: Pending[] = []
  const manual = (key: string): string | undefined => resolved[key]?.value
  const front = pages[0]
  const missingPages = t.pages.flatMap((p, i) => (pages[i] ? [] : [p.no]))

  const examNo = manual('exam') ?? front?.examNo?.value ?? null
  if (examNo === null && front?.examNo) pending.push({ key: 'exam', page: 1, label: '准考证号', reason: CHOICE_TEXT[front.examNo.issue!] })

  let missingAnswers = 0
  const objective = t.objective.map((q, i) => {
    const key = `q${q.no}`
    const hand = manual(key)
    const read = front?.objective[i]
    if (hand === undefined && read?.issue) pending.push({ key, page: 1, label: `第 ${q.no} 题`, reason: read.issue === 'multiple' ? `涂了多个：${read.marked.join('、')}` : CHOICE_TEXT[read.issue] })
    const value = hand ?? read?.value ?? null
    const answer = answers[i]
    if (!answer) missingAnswers++
    const correct = value === null || !answer ? null : value === answer
    return { no: q.no, value, correct, score: correct === null ? null : correct ? q.score : 0, manual: hand !== undefined }
  })

  const subjective = t.subjective.map((q) => {
    const key = `q${q.no}`
    const hand = manual(key)
    const read = pages[q.bar.page - 1]?.subjective.find((r) => r.no === q.no)
    if (hand === undefined && read?.issue) pending.push({ key, page: q.bar.page, label: `第 ${q.no} 题`, reason: SCORE_TEXT[read.issue] })
    return { no: q.no, score: hand !== undefined ? Number(hand) : (read?.score ?? null), manual: hand !== undefined }
  })

  const sum = (items: { score: number | null }[]) => (items.some((i) => i.score === null) ? null : items.reduce((s, i) => s + i.score!, 0))
  const objectiveScore = sum(objective)
  const subjectiveScore = sum(subjective)
  const total = pending.length || missingPages.length || objectiveScore === null || subjectiveScore === null ? null : objectiveScore + subjectiveScore
  return { examNo, objective, subjective, objectiveScore, total, pending, missingPages, missingAnswers }
}

/** 同一张答题卡下，不同份涂了同一个考号就算冲突 */
export function findConflicts(items: { id: string; examNo: string | null }[]): Set<string> {
  const seen = new Map<string, string[]>()
  for (const { id, examNo } of items) if (examNo) seen.set(examNo, [...(seen.get(examNo) ?? []), id])
  return new Set([...seen.values()].filter((ids) => ids.length > 1).flat())
}

/** 从文本取答案，忽略题号、空格和标点，例如“1-5 DBADC 6-10 BABDA” */
export function parseAnswers(text: string, count: number, options: number): { answers: string[]; error: string | null } {
  const last = String.fromCharCode(64 + options)
  const letters = text.toUpperCase().match(/[A-Z]/g) ?? []
  const bad = letters.find((c) => c > last)
  const answers = Array.from({ length: count }, (_, i) => letters[i] ?? '')
  const error = bad ? `答案里有 ${bad}，这张卡的选项只到 ${last}` : letters.length > count ? `多出 ${letters.length - count} 个答案，这张卡只有 ${count} 道单选` : null
  return { answers, error }
}
