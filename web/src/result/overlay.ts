import type { Grade } from '../scan/grade'
import type { Rect, SheetTemplate } from '../sheet/types'
import { drawBox, drawMark, inkWidth, RED, SCORE_RED, type Stroke, TEAL, writeInk, writeItem } from './ink'

/** 分数的写法：整数不带小数，半分写 .5 */
export const scoreText = (v: number) => String(Math.round(v * 100) / 100)

/** 位置取自样张：总分在左上角，小计和得分写在框的右上角，略微伸出框外 */
const TOTAL = { x: 1.2, y: 16.6, h: 20.6, wide: 1.16, maxW: 42 }
const SCORE = { right: 198.8, h: 9, wide: 1.24, drop: 3.2 }

/** 大题标题右边是空的，小计上移一些，少压住右侧的选项和字迹；样张是从框线开始写的 */
const LIFT = 5

function corner(box: Rect, score: number, lift = 0): Stroke[] {
  const text = `${scoreText(score)}分`
  // 框矮时按比例缩小，不压到下一框
  const h = Math.min(SCORE.h, box.h * 0.6)
  return writeInk(text, SCORE.right - inkWidth(text, h, SCORE.wide), box.y - lift + SCORE.drop * (h / SCORE.h), h, h * 0.12, SCORE_RED, SCORE.wide)
}

/** 一页上要叠加的批改痕迹。没定的分数不写，不给出看似完整的结果 */
export function overlay(t: SheetTemplate, g: Grade, total: number | null, page: number): Stroke[] {
  const out: Stroke[] = []
  if (page === 1) {
    if (g.absent || total !== null) {
      const text = g.absent ? '缺考' : scoreText(total!)
      const h = Math.min(TOTAL.h, (TOTAL.h * TOTAL.maxW) / inkWidth(text, TOTAL.h, TOTAL.wide))
      out.push(...writeInk(text, TOTAL.x, TOTAL.y + (TOTAL.h - h) / 2, h, h * 0.12, RED, TOTAL.wide))
    }
    if (g.absent) return out
    t.objective.forEach((q, i) => {
      const { value, answer, score } = g.objective[i]
      if (!value || score === null) return
      // 多选逐个选项判断：选中的正确项青绿，选错的红
      for (const c of value) {
        const o = q.options.find((x) => x.value === c)
        if (o) out.push(drawBox(o, answer.includes(c) ? TEAL : RED))
      }
    })
    t.sections.forEach((s, i) => g.sections[i] !== null && out.push(...corner(s.box, g.sections[i]!, t.bubble === 'bracket' ? LIFT : 0)))
  }
  if (g.absent) return out

  const scoreOf = new Map(g.subjective.map((q) => [q.no, q.score]))
  for (const q of t.subjective) {
    if (q.page !== page) continue
    const own = scoreOf.get(q.no) ?? null
    if (q.cell && own !== null) out.push(...writeItem(q.no, scoreText(own), q.cell.x + q.cell.w - 1, q.cell.y + q.cell.h - 1.4, 3.6))
    if (q.no !== q.task) continue
    const group = t.subjective.filter((x) => x.task === q.task)
    const scores = group.map((x) => scoreOf.get(x.no) ?? null)
    if (scores.some((v) => v === null)) continue
    const got = scores.reduce<number>((s, v) => s + v!, 0)
    const full = group.reduce((s, x) => s + x.score, 0)
    const area = q.regions[0]
    out.push(...corner(q.bar ? { ...area, y: q.bar.y, h: area.h + q.bar.h } : area, got, q.cell ? LIFT : 0))
    out.push(drawMark(got === full ? 'tick' : got === 0 ? 'cross' : 'half', area.x + area.w - 5.2, area.y + area.h - 1.8))
  }
  return out
}
