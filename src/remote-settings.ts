export type RemoteAction =
  | { action: 'read' | 'pair' }
  | { action: 'enable'; enabled: boolean }
  | { action: 'projects'; paths: string[] }
  | { action: 'approve' | 'revoke'; id: string }
export type RemoteSettings = {
  enabled: boolean
  configured: boolean
  status: string
  error: string
  push: boolean
  projects: { name: string; path: string; shared: boolean }[]
  devices: { id: string; name: string; approved: boolean; online: boolean; createdAt: number }[]
  pairing?: { text: string; qr: string; expiresAt: number }
}
