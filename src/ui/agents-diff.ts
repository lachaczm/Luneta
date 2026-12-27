import type { Turn } from '../shared.ts'

// Prefer the net CLI diff. An edit can be applied, then reverted within the
// same turn. Per-file patches also include proposals which may be rejected.
export function summarizeChanges(t: Turn) {
  const saved = t.events
    .filter((e) => e.kind === 'file' && e.status === 'completed')
    .flatMap((e) => e.files ?? [])
  if (!saved.length && !t.diff) return undefined
  const patches = t.diff != null ? [{ diff: t.diff, kind: 'diff' }] : saved
  let plus = 0,
    minus = 0,
    files = 0,
    truncated = false
  for (const { diff, kind } of patches) {
    truncated ||= diff.endsWith('… [skrócono podgląd]')
    const lines = diff.replace(/\r\n/g, '\n').split('\n')
    if (!lines.at(-1)) lines.pop()
    if ((kind === 'add' || kind === 'delete') && !lines.some((l) => l.startsWith('@@'))) {
      if (kind === 'add') plus += lines.length
      else minus += lines.length
      continue
    }
    for (const line of lines) {
      if (line.startsWith('diff --git ')) files++
      if (line.startsWith('+') && !line.startsWith('+++ ')) plus++
      if (line.startsWith('-') && !line.startsWith('--- ')) minus++
    }
  }
  if (!files && t.diff !== '') files = new Set(saved.map((f) => f.path)).size
  return { files, plus, minus, truncated }
}
