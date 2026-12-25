import type { SheetSpec } from './types'

/** 与样张相同的结构：30 道单选每题 2 分，解答题 8、10、12、10 分，满分 100 */
export function sampleSpec(): SheetSpec {
  return {
    title: '实习考试阶段练习一',
    queryLine: '成绩查询:登录【社区名称】实习考试系统',
    examNoDigits: 8,
    objective: { count: 30, options: 4, score: 2 },
    subjective: [
      { score: 8, height: 65.1 },
      { score: 10, height: 105.9 },
      { score: 12, height: 81.2 },
      { score: 10, height: 88.2 },
    ],
    showQueryLine: true,
    showNotice: false,
    showExample: false,
  }
}

/** 去掉易混淆的 0 O 1 I */
const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'

export function newCardId(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => ALPHABET[b % 32]).join('')
}
