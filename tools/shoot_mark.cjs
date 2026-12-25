// 走真实页面：识别 → 双评和仲裁 → 结果图 → 改分和日志，截图并与真值对照
// 用法: node tools/shoot_mark.cjs <页面地址> <月考版工作目录> <统考版工作目录> <截图目录>
const { chromium, devices } = require('playwright')
const { addStaff, firstLogin, login, logout, setup } = require('./account.cjs')
const fs = require('node:fs')
const [url, monthly, unified, out] = process.argv.slice(2)
const problems = []
const fail = (what) => (problems.push(what), console.log('不符：', what))
const pad = (n) => String(n).padStart(4, '0')
const PARTIAL_HALF = (full) => Math.floor((full / 2) * 2) / 2

const load = (work) => {
  const truth = JSON.parse(fs.readFileSync(`${work}/sim/truth.json`, 'utf8'))
  const template = JSON.parse(fs.readFileSync(`${work}/坐标模板.json`, 'utf8'))
  /** 用真值另算一遍选择题得分，不借用页面的程序 */
  const objective = (s) => template.objective.reduce((sum, q, i) => {
    const [a, v] = [truth.answers[i], s.objective[i]]
    if (v === a) return sum + q.score
    const subset = q.type === 'multiple' && v && [...v].every((c) => a.includes(c))
    return sum + (subset ? PARTIAL_HALF(q.score) : 0)
  }, 0)
  return { work, truth, template, objective, files: (set) => fs.readdirSync(`${work}/sim/${set}`).sort().map((f) => `${work}/sim/${set}/${f}`) }
}
const clean = (s) => !s.odd

/** 建好管理员王老师，others 为另外要建的阅卷人 */
async function open(browser, d, device = { viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 2 }, others = []) {
  const context = await browser.newContext({ ...device, acceptDownloads: true })
  const page = await context.newPage()
  page.setDefaultTimeout(15_000)
  page.on('pageerror', (e) => fail(`页面报错 ${e.message}`))
  page.on('console', (m) => m.type() === 'error' && fail(`控制台 ${m.text()}`))
  await page.goto(`${url}#cards`)
  await setup(page)
  for (const name of others) await addStaff(page, name, ['阅卷人'])
  await page.evaluate(() => (location.hash = 'cards'))
  await page.getByText('导入坐标模板').locator('input').setInputFiles(`${d.work}/坐标模板.json`)
  await page.getByText('只用于识别').waitFor()
  await page.getByRole('link', { name: '扫描识别' }).click()
  const box = page.locator('textarea[name=answers]')
  await box.fill(d.truth.key)
  await box.blur()
  await page.getByText(`已录 ${d.truth.answers.length} / ${d.truth.answers.length}`).waitFor()
  return page
}
async function upload(page, list) {
  await page.locator('input[name=files]').setInputFiles(list)
  await page.getByText('正在识别').waitFor()
  await page.getByText('正在识别').waitFor({ state: 'detached', timeout: 600_000 })
}
const shot = async (page, name, options = {}) => {
  // 左栏是固定的，整页截图前要先回到顶部，否则会错位
  if (options.fullPage) await page.evaluate(() => scrollTo(0, 0))
  await page.waitForTimeout(250)
  await page.screenshot({ path: `${out}/${name}.jpg`, quality: 86, ...options })
}
const go = (page, name) => page.getByRole('navigation', { name: '功能' }).getByRole('link', { name }).click()
/** 换一个人登录。first 表示第一次登录，要先改密码 */
const as = async (page, name, first = false) => {
  await logout(page)
  await (first ? firstLogin(page, name) : login(page, name))
  await page.getByText(`${name}（`).waitFor()
}
const rows = (page) => page.locator('.table tbody tr').evaluateAll((trs) => trs.map((tr) => [...tr.cells].map((c) => c.textContent.trim())))
const pick = (page, copy) => page.getByRole('button', { name: `编号 ${pad(copy)}` }).click()
async function download(page, button, file) {
  const [d] = await Promise.all([page.waitForEvent('download', { timeout: 120_000 }), page.getByRole('button', { name: button }).click()])
  await d.saveAs(file)
  return d.suggestedFilename()
}
const stored = (page, store) => page.evaluate((name) => new Promise((resolve, reject) => {
  const r = indexedDB.open('gouxw')
  r.onerror = () => reject(r.error)
  r.onsuccess = () => {
    const q = r.result.transaction(name).objectStore(name).getAll()
    q.onsuccess = () => (r.result.close(), resolve(q.result.map(({ view, source, ...v }) => v)))
  }
}), store)

