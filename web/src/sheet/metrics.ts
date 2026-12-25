/**
 * A3 横版两栏的版式尺寸，单位 mm，原点为纸张左上角。
 * 数值来自对样张扫描图的亚像素测量，过程见 docs/01-调研与测量.md。
 */
export const A3_TWO_COLUMN = {
  paper: { w: 420, h: 297 },
  /** 四角定位块：上方两个横向，下方两个竖向 */
  locators: {
    TL: { x: 5.6, y: 10.8, w: 7, h: 3.4 },
    TR: { x: 407, y: 10.8, w: 7, h: 3.4 },
    BL: { x: 5.6, y: 279, w: 3.4, h: 7.1 },
    BR: { x: 410.6, y: 279, w: 3.4, h: 7.1 },
  },
  /** 两栏内容框的左右边线 */
  columns: [
    { x0: 14.9, x1: 196.2, footerCx: 103.1 },
    { x0: 225.8, x1: 405.6, footerCx: 313.8 },
  ],
  columnTop: 19.95,
  columnBottom: 276.4,
  footer: { cy: 289.3, size: 3.5 },
  line: 0.25,

  query: { cx: 100.4, cy: 7.15, size: 3 },
  title: { cx: 62.35, cy: 22.45, size: 5, minSize: 3.7 },
  qr: { x: 24.6, y: 36.75, size: 23.95 },
  person: { x: 50.7, cy: [40.1, 49.15, 58.2], size: 3.97 },

  examNo: {
    /** 右边线固定，位数变化时向左伸缩 */
    x1: 187.2,
    top: 19.95,
    titleRow: 5,
    writeRow: 5.05,
    colW: 8.09,
    firstCy: 33.25,
    pitch: 4.8,
    bottom: 78.85,
    titleSize: 3.05,
    bubbleSize: 3.2,
    bubble: { w: 4, h: 2.85 },
  },

  objective: {
    headingDy: -3.6,
    headingX: 1.65,
    headingSize: 3.7,
    top: 89.7,
    firstDx: 12.2,
    firstDy: 4.95,
    optionPitch: 6.4,
    optionW: 4.9,
    optionH: 2.65,
    letterSize: 2.15,
    rowPitch: 5,
    rowsPerGroup: 5,
    /** 组距减去一组选项跨度后的固定部分，4 个选项时组距为 35.17 */
    groupGap: 15.97,
    batchPitch: 29.95,
    padBottom: 5.6,
    numberDx: -5.4,
    numberDy: 0.2,
    numberSize: 3.1,
  },

  subjective: {
    gapBefore: 10,
    headingDy: -4,
    barH: 4.85,
    cells: 22,
    digitSize: 3.4,
    digitDy: 0.2,
    markerW: 3.3,
    markerH: 2.1,
    markerDx: 3.27,
    labelDx: 2,
    labelDy: 7.85,
    labelSize: 3.75,
    labelGap: 0.22,
    /** 剩余高度小于此值时不拆题，整题移到下一栏 */
    minSplit: 25,
  },

  extras: {
    notice: { x: 24.6, cy: 65.2, pitch: 3.9, size: 2.65 },
    example: { x: 24.6, cy: 81.2, size: 2.65 },
  },
} as const

export type SheetMetrics = typeof A3_TWO_COLUMN
