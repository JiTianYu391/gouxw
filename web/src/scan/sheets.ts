import type { Card, Scan } from '../store'
import { findConflicts, type Grade, gradeSheet, type Resolved } from './grade'

/** 同一份号的正反面合成一份答卷 */
export interface Sheet {
  copy: number
  /** 每页收到的图；正常各一张，重复上传时有多张 */
  pages: Scan[][]
  grade: Grade
  conflict: boolean
  /** 还需要人处理的事，空数组表示已完成 */
  todo: string[]
  total: number | null
}

export function buildSheets(card: Card, scans: Scan[]): Sheet[] {
  const template = card.template!
  const byCopy = new Map<number, Scan[][]>()
  for (const s of scans) {
    if (!byCopy.has(s.copy)) byCopy.set(s.copy, template.pages.map(() => []))
    byCopy.get(s.copy)![s.page - 1].push(s)
  }
  const sheets = [...byCopy].map(([copy, pages]) => {
    const resolved: Resolved = Object.assign({}, ...pages.map((p) => p[0]?.resolved))
    return { copy, pages, grade: gradeSheet(template, card.answers, pages.map((p) => p[0]?.reading), resolved) }
  })
  const conflicts = findConflicts(sheets.map((s) => ({ id: String(s.copy), examNo: s.grade.examNo })))
  return sheets
    .map((s) => {
      const conflict = conflicts.has(String(s.copy))
      const { grade } = s
      const todo = [
        ...s.pages.flatMap((p, i) => (p.length > 1 ? [`第 ${i + 1} 页有 ${p.length} 张`] : [])),
        ...grade.missingPages.map((n) => `缺第 ${n} 页`),
        ...(conflict ? ['考号重复'] : []),
        ...(grade.pending.length ? [`${grade.pending.length} 处待复核`] : []),
      ]
      return { ...s, conflict, todo, total: todo.length ? null : grade.total }
    })
    .sort((a, b) => a.copy - b.copy)
}
