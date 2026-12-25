import { decode, encode, type Header, readHeader } from './backup-file'
import { cleanCode, unlock } from './crypto'
import { countAll, DB_VERSION, dumpAll, getRecovery, listStaff, replaceAll, setBackupTime } from './store'
import { needMaster } from './vault'

export async function makeBackup(progress: (done: number, all: number) => void): Promise<{ blob: Blob; at: number }> {
  const at = Date.now()
  const all = await countAll()
  const header: Header = { id: crypto.randomUUID(), version: DB_VERSION, at, staff: (await listStaff()).map((s) => ({ name: s.name, admin: s.roles.includes('admin'), lock: s.lock })), recovery: (await getRecovery()) ?? null }
  async function* rows() {
    let n = 0
    for await (const r of dumpAll()) {
      yield r
      if (++n % 10 === 0) progress(n, all)
    }
  }
  const blob = await encode(header, needMaster(), rows())
  await setBackupTime(at)
  return { blob, at }
}

/** 先整份核对一遍再动现有数据，核对不过就什么都不改。secret 为备份时的管理员密码或恢复码 */
export async function openBackup(file: Blob, name: string, secret: string): Promise<{ at: number; count: number; apply: () => Promise<void> }> {
  const { header, start } = await readHeader(file)
  if (header.version > DB_VERSION) throw new Error('这份备份来自更新的版本，请先更新系统')
  const account = header.staff.find((s) => s.name === name.trim() && s.admin)
  const key = (account && (await unlock(account.lock, secret))) ?? (header.recovery && (await unlock(header.recovery, cleanCode(secret))))
  if (!key) throw new Error('备份里没有这个管理员，或者密码不对。请用做这份备份时的管理员姓名和密码，或当时的恢复码')
  let count = 0
  for await (const _ of decode(file, header, start, key)) count++
  return { at: header.at, count, apply: () => replaceAll(decode(file, header, start, key)) }
}
