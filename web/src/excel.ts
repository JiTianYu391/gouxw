import type { Cell } from './exam/question'

/** 读第一张工作表。只在用到时才加载这个库 */
export async function readRows(file: File): Promise<Cell[][]> {
  if (/\.xls$/i.test(file.name)) throw new Error('这是旧版 .xls 文件，请在 Excel 里另存为 .xlsx 再导入')
  const { readSheet } = await import('read-excel-file/browser')
  try {
    // trim 会去掉代码开头的空格，这里自己处理
    return (await readSheet(file, 1, { trim: false })) as Cell[][]
  } catch {
    throw new Error('打不开这个文件，请确认是 .xlsx 表格')
  }
}

/** 除文字和数字外，还可以写百分比 */
export type WideCell = Cell | { rate: number }
export interface SheetTable { name: string; rows: WideCell[][]; widths: number[] }
const isNumber = (v: WideCell) => typeof v === 'number' || (!!v && typeof v === 'object')
/** 数字和它上面的表头居中，不和右边一列的文字挤在一起 */
const toCell = (v: WideCell, head: boolean, center: boolean) => {
  const align = center ? ('center' as const) : undefined
  if (typeof v === 'number') return { value: v, type: Number, align, alignVertical: 'top' as const }
  if (v && typeof v === 'object') return { value: v.rate, type: Number, format: '0.0%', align, alignVertical: 'top' as const }
  return { value: String(v ?? ''), type: String, format: '@', fontWeight: head ? ('bold' as const) : undefined, wrap: true, align, alignVertical: 'top' as const }
}

/** 全部按文本写，准考证号和“1/2”这样的内容不会被 Excel 改掉；分值按数字写 */
export async function writeRows(rows: Cell[][], widths: number[]): Promise<Blob> {
  return writeBook([{ name: 'Sheet1', rows, widths }])
}
/** 一个文件里写多张工作表 */
export async function writeBook(tables: SheetTable[]): Promise<Blob> {
  const { default: write } = await import('write-excel-file/browser')
  return write(tables.map(({ name, rows, widths }) => ({
    sheet: name,
    // 空一行之后又是一张小表，它的表头也加粗
    data: rows.map((r, i) => {
      const head = !i || !rows[i - 1].length
      return r.map((v, k) => toCell(v, head, isNumber(v) || (head && isNumber(rows[i + 1]?.[k]))))
    }),
    columns: widths.map((width) => ({ width })),
    stickyRowsCount: 1,
  }))).toBlob()
}
