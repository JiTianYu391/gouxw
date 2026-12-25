import { describe, expect, it } from 'vitest'
import { gradeSheet } from '../src/scan/grade'
import { recognizePage } from '../src/scan/recognize'
import { unifiedSpec } from '../src/sheet/defaults'
import { layoutSheet } from '../src/sheet/layout'
import { cv, ID } from './student'
import { type Distort, drawScan, type Paper } from './synth'

const layout = layoutSheet(ID, unifiedSpec(), 17)
const t = layout.template
/** 虚构考生的选择：每题轮着选，多选选两到三个 */
const CHOSEN = t.objective.map((q, i) => (q.type === 'multiple' ? ['AC', 'BCD', 'AB', 'ABCD', 'D'][i % 5] : q.options[i % q.options.length].value))
const option = (no: number, v: string) => t.objective[no - 1].options.find((o) => o.value === v)!

interface Marks { chosen?: string[]; extra?: (p: Paper) => void; distort?: Distort }
function scan(page: number, { chosen = CHOSEN, extra, distort }: Marks = {}, photo = false) {
  const image = drawScan(layout, page, (p) => {
    if (page === 1) {
      ;[...'0413'].forEach((ch, d) => p.fill(t.examNo.digits[d].options[Number(ch)]))
      chosen.forEach((v, i) => [...v].forEach((c) => p.fill(option(i + 1, c))))
    }
    extra?.(p)
  }, distort)
  const r = recognizePage(cv, image, () => t, { view: false, photo })
  if (!r.ok) throw new Error(`第 ${page} 页 ${r.failure}`)
  expect(r.code).toEqual({ cardId: ID, copy: 17, page })
  return r.reading
}

describe('统考版识别', () => {
  const cases: [string, Distort, boolean?][] = [
    ['原样', {}],
    ['3° + 噪点 + 偏暗', { rotate: 3, noise: 30, gain: 0.65 }],
    ['-3° + 噪点 + 偏亮', { rotate: -3, noise: 30, gain: 0.8, offset: 50 }],
    ['倒着扫', { rotate: 180 }],
    ['手机照片', { tilt: 0.12, rotate: 2, border: 18, desk: 90, shade: 0.4, noise: 8 }, true],
  ]
  it.each(cases)('%s：45 题（含多选）和考号全对', (_, distort, photo) => {
    const r = scan(1, { distort }, photo)
    expect(r.examNo?.value).toBe('0413')
    expect(r.absent).toBe(false)
    expect(r.objective.map((q) => q.value)).toEqual(CHOSEN)
  })

  it('背面没有打分条，只读二维码', () => {
    expect(scan(2, { distort: { rotate: -2, noise: 20 } })).toMatchObject({ objective: [], subjective: [], examNo: null })
  })

  it('多选有一笔很淡，转人工', () => {
    const r = scan(1, { extra: (p) => p.fill(option(16, 'B'), 165, 0.6) })
    expect(r.objective[15]).toMatchObject({ value: null, issue: 'unclear' })
  })

  it('单选涂两个仍转人工', () => {
    expect(scan(1, { extra: (p) => p.fill(option(1, 'B')) }).objective[0]).toMatchObject({ value: null, issue: 'multiple', marked: ['A', 'B'] })
  })

  it('缺考标记：涂了、没涂、涂得不清楚', () => {
    const none = t.objective.map(() => '')
    const away = scan(1, { chosen: none, extra: (p) => p.fill(t.absent!) })
    expect(away.absent).toBe(true)
    expect(gradeSheet(t, [], [away, undefined], {})).toMatchObject({ absent: true, examNo: '0413', pending: [] })
    expect(scan(1, { extra: (p) => p.fill(t.absent!, 170, 0.6) }).absent).toBeNull()
  })
})
