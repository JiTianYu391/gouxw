import { describe, expect, it } from 'vitest'
import { gradeSheet } from '../src/scan/grade'
import { CHOSEN, KEY, read, SCORES, t } from './student'
import type { Distort } from './synth'

describe('验收用例：错 3 道单选，解答题 4、9、12、10，总分 89', () => {
  const cases: [string, Distort][] = [
    ['原样', {}],
    ['顺时针 3°', { rotate: 3 }],
    ['逆时针 3°', { rotate: -3 }],
    ['噪点', { noise: 45 }],
    ['偏暗', { gain: 0.6 }],
    ['偏亮、对比度低', { gain: 0.55, offset: 115 }],
    ['左右亮度不均', { shade: 0.45 }],
    ['3° + 噪点 + 偏暗', { rotate: 3, noise: 30, gain: 0.65 }],
    ['-3° + 噪点 + 偏亮', { rotate: -3, noise: 30, gain: 0.8, offset: 50 }],
    ['倒着扫', { rotate: 180 }],
    ['横着扫', { rotate: 91.5 }],
    ['四周黑边', { rotate: 2, border: 12 }],
  ]
  it.each(cases)('%s', (_, distort) => {
    const reading = read({ distort })
    expect(reading.examNo?.value).toBe('0826')
    expect(reading.objective.map((q) => q.value)).toEqual(CHOSEN)
    expect(reading.subjective.map((q) => q.score)).toEqual(SCORES)
    const g = gradeSheet(t, KEY, reading.pages, {})
    expect(g.pending).toEqual([])
    expect(g.objectiveScore).toBe(54)
    expect(g.total).toBe(89)
  })
})
