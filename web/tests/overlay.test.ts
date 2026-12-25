import { describe, expect, it } from 'vitest'
import { RED, type Stroke, TEAL } from '../src/result/ink'
import { overlay } from '../src/result/overlay'
import { gradeSheet, type Resolved } from '../src/scan/grade'
import { DEFAULT_RULES, listTasks, type Mark, markId } from '../src/scan/marks'
import type { PageReading } from '../src/scan/types'
import { sampleSpec, unifiedSpec } from '../src/sheet/defaults'
import { layoutSheet } from '../src/sheet/layout'
import type { SheetTemplate } from '../src/sheet/types'

const ID = 'K7Q2M9XA'
const quality = { dpi: 200, skew: 0, residual: 0, blur: 0, corners: 4, color: true }
/** 直接给出识别结果，只测叠加 */
function pages(t: SheetTemplate, chosen: string[], scores: number[] = [], absent = false): PageReading[] {
  return t.pages.map(({ no }) => ({
    kind: 'scan', quality, absent: no === 1 && absent,
    examNo: no === 1 ? { digits: [0, 8, 2, 6], value: '0826', issue: null } : null,
    objective: no === 1 ? t.objective.map((q, i) => ({ no: q.no, value: chosen[i] || null, marked: [...(chosen[i] ?? '')], issue: chosen[i] ? null : 'blank' })) : [],
    subjective: t.subjective.flatMap((q, i) => (q.bar && q.page === no ? [{ no: q.no, score: scores[i], lines: [], issue: null }] : [])),
  }))
}
const boxes = (s: Stroke[], color: string) => s.filter((k) => k.color === color && k.d.endsWith('Z')).length
/** 每个勾叉的路径段数：勾 1 段，半对勾 2 段，叉 2 段且以斜线开头 */
const marks = (s: Stroke[]) => s.filter((k) => k.width === 0.45).map((k) => (k.d.split('M').length === 2 ? '勾' : k.d.split('C').length === 4 ? '半' : '叉'))
const inPaper = (s: Stroke[]) => s.every((k) => [...k.d.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].every(([, x, y]) => Number(x) > 0 && Number(x) < 210 && Number(y) > 0 && Number(y) < 297))

describe('月考版结果图', () => {
  const t = layoutSheet(ID, sampleSpec()).template
  const key = 'DBADCBABDAABBACBDDBBDAABCDCBCB'.split('')
  const chosen = key.map((k, i) => ([12, 24, 30].includes(i + 1) ? (k === 'A' ? 'C' : 'A') : k))
  const grade = (scores: number[], resolved: Resolved = {}) => gradeSheet(t, key, pages(t, chosen, scores), resolved)

  it('验收用例：总分 89，青绿框 27 个，红框 3 个，勾和半对勾位置正确', () => {
    const g = grade([4, 9, 12, 10])
    expect(g.total).toBe(89)
    const [front, back] = [overlay(t, g, 89, 1), overlay(t, g, 89, 2)]
    expect([boxes(front, TEAL), boxes(front, RED), boxes(back, TEAL)]).toEqual([27, 3, 0])
    expect([marks(front), marks(back)]).toEqual([['半', '半'], ['勾', '勾']])
    expect(inPaper([...front, ...back])).toBe(true)
  })
  it('零分画叉', () => expect(marks(overlay(t, grade([0, 9, 12, 0]), 75, 1))).toEqual(['叉', '半']))
  it('总分没定时不写总分，其余照常', () => {
    const g = grade([4, 9, 12, 10])
    expect(overlay(t, g, 89, 1).length - overlay(t, g, null, 1).length).toBe(2)
  })
  it('没定分的题不写分、不画勾叉', () => {
    const list = pages(t, chosen, [4, 9, 12, 10])
    list[0].subjective[0] = { no: 31, score: null, lines: [], issue: 'none' }
    expect(marks(overlay(t, gradeSheet(t, key, list, {}), null, 1))).toEqual(['半'])
  })
  it('100 分和半分都不超出纸面', () => {
    for (const total of [100, 99.5, 0]) expect(inPaper(overlay(t, grade([8, 10, 12, 10]), total, 1))).toBe(true)
  })
})

describe('统考版结果图', () => {
  const t = layoutSheet(ID, unifiedSpec()).template
  const key = t.objective.map((q) => (q.type === 'multiple' ? 'ABC' : 'A'))
  const score: Record<number, number> = { 46: 2, 47: 0, 48: 1.5, 49: 2, 50: 1, 51: 10, 52: 0, 53: 11 }
  const all: Mark[] = listTasks(t, DEFAULT_RULES).map((k) => ({ id: markId(ID, 1, k.task, 1), cardId: ID, copy: 1, task: k.task, role: 1, by: '甲', at: 1, scores: Object.fromEntries(k.items.map((q) => [q.no, score[q.no]])) }))

  it('多选逐个选项画框：选中的正确项青绿，错的红，漏选的不画', () => {
    const g = gradeSheet(t, key, pages(t, key.map((k, i) => (i === 15 ? 'AD' : i === 16 ? 'AB' : k))), {}, DEFAULT_RULES, all)
    const front = overlay(t, g, g.total, 1)
    // 40 道单选 + 3 道全对的多选 9 个 + 第 16 题的 A + 第 17 题的 A、B
    expect([boxes(front, TEAL), boxes(front, RED)]).toEqual([40 + 9 + 1 + 2, 1])
  })
  it('填空一组画一个勾叉，每空单独写分', () => {
    const g = gradeSheet(t, key, pages(t, key), {}, DEFAULT_RULES, all)
    const back = overlay(t, g, g.total, 2)
    expect(marks(back)).toEqual(['半', '勾', '叉', '半'])
    // “46:”是 3 笔黑字，五空共 15 笔
    expect(back.filter((s) => s.color === '#222222')).toHaveLength(15)
    expect(inPaper([...back, ...overlay(t, g, g.total, 1)])).toBe(true)
  })
  it('缺考只写“缺考”', () => {
    const g = gradeSheet(t, key, pages(t, [], [], true), {})
    expect([overlay(t, g, null, 1).length, overlay(t, g, null, 2).length]).toEqual([2, 0])
  })
})
