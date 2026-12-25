import { JUDGE_NOTE } from '../sheet/defaults'
import { songWidth } from '../sheet/layout'
import type { Prim } from '../sheet/types'
import { type Exam, type PaperItem, paperScore, type PaperSection, sectionNote } from './compose'
import { answerText, hasOptions, letter } from './question'

/** 试卷版式，单位 mm */
const P = { left: 20, right: 190, top: 20, bottom: 274, size: 3.7, line: 6.2, gap: 2.6, indent: 8, title: 6, section: 4.1, small: 3, figure: { w: 100, h: 70 } }

/** 不能放在行首的标点 */
const NO_START = '，。、；：？！）》」』”’】,.;:?!)]}%…'
/** 不能放在行尾的标点 */
const NO_END = '（《「『“‘【([{'

/** 折行：汉字之间随处可断，英文单词和数字不拆开，避免标点落在行首行尾。空格原样保留，代码不会变形 */
export function wrap(text: string, width: number, size: number): string[] {
  const out: string[] = []
  for (const para of text.split('\n')) {
    const units = para.match(/[!-~]+|[\s\S]/gu) ?? []
    let line = ''
    let w = 0
    const flush = () => {
      out.push(line)
      line = ''
      w = 0
    }
    for (const unit of units) {
      // 比整行还长的一串（例如网址）按字符拆
      for (const u of songWidth(unit, size) > width ? [...unit] : [unit]) {
        const uw = songWidth(u, size)
        if (w + uw > width + 1e-6 && line) {
          // 标点不能开头：把上一个字一起带到下一行；也不能让左括号留在行尾
          const chars = [...line]
          let carry = ''
          if (NO_START.includes(u[0]) && chars.length > 1) carry = (chars.pop() as string) + carry
          while (chars.length > 1 && NO_END.includes(chars[chars.length - 1])) carry = (chars.pop() as string) + carry
          line = chars.join('')
          flush()
          line = carry
          w = songWidth(carry, size)
          if (u === ' ' && !carry) continue
        }
        line += u
        w += uw
      }
    }
    flush()
  }
  return out
}

/** 不能拆开的一小块：几行字，或一张图 */
interface Block { height: number; draw: (y: number) => Prim[] }

