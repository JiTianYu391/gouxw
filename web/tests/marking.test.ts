import { describe, expect, it } from 'vitest'
import { formatAnswers, gradeSheet, parseAnswers } from '../src/scan/grade'
import { DEFAULT_RULES, listTasks, type Mark, markId, type Role, roleFor, type Rules, scoreChoice, settle } from '../src/scan/marks'
import { objectiveRow, sampleSpec, unifiedSpec } from '../src/sheet/defaults'
import { layoutSheet } from '../src/sheet/layout'

const ID = 'K7Q2M9XA'
const t = layoutSheet(ID, unifiedSpec()).template
const rules = (r: Partial<Rules> = {}): Rules => ({ ...DEFAULT_RULES, ...r })
const mark = (task: number, role: Role, by: string, scores: Record<number, number>): Mark => ({ id: markId(ID, 1, task, role), cardId: ID, copy: 1, task, role, by, at: role, scores })

describe('多选题给分', () => {
  const give = (value: string, r: Partial<Rules>, answer = 'ACD', full = 6) => scoreChoice('multiple', full, answer, value, rules(r))
  it('全对满分，有错选不得分，未作答不得分', () => {
    expect(give('ACD', {})).toEqual({ result: 'right', score: 6 })
    expect(give('ABC', {})).toEqual({ result: 'wrong', score: 0 })
    expect(give('', {})).toEqual({ result: 'wrong', score: 0 })
  })
  it('漏选按规则给分，精确到 0.5', () => {
    expect(give('AC', { partial: 'zero' })).toEqual({ result: 'partial', score: 0 })
    expect(give('AC', { partial: 'half' }).score).toBe(3)
    expect(give('AC', { partial: 'fixed', partialScore: 2 }).score).toBe(2)
    expect(give('AC', { partial: 'fixed', partialScore: 99 }).score).toBe(6)
    expect(give('AC', { partial: 'share' }).score).toBe(4)
    expect(give('A', { partial: 'share' }).score).toBe(2)
    expect(give('A', { partial: 'share' }, 'ACD', 4).score).toBe(1)
    expect(give('A', { partial: 'half' }, 'AC', 3).score).toBe(1.5)
  })
  it('单选没有漏选', () => expect(scoreChoice('single', 2, 'A', 'B', rules())).toEqual({ result: 'wrong', score: 0 }))
})

describe('双评和仲裁', () => {
  const [blanks, essay] = [listTasks(t, rules())[0], listTasks(t, rules()).at(-1)!]
  const two = rules({ double: true, gap: 2 })

  it('一组填空题合为一项', () => {
    expect(blanks).toMatchObject({ task: 46, full: 10, label: '第 46–50 题' })
    expect(listTasks(t, rules()).map((k) => k.task)).toEqual([46, 51, 52, 53])
  })
  it('单评：一人评完就定分', () => {
    expect(settle(essay, [], rules()).state).toBe('todo')
    expect(settle(essay, [mark(53, 1, '甲', { 53: 9 })], rules())).toMatchObject({ state: 'done', scores: { 53: 9 } })
  })
  it('分差不超过限值取平均', () => {
    const r = settle(essay, [mark(53, 1, '甲', { 53: 9 }), mark(53, 2, '乙', { 53: 10 })], two)
    expect(r).toMatchObject({ state: 'done', scores: { 53: 9.5 }, gap: 1 })
    expect(settle(essay, [mark(53, 1, '甲', { 53: 9 }), mark(53, 2, '乙', { 53: 9.5 })], two).scores).toEqual({ 53: 9.5 })
  })
  it('分差超过限值进仲裁，以仲裁分为准', () => {
    const pair = [mark(53, 1, '甲', { 53: 5 }), mark(53, 2, '乙', { 53: 8 })]
    expect(settle(essay, pair, two)).toMatchObject({ state: 'judge', scores: null, gap: 3 })
    expect(settle(essay, [...pair, mark(53, 3, '丙', { 53: 7 })], two)).toMatchObject({ state: 'done', scores: { 53: 7 } })
  })
  it('填空题的分差逐空累计，不会互相抵消', () => {
    const a = mark(46, 1, '甲', { 46: 2, 47: 0, 48: 2, 49: 0, 50: 1 })
    const b = mark(46, 2, '乙', { 46: 0, 47: 2, 48: 2, 49: 0, 50: 1 })
    expect(settle(blanks, [a, b], two)).toMatchObject({ state: 'judge', gap: 4 })
  })
  it('同一人不能评两次，也不能仲裁自己评过的', () => {
    const one = settle(essay, [mark(53, 1, '甲', { 53: 5 })], two)
    expect([roleFor(one, '甲'), roleFor(one, '乙')]).toEqual([null, 2])
    const judge = settle(essay, [mark(53, 1, '甲', { 53: 5 }), mark(53, 2, '乙', { 53: 9 })], two)
    expect([roleFor(judge, '甲'), roleFor(judge, '乙'), roleFor(judge, '丙')]).toEqual([null, null, 3])
  })
  it('月考版默认看红笔，勾选后也在屏幕上阅', () => {
    const m = layoutSheet(ID, sampleSpec()).template
    expect(listTasks(m, rules())).toEqual([])
    expect(listTasks(m, rules({ online: true })).map((k) => [k.task, k.full])).toEqual([[31, 8], [32, 10], [33, 12], [34, 10]])
  })
})