/** 逐项与真值比：读对、转人工、读错；异常项看有没有转人工或认出缺考 */
function count(d, scans) {
  const n = { pages: scans.length, exam: [0, 0], choice: [0, 0], many: [0, 0], review: 0, bad: 0, odd: [0, 0], wrong: [] }
  for (const s of scans.filter((x) => x.page === 1)) {
    const w = d.truth.sheets.find((x) => x.copy === s.copy)
    const check = (kind, want, got, where) => {
      if (want === 'review') return void (n.odd[1]++, got === null ? n.odd[0]++ : n.wrong.push(`${where} 应转人工，却判为 ${got}`))
      n[kind][1]++
      if (got === want) n[kind][0]++
      else if (got === null) n.review++, n.wrong.push(`${where} 应为 ${want}，转人工`)
      else n.bad++, n.wrong.push(`${where} 应为 ${want}，读成 ${got}`)
    }
    check('exam', w.exam, s.reading.examNo.value, `编号 ${s.copy} 考号`)
    if (w.odd === 'absent' || w.odd === 'absent-answered') (n.odd[1]++, s.reading.absent === true ? n.odd[0]++ : n.wrong.push(`编号 ${s.copy} 缺考标记读成 ${s.reading.absent}`))
    else if (s.reading.absent !== false) n.wrong.push(`编号 ${s.copy} 误判缺考标记 ${s.reading.absent}`)
    w.objective.forEach((v, i) => check(d.template.objective[i].type === 'multiple' ? 'many' : 'choice', v, s.reading.objective[i].value, `编号 ${s.copy} 第 ${i + 1} 题`))
  }
  return n
}

async function runMonthly(browser) {
  const d = load(monthly)
  const page = await open(browser, d)
  await upload(page, d.files('scan'))
  await go(page, '结果')
  await page.getByRole('heading', { name: '考号 0826' }).waitFor()
  if (!(await page.getByText('总分 89 / 100').isVisible())) fail('验收用例总分不是 89')
  await shot(page, '01-月考版-结果图-总分89', { fullPage: true })
  const name = await download(page, '下载结果图', `${out}/02-月考版-结果图-下载的原图.jpg`)
  if (name !== '实习考试阶段练习一_0826_结果图.jpg') fail(`结果图文件名 ${name}`)

  // 改完有日志，撤销后恢复
  await page.getByRole('button', { name: '改分' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: '6', exact: true }).click()
  await dialog.locator('input[name=reason]').fill('第二步推导正确，补 2 分')
  await shot(page, '03-改分')
  await dialog.getByRole('button', { name: '保存' }).click()
  await page.getByText('总分 91 / 100').waitFor()
  await shot(page, '04-改分后-总分和日志', { fullPage: true })
  await page.getByRole('button', { name: '撤销' }).click()
  await page.getByText('总分 89 / 100').waitFor()

  const ok = d.truth.sheets.filter(clean)
  for (const s of ok) {
    await pick(page, s.copy)
    const want = d.objective(s) + s.subjective.reduce((a, b) => a + b, 0)
    if (!(await page.getByText(`总分 ${want} / 100`).isVisible())) fail(`月考版编号 ${pad(s.copy)} 总分应为 ${want}`)
  }
  // 满分、零分各找一份，看勾和叉
  const zero = ok.find((s) => s.subjective.includes(0) && s.subjective.some((v, i) => v === d.template.subjective[i].score))
  if (zero) await pick(page, zero.copy).then(() => shot(page, '05-月考版-满分勾和零分叉', { fullPage: true }))
  await download(page, '下载全部结果图', `${monthly}/全部结果图.pdf`)
  await go(page, '阅卷')
  await page.locator('input[name=online]').check()
  await page.getByRole('heading', { name: '第 31 题' }).waitFor()
  await shot(page, '06-月考版也可以在屏幕上阅')
  await page.context().close()
  return ok.length
}