/** 排出试卷。withAnswers 时在每题后面印答案和解析 */
export function layoutPaper(exam: Pick<Exam, 'title' | 'date' | 'minutes'>, paper: PaperSection[], withAnswers = false): Prim[][] {
  const pages: Prim[][] = [[]]
  let y = P.top
  const put = (b: Block) => {
    pages[pages.length - 1].push(...b.draw(y))
    y += b.height
  }
  const newPage = () => {
    pages.push([])
    y = P.top
  }
  /** cy 为字形的视觉中线，与答题卡的排法相同 */
  const text = (s: string, x: number, cy: number, size = P.size, opt: { bold?: boolean; anchor?: 'start' | 'middle' | 'end' } = {}): Prim => ({ t: 'text', x, y: cy + size * 0.373, text: s, size, font: 'song', bold: opt.bold ?? false, anchor: opt.anchor ?? 'start' })
  const lines = (list: string[], x: number, opt: { bold?: boolean } = {}): Block[] => list.map((s) => ({ height: P.line, draw: (top) => (s.trim() ? [text(s, x, top + P.line / 2, P.size, opt)] : []) }))
  /** 整块放得下就不拆；比一页还长的只好逐行排 */
  const place = (blocks: Block[], after = 0) => {
    const height = blocks.reduce((s, b) => s + b.height, 0)
    if (y + height + after > P.bottom && height + after <= P.bottom - P.top && y > P.top) newPage()
    for (const b of blocks) {
      if (y + b.height > P.bottom) newPage()
      put(b)
    }
  }

  const middle = (P.left + P.right) / 2
  const title = `${exam.title.trim()}${withAnswers ? '　参考答案' : ''}`
  for (const s of wrap(title, P.right - P.left, P.title)) put({ height: 9, draw: (top) => [text(s, middle, top + 4.5, P.title, { bold: true, anchor: 'middle' })] })
  const facts = [exam.date && `日期 ${exam.date}`, exam.minutes && `时间 ${exam.minutes} 分钟`, `满分 ${paperScore(paper)} 分`].filter(Boolean).join('　　')
  put({ height: 7, draw: (top) => [text(facts, middle, top + 3.5, P.size, { anchor: 'middle' })] })
  if (!withAnswers) put({ height: 7, draw: (top) => [text('答案一律写在答题卡上，写在试卷上无效。', middle, top + 3.5, P.size, { anchor: 'middle' })] })
  y += 2

  for (const s of paper) {
    const heading = wrap(`${s.title}${sectionNote(s)}`, P.right - P.left, P.section).map((t): Block => ({ height: 7.4, draw: (top) => [text(t, P.left, top + 3.7, P.section, { bold: true })] }))
    // 判断题的填涂说明用小字，靠右印在标题那一行；标题太长时另起一行
    if (s.type === 'judge') {
      const long = songWidth(`${s.title}${sectionNote(s)}`, P.section) + songWidth(JUDGE_NOTE, P.small) > P.right - P.left
      const last = heading[heading.length - 1]
      const note = (top: number) => text(JUDGE_NOTE, P.right, top, P.small, { anchor: 'end' })
      if (long) heading.push({ height: 5, draw: (top) => [note(top + 2.5)] })
      else heading[heading.length - 1] = { ...last, draw: (top) => [...last.draw(top), note(top + 3.7)] }
    }
    s.items.forEach((item, i) => {
      const blocks = questionBlocks(item, s)
      // 大题标题和第一题放在一起，不单独留在页底
      place(i ? blocks : [...heading, ...blocks])
      y += P.gap
    })
    y += 1.5
  }
  pages.forEach((p, i) => p.push(text(`第${i + 1}页 共${pages.length}页`, middle, 285, 3.4, { anchor: 'middle' })))
  return pages

  function questionBlocks({ no, score, question: q }: PaperItem, s: PaperSection): Block[] {
    const x = P.left + P.indent
    const width = P.right - x
    const uneven = s.items.length > 1 && s.items.some((a) => a.score !== s.items[0].score)
    const stem = lines(wrap(`${uneven ? `（${score} 分）` : ''}${q.stem}`, width, P.size), x)
    const first = stem[0]
    stem[0] = { ...first, draw: (top) => [text(`${no}.`, P.left, top + P.line / 2), ...first.draw(top)] }
    const out = stem
    if (q.figure) {
      const k = Math.min(P.figure.w / q.figure.w, P.figure.h / q.figure.h, 25.4 / 96)
      const [w, h, src] = [q.figure.w * k, q.figure.h * k, q.figure.src]
      out.push({ height: h + 3, draw: (top) => [{ t: 'image', rect: { x, y: top + 1, w, h }, src }] })
    }
    if (hasOptions(q.type)) out.push(...optionBlocks(q.options, x, width))
    if (withAnswers) {
      out.push(...lines(wrap(`答案：${q.type === 'judge' ? `${q.answer}（${q.answer === 'A' ? '正确' : '错误'}）` : answerText(q) || '（没有填参考答案）'}`, width, P.size), x, { bold: true }))
      if (q.analysis) out.push(...lines(wrap(`解析：${q.analysis}`, width, P.size), x))
    }
    return out
  }

  /** 选项短就四个一行，中等两个一行，长的各占一行 */
  function optionBlocks(options: string[], x: number, width: number): Block[] {
    const texts = options.map((o, i) => `${letter(i)}. ${o}`)
    const longest = texts.some((t) => t.includes('\n')) ? Infinity : Math.max(...texts.map((t) => songWidth(t, P.size)))
    const per = longest <= width / 4 - 3 ? 4 : longest <= width / 2 - 3 ? 2 : 1
    if (per === 1) {
      const hang = songWidth('A. ', P.size)
      return texts.flatMap((_, i) => {
        const block = lines(wrap(options[i], width - hang, P.size), x + hang)
        const head = block[0]
        block[0] = { ...head, draw: (top) => [text(`${letter(i)}.`, x, top + P.line / 2), ...head.draw(top)] }
        return block
      })
    }
    return Array.from({ length: Math.ceil(texts.length / per) }, (_, r) => ({ height: P.line, draw: (top: number) => texts.slice(r * per, r * per + per).map((t, c) => text(t, x + (c * width) / per, top + P.line / 2)) }))
  }
}

