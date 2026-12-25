import { computed, ref, watch } from 'vue'
import { cleanCode, exportKey, importKey, type Lock, lock, newKey, newRecoveryCode, passwordProblem, seal, unlock, unseal } from './crypto'
import type { PersonInfo } from './exam/person'
import { addStaff, getPerson, getRecovery, getStaff, type Person, savePerson, saveStaff, sealOldImages, setRecovery, type Staff, type StaffRole } from './store'
import { needMaster, setMaster } from './vault'

export type User =
  | { kind: 'staff'; id: string; name: string; roles: StaffRole[]; mustChange: boolean }
  | { kind: 'candidate'; id: string; name: string; department: string; mustChange: boolean }

export const me = ref<User | null>(null)
export const can = (role: StaffRole) => me.value?.kind === 'staff' && (me.value.roles.includes('admin') || me.value.roles.includes(role))
/** 当前操作人，记进评分和日志 */
export const reviewer = computed(() => (me.value?.kind === 'staff' ? me.value.name : ''))

/** 正在识别的进度。切到别的页也继续识别，所以放在这里，各页都能看到 */
export const progress = ref<{ done: number; total: number; ok: number; bad: number } | null>(null)
/** 每识别完一批加 1，正开着的页面据此重新取数据 */
export const received = ref(0)

/** 各页共用当前选中的答题卡，切换标签不用重选 */
export const currentCard = ref(sessionStorage.getItem('card') ?? '')
watch(currentCard, (id) => sessionStorage.setItem('card', id))

/** 考生登录后，自己那把密钥留在内存里 */
let own: CryptoKey | null = null
export function ownKey(): CryptoKey {
  if (!own) throw new Error('请先登录')
  return own
}

// 刷新页面不用重新登录；关掉标签页就失效
const SESSION = 'login'
const base64 = (b: Uint8Array) => btoa(String.fromCharCode(...b))
const bytes = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))

async function enter(account: Staff | Person, key: CryptoKey) {
  const staff = 'roles' in account
  sessionStorage.setItem(SESSION, JSON.stringify({ kind: staff ? 'staff' : 'candidate', id: staff ? account.name : account.examNo, key: base64(await exportKey(key)) }))
  setMaster(staff ? key : null)
  own = staff ? null : key
  me.value = staff
    ? { kind: 'staff', id: account.name, name: account.name, roles: account.roles, mustChange: account.mustChange }
    : { kind: 'candidate', id: account.examNo, name: account.name, department: account.department, mustChange: account.mustChange }
  if (staff) await sealOldImages()
}
export async function resume(): Promise<void> {
  const saved = sessionStorage.getItem(SESSION)
  if (!saved) return
  const { kind, id, key } = JSON.parse(saved) as { kind: User['kind']; id: string; key: string }
  const account = kind === 'staff' ? await getStaff(id) : await getPerson(id)
  if (account) await enter(account, await importKey(bytes(key)))
  else logout()
}
export function logout() {
  sessionStorage.removeItem(SESSION)
  setMaster(null)
  own = null
  me.value = null
}

/** 用户名为账号名或准考证号。不说明是哪一样错了 */
export async function login(id: string, password: string): Promise<void> {
  const account = (await getStaff(id.trim())) ?? (await getPerson(id.trim()))
  const key = account && (await unlock(account.lock, password))
  if (!account || !key) throw new Error('用户名或密码不对')
  await enter(account, key)
}

function check(password: string, name: string) {
  const problem = passwordProblem(password, name)
  if (problem) throw new Error(problem)
}
export function checkName(raw: string): string {
  const name = raw.trim()
  if (!name) throw new Error('请填写姓名')
  // 纯数字会和准考证号混淆
  if (/^\d+$/.test(name)) throw new Error('姓名不能全是数字，会和准考证号混在一起')
  if (name.length > 20) throw new Error('姓名最多 20 个字')
  return name
}

/** 第一次使用：建管理员账号，生成主密钥和恢复码。返回恢复码，只显示这一次 */
export async function setup(rawName: string, password: string): Promise<{ code: string; done: () => Promise<void> }> {
  const name = checkName(rawName)
  check(password, name)
  const key = await newKey()
  const code = newRecoveryCode()
  const staff: Staff = { name, roles: ['admin'], lock: await lock(key, password), mustChange: false, createdAt: Date.now() }
  const recovery = await lock(key, cleanCode(code))
  await addStaff(staff, recovery)
  return { code, done: () => enter(staff, key) }
}

export async function createStaff(rawName: string, roles: StaffRole[], password: string): Promise<void> {
  const name = checkName(rawName)
  if (!roles.length) throw new Error('至少选一个角色')
  check(password, name)
  await addStaff({ name, roles: [...roles], lock: await lock(needMaster(), password), mustChange: true, createdAt: Date.now() })
}
export async function resetStaff(s: Staff, password: string): Promise<void> {
  check(password, s.name)
  await saveStaff({ ...s, lock: await lock(needMaster(), password), mustChange: true })
}
/** 换一个恢复码，旧的作废 */
export async function renewRecovery(): Promise<string> {
  const code = newRecoveryCode()
  await setRecovery(await lock(needMaster(), cleanCode(code)))
  return code
}
/** 忘记密码：用恢复码给任意一个工作人员账号设新密码 */
export async function recover(id: string, code: string, password: string): Promise<void> {
  const [staff, saved] = [await getStaff(id.trim()), await getRecovery()]
  const key = saved && (await unlock(saved, cleanCode(code)))
  if (!staff || !key) throw new Error('用户名或恢复码不对')
  check(password, staff.name)
  const next = { ...staff, lock: await lock(key, password), mustChange: false }
  await saveStaff(next)
  await enter(next, key)
}

export async function changePassword(current: string, password: string): Promise<void> {
  const user = me.value!
  const account = user.kind === 'staff' ? await getStaff(user.id) : await getPerson(user.id)
  const key = account && (await unlock(account.lock, current))
  if (!account || !key) throw new Error('现在的密码不对')
  check(password, user.id)
  if (password === current) throw new Error('新密码不能和现在的一样')
  const next = { lock: await lock(key, password), mustChange: false }
  if ('roles' in account) await saveStaff({ ...account, ...next })
  else await savePerson({ ...account, ...next })
  me.value = { ...user, mustChange: false }
}

/** 新考生的初始密码就是准考证号 */
const initialLock = (key: CryptoKey, examNo: string): Promise<Lock> => lock(key, examNo, true)
export async function newPerson(info: PersonInfo): Promise<Person> {
  const key = await newKey()
  return { examNo: info.examNo, name: info.name, department: info.department, lock: await initialLock(key, info.examNo), key: await seal(needMaster(), await exportKey(key), info.examNo), mustChange: true, createdAt: Date.now() }
}
export const personKey = async (p: Person) => importKey(await unseal(needMaster(), p.key, p.examNo))
export async function resetPerson(p: Person): Promise<void> {
  await savePerson({ ...p, lock: await initialLock(await personKey(p), p.examNo), mustChange: true })
}
