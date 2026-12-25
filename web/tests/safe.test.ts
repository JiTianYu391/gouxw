import { describe, expect, it } from 'vitest'
import { decode, encode, pack, readHeader, unpack } from '../src/backup-file'
import { cleanCode, exportKey, lock, newKey, newRecoveryCode, passwordProblem, seal, unlock, unseal } from '../src/crypto'
import type { Row } from '../src/store'

describe('密码', () => {
  it('对的密码能解开，错的不行；存下的内容里没有密码', async () => {
    const key = await newKey()
    const l = await lock(key, 'correct horse')
    expect(l.iterations).toBeGreaterThanOrEqual(600_000)
    expect(await exportKey((await unlock(l, 'correct horse'))!)).toEqual(await exportKey(key))
    expect(await unlock(l, 'correct horsf')).toBeNull()
    expect(new TextDecoder().decode(await pack(l))).not.toContain('correct')
  })
  it('同一个密码每次存出来都不同', async () => {
    const key = await newKey()
    expect((await lock(key, '0413', true)).key.data).not.toEqual((await lock(key, '0413', true)).key.data)
  })
  it('恢复码不分大小写和横线', async () => {
    const code = newRecoveryCode()
    expect(code).toMatch(/^([2-9A-HJ-NP-Z]{5}-){3}[2-9A-HJ-NP-Z]{5}$/)
    expect(await unlock(await lock(await newKey(), cleanCode(code), true), cleanCode(` ${code.toLowerCase().replaceAll('-', ' ')}`))).not.toBeNull()
  })
  it('太短和太好猜的不收', () => {
    expect(passwordProblem('0413', '0413')).toContain('至少')
    expect(passwordProblem('12345678', '王老师')).toContain('太容易猜到')
    expect(passwordProblem('aaaaaaaa', '王老师')).toContain('太容易猜到')
    expect(passwordProblem('hao-mima-88', '王老师')).toBeNull()
  })
})

describe('加密内容', () => {
  it('换了密钥、换了用途或改了一个字节都解不开', async () => {
    const [a, b] = [await newKey(), await newKey()]
    const s = await seal(a, new Uint8Array([1, 2, 3]), '甲')
    expect(await unseal(a, s, '甲')).toEqual(new Uint8Array([1, 2, 3]))
    await expect(unseal(b, s, '甲')).rejects.toThrow()
    await expect(unseal(a, s, '乙')).rejects.toThrow()
    s.data[0] ^= 1
    await expect(unseal(a, s, '甲')).rejects.toThrow()
  })
})

describe('备份文件', () => {
  const rows: Row[] = [
    { store: 'questions', key: 'q', value: { id: 'q', stem: '题干“引号”\n第二行', n: 1.5, none: null } },
    { store: 'scans', key: 's', value: { id: 's', view: { iv: new Uint8Array([9]), data: new Uint8Array(5000).fill(7) } } },
    { store: 'failed', key: 'f', value: { id: 'f', source: new Blob(['图'], { type: 'image/jpeg' }) } },
  ]
  async function* list() { yield* rows }
  const header = { id: 'h', version: 4, at: 1, staff: [], recovery: null }
  const read = async (file: Blob, key: CryptoKey) => {
    const h = await readHeader(file)
    const out: Row[] = []
    for await (const r of decode(file, h.header, h.start, key)) out.push(r)
    return out
  }
  it('原样还原，文字、数字、字节和图片都不变', async () => {
    const key = await newKey()
    const back = await read(await encode(header, key, list()), key)
    expect(back.slice(0, 2)).toEqual(rows.slice(0, 2))
    const source = (back[2].value as { source: Blob }).source
    expect([source.type, await source.text()]).toEqual(['image/jpeg', '图'])
    expect(unpack(await pack({ a: [new Uint8Array(0)] }))).toEqual({ a: [new Uint8Array(0)] })
  })
  it('截短、改动、密钥不对或不是备份文件都拒绝', async () => {
    const key = await newKey()
    const file = await encode(header, key, list())
    const bytes = new Uint8Array(await file.arrayBuffer())
    expect(new TextDecoder().decode(bytes)).not.toContain('题干')
    for (const n of [1, 40, 3000, 5200]) await expect(read(file.slice(0, file.size - n), key)).rejects.toThrow('不完整')
    const changed = bytes.slice()
    changed[changed.length - 2000] ^= 1
    await expect(read(new Blob([changed]), key)).rejects.toThrow('改动')
    await expect(read(new Blob([bytes, 'x']), key)).rejects.toThrow('改动')
    await expect(read(file, await newKey())).rejects.toThrow()
    await expect(readHeader(new Blob(['PK 别的文件']))).rejects.toThrow('不是本系统的备份文件')
  })
})
