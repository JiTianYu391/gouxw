import type { Card, Scan } from '../store'
import { findConflicts, type Grade, gradeSheet, type Resolved } from './grade'
import type { Mark } from './marks'

/** 同一份号的正反面合成一份答卷 */
export interface Sheet {
  copy: number
  /** 每页收到的图；正常各一张，重复上传时有多张 */
  pages: Scan[][]
  grade: Grade
  conflict: boolean
  /** 考号不在这场考试的名单里 */
  stranger: boolean
  /** 识别上还需要人处理的事，空数组表示已完成 */
  todo: string[]
  /** 还没定分的屏幕阅卷项数，按是否等仲裁分开 */
  unmarked: number
  judging: number
  total: number | null
}

/** roster 为这场考试的考号名单，没有名单时不核对 */
export function buildSheets(card: Card, scans: Scan[], marks: Mark[], roster?: Set<string>): Sheet[] {
  const template = card.template!
  const byCopy = new Map<number, Scan[][]>()
  for (const s of scans) {
    if (!byCopy.has(s.copy)) byCopy.set(s.copy, template.pages.map(() => []))
    byCopy.get(s.copy)![s.page - 1].push(s)
  }
  const sheets = [...byCopy].map(([copy, pages]) => {
    const resolved: Resolved = Object.assign({}, ...pages.map((p) => p[0]?.resolved))
    return { copy, pages, grade: gradeSheet(template, card.answers, pages.map((p) => p[0]?.reading), resolved, card.rules, marks.filter((m) => m.copy === copy)) }
  })
  const conflicts = findConflicts(sheets.map((s) => ({ id: String(s.copy), examNo: s.grade.examNo })))
  return sheets
    .map((s) => {
      const conflict = conflicts.has(String(s.copy))
      const { grade } = s
      const stranger = !!roster && grade.examNo !== null && !roster.has(grade.examNo)
      const todo = [
        ...s.pages.flatMap((p, i) => (p.length > 1 ? [`第 ${i + 1} 页有 ${p.length} 张`] : [])),
        ...grade.missingPages.map((n) => `缺第 ${n} 页`),
        ...(conflict ? ['考号重复'] : []),
        ...(stranger ? ['考号不在名单里'] : []),
        ...(grade.pending.length ? [`${grade.pending.length} 处待复核`] : []),
      ]
      // 人工改过分的不用再阅
      const open = grade.absent ? [] : grade.tasks.filter((k) => k.result.state !== 'done' && grade.subjective.some((q, i) => q.score === null && template.subjective[i].task === k.task))
      const judging = open.filter((k) => k.result.state === 'judge').length
      return { ...s, conflict, stranger, todo, unmarked: open.length - judging, judging, total: todo.length ? null : grade.total }
    })
    .sort((a, b) => a.copy - b.copy)
}

/** 一份答卷当前的状态，用于列表 */
export function statusOf(s: Sheet): string {
  const parts = [...s.todo, ...(s.unmarked ? [`${s.unmarked} 题待阅`] : []), ...(s.judging ? [`${s.judging} 题待仲裁`] : [])]
  if (parts.length) return parts.join('，')
  if (s.grade.absent) return '缺考'
  return s.total === null ? '答案没录全' : '完成'
}
