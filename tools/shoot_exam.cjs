// 阶段④全流程，全部在真实页面上操作：建账号 → 导入名单和题库 → 组卷定稿 → 印试卷和答题卡 →（模拟作答）→ 识别、阅卷、发布 → 考生查分 → 备份和恢复
// 用法: node tools/shoot_exam.cjs prepare|grade|safety <页面地址> <工作目录> <截图目录>
const { chromium, devices } = require('playwright')
const fs = require('node:fs')
const { FIRST, PASSWORD, addStaff, firstLogin, login, logout, setup } = require('./account.cjs')
const [step, url, work, out] = process.argv.slice(2)
const problems = []
const done = []
const fail = (what) => (problems.push(what), console.log('不符：', what))
/** 一项核对；不符时记下来，继续往下走 */
const check = (ok, what) => (ok ? done.push(what) : fail(what))
const json = (f) => JSON.parse(fs.readFileSync(`${work}/${f}`, 'utf8'))
const TITLE = '2026年第四季度实习考试'

const desktop = { viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 2, acceptDownloads: true }
const watch = (page) => {
  page.setDefaultTimeout(20_000)
  page.on('pageerror', (e) => fail(`页面报错 ${e.message}`))
  page.on('console', (m) => m.type() === 'error' && fail(`控制台 ${m.text()}`))
}
const shot = async (page, name, options = {}) => {
  if (options.fullPage) await page.evaluate(() => scrollTo(0, 0))
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${out}/${name}.jpg`, quality: 86, ...options })
}
const go = (page, name) => page.getByRole('navigation', { name: '功能' }).getByRole('link', { name, exact: true }).click()
const tabs = (page) => page.getByRole('navigation', { name: '功能' }).getByRole('link').allTextContents()
const save = async (page, trigger, file) => {
  const [d] = await Promise.all([page.waitForEvent('download', { timeout: 60_000 }), trigger.click()])
  await d.saveAs(file)
  return d.suggestedFilename()
}
const rows = (page) => page.locator('.results .table tbody tr').evaluateAll((trs) => trs.map((tr) => [...tr.cells].map((c) => c.textContent.trim())))
/** 接受接下来的一个确认框，返回里面的文字 */
const accept = (page) => new Promise((resolve) => page.once('dialog', (d) => (resolve(d.message()), d.accept())))
const stored = (page, store) => page.evaluate((name) => new Promise((resolve, reject) => {
  const r = indexedDB.open('gouxw')
  r.onerror = () => reject(r.error)
  r.onsuccess = () => {
    const q = r.result.transaction(name).objectStore(name).getAll()
    q.onsuccess = () => (r.result.close(), resolve(q.result.map(({ view, source, image, ...v }) => v)))
  }
}), store)
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const fits = async (page, name) => {
  check(!(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)), `手机上“${name}”没有横向溢出`)
  const tall = await page.locator('nav.tabs a').evaluateAll((list) => list.filter((a) => a.offsetHeight > 44).map((a) => a.textContent))
  check(!tall.length, `手机上“${name}”的标签都在一行里`)
}

async function prepare(page) {
  const truth = json('真值.json')
  await page.goto(url)
  await page.getByRole('heading', { name: '第一次使用，先建管理员账号' }).waitFor()
  await shot(page, '01-第一次使用')
  const box = (n) => page.locator(`input[name=${n}]`)
  await box('user').fill('王老师')
  await box('password').fill('12345678')
  await box('again').fill('12345678')
  await page.getByRole('button', { name: '建账号' }).click()
  await page.getByText('太容易猜到').waitFor()
  done.push('太简单的密码不收')
  const code = await setup(page, '王老师', () => shot(page, '02-恢复码'))
  await addStaff(page, '李老师', ['出卷人'])
  await addStaff(page, '赵老师', ['阅卷人'])
  await shot(page, '03-设置-账号和角色', { fullPage: true })

  await logout(page)
  await login(page, '李老师', 'bu-dui-de-mima')
  await page.getByText('用户名或密码不对').waitFor()
  await shot(page, '04-登录-密码不对')
  await login(page, '李老师', FIRST)
  await page.getByRole('heading', { name: '请先改密码' }).waitFor()
  await shot(page, '05-第一次登录要改密码')
  check(!(await tabs(page)).length, '没改初始密码时看不到任何功能')
  await logout(page)
  await firstLogin(page, '李老师')
  check(same(await tabs(page), ['考试', '题库', '考生', '答题卡']), '出卷人只看得到考试、题库、考生、答题卡')
  for (const hash of ['settings', 'mark', 'result']) {
    await page.evaluate((h) => (location.hash = h), hash)
    await page.waitForTimeout(150)
    check((await page.locator('nav.tabs [aria-current=page]').textContent()) === '考试', `出卷人直接打开 #${hash} 会回到“考试”`)
  }

  await go(page, '考生')
  await save(page, page.getByRole('button', { name: '下载导入模板' }), `${work}/名单模板.xlsx`)
  await page.locator('input[name=people]').setInputFiles(`${work}/考生名单.xlsx`)
  const dialog = page.getByRole('dialog')
  await dialog.waitFor()
  for (const row of truth.badPeople) check(await dialog.getByText(`第 ${row} 行：`).isVisible(), `名单第 ${row} 行有问题，导入前指出`)
  await shot(page, '06-导入考生-先列出问题')
  await dialog.getByRole('button', { name: '导入', exact: true }).click()
  await page.getByText('已导入 24 人').waitFor()
  await shot(page, '07-考生名单')
  const people = await stored(page, 'people')
  check(people.length === 24 && new Set(people.map((p) => p.examNo)).size === 24 && people.every((p) => /^\d{4}$/.test(p.examNo)), '24 人各有不重复的 4 位准考证号')
  for (const [no, name] of Object.entries(truth.fixed)) check(people.find((p) => p.examNo === no)?.name === name, `表格里写好的考号 ${no} 对应 ${name}`)

  await go(page, '题库')
  await save(page, page.getByRole('button', { name: '下载导入模板' }), `${work}/题库模板.xlsx`)
  await page.locator('input[name=questions]').setInputFiles(`${work}/题库.xlsx`)
  await dialog.waitFor()
  check(await dialog.getByText(`可以导入 ${truth.questions} 题，${truth.skippedQuestions} 题已经有了，跳过`).isVisible(), '导入前说明能导入几题、跳过几题')
  for (const row of truth.badQuestions) check(await dialog.getByText(`第 ${row} 行：`).isVisible(), `题库第 ${row} 行有问题，导入前指出`)
  await shot(page, '08-导入题目-先列出问题')
  await dialog.getByRole('button', { name: '导入', exact: true }).click()
  await page.getByText(`共 ${truth.questions} 题`).waitFor()
  await shot(page, '09-题库')
  await page.getByRole('button', { name: '新建题目' }).click()
  await page.locator('select[name=questionType]').selectOption('answer')
  await page.locator('input[name=questionCategory]').fill('版本管理')
  await page.locator('input[name=questionScore]').fill('8')
  await page.locator('textarea[name=stem]').fill('看图回答：图中三个分支分别适合做什么？修好的问题应当怎样回到 main？')
  await page.locator('input[name=figure]').setInputFiles(`${work}/配图.png`)
  await page.locator('.figure img').waitFor()
  await page.locator('textarea[name=answer]').fill('main 放可以发布的代码 2 分；dev 放开发中的功能 2 分；fix 修问题 2 分；经过评审和测试再合并 2 分。')
  await shot(page, '10-新建题目-带配图')
  await page.getByRole('button', { name: '保存', exact: true }).click()
  await dialog.waitFor({ state: 'detached' })
  await page.getByText(`共 ${truth.questions + 1} 题`).waitFor()
  await save(page, page.getByRole('button', { name: '导出全部题目' }), `${work}/题库导出.xlsx`)

  await go(page, '考试')
  await page.getByRole('button', { name: '新建考试' }).click()
  await box('examTitle').fill(TITLE)
  await box('examDate').fill('2026-12-30')
  await box('examMinutes').fill('90')
  for (const t of ['多选', '判断', '填空', '简答', '作文']) await page.locator('.adds').getByRole('button', { name: t }).click()
  const block = (t) => page.locator('.form .block').filter({ hasText: new RegExp(`^${t}，`) })
  await block('单选').getByLabel('单项选择题抽几题').fill('12')
  await block('单选').getByRole('button', { name: '抽题' }).click()
  await block('多选').getByRole('button', { name: '从题库选' }).click()
  for (const c of await dialog.locator('.choose input').all()) await c.check()
  await shot(page, '11-组卷-从题库选题')
  await dialog.getByRole('button', { name: '加入 5 题' }).click()
  for (const [t, n] of [['判断', 6], ['填空', 4], ['简答', 3], ['作文', 1]]) {
    await block(t).locator('.lots input').fill(String(n))
    await block(t).getByRole('button', { name: '抽题' }).click()
  }
  await block('填空').getByLabel('填空题每题分值').fill('3')
  await block('作文').locator('.chosen input').fill('15')
  await page.getByRole('heading', { name: '试卷（31 题，100 分）' }).waitFor()
  for (const c of await page.locator('.department summary input').all()) await c.check()
  await page.getByRole('heading', { name: '考生（24 人）' }).waitFor()
  await page.evaluate(() => document.fonts.ready)
  await shot(page, '12-组卷-试卷')
  const preview = page.getByRole('group', { name: '预览' })
  await preview.getByRole('button', { name: '参考答案' }).click()
  await shot(page, '13-组卷-参考答案')
  await preview.getByRole('button', { name: '答题卡' }).click()
  await shot(page, '14-组卷-答题卡')

  let said = accept(page)
  await page.getByRole('button', { name: '定稿并生成答题卡' }).click()
  check((await said).includes('共 31 题，满分 100 分，考生 24 人'), '定稿前说明题数、满分和人数')
  await page.getByRole('button', { name: '撤回定稿' }).click()
  await page.getByRole('button', { name: '定稿并生成答题卡' }).waitFor()
  check(!(await stored(page, 'cards')).length, '撤回定稿后，生成的答题卡一起撤掉')
  said = accept(page)
  await page.getByRole('button', { name: '定稿并生成答题卡' }).click()
  await said
  await page.getByText('已定稿，题目和分值不能再改').waitFor()
  await shot(page, '15-定稿')
  await preview.getByRole('button', { name: '试卷' }).click()
  await save(page, page.getByRole('button', { name: '下载试卷 PDF' }), `${out}/试卷.pdf`)
  await preview.getByRole('button', { name: '参考答案' }).click()
  await save(page, page.getByRole('button', { name: '下载参考答案 PDF' }), `${out}/参考答案.pdf`)
  await preview.getByRole('button', { name: '答题卡' }).click()
  await page.getByRole('button', { name: '去打印答题卡' }).click()
  await page.getByText(`由考试“${TITLE}”生成`).waitFor()
  check(await box('backPartText').inputValue() === '第Ⅱ卷', '统考版默认印“第Ⅱ卷”，可以改字')
  await shot(page, '16-答题卡-由考试生成')
  await page.getByRole('button', { name: '下载 PDF' }).click()
  check((await box('copies').inputValue()) === '24', '打印份数默认为考生人数')
  await save(page, page.getByRole('button', { name: '锁定并下载' }), `${work}/答题卡.pdf`)
  await save(page, page.getByRole('button', { name: '下载坐标模板' }), `${work}/坐标模板.json`)

  // 定稿后题库里的题改了，试卷不变
  const [exam] = await stored(page, 'exams')
  const first = exam.paper[0]
  await go(page, '题库')
  await box('search').fill(first.stem.split('\n')[0])
  await page.getByRole('button', { name: '修改', exact: true }).first().click()
  await page.locator('textarea[name=stem]').fill('改过的题干')
  await page.getByRole('button', { name: '保存', exact: true }).click()
  await dialog.waitFor({ state: 'detached' })
  await go(page, '考试')
  await page.locator('.chosen').first().waitFor()
  check((await page.locator('.chosen li span').first().textContent()) === first.stem, '定稿后修改题库，已定稿的试卷不变')
  check(!(await page.getByRole('button', { name: '撤回定稿' }).count()), '答题卡下载后不能再撤回定稿')
  await go(page, '题库')
  await box('search').fill('改过的题干')
  await page.getByRole('button', { name: '修改', exact: true }).first().click()
  await page.locator('textarea[name=stem]').fill(first.stem)
  await page.getByRole('button', { name: '保存', exact: true }).click()
  await dialog.waitFor({ state: 'detached' })

  const [card] = await stored(page, 'cards')
  const roster = people.sort((a, b) => a.examNo.localeCompare(b.examNo))
  fs.writeFileSync(`${work}/考试.json`, JSON.stringify({ code, key: card.answers, people: roster.map(({ examNo, name, department }) => ({ examNo, name, department })) }, null, 1))
}

