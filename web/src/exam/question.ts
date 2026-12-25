/** 题库里的一道题 */
export type QuestionType = 'single' | 'multiple' | 'judge' | 'blank' | 'answer' | 'essay'
export const TYPES = ['single', 'multiple', 'judge', 'blank', 'answer', 'essay'] as const
export const TYPE_TEXT: Record<QuestionType, string> = { single: '单选', multiple: '多选', judge: '判断', blank: '填空', answer: '简答', essay: '作文' }
/** 填涂作答、由程序判分的题型 */
export const isObjective = (t: QuestionType) => t === 'single' || t === 'multiple' || t === 'judge'
export const hasOptions = (t: QuestionType) => t === 'single' || t === 'multiple'

export interface Figure { src: string; w: number; h: number }
export interface Question {
  id: string
  type: QuestionType
  category: string
  stem: string
  /** 只有单选和多选有选项 */
  options: string[]
  /** 单选、多选为选项字母，判断为 A（对）或 B（错），其余为参考答案 */
  answer: string
  analysis: string
  /** 默认分值，组卷时可改 */
  score: number
  /** 配图，data 地址，跟着题目走 */
  figure: Figure | null
  createdAt: number
  updatedAt: number
}
export type QuestionDraft = Omit<Question, 'id' | 'createdAt' | 'updatedAt'>

export const DEFAULT_SCORE: Record<QuestionType, number> = { single: 2, multiple: 3, judge: 1, blank: 2, answer: 10, essay: 20 }
export const MAX_OPTIONS = 8
export const letter = (i: number) => String.fromCharCode(65 + i)

export const emptyQuestion = (type: QuestionType = 'single', category = ''): QuestionDraft => ({ type, category, stem: '', options: hasOptions(type) ? ['', '', '', ''] : [], answer: '', analysis: '', score: DEFAULT_SCORE[type], figure: null })

/** 整理用户输入，返回题目和问题；problems 为空才能存 */
export function checkQuestion(q: QuestionDraft): { question: QuestionDraft; problems: string[] } {
  const problems: string[] = []
  const stem = q.stem.replace(/\r\n?/g, '\n').replace(/\t/g, '    ').replace(/^\n+|\s+$/g, '')
  if (!stem) problems.push('没有题干')
  let options: string[] = []
  let answer = q.answer.trim()
  if (hasOptions(q.type)) {
    options = q.options.map((o) => o.trim())
    while (options.length && !options[options.length - 1]) options.pop()
    if (options.some((o) => !o)) problems.push('选项中间有空的')
    const min = q.type === 'multiple' ? 3 : 2
    if (options.length < min) problems.push(`${TYPE_TEXT[q.type]}题至少 ${min} 个选项`)
    if (options.length > MAX_OPTIONS) problems.push(`选项最多 ${MAX_OPTIONS} 个`)
    if (new Set(options).size !== options.length) problems.push('有两个选项一样')
    answer = [...new Set(answer.toUpperCase().replace(/[\s,，、;；.。]/g, ''))].sort().join('')
    if (!answer) problems.push('没有答案')
    else if (!/^[A-H]+$/.test(answer)) problems.push('答案须为选项字母')
    else if (answer.charCodeAt(answer.length - 1) - 65 >= options.length) problems.push(`答案 ${answer} 超出了选项范围`)
    else if (q.type === 'single' && answer.length > 1) problems.push('单选题只能有一个答案')
    else if (q.type === 'multiple' && answer.length < 2) problems.push('多选题至少两个答案')
  } else if (q.type === 'judge') {
    const right = /^(a|对|正确|是|√|✓|t|true|1)$/i.test(answer)
    const wrong = /^(b|错|错误|否|×|✗|x|f|false|0)$/i.test(answer)
    if (!answer) problems.push('没有答案')
    else if (!right && !wrong) problems.push('判断题的答案须为“对”或“错”')
    else answer = right ? 'A' : 'B'
  }
  const whole = !isObjective(q.type)
  if (!(q.score > 0) || q.score > 60 || q.score * 2 !== Math.round(q.score * 2)) problems.push('分值须为 0.5 到 60，最小 0.5 分一档')
  else if (whole && !Number.isInteger(q.score)) problems.push(`${TYPE_TEXT[q.type]}题的分值须为整数`)
  return { question: { ...q, stem, options, answer, category: q.category.trim(), analysis: q.analysis.trim(), figure: q.figure }, problems }
}

/** 答案怎么显示给人看 */
export const answerText = (q: Pick<Question, 'type' | 'answer'>) => (q.type === 'judge' ? (q.answer === 'A' ? '对' : '错') : q.answer)

const COLUMNS = ['题型', '分类', '题干', ...Array.from({ length: MAX_OPTIONS }, (_, i) => `选项${letter(i)}`), '答案', '解析', '分值'] as const
export type Cell = string | number | boolean | null | undefined
export const text = (v: Cell) => (v === null || v === undefined ? '' : typeof v === 'boolean' ? (v ? '对' : '错') : String(v)).trim()

