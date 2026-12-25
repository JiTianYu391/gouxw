import { describe, expect, it } from 'vitest'
import { gradeSheet } from '../src/scan/grade'
import { CHOSEN, image, KEY, option, recognize, t } from './student'

const photo = { tilt: 0.12, rotate: 2, border: 18, desk: 90, shade: 0.4, noise: 8 }

describe('手机照片', () => {
  it('倾斜、有深色桌面、光线不均，仍得 89 分', () => {
    const pages = [1, 2].map((n) => {
      const r = recognize(image(n, { distort: { ...photo, seed: n } }))
      if (!r.ok) throw new Error(r.failure)
      expect(r.reading.kind).toBe('photo')
      return r.reading
    })
    expect(pages[0].objective.map((q) => q.value)).toEqual(CHOSEN)
    expect(gradeSheet(t, KEY, pages, {}).total).toBe(89)
  })

  it('模糊的要重拍', () => {
    expect(recognize(image(1, { distort: { ...photo, blur: 7 } }))).toMatchObject({ ok: false, failure: 'blurred' })
  })

  it('反光盖住选项的要重拍，不当成没有填涂', () => {
    const o = option(8, 'B')
    const glare = { x: o.x - 8, y: o.y - 8, w: 18, h: 18 }
    expect(recognize(image(1, { extra: (p) => p.erase(glare), distort: photo }))).toMatchObject({ ok: false, failure: 'glare' })
  })

  it('离得太远、分辨率不够的要重拍', () => {
    expect(recognize(image(2, { distort: { ...photo, border: 150 } }), { photo: true })).toMatchObject({ ok: true })
    const small = image(2, { distort: { ...photo, border: 20 } })
    const k = 2
    const half = { width: Math.floor(small.width / k), height: Math.floor(small.height / k), data: new Uint8ClampedArray(Math.floor(small.width / k) * Math.floor(small.height / k) * 4) }
    for (let y = 0; y < half.height; y++) for (let x = 0; x < half.width; x++) half.data.set(small.data.subarray((y * k * small.width + x * k) * 4, (y * k * small.width + x * k) * 4 + 4), (y * half.width + x) * 4)
    expect(recognize(half, { photo: true })).toMatchObject({ ok: false, failure: 'low-resolution' })
  })
})
