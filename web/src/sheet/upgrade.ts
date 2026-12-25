import { A4 } from './metrics'
import { answerRow, objectiveRow, partLabels } from './defaults'
import type { SheetSpec, SheetTemplate } from './types'

/** 阶段②的设置：单选和解答题各一种 */
interface SpecV2 {
  title: string
  queryLine: string
  examNoDigits: number
  objective: { count: number; options: number; score: number }
  subjective: { score: number; height: number }[]
  showQueryLine: boolean
  showNotice: boolean
  showExample: boolean
}

/** 阶段③的设置：两个卷标共用一个开关，不能改字 */
type SpecV3 = Omit<SheetSpec, 'parts'> & { showParts: boolean }

export function upgradeSpec(spec: SheetSpec | SpecV3 | SpecV2): SheetSpec {
  if ('parts' in spec) return spec
  if ('style' in spec) {
    const { showParts, ...rest } = spec
    return { ...rest, parts: partLabels(showParts) }
  }
  const { objective: o, subjective, ...rest } = spec
  return {
    ...rest,
    style: 'monthly',
    objective: o.count ? [objectiveRow('单选题', 'single', o.count, o.options, o.score)] : [],
    subjective: subjective.map((q, i) => answerRow(i ? '' : '解答题', q.score, q.height)),
    bars: true,
    showAbsent: false,
    parts: partLabels(false),
  }
}

/** 已印出的卡要按印出时的坐标识别，所以只补字段，不重新排版 */
export function upgradeTemplate(t: SheetTemplate): SheetTemplate {
  const old = t as unknown as { schema: string; spec: SpecV2; objective: SheetTemplate['objective']; subjective: (SheetTemplate['subjective'][number] & { bar: { page: number } })[]; pages: SheetTemplate['pages'] }
  if (old.schema !== 'gouxw.sheet-template/2') return { ...t, spec: upgradeSpec(t.spec) }
  const last = old.objective.at(-1)?.options[0]
  const top = old.objective[0]?.options[0]
  return {
    ...t,
    schema: 'gouxw.sheet-template/3',
    bubble: 'box',
    absent: null,
    pages: old.pages.map((p) => ({ ...p, markers: [] })),
    sections: last ? [{ title: '单选题', nos: old.objective.map((q) => q.no), box: { x: A4.x0, y: top.y + top.h / 2 - A4.objective.firstDy, w: A4.x1 - A4.x0, h: Math.max(...old.objective.map((q) => q.options[0].y)) - top.y + A4.objective.firstDy + A4.objective.padBottom } }] : [],
    objective: old.objective.map((q) => ({ ...q, type: 'single', row: 0 })),
    subjective: old.subjective.map((q) => {
      const { page, ...bar } = q.bar
      return { ...q, task: q.no, kind: 'answer', page, bar, cell: null }
    }),
    spec: upgradeSpec(old.spec),
  }
}
