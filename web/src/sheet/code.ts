/** 二维码内容：GX2-卡号-份号-页码。份号让同一份的正反面自动配对 */
export interface PageCode { cardId: string; copy: number; page: number }

export const MAX_COPY = 9999

export const copyText = (copy: number) => String(copy).padStart(4, '0')
export const pageCode = ({ cardId, copy, page }: PageCode) => `GX2-${cardId}-${copyText(copy)}-${page}`

export function parsePageCode(text: string): PageCode | null {
  const m = text.match(/^GX2-([2-9A-HJ-NP-Z]{8})-(\d{4})-([12])$/)
  return m && { cardId: m[1], copy: Number(m[2]), page: Number(m[3]) }
}
