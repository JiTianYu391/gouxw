import { readFileSync } from 'node:fs'
import { PDFDocument } from 'pdf-lib'
import { describe, expect, it } from 'vitest'
import { pageCode, parsePageCode } from '../src/sheet/code'
import { answerRow, newCardId, objectiveRow, partLabels, sampleSpec, unifiedSpec } from '../src/sheet/defaults'
import { LayoutError, layoutSheet, validateSpec } from '../src/sheet/layout'
import { MissingGlyphError, renderPages, renderPdf } from '../src/sheet/pdf'
import type { FontFile } from '../src/sheet/fonts'
import type { Prim, SheetSpec } from '../src/sheet/types'
import { upgradeSpec } from '../src/sheet/upgrade'

const ID = 'K7Q2M9XA'
const load = async (id: FontFile) => {
  const file = { base: 'gx-song-base', ext: 'gx-song-ext', serif: 'gx-serif' }[id]
  return new Uint8Array(readFileSync(new URL(`../public/fonts/${file}.ttf`, import.meta.url)))
}
const near = (a: number, b: number, tol = 0.35) => expect(Math.abs(a - b), `${a} 与 ${b}`).toBeLessThanOrEqual(tol)

describe('样张结构', () => {
  const t = layoutSheet(ID, sampleSpec()).template

  it('满分 100，题号 1 到 34', () => {
    expect(t.totalScore).toBe(100)
    expect(t.objective.map((q) => q.no)).toEqual(Array.from({ length: 30 }, (_, i) => i + 1))
    expect(t.subjective.map((q) => [q.no, q.score])).toEqual([[31, 8], [32, 10], [33, 12], [34, 10]])
  })

  it('解答题框位置与样张测量值一致', () => {
    near(t.subjective[0].bar!.y, 160.28)
    near(t.subjective[1].bar!.y, 225.39)
    near(t.subjective[2].bar!.y, 74.85)
    near(t.subjective[3].bar!.y, 156.03)
    const last = t.subjective[3].regions[0]
    near(last.y + last.h, 244.21)
  })

  it('32 题跨页，续答区在背面顶部；其余题不跨页', () => {
    expect(t.subjective.map((q) => q.regions.map((r) => r.page))).toEqual([[1], [1, 2], [2], [2]])
    near(t.subjective[1].regions[1].y, 19.95)
    expect(t.subjective.map((q) => q.page)).toEqual([1, 1, 2, 2])
  })

  it('打分条 22 格，最右一格留空，从右往左为 0 到满分', () => {
    for (const q of t.subjective) {
      const values = q.bar!.cells.map((c) => c.value).reverse()
      expect(values).toHaveLength(22)
      expect(values[0]).toBeNull()
      expect(values.slice(1, q.score + 2)).toEqual(Array.from({ length: q.score + 1 }, (_, i) => i))
      expect(values.slice(q.score + 2).every((v) => v === null)).toBe(true)
    }
  })

  it('每行 5 组，第 26 题换到下一排', () => {
    const a = (no: number) => t.objective[no - 1].options[0]
    expect(a(21).y).toBeCloseTo(a(1).y)
    expect(a(26).x).toBeCloseTo(a(1).x)
    near(a(26).y - a(5).y, 10)
  })

  it('考号 4 位，每位 0 到 9，右边线与样张一致', () => {
    expect(t.examNo.digits.map((d) => d.options.map((o) => o.value))).toEqual(Array(4).fill([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]))
    near(t.examNo.digits[3].write.x + t.examNo.digits[3].write.w, 187.22)
  })

  it('印部门和本系统网址', () => {
    const texts = layoutSheet(ID, sampleSpec()).pages.flat().flatMap((p) => (p.t === 'text' ? [p.text] : []))
    expect(texts).toContain('部门:')
    expect(texts.join()).not.toContain('班级')
    expect(texts).toContain('成绩查询:登录goutoustdio.top/exam查看(用户名和初始密码均为准考证号)')
  })

  it('默认不印样张没有的内容', () => {
    const texts = layoutSheet(ID, sampleSpec()).pages.flat().flatMap((p) => (p.t === 'text' ? [p.text] : []))
    expect(texts.join()).not.toMatch(/注意事项|填涂示例|zhixue|智学/)
  })
})

