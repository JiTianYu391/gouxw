import type { SheetTemplate } from '../sheet/types'
import { DEFAULT_RULES, listTasks, type Mark, type Rules, scoreChoice, settle, type TaskResult } from './marks'
import type { ChoiceIssue, PageReading, ScoreIssue } from './types'

/**
 * 人工确定的结果，优先于识别和阅卷。
 * 键：exam 考号，absent 缺考（1 是，0 不是），q 加题号。选择题的值为选项字母，空串表示按未作答计 0 分；其他题为分数
 */
export type Resolved = Record<string, { value: string; at: number }>

export interface Pending { key: string; page: number; label: string; reason: string }

export interface Grade {
  examNo: string | null
  absent: boolean
  objective: { no: number; value: string | null; answer: string; result: 'right' | 'partial' | 'wrong' | null; score: number | null; manual: boolean }[]
  /** 与模板的 sections 一一对应的小计 */
  sections: (number | null)[]
  subjective: { no: number; score: number | null; manual: boolean }[]
  /** 屏幕阅卷的各项进展 */
  tasks: { task: number; label: string; result: TaskResult }[]
  objectiveScore: number | null
  subjectiveScore: number | null
  /** 还有待复核、待阅、缺页或答案没设全时为 null，不给出看似完整的总分；缺考也为 null */
  total: number | null
  pending: Pending[]
  missingPages: number[]
  missingAnswers: number
}

export const CHOICE_TEXT: Record<ChoiceIssue, string> = { blank: '没有填涂', multiple: '涂了多个', unclear: '填涂不清楚' }
const SCORE_TEXT: Record<ScoreIssue, string> = {
  none: '没有找到打分红线',
  gray: '灰度扫描，分不出红笔',
  multiple: '有多道红线',
  outside: '红线画在空白格',
  border: '红线压在两格之间',
  unclear: '红笔痕迹不清楚',
}

/** 加起来，有一项未定就是未定。分数是 0.5 的倍数，不会有小数误差 */
const sum = (items: (number | null)[]) => (items.some((v) => v === null) ? null : items.reduce<number>((s, v) => s + v!, 0))

/** pages 按页码排列，没有收到的页为 undefined；marks 是这一份的屏幕评分 */
export function gradeSheet(t: SheetTemplate, answers: string[], pages: (PageReading | undefined)[], resolved: Resolved, rules: Rules = DEFAULT_RULES, marks: Mark[] = []): Grade {
  let pending: Pending[] = []
  const manual = (key: string): string | undefined => resolved[key]?.value
  const front = pages[0]
  let missingPages = t.pages.flatMap((p, i) => (pages[i] ? [] : [p.no]))

  const examNo = manual('exam') ?? front?.examNo?.value ?? null
  const examPending = examNo === null && front?.examNo ? [{ key: 'exam', page: 1, label: '准考证号', reason: CHOICE_TEXT[front.examNo.issue!] }] : []

  // 涂了缺考标记却有作答，或标记不清楚，都由人来定
  const absentMark = front?.absent ?? (front && front.absent === null ? null : false)
  const answered = front?.objective.some((q) => q.marked.length) ?? false
  const absent = manual('absent') !== undefined ? manual('absent') === '1' : absentMark === true && !answered
  if (manual('absent') === undefined && (absentMark === null || (absentMark && answered)))
    pending.push({ key: 'absent', page: 1, label: '缺考标记', reason: absentMark === null ? CHOICE_TEXT.unclear : '涂了缺考标记，但有作答' })

  let missingAnswers = 0
  const objective: Grade['objective'] = t.objective.map((q, i) => {
    const key = `q${q.no}`
    const hand = manual(key)
    const read = front?.objective[i]
    if (hand === undefined && read?.issue) pending.push({ key, page: 1, label: `第 ${q.no} 题`, reason: read.issue === 'multiple' ? `涂了多个：${read.marked.join('、')}` : CHOICE_TEXT[read.issue] })
    const value = hand ?? read?.value ?? null
    const answer = answers[i] ?? ''
    if (!answer) missingAnswers++
    const judged = value === null || !answer ? null : scoreChoice(q.type, q.score, answer, value, rules)
    return { no: q.no, value, answer, result: judged?.result ?? null, score: judged?.score ?? null, manual: hand !== undefined }
  })
  const scoreOf = new Map(objective.map((q) => [q.no, q.score]))
  const sections = t.sections.map((s) => sum(s.nos.map((no) => scoreOf.get(no)!)))

  const tasks = listTasks(t, rules).map((k) => ({ task: k.task, label: k.label, result: settle(k, marks.filter((m) => m.task === k.task), rules) }))
  const online = new Map(tasks.map((k) => [k.task, k.result]))
  const subjective = t.subjective.map((q) => {
    const key = `q${q.no}`
    const hand = manual(key)
    if (hand !== undefined) return { no: q.no, score: Number(hand), manual: true }
    const result = online.get(q.task)
    if (result) return { no: q.no, score: result.scores?.[q.no] ?? null, manual: false }
    const read = pages[q.page - 1]?.subjective.find((r) => r.no === q.no)
    if (read?.issue) pending.push({ key, page: q.page, label: `第 ${q.no} 题`, reason: SCORE_TEXT[read.issue] })
    return { no: q.no, score: read?.score ?? null, manual: false }
  })

  if (absent) {
    pending = []
    missingPages = []
  }
  pending = [...examPending, ...pending]
  const objectiveScore = sum(objective.map((q) => q.score))
  const subjectiveScore = sum(subjective.map((q) => q.score))
  const total = absent || pending.length || missingPages.length ? null : sum([objectiveScore, subjectiveScore])
  return { examNo, absent, objective, sections, subjective, tasks, objectiveScore, subjectiveScore, total, pending, missingPages, missingAnswers }
}

