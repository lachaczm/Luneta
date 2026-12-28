import assert from 'node:assert/strict'
import { test, afterEach } from 'node:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import history from '../changelog.json' with { type: 'json' }
import messages from '../src/messages.json' with { type: 'json' }
import siteCopy from '../scripts/site-copy.json' with { type: 'json' }
import { releaseText } from '../scripts/release.mjs'
import { initial, Controller } from '../src/main/controller.ts'
import { markdown } from '../src/main/markdown.ts'
import { LanguagePreference } from '../src/main/language.ts'
import {
  isLanguage,
  language,
  lineUnit,
  setLanguage,
  shortcut,
  suggestedLanguage,
  tr,
  type LanguageChoice,
} from '../src/i18n.ts'
import { localizedNotes, validateHistory } from '../src/updates.ts'
import { version } from '../src/shared.ts'

afterEach(() => setLanguage('pl'))

test('System locale suggests a supported language without skipping the initial choice', () => {
  assert.equal(suggestedLanguage('RU_ru'), 'ru')
  assert.equal(suggestedLanguage('en-GB'), 'en')
  assert.equal(suggestedLanguage('de-DE'), 'pl')
  for (const value of [null, 42, '', 'PL', 'constructor', '__proto__', 'en-US']) assert(!isLanguage(value))
})

test('Remembering, forgetting, corrupt preferences and write failures leave the active language consistent', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'Luneta język '))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const file = join(root, 'language.json')
  const first = new LanguagePreference(root, 'en-US')
  assert.deepEqual(first.state, { language: 'en', selected: false, remember: true })
  first.choose({ language: 'ru', remember: true })
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), { language: 'ru' })
  const next = new LanguagePreference(root, 'pl')
  assert.deepEqual(next.state, { language: 'ru', selected: true, remember: true })
  for (const bad of [undefined, { language: 'fr', remember: true }, { language: 'pl', remember: 1 }])
    assert.throws(() => next.choose(bad as LanguageChoice))
  mkdirSync(file + '.tmp')
  assert.equal(next.choose({ language: 'en', remember: true }).error, true)
  assert.equal(next.state.language, 'ru')
  assert.equal(language(), 'ru')
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), { language: 'ru' })
  next.choose({ language: 'pl', remember: false })
  assert(!existsSync(file))
  for (const bad of ['{', '{"language":"constructor"}', 'null']) {
    writeFileSync(file, bad)
    assert.deepEqual(new LanguagePreference(root, 'en').state, {
      language: 'en',
      selected: false,
      remember: true,
    })
  }
})

test('App and website dictionaries have both translations and support Cyrillic shortcuts and plurals', () => {
  for (const dict of [messages, siteCopy])
    for (const [source, translations] of Object.entries(dict)) {
      assert.equal(translations.length, 2, source)
      for (const text of translations) assert(text.trim(), source)
    }
  assert.equal(shortcut({ key: 'А', code: 'KeyF' }), 'f')
  assert.equal(shortcut({ key: 'б', code: 'Comma' }), ',')
  assert.equal(shortcut({ key: 'z', code: 'KeyY' }), 'z')
  assert.deepEqual([1, 2, 12, 21].map(lineUnit), ['wiersz', 'wiersze', 'wierszy', 'wierszy'])
  setLanguage('ru')
  assert.deepEqual([1, 2, 12, 21].map(lineUnit), ['строка', 'строки', 'строк', 'строка'])
  setLanguage('en')
  assert.deepEqual([1, 2, 12, 21].map(lineUnit), ['line', 'lines', 'lines', 'lines'])
})

test('Export localizes labels and preserves original conversation text even when it matches UI labels', () => {
  const state = initial()
  state.older = true
  state.turns.push({
    id: 't',
    status: 'completed',
    events: [],
    agents: [],
    messages: [{ id: 'a', who: 'user', text: 'Wybierz język', at: 1, live: false }],
  })
  for (const code of ['pl', 'en', 'ru'] as const) {
    setLanguage(code)
    const text = markdown(state)
    assert(text.includes('## ' + tr('Ty') + '\n\nWybierz język'))
    assert(text.includes(tr('> Eksport obejmuje wczytaną część rozmowy.')))
  }
})

test('Only an app history failure enables the history retry button', () => {
  const controller = new Controller(() => {})
  controller.setWarning('Historia: problem', true)
  assert.equal(controller.s.historyWarning, true)
  controller.setWarning('Historia: external CLI text')
  assert.equal(controller.s.historyWarning, false)
})

test('Release text, history and each README match the app version and point to the localized gallery', () => {
  const [entry] = validateHistory(history, version)
  const body = releaseText(entry)
  for (const code of ['pl', 'en', 'ru'] as const) {
    const path = code === 'pl' ? 'README.md' : 'docs/README.' + code + '.md'
    const readme = readFileSync(path, 'utf8')
    assert.equal(readme.split(/\r?\n/)[0], '# Luneta ' + version)
    assert(readme.includes('assets/' + code + '/agents.png'))
    for (const [, url] of readme.matchAll(/\]\(([^)]+)\)/g))
      if (!url.startsWith('https://')) assert(existsSync(join(dirname(path), url)), path + ' ' + url)
    const notes = localizedNotes(entry, code)
    assert(body.includes('## Luneta ' + version + ' · ' + notes.name))
    for (const text of [...notes.added, ...notes.fixed, ...notes.removed]) assert(body.includes(text))
  }
  for (const row of history) assert(row.translations?.en && row.translations.ru)
  const { translations, ...legacy } = entry
  assert.deepEqual(localizedNotes(validateHistory([legacy], version)[0], 'ru'), legacy)
  for (const bad of [
    null,
    {},
    { ...translations, en: { ...translations!.en, added: ['incomplete', 'copy'], name: '' } },
    { ...translations, ru: { ...translations!.ru, removed: [...entry.removed, 'extra'] } },
  ])
    assert.throws(() => validateHistory([{ ...entry, translations: bad }], version))
})
