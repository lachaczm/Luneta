import type { Change, EventItem, Turn, Msg } from '../shared.ts'
import type { Wire } from './rpc.ts'
import { trackAgents } from './agents.ts'

// Only app-server's public item fields go to the renderer. No raw frames or stderr.
export function clean(s: unknown, limit = 180000) {
  const text = String(s ?? '')
    .replace(
      /(?:sk-(?:proj-)?[a-zA-Z0-9_-]{10,}|Bearer\s+\S+|(?:https?):\/\/[^/\s]+:[^/\s]+@)/gi,
      '[ukryto]',
    )
    .replace(
      /((?:api[_-]?key|access[_-]?token|authorization|(?:XINGCHI|LUNETA)_[A-Z_]*KEY)["']?\s*[:=]\s*["']?)[^\s"',}]+/gi,
      '$1[ukryto]',
    )
    .replace(/\u001b\[[\d;]*[a-zA-Z]/g, '')
  return text.length > limit ? text.slice(0, limit) + '\n… [skrócono podgląd]' : text
}
export function problem(error: unknown) {
  const detail = error && typeof error === 'object' ? (error as Wire) : undefined
  const info = detail?.codexErrorInfo
  // The provider status can survive only in the tagged CodexErrorInfo variant.
  const status =
    detail?.httpStatusCode ??
    (info && typeof info === 'object'
      ? Object.values(info as Wire)
          .map((value) => value?.httpStatusCode)
          .find((n) => typeof n === 'number')
      : undefined)
  const msg = clean(detail ? detail.message : error, 450).replace(/https?:\/\/\S+/gi, '[adres usługi]')
  if (status === 503 || /\b503\b|service unavailable/i.test(msg))
    return 'Serwer dostawcy jest chwilowo niedostępny (HTTP 503).'
  if (status === 402 || /insufficient|quota|balance|billing|402\b/i.test(msg))
    return 'Brak dostępnych środków lub limitu. Sprawdź konto u dostawcy.'
  if (status === 401 || /unauthorized|401\b|invalid api key|authentication/i.test(msg))
    return 'Dostawca odrzucił uwierzytelnienie. Sprawdź klucz API lub logowanie w profilu CLI.'
  if (status === 403 || /\b403\b|forbidden/i.test(msg))
    return 'Dostawca odmówił dostępu (HTTP 403). Sprawdź uprawnienia do modelu.'
  if (status === 404 || /\b404\b|model_not_found/i.test(msg))
    return 'Nie znaleziono usługi lub modelu (HTTP 404). Sprawdź adres API i nazwę modelu.'
  if (status === 429 || /429\b|rate limit/i.test(msg))
    return 'Limit zapytań u dostawcy. Odczekaj chwilę przed kolejną próbą.'
  if ([500, 502, 504].includes(status) || /\b5(?:00|02|04)\b/.test(msg))
    return 'Usługa modelu jest chwilowo niedostępna. Spróbuj ponownie za moment.'
  if (
    /network|connection (reset|refused)|stream disconnected|time[d ]?out|error sending request/i.test(msg)
  )
    return 'Utracono połączenie z usługą modelu. Sprawdź sieć i spróbuj ponownie.'
  return msg || 'Nieznany błąd CLI.'
}
export const pretty = (x: unknown) =>
  typeof x === 'string' ? x : x == null ? '' : JSON.stringify(x, null, 2)
export const changes = (items: Wire[] = []): Change[] =>
  items.map((c) => ({
    path: clean(c.path),
    kind: c.kind?.type ?? 'update',
    diff: clean(c.diff, 600000),
    move: clean(c.kind?.move_path),
  }))
const output = (v: unknown) => clean(pretty(v), 90000)
function attachments(parts: Wire[]): NonNullable<Msg['attachments']> {
  const rows: NonNullable<Msg['attachments']> = []
  for (const part of parts) {
    if (part.type === 'text') continue
    const image = part.type === 'image' || part.type === 'localImage'
    const audio = part.type === 'audio' || part.type === 'localAudio'
    const fallback = image ? 'Obraz' : audio ? 'Nagranie' : 'Załącznik'
    // Remote inputs may contain signed URLs or entire data URIs. Only local
    // basenames and explicit display names belong in the chat transcript.
    const value =
      part.type === 'mention' || part.type === 'skill'
        ? part.name || part.path
        : part.type === 'localImage' || part.type === 'localAudio'
          ? part.path
          : ''
    const name =
      typeof value === 'string' && !/^(?:data:|https?:)/i.test(value)
        ? clean(value.split(/[\\/]/).at(-1), 220)
        : ''
    rows.push({ name: name || fallback, kind: image ? 'image' : 'file' })
  }
  return rows
}
export function makeTurn(t: Wire, threadId: string | undefined = t.threadId): Turn {
  const row: Turn = {
    id: t.id,
    threadId,
    status: t.status,
    start: t.startedAt ? t.startedAt * 1000 : Date.now(),
    end: t.completedAt ? t.completedAt * 1000 : undefined,
    messages: [],
    events: [],
  }
  for (const i of t.items || []) addItem(row, i, true)
  if (t.error) row.error = problem(t.error)
  return row
}
export function event(t: Turn, item: EventItem) {
  const prev = t.events.find((e) => e.id === item.id)
  if (prev) Object.assign(prev, item)
  else t.events.push(item)
}
export function addItem(t: Turn, i: Wire, done: boolean): boolean {
  const at = i.startedAtMs ?? i.completedAtMs ?? t.start
  const id = i.id
  if (!id) return false
  if (i.type === 'agentMessage' || i.type === 'userMessage') {
    const who = i.type === 'userMessage' ? 'user' : 'agent'
    const content: Wire[] = Array.isArray(i.content) ? i.content : []
    const files = attachments(content)
    const text = clean(
      who === 'agent'
        ? i.text
        : content
            .filter((e) => e.type === 'text')
            .map((e) => e.text)
            .join('\n'),
      500000,
    )
    const old =
      t.messages.find((m) => m.id === id) ||
      (who === 'user'
        ? t.messages.find(
            (m) =>
              (i.clientId && i.clientId === m.clientId) ||
              (m.id === 'local' && m.text.trim() === text.trim()) ||
              (m.id.startsWith('steer-') && !i.clientId && m.text === text),
          )
        : undefined)
    const msg: Msg = {
      id,
      who,
      text: text || clean(old?.text, 500000),
      at: i.startedAtMs ?? old?.at ?? at,
      live: who === 'agent' && !done,
      ...(who === 'user'
        ? {
            clientId: i.clientId || old?.clientId,
            attachments: files.length ? files : old?.attachments,
            steer: old?.steer ?? t.messages.some((m) => m.who === 'user' && m !== old),
          }
        : { phase: i.phase ? clean(i.phase, 64) : old?.phase }),
    }
    if (old) Object.assign(old, msg)
    else t.messages.push(msg)
    return true
  }
  const prev = t.events.find((e) => e.id === id)
  const base = {
    id,
    at: prev?.at ?? at,
    status: i.status || (done ? 'completed' : 'inProgress'),
    ms: i.durationMs,
  }
  switch (i.type) {
    case 'commandExecution':
      event(t, {
        ...base,
        kind: 'cmd',
        title: 'Polecenie',
        detail: clean(i.command),
        output: output(i.aggregatedOutput ?? prev?.output),
        code: i.exitCode,
      })
      break
    case 'fileChange':
      event(t, {
        ...base,
        kind: 'file',
        title: 'Edycja plików',
        files: i.changes?.length ? changes(i.changes) : (prev?.files ?? []),
        output: prev?.output,
      })
      break
    case 'plan':
      event(t, { ...base, kind: 'plan', title: 'Plan działania', detail: clean(i.text) })
      break
    case 'webSearch':
      event(t, {
        ...base,
        kind: 'tool',
        title: 'Wyszukiwanie w sieci',
        detail: clean(i.query),
        output: output(i.action),
      })
      break
    case 'dynamicToolCall':
    case 'mcpToolCall':
      event(t, {
        ...base,
        kind: 'tool',
        externalTitle: true,
        title: clean([i.server || i.namespace, i.tool].filter(Boolean).join(' / ')),
        detail: output(i.arguments),
        output: output(i.error ?? i.result?.content ?? i.result ?? i.contentItems ?? prev?.output),
      })
      break
    case 'functionCallOutput':
      event(t, {
        ...base,
        kind: 'tool',
        externalTitle: !!i.name,
        title: clean(i.name || 'Wynik narzędzia'),
        output: output(i.output),
      })
      break
    case 'collabAgentToolCall':
    case 'subAgentActivity':
      event(t, { ...base, kind: 'tool', ...trackAgents(t, i, clean) })
      break
    case 'imageView':
      event(t, { ...base, kind: 'tool', title: 'Podgląd obrazu', detail: clean(i.path) })
      break
    case 'contextCompaction':
      event(t, { ...base, kind: 'info', title: 'Skrócenie kontekstu' })
      break
    default:
      return false
  }
  return true
}
export function updateItem(t: Turn, method: string, p: Wire): boolean {
  const id = p.itemId
  const at = Date.now()
  if (method === 'item/started' || method === 'item/completed') {
    const done = method === 'item/completed'
    return addItem(
      t,
      {
        ...p.item,
        startedAtMs: p.item.startedAtMs ?? p.startedAtMs ?? (done ? undefined : at),
        completedAtMs: p.item.completedAtMs ?? p.completedAtMs ?? (done ? at : undefined),
      },
      done,
    )
  }
  if (method === 'item/agentMessage/delta') {
    let m = t.messages.find((m) => m.id === id)
    if (!m) {
      m = { id, who: 'agent', text: '', at, live: true }
      t.messages.push(m)
    }
    if (m.live && m.text.length < 500000) {
      // Rescan a short suffix to catch common credential formats split across
      // chunks, without repeatedly scanning the entire growing answer.
      const boundary = Math.max(0, m.text.length - 512)
      m.text = m.text.slice(0, boundary) + clean(m.text.slice(boundary) + p.delta, 500000 - boundary)
      return true
    }
    return false
  }
  if (method === 'turn/diff/updated') {
    t.diff = clean(p.diff, 900000)
    return true
  }
  if (method === 'turn/plan/updated') {
    if (!Array.isArray(p.plan)) return false
    t.steps = p.plan.map((row: Wire) => ({ step: clean(row.step, 3000), status: clean(row.status, 45) }))
    t.explanation = clean(p.explanation, 4500)
    return true
  }
  if (method === 'thread/tokenUsage/updated') {
    const usage = p.tokenUsage
    const total = usage?.total?.totalTokens,
      last = usage?.last?.totalTokens
    if (![total, last].every((n) => Number.isSafeInteger(n) && n >= 0)) return false
    const size = usage.modelContextWindow
    t.usage = { total, last, window: Number.isSafeInteger(size) && size > 0 ? size : null }
    return true
  }
  const item = t.events.find((e) => e.id === id)
  if (method === 'item/fileChange/patchUpdated') {
    event(t, {
      id,
      at: item?.at || at,
      kind: 'file',
      title: 'Edycja plików',
      status: item?.status || 'inProgress',
      files: changes(p.changes),
    })
    return true
  }
  if (!item) return false
  if (method === 'item/plan/delta') {
    item.detail = clean((item.detail || '') + p.delta)
    return true
  }
  if (
    method === 'item/commandExecution/outputDelta' ||
    method === 'item/fileChange/outputDelta' ||
    method === 'item/mcpToolCall/progress'
  ) {
    item.output = output((item.output || '') + (p.delta ?? p.message + '\n'))
    return true
  }
  return false
}