/** 同一张答题卡下，不同份涂了同一个考号就算冲突 */
export function findConflicts(items: { id: string; examNo: string | null }[]): Set<string> {
  const seen = new Map<string, string[]>()
  for (const { id, examNo } of items) if (examNo) seen.set(examNo, [...(seen.get(examNo) ?? []), id])
  return new Set([...seen.values()].filter((ids) => ids.length > 1).flat())
}

type Question = { no: number; type: 'single' | 'multiple'; options: number }
export const questionsOf = (t: SheetTemplate): Question[] => t.objective.map((q) => ({ no: q.no, type: q.type, options: q.options.length }))

/**
 * 从文本取答案，例如“1-5 DBADC 16 ACD 17 AB”。写了题号就从那一题起，没写就接着上一题；
 * 单选可以连着写，多选每题之间要隔开。判断题可以写对、错
 */
export function parseAnswers(text: string, questions: Question[]): { answers: string[]; error: string | null } {
  const answers = questions.map(() => '')
  const index = new Map(questions.map((q, i) => [q.no, i]))
  const done = (error: string | null) => ({ answers, error })
  const plain = text.toUpperCase().replace(/[对√✓]/g, 'A').replace(/[错×✗]/g, 'B').replace(/_/g, ' ')
  let i = 0
  let extra = 0
  for (const [, from, , no, word] of plain.matchAll(/(\d+)\s*[-–—~～至到]\s*(\d+)|(\d+)|([A-Z]+)/g)) {
    if (from ?? no) {
      const at = index.get(Number(from ?? no))
      if (at === undefined) return done(`没有第 ${from ?? no} 题，选择题只到第 ${questions.length} 题`)
      i = at
      continue
    }
    const units = questions[i]?.type === 'multiple' ? [word] : [...word]
    for (const u of units) {
      const q = questions[i]
      if (!q) {
        extra++
        continue
      }
      if (q.type === 'multiple' && units.length > 1) return done(`第 ${q.no} 题是多选，请和前面的单选隔开写，例如“${q.no} ACD”`)
      const last = String.fromCharCode(64 + q.options)
      const bad = [...u].find((c) => c > last)
      if (bad) return done(`第 ${q.no} 题没有选项 ${bad}，只到 ${last}`)
      answers[i++] = [...new Set(u)].sort().join('')
    }
  }
  return done(extra ? `多出 ${extra} 个答案，这张卡只有 ${questions.length} 道选择题` : null)
}

/** 写成便于核对的样子，再次解析结果不变 */
export function formatAnswers(answers: string[], questions: Question[]): string {
  const parts: string[] = []
  for (let i = 0; i < questions.length; ) {
    if (questions[i].type === 'multiple') {
      if (answers[i]) parts.push(`${questions[i].no}. ${answers[i]}`)
      i++
      continue
    }
    let j = i
    while (j < questions.length && questions[j].type === 'single' && j - i < 5) j++
    const run = answers.slice(i, j)
    // 有漏录的就逐题写，免得错位
    if (run.every(Boolean)) parts.push(`${questions[i].no}. ${run.join('')}`)
    else run.forEach((a, k) => a && parts.push(`${questions[i + k].no}. ${a}`))
    i = j
  }
  return parts.join('  ').replace(/\. /g, '.\u00a0')
}
