import type { State } from '../shared.ts'
import { clean } from './items.ts'
export function markdown(s: State) {
  const title = s.sessions.find((t) => t.id === s.thread)?.name || 'Rozmowa w Lunecie'
  const parts = ['# ' + title, 'Projekt · ' + s.project]
  if (s.older) parts.push('> Eksport obejmuje wczytaną część rozmowy.')
  for (const t of s.turns) {
    for (const m of t.messages) {
      parts.push('## ' + (m.who === 'user' ? (m.steer ? 'Wskazówka' : 'Ty') : 'Asystent'), m.text)
      if (m.attachments?.length) parts.push('Załączniki · ' + m.attachments.map((a) => a.name).join(', '))
    }
    if (t.error) parts.push('Błąd · ' + t.error)
    if (t.steps?.length)
      parts.push(
        '### Plan',
        t.steps.map((a) => '- [' + (a.status === 'completed' ? 'x' : ' ') + '] ' + a.step).join('\n'),
      )
    if (t.diff) parts.push('~~~~diff\n' + t.diff + '\n~~~~')
  }
  return clean(parts.join('\n\n') + '\n', Number.MAX_SAFE_INTEGER)
}
