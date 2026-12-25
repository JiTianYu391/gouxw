// 走真实页面：导入坐标模板 → 录答案 → 批量上传 → 复核 → 重拍提示，截图并与真值对照
// 用法: node tools/shoot_scan.cjs <页面地址> <工作目录> <截图目录>
const { chromium } = require('playwright')
const { setup } = require('./account.cjs')
const fs = require('node:fs')
const [url, work, out] = process.argv.slice(2)
const truth = JSON.parse(fs.readFileSync(`${work}/sim/truth.json`, 'utf8'))
const template = JSON.parse(fs.readFileSync(`${work}/坐标模板.json`, 'utf8'))
const files = (set) => fs.readdirSync(`${work}/sim/${set}`).sort().map((f) => `${work}/sim/${set}/${f}`)
const pad = (n) => String(n).padStart(4, '0')
const problems = []
const fail = (what) => problems.push(what)

/** 新的浏览器环境，相当于另一台设备：先导入坐标模板，再录答案 */
async function open(browser, options) {
  const context = await browser.newContext(options)
  const page = await context.newPage()
  page.setDefaultTimeout(20_000)
  page.on('pageerror', (e) => fail(`页面报错 ${e.message}`))
  page.on('console', (m) => m.type() === 'error' && fail(`控制台 ${m.text()}`))
  await page.goto(`${url}#cards`)
  await setup(page)
  await page.getByText('导入坐标模板').locator('input').setInputFiles(`${work}/坐标模板.json`)
  await page.getByText('只用于识别').waitFor()
  await page.getByRole('link', { name: '扫描识别' }).click()
  await page.locator('textarea[name=answers]').fill(truth.key)
  await page.locator('textarea[name=answers]').blur()
  await page.getByText('已录 30 / 30').waitFor()
  return page
}
async function upload(page, list, input = 'files') {
  const t0 = Date.now()
  await page.locator(`input[name=${input}]`).setInputFiles(list)
  await page.getByText('正在识别').waitFor()
  await page.getByText('正在识别').waitFor({ state: 'detached', timeout: 600_000 })
  return (Date.now() - t0) / list.length
}
/** 从页面的本机数据库取出识别结果 */
const stored = (page) => page.evaluate(() => new Promise((resolve, reject) => {
  const r = indexedDB.open('gouxw')
  r.onerror = () => reject(r.error)
  r.onsuccess = () => {
    const tx = r.result.transaction(['scans', 'failed'])
    const [a, b] = ['scans', 'failed'].map((n) => tx.objectStore(n).getAll())
    tx.oncomplete = () => (r.result.close(), resolve({
      scans: a.result.map(({ view, ...s }) => ({ ...s, bytes: view.data.length })),
      failed: b.result.map(({ source, ...f }) => f),
    }))
  }
}))

/** 逐项与真值比：明确的项目分为正确、转人工、读错；异常项目看有没有转人工 */
function compare(scans, pages) {
  const kinds = ['考号', '单选题', '打分条']
  const n = Object.fromEntries(kinds.map((k) => [k, { all: 0, ok: 0, review: 0, wrong: 0, odd: 0, caught: 0 }]))
  const errors = []
  const add = (kind, where, want, got) => {
    const c = n[kind]
    if (want === 'review') {
      c.odd++
      if (got === null) c.caught++
      else errors.push(`${where} 异常却判为 ${got}`)
      return
    }
    c.all++
    if (got === want) c.ok++
    else if (got === null) (c.review++, errors.push(`${where} 应为 ${want}，转人工`))
    else (c.wrong++, errors.push(`${where} 应为 ${want}，读成 ${got}`))
  }
  for (const s of scans) {
    const w = truth.sheets.find((x) => x.copy === s.copy)
    const file = Number(s.fileName.slice(0, 4))
    if (file !== s.copy || Number(s.fileName[5]) !== s.page) errors.push(`${s.fileName} 编号读成 ${s.copy}-${s.page}`)
    const where = `编号 ${pad(s.copy)}`
    if (s.page === 1) add('考号', `${where} 考号`, w.exam, s.reading.examNo.value)
    s.reading.objective.forEach((q, i) => add('单选题', `${where} 第 ${q.no} 题`, w.objective[i], q.value))
    s.reading.subjective.forEach((q) => add('打分条', `${where} 第 ${q.no} 题`, w.subjective[q.no - 31], q.score))
  }
  return { pages, read: scans.length, n, errors }
}

