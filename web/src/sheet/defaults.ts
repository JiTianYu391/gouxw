import type { SheetSpec } from './types'

/** 题目结构与样张相同：30 道单选每题 2 分，解答题 8、10、12、10 分，满分 100；考号按本单位用 4 位 */
export function sampleSpec(): SheetSpec {
  return {
    title: '实习考试阶段练习一',
    queryLine: '成绩查询:登录goutoustdio.top/exam查看(用户名和初始密码均为准考证号)',
    examNoDigits: 4,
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
