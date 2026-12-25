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

/** 全部按文本写，准考证号和“1/2”这样的内容不会被 Excel 改掉；分值按数字写 */
export async function writeRows(rows: Cell[][], widths: number[]): Promise<Blob> {
  const { default: write } = await import('write-excel-file/browser')
  const data = rows.map((r, i) => r.map((v) => (typeof v === 'number' ? { value: v, type: Number } : { value: String(v ?? ''), type: String, format: '@', fontWeight: i ? undefined : ('bold' as const), wrap: true })))
  return write(data, { columns: widths.map((width) => ({ width })), stickyRowsCount: 1 }).toBlob()
}
