import { mkdtemp, rm, stat } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { decryptSecret, encryptSecret, hashPassword, loadOrCreateMasterKey, verifyPassword } from '../src/lib/crypto'

let tempDir: string | undefined

afterEach(async () => {
  if (tempDir) {
    await rm(tempDir, { recursive: true, force: true })
    tempDir = undefined
  }
})

describe('加密基础能力', () => {
  it('AES-256-GCM 密钥可往返加解密，并拒绝错误密钥或篡改', async () => {
    tempDir = await mkdtemp(path.join(os.tmpdir(), 'rewards-console-crypto-'))
    const key = await loadOrCreateMasterKey(tempDir)
    const otherKey = await loadOrCreateMasterKey(tempDir, Buffer.alloc(32, 7))
    const encrypted = encryptSecret('hello secrets 🔐', key)
    expect(encrypted).not.toContain('hello secrets')
    expect(encrypted.startsWith('v1:')).toBe(true)
    expect(decryptSecret(encrypted, key)).toBe('hello secrets 🔐')
    expect(() => decryptSecret(encrypted, otherKey)).toThrow()
    const parts = encrypted.split(':')
    parts[3] = `${parts[3]!.slice(0, -2)}xx`
    expect(() => decryptSecret(parts.join(':'), key)).toThrow()
  })

  it('创建持久化、仅属主可读写的主密钥文件', async () => {
    tempDir = await mkdtemp(path.join(os.tmpdir(), 'rewards-console-key-'))
    const first = await loadOrCreateMasterKey(tempDir)
    expect(first).toHaveLength(32)
    const info = await stat(path.join(tempDir, 'master.key'))
    expect(info.mode & 0o777).toBe(0o600)
    const second = await loadOrCreateMasterKey(tempDir)
    expect(second.equals(first)).toBe(true)
  })

  it('使用随机盐哈希密码并校验', () => {
    const first = hashPassword('a long password')
    const second = hashPassword('a long password')
    expect(first).not.toBe(second)
    expect(first).not.toContain('a long password')
    expect(verifyPassword('a long password', first)).toBe(true)
    expect(verifyPassword('a longer password', first)).toBe(false)
    expect(verifyPassword('x', 'not-a-hash')).toBe(false)
  })
})
