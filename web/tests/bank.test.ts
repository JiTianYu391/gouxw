import { describe, expect, it } from 'vitest'
import { answersOf, draw, type Exam, newExam, newSection, paperOf, paperScore, problemsOf, sectionNote, specOf } from '../src/exam/compose'
import { layoutPaper, wrap } from '../src/exam/paper'
import { numberer, peopleFromRows, peopleToRows } from '../src/exam/person'
import { checkQuestion, emptyQuestion, type Question, questionsFromRows, questionsToRows, type QuestionType, SAMPLES } from '../src/exam/question'
import { layoutSheet, songWidth, totalScore } from '../src/sheet/layout'

const DEPTS = ['管理部', '软件部', '游戏部']
const make = (id: string, type: QuestionType, more: Partial<Question> = {}): Question => ({ ...emptyQuestion(type), id, stem: `题目 ${id}`, options: type === 'single' || type === 'multiple' ? ['甲', '乙', '丙', '丁'] : [], answer: { single: 'B', multiple: 'AC', judge: 'A', blank: '443', answer: '要点', essay: '要点' }[type], createdAt: 1, updatedAt: 1, ...more })

describe('题目', () => {
  it('答案不论写法都整理成同一种', () => {
    const q = (type: QuestionType, answer: string) => checkQuestion({ ...make('x', type), answer }).question.answer
    expect(q('multiple', 'c、a, C')).toBe('AC')
    expect(['对', '√', '正确', 'a', 'TRUE'].map((a) => q('judge', a))).toEqual(['A', 'A', 'A', 'A', 'A'])
    expect(['错', '×', '错误', 'B', 'false'].map((a) => q('judge', a))).toEqual(['B', 'B', 'B', 'B', 'B'])
  })
  it('有问题的不收，并说清楚原因', () => {
    const p = (d: Partial<Question>, type: QuestionType = 'single') => checkQuestion({ ...make('x', type), ...d }).problems.join()
    expect(p({})).toBe('')
    expect(p({ stem: ' \n ' })).toContain('没有题干')
    expect(p({ answer: 'AB' })).toContain('只能有一个答案')
    expect(p({ answer: 'E' })).toContain('超出了选项范围')
    expect(p({ options: ['甲', '', '丙'] })).toContain('中间有空')
    expect(p({ options: ['甲', '甲'] , answer: 'A' })).toContain('一样')
    expect(p({ answer: 'A' }, 'multiple')).toContain('至少两个答案')
    expect(p({ answer: '也许' }, 'judge')).toContain('“对”或“错”')
    expect(p({ score: 2.5 }, 'answer')).toContain('整数')
  })
  it('题干里代码的换行和缩进不变', () => {
    expect(checkQuestion({ ...make('x', 'answer'), stem: '\n看代码：\r\n\tif (a)\r\n    b()  \n' }).question.stem).toBe('看代码：\n    if (a)\n    b()')
  })
  it('导出再导入，内容不变', () => {
    const r = questionsFromRows(questionsToRows(SAMPLES), [])
    expect(r.problems).toEqual([])
    expect(r.items).toEqual(SAMPLES)
  })
  it('表头可以乱序，重复的跳过，有问题的说出行号', () => {
    const rows = [['实习题库'], ['答案', '题型', '题干', '选项A', '选项B'], ['A', '单选题', '一加一？', '2', '3'], ['A', '单选', ' 一加一？ ', 2, 3], [], ['对', '判断', '地球是圆的'], ['', '论述', '谈谈'], ['C', '单选', '选谁', '甲', '乙']]
    const r = questionsFromRows(rows, [{ type: 'judge', stem: '地球是圆的' }])
    expect(r.items.map((q) => [q.type, q.stem, q.answer])).toEqual([['single', '一加一？', 'A']])
    expect(r.skipped).toBe(2)
    expect(r.problems).toEqual([{ row: 7, reason: '不认识题型“论述”' }, { row: 8, reason: '答案 C 超出了选项范围' }])
    expect(() => questionsFromRows([['题目', '答案']], [])).toThrow('没有找到表头')
  })
})

