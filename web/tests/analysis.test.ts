import { describe, expect, it } from 'vitest'
import { analysisBook } from '../src/analysis/book'
import { bandsOf, bandText, entriesOf, isPass, lostByPerson, questionStats, summarize } from '../src/analysis/stats'
import { gradeSheet } from '../src/scan/grade'
import type { Sheet } from '../src/scan/sheets'
import type { PageReading } from '../src/scan/types'
import { objectiveRow, unifiedSpec } from '../src/sheet/defaults'
import { layoutSheet } from '../src/sheet/layout'

const spec = unifiedSpec()
const t = layoutSheet('K7Q2M9XA', { ...spec, objective: [objectiveRow('一、单项选择题', 'single', 2, 4, 5, 2), objectiveRow('二、多项选择题', 'multiple', 1, 4, 6, 1)], subjective: [spec.subjective[spec.subjective.length - 1]] }).template
const last = t.subjective[0]
const ANSWERS = ['A', 'B', 'ACD']
const reading = (absent = false) => ({ objective: [], subjective: [], examNo: null, absent }) as unknown as PageReading

/** 值全部人工给出，走真实的算分程序 */
function sheet(copy: number, examNo: string, values: string[], score: number, more: { absent?: boolean; todo?: string[] } = {}): Sheet {
  const all = Object.fromEntries([['exam', examNo], ...values.map((v, i) => [`q${i + 1}`, v]), [`q${last.no}`, String(score)]].map(([k, value]) => [k, { value, at: 1 }]))
  const grade = gradeSheet(t, ANSWERS, t.pages.map(() => reading(more.absent)), all)
  return { copy, pages: [], grade, conflict: false, stranger: false, todo: more.todo ?? [], unmarked: 0, judging: 0, total: more.todo?.length ? null : grade.total }
}
const PEOPLE = new Map([['0001', '甲|软件部'], ['0002', '乙|软件部'], ['0003', '丙|游戏部'], ['0004', '丁|游戏部'], ['0005', '戊|游戏部'], ['0413', '己|软件部']].map(([no, s]) => [no, { name: s.split('|')[0], department: s.split('|')[1] }]))
const sheets = [
  sheet(1, '0001', ['A', 'B', 'ACD'], 9), // 5+5+6+9=25
  sheet(2, '0002', ['A', 'C', 'AC'], 8), // 5+0+3+8=16
  sheet(3, '0003', ['', 'B', 'ACD'], 5), // 0+5+6+5=16
  sheet(4, '0004', ['A', 'B', 'AB'], 0, { todo: ['1 处待复核'] }),
  sheet(5, '0005', ['', '', ''], 0, { absent: true }),
]
const entries = entriesOf(sheets, (no) => PEOPLE.get(no), ['0413'])
const stats = questionStats(t, entries, new Map())

describe('名次和统计', () => {
  it('同分同名次，部门名次另算；没有总分的不排名，排在后面', () => {
    expect(entries.map((e) => [e.name, e.total, e.rank, e.deptRank, e.state])).toEqual([
      ['甲', 25, 1, 1, 'done'], ['乙', 16, 2, 2, 'done'], ['丙', 16, 2, 1, 'done'], ['丁', null, null, null, 'open'], ['戊', null, null, null, 'absent'], ['己', null, null, null, 'missing'],
    ])
    const four = entriesOf([sheet(1, '0001', ['A', 'B', 'ACD'], 9), sheet(2, '0002', ['A', 'C', 'AC'], 8), sheet(3, '0003', ['', 'B', 'ACD'], 5), sheet(4, '0004', ['', '', ''], 0)], () => undefined, [])
    expect(four.map((e) => e.rank)).toEqual([1, 2, 2, 4])
  })
  it('平均分、中位数、及格率，刚好压线算及格', () => {
    expect(summarize([60, 59.5, 80, 100], 100, 60)).toEqual({ count: 4, mean: 74.875, median: 70, max: 100, min: 59.5, passed: 3, passRate: 0.75 })
    expect(summarize([7, 3, 5], 10, 60)?.median).toBe(5)
    expect(summarize([], 100, 60)).toBeNull()
    expect(isPass(42, 70, 60)).toBe(true)
  })
  it('分数段不重不漏，满分落在最后一段', () => {
    const b = bandsOf([0, 9.5, 10, 89.5, 90, 100], 100)
    expect(b.map((x) => x.count)).toEqual([2, 1, 0, 0, 0, 0, 0, 0, 1, 2])
    expect([bandText(b[0], 100), bandText(b[9], 100)]).toEqual(['0 至不满 10 分', '90 至 100 分'])
    for (const full of [7, 36, 89, 100, 120, 150, 730]) {
      const x = bandsOf(Array.from({ length: full * 2 + 1 }, (_, i) => i / 2), full)
      expect(x.length).toBeLessThanOrEqual(12)
      expect(x.reduce((a, y) => a + y.count, 0)).toBe(full * 2 + 1)
      expect([x[0].from, x[x.length - 1].to]).toEqual([0, full])
    }
  })
})

describe('每题得分率和错题', () => {
  it('只算出了总分的人；多选漏选按得分算', () => {
    expect(stats.map((q) => [q.no, q.mean])).toEqual([[1, 10 / 3], [2, 10 / 3], [3, 5], [last.no, 22 / 3]])
    expect(stats[2].rate).toBeCloseTo(5 / 6)
    expect(stats[0].blank).toBe(1)
    expect(stats[2].picks).toEqual([{ value: 'A', count: 3 }, { value: 'B', count: 0 }, { value: 'C', count: 3 }, { value: 'D', count: 2 }])
  })
  it('按人列出没得满分的题，失分之和等于满分减总分', () => {
    const lost = lostByPerson(stats)
    for (const e of entries.filter((x) => x.state === 'done')) expect((lost.get(e.key) ?? []).reduce((a, x) => a + x.lost.full - x.lost.score, 0)).toBe(t.totalScore - e.total!)
  })
  it('工作簿：准考证号保留前导零，没有总分的写明原因', () => {
    const book = analysisBook({ title: '测试', scope: '全部', full: t.totalScore, pass: 60, entries, stats, departments: ['软件部', '游戏部'] })
    expect(book.map((s) => s.name)).toEqual(['概况', '成绩排名', '每题得分率', '错题-按题', '错题-按人'])
    const ranking = book[1].rows
    expect(ranking[1].slice(0, 6)).toEqual([1, 1, '0001', '甲', '软件部', 25])
    expect(ranking.slice(4).map((r) => [r[2], r[5]])).toEqual([['0004', '没有完成'], ['0005', '缺考'], ['0413', '没有答卷']])
    for (const s of book) expect(Math.max(...s.rows.map((r) => r.length))).toBeLessThanOrEqual(s.widths.length)
  })
  it('没有人出分时不报错', () => {
    const none = entries.filter((e) => e.state !== 'done')
    expect(() => analysisBook({ title: '', scope: '', full: 100, pass: 60, entries: none, stats: questionStats(t, none, new Map()), departments: ['游戏部'] })).not.toThrow()
  })
})
