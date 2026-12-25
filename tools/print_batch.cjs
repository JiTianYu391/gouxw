// 在真实页面上新建答题卡，下载多份 PDF 和坐标模板
// 用法: node tools/print_batch.cjs <页面地址> <工作目录> <份数> [monthly|unified]
const { chromium } = require('playwright')
const { setup } = require('./account.cjs')
const [url, work, copies, style = 'monthly'] = process.argv.slice(2)

;(async () => {
  const browser = await chromium.launch()
  const page = await browser.newPage({ acceptDownloads: true })
  page.setDefaultTimeout(15_000)
  await page.goto(`${url}#cards`)
  await setup(page)
  await page.getByRole('button', { name: style === 'unified' ? '新建统考版' : '新建月考版' }).click()
  const save = async (button, file) => {
    const [d] = await Promise.all([page.waitForEvent('download'), button.click()])
    await d.saveAs(`${work}/${file}`)
  }
  await page.getByRole('button', { name: '下载 PDF' }).click()
  await page.locator('input[name=copies]').fill(copies)
  await save(page.getByRole('button', { name: '锁定并下载' }), '答题卡.pdf')
  await save(page.getByRole('button', { name: '下载坐标模板' }), '坐标模板.json')
  await browser.close()
})().catch((e) => { console.error(e); process.exit(1) })