describe('份号', () => {
  it('同一份的正反面编号相同，份与份之间只有编号和二维码不同', () => {
    const [a, b] = [layoutSheet(ID, sampleSpec(), 1), layoutSheet(ID, sampleSpec(), 2)]
    expect(a.template).toEqual(b.template)
    const serials = (l: typeof a) => l.pages.map((p) => p.flatMap((x) => (x.t === 'text' && /-\d{4}$/.test(x.text) ? [x.text.slice(-13)] : [])))
    expect(serials(b)).toEqual([[`${ID}-0002`], [`${ID}-0002`]])
    const rest = (l: typeof a) => l.pages.map((p) => p.filter((x) => (x.t === 'text' ? !/-\d{4}$/.test(x.text) : x.t !== 'fill')))
    expect(rest(a)).toEqual(rest(b))
  })

  it('二维码内容可还原，其他内容不认', () => {
    const code = { cardId: ID, copy: 413, page: 2 }
    expect(pageCode(code)).toBe(`GX2-${ID}-0413-2`)
    expect(parsePageCode(pageCode(code))).toEqual(code)
    expect(parsePageCode('https://example.com')).toBeNull()
  })

  it('背面上方不印任何文字，页脚只有页码和编号', () => {
    const [, back] = layoutSheet(ID, sampleSpec()).pages
    const texts = back.flatMap((p) => (p.t === 'text' ? [{ y: p.y, text: p.text }] : []))
    expect(texts.filter((x) => x.y < 74)).toEqual([])
    expect(texts.filter((x) => x.y > 277).map((x) => x.text)).toEqual(['第2页 共2页', `${ID}-0001`])
  })

  it('题少时只有一页', () => {
    const { pages, template } = layoutSheet(ID, { ...sampleSpec(), subjective: [answerRow('解答题', 8, 60)] })
    expect([pages.length, template.pages.length]).toEqual([1, 1])
    expect(pages[0].some((p) => p.t === 'text' && p.text === '第1页 共1页')).toBe(true)
  })
})

describe('可变结构', () => {
  it.each([[5, 1], [25, 1], [26, 2], [50, 2], [51, 3]])('%i 道单选占 %i 排，外框随题量变化', (count, batches) => {
    const spec = { ...sampleSpec(), objective: [objectiveRow('单选题', 'single', count, 4, 1)], subjective: [] }
    const ys = new Set(layoutSheet(ID, spec).template.objective.filter((_, i) => i % 5 === 0).map((q) => q.options[0].y))
    expect(ys.size).toBe(batches)
  })

  it.each([2, 3, 5, 6, 7, 8])('%i 个选项时不超出边框，组间不重叠', (options) => {
    const spec = { ...sampleSpec(), objective: [objectiveRow('单选题', 'single', 40, options, 1)], subjective: [] }
    const boxes = layoutSheet(ID, spec).template.objective.flatMap((q) => q.options)
    expect(Math.max(...boxes.map((b) => b.x + b.w))).toBeLessThan(196.2)
    for (let i = 0; i < boxes.length; i++)
      for (let j = i + 1; j < boxes.length; j++) {
        const [a, b] = [boxes[i], boxes[j]]
        expect(a.x + a.w > b.x && b.x + b.w > a.x && a.y + a.h > b.y && b.y + b.h > a.y).toBe(false)
      }
  })

  it('放不下时报错，不输出残缺的卡', () => {
    const tall = sampleSpec()
    tall.subjective.push(answerRow('', 10, 120))
    expect(() => layoutSheet(ID, tall)).toThrow(LayoutError)
    expect(() => layoutSheet(ID, { ...sampleSpec(), title: '很长的考试标题'.repeat(8) })).toThrow(/标题过长/)
  })

  it('满分超过打分条格数时拒绝', () => {
    const spec = sampleSpec()
    spec.subjective[0].score = 21
    expect(validateSpec(spec).join()).toMatch(/第 31 题满分/)
    // 不印打分条时不受格数限制
    expect(validateSpec({ ...spec, bars: false })).toEqual([])
  })
})

