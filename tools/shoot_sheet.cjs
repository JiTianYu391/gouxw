// 打开真实页面，截图并走完“下载 PDF → 锁定 → 再次下载接着编号 → 坐标模板 → 复制为新卡”
// 用法: node tools/shoot_sheet.cjs <页面地址> <输出目录> <大文件输出目录>
const { chromium } = require('playwright')
const { setup } = require('./account.cjs')
const [url, out, work] = process.argv.slice(2)

;(async () => {
  const browser = await chromium.launch()
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 2, acceptDownloads: true })
  page.setDefaultTimeout(15_000)
  const problems = []
  page.on('pageerror', (e) => problems.push(e.message))
  page.on('console', (m) => m.type() === 'error' && problems.push(m.text()))
  const preview = page.getByRole('img', { name: '答题卡预览 第1页' })
  await page.goto(`${url}#cards`)
  await setup(page)
  await page.getByRole('button', { name: '新建月考版' }).click()
  await preview.waitFor()
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: `${out}/01-页面-草稿.png` })

  const names = []
  const save = async (trigger, file) => {
    const [download] = await Promise.all([page.waitForEvent('download'), trigger.click()])
    names.push(download.suggestedFilename())
    await download.saveAs(file)
  }
  const pdf = async (copies, file, shot) => {
    await page.getByRole('button', { name: '下载 PDF' }).click()
    await page.locator('input[name=copies]').fill(String(copies))
    if (shot) await page.screenshot({ path: `${out}/${shot}` })
    await save(page.getByRole('dialog').getByRole('button', { name: /下载$/ }), file)
  }
  await pdf(1, `${out}/空白答题卡.pdf`)
  await page.getByText('结构已锁定').waitFor()
  await pdf(20, `${work}/20份.pdf`, '02-页面-选择份数.png')
  await save(page.getByRole('button', { name: '下载坐标模板' }), `${out}/坐标模板.json`)
  await page.screenshot({ path: `${out}/03-页面-已锁定.png` })

  const disabled = await page.locator('input[name=title]').isDisabled()
  await page.reload()
  await page.getByText('结构已锁定').waitFor()
  const issued = await page.getByText('已印 21 份').count()
  await page.getByRole('button', { name: '复制为新卡' }).click()
  await page.locator('input[name=title]:enabled').waitFor()
  const cards = await page.locator('nav.side li').count()
  // 样张是 8 位考号，用复制出的这张卡改成 8 位，专供与样张比对
  await page.locator('input[name=examNoDigits]').fill('8')
  await pdf(1, `${work}/对照用-8位考号.pdf`)
  await page.getByRole('button', { name: '复制为新卡' }).click()
  await page.locator('input[name=examNoDigits]:enabled').fill('4')

  // 默认关闭的开关打开后，看有无重叠
  await page.locator('input[name=showNotice]').check()
  await page.locator('input[name=showExample]').check()
  await preview.screenshot({ path: `${out}/04-开关打开-注意事项和填涂示例.png` })
  console.log(JSON.stringify({ names, lockedInputsDisabled: disabled, issuedSurvivesReload: issued === 1, cardsAfterCopy: cards, problems }))
  await browser.close()
  if (!disabled || cards !== 2 || issued !== 1 || problems.length) process.exit(1)
})().catch((e) => { console.error(e); process.exit(1) })
