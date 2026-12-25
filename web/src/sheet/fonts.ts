/** 加粗用描边实现，与样张的宋体加粗效果一致；数值为描边宽度占字号的比例 */
export const BOLD_STROKE = 0.05

export const FONT_FAMILY = { base: 'GX Song', ext: 'GX Song Ext', serif: 'GX Serif' } as const
export type FontFile = keyof typeof FONT_FAMILY

const FILES: Record<FontFile, string> = {
  base: 'fonts/gx-song-base.ttf',
  ext: 'fonts/gx-song-ext.ttf',
  serif: 'fonts/gx-serif.ttf',
}

const cache = new Map<FontFile, Promise<Uint8Array>>()

export function loadFont(id: FontFile): Promise<Uint8Array> {
  let p = cache.get(id)
  if (!p) {
    p = fetch(FILES[id]).then(async (r) => {
      if (!r.ok) throw new Error(`字体加载失败：${FILES[id]}（${r.status}）`)
      return new Uint8Array(await r.arrayBuffer())
    })
    p.catch(() => cache.delete(id))
    cache.set(id, p)
  }
  return p
}