export interface Imported<T> { items: T[]; problems: { row: number; reason: string }[]; skipped: number }

/** 按表头找列，列的先后不限；返回每列的位置 */
export function header(rows: Cell[][], names: readonly string[], required: readonly string[]): { at: Record<string, number>; start: number } {
  const start = rows.findIndex((r) => required.every((n) => r.some((c) => text(c) === n)))
  if (start < 0) throw new Error(`没有找到表头，第一行须有这几列：${required.join('、')}`)
  return { at: Object.fromEntries(names.map((n) => [n, rows[start].findIndex((c) => text(c) === n)])), start: start + 1 }
}

const BY_NAME: Record<string, QuestionType> = { 单选: 'single', 单选题: 'single', 单项选择: 'single', 单项选择题: 'single', 多选: 'multiple', 多选题: 'multiple', 多项选择: 'multiple', 多项选择题: 'multiple', 判断: 'judge', 判断题: 'judge', 填空: 'blank', 填空题: 'blank', 简答: 'answer', 简答题: 'answer', 解答: 'answer', 解答题: 'answer', 问答: 'answer', 问答题: 'answer', 作文: 'essay', 写作: 'essay' }
const same = (q: Pick<Question, 'type' | 'stem'>) => `${q.type}|${q.stem.replace(/\s/g, '')}`

/** 题干和题型都相同的算重复，跳过 */
export function questionsFromRows(rows: Cell[][], existing: Pick<Question, 'type' | 'stem'>[]): Imported<QuestionDraft> {
  const { at, start } = header(rows, COLUMNS, ['题型', '题干', '答案'])
  const seen = new Set(existing.map(same))
  const out: Imported<QuestionDraft> = { items: [], problems: [], skipped: 0 }
  rows.slice(start).forEach((r, i) => {
    const get = (n: string) => (at[n] < 0 ? '' : text(r[at[n]]))
    if (r.every((c) => !text(c))) return
    const row = start + i + 1
    const type = BY_NAME[get('题型')]
    if (!type) return void out.problems.push({ row, reason: get('题型') ? `不认识题型“${get('题型')}”` : '没有填题型' })
    const { question, problems } = checkQuestion({ type, category: get('分类'), stem: get('题干'), options: hasOptions(type) ? Array.from({ length: MAX_OPTIONS }, (_, k) => get(`选项${letter(k)}`)) : [], answer: get('答案'), analysis: get('解析'), score: get('分值') ? Number(get('分值')) : DEFAULT_SCORE[type], figure: null })
    if (problems.length) return void out.problems.push({ row, reason: problems.join('；') })
    if (seen.has(same(question))) return void out.skipped++
    seen.add(same(question))
    out.items.push(question)
  })
  return out
}

export function questionsToRows(list: QuestionDraft[]): Cell[][] {
  return [[...COLUMNS], ...list.map((q) => [TYPE_TEXT[q.type], q.category, q.stem, ...Array.from({ length: MAX_OPTIONS }, (_, i) => q.options[i] ?? ''), answerText(q), q.analysis, q.score])]
}

/** 导入模板里的示例，说明每种题型怎么填 */
export const SAMPLES: QuestionDraft[] = [
  { type: 'single', category: '网络', stem: 'HTTP 状态码 404 表示什么？', options: ['请求成功', '没有找到资源', '服务器内部错误', '需要登录'], answer: 'B', analysis: '4xx 表示客户端错误，404 为资源不存在。', score: 2, figure: null },
  { type: 'multiple', category: '版本管理', stem: '下列哪些命令会改动本地提交历史？', options: ['git rebase', 'git status', 'git commit --amend', 'git log'], answer: 'AC', analysis: '', score: 3, figure: null },
  { type: 'judge', category: '安全', stem: '密码可以明文写进公开仓库。', options: [], answer: 'B', analysis: '', score: 1, figure: null },
  { type: 'blank', category: '网络', stem: 'HTTPS 的默认端口是____。', options: [], answer: '443', analysis: '每道填空题只留一个空，占答题卡上的一条横线。', score: 2, figure: null },
  { type: 'answer', category: '调试', stem: '程序偶尔崩溃但不能稳定复现，你会怎样排查？', options: [], answer: '收集日志和环境信息；缩小范围；写最小复现；定位后补测试。', analysis: '每点 2 至 3 分。', score: 10, figure: null },
  { type: 'essay', category: '写作', stem: '请给新成员写一封欢迎信，介绍部门的工作和提交代码的流程，不少于 200 字。', options: [], answer: '内容完整 8 分，条理清楚 6 分，语言通顺 6 分。', analysis: '', score: 20, figure: null },
]
