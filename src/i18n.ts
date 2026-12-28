import messages from './messages.json' with { type: 'json' }

export const languages = { pl: 'Polski', en: 'English', ru: 'Русский' } as const
export type Language = keyof typeof languages
export type LanguageChoice = { language: Language; remember: boolean }
export type LanguageState = LanguageChoice & { selected: boolean; error?: boolean }
export type MessageKey = keyof typeof messages
export const isLanguage = (value: unknown): value is Language =>
  typeof value === 'string' && Object.hasOwn(languages, value)
export function suggestedLanguage(tag: string): Language {
  const code = tag.toLowerCase().split(/[-_]/)[0]
  return isLanguage(code) ? code : 'pl'
}
export const locales = { pl: 'pl-PL', en: 'en-US', ru: 'ru-RU' } as const
let current: Language = 'pl'
export const language = () => current
export const locale = () => locales[current]
export function setLanguage(value: Language) {
  current = value
}

// Polish source messages are gettext-style keys. Never look up chat or provider content here.
export function tr(key: MessageKey, lang = current): string {
  return lang === 'pl' ? key : messages[key][lang === 'en' ? 0 : 1]
}
export function label(value: string): string {
  return Object.hasOwn(messages, value) ? tr(value as MessageKey) : value
}
const prefixes: MessageKey[] = [
  'Historia: nie udało się pobrać przypiętych rozmów.',
  'Historia:',
  'Nie udało się przywrócić karty.',
  'Nie udało się przywrócić rozmowy.',
  'CLI ponawia próbę.',
  'Brak prawidłowego pliku wydania',
  'Proces CLI zakończył pracę (kod',
  'Prośba MCP ·',
]
// Only app diagnostics, including errors retained in a turn before a locale switch.
export function diagnostic(value = ''): string {
  if (!value || current === 'pl') return value
  if (Object.hasOwn(messages, value)) return tr(value as MessageKey)
  for (const key of prefixes)
    if (value.startsWith(key + ' ')) return tr(key) + ' ' + label(value.slice(key.length + 1))
  return value
    .replace(/^(HTTP \d+ — )(.+)$/, (_, prefix, text) => prefix + label(text))
    .replace(/^Pobrano modele \(/, tr('Pobrano modele ('))
    .replace(/^CLI nie odpowiedział na czas \(/, tr('CLI nie odpowiedział na czas ('))
    .replace(
      /^GitHub nie udostępnił pliku \(HTTP (\d+)\)\. Spróbuj ponownie później\.$/,
      (_, code) =>
        tr('GitHub nie udostępnił pliku (HTTP') + ' ' + code + tr('). Spróbuj ponownie później.'),
    )
    .replaceAll('[adres usługi]', tr('[adres usługi]'))
}
const plurals = new Map<Language, Intl.PluralRules>()
export function lineUnit(count: number) {
  if (!plurals.has(current)) plurals.set(current, new Intl.PluralRules(locale()))
  const form = plurals.get(current)!.select(count)
  return tr(form === 'one' ? 'wiersz' : form === 'few' ? 'wiersze' : 'wierszy')
}
export function shortcut(e: Pick<KeyboardEvent, 'key' | 'code'>) {
  const k = e.key.toLowerCase()
  if (/^[а-яё]$/u.test(k)) {
    if (/^Key[A-Z]$/.test(e.code)) return e.code.slice(3).toLowerCase()
    if (e.code === 'Comma') return ','
    if (e.code === 'Period') return '.'
  }
  return k
}
