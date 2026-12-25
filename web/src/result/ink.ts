/** 结果图上的一笔，坐标为页面 mm */
export interface Stroke { d: string; color: string; width: number }

/** 略微透明，红字压在考生字迹上时下面仍看得出 */
export const INK_OPACITY = 0.88

export const RED = '#ff0000'
export const SCORE_RED = '#f0303c'
export const TEAL = '#17a398'
const BLACK = '#222222'

/** 自绘的手写体，只有批改要用的字。d 为笔画中线，数字高 1；w 为字宽，“分缺考”比数字高 */
const GLYPHS: Record<string, { w: number; d: string }> = {
  0: { w: 0.62, d: 'M.34 .02 C.10 .04 .03 .42 .05 .68 C.08 .97 .28 1.05 .42 .90 C.58 .72 .61 .32 .50 .12 C.45 .02 .36 0 .28 .05' },
  1: { w: 0.34, d: 'M.20 0 C.19 .34 .17 .66 .14 1' },
  2: { w: 0.66, d: 'M.07 .24 C.12 .02 .46 -.06 .52 .16 C.57 .42 .28 .70 .04 .95 C.20 .90 .42 .93 .62 .97' },
  3: { w: 0.6, d: 'M.10 .10 C.24 -.05 .52 0 .48 .20 C.45 .36 .30 .43 .20 .45 C.42 .42 .58 .56 .52 .76 C.46 1.01 .18 1.05 .03 .88' },
  4: { w: 0.66, d: 'M.34 .02 C.28 .25 .15 .48 .03 .65 C.20 .63 .42 .60 .62 .57 M.47 .34 C.46 .56 .43 .80 .39 1.02' },
  5: { w: 0.64, d: 'M.60 0 C.46 .04 .32 .06 .20 .05 C.17 .18 .14 .32 .10 .44 C.30 .34 .56 .40 .53 .66 C.50 .96 .20 1.05 .02 .90' },
  6: { w: 0.56, d: 'M.46 0 C.24 .12 .05 .44 .05 .70 C.05 .96 .26 1.05 .40 .93 C.55 .80 .52 .54 .34 .53 C.20 .53 .10 .64 .07 .76' },
  7: { w: 0.62, d: 'M.04 .08 C.22 .11 .42 .09 .58 .03 C.44 .30 .28 .64 .22 1.02' },
  8: { w: 0.6, d: 'M.50 .15 C.44 -.05 .12 -.03 .12 .20 C.12 .44 .50 .50 .50 .76 C.50 1.04 .08 1.05 .06 .80 C.04 .54 .46 .46 .50 .15' },
  9: { w: 0.58, d: 'M.50 .20 C.44 -.02 .10 .02 .08 .27 C.06 .52 .38 .54 .51 .20 C.52 .50 .44 .78 .30 1.02' },
  '.': { w: 0.22, d: 'M.07 .97 L.09 .99' },
  ':': { w: 0.26, d: 'M.12 .38 L.13 .40 M.09 .86 L.10 .88' },
  分: { w: 1.36, d: 'M.60 -.34 C.52 -.02 .34 .24 .10 .44 M.72 -.36 C.82 -.12 1.04 .06 1.36 .10 M.42 .38 C.62 .37 .82 .32 .98 .28 C.98 .62 .90 .98 .80 1.22 C.75 1.29 .67 1.17 .60 1.10 M.68 .38 C.60 .72 .38 1.06 .04 1.32' },
  缺: { w: 1.4, d: 'M.28 -.14 C.24 .02 .15 .16 .04 .27 M.19 .10 L.60 .05 M.02 .46 L.64 .40 M.36 .10 C.36 .40 .35 .70 .33 .98 M.11 .66 L.11 1.02 L.56 .97 M.56 .60 L.55 1.02 M.84 .18 L1.24 .13 L1.21 .48 M.76 .54 L1.38 .46 M1.04 -.14 C1.04 .40 .96 .84 .72 1.16 M1.06 .52 C1.12 .80 1.24 1.00 1.40 1.12' },
  考: { w: 1.32, d: 'M.22 .08 L.92 .02 M.58 -.16 L.55 .38 M.04 .44 L1.24 .35 M1.06 -.04 C.84 .36 .50 .68 .08 .90 M.48 .66 L.98 .58 M.55 .64 L.50 .88 L.94 .82 C.94 1.02 .84 1.18 .66 1.14' },
}
const SLANT = 0.2
const GAP = 0.13

const n = (v: number) => String(Math.round(v * 100) / 100)
/** 把笔画从单位坐标换到页面 */
const place = (d: string, f: (x: number, y: number) => [number, number]) => d.replace(/(-?[\d.]+) (-?[\d.]+)/g, (_, x, y) => f(Number(x), Number(y)).map(n).join(' '))

/** wide 为横向放宽的倍数，样张上的大字比小字写得宽 */
export const inkWidth = (text: string, h: number, wide = 1) => ([...text].reduce((s, c) => s + GLYPHS[c].w * wide + GAP * wide, -GAP * wide) + SLANT) * h

/** 写一串字。y 为数字的上沿，h 为数字高 */
export function writeInk(text: string, x: number, y: number, h: number, width: number, color: string, wide = 1): Stroke[] {
  return [...text].map((c) => {
    const at = x
    x += (GLYPHS[c].w + GAP) * wide * h
    return { d: place(GLYPHS[c].d, (gx, gy) => [at + (gx * wide + SLANT * (1 - gy)) * h, y + gy * h]), color, width }
  })
}

/** 小题分：题号黑色，分数红色，如“46:2分” */
export function writeItem(no: number, score: string, right: number, y: number, h: number): Stroke[] {
  const label = `${no}:`
  const value = `${score}分`
  const x = right - inkWidth(label + value, h)
  const w = h * 0.1
  return [...writeInk(label, x, y, h, w, BLACK), ...writeInk(value, x + inkWidth(label, h) + (GAP - SLANT) * h, y, h, w, RED)]
}

const MARKS = {
  /** 满分 */
  tick: 'M0 .55 C.06 .72 .12 .88 .17 1 C.36 .74 .70 .26 1 0',
  /** 部分得分：勾上带一撇 */
  half: 'M0 .55 C.06 .72 .12 .88 .17 1 C.36 .74 .70 .26 1 0 M.70 .06 C.78 .30 .87 .52 .97 .74',
  /** 零分 */
  cross: 'M.24 0 C.40 .36 .60 .70 .78 1 M.80 0 C.60 .34 .40 .68 .20 1',
} as const

/** 勾、半对勾或叉，右下角对准给定位置 */
export function drawMark(kind: keyof typeof MARKS, right: number, bottom: number): Stroke {
  const w = 18.2
  const h = 8.2
  return { d: place(MARKS[kind], (x, y) => [right - w + x * w, bottom - h + y * h]), color: '#e3202c', width: 0.45 }
}

export function drawBox(r: { x: number; y: number; w: number; h: number }, color: string): Stroke {
  const p = 0.5
  const [a, b, c, d] = [r.x - p, r.y - p, r.x + r.w + p, r.y + r.h + p].map(n)
  return { d: `M${a} ${b} L${c} ${b} L${c} ${d} L${a} ${d} Z`, color, width: 0.7 }
}