describe('考生名单', () => {
  const old = [{ examNo: '0001', name: '赵甲', department: '管理部' }, { examNo: '0003', name: '钱乙', department: '软件部' }]
  it('Excel 丢掉的前导零补回来，没有号的依次编号并跳过已用的', () => {
    const r = peopleFromRows([['姓名', '部门', '准考证号'], ['孙丙', '游戏部', 413], ['李丁', '软件部', null], ['周戊', '软件部', '0002'], ['吴己', '管理部', '']], old, DEPTS, 1)
    expect(r.problems).toEqual([])
    expect(r.items).toEqual([{ examNo: '0002', name: '周戊', department: '软件部' }, { examNo: '0004', name: '李丁', department: '软件部' }, { examNo: '0005', name: '吴己', department: '管理部' }, { examNo: '0413', name: '孙丙', department: '游戏部' }])
    expect(r.numbered).toBe(2)
  })
  it('冲突、缺项和不存在的部门不导入', () => {
    const r = peopleFromRows([['姓名', '部门', '准考证号'], ['别人', '管理部', '0001'], ['', '管理部', ''], ['孙丙', '财务部', ''], ['孙丙', '', ''], ['孙丙', '软件部', '12345'], ['孙丙', '软件部', ''], ['孙丙', '软件部', '']], old, DEPTS, 1)
    expect(r.items.map((p) => p.name)).toEqual(['孙丙'])
    expect(r.problems.map((p) => p.row)).toEqual([2, 3, 4, 5, 6, 8])
    expect(r.problems[0].reason).toContain('已经是 赵甲 的')
    expect(r.problems[5].reason).toContain('第 7 行')
  })
  it('已在名单里的跳过，换了部门的更新', () => {
    const r = peopleFromRows([['姓名', '部门', '准考证号'], ['赵甲', '管理部', ''], ['钱乙', '游戏部', '3']], old, DEPTS, 1)
    expect([r.items.length, r.skipped]).toEqual([0, 1])
    expect(r.updated).toEqual([{ examNo: '0003', name: '钱乙', department: '游戏部' }])
    expect(peopleFromRows(peopleToRows(old), [], DEPTS, 1).items).toEqual(old)
  })
  it('号码用完时报错，不重号', () => {
    const next = numberer(['9999'], 9998)
    expect(next()).toBe('9998')
    expect(next).toThrow('不够用')
  })
})

const bank = [...Array.from({ length: 12 }, (_, i) => make(`s${i}`, 'single')), ...Array.from({ length: 4 }, (_, i) => make(`m${i}`, 'multiple')), ...Array.from({ length: 6 }, (_, i) => make(`j${i}`, 'judge')), ...Array.from({ length: 4 }, (_, i) => make(`b${i}`, 'blank')), make('a0', 'answer'), make('a1', 'answer', { score: 12 }), make('e0', 'essay')]
const find = (id: string) => bank.find((q) => q.id === id)
function exam(style: Exam['style'] = 'unified'): Exam {
  const items = (type: QuestionType) => bank.filter((q) => q.type === type).map((q) => ({ id: q.id, score: q.score }))
  // 故意把简答放在选择题前面
  return { ...newExam(), title: '期末考试', style, sections: (['answer', 'single', 'multiple', 'judge', 'blank', 'essay'] as const).map((t) => ({ ...newSection(t), items: items(t) })) }
}

