import type CV from '@techstark/opencv-js'
import { A4 } from '../sheet/metrics'
import type { Rect } from '../sheet/types'
import { apply, center, distance, fitHomography, type Homography, lineAngle, nearest, type Pair, type Point } from './geometry'

export type Cv = typeof CV
export type Mat = CV.Mat
export type Keep = <T extends { delete(): void }>(m: T) => T

/** 纸面归一化后的亮度 */
export const WHITE = 250

export interface Blob extends Point { long: number; short: number; angle: number }
export interface Pose { h: Homography; pairs: Pair[]; missing: string[]; error: number }

/** 每页的长边，mm */
const LONG = A4.paper.h
const L = A4.locators
const CORNERS = [
  { name: '左上角', r: L.TL },
  { name: '右上角', r: L.TR },
  { name: '左下角', r: L.BL },
  { name: '右下角', r: L.BR },
].map((c) => ({ ...c, c: center(c.r) }))

/**
 * 去阴影、均衡亮度：估计纸面底色，再逐通道相除，使纸面接近纯白。
 * 闭运算会保留阴影的边界，所以边缘清楚的手影也能除干净。
 */
export function flatten(cv: Cv, keep: Keep, rgb: Mat): Mat {
  const k = Math.min(1, 1000 / Math.max(rgb.cols, rgb.rows))
  const small = keep(new cv.Mat())
  cv.resize(rgb, small, new cv.Size(Math.round(rgb.cols * k), Math.round(rgb.rows * k)), 0, 0, cv.INTER_AREA)
  // 先去掉孤立亮噪点，否则闭运算会把噪点当成底色
  cv.GaussianBlur(small, small, new cv.Size(3, 3), 0)
  const kernel = keep(cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(35, 35)))
  cv.morphologyEx(small, small, cv.MORPH_CLOSE, kernel)
  cv.GaussianBlur(small, small, new cv.Size(9, 9), 0)
  const floor = keep(new cv.Mat(small.rows, small.cols, small.type(), new cv.Scalar(40, 40, 40, 40)))
  cv.max(small, floor, small)
  const background = keep(new cv.Mat())
  cv.resize(small, background, new cv.Size(rgb.cols, rgb.rows), 0, 0, cv.INTER_LINEAR)
  const out = keep(new cv.Mat())
  cv.divide(rgb, background, out, WHITE)
  return out
}

/** 最黑的 0.2% 像素的亮度上限；定位块和二维码的面积至少占整页 0.3% */
export function darkest(gray: Mat): number {
  const hist = new Uint32Array(256)
  const data = gray.data
  for (let i = 0; i < data.length; i += 3) hist[data[i]]++
  let left = data.length / 3 / 500
  let level = 0
  while (level < 255 && (left -= hist[level]) > 0) level++
  return level
}

export function findBlobs(cv: Cv, keep: Keep, gray: Mat): Blob[] {
  const smooth = keep(new cv.Mat())
  cv.GaussianBlur(gray, smooth, new cv.Size(3, 3), 0)
  const binary = keep(new cv.Mat())
  cv.threshold(smooth, binary, (darkest(smooth) + WHITE) / 2, 255, cv.THRESH_BINARY_INV)
  const contours = keep(new cv.MatVector())
  // 用 LIST：图像四周若有黑边或深色桌面，EXTERNAL 只会给出最外层轮廓
  cv.findContours(binary, contours, keep(new cv.Mat()), cv.RETR_LIST, cv.CHAIN_APPROX_NONE)
  const unit = Math.max(gray.cols, gray.rows) / LONG
  const blobs: Blob[] = []
  for (let i = 0; i < contours.size(); i++) {
    const c = contours.get(i)
    const area = cv.contourArea(c)
    if (area > 0.8 * unit * unit && area < 45 * unit * unit) {
      const m = cv.moments(c)
      const x = m.m10 / m.m00
      const y = m.m01 / m.m00
      const xx = m.mu20 / m.m00
      const yy = m.mu02 / m.m00
      const xy = m.mu11 / m.m00
      const d = Math.hypot(xx - yy, 2 * xy)
      const long = Math.sqrt(6 * (xx + yy + d)) + 1
      const short = Math.sqrt(Math.max(0, 6 * (xx + yy - d))) + 1
      const box = cv.minAreaRect(c).size
      const solid = area / (box.width * box.height) > 0.78 && binary.ucharAt(Math.round(y), Math.round(x)) > 0
      if (solid && long / short > 1.2 && long / short < 3.2) blobs.push({ x, y, long, short, angle: 0.5 * Math.atan2(2 * xy, xx - yy) })
    }
    c.delete()
  }
  return blobs
}

/** 黑块与模板上某个矩形在该姿态下应有的大小、方向相差多少；超出容差返回 null */
export function mismatch(b: Blob, r: Rect, h: Homography, tolerance: number): number | null {
  const at = (x: number, y: number) => apply(h, { x, y })
  const c = center(r)
  const [l, rr, t, bt] = [at(r.x, c.y), at(r.x + r.w, c.y), at(c.x, r.y), at(c.x, r.y + r.h)]
  const wide = r.w >= r.h
  const long = wide ? distance(l, rr) : distance(t, bt)
  const short = wide ? distance(t, bt) : distance(l, rr)
  const dir = wide ? Math.atan2(rr.y - l.y, rr.x - l.x) : Math.atan2(bt.y - t.y, bt.x - t.x)
  const e1 = Math.abs(Math.log(b.long / long))
  const e2 = Math.abs(Math.log(b.short / short))
  const e3 = lineAngle(b.angle, dir)
  return e1 < tolerance && e2 < tolerance * 1.4 && e3 < 0.25 ? e1 + e2 + e3 : null
}

