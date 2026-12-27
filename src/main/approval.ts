import { randomUUID } from 'node:crypto'
import type { Approval, Change, Turn } from '../shared.ts'
import type { Wire } from './rpc.ts'
import { clean, pretty } from './items.ts'

export function completeFiles(files?: Change[]) {
  return (
    !!files?.length &&
    files.every(
      (f) =>
        !!f.path &&
        !/\[ukryto\]|\[skrócono podgląd\]|[\u202A-\u202E\u2066-\u2069]/.test(
          f.path + f.diff + (f.move || ''),
        ),
    )
  )
}

export function prompt(msg: Wire, t: Turn, project: string): Approval | null {
  const p = msg.params,
    itemId = p.itemId || p.callId
  const item = t.events.find((e) => e.id === itemId)
  const common = {
    key: randomUUID(),
    reason: clean(p.reason),
    itemId,
    cwd: clean(p.cwd || project),
    canAllow: true,
  }
  switch (msg.method) {
    case 'execCommandApproval':
    case 'item/commandExecution/requestApproval': {
      const cmd = Array.isArray(p.command) ? pretty(p.command) : p.command || item?.detail
      const net = p.networkApprovalContext
      const raw = [
        cmd,
        net && 'Sieć: ' + net.protocol + ' / ' + net.host,
        p.environmentId && 'Środowisko: ' + p.environmentId,
      ]
        .filter(Boolean)
        .join('\n')
      const detail = clean(raw)
      return {
        ...common,
        type: 'command',
        title:
          p.kind === 'writeStdin' ? 'Dane do procesu' : net ? 'Dostęp do sieci' : 'Uruchomienie polecenia',
        scope: 'Tylko ta operacja',
        detail,
        canAllow: !!detail && detail === raw && !/[\u202A-\u202E\u2066-\u2069]/.test(raw),
      }
    }
    case 'applyPatchApproval':
    case 'item/fileChange/requestApproval': {
      const detail = p.fileChanges ? pretty(p.fileChanges) : p.grantRoot ? 'Katalog: ' + p.grantRoot : ''
      return {
        ...common,
        type: 'file',
        title: 'Zapis zmian',
        scope: p.grantRoot ? 'Żądany katalog na czas sesji' : 'Tylko ta edycja',
        detail: clean(detail),
        files: item?.files,
        canAllow: (item?.files?.length ? completeFiles(item.files) : !!detail) && detail === clean(detail),
      }
    }
    case 'item/permissions/requestApproval': {
      const raw = pretty(p.permissions)
      return {
        ...common,
        type: 'permissions',
        title: 'Dodatkowe uprawnienia',
        scope: 'Do końca tego zadania',
        detail: clean(raw),
        canAllow: !!raw && clean(raw) === raw,
      }
    }
    case 'item/tool/requestUserInput':
      return {
        ...common,
        type: 'question',
        title: 'Pytanie agenta',
        scope: 'Odpowiedź w tej rozmowie',
        detail: '',
        canAllow: !p.questions.some((q: Wire) => q.isSecret),
        questions: p.questions.map((q: Wire) => ({
          id: q.id,
          title: clean(q.question),
          options: (q.options || []).map((o: Wire) => ({
            label: clean(o.label),
            description: clean(o.description),
          })),
        })),
      }
    case 'mcpServer/elicitation/request':
      return {
        ...common,
        type: 'mcp',
        title: 'Prośba MCP · ' + clean(p.serverName),
        scope: 'Jednorazowe potwierdzenie',
        detail: clean(p.message),
        canAllow: p.mode === 'form' && Object.keys(p.requestedSchema?.properties || {}).length === 0,
      }
    default:
      return null
  }
}
export function response(msg: Wire, allow: boolean, answers: Record<string, string> = {}): Wire {
  const p = msg.params
  switch (msg.method) {
    case 'item/commandExecution/requestApproval':
    case 'item/fileChange/requestApproval':
      return { decision: allow ? 'accept' : 'decline' }
    case 'applyPatchApproval':
    case 'execCommandApproval':
      return { decision: allow ? 'approved' : { denied: { rejection: 'Użytkownik odrzucił operację.' } } }
    case 'item/permissions/requestApproval':
      return {
        permissions: allow
          ? Object.fromEntries(Object.entries(p.permissions).filter(([, v]) => v != null))
          : {},
        scope: 'turn',
      }
    case 'item/tool/requestUserInput':
      return {
        answers: allow
          ? Object.fromEntries(
              p.questions.map((q: Wire) => {
                const a = answers[q.id]
                if (typeof a !== 'string' || !a.trim() || a.length > 8000)
                  throw new Error('Uzupełnij odpowiedź na każde pytanie.')
                return [q.id, { answers: [a] }]
              }),
            )
          : {},
      }
    case 'mcpServer/elicitation/request':
      return { action: allow ? 'accept' : 'decline', content: allow ? {} : null, _meta: null }
    default:
      throw new Error('Nieobsługiwane żądanie.')
  }
}
