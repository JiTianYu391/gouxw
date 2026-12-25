import { describe, expect, it } from 'vitest'
import { gradeSheet, parseAnswers } from '../src/scan/grade'
import { judgeMarks, recognizePage } from '../src/scan/recognize'
import { CHOSEN, cv, ID, image, KEY, read, recognize, scan, stroke, t } from './student'

describe('整页失败要说明原因', () => {
  const L = t.pages[0].locators
  const pad = (r: { x: number; y: number; w: number; h: number }) => ({ x: r.x - 1, y: r.y - 1, w: r.w + 2, h: r.h + 2 })

  it.each([0, 1, 2, 3])('扫描件缺第 %i 个角仍能识别', (i) => {
    const { pages } = read({ extra: (p) => p.erase(pad(L[i])), distort: { rotate: 2 } })
    expect(pages.map((p) => p?.quality.corners)).toEqual([3, 3])
    expect(gradeSheet(t, KEY, pages, {}).total).toBe(89)
  })

  it('照片缺一个角要重拍，并指出是哪个角', () => {
    const img = image(1, { extra: (p) => p.erase(pad(L[3])) })
    expect(recognize(img, { photo: true })).toMatchObject({ ok: false, failure: 'missing-corner', detail: '缺右下角' })
  })

  it('缺两个角报定位失败', () => {
    expect(scan(1, { extra: (p) => (p.erase(pad(L[0])), p.erase(pad(L[3]))) })).toMatchObject({ ok: false, failure: 'no-locator' })
  })

  it('二维码被涂掉时要求指定，指定后可识别', () => {
    const img = image(1, { extra: (p) => p.fill({ x: 30, y: 40, w: 14, h: 18 }, 0, 1) })
    expect(recognize(img)).toMatchObject({ ok: false, failure: 'no-qr' })
    const again = recognize(img, { code: { cardId: ID, copy: 3, page: 1 } })
    expect(again.ok && again.reading.objective.map((q) => q.value)).toEqual(CHOSEN)
  })

  it('本机没有这张卡', () => {
    expect(recognizePage(cv, image(2), () => undefined, { view: false })).toMatchObject({ ok: false, failure: 'unknown-card', code: { cardId: ID, copy: 17, page: 2 } })
  })

  it('白纸', () => {
    expect(recognize({ data: new Uint8ClampedArray(800 * 600 * 4).fill(255), width: 800, height: 600 })).toMatchObject({ ok: false, failure: 'no-locator' })
  })
})

describe('复核和算分', () => {
  it('复核后得出总分；确认未作答计 0 分', () => {
    const { pages } = read({ chosen: CHOSEN.map((v, i) => (i === 6 ? '' : v)), extra: (p, page) => page === 1 && stroke(p, 1, 6) })
    const partial = gradeSheet(t, KEY, pages, { q7: { value: '', at: 1 } })
    expect(partial.total).toBeNull()
    const g = gradeSheet(t, KEY, pages, { q7: { value: '', at: 1 }, q32: { value: '9', at: 2 } })
    expect(g.objective[6]).toMatchObject({ score: 0, manual: true })
    expect(g.total).toBe(87)
  })

  it('只收到一面时不给总分', () => {
    const front = gradeSheet(t, KEY, read({}, [1]).pages, {})
    expect(front).toMatchObject({ examNo: '0826', objectiveScore: 54, total: null, missingPages: [2], pending: [] })
    const back = gradeSheet(t, KEY, read({}, [2]).pages, {})
    expect(back).toMatchObject({ examNo: null, objectiveScore: null, total: null, missingPages: [1] })
  })

  it('答案没设全时不给总分', () => {
    const g = gradeSheet(t, KEY.map((k, i) => (i === 3 ? '' : k)), read().pages, {})
    expect(g.missingAnswers).toBe(1)
    expect(g.total).toBeNull()
  })

  it('答案文本解析', () => {
    expect(parseAnswers('1-5 dbadc 6. B，7. A', 7, 4)).toEqual({ answers: ['D', 'B', 'A', 'D', 'C', 'B', 'A'], error: null })
    expect(parseAnswers('ABE', 3, 4).error).toContain('E')
    expect(parseAnswers('ABCD', 3, 4).error).toContain('多出 1 个')
  })

  it('墨量判定', () => {
    expect(judgeMarks([0, 0.7, 0.01, 0])).toEqual({ marked: [1], issue: null })
    expect(judgeMarks([0.02, 0.05, 0.01, 0]).issue).toBe('blank')
    expect(judgeMarks([0.6, 0.7, 0, 0]).issue).toBe('multiple')
    expect(judgeMarks([0.25, 0.7, 0, 0]).issue).toBe('unclear')
  })
})