describe('PDF', () => {
  it('A4 尺寸，每份两页，内嵌子集字体，体积小', async () => {
    const pdf = await renderPdf([1, 2, 3].map((n) => layoutSheet(ID, sampleSpec(), n)), load)
    const doc = await PDFDocument.load(pdf)
    expect(doc.getPages().map((p) => [p.getWidth(), p.getHeight()].map((v) => Math.round((v * 25.4) / 72)))).toEqual(Array(6).fill([210, 297]))
    expect(pdf.length).toBeLessThan(200_000)
  })

  it('生僻人名字用扩展字库，字库没有的字报错而不是印空白', async () => {
    await expect(renderPdf([layoutSheet(ID, { ...sampleSpec(), title: '喆珺玥考试' })], load)).resolves.toBeTruthy()
    await expect(renderPdf([layoutSheet(ID, { ...sampleSpec(), title: '考试😀' })], load)).rejects.toThrow(MissingGlyphError)
  })
})

it('卡号为 8 位，不含易混字符', () => {
  for (let i = 0; i < 200; i++) expect(newCardId()).toMatch(/^[2-9A-HJ-NP-Z]{8}$/)
})

describe('字库', () => {
  const page = (text: string): Prim[][] => [[{ t: 'text', x: 20, y: 20, text, size: 4, font: 'song', bold: false, anchor: 'start' }]]
  it('题目里常用的符号都印得出来', async () => {
    const text = 'O(n²)、x³、10⁹、H₂O、log₂n、37.5°C、±0.5、3×4÷2、½、µs、café、α β π λ、≤ ≥ ≠ ≈ ∞ √ ∑、→ ← ↑ ↓、✓ ✗、•、–、—、…、￥ € £、© ®、①②③、│─┌└├'
    expect((await PDFDocument.load(await renderPages(page(text), { title: '符号' }, load))).getPageCount()).toBe(1)
  })
})

describe('卷标', () => {
  const words = (pages: Prim[][]) => pages.map((p) => p.flatMap((x) => (x.t === 'text' ? [x.text] : [])))
  const pages = (parts: SheetSpec['parts']) => words(layoutSheet('ABCDEFGH', { ...unifiedSpec(), parts }).pages)
  it('正反面各自开关，字可以改', () => {
    const [front, back] = pages(partLabels(true))
    expect([front.includes('第Ⅰ卷'), back.includes('第Ⅱ卷')]).toEqual([true, true])
    const only = pages({ front: { show: false, text: '第Ⅰ卷' }, back: { show: true, text: '非选择题部分' } })
    expect([only[0].includes('第Ⅰ卷'), only[1].includes('非选择题部分')]).toEqual([false, true])
    expect(pages(partLabels(false)).flat().some((t) => t.includes('卷') && t.startsWith('第'))).toBe(false)
  })
  it('正面卷标印在原有的空当里，关掉不动坐标；反面关掉后内容上移，不留空白', () => {
    const top = (front: boolean, back: boolean) => {
      const { template } = layoutSheet('ABCDEFGH', { ...unifiedSpec(), parts: { front: { show: front, text: '第Ⅰ卷' }, back: { show: back, text: '第Ⅱ卷' } } })
      const back1 = template.subjective.find((q) => q.page === 2)!
      return [template.objective[0].options[0].y, (back1.cell ?? back1.regions[0]).y]
    }
    const [on, noBack, noFront] = [top(true, true), top(true, false), top(false, true)]
    expect(noBack[0]).toBe(on[0])
    expect(noBack[1]).toBeLessThan(on[1])
    expect(noFront).toEqual(on)
  })
  it('太长的卷标不让印，旧数据的开关照旧', () => {
    expect(() => pages({ front: { show: true, text: '很长的卷标'.repeat(20) }, back: { show: false, text: '' } })).toThrow()
    const { parts: _, ...old } = unifiedSpec()
    expect(upgradeSpec({ ...old, showParts: true }).parts).toEqual(partLabels(true))
    expect(upgradeSpec({ ...old, showParts: false }).parts).toEqual(partLabels(false))
  })
})
