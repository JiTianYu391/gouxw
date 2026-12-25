export interface Point { x: number; y: number }
/** 模板坐标（mm）到图像像素的 3×3 单应矩阵，按行排列 */
export type Homography = number[]
export type Pair = [template: Point, image: Point]

export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)
export const round = (v: number, n: number) => Math.round(v * 10 ** n) / 10 ** n
export const center = (r: { x: number; y: number; w: number; h: number }): Point => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 })

export function apply(h: Homography, p: Point): Point {
  const z = h[6] * p.x + h[7] * p.y + h[8]
  return { x: (h[0] * p.x + h[1] * p.y + h[2]) / z, y: (h[3] * p.x + h[4] * p.y + h[5]) / z }
}

/** 两条直线方向之差，0 到 90° */
export function lineAngle(a: number, b: number): number {
  const d = Math.abs(a - b) % Math.PI
  return Math.min(d, Math.PI - d)
}

export function nearest<T extends Point>(items: T[], p: Point, limit: number): T | null {
  let best: T | null = null
  for (const it of items) {
    const d = distance(it, p)
    if (d <= limit) [best, limit] = [it, d]
  }
  return best
}

/** 三点求仿射，四点及以上求单应（多于四点取最小二乘） */
export function fitHomography(pairs: Pair[]): Homography | null {
  const affine = pairs.length === 3
  const n = affine ? 6 : 8
  // 坐标缩放到 1 附近，避免方程病态
  const S = 200
  const k = Math.max(...pairs.flatMap(([, q]) => [Math.abs(q.x), Math.abs(q.y)]), 1)
  const m = Array.from({ length: n }, () => new Array<number>(n + 1).fill(0))
  const addRow = (row: number[], v: number) => {
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) m[i][j] += row[i] * row[j]
      m[i][n] += row[i] * v
    }
  }
  for (const [p, q] of pairs) {
    const [x, y, u, v] = [p.x / S, p.y / S, q.x / k, q.y / k]
    addRow(affine ? [x, y, 1, 0, 0, 0] : [x, y, 1, 0, 0, 0, -u * x, -u * y], u)
    addRow(affine ? [0, 0, 0, x, y, 1] : [0, 0, 0, x, y, 1, -v * x, -v * y], v)
  }
  for (let c = 0; c < n; c++) {
    let pivot = c
    for (let r = c + 1; r < n; r++) if (Math.abs(m[r][c]) > Math.abs(m[pivot][c])) pivot = r
    if (Math.abs(m[pivot][c]) < 1e-12) return null
    ;[m[c], m[pivot]] = [m[pivot], m[c]]
    for (let r = 0; r < n; r++) {
      if (r === c) continue
      const f = m[r][c] / m[c][c]
      for (let j = c; j <= n; j++) m[r][j] -= f * m[c][j]
    }
  }
  const s = m.map((r, i) => r[n] / r[i])
  return [(s[0] * k) / S, (s[1] * k) / S, s[2] * k, (s[3] * k) / S, (s[4] * k) / S, s[5] * k, (s[6] ?? 0) / S, (s[7] ?? 0) / S, 1]
}
