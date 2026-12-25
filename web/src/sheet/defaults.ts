import type { ObjectiveRow, SheetSpec, StyleId, SubjectiveRow } from './types'

const QUERY = '成绩查询:登录goutoustdio.top/exam查看(用户名和初始密码均为准考证号)'

export const objectiveRow = (title: string, kind: ObjectiveRow['kind'], count: number, options: number, score: number, rows = 5, note = ''): ObjectiveRow => ({ title, kind, count, options, score, rows, ...(note && { note }) })
/** 判断题的填涂说明，试卷和答题卡都用小字印 */
export const JUDGE_NOTE = '（A为正确，B为错误）'
export const answerRow = (title: string, score: number, height: number): SubjectiveRow => ({ title, kind: 'answer', score, height, count: 1, perRow: 1 })
export const blankRow = (title: string, count: number, score: number, perRow: number): SubjectiveRow => ({ title, kind: 'blank', score, height: 45, count, perRow })
export const essayRow = (title: string, score: number, height: number, lineGap?: number): SubjectiveRow => ({ title, kind: 'essay', score, height, count: 1, perRow: 1, ...(lineGap && { lineGap }) })

export const partLabels = (show: boolean): SheetSpec['parts'] => ({ front: { show, text: '第Ⅰ卷' }, back: { show, text: '第Ⅱ卷' } })

/** 月考版，题目结构与样张相同：30 道单选每题 2 分，解答题 8、10、12、10 分，满分 100；考号按本单位用 4 位 */
export function sampleSpec(): SheetSpec {
  return {
    style: 'monthly',
    title: '实习考试阶段练习一',
    queryLine: QUERY,
    examNoDigits: 4,
    objective: [objectiveRow('单选题', 'single', 30, 4, 2)],
    subjective: [answerRow('解答题', 8, 65.1), answerRow('', 10, 105.9), answerRow('', 12, 81.2), answerRow('', 10, 88.2)],
    bars: true,
    showQueryLine: true,
    showNotice: false,
    showExample: false,
    showAbsent: false,
    parts: partLabels(false),
  }
}

/** 统考版：选择题分大题，填空、简答和作文在线阅卷，满分 100 */
export function unifiedSpec(): SheetSpec {
  return {
    style: 'unified',
    title: '实习统一考试答题卡',
    queryLine: QUERY,
    examNoDigits: 4,
    objective: [
      objectiveRow('一、单项选择题', 'single', 15, 4, 1, 3),
      objectiveRow('二、多项选择题', 'multiple', 5, 4, 3, 1),
      objectiveRow('三、判断题', 'single', 10, 2, 1, 2, JUDGE_NOTE),
      objectiveRow('四、材料阅读题', 'single', 10, 4, 1, 5),
      objectiveRow('', 'single', 5, 6, 1, 5),
    ],
    subjective: [blankRow('五、填空题', 5, 2, 3), answerRow('六、简答题', 10, 45), answerRow('', 10, 45), essayRow('七、作文题', 15, 85)],
    bars: false,
    showQueryLine: true,
    showNotice: true,
    showExample: true,
    showAbsent: true,
    parts: partLabels(true),
  }
}

export const DEFAULT_SPEC: Record<StyleId, () => SheetSpec> = { monthly: sampleSpec, unified: unifiedSpec }

/** 去掉易混淆的 0 O 1 I */
const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'

export function newCardId(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => ALPHABET[b % 32]).join('')
}
