import { seal, unseal } from './crypto'
import type { Exam } from './exam/compose'
import { resultImage } from './result/export'
import { forCandidate, type Report, scoreRows } from './result/report'
import type { Sheet } from './scan/sheets'
import { ownKey, personKey } from './session'
import type { SheetTemplate } from './sheet/types'
import { listPublished, type Person, saveExam, savePublished, unpublish } from './store'

const idOf = (exam: Exam, examNo: string) => `${exam.id}-${examNo}`

/** 可以发布的答卷：分数已定，考号在考生名单里 */
export const publishable = (sheets: Sheet[], people: Map<string, Person>) =>
  sheets.filter((s) => !s.todo.length && s.grade.examNo !== null && people.has(s.grade.examNo) && (s.total !== null || s.grade.absent))

/** 逐人加密后发布。重新发布会整场替换，已经不在内的人的旧成绩一并撤下 */
export async function publish(exam: Exam, t: SheetTemplate, sheets: Sheet[], people: Map<string, Person>, progress: (done: number, all: number) => void): Promise<Exam> {
  const at = Date.now()
  const list = publishable(sheets, people)
  for (const [i, s] of list.entries()) {
    progress(i, list.length)
    const person = people.get(s.grade.examNo!)!
    const key = await personKey(person)
    const id = idOf(exam, person.examNo)
    const report: Report = { title: exam.title, date: exam.date, examNo: person.examNo, name: person.name, department: person.department, absent: s.grade.absent, total: s.total, full: t.totalScore, rows: s.grade.absent ? [] : forCandidate(scoreRows(t, s)) }
    const image = s.grade.absent ? null : await seal(key, new Uint8Array(await (await resultImage(t, s)).arrayBuffer()), `${id}-image`)
    await savePublished({ id, examId: exam.id, examNo: person.examNo, at, report: await seal(key, new TextEncoder().encode(JSON.stringify(report)), id), image })
  }
  await unpublish(exam.id, new Set(list.map((s) => s.grade.examNo!)))
  const next = { ...exam, publishedAt: at }
  await saveExam(next)
  return next
}
export async function withdraw(exam: Exam): Promise<Exam> {
  await unpublish(exam.id)
  const next = { ...exam, publishedAt: null }
  await saveExam(next)
  return next
}

/** 考生读自己的成绩。别人的成绩用别人的密钥加密，解不开 */
export async function myReports(examNo: string): Promise<{ id: string; at: number; report: Report; image: () => Promise<Blob | null> }[]> {
  const key = ownKey()
  return Promise.all(
    (await listPublished(examNo)).map(async (p) => ({
      id: p.id,
      at: p.at,
      report: JSON.parse(new TextDecoder().decode(await unseal(key, p.report, p.id))) as Report,
      image: async () => p.image && new Blob([await unseal(key, p.image, `${p.id}-image`)], { type: 'image/jpeg' }),
    })),
  )
}
