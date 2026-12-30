// Shared contract for the Windows host, relay and Android companion. No secrets belong in views.
import type { Approval, Model, Turn } from './shared.ts'
export const remoteProtocol = 1 as const
export const remoteFrameLimit = 1024 * 1024
export const remoteAttachmentLimits = {
  version: 1,
  maxImageBytes: 10 * 1024 * 1024,
  maxFileBytes: 20 * 1024 * 1024,
  maxMessageBytes: 32 * 1024 * 1024,
  maxAttachments: 6,
  chunkBytes: 192 * 1024,
  maxChunks: 512,
  deviceBytes: 128 * 1024 * 1024,
  hostBytes: 512 * 1024 * 1024,
  deviceUploads: 24,
  hostUploads: 96,
  ttlMs: 24 * 60 * 60 * 1000,
  imageMimeTypes: ['image/png', 'image/jpeg', 'image/webp'],
} as const
export type RemoteAttachment = {
  id: string
  name: string
  mime: string
  kind: 'image' | 'file'
  size: number
  received: number
  state: 'uploading' | 'ready' | 'submitted'
  expiresAt: number
  requestId?: string
}
export type RemotePairing = {
  v: 1
  relay: string
  hostId: string
  deviceId: string
  token: string
  secret: string
  expiresAt: number
}
export type RemoteProject = { id: string; name: string }
export type RemoteTab = { id: string; projectId: string; title: string; status: string; waiting: number }
export type RemoteChat = {
  tabId: string
  projectId: string
  thread: string
  title: string
  status: string
  model: string
  effort: string
  models: Model[]
  turns: Pick<Turn, 'id' | 'status' | 'start' | 'end' | 'messages' | 'events' | 'error'>[]
  approvals: Approval[]
  older: boolean
  active: string
  online: boolean
}
export type RemoteView = {
  sequence: number
  full?: boolean
  turnIds?: string[]
  paired: boolean
  capabilities?: { attachments: typeof remoteAttachmentLimits }
  host: { name: string; version: string; profileId: string; profileName: string }
  projects: RemoteProject[]
  tabs: RemoteTab[]
  selectedTabId: string
  chat: RemoteChat | null
}
export type RemoteMethod =
  | 'state'
  | 'projects'
  | 'select'
  | 'history'
  | 'open'
  | 'fresh'
  | 'older'
  | 'send'
  | 'attachment.begin'
  | 'attachment.chunk'
  | 'attachment.status'
  | 'attachment.finish'
  | 'attachment.cancel'
  | 'steer'
  | 'stop'
  | 'decide'
  | 'model'
  | 'request.status'
  | 'push.register'
  | 'notification.open'
export type RemoteRequest = {
  v: 1
  type: 'request'
  id: string
  method: RemoteMethod
  params?: Record<string, unknown>
}
export type RemoteResponse =
  | { v: 1; type: 'response'; id: string; ok: true; result: unknown }
  | { v: 1; type: 'response'; id: string; ok: false; error: { code: string; message: string } }
export type RemoteEvent = {
  v: 1
  type: 'event'
  event: 'state' | 'paired' | 'notice' | 'revoked' | 'chunk'
  data: unknown
}
export type RemoteMessage = RemoteRequest | RemoteResponse | RemoteEvent
export type RelayHostFrame =
  | { type: 'register'; deviceId: string; tokenHash: string; expiresAt: number | null }
  | { type: 'revoke'; deviceId: string }
  | { type: 'send'; deviceId: string; data: string }
  | { type: 'push'; deviceId: string; eventId: string; kind: 'completed' | 'approval'; token?: string }
  | { type: 'push.register'; deviceId: string; token: string; language?: string }
export type RelayNotice =
  | { type: 'connected' | 'disconnected'; deviceId: string }
  | { type: 'message'; deviceId: string; data: string }
  | { type: 'ready' }
  | { type: 'error'; message: string }