async function runUnified(browser) {
  const d = load(unified)
  const page = await open(browser, d, undefined, ['李老师', '赵老师'])
  await shot(page, '10-统考版-录答案')
  await upload(page, d.files('scan'))
  await shot(page, '11-统考版-识别结果')
  const by = (odd) => d.truth.sheets.find((s) => s.odd === odd)

  const scan = count(d, await stored(page, 'scans'))

  // 复核：先把识别上的问题处理完
  const look = async (odd, name) => {
    const s = by(odd)
    if (!s) return
    await page.getByRole('button', { name: `查看编号 ${pad(s.copy)}` }).click()
    await page.waitForTimeout(250)
    await shot(page, name)
    await page.getByRole('button', { name: '返回列表' }).click()
  }
  await look('faint', '12-统考版-多选淡痕要复核')
  await look('absent-answered', '13-统考版-缺考标记和作答并存')
  if (by('absent')) {
    const row = (await rows(page)).find((r) => r[0] === pad(by('absent').copy))
    if (row.at(-2) !== '缺考') fail(`缺考的状态为 ${row.at(-2)}`)
  }

  await go(page, '阅卷')
  await page.locator('input[name=double]').check()
  const tasks = [...new Set(d.template.subjective.map((q) => q.task))].map((task) => d.template.subjective.flatMap((q, i) => (q.task === task ? [{ ...q, i }] : [])))
  const sheets = d.truth.sheets.filter((s) => s.odd !== 'absent')
  const label = (k) => (k.length > 1 ? `第 ${k[0].no}–${k.at(-1).no} 题` : `第 ${k[0].no} 题`)
  /** 二评故意偏离的地方：写作第 1 份差 5 分要仲裁，简答第 2 份差 1 分取平均 */
  const shift = (role, k, n) => (role !== 2 ? 0 : k[0].kind === 'essay' && n === 0 ? -5 : k[0].no === 51 && n === 1 ? (sheets[1].subjective[k[0].i] > 0 ? -1 : 1) : 0)
  const mark = async (role) => {
    for (const k of tasks) {
      await page.locator('.tasks .item').filter({ hasText: label(k) }).click()
      for (let n = 0; n < sheets.length; n++) {
        await page.getByText(`还有 ${sheets.length - n} 份`).waitFor()
        const pads = page.locator('.pad input[type=number]')
        for (const [j, q] of k.entries()) await pads.nth(j).fill(String(sheets[n].subjective[q.i] + shift(role, k, n)))
        if (n === 0 && role === 1 && k.length > 1) await shot(page, '14-阅卷-填空题逐空给分')
        if (n === 0 && role === 1 && k[0].kind === 'essay') await shot(page, '15-阅卷-写作')
        await pads.last().press('Enter')
      }
      await page.getByText('这一题你能评的都评完了').waitFor()
    }
  }
  await mark(1)
  await shot(page, '16-一评完成-等二评')
  await as(page, '李老师', true)
  await mark(2)
  await as(page, '赵老师', true)
  await page.getByText('两人评分相差较大').waitFor()
  await shot(page, '17-仲裁')
  const essay = tasks.at(-1)[0]
  await page.locator('.pad input[type=number]').fill(String(sheets[0].subjective[essay.i]))
  await page.locator('.pad input[type=number]').press('Enter')
  await page.getByText('这一题你能评的都评完了').waitFor()
  // 评过的可以回头改，要写原因
  await as(page, '王老师')
  await page.locator('.tasks .item').last().click()
  await page.getByRole('button', { name: /上一份/ }).click()
  const last = page.locator('.pad input[type=number]')
  const old = Number(await last.inputValue())
  await last.fill(String(old === 0 ? 1 : old - 1))
  await page.locator('input[name=reason]').fill('重看一遍，调整 1 分')
  await shot(page, '18-改自己评过的一份')
  await page.getByRole('button', { name: '取消' }).click()
  await page.getByRole('button', { name: /改分日志/ }).click()
  await shot(page, '19-改分日志')
  const logs = await stored(page, 'logs')
  const marks = tasks.length * sheets.length * 2 + 1
  if (logs.filter((l) => /评|仲裁/.test(l.item)).length !== marks) fail(`评分日志 ${logs.length} 条，应有 ${marks} 条`)

  await go(page, '结果')
  const total = async (s) => {
    const n = sheets.indexOf(s)
    // 取平均的那一份差 1 分，平均后差 0.5
    const half = tasks.flatMap((k) => (k[0].no === 51 ? [shift(2, k, n) / 2] : [])).reduce((a, b) => a + b, 0)
    return d.objective(s) + s.subjective.reduce((a, b) => a + b, 0) + half
  }
  let checked = 0
  for (const s of sheets.filter((x) => clean(x) || x === sheets[0])) {
    await pick(page, s.copy)
    const want = await total(s)
    if (!(await page.getByText(`总分 ${want} / 100`).isVisible())) fail(`统考版编号 ${pad(s.copy)} 总分应为 ${want}，页面为 ${await page.locator('.results .bar span').first().textContent()}`)
    checked++
  }
  await pick(page, sheets[0].copy)
  await shot(page, '20-统考版-结果图', { fullPage: true })
  await download(page, '下载结果图', `${out}/21-统考版-结果图-下载的原图.jpg`)
  await pick(page, sheets[1].copy)
  await shot(page, '22-统考版-平均分带半分', { fullPage: true })
  if (by('absent')) await pick(page, by('absent').copy).then(() => shot(page, '23-缺考'))
  await page.reload()
  await page.getByRole('heading', { name: /考号/ }).waitFor()
  await page.context().close()
  return { scan, checked }
}