describe('答案文本', () => {
  const single = (n: number) => Array.from({ length: n }, (_, i) => ({ no: i + 1, type: 'single' as const, options: 4 }))
  const mixed = [...single(3), { no: 4, type: 'multiple' as const, options: 4 }, { no: 5, type: 'multiple' as const, options: 4 }, { no: 6, type: 'single' as const, options: 2 }]

  it('单选可以连写，带题号从该题起', () => {
    expect(parseAnswers('1-5 dbadc 6. B，7. A', single(7))).toEqual({ answers: ['D', 'B', 'A', 'D', 'C', 'B', 'A'], error: null })
    expect(parseAnswers('5. C', single(5)).answers).toEqual(['', '', '', '', 'C'])
  })
  it('多选每题隔开写，字母顺序不限；判断写对错', () => {
    expect(parseAnswers('1-3 ABC 4 DCA 5 AB 6 错', mixed)).toEqual({ answers: ['A', 'B', 'C', 'ACD', 'AB', 'B'], error: null })
    expect(parseAnswers('ABC CA BD 对', mixed).answers).toEqual(['A', 'B', 'C', 'AC', 'BD', 'A'])
  })
  it('写错时指出是哪一题', () => {
    expect(parseAnswers('ABE', single(3)).error).toBe('第 3 题没有选项 E，只到 D')
    expect(parseAnswers('ABCD', single(3)).error).toContain('多出 1 个')
    expect(parseAnswers('ABCAC', mixed).error).toContain('第 4 题是多选')
    expect(parseAnswers('9 A', mixed).error).toContain('没有第 9 题')
  })
  it('整理后再解析结果不变，漏录的不错位', () => {
    for (const answers of [['A', 'B', 'C', 'ACD', 'AB', 'B'], ['A', '', 'C', '', 'AB', '']]) expect(parseAnswers(formatAnswers(answers, mixed), mixed)).toEqual({ answers, error: null })
  })
})

describe('合分', () => {
  const key = t.objective.map((q) => (q.type === 'multiple' ? 'ABC' : 'A'))
  const reading = (value: (no: number) => string, absent: boolean | null = false) => ({
    kind: 'scan' as const, quality: { dpi: 200, skew: 0, residual: 0, blur: 0, corners: 4, color: true },
    examNo: { digits: [0, 4, 1, 3], value: '0413', issue: null }, absent,
    objective: t.objective.map((q) => { const v = value(q.no); return { no: q.no, value: v || null, marked: [...v], issue: v ? null : ('blank' as const) } }),
    subjective: [],
  })
  const back = { ...reading(() => ''), examNo: null, absent: false, objective: [] }
  const marks = [mark(46, 1, '甲', { 46: 2, 47: 2, 48: 0, 49: 1, 50: 2 }), mark(51, 1, '甲', { 51: 10 }), mark(52, 1, '甲', { 52: 0 }), mark(53, 1, '甲', { 53: 11.5 })]

  it('大题小计、漏选得分和屏幕评分加到总分', () => {
    // 第 1 题错，第 16 题漏选（3 分的一半）
    const g = gradeSheet(t, key, [reading((no) => (no === 1 ? 'B' : no === 16 ? 'AC' : key[no - 1])), back], {}, rules(), marks)
    expect(g.sections).toEqual([14, 13.5, 10, 15])
    expect(g).toMatchObject({ objectiveScore: 52.5, subjectiveScore: 28.5, total: 81, pending: [] })
  })
  it('还有题没阅时不给总分', () => {
    const g = gradeSheet(t, key, [reading((no) => key[no - 1]), back], {}, rules(), marks.slice(1))
    expect(g.total).toBeNull()
    expect(g.tasks.filter((k) => k.result.state === 'todo').map((k) => k.task)).toEqual([46])
  })
  it('人工改分优先于屏幕评分', () => {
    expect(gradeSheet(t, key, [reading((no) => key[no - 1]), back], { q52: { value: '6', at: 1 } }, rules(), marks).total).toBe(55 + 7 + 10 + 6 + 11.5)
  })
  it('缺考：只涂标记没有作答时直接认定，缺反面也不催', () => {
    expect(gradeSheet(t, key, [reading(() => '', true), undefined], {}, rules())).toMatchObject({ absent: true, total: null, pending: [], missingPages: [], examNo: '0413' })
  })
  it('缺考标记和作答并存，或标记不清楚，要人工定', () => {
    const g = gradeSheet(t, key, [reading((no) => key[no - 1], true), back], {}, rules(), marks)
    expect(g).toMatchObject({ absent: false, total: null })
    expect(g.pending[0]).toMatchObject({ key: 'absent', reason: '涂了缺考标记，但有作答' })
    expect(gradeSheet(t, key, [reading((no) => key[no - 1], null), back], {}, rules(), marks).pending[0].reason).toBe('填涂不清楚')
    expect(gradeSheet(t, key, [reading((no) => key[no - 1], true), back], { absent: { value: '0', at: 1 } }, rules(), marks).total).toBe(83.5)
  })
})

it('多选组和单选组题号连续', () => {
  const s = { ...sampleSpec(), objective: [objectiveRow('单选题', 'single', 10, 4, 2), objectiveRow('多选题', 'multiple', 5, 5, 3)], subjective: [] }
  const m = layoutSheet(ID, s).template
  expect(m.sections.map((x) => [x.title, x.nos.length])).toEqual([['单选题', 10], ['多选题', 5]])
  expect(m.objective.map((q) => q.no)).toEqual(Array.from({ length: 15 }, (_, i) => i + 1))
  expect(m.totalScore).toBe(35)
})
