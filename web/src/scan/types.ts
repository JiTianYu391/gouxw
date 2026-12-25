export interface Pixels { data: Uint8ClampedArray; width: number; height: number }

export type ChoiceIssue = 'blank' | 'multiple' | 'unclear'
export type ScoreIssue = 'none' | 'gray' | 'multiple' | 'outside' | 'border' | 'unclear'

export interface ChoiceReading {
  no: number
  /** 填涂清楚才有值；多选题为按字母顺序排列的多个字母 */
  value: string | null
  /** 判定为已涂的选项 */
  marked: string[]
  issue: ChoiceIssue | null
}

export interface ScoreReading {
  no: number
  score: number | null
  /** 红线在打分条中线处的 x，单位 mm */
  lines: number[]
  issue: ScoreIssue | null
}

export interface ExamReading { digits: (number | null)[]; value: string | null; issue: ChoiceIssue | null }

/** 一页的识别结果 */
export interface PageReading {
  kind: 'scan' | 'photo'
  quality: {
    /** 纸面的实际分辨率 */
    dpi: number
    /** 纸张相对正放的旋转角度，顺时针为正 */
    skew: number
    /** 定位点拟合后的最大残差，mm */
    residual: number
    /** 印刷边缘的模糊宽度，mm */
    blur: number
    corners: number
    color: boolean
  }
  /** 只有正面有考号、缺考标记和选择题 */
  examNo: ExamReading | null
  /** 缺考标记，null 为涂得不清楚；第 2 版存下的结果没有这一项 */
  absent?: boolean | null
  objective: ChoiceReading[]
  subjective: ScoreReading[]
}

export type FailureCode = 'no-locator' | 'missing-corner' | 'blurred' | 'glare' | 'low-resolution' | 'no-qr' | 'unknown-card' | 'distorted' | 'unreadable'

export const FAILURE_TEXT: Record<FailureCode, string> = {
  'no-locator': '四角定位块没有找全，请让整张答题卡都在画面里',
  'missing-corner': '请让四个角都在画面里，不要折角或遮挡',
  blurred: '图像模糊，请对焦后拿稳再拍',
  glare: '有反光或遮挡，请换个角度，避开灯光直射',
  'low-resolution': '分辨率太低，请靠近一些，让答题卡占满画面',
  'no-qr': '二维码读不出来，可以手动指定是哪一份再识别',
  'unknown-card': '这张卡的坐标模板不在这台设备上，请先导入',
  distorted: '纸张不平或变形过大，请铺平后重来',
  unreadable: '文件打不开，只支持 PDF、JPG 和 PNG',
}