async function runPhotos(browser) {
  const d = load(unified)
  const page = await open(browser, d)
  await upload(page, d.files('photo'))
  const n = count(d, await stored(page, 'scans'))
  await page.context().close()
  return n
}

/** 手机上阅一份、看结果图：没有横向溢出，评完一题能直接接着评下一题 */
async function runPhone(browser) {
  const d = load(unified)
  const page = await open(browser, d, devices['iPhone 13'])
  const [s] = d.truth.sheets
  await upload(page, d.files('photo').filter((f) => f.includes(`/${pad(s.copy)}-`)))
  const fits = async (name) => (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) && fail(`手机上“${name}”页横向溢出`)
  await go(page, '阅卷')
  await page.getByRole('heading', { name: '第 46–50 题' }).waitFor()
  await shot(page, '50-手机-阅卷', { fullPage: true })
  await fits('阅卷')
  const tasks = [...new Set(d.template.subjective.map((q) => q.task))]
  for (const [n, task] of tasks.entries()) {
    if (n) await page.getByRole('button', { name: /^接着评/ }).click()
    const pads = page.locator('.pad input[type=number]')
    const scores = d.template.subjective.flatMap((q, i) => (q.task === task ? [s.subjective[i]] : []))
    for (const [j, v] of scores.entries()) await pads.nth(j).fill(String(v))
    await pads.last().press('Enter')
    await page.getByText('这一题你能评的都评完了').waitFor()
  }
  await go(page, '结果')
  const want = d.objective(s) + s.subjective.reduce((a, b) => a + b, 0)
  if (!(await page.getByText(`总分 ${want} / 100`).waitFor().then(() => true, () => false))) fail(`手机上总分应为 ${want}`)
  await shot(page, '51-手机-结果图', { fullPage: true })
  await fits('结果')
  await page.context().close()
}

