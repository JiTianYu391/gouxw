import { describe, expect, it } from 'vitest'
import { findConflicts, gradeSheet } from '../src/scan/grade'
import { CHOSEN, KEY, option, read, RED, stroke, t } from './student'

describe('拿不准的进人工复核，不判零', () => {
  const without = (no: number) => CHOSEN.map((v, i) => (i + 1 === no ? '' : v))

  it('漏涂', () => {
    const reading = read({ chosen: without(7) })
    expect(reading.objective[6]).toMatchObject({ value: null, issue: 'blank' })
    const g = gradeSheet(t, KEY, reading.pages, {})
    expect(g.total).toBeNull()
    expect(g.objective[6].score).toBeNull()
    expect(g.pending).toEqual([{ key: 'q7', page: 1, label: '第 7 题', reason: '没有填涂' }])
  })

  it('多涂', () => {
    const reading = read({ extra: (p) => p.fill(option(1, 'A')) }, [1])
    expect(reading.objective[0]).toMatchObject({ value: null, issue: 'multiple', marked: ['A', 'D'] })
  })

  it('没擦干净', () => {
    const reading = read({ extra: (p) => p.fill(option(1, 'A'), 150, 0.75) }, [1])
    expect(reading.objective[0]).toMatchObject({ value: null, issue: 'unclear' })
  })

  it('只打了勾', () => {
    const o = option(9, 'B')
    const reading = read({ chosen: without(9), extra: (p) => (p.line(o.x + 1, o.y + 1.2, o.x + 2, o.y + 2.1, 0.5, [50, 50, 50]), p.line(o.x + 2, o.y + 2.1, o.x + 4, o.y + 0.5, 0.5, [50, 50, 50])) }, [1])
    expect(reading.objective[8].value).toBeNull()
    expect(reading.objective[8].issue).not.toBeNull()
  })

  it('考号某位漏涂、多涂', () => {
    expect(read({ no: '082' }, [1]).examNo).toMatchObject({ digits: [0, 8, 2, null], value: null, issue: 'blank' })
    expect(read({ extra: (p) => p.fill(t.examNo.digits[1].options[3]) }, [1]).examNo).toMatchObject({ value: null, issue: 'multiple' })
  })

  it('一条打分条有两道红线', () => {
    const reading = read({ extra: (p) => stroke(p, 1, 6) }, [1])
    expect(reading.subjective[1]).toMatchObject({ score: null, issue: 'multiple' })
    expect(reading.subjective[1].lines).toHaveLength(2)
    expect(reading.subjective[0].score).toBe(4)
  })

  it('没有红线、画在空白格、压在格线上', () => {
    expect(read({ scores: [-1, 9, 12, 10] }, [1]).subjective[0]).toMatchObject({ score: null, issue: 'none' })
    expect(read({ scores: [-1, 9, 12, 10], extra: (p) => stroke(p, 0, null) }, [1]).subjective[0]).toMatchObject({ score: null, issue: 'outside' })
    expect(read({ scores: [-1, 9, 12, 10], extra: (p) => stroke(p, 0, 4, 4.12) }, [1]).subjective[0]).toMatchObject({ score: null, issue: 'border' })
  })

  it('打分条里涂抹成一团', () => {
    const c = t.subjective[0].bar!.cells.find((x) => x.value === 4)!
    const reading = read({ scores: [-1, 9, 12, 10], extra: (p) => p.line(c.x + c.w / 2, c.y - 1, c.x + c.w / 2, c.y + 6, 3.5, RED) }, [1])
    expect(reading.subjective[0]).toMatchObject({ score: null, issue: 'unclear' })
  })

  it('打分条上的黑色字迹不当成打分', () => {
    const bar = t.subjective[2].bar!
    const reading = read({ extra: (p) => p.line(bar.x + 60, bar.y - 5, bar.x + 62, bar.y + 9, 0.6, [20, 20, 20]) }, [2])
    expect(reading.subjective[0].score).toBe(12)
  })

  it('灰度扫描：单选照常，解答题全部复核', () => {
    const reading = read({ distort: { gray: true, noise: 10 } })
    expect(reading.objective.map((q) => q.value)).toEqual(CHOSEN)
    expect(reading.subjective.map((q) => q.issue)).toEqual(['gray', 'gray', 'gray', 'gray'])
  })

  it('考号重复', () => {
    expect([...findConflicts([{ id: 'a', examNo: '0826' }, { id: 'b', examNo: '0413' }, { id: 'c', examNo: '0826' }, { id: 'd', examNo: null }, { id: 'e', examNo: null }])]).toEqual(['a', 'c'])
  })
})
