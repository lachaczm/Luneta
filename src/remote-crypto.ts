import sodium from 'libsodium-wrappers-sumo'
import { remoteFrameLimit, type RemoteMessage } from './remote-protocol.ts'
export type CipherOptions = {
  role: 'host' | 'device'
  hostId: string
  deviceId: string
  secret: string
  send: (frame: string) => void
  onMessage: (message: RemoteMessage) => void | Promise<void>
  onReady?: () => void
  onError?: (error: Error) => void
}
const encode = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64url')
function decode(value: unknown, length?: number) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]+$/.test(value) || value.length > remoteFrameLimit)
    throw Error('Invalid encrypted frame')
  const bytes = new Uint8Array(Buffer.from(value, 'base64url'))
  if ((length !== undefined && bytes.length !== length) || encode(bytes) !== value)
    throw Error('Invalid encrypted frame')
  return bytes
}
export async function createRemoteCipher(options: CipherOptions) {
  await sodium.ready
  const root = decode(options.secret, 32),
    host = options.role === 'host'
  const outgoingKey = sodium.crypto_kdf_derive_from_key(32, host ? 1 : 2, 'Luneta01', root)
  const incomingKey = sodium.crypto_kdf_derive_from_key(32, host ? 2 : 1, 'Luneta01', root)
  sodium.memzero(root)
  const nonce = encode(sodium.randombytes_buf(32))
  let remoteNonce = '',
    outgoing: any,
    incoming: any,
    started = false,
    closed = false,
    ready = false
  const waiting: RemoteMessage[] = []
  const emit = (frame: unknown) => {
    if (!closed) options.send(JSON.stringify(frame))
  }
  const aad = (role: string) =>
    sodium.from_string(
      [
        'LunetaRemote/1',
        options.hostId,
        options.deviceId,
        host ? nonce : remoteNonce,
        host ? remoteNonce : nonce,
        role,
      ].join('\n'),
    )
  function close() {
    if (closed) return
    closed = true
    waiting.length = 0
    sodium.memzero(outgoingKey)
    sodium.memzero(incomingKey)
    outgoing = incoming = undefined
  }
  function fail() {
    close()
    options.onError?.(Error('Nie można potwierdzić szyfrowanego połączenia. Sparuj urządzenie ponownie.'))
  }
  function send(message: RemoteMessage) {
    if (closed) throw Error('Connection closed')
    if (!ready) {
      if (waiting.length >= 32) throw Error('Connection queue full')
      waiting.push(message)
      return
    }
    const text = JSON.stringify(message)
    if (Buffer.byteLength(text) > 512 * 1024) throw Error('Message too large')
    emit({
      kind: 'data',
      body: encode(
        sodium.crypto_secretstream_xchacha20poly1305_push(
          outgoing,
          sodium.from_string(text),
          aad(options.role),
          sodium.crypto_secretstream_xchacha20poly1305_TAG_MESSAGE,
        ),
      ),
    })
  }
  function start() {
    if (started || closed) return
    started = true
    emit({ kind: 'hello', nonce })
  }
  async function receive(text: string) {
    if (closed) return
    try {
      if (!started || typeof text !== 'string' || Buffer.byteLength(text) > remoteFrameLimit)
        throw Error('Invalid frame')
      const value = JSON.parse(text)
      if (value.kind === 'hello') {
        if (remoteNonce) throw Error('Duplicate hello')
        remoteNonce = encode(decode(value.nonce, 32))
        const push = sodium.crypto_secretstream_xchacha20poly1305_init_push(outgoingKey)
        outgoing = push.state
        emit({ kind: 'stream', header: encode(push.header) })
      } else if (value.kind === 'stream') {
        if (!remoteNonce || incoming || !outgoing) throw Error('Unexpected stream')
        incoming = sodium.crypto_secretstream_xchacha20poly1305_init_pull(
          decode(value.header, sodium.crypto_secretstream_xchacha20poly1305_HEADERBYTES),
          incomingKey,
        )
        ready = true
        for (const item of waiting.splice(0)) send(item)
        options.onReady?.()
      } else if (value.kind === 'data') {
        if (!ready) throw Error('Unexpected data')
        const plain = sodium.crypto_secretstream_xchacha20poly1305_pull(
          incoming,
          decode(value.body),
          aad(host ? 'device' : 'host'),
        )
        if (!plain || plain.tag !== sodium.crypto_secretstream_xchacha20poly1305_TAG_MESSAGE)
          throw Error('Invalid stream')
        const message = JSON.parse(sodium.to_string(plain.message))
        if (!message || message.v !== 1 || !['request', 'response', 'event'].includes(message.type))
          throw Error('Invalid protocol')
        await options.onMessage(message)
      } else throw Error('Unknown frame')
    } catch {
      fail()
    }
  }
  return { start, receive, send, close }
}
