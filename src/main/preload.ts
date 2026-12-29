import type { UpdateState } from '../updates.ts'
import { contextBridge, ipcRenderer } from 'electron'
import type { Attachment, Bridge, ViewPacket } from '../shared.ts'
type SelectedImage = Attachment | { name: string; webp: Uint8Array<ArrayBuffer> }
async function finishImage(tabId: string, item: SelectedImage): Promise<Attachment> {
  if (!('webp' in item)) return item
  const blob = new Blob([item.webp], { type: 'image/webp' })
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(blob)
  } catch {
    throw Error('Nie można odczytać pliku WebP.')
  }
  try {
    if (bitmap.width * bitmap.height > 40e6) throw Error('Rozdzielczość przekracza 40 megapikseli.')
    const ratio = Math.min(1, 96 / Math.max(bitmap.width, bitmap.height))
    const canvas = new OffscreenCanvas(
      Math.max(1, Math.round(bitmap.width * ratio)),
      Math.max(1, Math.round(bitmap.height * ratio)),
    )
    const ctx = canvas.getContext('2d')
    if (!ctx) throw Error('Nie można utworzyć miniatury.')
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    const png = new Uint8Array(await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer())
    return ipcRenderer.invoke('pasteImage', tabId, item.webp, item.name, png)
  } finally {
    bitmap.close()
  }
}
const bridge: Bridge = {
  remote: (action) => ipcRenderer.invoke('remote', action),
  language: (choice) => ipcRenderer.invoke('language', choice),
  update: (action) => ipcRenderer.invoke('update', action),
  onUpdate(fn) {
    const listener = (_event: unknown, state: UpdateState) => fn(state)
    ipcRenderer.on('updateState', listener)
    return () => {
      ipcRenderer.off('updateState', listener)
    }
  },
  profile: (action) => ipcRenderer.invoke('profile', action),
  subscribe(fn) {
    const listener = (_event: unknown, packet: ViewPacket) => fn(packet)
    ipcRenderer.on('view', listener)
    return () => {
      ipcRenderer.off('view', listener)
    }
  },
  read: (...args) => ipcRenderer.invoke('read', ...args),
  pick: (...args) => ipcRenderer.invoke('pick', ...args),
  open: (...args) => ipcRenderer.invoke('open', ...args),
  forget: (...args) => ipcRenderer.invoke('forget', ...args),
  fresh: (...args) => ipcRenderer.invoke('fresh', ...args),
  resume: (...args) => ipcRenderer.invoke('resume', ...args),
  continueChat: (...args) => ipcRenderer.invoke('continueChat', ...args),
  history: (...args) => ipcRenderer.invoke('history', ...args),
  refresh: (...args) => ipcRenderer.invoke('refresh', ...args),
  more: (...args) => ipcRenderer.invoke('more', ...args),
  older: (...args) => ipcRenderer.invoke('older', ...args),
  draft: (...args) => ipcRenderer.invoke('draft', ...args),
  enqueue: (...args) => ipcRenderer.invoke('enqueue', ...args),
  send: (...args) => ipcRenderer.invoke('send', ...args),
  steer: (...args) => ipcRenderer.invoke('steer', ...args),
  stop: (...args) => ipcRenderer.invoke('stop', ...args),
  decide: (...args) => ipcRenderer.invoke('decide', ...args),
  reconnect: (...args) => ipcRenderer.invoke('reconnect', ...args),
  selectTab: (...args) => ipcRenderer.invoke('selectTab', ...args),
  closeTab: (...args) => ipcRenderer.invoke('closeTab', ...args),
  control: (...args) => ipcRenderer.invoke('control', ...args),
  organize: (...args) => ipcRenderer.invoke('organize', ...args),
  clearDrafts: (...args) => ipcRenderer.invoke('clearDrafts', ...args),
  prefs: (...args) => ipcRenderer.invoke('prefs', ...args),
  copy: (...args) => ipcRenderer.invoke('copy', ...args),
  files: (...args) => ipcRenderer.invoke('files', ...args),
  pasteImage: async (id, data) => finishImage(id, await ipcRenderer.invoke('pasteImage', id, data)),
  pickImages: async (id) => {
    const items: SelectedImage[] = await ipcRenderer.invoke('pickImages', id)
    const out: Attachment[] = []
    for (const item of items) out.push(await finishImage(id, item))
    return out
  },
  exportChat: (...args) => ipcRenderer.invoke('exportChat', ...args),
}
contextBridge.exposeInMainWorld('luneta', bridge)
