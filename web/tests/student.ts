import { createRequire } from 'node:module'
import type CV from '@techstark/opencv-js'
import { type Options, type Outcome, recognizePage } from '../src/scan/recognize'
import type { PageReading, Pixels } from '../src/scan/types'
import { sampleSpec } from '../src/sheet/defaults'
import { layoutSheet } from '../src/sheet/layout'
import type { SheetTemplate } from '../src/sheet/types'
import { type Distort, drawScan, type Paper } from './synth'

export const cv: typeof CV = await createRequire(import.meta.url)('@techstark/opencv-js')
export const ID = 'K7Q2M9XA'
export const layout = layoutSheet(ID, sampleSpec(), 17)
export const t = layout.template
export const KEY = 'DBADCBABDAABBACBDDBBDAABCDCBCB'.split('')
/** 虚构考生：第 12、24、30 题选错 */
export const CHOSEN = KEY.map((k, i) => ([12, 24, 30].includes(i + 1) ? (k === 'A' ? 'C' : 'A') : k))
export const SCORES = [4, 9, 12, 10]
export const RED: [number, number, number] = [205, 40, 45]

export const option = (no: number, v: string) => t.objective[no - 1].options.find((o) => o.value === v)!
export const stroke = (p: Paper, i: number, score: number | null, dx = 0, slant = 0.8) => {
  const { bar } = t.subjective[i]
  const c = score === null ? bar.cells[21] : bar.cells.find((x) => x.value === score)!
  const x = c.x + c.w / 2 + dx
  p.line(x + slant, bar.y - 4, x - slant, bar.y + bar.h + 3, 0.45, RED)
}
export const exam = (p: Paper, no: string) => [...no].forEach((ch, d) => p.fill(t.examNo.digits[d].options[Number(ch)]))

/** 哪一页有哪些解答题 */
export const pageOf = (i: number) => t.subjective[i].bar.page

interface Sheet { no?: string; chosen?: string[]; scores?: number[]; extra?: (p: Paper, page: number) => void; distort?: Distort }
export function image(page: number, { no = '0826', chosen = CHOSEN, scores = SCORES, extra, distort }: Sheet = {}) {
  return drawScan(layout, page, (p) => {
    if (page === 1) {
      exam(p, no)
      chosen.forEach((v, i) => v && p.fill(option(i + 1, v)))
    }
    scores.forEach((s, i) => s >= 0 && pageOf(i) === page && stroke(p, i, s))
    extra?.(p, page)
  }, distort)
}
export const recognize = (img: Pixels, options: Options = {}, template: SheetTemplate | undefined = t): Outcome =>
  recognizePage(cv, img, (id) => (id === ID ? template : undefined), { view: false, ...options })
export const scan = (page: number, sheet?: Sheet) => recognize(image(page, sheet))

/** 识别指定的页，默认正反两面 */
export function read(sheet?: Sheet, pages = [1, 2]) {
  const list: (PageReading | undefined)[] = [undefined, undefined]
  for (const page of pages) {
    const r = scan(page, sheet)
    if (!r.ok) throw new Error(`第 ${page} 页 ${r.failure}`)
    if (r.code.page !== page || r.code.copy !== 17) throw new Error(`页码读错：${JSON.stringify(r.code)}`)
    list[page - 1] = r.reading
  }
  return { pages: list, examNo: list[0]?.examNo, objective: list[0]?.objective ?? [], subjective: list.flatMap((p) => p?.subjective ?? []) }
}
