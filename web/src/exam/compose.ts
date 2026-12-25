import { answerRow, blankRow, DEFAULT_SPEC, essayRow, JUDGE_NOTE, objectiveRow } from '../sheet/defaults'
import { LayoutError, layoutSheet } from '../sheet/layout'
import type { SheetSpec, StyleId } from '../sheet/types'
import { EXAM_NO_DIGITS } from './person'
import { hasOptions, isObjective, type Question, type QuestionType } from './question'

export interface Section {
  /** 不含“一、”，序号按顺序自动加 */
  title: string
  type: QuestionType
  items: { id: string; score: number }[]
}

/** 一场考试 */
export interface Exam {
  id: string
  title: string
  /** 2026-01-31，可以留空 */
  date: string
  minutes: number | null
  style: StyleId
  sections: Section[]
  /** 参加考试的准考证号 */
  candidates: string[]
  /** 定稿后生成的答题卡 */
  cardId: string | null
  /** 定稿时的题目原文。之后题库怎么改，都不影响已经定稿的试卷 */
  paper: Question[] | null
  /** 最近一次发布成绩的时间 */
  publishedAt: number | null
  createdAt: number
  updatedAt: number
}

export const SECTION_TITLE: Record<QuestionType, string> = { single: '单项选择题', multiple: '多项选择题', judge: '判断题', blank: '填空题', answer: '简答题', essay: '作文题' }
export const newSection = (type: QuestionType): Section => ({ title: SECTION_TITLE[type], type, items: [] })

export function newExam(from?: Exam): Exam {
  const now = Date.now()
  const base = { id: crypto.randomUUID(), cardId: null, paper: null, publishedAt: null, createdAt: now, updatedAt: now }
  if (from) return { ...(JSON.parse(JSON.stringify(from)) as Exam), ...base, title: `${from.title}（副本）` }
  return { title: '新考试', date: '', minutes: 60, style: 'unified', sections: [newSection('single')], candidates: [], ...base }
}

/** 选择题涂在答题卡最前面，所以试卷上也排在前面；同类之间保持原来的顺序 */
export const ordered = (sections: Section[]) => [...sections.filter((s) => isObjective(s.type)), ...sections.filter((s) => !isObjective(s.type))]

const NUMERAL = '一二三四五六七八九十'
const numeral = (i: number) => (i < 10 ? NUMERAL[i] : `十${NUMERAL[i - 10] ?? ''}`)

export interface PaperItem { no: number; score: number; question: Question }
export interface PaperSection { title: string; type: QuestionType; items: PaperItem[] }

/** 按题号排好的整张试卷；空的大题略去，找不到的题目（已从题库删除）略去 */
export function paperOf(exam: Exam, find: (id: string) => Question | undefined): PaperSection[] {
  let no = 0
  return ordered(exam.sections)
    .map((s) => ({ ...s, items: s.items.flatMap(({ id, score }) => { const question = find(id); return question ? [{ no: 0, score, question }] : [] }) }))
    .filter((s) => s.items.length)
    .map((s, i) => ({ title: `${numeral(i)}、${s.title.trim() || SECTION_TITLE[s.type]}`, type: s.type, items: s.items.map((x) => ({ ...x, no: ++no })) }))
}
export const paperScore = (paper: PaperSection[]) => paper.reduce((a, s) => a + s.items.reduce((b, x) => b + x.score, 0), 0)
/** 选择题的标准答案，顺序与答题卡的题号一致 */
export const answersOf = (paper: PaperSection[]) => paper.filter((s) => isObjective(s.type)).flatMap((s) => s.items.map((x) => x.question.answer))

export function problemsOf(exam: Exam, paper: PaperSection[]): string[] {
  const out: string[] = []
  if (!exam.title.trim()) out.push('没有填考试名称')
  if (!paper.length) out.push('还没有选题')
  const lost = exam.sections.reduce((n, s) => n + s.items.length, 0) - paper.reduce((n, s) => n + s.items.length, 0)
  if (lost) out.push(`有 ${lost} 道题已从题库删除，请移出试卷`)
  for (const s of paper) for (const x of s.items) if (!(x.score > 0)) out.push(`第 ${x.no} 题的分值不对`)
  return out
}

/** 作答框的高度从大到小试，取一张 A4 正反面放得下的最大一档 */
const FIT = Array.from({ length: 25 }, (_, i) => 1.8 - i * 0.05)
const HEIGHT = { answer: 45, essay: 120 }
/** 作文按中文手写的字高留横线 */
const LINE_GAP = 9

/** 由试卷得到答题卡设置：题数、分值、选项数都取自题目 */
export function specOf(exam: Exam, paper: PaperSection[]): SheetSpec {
  const base = DEFAULT_SPEC[exam.style]()
  const build = (k: number): SheetSpec => {
    const spec: SheetSpec = { ...base, title: exam.title.trim(), examNoDigits: EXAM_NO_DIGITS, objective: [], subjective: [] }
    for (const s of paper) {
      const n = s.items.length
      if (isObjective(s.type)) {
        const options = hasOptions(s.type) ? Math.max(...s.items.map((x) => x.question.options.length)) : 2
        spec.objective.push(objectiveRow(s.title, s.type === 'multiple' ? 'multiple' : 'single', n, options, s.items[0].score, exam.style === 'monthly' ? 5 : Math.min(5, Math.max(n > 3 ? 2 : 1, Math.ceil(n / 5))), s.type === 'judge' ? JUDGE_NOTE : ''))
      } else if (s.type === 'blank') spec.subjective.push(blankRow(s.title, n, s.items[0].score, 3))
      else s.items.forEach((x, i) => {
        const height = Math.round(HEIGHT[s.type as 'answer' | 'essay'] * k * 10) / 10
        const title = i ? '' : s.title
        spec.subjective.push(s.type === 'essay' ? essayRow(title, x.score, height, LINE_GAP) : answerRow(title, x.score, height))
      })
    }
    return spec
  }
  let last: unknown
  for (const k of FIT) {
    const spec = build(k)
    try {
      layoutSheet('22222222', spec)
      return spec
    } catch (e) {
      if (!(e instanceof LayoutError)) throw e
      last = e
    }
  }
  throw last
}

/** 从题库随机抽 n 道，不重复；不够时全部给出 */
export function draw(pool: Question[], n: number, random: () => number = () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32): Question[] {
  const rest = [...pool]
  const out: Question[] = []
  while (out.length < n && rest.length) out.push(rest.splice(Math.floor(random() * rest.length), 1)[0])
  return out
}
export const sectionNote = (s: PaperSection) => {
  const total = s.items.reduce((a, x) => a + x.score, 0)
  const even = s.items.every((x) => x.score === s.items[0].score)
  return s.items.length === 1 ? `（${total} 分）` : `（共 ${s.items.length} ${s.type === 'blank' ? '空' : '题'}，${even ? `每${s.type === 'blank' ? '空' : '题'} ${s.items[0].score} 分，` : ''}共 ${total} 分）`
}
