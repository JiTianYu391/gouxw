import { type Cell, header, type Imported, text } from './question'

/** 考生。准考证号固定 4 位，按文本存，0413 不会变成 413 */
export interface PersonInfo { examNo: string; name: string; department: string }

export const EXAM_NO_DIGITS = 4
export const LAST_EXAM_NO = 10 ** EXAM_NO_DIGITS - 1
export const isExamNo = (s: string) => new RegExp(`^\\d{${EXAM_NO_DIGITS}}$`).test(s)
export const formatExamNo = (n: number) => String(n).padStart(EXAM_NO_DIGITS, '0')

/** 从 from 起依次编号，跳过已用的。号码用完时报错 */
export function numberer(used: Iterable<string>, from: number): () => string {
  const taken = new Set(used)
  let n = Math.max(1, from)
  return () => {
    while (n <= LAST_EXAM_NO && taken.has(formatExamNo(n))) n++
    if (n > LAST_EXAM_NO) throw new Error(`从 ${formatExamNo(from)} 起的准考证号不够用了，请把起始号改小`)
    const no = formatExamNo(n++)
    taken.add(no)
    return no
  }
}

const COLUMNS = ['姓名', '部门', '准考证号'] as const
export interface PeopleImport extends Imported<PersonInfo> { /** 自动编了号的人数 */ numbered: number; /** 已在名单里、部门有变化的人 */ updated: PersonInfo[] }

/** 准考证号可以不填，自动编号；Excel 会把 0413 存成 413，读入时补足 4 位 */
export function peopleFromRows(rows: Cell[][], existing: PersonInfo[], departments: string[], from: number): PeopleImport {
  const { at, start } = header(rows, COLUMNS, ['姓名', '部门'])
  const out: PeopleImport = { items: [], problems: [], skipped: 0, numbered: 0, updated: [] }
  const byNo = new Map(existing.map((p) => [p.examNo, p]))
  const who = (p: { name: string; department: string }) => `${p.name}|${p.department}`
  const known = new Set(existing.map(who))
  const fresh = new Map<string, number>()
  const waiting: { name: string; department: string; row: number }[] = []
  rows.slice(start).forEach((r, i) => {
    const get = (n: string) => (at[n] < 0 ? '' : text(r[at[n]]))
    if (r.every((c) => !text(c))) return
    const row = start + i + 1
    const bad = (reason: string) => void out.problems.push({ row, reason })
    const [name, department, raw] = [get('姓名').replace(/\s+/g, ' '), get('部门'), get('准考证号')]
    if (!name) return bad('没有姓名')
    if (!department) return bad(`${name} 没有填部门`)
    if (!departments.includes(department)) return bad(`没有“${department}”这个部门，请改正，或先在“设置”里添加`)
    if (!raw) {
      if (known.has(who({ name, department }))) return void out.skipped++
      const twin = fresh.get(who({ name, department }))
      if (twin) return bad(`和第 ${twin} 行是同一个人；如果确实同名，请分别填上不同的准考证号`)
      fresh.set(who({ name, department }), row)
      waiting.push({ name, department, row })
      return
    }
    const examNo = /^\d+$/.test(raw) ? raw.padStart(EXAM_NO_DIGITS, '0') : raw
    if (!isExamNo(examNo)) return bad(`准考证号“${raw}”不是 ${EXAM_NO_DIGITS} 位数字`)
    const old = byNo.get(examNo)
    if (old) {
      if (old.name !== name) return bad(`准考证号 ${examNo} 已经是 ${old.name} 的`)
      if (old.department === department) out.skipped++
      else out.updated.push({ examNo, name, department })
      return
    }
    const person = { examNo, name, department }
    byNo.set(examNo, person)
    out.items.push(person)
  })
  // 填了号的先占，再给没填的编号，避免抢号
  const next = numberer(byNo.keys(), from)
  for (const { name, department } of waiting) out.items.push({ examNo: next(), name, department })
  out.numbered = waiting.length
  out.items.sort((a, b) => a.examNo.localeCompare(b.examNo))
  return out
}

export const peopleToRows = (list: PersonInfo[]): Cell[][] => [[...COLUMNS], ...list.map((p) => [p.name, p.department, p.examNo])]
