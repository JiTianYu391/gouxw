// 打开真实页面，截图并走完“下载 PDF / 坐标模板 → 锁定 → 复制为新卡”
// 用法: node tools/shoot_sheet.cjs <页面地址> <输出目录>
const { chromium } = require('playwright')
const [url, out] = process.argv.slice(2)

;(async () => {
  const browser = await chromium.launch()
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 2, acceptDownloads: true })
  page.setDefaultTimeout(10_000)
  const problems = []
  page.on('pageerror', (e) => problems.push(e.message))
  page.on('console', (m) => m.type() === 'error' && problems.push(m.text()))
  await page.goto(url)
  await page.getByRole('img', { name: '答题卡预览' }).waitFor()
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: `${out}/01-页面-草稿.png` })

  // 首次下载会先弹出锁定确认
  const save = async (button, file, first, shot) => {
    let trigger = page.getByRole('button', { name: button })
    if (first) {
      await trigger.click()
      trigger = page.getByRole('button', { name: '锁定并下载' })
      await trigger.waitFor()
      if (shot) await page.screenshot({ path: `${out}/${shot}` })
    }
    const [download] = await Promise.all([page.waitForEvent('download'), trigger.click()])
    await download.saveAs(`${out}/${file}`)
  }
  await save('下载 PDF', '空白答题卡.pdf', true, '02-页面-锁定确认.png')
  await page.getByText('结构已锁定').waitFor()
  await save('下载坐标模板', '坐标模板.json')
  await page.screenshot({ path: `${out}/03-页面-已锁定.png` })

  const disabled = await page.locator('input[name=title]').isDisabled()
  await page.reload()
  await page.getByText('结构已锁定').waitFor()
  await page.getByRole('button', { name: '复制为新卡' }).click()
  await page.locator('input[name=title]:enabled').waitFor()
  const cards = await page.locator('nav li').count()
  // 样张是 8 位考号，用复制出的这张卡改成 8 位，专供与样张比对
  await page.locator('input[name=examNoDigits]').fill('8')
  await save('下载 PDF', 'private/对照用-8位考号.pdf', true)
  await page.getByRole('button', { name: '复制为新卡' }).click()
  await page.locator('input[name=examNoDigits]:enabled').fill('4')

  // 默认关闭的开关打开后，看有无重叠
  await page.locator('input[name=showNotice]').check()
  await page.locator('input[name=showExample]').check()
  await page.getByRole('img', { name: '答题卡预览' }).screenshot({ path: `${out}/04-开关打开-注意事项和填涂示例.png` })
  console.log(JSON.stringify({ lockedInputsDisabled: disabled, lockSurvivesReload: true, cardsAfterCopy: cards, problems }))
  await browser.close()
  if (!disabled || cards !== 2 || problems.length) process.exit(1)
})().catch((e) => { console.error(e); process.exit(1) })
