import assert from 'node:assert/strict'
import { randomUUID, randomBytes, createHash } from 'node:crypto'
import WebSocket from 'ws'
const base = process.env.LUNETA_RELAY_TEST_URL || 'http://127.0.0.1:8787'
const hostId = randomUUID(),
  deviceId = randomUUID(),
  hostToken = randomBytes(32).toString('base64url'),
  deviceToken = randomBytes(32).toString('base64url')
const wsBase = base.replace(/^http/, 'ws') + '/v1/hosts/' + hostId
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const sockets = []
async function connect(url, token) {
  const socket = new WebSocket(url, { headers: { Authorization: 'Bearer ' + token } })
  sockets.push(socket)
  socket.messages = []
  socket.on('message', (d) => socket.messages.push(d.toString()))
  socket.on('error', () => {})
  await new Promise((resolve, reject) => {
    socket.once('open', resolve)
    socket.once('error', reject)
  })
  return socket
}
async function next(socket, predicate = () => true) {
  const end = Date.now() + 7000
  while (Date.now() < end) {
    const i = socket.messages.findIndex(predicate)
    if (i >= 0) return socket.messages.splice(i, 1)[0]
    await sleep(25)
  }
  throw Error('Expected relay message not received')
}
async function reject(url, token, expected) {
  const socket = new WebSocket(url, { headers: { Authorization: 'Bearer ' + token } })
  socket.on('error', () => {})
  const status = await new Promise((resolve, reject) => {
    socket.once('unexpected-response', (_, res) => {
      resolve(res.statusCode)
      res.resume()
      socket.terminate()
    })
    socket.once('open', () => reject(Error('Unauthorized connection opened')))
  })
  assert.equal(status, expected)
}
try {
  const health = await (await fetch(base + '/health')).json()
  assert.equal(health.protocol, 1)
  const host = await connect(wsBase, hostToken)
  await next(host, (x) => JSON.parse(x).type === 'ready')
  await reject(wsBase, randomBytes(32).toString('base64url'), 401)
  host.send(
    JSON.stringify({
      type: 'register',
      deviceId,
      tokenHash: createHash('sha256').update(deviceToken).digest('hex'),
      expiresAt: Date.now() + 300000,
    }),
  )
  await sleep(100)
  await reject(wsBase + '/devices/' + deviceId, randomBytes(32).toString('base64url'), 401)
  const phone = await connect(wsBase + '/devices/' + deviceId, deviceToken)
  await next(host, (x) => JSON.parse(x).type === 'connected')
  phone.send('opaque-ciphertext')
  const incoming = JSON.parse(await next(host, (x) => JSON.parse(x).type === 'message'))
  assert.equal(incoming.data, 'opaque-ciphertext')
  assert.equal(incoming.deviceId, deviceId)
  host.send(JSON.stringify({ type: 'send', deviceId, data: 'opaque-reply' }))
  assert.equal(await next(phone), 'opaque-reply')
  const second = await connect(wsBase + '/devices/' + deviceId, deviceToken)
  await sleep(100)
  host.send(JSON.stringify({ type: 'send', deviceId, data: 'new-socket-only' }))
  assert.equal(await next(second), 'new-socket-only')
  assert.ok(phone.readyState !== WebSocket.OPEN)
  host.send(JSON.stringify({ type: 'revoke', deviceId }))
  await sleep(150)
  assert.ok(second.readyState !== WebSocket.OPEN)
  await reject(wsBase + '/devices/' + deviceId, deviceToken, 401)
  console.log('PASS relay auth, opaque routing, replacement sockets, revocation, health')
} finally {
  for (const socket of sockets) socket.terminate()
}
