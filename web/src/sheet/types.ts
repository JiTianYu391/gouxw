export interface Rect { x: number; y: number; w: number; h: number }

/** monthly 为月考版（方框选项、红笔打分条），unified 为统考版（方括号选项、分大题、在线阅卷） */
export type StyleId = 'monthly' | 'unified'

/** 一组选择题。标题留空时接在上一组后面，共用一个外框 */
export interface ObjectiveRow {
  title: string
  kind: 'single' | 'multiple'
  count: number
  options: number
  /** 每题分值 */
  score: number
  /** 每列几题 */
  rows: number
  /** 印在大题标题后面的小字，例如判断题的填涂说明 */
  note?: string
}

/** 一道解答题、一篇作文，或一组填空题 */
export interface SubjectiveRow {
  /** 大题标题，留空时紧接上一框 */
  title: string
  kind: 'answer' | 'blank' | 'essay'
  /** 每小题满分；填空题为每空分值 */
  score: number
  /** 框高；填空题按空数自动算，不用此值 */
  height: number
  /** 填空题的空数和每行几空，其余题型为 1 */
  count: number
  perRow: number
  /** 作文的横线间距；不填为 15.1，与统考样张相同 */
  lineGap?: number
}

/** 决定卡面结构的设置，下载后锁定 */
export interface SheetSpec {
  style: StyleId
  title: string
  queryLine: string
  examNoDigits: number
  objective: ObjectiveRow[]
  subjective: SubjectiveRow[]
  /** 解答题和作文上方印红笔打分条 */
  bars: boolean
  showQueryLine: boolean
  showNotice: boolean
  showExample: boolean
  /** 以下两项只用于统考版 */
  showAbsent: boolean
  /** 正面选择题上方、反面顶部的卷标，可以分别开关和改字 */
  parts: { front: PartLabel; back: PartLabel }
}
export interface PartLabel { show: boolean; text: string }

export type FontId = 'song' | 'serif'

export type Prim =
  | { t: 'fill'; rect: Rect }
  | { t: 'box'; rect: Rect; sw: number }
  | { t: 'line'; x1: number; y1: number; x2: number; y2: number; sw: number }
  /** src 为 data 地址，PNG 或 JPEG */
  | { t: 'image'; rect: Rect; src: string }
  /** y 为基线 */
  | { t: 'text'; x: number; y: number; text: string; size: number; font: FontId; bold: boolean; anchor: 'start' | 'middle' | 'end' }

export interface ScoreCell extends Rect { value: number | null }
export type PageRect = Rect & { page: number }

/** 识别程序读取的坐标模板。同一张卡的每一份都用这一个模板，份与份之间只有编号不同 */
export interface SheetTemplate {
  schema: 'gouxw.sheet-template/3'
  cardId: string
  title: string
  unit: 'mm'
  origin: 'page-top-left'
  paper: { w: number; h: number }
  totalScore: number
  /** 选项是方框还是方括号，决定按哪些线条对齐 */
  bubble: 'box' | 'bracket'
  pages: {
    no: number
    locators: ({ id: 'TL' | 'TR' | 'BL' | 'BR' } & Rect)[]
    qr: Rect
    /** 除四角外的黑色小块，用来再校正一次 */
    markers: Rect[]
  }[]
  /** 考号、缺考标记和选择题都在第 1 页 */
  examNo: {
    digits: { index: number; write: Rect; options: ({ value: number } & Rect)[] }[]
  }
  absent: Rect | null
  /** 选择题的外框，小计写在右上角 */
  sections: { title: string; box: Rect; nos: number[] }[]
  objective: { no: number; type: 'single' | 'multiple'; row: number; score: number; options: ({ value: string } & Rect)[] }[]
  subjective: {
    no: number
    /** 同一组填空题一起阅，task 为该组第一题的题号；其余题型与 no 相同 */
    task: number
    kind: SubjectiveRow['kind']
    score: number
    /** 题目开始的页 */
    page: number
    /** 红笔打分条，在线阅卷的题没有 */
    bar: (Rect & { cells: ScoreCell[]; markers: Rect[] }) | null
    /** 作答区，跨页时有多个，按阅读顺序排列；同一组填空题相同 */
    regions: PageRect[]
    /** 填空题这一空的位置 */
    cell: Rect | null
  }[]
  /** 生成模板用的设置，在另一台设备导入模板时用来还原答题卡 */
  spec: SheetSpec
}

export interface SheetLayout {
  /** 每页的绘图指令 */
  pages: Prim[][]
  copy: number
  template: SheetTemplate
}
