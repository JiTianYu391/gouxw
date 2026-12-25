import type { Prim, Rect, SheetLayout } from '../src/sheet/types'
import type { Pixels } from '../src/scan/types'

export const SCALE = 7

export interface Paper {
  fill(r: Rect, shade?: number, coverage?: number): void
  line(x1: number, y1: number, x2: number, y2: number, width: number, rgb: [number, number, number]): void
  erase(r: Rect): void
}

export interface Distort {
  rotate?: number
  noise?: number
  gain?: number
  offset?: number
  /** 从左到右的亮度渐变幅度 */
  shade?: number
  gray?: boolean
  /** 纸张四周的黑边宽度，mm */
  border?: number
  /** 拍照的倾斜程度：远近两端的缩放差 */
  tilt?: number
  /** 模糊半径，像素 */
  blur?: number
  /** 纸外的亮度，默认同纸面 */
  desk?: number
  seed?: number
}

/** 按绘图指令画出答题卡的一页（文字用浅灰块代替），再叠加作答和打分痕迹 */
export function drawScan(layout: SheetLayout, page: number, mark: (p: Paper) => void, d: Distort = {}): Pixels {
  const { w, h } = layout.template.paper
  const W = w * SCALE
  const H = h * SCALE
  const img = new Uint8ClampedArray(W * H * 3).fill(255)
  const rnd = random(d.seed ?? 1)
  const rect = (r: Rect, rgb: [number, number, number], coverage = 1) => {
    for (let y = Math.max(0, Math.round(r.y * SCALE)); y < Math.min(H, Math.round((r.y + r.h) * SCALE)); y++)
      for (let x = Math.max(0, Math.round(r.x * SCALE)); x < Math.min(W, Math.round((r.x + r.w) * SCALE)); x++)
        if (coverage === 1 || rnd() < coverage) img.set(rgb, (y * W + x) * 3)
  }
  const line = (x1: number, y1: number, x2: number, y2: number, width: number, rgb: [number, number, number]) => {
    const n = Math.ceil(Math.hypot(x2 - x1, y2 - y1) * SCALE * 2)
    for (let i = 0; i <= n; i++) {
      const x = x1 + ((x2 - x1) * i) / n
      const y = y1 + ((y2 - y1) * i) / n
      rect({ x: x - width / 2, y: y - width / 2, w: width, h: width }, rgb)
    }
  }
  const draw = (p: Prim) => {
    if (p.t === 'fill') rect(p.rect, [0, 0, 0])
    else if (p.t === 'line') line(p.x1, p.y1, p.x2, p.y2, p.sw, [0, 0, 0])
    else if (p.t === 'box') {
      const { x, y, w: bw, h: bh } = p.rect
      line(x, y, x + bw, y, p.sw, [0, 0, 0])
      line(x, y + bh, x + bw, y + bh, p.sw, [0, 0, 0])
      line(x, y, x, y + bh, p.sw, [0, 0, 0])
      line(x + bw, y, x + bw, y + bh, p.sw, [0, 0, 0])
    } else if (p.t === 'text') {
      const wide = p.text.length * p.size * 0.5
      const x = p.x - (p.anchor === 'middle' ? wide / 2 : p.anchor === 'end' ? wide : 0)
      rect({ x, y: p.y - p.size * 0.65, w: wide, h: p.size * 0.65 }, [40, 40, 40], 0.3)
    }
  }
  layout.pages[page - 1].forEach(draw)
  mark({
    fill: (r, shade = 60, coverage = 0.9) => rect(r, [shade, shade, shade], coverage),
    line,
    erase: (r) => rect(r, [255, 255, 255]),
  })

  // 变形和退化
  const a = ((d.rotate ?? 0) * Math.PI) / 180
  const b = (d.border ?? 0) * SCALE
  const cos = Math.cos(a)
  const sin = Math.sin(a)
  const OW = Math.round(Math.abs(W * cos) + Math.abs(H * sin) + 2 * b)
  const OH = Math.round(Math.abs(W * sin) + Math.abs(H * cos) + 2 * b)
  const out = new Uint8ClampedArray(OW * OH * 4)
  const outside = d.desk ?? (d.border ? 0 : 255)
  const noise = d.noise ?? 1
  for (let y = 0; y < OH; y++)
    for (let x = 0; x < OW; x++) {
      const far = 1 + ((d.tilt ?? 0) * (y - OH / 2)) / OH
      const dx = (x - OW / 2) * far
      const dy = (y - OH / 2) * far
      const sx = Math.round(dx * cos + dy * sin + W / 2)
      const sy = Math.round(-dx * sin + dy * cos + H / 2)
      const inside = sx >= 0 && sy >= 0 && sx < W && sy < H
      const o = (y * OW + x) * 4
      const light = (d.gain ?? 1) * (1 - ((d.shade ?? 0) * x) / OW)
      let mean = 0
      for (let c = 0; c < 3; c++) {
        const v = (inside ? img[(sy * W + sx) * 3 + c] : outside) * light + (d.offset ?? 0) + (rnd() - 0.5) * 2 * noise
        out[o + c] = v
        mean += v / 3
      }
      if (d.gray) out[o] = out[o + 1] = out[o + 2] = mean
      out[o + 3] = 255
    }
  if (d.blur) boxBlur(out, OW, OH, d.blur)
  return { data: out, width: OW, height: OH }
}

/** 横竖各做一次均值模糊 */
function boxBlur(px: Uint8ClampedArray, w: number, h: number, r: number) {
  const pass = (count: number, length: number, step: number, stride: number) => {
    const row = new Float32Array(length)
    for (let i = 0; i < count; i++)
      for (let c = 0; c < 3; c++) {
        const at = (k: number) => i * stride + Math.min(length - 1, Math.max(0, k)) * step + c
        let sum = 0
        for (let k = -r; k <= r; k++) sum += px[at(k)]
        for (let k = 0; k < length; k++) {
          row[k] = sum / (2 * r + 1)
          sum += px[at(k + r + 1)] - px[at(k - r)]
        }
        for (let k = 0; k < length; k++) px[at(k)] = row[k]
      }
  }
  pass(h, w, 4, w * 4)
  pass(w, h, w * 4, 4)
}

function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
