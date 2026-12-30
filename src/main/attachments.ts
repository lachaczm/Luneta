import { randomUUID } from 'node:crypto'
import { isAbsolute, resolve, relative, basename } from 'node:path'
import { realpathSync, statSync } from 'node:fs'
import type { Draft, Attachment } from '../shared.ts'
import type { Wire } from './rpc.ts'

export type Asset = { tabId: string; meta: Attachment; url?: string; path?: string }
export const maxImage = 10485760
export function filePath(project: string, name: string) {
  if (!project || !name || isAbsolute(name) || name.includes(':') || name.includes('\0'))
    throw Error('Nieprawidłowa ścieżka pliku.')
  const root = realpathSync(project),
    file = realpathSync(resolve(root, name)),
    rel = relative(root, file)
  if (!rel || /^\.\.(?:[\\/]|$)/.test(rel) || isAbsolute(rel) || !statSync(file).isFile())
    throw Error('Plik musi należeć do projektu.')
  return rel
}
export class Attachments {
  entries = new Map<string, Asset>()
  private issued = new Map<string, number>()
  prune(used: Set<string>) {
    for (const key of this.entries.keys()) {
      if (used.has(key)) this.issued.delete(key)
      else if (Date.now() - (this.issued.get(key) || 0) > 60000) {
        this.entries.delete(key)
        this.issued.delete(key)
      }
    }
  }
  image(tabId: string, name: string, bytes: Uint8Array, preview: string) {
    if (!bytes.byteLength || bytes.byteLength > maxImage) throw Error('Obraz może mieć maksymalnie 10 MB.')
    const b = Buffer.from(bytes),
      tag = b.subarray(0, 12).toString('hex')
    const mime = tag.startsWith('89504e470d0a1a0a')
      ? 'png'
      : tag.startsWith('ffd8ff')
        ? 'jpeg'
        : /^52494646.{8}57454250/.test(tag)
          ? 'webp'
          : ''
    if (!mime || !preview) throw Error('Wybierz poprawny plik PNG, JPG lub WebP.')
    const meta: Attachment = {
      id: randomUUID(),
      kind: 'image',
      name: basename(name).slice(0, 200),
      preview,
    }
    const url = 'data:image/' + mime + ';base64,' + b.toString('base64')
    if (
      [...this.entries.values()].reduce((n, a) => n + (a.url?.length || 0), url.length) >
      128 * 1024 * 1024
    )
      throw Error('Za dużo obrazów w pamięci. Usuń niepotrzebne załączniki.')
    this.issued.set(meta.id, Date.now())
    this.entries.set(meta.id, { tabId, meta, url })
    return meta
  }
  file(tabId: string, project: string, path: string) {
    const name = filePath(project, path)
    const id = 'file-' + tabId + '-' + name
    const meta: Attachment = { id, name, kind: 'file' }
    this.issued.set(id, Date.now())
    this.entries.set(id, { tabId, meta })
    return meta
  }
  importedFile(tabId: string, project: string, path: string, name: string) {
    const relative = filePath(project, path)
    const meta: Attachment = { id: randomUUID(), name, kind: 'file' }
    this.issued.set(meta.id, Date.now())
    this.entries.set(meta.id, { tabId, meta, path: relative })
    return meta
  }
  validate(tabId: string, d: Draft) {
    if (
      typeof d?.text !== 'string' ||
      d.text.length > 100000 ||
      typeof d.model !== 'string' ||
      d.model.length > 200 ||
      typeof d.effort !== 'string' ||
      d.effort.length > 60 ||
      (d.attachments !== undefined && (!Array.isArray(d.attachments) || d.attachments.length > 6))
    )
      throw Error('Nieprawidłowy szkic lub zbyt wiele załączników.')
    const attachments = (d.attachments || []).map((a) => {
      const saved = this.entries.get(a.id)
      if (!saved || saved.tabId !== tabId) throw Error('Dodaj ponownie załącznik do właściwej karty.')
      return saved.meta
    })
    return {
      text: d.text,
      model: d.model,
      effort: d.effort,
      target: typeof d.target === 'string' ? d.target.slice(0, 120) : undefined,
      attachments,
    }
  }
  input(tabId: string, project: string, d: Draft): Wire[] {
    return this.validate(tabId, d).attachments.map((a) => {
      if (a.kind === 'file')
        return {
          type: 'mention',
          name: a.name,
          path: resolve(project, filePath(project, this.entries.get(a.id)?.path || a.name)),
        }
      const url = this.entries.get(a.id)?.url
      if (!url) throw Error('Dodaj obraz ponownie.')
      return { type: 'image', url }
    })
  }
}
