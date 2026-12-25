/**
 * A4 竖版正反面的版式尺寸，单位 mm，原点为每页左上角。
 * 正面沿用样张左半页的测量值（docs/01-调研与测量.md），大小不变；
 * 定位块往里收 1.4 mm，避开家用打印机印不到的边缘。
 */
export const A4 = {
  paper: { w: 210, h: 297 },
  /** 每页四角的定位块：上方两个横向，下方两个竖向，正反面相同 */
  locators: {
    TL: { x: 7, y: 10.8, w: 7, h: 3.4 },
    TR: { x: 196, y: 10.8, w: 7, h: 3.4 },
    BL: { x: 7, y: 279, w: 3.4, h: 7.1 },
    BR: { x: 199.6, y: 279, w: 3.4, h: 7.1 },
  },
  /** 内容框的左右边线和下沿 */
  x0: 14.9,
  x1: 196.2,
  bottom: 276.4,
  footer: { cx: 103.1, cy: 289.3, size: 3.5, noteSize: 2.65 },
  line: 0.25,

  /** 背面没有页眉；配对用的小二维码放在页脚右侧 */
  back: { qr: { x: 185.2, y: 278.7, size: 11 } },

  /** 准考证号区，top 随版式不同，其余为相对 top 的距离 */
  examNo: {
    /** 右边线固定，位数变化时向左伸缩 */
    x1: 187.2,
    titleRow: 5,
    writeRow: 5.05,
    colW: 8.09,
    firstDy: 13.3,
    pitch: 4.8,
    height: 58.9,
    titleSize: 3.05,
    bubbleSize: 3.2,
    bubble: { w: 4, h: 2.85 },
  },

  objective: {
    firstDy: 4.95,
    optionPitch: 6.4,
    rowPitch: 5,
    /** 组距减去一组选项跨度后的固定部分，4 个选项时组距为 35.17 */
    groupGap: 15.97,
    /** 换到下一排时多空出的距离 */
    batchGap: 4.95,
    padBottom: 5.6,
    numberDy: 0.2,
    numberSize: 3.1,
  },

  subjective: {
    barH: 4.85,
    cells: 22,
    digitSize: 3.4,
    digitDy: 0.2,
    markerW: 3.3,
    markerH: 2.1,
    markerDx: 3.27,
    labelSize: 3.75,
    labelGap: 0.22,
    /** 剩余高度小于此值时不拆题，整题移到背面 */
    minSplit: 25,
  },

  heading: { x: 1.65, size: 3.7, noteSize: 2.8, noteGap: 1 },
  top: 19.95,
  /** 换页后标题占的高度 */
  headingRoom: 8,
} as const

/** 月考版，尺寸来自月考样张 */
const monthly = {
  bubble: 'box',
  /** 二维码和考号的位置 */
  qr: { x: 24.6, y: 36.75, size: 23.95 },
  examTop: 19.95,
  maxDigits: 10,
  title: { cx: 62.35, cy: 22.45, size: 5, minSize: 3.7, left: 14.9 },
  objective: { top: 89.7, gap: 10, headingDy: -3.6, firstDx: 12.2, numberDx: -5.4, optionW: 4.9, optionH: 2.65, letterSize: 2.15 },
  subjective: { gap: 10, headingDy: -4, labelDx: 2, labelDy: 7.85 },
} as const

/** 统考版，尺寸来自统考样张；四角定位块改用与月考版相同的横竖两种，倒放时也能分清方向 */
const unified = {
  bubble: 'bracket',
  qr: { x: 15, y: 20, size: 14.6 },
  examTop: 43.3,
  maxDigits: 8,
  title: { cx: 100, cy: 23.4, size: 5.2, minSize: 3.7, left: 32 },
  objective: { top: 120.7, gap: 11.2, headingDy: -5, groupGap: 16.15, padBottom: 5.2, firstDx: 11, numberDx: -4, optionW: 4.4, optionH: 2.9, letterSize: 2.9 },
  subjective: { gap: 8.1, headingDy: -4.2, labelDx: 3.6, labelDy: 4.5 },
} as const

export const STYLES = { monthly, unified }

export const MONTHLY_HEAD = {
  query: { cx: 100.4, cy: 7.15, size: 3 },
  person: { x: 50.7, cy: [40.1, 49.15, 58.2], size: 3.97 },
  notice: { x: 24.6, cy: 65.2, pitch: 3.9, size: 2.65 },
  example: { x: 24.6, cy: 81.2, size: 2.65 },
} as const

export const UNIFIED_HEAD = {
  query: { cx: 92.3, cy: 8.1, pitch: 4, size: 3 },
  person: { x: 17, cy: [41.3, 48], size: 3.8, line: 32, gap: 3 },
  notice: { x: 17, y: 55.8, w: 95, h: 28.6, titleCy: 58.7, cy: 63, pitch: 4.46, size: 3 },
  example: { x: 17, y: 88.1, w: 95, h: 7, boxW: 4.6, boxH: 2.2, okX: 50.3, absentX: 64.9, absentBoxX: 97.7 },
  parts: { cx: 105, frontCy: 110, backCy: 23.2, size: 3.7, room: 4.6 },
  /** 左侧一列竖条的中心高度 */
  marks: { x: 7, w: 1.8, h: 4.7, cy: [52, 101.5, 151.2, 200.5, 250] },
} as const

/** 填空题和作文，尺寸来自统考样张右半页 */
export const WRITING = {
  blank: { firstDy: 15.7, pitch: 18.3, padBottom: 10.3, padX: 2, gap: 4 },
  essay: { top: 4.4, lineGap: 15.1, padBottom: 6, padX: 4 },
} as const

/** 二维码可能出现的位置，识别时逐个尝试 */
export const QR_SPOTS = [monthly.qr, unified.qr, A4.back.qr]
