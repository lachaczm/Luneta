import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRemoteCipher } from '../src/remote-crypto.ts'
import type { RemoteMessage } from '../src/remote-protocol.ts'
const base = {
  hostId: '11111111-1111-4111-8111-111111111111',
  deviceId: '22222222-2222-4222-8222-222222222222',
  secret: Buffer.alloc(32, 7).toString('base64url'),
}
async function pair() {
  const frames: { to: 'host' | 'device'; text: string }[] = [],
    hostMessages: RemoteMessage[] = [],
    deviceMessages: RemoteMessage[] = [],
    errors: Error[] = []
  const host = await createRemoteCipher({
    ...base,
    role: 'host',
    send: (text) => frames.push({ to: 'device', text }),
    onMessage: (m) => {
      hostMessages.push(m)
    },
    onError: (e) => errors.push(e),
  })
  const device = await createRemoteCipher({
    ...base,
    role: 'device',
    send: (text) => frames.push({ to: 'host', text }),
    onMessage: (m) => {
      deviceMessages.push(m)
    },
    onError: (e) => errors.push(e),
  })
  async function drain() {
    while (frames.length) {
      const frame = frames.shift()!
      await (frame.to === 'host' ? host : device).receive(frame.text)
    }
  }
  host.start()
  device.start()
  await drain()
  return { host, device, drain, frames, hostMessages, deviceMessages, errors }
}
test('remote streams interoperate in both directions without plaintext on transport', async () => {
  const p = await pair(),
    request = { v: 1, type: 'request', id: 'first', method: 'state' } as const
  p.device.send(request)
  assert.ok(!p.frames[0].text.includes('request'))
  await p.drain()
  assert.deepEqual(p.hostMessages, [request])
  const event = { v: 1, type: 'event', event: 'notice', data: 'Żółć Кириллица' } as const
  p.host.send(event)
  await p.drain()
  assert.deepEqual(p.deviceMessages, [event])
  assert.equal(p.errors.length, 0)
  p.host.close()
  p.device.close()
})
test('remote streams reject a repeated record and close the channel', async () => {
  const p = await pair()
  p.device.send({ v: 1, type: 'request', id: 'x', method: 'state' })
  const frame = p.frames[0].text
  await p.drain()
  await p.host.receive(frame)
  assert.equal(p.hostMessages.length, 1)
  assert.equal(p.errors.length, 1)
  assert.throws(() => p.host.send({ v: 1, type: 'event', event: 'notice', data: null }))
})
test('remote streams reject malformed ordering before messages can reach the application', async () => {
  let failed = 0,
    received = 0
  const host = await createRemoteCipher({
    ...base,
    role: 'host',
    send() {},
    onMessage() {
      received++
    },
    onError() {
      failed++
    },
  })
  host.start()
  await host.receive(JSON.stringify({ kind: 'data', body: 'AAAA' }))
  assert.equal(failed, 1)
  assert.equal(received, 0)
})
test('remote streams bind each connection to fresh nonces', async () => {
  const a = await pair()
  a.device.send({ v: 1, type: 'request', id: 'old', method: 'state' })
  const old = a.frames[0].text
  const b = await pair()
  await b.host.receive(old)
  assert.equal(b.hostMessages.length, 0)
  assert.equal(b.errors.length, 1)
  a.host.close()
  a.device.close()
  b.device.close()
})