/** 表格里显示的分数与真值算出的分数一致 */
async function checkTable(page) {
  const rows = await page.locator('.table tbody tr').evaluateAll((trs) => trs.map((tr) => [...tr.cells].map((c) => c.textContent.trim())))
  let done = 0
  for (const r of rows) {
    const w = truth.sheets.find((x) => pad(x.copy) === r[0])
    const odd = [w.exam, ...w.objective, ...w.subjective].includes('review')
    const objective = w.objective.reduce((s, v, i) => s + (v === truth.key[i] ? 2 : 0), 0)
    if (odd ? r[7] !== '—' || r[8] === '完成' : r[8] === '完成' && r[7] !== String(objective + w.subjective.reduce((a, b) => a + b))) fail(`表格与真值不符：${r.join(' ')}`)
    if (!odd && r[8] === '完成') done++
  }
  return { rows: rows.length, done }
}

;(async () => {
  const browser = await chromium.launch()
  const desktop = { viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 2 }
  const shot = (page, name, options) => page.screenshot({ path: `${out}/${name}.jpg`, quality: 86, ...options })
  const todo = truth.sheets.filter((s) => s.odd)
  const of = (odd) => pad(todo.find((s) => s.odd === odd).copy)
  const report = {}

  const scanner = async () => {
    const page = await open(browser, desktop)
    await shot(page, '01-上传前')
    const started = page.getByText(/正在识别 [3-9] \//).waitFor().then(() => shot(page, '02-批量识别中'))
    const ms = await upload(page, files('scan'))
    await started
    await shot(page, '03-扫描件-结果列表')
    report.scan = { ...compare((await stored(page)).scans, files('scan').length), ms, table: await checkTable(page) }

    // 验收用例：第一份
    const first = pad(truth.sheets[0].copy)
    await page.getByRole('button', { name: `查看编号 ${first}` }).click()
    if (!(await page.getByText('总分 89').isVisible())) fail('验收用例总分不是 89')
    await page.waitForTimeout(300)
    await shot(page, '04-验收用例-总分89', { fullPage: true })
    await page.getByRole('button', { name: '返回列表' }).click()

    // 多涂：选定后不再待复核
    await page.getByRole('button', { name: `查看编号 ${of('double')}` }).click()
    await page.getByText('涂了多个').waitFor()
    await page.waitForTimeout(300)
    await shot(page, '05-复核-涂了多个')
    await page.locator('.choices button').first().click()
    await page.getByText('人工改过').waitFor()
    if (!(await page.getByText(/^总分 \d+$/).isVisible())) fail('复核后没有给出总分')
    await shot(page, '06-复核后给出总分')
    await page.getByRole('button', { name: '返回列表' }).click()
    await page.getByRole('button', { name: `查看编号 ${of('two-lines')}` }).click()
    await page.getByText('有多道红线').waitFor()
    await page.waitForTimeout(300)
    await shot(page, '07-复核-两道红线')
    await page.getByRole('button', { name: '返回列表' }).click()

    // 考号冲突：把第二份改成第一份的考号
    await page.getByRole('button', { name: `查看编号 ${pad(truth.sheets[1].copy)}` }).click()
    await page.locator('input[name=examNo]').fill(truth.sheets[0].exam)
    await page.getByRole('button', { name: '改为这个考号' }).click()
    await page.getByText('和另一份重复').waitFor()
    await page.waitForTimeout(300)
    await shot(page, '08-考号重复')
    await page.getByRole('button', { name: '撤销' }).click()
    await page.getByText('和另一份重复').waitFor({ state: 'detached' })
    await page.getByRole('button', { name: '返回列表' }).click()

    // 同一页传两次：PDF 里是第一份的正反面
    await upload(page, [`${work}/重复上传.pdf`])
    await page.getByText('第 1 页有 2 张').waitFor()
    await shot(page, '09-PDF重复上传-列表')
    await page.reload()
    await page.getByText('第 1 页有 2 张').waitFor()
    await page.context().close()
  }

  const phone = async () => {
    const page = await open(browser, desktop)
    const ms = await upload(page, files('photo'))
    await shot(page, '10-照片-结果列表')
    report.photo = { ...compare((await stored(page)).scans, files('photo').length), ms, table: await checkTable(page) }
    await page.getByRole('button', { name: `查看编号 ${pad(truth.sheets[0].copy)}` }).click()
    if (!(await page.getByText('总分 89').isVisible())) fail('照片版验收用例总分不是 89')
    await page.waitForTimeout(300)
    await shot(page, '11-照片-矫正去阴影后', { fullPage: true })
    await page.getByRole('button', { name: '返回列表' }).click()
    const before = (await stored(page)).scans.length
    await upload(page, files('bad'))
    const after = await stored(page)
    report.bad = { sent: files('bad').length, accepted: after.scans.slice(before).map((s) => s.fileName), reasons: after.failed.filter((f) => !/^\d/.test(f.fileName)).map((f) => `${f.fileName} ${f.failure}`) }
    if (after.scans.length !== before) fail(`有 ${after.scans.length - before} 张不合格照片被收下`)
    await shot(page, '12-不合格照片-提示原因', { fullPage: true })
    await page.context().close()
  }

  const camera = async () => {
    const page = await open(browser, { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true })
    const bad = files('bad')
    for (const [kind, name] of [['失焦', '13-手机-模糊要重拍'], ['缺角', '14-手机-缺角要重拍'], ['反光', '15-手机-反光要重拍']]) {
      await upload(page, [bad.find((f) => f.includes(kind))], 'camera')
      await page.getByText('请重拍').waitFor()
      await page.locator('.shot').scrollIntoViewIfNeeded()
      await shot(page, name)
    }
    await upload(page, [files('photo')[0]], 'camera')
    await page.getByText('拍好了').waitFor()
    await page.locator('.shot').scrollIntoViewIfNeeded()
    await shot(page, '16-手机-拍好了')
    if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) fail('手机页面出现横向滚动')
    await page.context().close()
  }

  await Promise.all([scanner(), phone(), camera()])
  await browser.close()
  fs.writeFileSync(`${work}/report.json`, JSON.stringify({ sheets: truth.sheets.length, ...report, problems }, null, 1))

  const rate = (c) => `${c.ok} / ${c.all}（${((c.ok / c.all) * 100).toFixed(2)}%）`
  const [a, b] = [report.scan, report.photo]
  const row = (name, f) => `| ${name} | ${f(a)} | ${f(b)} |`
  const table = [
    '| 项目 | 扫描件 | 手机照片 |', '|---|---:|---:|',
    row('收下并识别的页数', (r) => `${r.read} / ${r.pages}`),
    ...['考号', '单选题', '打分条'].flatMap((k) => [row(`${k}自动读对`, (r) => rate(r.n[k])), row(`${k}转人工`, (r) => r.n[k].review), row(`${k}读错`, (r) => r.n[k].wrong)]),
    row('异常项（漏涂、多涂等）转人工', (r) => { const s = Object.values(r.n); return `${s.reduce((x, c) => x + c.caught, 0)} / ${s.reduce((x, c) => x + c.odd, 0)}` }),
    row('每页耗时', (r) => `${(r.ms / 1000).toFixed(1)} 秒`),
  ].join('\n')
  fs.writeFileSync(`${out}/准确率对照表.md`, table + '\n')
  console.log(table)
  console.log('扫描件异常', a.errors, '\n照片异常', b.errors, '\n不合格照片', report.bad, '\n表格', a.table, b.table, '\n问题', problems)
  if (problems.length) process.exit(1)
})().catch((e) => { console.error(e, problems); process.exit(1) })
