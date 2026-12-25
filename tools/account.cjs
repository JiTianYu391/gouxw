// 各脚本公用：建账号、登录、换人登录
const PASSWORD = 'ceshi-yong-88'
const FIRST = 'chushi-yong-66'
const field = (page, name) => page.locator(`input[name=${name}]`)

/** 第一次打开时建管理员账号，返回恢复码。seen 在恢复码显示出来时调用 */
async function setup(page, name = '王老师', seen = async () => {}) {
  await field(page, 'user').fill(name)
  await field(page, 'password').fill(PASSWORD)
  await field(page, 'again').fill(PASSWORD)
  await page.getByRole('button', { name: '建账号' }).click()
  const code = (await page.locator('.code').textContent()).trim()
  await seen()
  await field(page, 'kept').check()
  await page.getByRole('button', { name: '开始使用' }).click()
  await page.getByRole('button', { name: '退出' }).waitFor()
  return code
}
async function login(page, name, password = PASSWORD) {
  await field(page, 'user').fill(name)
  await field(page, 'password').fill(password)
  await page.getByRole('button', { name: '登录', exact: true }).click()
}
async function logout(page) {
  // 退出会重新载入页面
  await Promise.all([page.waitForEvent('load'), page.getByRole('button', { name: '退出' }).click()])
  await field(page, 'user').waitFor()
}
/** 用初始密码登录后，按要求改成新密码 */
async function firstLogin(page, name, initial = FIRST, next = PASSWORD) {
  await login(page, name, initial)
  await field(page, 'current').fill(initial)
  await field(page, 'password').fill(next)
  await field(page, 'again').fill(next)
  await page.getByRole('button', { name: '保存新密码' }).click()
  await field(page, 'current').waitFor({ state: 'detached' })
}
/** 管理员在设置页加一个账号；roles 为页面上的角色名 */
async function addStaff(page, name, roles) {
  await page.evaluate(() => (location.hash = 'settings'))
  const form = page.locator('form.inline')
  await form.locator('input[name=staffName]').fill(name)
  await form.locator('input[name=staffPassword]').fill(FIRST)
  for (const role of ['管理员', '出卷人', '阅卷人']) await form.getByLabel(role).setChecked(roles.includes(role))
  await form.getByRole('button', { name: '添加账号' }).click()
  await page.getByText(`已添加 ${name}`).waitFor()
}
module.exports = { PASSWORD, FIRST, setup, login, logout, firstLogin, addStaff }
