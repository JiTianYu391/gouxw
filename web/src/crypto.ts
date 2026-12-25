/**
 * 密码和图片加密。
 *
 * 全库共用一把随机的主密钥，扫描图用它加密后才存进浏览器。密码本身不保存：
 * 每个账号把主密钥（考生是自己的成绩密钥）用“由密码推出的密钥”再包一层，能解开就说明密码正确。
 */

export interface Sealed { iv: Uint8Array<ArrayBuffer>; data: Uint8Array<ArrayBuffer> }
/** 一把被密码包住的密钥 */
export interface Lock { salt: Uint8Array<ArrayBuffer>; iterations: number; key: Sealed }

const ITERATIONS = 600_000
/** 初始密码就是准考证号，人人都知道，多算也没有意义；批量导入时才不会等很久 */
const INITIAL_ITERATIONS = 1000

const random = (n: number) => crypto.getRandomValues(new Uint8Array(n))
const AES = { name: 'AES-GCM', length: 256 }

export const newKey = () => crypto.subtle.generateKey(AES, true, ['encrypt', 'decrypt'])
export const exportKey = async (key: CryptoKey) => new Uint8Array(await crypto.subtle.exportKey('raw', key))
export const importKey = (raw: Uint8Array<ArrayBuffer>) => crypto.subtle.importKey('raw', raw, AES, true, ['encrypt', 'decrypt'])

export async function seal(key: CryptoKey, data: Uint8Array<ArrayBuffer>, about?: string): Promise<Sealed> {
  const iv = random(12)
  return { iv, data: new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: context(about) }, key, data)) }
}
/** 密钥不对，或内容被改过，都会报错 */
export async function unseal(key: CryptoKey, { iv, data }: Sealed, about?: string): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: context(about) }, key, data))
}
const context = (about = '') => new TextEncoder().encode(about)

async function derive(password: string, salt: Uint8Array<ArrayBuffer>, iterations: number) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password.normalize('NFKC')), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, base, AES, false, ['encrypt', 'decrypt'])
}
export async function lock(key: CryptoKey, password: string, initial = false): Promise<Lock> {
  const salt = random(16)
  const iterations = initial ? INITIAL_ITERATIONS : ITERATIONS
  return { salt, iterations, key: await seal(await derive(password, salt, iterations), await exportKey(key)) }
}
/** 密码不对返回 null */
export async function unlock(l: Lock, password: string): Promise<CryptoKey | null> {
  try {
    return await importKey(await unseal(await derive(password, l.salt, l.iterations), l.key))
  } catch {
    return null
  }
}

/** 恢复码 20 个字符，约 100 位随机，去掉易混的 0 O 1 I */
const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'
export const newRecoveryCode = () => (Array.from(random(20), (b) => ALPHABET[b % 32]).join('').match(/.{5}/g) as string[]).join('-')
export const cleanCode = (code: string) => code.toUpperCase().replace(/[^2-9A-Z]/g, '')

export const MIN_PASSWORD = 8
/** 返回不合格的原因，合格返回 null */
export function passwordProblem(password: string, name: string): string | null {
  if (password.length < MIN_PASSWORD) return `密码至少 ${MIN_PASSWORD} 位`
  if (password.trim() !== password) return '密码的开头和结尾不能是空格'
  if (password === name || /^(.)\1+$/.test(password) || '01234567890123456789'.includes(password) || '98765432109876543210'.includes(password)) return '这个密码太容易猜到，请换一个'
  return null
}
