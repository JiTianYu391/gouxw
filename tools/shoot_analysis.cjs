// 阶段⑤：用阶段④全流程留下的备份恢复出同一批数据，打开真实的“分析”页截图、导出 Excel，并把页面上的表格存下来供另一个程序复算
// 用法: node tools/shoot_analysis.cjs <页面地址> <check_exam.sh 的工作目录> <截图目录>
const { chromium, devices } = require('playwright')
const fs = require('node:fs')
const { PASSWORD, login, logout } = require('./account.cjs')
const [url, work, out] = process.argv.slice(2)
const problems = []
const done = []
const check = (ok, what) => (ok ? done.push(what) : (problems.push(what), console.log('不符：', what)))
const shot = async (page, name, options = {}) => {
  await page.evaluate(() => scrollTo(0, 0))
  await page.waitForTimeout(200)
  await page.screenshot({ path: `${out}/${name}.jpg`, quality: 86, ...options })
}
const table = (page, n = 0) => page.locator('.results .table').nth(n).locator('tbody tr').evaluateAll((trs) => trs.map((tr) => [...tr.cells].map((c) => c.innerText.trim())))
const view = (page, name) => page.locator('.views').getByRole('button', { name }).click()
const save = async (page, file) => {
  const [d] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: '导出 Excel' }).click()])
  await d.saveAs(`${work}/${file}`)
  return d.suggestedFilename()
}
async function open(browser, options) {
  const page = await (await browser.newContext({ acceptDownloads: true, ...options })).newPage()
  page.setDefaultTimeout(20_000)
  page.on('pageerror', (e) => check(false, `页面报错 ${e.message}`))
  page.on('console', (m) => m.type() === 'error' && check(false, `控制台 ${m.text()}`))
  await page.goto(url)
  await page.getByRole('button', { name: '我有备份文件，从备份恢复' }).click()
  await page.locator('input[name=backup]').setInputFiles(`${work}/备份.gxbak`)
  await page.locator('input[name=backupUser]').fill('王老师')
  await page.locator('input[name=backupSecret]').fill(PASSWORD)
  page.once('dialog', (d) => d.accept())
  await page.getByRole('button', { name: '恢复', exact: true }).click()
  await page.getByRole('heading', { name: '登录' }).waitFor({ timeout: 60_000 })
  return page
}
const enter = async (page, name) => {
  await login(page, name)
  await page.getByRole('navigation', { name: '功能' }).getByRole('link', { name: '分析', exact: true }).click()
  await page.locator('.tiles').waitFor()
}
/** 直接改浏览器里的数据，造出流程里没有的情形 */
const edit = (page, store, body) => page.evaluate(([name, code]) => new Promise((resolve) => {
  const r = indexedDB.open('gouxw')
  r.onsuccess = () => {
    const tx = r.result.transaction(name, 'readwrite')
    const s = tx.objectStore(name)
    s.getAll().onsuccess = (e) => new Function('all', 's', code)(e.target.result, s)
    tx.oncomplete = () => (r.result.close(), resolve())
  }
}), [store, body])

