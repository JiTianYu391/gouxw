// 真实页面：新建统考版 → 截图、下载空白卡 → 在表单里搭出与统考样张相同的题目结构 → 下载对照用的卡
// 用法: node tools/shoot_unified.cjs <页面地址> <截图目录> <工作目录>
const { chromium } = require('playwright')
const { setup } = require('./account.cjs')
const [url, out, work] = process.argv.slice(2)

const OBJECTIVE = [['一、听力理解', 15, 1, 3, 3], ['二、单项填空', 10, 1, 4, 2], ['三、完形填空', 10, 1, 4, 2], ['四、阅读理解', 10, 2, 4, 5], ['', 5, 1, 2, 5], ['', 5, 1, 6, 5], ['五、补全对话', 5, 1, 7, 5]]
const WRITTEN = [['六、完成句子', 'blank', 2, 5, 3], ['七、综合填空', 'blank', 1, 10, 5], ['八、书面表达', 'essay', 15, 139]]

;(async () => {
  const browser = await chromium.launch()
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 2, acceptDownloads: true })
  page.setDefaultTimeout(15_000)
  const problems = []
  page.on('pageerror', (e) => problems.push(e.message))
  page.on('console', (m) => m.type() === 'error' && problems.push(m.text()))
  const save = async (trigger, file) => {
    const [d] = await Promise.all([page.waitForEvent('download'), trigger.click()])
    await d.saveAs(file)
  }
  const pdf = async (file) => {
    await page.getByRole('button', { name: '下载 PDF' }).click()
    await page.locator('input[name=copies]').fill('1')
    await save(page.getByRole('dialog').getByRole('button', { name: /下载$/ }), file)
    await page.getByText('结构已锁定').waitFor()
  }
  await page.goto(`${url}#cards`)
  await setup(page)
  await page.getByRole('button', { name: '新建统考版' }).click()
  await page.getByText('A4 正反面，满分 100 分').waitFor()
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${out}/30-统考版-新建页面.jpg`, quality: 86 })
  await pdf(`${out}/统考版-空白答题卡.pdf`)
  await save(page.getByRole('button', { name: '下载坐标模板' }), `${out}/统考版-坐标模板.json`)

  await page.getByRole('button', { name: '新建统考版' }).click()
  await page.locator('input[name=title]:enabled').fill('英语学科答题卡')
  await page.locator('input[name=examNoDigits]').fill('8')
  const sections = page.locator('.form section')
  for (const [i, n] of [[1, OBJECTIVE.length], [2, WRITTEN.length]]) {
    const section = sections.nth(i)
    while (await section.locator('.block').count()) await section.locator('.block').first().getByRole('button', { name: '删除' }).click()
    for (let k = 0; k < n; k++) await section.getByRole('button', { name: i === 1 ? '添加单选' : WRITTEN[k][1] === 'blank' ? '添加填空' : '添加作文' }).click()
  }
  const fill = async (block, title, values) => {
    await block.locator('input').first().fill(title)
    for (const [i, v] of values.entries()) await block.locator('.row input').nth(i).fill(String(v))
  }
  for (const [i, [title, ...v]] of OBJECTIVE.entries()) await fill(sections.nth(1).locator('.block').nth(i), title, v)
  for (const [i, [title, , ...v]] of WRITTEN.entries()) await fill(sections.nth(2).locator('.block').nth(i), title, v)
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${out}/31-统考版-按样张的题目搭出来.jpg`, quality: 86 })
  await pdf(`${work}/对照用-统考.pdf`)
  await browser.close()
  console.log('页面问题', problems)
  if (problems.length) process.exit(1)
})().catch((e) => { console.error(e); process.exit(1) })
