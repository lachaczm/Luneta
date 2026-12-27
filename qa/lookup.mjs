// Exercise the installed CLI with one local fixture, without submitting a turn.
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { writeFileSync } from 'node:fs'
import { fixture, launch, preselect, settings, waitIdle } from './launch.mjs'
const project = fixture()
const name = 'Próba_Luneta_żółć.md'
writeFileSync(join(project, name), 'Plik do testu wyszukiwarki Lunety.\n')
const user = settings()
preselect(user, project)
const app = await launch(user)
try {
  const { page, read } = app
  await waitIdle(page)
  const s = await read()
  assert.equal(s.connection, 'online')
  assert.equal(s.project, project)
  assert.equal(s.warning, '')
  const box = page.getByLabel('Wiadomość', { exact: true })
  await box.fill('Sprawdź @Luneta')
  await page.getByRole('option').filter({ hasText: name }).click()
  const state = await read()
  assert.equal(state.draft.attachments[0].name, name)
  assert.equal(state.draft.attachments[0].kind, 'file')
  assert.equal(state.turns.length, 0)
  assert.equal(state.thread, '')
  console.log('PASS real CLI file search with @ in an isolated Unicode project, no task sent')
} finally {
  await app.stop()
}