/** 识别到一半切去阅卷：识别不中断，正在打的字、正在评的那份都不受影响 */
async function runSwitch(browser) {
  const d = load(unified)
  const page = await open(browser, d)
  const files = (copies) => d.files('scan').filter((f) => copies.some((c) => f.includes(`/${pad(c)}-`)))
  await upload(page, files([3, 4]))
  await page.locator('input[name=files]').setInputFiles(files([1, 2]))
  await go(page, '阅卷')
  await page.locator('.working').waitFor()
  await page.getByText('一评，还有 2 份').waitFor()
  const pads = page.locator('.pad input[type=number]')
  await pads.nth(0).fill('')
  await pads.nth(0).pressSequentially('1.5', { delay: 50 })
  await shot(page, '52-识别到一半切去阅卷')
  await page.locator('.working').waitFor({ state: 'detached', timeout: 60_000 })
  await page.getByText('一评，还有 4 份').waitFor()
  if ((await pads.nth(0).inputValue()) !== '1.5') fail('新答卷到了，已输入的分数被清空')
  for (const j of [1, 2, 3, 4]) await pads.nth(j).fill('0')
  await pads.nth(4).press('Enter')
  await page.getByText('一评，还有 3 份').waitFor()
  const [m] = await stored(page, 'marks')
  if (m.copy !== 3 || m.by !== '王老师' || m.scores[46] !== 1.5) fail(`评分记到了 ${JSON.stringify(m)}`)
  await go(page, '扫描识别')
  await page.getByText('共 4 页，识别成功 4 页').waitFor()
  if ((await rows(page)).length !== 4) fail('切回识别页后答卷不全')
  await page.context().close()
}

;(async () => {
  const browser = await chromium.launch()
  const only = process.env.ONLY
  const [m, u, p] = await Promise.all([!only || only === 'm' ? runMonthly(browser) : 0, !only || only === 'u' ? runUnified(browser) : null, !only || only === 'p' ? runPhotos(browser) : null, !only || only === 's' ? runPhone(browser) : null, !only || only === 'w' ? runSwitch(browser) : null])
  await browser.close()
  if (u && p) {
    const all = JSON.parse(fs.readFileSync(`${unified}/sim/truth.json`, 'utf8')).sheets.length * 2
    const rate = ([a, b]) => `${a} / ${b}（${((a / b) * 100).toFixed(2)}%）`
    const row = (name, f) => `| ${name} | ${f(u.scan)} | ${f(p)} |`
    const table = ['| 项目 | 扫描件 | 手机照片 |', '|---|---:|---:|', row('收下并识别的页数', (n) => `${n.pages} / ${all}`), row('考号自动读对', (n) => rate(n.exam)), row('单选、判断自动读对', (n) => rate(n.choice)), row('多选自动读对', (n) => rate(n.many)), row('正常项转人工', (n) => n.review), row('读错', (n) => n.bad), row('异常项和缺考标记处理正确', (n) => `${n.odd[0]} / ${n.odd[1]}`)].join('\n')
    fs.writeFileSync(`${out}/准确率-统考版.md`, table + '\n')
    console.log(table, '\n扫描件', u.scan.wrong, '\n照片', p.wrong)
  }
  console.log(`总分与真值核对：月考版 ${m} 份，统考版 ${u?.checked ?? 0} 份；问题`, problems)
  if (problems.length) process.exit(1)
})().catch((e) => { console.error(e, problems); process.exit(1) })