/**
 * 四角定位：任取两个黑块当作左上、右上，在大致方位找左下、右下，用四点解透视，
 * 再核对每个黑块的大小和方向是否与透视相符。纸张可以任意旋转、倾斜。
 * 返回若干候选，由二维码能否读出来做最终确认。
 */
export function findPoses(blobs: Blob[], longEdge: number): Pose[] {
  const full = longEdge / LONG
  const usable = blobs.filter((b) => b.long > 7 * full * 0.3 && b.long < 7 * full * 1.6)
  const [TL, TR, BL, BR] = CORNERS
  const width = distance(TL.c, TR.c)
  const poses: Pose[] = []
  for (const p of usable)
    for (const q of usable) {
      if (p === q) continue
      const scale = distance(p, q) / width
      if (scale < full * 0.4 || scale > full * 1.15) continue
      const dir = Math.atan2(q.y - p.y, q.x - p.x)
      const rough = (b: Blob, along: number) => Math.abs(Math.log(b.long / (7 * scale))) < 0.45 && lineAngle(b.angle, along) < 0.45
      if (!rough(p, dir) || !rough(q, dir)) continue
      const guess = (from: Blob, t: Point, o: Point) => {
        const dx = (t.x - o.x) * scale
        const dy = (t.y - o.y) * scale
        const at = { x: from.x + dx * Math.cos(dir) - dy * Math.sin(dir), y: from.y + dx * Math.sin(dir) + dy * Math.cos(dir) }
        return usable.filter((b) => b !== p && b !== q && distance(b, at) < 90 * scale && rough(b, dir + Math.PI / 2))
      }
      for (const u of guess(p, BL.c, TL.c))
        for (const v of guess(q, BR.c, TR.c)) {
          if (u === v) continue
          const pairs: Pair[] = [[TL.c, p], [TR.c, q], [BL.c, u], [BR.c, v]]
          const h = fitHomography(pairs)
          if (!h) continue
          let error = 0
          for (const [i, b] of [p, q, u, v].entries()) error += mismatch(b, CORNERS[i].r, h, 0.22) ?? Infinity
          if (error < Infinity) poses.push({ h, pairs, missing: [], error })
        }
    }
  return poses.sort((a, b) => a.error - b.error).slice(0, 6)
}

/** 只找到三个角时的姿态，用于扫描件缺角，或告诉拍照的人缺了哪个角 */
export function findPartialPoses(blobs: Blob[], longEdge: number): Pose[] {
  const full = longEdge / LONG
  const usable = blobs.filter((b) => b.long > 7 * full * 0.4 && b.long < 7 * full * 1.5)
  const poses: Pose[] = []
  for (let skip = 0; skip < 4; skip++) {
    const [a, b, c] = CORNERS.filter((_, i) => i !== skip)
    const len = distance(a.c, b.c)
    const base = Math.atan2(b.c.y - a.c.y, b.c.x - a.c.x)
    for (const p of usable)
      for (const q of usable) {
        const scale = distance(p, q) / len
        if (p === q || scale < full * 0.4 || scale > full * 1.15) continue
        const rot = Math.atan2(q.y - p.y, q.x - p.x) - base
        const dx = (c.c.x - a.c.x) * scale
        const dy = (c.c.y - a.c.y) * scale
        const at = { x: p.x + dx * Math.cos(rot) - dy * Math.sin(rot), y: p.y + dx * Math.sin(rot) + dy * Math.cos(rot) }
        const u = nearest(usable.filter((x) => x !== p && x !== q), at, 60 * scale)
        if (!u) continue
        const pairs: Pair[] = [[a.c, p], [b.c, q], [c.c, u]]
        const h = fitHomography(pairs)
        if (!h) continue
        let error = distance(at, u) / scale / 100
        for (const [i, x] of [p, q, u].entries()) error += mismatch(x, [a, b, c][i].r, h, 0.25) ?? Infinity
        if (error < Infinity) poses.push({ h, pairs, missing: [CORNERS[skip].name], error })
      }
  }
  return poses.sort((x, y) => x.error - y.error).slice(0, 6)
}

/**
 * 扫描件：纸张铺满画面且没有透视。其余一律按照片处理，要求更严。
 */
export function looksLikeScan(h: Homography, width: number, height: number): boolean {
  const { w, h: ph } = A4.paper
  const [a, b, c, d] = [[0, 0], [w, 0], [w, ph], [0, ph]].map(([x, y]) => apply(h, { x, y }))
  const same = (p: number, q: number) => Math.abs(p / q - 1) < 0.01
  const [ab, bc, cd, da] = [distance(a, b), distance(b, c), distance(c, d), distance(d, a)]
  const square = same(ab, cd) && same(bc, da) && same(ab / w, bc / ph) && same(distance(a, c), distance(b, d))
  return square && (ab * bc) / (width * height) > 0.8
}
