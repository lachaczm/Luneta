import { tr, diagnostic } from '../i18n.ts'
import type { State } from '../shared.ts'
import { clean } from './items.ts'
export function markdown(s: State) {
  const title = s.sessions.find((t) => t.id === s.thread)?.name || tr('Rozmowa w Lunecie')
  const parts = ['# ' + title, tr('Projekt ·') + ' ' + s.project]
  if (s.older) parts.push(tr('> Eksport obejmuje wczytaną część rozmowy.'))
  for (const t of s.turns) {
    for (const m of t.messages) {
      parts.push(
        '## ' + (m.who === 'user' ? (m.steer ? tr('Wskazówka') : tr('Ty')) : tr('Asystent')),
        m.text,
      )
      if (m.attachments?.length)
        parts.push(tr('Załączniki ·') + ' ' + m.attachments.map((a) => a.name).join(', '))
    }
    if (t.error) parts.push(tr('Błąd ·') + ' ' + diagnostic(t.error))
    if (t.steps?.length)
      parts.push(
        '### ' + tr('Plan'),
        t.steps.map((a) => '- [' + (a.status === 'completed' ? 'x' : ' ') + '] ' + a.step).join('\n'),
      )
    if (t.diff) parts.push('~~~~diff\n' + t.diff + '\n~~~~')
  }
  return clean(parts.join('\n\n') + '\n', Number.MAX_SAFE_INTEGER)
}