async function grade(page) {
  const { people } = json('考试.json')
  const { sheets: truth, answers } = json('sim/truth.json')
  const template = json('坐标模板.json')
  const pad = (n) => String(n).padStart(4, '0')
  const files = (set) => fs.readdirSync(`${work}/sim/${set}`).sort().map((f) => `${work}/sim/${set}/${f}`)
  await page.goto(url)
  await firstLogin(page, '赵老师')
  check(same(await tabs(page), ['扫描识别', '阅卷', '结果', '分析']), '阅卷人只看得到扫描识别、阅卷、结果、分析')
  await page.getByText('已录 23 / 23').waitFor()
  done.push('标准答案由试卷带过来，不用再录')
  // 前一半用扫描件，后一半用手机照片
  const mixed = files('scan').map((f, i) => (i < truth.length ? f : files('photo')[i]))
  await page.locator('input[name=files]').setInputFiles(mixed)
  await page.getByText('正在识别').first().waitFor()
  await page.getByText('正在识别').first().waitFor({ state: 'detached', timeout: 300_000 })
  await shot(page, '20-识别结果-对上姓名', { fullPage: true })
  const failed = await stored(page, 'failed')
  console.log(`一次收下 ${(await stored(page, 'scans')).length} / ${mixed.length} 页，要重拍 ${failed.length} 页`, failed.map((f) => `${f.fileName} ${f.failure}`))
  // 被要求重拍的照着做：换成同一页的扫描件再传，然后丢弃原来那张
  if (failed.length) {
    await page.locator('input[name=files]').setInputFiles(failed.map((f) => `${work}/sim/scan/${f.fileName}`))
    await page.getByText('正在识别').first().waitFor()
    await page.getByText('正在识别').first().waitFor({ state: 'detached', timeout: 60_000 })
    for (let n = failed.length; n; n--) {
      await page.locator('.failed').getByRole('button', { name: '移除' }).first().click()
      await page.waitForFunction((k) => document.querySelectorAll('.failed li').length === k, n - 1)
    }
  }
  const scans = await stored(page, 'scans')
  check(scans.length === mixed.length, `${mixed.length} 页全部收下（其中重拍 ${failed.length} 页）`)
  let wrong = 0
  for (const s of scans.filter((x) => x.page === 1)) {
    const w = truth.find((x) => x.copy === s.copy)
    const got = [s.reading.examNo.value, ...(w.odd === 'absent' ? [] : s.reading.objective.map((q) => q.value))]
    ;[w.exam, ...w.objective].forEach((v, i) => { if (v === 'review' ? got[i] !== null : got[i] !== null && got[i] !== v) (wrong++, console.log(`编号 ${s.copy} 第 ${i} 项应为 ${v}，读成 ${got[i]}`)) })
  }
  check(!wrong, '识别没有读错的项目，异常项全部转人工')
  const absent = people.slice(truth.length)
  check((await page.locator('.absentees').textContent()).includes(absent[0].name), '列出名单里没有答卷的人')

  // 把转人工的逐项处理完：按答卷上真正的内容填
  const by = (odd) => truth.find((s) => s.odd === odd)
  const open = (s) => page.getByRole('button', { name: `查看编号 ${pad(s.copy)}` }).click()
  const back = () => page.getByRole('button', { name: '返回列表' }).click()
  await open(by('stranger'))
  await page.getByText('不在这场考试的名单里').waitFor()
  await shot(page, '21-考号不在名单里')
  await back()
  for (const odd of ['stranger', 'digit']) {
    const s = by(odd)
    await open(s)
    await page.locator('input[name=examNo]').fill(people[s.copy - 1].examNo)
    await page.getByRole('button', { name: '改为这个考号' }).click()
    await page.getByText(`${people[s.copy - 1].name}（`).first().waitFor()
    await back()
  }
  for (;;) {
    const next = page.getByRole('button', { name: '处理下一份' })
    if (!(await next.count())) break
    await next.click()
    const box = page.locator('article.todo .choices').first()
    await box.getByRole('button', { name: /^未作答/ }).click()
    await page.waitForTimeout(150)
    await back()
  }
  const settled = await stored(page, 'scans')
  /** 每题得分用真值和人工结论另算一遍，不借用页面的程序 */
  const objective = (s) => template.objective.reduce((sum, q, i) => {
    const human = settled.find((x) => x.copy === s.copy && x.page === 1).resolved[`q${q.no}`]
    const v = human ? human.value : s.objective[i]
    if (v === 'review') return NaN
    if (v === answers[i]) return sum + q.score
    return sum + (q.type === 'multiple' && v && [...v].every((c) => answers[i].includes(c)) ? Math.floor(q.score) / 2 : 0)
  }, 0)
  const total = (s) => objective(s) + s.subjective.reduce((a, b) => a + b, 0)

  await go(page, '阅卷')
  const present = truth.filter((s) => s.odd !== 'absent')
  const tasks = [...new Set(template.subjective.map((q) => q.task))].map((task) => template.subjective.flatMap((q, i) => (q.task === task ? [{ ...q, i }] : [])))
  for (const [k, items] of tasks.entries()) {
    await page.locator('.tasks .item').nth(k).click()
    for (let n = 0; n < present.length; n++) {
      await page.getByText(`还有 ${present.length - n} 份`).waitFor()
      const pads = page.locator('.pad input[type=number]')
      for (const [j, q] of items.entries()) await pads.nth(j).fill(String(present[n].subjective[q.i]))
      if (n === 0 && k === 0) await shot(page, '22-阅卷-对照原题和参考答案')
      if (n === 0 && template.subjective[items[0].i].score === 8) await shot(page, '23-阅卷-带配图的题')
      await pads.last().press('Enter')
    }
    await page.getByText('这一题你能评的都评完了').waitFor()
  }
  await go(page, '结果')
  await page.getByText('由管理员发布').waitFor()
  check(!(await page.getByRole('button', { name: '发布成绩' }).count()), '阅卷人不能发布成绩')
  await logout(page)

  await login(page, '王老师')
  await go(page, '结果')
  let checked = 0
  for (const s of present) {
    await page.getByRole('button', { name: `编号 ${pad(s.copy)}` }).click()
    if (await page.getByText(`总分 ${total(s)} / 100`).isVisible()) checked++
    else fail(`编号 ${s.copy} 总分应为 ${total(s)}，页面为 ${await page.locator('.results .bar span').nth(1).textContent()}`)
  }
  check(checked === present.length, `${present.length} 份的总分与真值一致`)
  let said = accept(page)
  await page.getByRole('button', { name: '发布成绩' }).click()
  console.log('发布确认：', await said)
  await page.getByRole('button', { name: '撤下成绩' }).waitFor({ timeout: 60_000 })
  await page.getByRole('button', { name: `编号 ${pad(present[0].copy)}` }).click()
  await shot(page, '24-发布成绩', { fullPage: true })
  const published = await stored(page, 'published')
  check(published.length === truth.length, `${truth.length} 人的成绩已发布`)
  check(!JSON.stringify(published).includes('"total"') && published.every((p) => p.report.data), '发布的成绩存的是密文')
  await logout(page)

  // 考生：初始密码为准考证号，只看得到自己的
  const one = present.find((s) => !s.odd)
  const who = people[one.copy - 1]
  await login(page, who.examNo, who.examNo)
  await page.getByRole('heading', { name: '请先改密码' }).waitFor()
  await logout(page)
  await firstLogin(page, who.examNo, who.examNo)
  await page.getByText(`总分 ${total(one)} / 100`).waitFor()
  await page.locator('img.mine').waitFor()
  await shot(page, '25-考生-我的成绩', { fullPage: true })
  const text = await page.locator('body').innerText()
  check(!people.some((p) => p !== who && text.includes(p.name)) && !text.includes('赵老师'), '考生页面上没有别人的姓名和评分人')
  check(!(await tabs(page)).length, '考生没有任何工作人员的功能')
  await page.goto(`${url}#result`)
  await page.getByText(`总分 ${total(one)} / 100`).waitFor()
  check(!(await page.getByText('改分日志').count()), '考生直接打开 #result 仍是自己的成绩')
  await save(page, page.getByRole('button', { name: '下载答题卡' }), `${out}/26-考生-下载的答题卡.jpg`)
  const opened = await page.evaluate(async () => {
    const raw = Uint8Array.from(atob(JSON.parse(sessionStorage.getItem('login')).key), (c) => c.charCodeAt(0))
    const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['decrypt'])
    const db = await new Promise((r) => { const q = indexedDB.open('gouxw'); q.onsuccess = () => r(q.result) })
    const all = (n) => new Promise((r) => { const q = db.transaction(n).objectStore(n).getAll(); q.onsuccess = () => r(q.result) })
    const can = async (s, about) => crypto.subtle.decrypt({ name: 'AES-GCM', iv: s.iv, additionalData: new TextEncoder().encode(about) }, key, s.data).then(() => true, () => false)
    const [list, scans] = [await all('published'), await all('scans')]
    const mine = [], views = []
    for (const p of list) if (await can(p.report, p.id)) mine.push(p.examNo)
    for (const s of scans) for (const about of [s.id, `scan-${s.id}`, '', 'image']) if (await can(s.view, about)) views.push(s.id)
    db.close()
    return { mine, views: views.length, all: list.length }
  })
  check(same(opened.mine, [who.examNo]) && !opened.views, `用考生的密钥试解 ${opened.all} 份成绩，只解得开自己的`)
  await logout(page)
  const missing = absent[0]
  await firstLogin(page, missing.examNo, missing.examNo)
  await page.getByText('还没有发布给你的成绩').waitFor()
  await logout(page)
  const gone = people[by('absent').copy - 1]
  await firstLogin(page, gone.examNo, gone.examNo)
  await page.locator('.results .bar').getByText('缺考').waitFor()
  await shot(page, '27-考生-缺考')
  await logout(page)

  // 管理员改分后提醒重新发布
  await login(page, '王老师')
  await go(page, '结果')
  await page.getByRole('button', { name: `编号 ${pad(one.copy)}` }).click()
  await page.getByRole('button', { name: '改分' }).click()
  const dialog = page.getByRole('dialog')
  const q = template.subjective[0]
  const old = one.subjective[0]
  const next = old === q.score ? old - 1 : old + 1
  await dialog.getByRole('button', { name: String(next), exact: true }).click()
  await dialog.locator('input[name=reason]').fill('复核后调整 1 分')
  await dialog.getByRole('button', { name: '保存' }).click()
  await page.getByText('考生看到的还是旧成绩').waitFor()
  await shot(page, '28-改分后提醒重新发布')
  said = accept(page)
  await page.getByRole('button', { name: '重新发布' }).click()
  await said
  await page.getByText('考生看到的还是旧成绩').waitFor({ state: 'detached', timeout: 60_000 })
  await logout(page)
  await login(page, who.examNo)
  await page.getByText(`总分 ${total(one) + next - old} / 100`).waitFor()
  done.push('重新发布后，考生看到新的分数')
  fs.writeFileSync(`${work}/查分.json`, JSON.stringify({ ...who, total: total(one) + next - old }))
}

