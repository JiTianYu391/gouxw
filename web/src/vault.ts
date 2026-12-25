import { type Sealed, seal, unseal } from './crypto'

/** 主密钥只在员工登录期间留在内存里。考生登录时没有它，读不出任何扫描图 */
let master: CryptoKey | null = null
export const setMaster = (key: CryptoKey | null) => (master = key)
export function needMaster(): CryptoKey {
  if (!master) throw new Error('请先用管理员、出卷人或阅卷人账号登录')
  return master
}

const bytes = async (b: Blob) => new Uint8Array(await b.arrayBuffer())
export const sealImage = async (b: Blob): Promise<Sealed> => seal(needMaster(), await bytes(b))
/** 阶段④以前存的图没有加密，登录后会补上；补完之前也能看 */
export const openImage = async (v: Sealed | Blob): Promise<Blob> => (v instanceof Blob ? v : new Blob([await unseal(needMaster(), v)], { type: 'image/jpeg' }))
