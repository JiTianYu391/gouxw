export interface Rect { x: number; y: number; w: number; h: number }

export interface SubjectiveSpec { score: number; height: number }

/** 决定卡面结构的设置，下载后锁定 */
export interface SheetSpec {
  title: string
  queryLine: string
  examNoDigits: number
  objective: { count: number; options: number; score: number }
  subjective: SubjectiveSpec[]
  showQueryLine: boolean
  showNotice: boolean
  showExample: boolean
}

export type FontId = 'song' | 'serif'

export type Prim =
  | { t: 'fill'; rect: Rect }
  | { t: 'box'; rect: Rect; sw: number }
  | { t: 'line'; x1: number; y1: number; x2: number; y2: number; sw: number }
  /** y 为基线 */
  | { t: 'text'; x: number; y: number; text: string; size: number; font: FontId; bold: boolean; anchor: 'start' | 'middle' | 'end' }

export interface ScoreCell extends Rect { value: number | null }

/** 识别程序读取的坐标模板 */
export interface SheetTemplate {
  schema: 'gouxw.sheet-template/1'
  cardId: string
  title: string
  unit: 'mm'
  origin: 'paper-top-left'
  paper: { w: number; h: number }
  totalScore: number
  locators: ({ id: 'TL' | 'TR' | 'BL' | 'BR' } & Rect)[]
  qr: Rect & { payload: string }
  examNo: {
    digits: { index: number; write: Rect; options: ({ value: number } & Rect)[] }[]
  }
  objective: { no: number; type: 'single'; score: number; options: ({ value: string } & Rect)[] }[]
  subjective: {
    no: number
    score: number
    bar: Rect & { cells: ScoreCell[]; markers: Rect[] }
    /** 作答区，跨栏时有多个，按阅读顺序排列 */
    regions: ({ page: number } & Rect)[]
  }[]
  pages: ({ no: number } & Rect)[]
}

export interface SheetLayout {
  prims: Prim[]
  template: SheetTemplate
}
