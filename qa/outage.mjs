import { launch, fixture, settings, preselect, until, waitIdle } from './launch.mjs'
import assert from 'node:assert/strict'
const project = fixture(),
  profile = settings()
preselect(profile, project)
const app = await launch(profile, { outage: true })
const { page, read, shot } = app
const text = 'Zadanie testowe • łąka Żółć\nDrugi wiersz'
try {
  await waitIdle(page)
  assert.equal((await read()).models[0].name, 'symulator-lokalny')
  const box = page.getByRole('textbox', { name: 'Wiadomość' })
  const send = page.getByRole('button', { name: 'Wyślij', exact: true })
  await box.fill(text)
  await send.click()
  await page.getByRole('alert').waitFor()
  await shot('rpc-503')
  const first = await box.inputValue()
  assert.match(await page.getByRole('alert').innerText(), /HTTP 503/)
  console.log(
    'RPC 503, draft retained:',
    first === text,
    'banner:',
    await page.getByRole('alert').innerText(),
  )
  if (first !== text) await box.fill(text)
  await send.click()
  await until(page, (s) => s.active && s.warning, 10000)
  const warning = (await read()).warning
  await page.getByRole('alert').filter({ hasText: 'CLI ponawia próbę' }).waitFor()
  console.log('Retry notice:', warning)
  await until(page, (s) => s.turns.at(-1)?.status === 'failed', 10000)
  await waitIdle(page)
  const state = await read()
  console.log(
    'Final error:',
    state.turns.at(-1)?.error,
    'CLI:',
    state.connection,
    'agent:',
    await page.locator('.agent').innerText(),
  )
  await shot('final-503')
  assert.equal(await page.locator('.agent').innerText(), 'Błąd zadania')
  const retry = page.locator('.retry')
  await retry.click()
  assert.equal(await box.inputValue(), text)
  assert.equal((await read()).turns.length, 1)
  await send.click()
  await until(page, (s) => s.turns.at(-1)?.status === 'completed', 10000)
  await waitIdle(page)
  const success = await read()
  assert.equal(success.turns.length, 2)
  assert.equal(success.turns[1].messages.at(-1).text, 'Próba kontrolna zakończona.')
  assert.equal(success.warning, '')
  assert.equal(await page.locator('.agent').innerText(), 'Gotowy')
  console.log('Manual retry: success. Stale banner:', await page.getByRole('alert').count())
  assert.equal(first, text)
  assert.match(warning, /503/)
  assert.match(state.turns.at(-1)?.error, /503/)
  assert.equal(state.connection, 'online')
  assert.equal(await page.getByRole('alert').count(), 0)
  console.log('PASS simulated outage and manual recovery')
} finally {
  await app.stop()
}