describe('组卷', () => {
  it('选择题排在前面，题号连续，试卷和答题卡一致', () => {
    const e = exam()
    const paper = paperOf(e, find)
    expect(paper.map((s) => s.title)).toEqual(['一、单项选择题', '二、多项选择题', '三、判断题', '四、简答题', '五、填空题', '六、作文题'])
    expect(paper.flatMap((s) => s.items.map((x) => x.no))).toEqual(Array.from({ length: 29 }, (_, i) => i + 1))
    const spec = specOf(e, paper)
    const { template } = layoutSheet('ABCDEFGH', spec)
    expect(totalScore(spec)).toBe(paperScore(paper))
    expect(template.objective.map((q) => q.no)).toEqual(paper.slice(0, 3).flatMap((s) => s.items.map((x) => x.no)))
    expect(template.subjective.map((q) => [q.no, q.score])).toEqual(paper.slice(3).flatMap((s) => s.items.map((x) => [x.no, x.score])))
    expect(template.examNo.digits).toHaveLength(4)
    expect(answersOf(paper)).toEqual([...Array(12).fill('B'), ...Array(4).fill('AC'), ...Array(6).fill('A')])
    expect(paper.map(sectionNote).slice(0, 5)).toEqual(['（共 12 题，每题 2 分，共 24 分）', '（共 4 题，每题 3 分，共 12 分）', '（共 6 题，每题 1 分，共 6 分）', '（共 2 题，共 22 分）', '（共 4 空，每空 2 分，共 8 分）'])
  })
  it('判断题的填涂说明用小字，不写进大标题', () => {
    const e = exam()
    const paper = paperOf(e, find)
    const texts = (pages: ReturnType<typeof layoutPaper>) => pages.flat().flatMap((p) => (p.t === 'text' ? [p] : []))
    for (const pages of [layoutPaper(e, paper), layoutSheet('ABCDEFGH', specOf(e, paper)).pages]) {
      const list = texts(pages)
      const title = list.find((p) => p.text.startsWith('三、判断题'))!
      const notes = list.filter((p) => p.text === '（A为正确，B为错误）')
      expect(notes).toHaveLength(1)
      expect(notes[0].size).toBeLessThan(title.size)
      expect(notes[0].bold).toBe(false)
      expect(title.text).not.toContain('正确')
    }
  })
  it('作文按中文字高留横线，框里放得下 8 行以上', () => {
    const e = exam()
    e.sections = e.sections.filter((s) => s.type !== 'answer')
    const spec = specOf(e, paperOf(e, find))
    const essay = spec.subjective.find((q) => q.kind === 'essay')!
    expect(essay.lineGap).toBe(9)
    const { pages, template } = layoutSheet('ABCDEFGH', spec)
    const box = template.subjective.find((q) => q.kind === 'essay')!.regions[0]
    const ruled = pages[box.page - 1].filter((p) => p.t === 'line' && p.y1 === p.y2 && p.y1 > box.y && p.y1 < box.y + box.h - 0.1)
    expect(ruled.length).toBeGreaterThanOrEqual(8)
  })
  it('月考版的题带打分条，题太多时说排不下', () => {
    const e = exam('monthly')
    e.sections = e.sections.filter((s) => s.type === 'single' || s.type === 'answer')
    expect(layoutSheet('ABCDEFGH', specOf(e, paperOf(e, find))).template.subjective.every((q) => q.bar)).toBe(true)
    const many = exam()
    many.sections = [{ ...newSection('answer'), items: Array.from({ length: 30 }, () => ({ id: 'a0', score: 10 })) }]
    expect(() => specOf(many, paperOf(many, find))).toThrow('超出')
  })
  it('选了又从题库删掉的题会提醒', () => {
    const e = exam()
    expect(problemsOf(e, paperOf(e, find))).toEqual([])
    expect(problemsOf(e, paperOf(e, (id) => (id === 's0' ? undefined : find(id))))).toEqual(['有 1 道题已从题库删除，请移出试卷'])
    expect(problemsOf({ ...e, title: ' ', sections: [] }, [])).toEqual(['没有填考试名称', '还没有选题'])
  })
  it('随机抽题不重复，不够时全给', () => {
    const pool = bank.filter((q) => q.type === 'single')
    const got = draw(pool, 5)
    expect(new Set(got.map((q) => q.id)).size).toBe(5)
    expect(draw(pool, 99)).toHaveLength(12)
    expect(pool).toHaveLength(12)
  })
})

describe('试卷排版', () => {
  it('折行：不超宽，标点不在行首，单词不拆开，内容不丢', () => {
    const text = '先确认需求，再动手改代码；提交前运行 npm run test 和 npm run build，全部通过（包括类型检查）才能合并。'.repeat(3)
    for (const width of [40, 57, 83, 150]) {
      const lines = wrap(text, width, 3.7)
      expect(lines.join('').replace(/ /g, '')).toBe(text.replace(/ /g, ''))
      for (const l of lines) {
        expect(songWidth(l, 3.7)).toBeLessThanOrEqual(width + 3.7)
        expect(l).not.toMatch(/^[，。；）]/)
        expect(l).not.toMatch(/（$/)
      }
      expect(lines.join('|')).not.toMatch(/n\|pm|ru\|n|te\|st|bu\|ild/)
    }
    expect(wrap('if (a) {\n    b()\n}', 100, 3.7)).toEqual(['if (a) {', '    b()', '}'])
    expect(wrap(`https://${'a'.repeat(200)}`, 60, 3.7).every((l) => songWidth(l, 3.7) <= 60)).toBe(true)
  })
  it('每题完整、不出页边，参考答案只印在答案卷上', () => {
    const e = { ...exam(), date: '2026-12-31' }
    const paper = paperOf(e, find)
    const words = (pages: ReturnType<typeof layoutPaper>) => pages.map((p) => p.flatMap((x) => (x.t === 'text' ? [x] : [])))
    const plain = words(layoutPaper(e, paper))
    const key = words(layoutPaper(e, paper, true))
    const all = plain.flat().map((x) => x.text)
    for (const s of paper) for (const x of s.items) expect(all).toContain(`${x.no}.`)
    expect(all.some((t) => t.startsWith('答案：'))).toBe(false)
    expect(key.flat().filter((x) => x.text.startsWith('答案：'))).toHaveLength(29)
    for (const page of [...plain, ...key]) for (const x of page) expect(x.y).toBeLessThan(290)
    expect(all).toContain(`第1页 共${plain.length}页`)
  })
})