async function safety(page, browser) {
  const { code } = json('考试.json')
  const who = json('查分.json')
  const counts = (p) => p.evaluate(async () => {
    const db = await new Promise((r) => { const q = indexedDB.open('gouxw'); q.onsuccess = () => r(q.result) })
    const hex = async (b) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', b))].slice(0, 8).map((x) => x.toString(16)).join('')
    const out = {}
    for (const n of db.objectStoreNames) {
      const [keys, all] = await Promise.all(['getAllKeys', 'getAll'].map((m) => new Promise((r) => { const q = db.transaction(n).objectStore(n)[m](); q.onsuccess = () => r(q.result) })))
      // 备份时间在备份之后才写入，不比
      const list = keys.map((k, i) => [k, all[i]]).filter(([k]) => n !== 'settings' || k !== 'backupAt')
      const plain = async (v) => (v instanceof Uint8Array ? hex(v) : v instanceof Blob ? hex(await v.arrayBuffer()) : Array.isArray(v) ? Promise.all(v.map(plain)) : v && typeof v === 'object' ? Object.fromEntries(await Promise.all(Object.entries(v).map(async ([k, x]) => [k, await plain(x)]))) : v)
      out[n] = [list.length, await hex(new TextEncoder().encode(JSON.stringify(await plain(list))))]
    }
    db.close()
    return out
  })
  await page.goto(`${url}#settings`)
  await login(page, '王老师')
  await page.getByText(/还没有备份过|上次备份/).waitFor()
  await save(page, page.getByRole('button', { name: '下载备份' }), `${work}/备份.gxbak`)
  await page.getByText('备份文件已下载').waitFor()
  await shot(page, '30-设置-备份', { fullPage: true })
  const before = await counts(page)
  const bytes = fs.readFileSync(`${work}/备份.gxbak`)
  check(!bytes.includes('实习考试') && !bytes.includes(who.name), '备份文件里搜不到考试名称和考生姓名')
  console.log(`备份文件 ${(bytes.length / 1e6).toFixed(1)} MB，各表条数`, Object.fromEntries(Object.entries(before).map(([k, v]) => [k, v[0]])))
  bytes[Math.floor(bytes.length / 2)] ^= 1
  fs.writeFileSync(`${work}/改动过的备份.gxbak`, bytes)
  // 至少留一个管理员
  await page.getByLabel('王老师：管理员').click()
  await page.getByText('至少要有一个管理员').waitFor()
  check(await page.getByLabel('王老师：管理员').isChecked(), '最后一个管理员去不掉')

  // 另一台“电脑”：从备份恢复
  const context = await browser.newContext(desktop)
  const other = await context.newPage()
  watch(other)
  await other.goto(url)
  await other.getByRole('button', { name: '我有备份文件，从备份恢复' }).click()
  const restore = async (file, secret) => {
    await other.locator('input[name=backup]').setInputFiles(`${work}/${file}`)
    await other.locator('input[name=backupUser]').fill('王老师')
    await other.locator('input[name=backupSecret]').fill(secret)
    await other.getByRole('button', { name: '恢复', exact: true }).click()
  }
  await restore('备份.gxbak', 'cuowu-de-mima')
  await other.getByText('或者密码不对').waitFor()
  await restore('改动过的备份.gxbak', PASSWORD)
  await other.getByText('或者被改动过').waitFor()
  await shot(other, '31-恢复-备份文件被改动过')
  check(!Object.values(await counts(other)).some(([n]) => n), '密码不对或文件被改动时，什么都不写入')
  const said = accept(other)
  await restore('备份.gxbak', code)
  console.log('恢复确认：', (await said).replace(/\n+/g, ' '))
  await other.getByRole('heading', { name: '登录' }).waitFor({ timeout: 60_000 })
  const after = await counts(other)
  for (const [k, v] of Object.entries(before)) check(same(v, after[k]), `恢复后“${k}”与原来逐字节相同（${v[0]} 条）`)
  await login(other, who.examNo)
  await other.getByText(`总分 ${who.total} / 100`).waitFor()
  await other.locator('img.mine').waitFor()
  await logout(other)
  await login(other, '王老师')
  await go(other, '结果')
  await other.locator('.results svg image').first().waitFor()
  await shot(other, '32-恢复到另一台电脑')

  // 忘记密码
  await logout(other)
  const recover = async (value) => {
    await other.locator('input[name=user]').fill('王老师')
    await other.locator('input[name=code]').fill(value)
    await other.locator('input[name=password]').fill('xin-de-mima-99')
    await other.locator('input[name=again]').fill('xin-de-mima-99')
    await other.getByRole('button', { name: '重设并登录' }).click()
  }
  await other.getByRole('button', { name: '忘记密码' }).click()
  await recover('AAAAA-BBBBB-CCCCC-DDDDD')
  await other.getByText('用户名或恢复码不对').waitFor()
  await shot(other, '33-忘记密码-用恢复码')
  await recover(code.toLowerCase())
  await other.getByText('王老师（管理员）').waitFor()
  await logout(other)
  await login(other, '王老师')
  await other.getByText('用户名或密码不对').waitFor()
  await login(other, '王老师', 'xin-de-mima-99')
  await other.getByText('王老师（管理员）').waitFor()
  done.push('恢复码可以重设密码，旧密码随即失效')
  await context.close()

  // 手机：考生查分，工作人员各页
  const phone = await browser.newContext({ ...devices['iPhone 13'], acceptDownloads: true })
  const small = await phone.newPage()
  watch(small)
  await small.goto(url)
  await small.getByRole('button', { name: '我有备份文件，从备份恢复' }).click()
  await small.locator('input[name=backup]').setInputFiles(`${work}/备份.gxbak`)
  await small.locator('input[name=backupUser]').fill('王老师')
  await small.locator('input[name=backupSecret]').fill(PASSWORD)
  const yes = accept(small)
  await small.getByRole('button', { name: '恢复', exact: true }).click()
  await yes
  await small.getByRole('heading', { name: '登录' }).waitFor({ timeout: 60_000 })
  await shot(small, '40-手机-登录')
  await login(small, who.examNo)
  await small.locator('img.mine').waitFor()
  await shot(small, '41-手机-考生查分', { fullPage: true })
  await fits(small, '我的成绩')
  await logout(small)
  await login(small, '王老师')
  for (const [name, hash] of [['考试', 'exams'], ['题库', 'bank'], ['考生', 'people'], ['答题卡', 'cards'], ['分析', 'analysis'], ['设置', 'settings']]) {
    await small.evaluate((h) => (location.hash = h), hash)
    await small.waitForTimeout(400)
    await fits(small, name)
    await shot(small, `42-手机-${name}`)
  }
  await phone.close()
}

;(async () => {
  const context = await chromium.launchPersistentContext(`${work}/profile`, desktop)
  const page = context.pages()[0] ?? (await context.newPage())
  watch(page)
  // 出错时留一张现场图
  try {
    if (step === 'safety') {
      const browser = await chromium.launch()
      await safety(page, browser)
      await browser.close()
    } else await { prepare, grade }[step](page)
  } catch (e) {
    await page.screenshot({ path: `${work}/出错-${step}.png` })
    throw e
  }
  await context.close()
  console.log(`${step}：核对通过 ${done.length} 项\n${done.map((d) => `  √ ${d}`).join('\n')}\n问题`, problems)
  if (problems.length) process.exit(1)
})().catch((e) => { console.error(e, problems); process.exit(1) })