async function desktop(browser) {
  const page = await open(browser, { viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 2 })
  await login(page, '李老师')
  await page.getByRole('button', { name: '退出' }).waitFor()
  await page.evaluate(() => (location.hash = 'analysis'))
  check(!(await page.getByRole('link', { name: '分析', exact: true }).count()) && !(await page.locator('.tiles').count()), '出卷人看不到成绩分析，直接输地址也进不去')
  await logout(page)
  const who = JSON.parse(fs.readFileSync(`${work}/查分.json`, 'utf8'))
  await login(page, who.examNo)
  await page.locator('img.mine').waitFor()
  check(!(await page.locator('.tiles').count()) && !(await page.getByText('及格率').count()), '考生直接打开 #analysis 仍是自己的成绩')
  await logout(page)

  await enter(page, '赵老师')
  const read = async () => {
    const o = { tiles: await page.locator('.tiles > div').evaluateAll((l) => l.map((d) => d.innerText.trim().split(/\n+/))), scope: await page.locator('.scope').innerText(), bands: await table(page, 0) }
    o.columns = await page.locator('.column').evaluateAll((l) => l.map((c) => [c.getAttribute('aria-label'), c.querySelector('i').offsetHeight]))
    return o
  }
  const got = { all: await read() }
  got.all.departments = await table(page, 1)
  await shot(page, '01-概况', { fullPage: true })
  await page.locator('.column').nth(7).hover()
  await page.locator('.tip').waitFor()
  await page.locator('.card').screenshot({ path: `${out}/02-分数段-指向一柱.jpg`, quality: 90 })
  await view(page, '成绩排名')
  got.ranking = await table(page)
  await shot(page, '03-成绩排名', { fullPage: true })
  await view(page, '每题得分率')
  got.questions = await table(page)
  await shot(page, '04-每题得分率', { fullPage: true })
  await page.getByRole('button', { name: '得分率从低到高' }).click()
  got.sorted = (await table(page)).map((r) => r[0])
  await shot(page, '05-每题得分率-从低到高')
  await view(page, '错题报告')
  got.lost = await page.locator('article.wrong').evaluateAll((l) => l.map((a) => [a.querySelector('h3').firstChild.textContent.trim(), [...a.querySelectorAll('dl > div')].map((d) => [d.children[0].textContent, d.children[1].textContent])]))
  await shot(page, '06-错题报告-按题')
  await shot(page, '06-错题报告-按题-整页', { fullPage: true })
  await page.getByRole('button', { name: '按人' }).click()
  await page.locator('details.wrong').first().locator('summary').click()
  await shot(page, '07-错题报告-按人')
  got.file = await save(page, '成绩分析.xlsx')

  await page.locator('select[name=department]').selectOption('软件部')
  await view(page, '概况')
  got.software = await read()
  await shot(page, '08-只看一个部门')
  await view(page, '成绩排名')
  got.softwareRanking = await table(page)
  got.softwareFile = await save(page, '成绩分析-软件部.xlsx')
  await page.locator('select[name=department]').selectOption('')

  const input = page.locator('input[name=pass]')
  await input.fill('70')
  await input.press('Enter')
  await page.getByText('70 分及格').waitFor()
  await page.reload()
  await page.getByText('70 分及格').waitFor()
  got.pass70 = await read()
  await shot(page, '09-及格线改为70')
  for (const bad of ['0', '101', '']) {
    await input.fill(bad)
    await input.press('Tab')
    check((await input.inputValue()) === '70', `及格线填“${bad}”时不接受`)
  }
  fs.writeFileSync(`${work}/页面.json`, JSON.stringify(got, null, 1))

  // 有一份还没评完：不计入，并提醒
  await edit(page, 'marks', 's.delete(all.find((m) => m.copy === 2).id)')
  await page.reload()
  await page.getByText('还有 1 份没有完成').waitFor()
  check((await page.locator('.scope').innerText()).includes('计入 20 人'), '没评完的不计入，并提醒')
  await shot(page, '10-有一份没评完')
  // 单独新建的答题卡：没有考试、没有原题
  await edit(page, 'cards', 's.put({ ...all[0], examId: null })')
  await page.reload()
  await page.locator('.tiles').waitFor()
  await view(page, '每题得分率')
  await shot(page, '11-没有试卷的答题卡-每题得分率')
  await view(page, '错题报告')
  await page.locator('article.wrong').first().waitFor()
  await shot(page, '12-没有试卷的答题卡-错题')
  await edit(page, 'marks', 's.clear()')
  await page.reload()
  await page.getByText('还没有出总分的答卷').waitFor()
  check(await page.getByRole('button', { name: '导出 Excel' }).isDisabled(), '一份都没出总分时说明原因，不显示空图')
}
async function phone(browser) {
  const page = await open(browser, devices['iPhone 13'])
  await enter(page, '王老师')
  for (const [i, name] of ['概况', '成绩排名', '每题得分率', '错题报告'].entries()) {
    await page.locator('.views').getByRole('button', { name }).tap()
    await page.mouse.move(0, 0)
    await page.waitForTimeout(150)
    check(!(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)), `手机上“${name}”没有横向溢出`)
    // 最要紧的一列不用横着滑就看得到
    const key = { 成绩排名: '总分', 每题得分率: '得分率' }[name]
    if (key) check(await page.locator('.results th').getByText(key, { exact: true }).evaluate((th) => th.nextElementSibling.getBoundingClientRect().left <= innerWidth), `手机上不用横着滑就看得到“${key}”`)
    await page.evaluate(() => scrollTo(0, document.querySelector('.views').getBoundingClientRect().top + scrollY - 10))
    await page.waitForTimeout(150)
    await page.screenshot({ path: `${out}/2${i}-手机-${name}.jpg`, quality: 86 })
  }
}
;(async () => {
  fs.mkdirSync(out, { recursive: true })
  const browser = await chromium.launch()
  const results = await Promise.allSettled([desktop(browser), phone(browser)])
  for (const r of results) if (r.status === 'rejected') check(false, String(r.reason).slice(0, 600))
  await browser.close()
  console.log(`页面核对通过 ${done.length} 项\n${done.map((d) => `  √ ${d}`).join('\n')}\n问题`, problems)
  if (problems.length) process.exit(1)
})()
