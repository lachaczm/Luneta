import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { RemoteStore } from '../src/main/remote-store.ts'
const storage = {
  isEncryptionAvailable: () => true,
  encryptString: (s: string) => Buffer.from('encrypted:' + s),
  decryptString: (b: Buffer) => {
    const t = b.toString()
    if (!t.startsWith('encrypted:')) throw Error()
    return t.slice(10)
  },
}
test('remote request ledger survives restart and never treats interrupted dispatch as completed', () => {
  const root = mkdtempSync(join(tmpdir(), 'luneta-remote-'))
  try {
    const path = join(root, 'remote.bin'),
      a = new RemoteStore(path, storage)
    assert.equal(a.data.enabled, false)
    assert.equal(a.begin('device', 'request', 'payload'), undefined)
    const b = new RemoteStore(path, storage)
    assert.equal(b.begin('device', 'request', 'payload')?.state, 'dispatching')
    assert.throws(() => b.begin('device', 'request', 'changed'), /STALE/)
    const reply = { ok: true }
    b.finish('device', 'request', reply)
    const c = new RemoteStore(path, storage)
    assert.deepEqual(c.begin('device', 'request', 'payload')?.response, reply)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
test('corrupt private remote state is preserved and refuses writes', () => {
  const root = mkdtempSync(join(tmpdir(), 'luneta-remote-'))
  try {
    const path = join(root, 'remote.bin')
    writeFileSync(path, 'corrupt-data')
    const s = new RemoteStore(path, storage)
    assert.ok(s.error)
    assert.throws(() => s.save())
    assert.equal(readFileSync(path, 'utf8'), 'corrupt-data')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
test('remote store cannot persist pairing secrets without OS encryption', () => {
  const root = mkdtempSync(join(tmpdir(), 'luneta-remote-'))
  try {
    const s = new RemoteStore(join(root, 'remote.bin'), { ...storage, isEncryptionAvailable: () => false })
    assert.throws(() => s.save(), /Szyfrowanie/)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
