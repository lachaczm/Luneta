import { dataDir } from './launch.mjs'
import { launch, settings, preselect, until, waitIdle } from './launch.mjs'
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

const profile = settings(),
  project = join(profile, 'Obserwatorium')
mkdirSync(project)
writeFileSync(join(project, 'gwiazdy.csv'), 'Nazwa,Jasność\nWega,0.03\n')
preselect(profile, project)
const encrypted = join(dataDir(profile), 'workspace.bin'),
  config = join(dataDir(profile), 'luneta.json')
const png = readFileSync('dist/icon.png').toString('base64')
const template = 'Przejrzyj katalog obserwacji i rozdziel niezależne kontrole między agentów.'
const next = 'Przygotuj raport miesięczny.'
const draft = 'Szkic prywatny — popraw podsumowanie.'
const queued = 'Szkic kolejki — uwzględnij pogodę.'
const events = () =>
  readFileSync(join(profile, 'studio-log.jsonl'), 'utf8')
    .trim()
    .split(/\r?\n/)
    .map((line) => JSON.parse(line))
const sent = () => events().filter((row) => row.method === 'turn/start')
let first, second
async function session(run) {
  const app = await launch(profile, { studio: true })
  const { page, read, shot } = app
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  try {
    await waitIdle(page)
    const start = await read()
    assert.equal(start.models[0]?.name, 'Astra · symulator')
    assert.equal(start.project, project)
    assert.equal(start.storageError, '')
    await page.bringToFront()
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    const button = (name) => page.getByRole('button', { name, exact: true })
    const box = page.getByRole('textbox', { name: 'Wiadomość', exact: true })
    const state = (fn) => until(page, fn, 7000)
    async function mode(name) {
      await page.getByRole('combobox', { name: 'Poziom rozumowania' }).click()
      await page.getByRole('option', { name, exact: true }).click()
    }
    async function attach() {
      const before = await box.inputValue()
      await box.press('End')
      await page.keyboard.insertText(' @gwiazdy')
      await page.getByRole('option', { name: 'gwiazdy.csv' }).waitFor()
      assert.equal(await page.locator('.composer-items [role=option]').count(), 1)
      await box.press('Enter')
      await page.locator('.draft-files').getByText('gwiazdy.csv').waitFor()
      assert.equal(await box.inputValue(), before + ' ')
      await box.press('Backspace')
      await box.evaluate((node, base64) => {
        const data = new DataTransfer()
        const file = new File([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], 'wykres.png', {
          type: 'image/png',
        })
        data.items.add(file)
        node.dispatchEvent(
          new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
        )
      }, png)
      await page.locator('.draft-files img').waitFor()
      await page.waitForFunction(() => document.querySelector('.draft-files img')?.naturalWidth > 0)
      assert.deepEqual(
        (await read()).draft.attachments.map((a) => a.kind),
        ['file', 'image'],
      )
    }
    const escape = async () => {
      await page.keyboard.press('Escape')
      await page.getByRole('dialog').waitFor({ state: 'hidden' })
    }
    const privacy = async () => {
      await button('Ustawienia').click()
      await button('Prywatność').click()
    }
    const animation = async (mode) => {
      await page
        .locator('.chat[data-play=start][data-live=' + mode + ']')
        .waitFor({ state: 'attached', timeout: 4500 })
      await page.locator('.fx-cinema[data-mode=' + mode + ']').waitFor()
      assert(await button('Zatrzymaj').isVisible())
    }
    await run({ page, read, shot, button, box, state, mode, attach, escape, privacy, animation, start })
    assert.deepEqual(errors, [])
    assert.equal((await read()).storageError, '')
  } catch (e) {
    console.error('Studio failed', e.message)
    console.error('Alerts', await page.locator('[role=alert]').allInnerTexts())
    await shot('studio-error')
    throw e
  } finally {
    await app.stop()
  }
}

await session(async ({ page, read, shot, button, box, state, mode, attach, escape, animation, start }) => {
  first = start.tabId
  await page.getByTitle('Dodaj do ulubionych').click()
  await state((s) => s.favorite.includes(project))
  const history = page.locator('.conversation')
  await history.getByTitle('Opcje rozmowy').click()
  await page.getByLabel('Nazwa rozmowy').fill('Ustawienia teleskopu')
  await button('Zmień nazwę').click()
  await history.getByText('Ustawienia teleskopu').waitFor()
  await history.getByTitle('Opcje rozmowy').click()
  await button('Przypnij').click()
  await state((s) => s.pinned.length === 1)
  await history.getByTitle('Opcje rozmowy').click()
  await button('Przenieś do archiwum').click()
  await button('Potwierdź archiwizację').click()
  await history.waitFor({ state: 'hidden' })
  assert.deepEqual((await read()).pinned, [])
  await page.keyboard.press('Control+k')
  await button('Archiwum').click()
  await page.locator('.hit').filter({ hasText: 'Przywróć' }).click()
  await history.getByText('Ustawienia teleskopu').waitFor()
  await escape()
  console.log('PASS project favorite, rename, pin, archive and unarchive')
  await page.keyboard.press('Control+,')
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Szablony' }).click()
  await page.getByLabel('Nazwa szablonu').fill('Kontrola katalogu')
  await page.getByLabel('Treść szablonu').fill(template)
  await button('Dodaj szablon').click()
  await state((s) => s.prefs.templates.length === 1)
  await escape()
  await button('Szablony').click()
  await page.getByRole('option', { name: 'Kontrola katalogu' }).click()
  assert.equal(await box.inputValue(), template)
  await mode('Ultra')
  await box.press('Enter')
  await animation('ultra')
  const active = await state((s) => !!s.active && s.turns[0]?.agents?.length === 3 && s.turns[0]?.usage)
  assert.deepEqual(active.turns[0].usage, { total: 1234, last: 321, window: 120000 })
  assert.equal(active.turns[0].steps[1].status, 'inProgress')
  await page.locator('.fx-satellite').nth(2).waitFor({ state: 'attached' })
  await page.keyboard.press('Control+f')
  const find = page.getByRole('textbox', { name: 'Szukaj w rozmowie' })
  await find.fill('KATALOG')
  await page.locator('.chat-find [role=status]').filter({ hasText: '1 / 2' }).waitFor()
  await find.press('Enter')
  await page.locator('.message.theirs[data-find=current]').waitFor()
  await find.press('Escape')
  await find.waitFor({ state: 'hidden' })
  console.log('PASS template, Ultra start animation, three agent satellites, plan, usage and chat search')
  await page.keyboard.press('Control+n')
  second = (await state((s) => s.tabId !== first && s.tabs.length === 2)).tabId
  await button('Dodaj do kolejki').waitFor()
  await mode('Persistent')
  await box.fill(queued)
  await attach()
  await box.press('Enter')
  await state((s) => s.queue.length === 1)
  await box.fill('Przygotuj raport.')
  await attach()
  await button('Dodaj do kolejki').click()
  await state((s) => s.queue.length === 2)
  await page.keyboard.press('Control+Shift+k')
  const center = page.getByRole('dialog', { name: 'Centrum pracy' })
  await center.getByRole('option', { name: /Kolejka: 2/ }).waitFor()
  assert.equal(await center.getByRole('option').count(), 2)
  await center.getByRole('button', { name: /^W toku/ }).click()
  assert.equal(await center.getByRole('option').count(), 1)
  await center.getByRole('combobox').fill(active.thread)
  await center.getByRole('combobox').press('Enter')
  await state((s) => s.tabId === first && s.active === active.active)
  await button('Centrum pracy').click()
  await center.getByRole('button', { name: /^Kolejka/ }).click()
  await center.getByRole('option').click()
  await state((s) => s.tabId === second && s.queue.length === 2)
  assert.equal(sent().length, 1)
  console.log('PASS work center shortcut, search by thread ID, filter, keyboard and click switching')
  await page.keyboard.press('Control+q')
  await button('Edytuj zadanie').last().click()
  await page.getByLabel('Treść zadania').fill(next)
  await button('Zapisz').click()
  await state((s) => s.paused && s.queue[1].draft.text === next)
  await page.getByLabel('Treść zadania').waitFor({ state: 'hidden' })
  await button('Przesuń w górę').last().click()
  await state((s) => s.queue[0].draft.text === next)
  await button('Wznów').click()
  await state((s) => !s.paused)
  await page.keyboard.press('Control+Tab')
  await state((s) => s.tabId === first && s.active === active.active)
  await button('Agenci').click()
  await page.locator('.agent-map .orbit-node.running').nth(2).waitFor()
  await page
    .locator('.agent-report')
    .getByText(/duplikaty/)
    .waitFor()
  await shot('studio-agents')
  await box.fill('Podsumuj terminy.')
  await button('Dodaj wskazówkę').click()
  await page.locator('.agent-map .orbit-node.ready').waitFor()
  await delay(350)
  const afterChild = await read()
  assert.equal(afterChild.active, active.active)
  assert.equal(afterChild.queue.length, 2)
  assert.equal(sent().length, 1)
  await button('Kolejka').click()
  await shot('studio-queue')
  await page.keyboard.press('Control+Tab')
  await state((s) => s.tabId === second)
  await button('Dodaj do kolejki').waitFor()
  // Acknowledge the background task while watching the queued tab for its start animation.
  assert.equal(
    await page.evaluate(({ active, tabId }) => window.luneta.steer(active, 'Zakończ przegląd.', tabId), {
      active: active.active,
      tabId: first,
    }),
    '',
  )
  await animation('persistent')
  const running = await state((s) => s.active && s.queue.length === 1)
  assert.equal(running.tabId, second)
  assert.notEqual(running.thread, active.thread)
  assert.equal(running.turns[0].messages[0].text, next)
  assert.deepEqual(
    sent().map((r) => r.effort),
    ['ultra', 'persistent'],
  )
  assert.deepEqual(sent()[1].types, ['text', 'mention', 'image'])
  await button('Zatrzymaj').click()
  await state((s) => !s.runningTab && s.paused && s.queue.length === 1)
  assert.equal((await read()).turns[0].status, 'interrupted')
  await box.fill(draft)
  await attach()
  await state((s) => s.draft.text === draft && s.draft.attachments.length === 2)
  assert.equal(sent().length, 2)
  console.log(
    'PASS pause, edit, reorder, child isolation, background completion, Persistent animation, @ mention, PNG paste, cancellation',
  )
})

assert(existsSync(encrypted))
const bytes = readFileSync(encrypted)
assert(bytes.length > 100)
for (const marker of [draft, queued, png.slice(4, 90), 'gwiazdy.csv']) {
  for (const data of [bytes, readFileSync(config)]) {
    assert(!data.includes(Buffer.from(marker)))
    assert(!data.includes(Buffer.from(marker, 'utf16le')))
  }
}
console.log('PASS workspace.bin present, no plaintext draft, queue or attachment data in either saved file')

await session(async ({ page, button, box, read, shot, state, privacy, start }) => {
  assert.equal(start.tabId, second)
  assert.deepEqual(
    start.tabs.map((t) => t.id),
    [first, second],
  )
  assert.equal(start.prefs.templates[0].text, template)
  assert.deepEqual(start.favorite, [project])
  assert.equal(start.draft.text, draft)
  assert.equal(await box.inputValue(), draft)
  await page.locator('.draft-files img').waitFor()
  assert(start.paused)
  assert.equal(start.queue[0].draft.text, queued)
  assert.equal(start.queue[0].draft.attachments.length, 2)
  assert.equal(start.runningTab, '')
  await button('Centrum pracy').click()
  const center = page.getByRole('dialog', { name: 'Centrum pracy' })
  await center.getByRole('button', { name: /^Szkice/ }).click()
  await center.getByRole('option', { name: /Szkic.*Kolejka: 1/ }).waitFor()
  assert.equal(await center.getByRole('option').count(), 1)
  for (const marker of [draft, queued, 'gwiazdy.csv']) assert(!(await center.innerText()).includes(marker))
  await center.getByRole('button', { name: /^Otwórz kolejkę/ }).click()
  await page.locator('.queue-paused').waitFor()
  await shot('studio-restored')
  assert.equal(sent().length, 2)
  assert.equal(events().filter((x) => x.method === 'thread/resume').length, 1)
  console.log(
    'PASS encrypted restart, selected tab, restored draft, queue and image preview, manual resume required',
  )
  await privacy()
  await button('Wyczyść szkice').click()
  await button('Potwierdź').click()
  await state((s) => !s.draft.text && !s.draft.attachments?.length && s.queue.length === 1)
  await page.keyboard.press('Escape')
  await button('Wznów').click()
  await state((s) => s.active && s.queue.length === 0)
  assert.equal(sent().length, 3)
  assert.deepEqual(sent()[2].types, ['text', 'mention', 'image'])
  assert.equal(sent()[1].threadId, sent()[2].threadId)
  await button('Zatrzymaj').click()
  await state((s) => !s.runningTab)
  await box.fill(draft)
  await privacy()
  await page.getByRole('switch', { name: /Zapisuj szkice/ }).click()
  await button('Potwierdź').click()
  await state((s) => !s.prefs.storeDrafts && !existsSync(encrypted))
  assert.equal((await read()).draft.text, draft)
  console.log(
    'PASS clear drafts keeps queue, restored PNG and mention delivered once, storage opt-out removes encrypted file',
  )
})
assert(!existsSync(encrypted) && !existsSync(encrypted + '.tmp'))
await session(async ({ start }) => {
  assert.equal(start.prefs.storeDrafts, false)
  assert.equal(start.tabs.length, 1)
  assert.equal(start.draft.text, '')
  assert.equal(start.queue.length, 0)
  assert.equal(sent().length, 3)
  console.log('PASS second restart after opt-out, no stale tabs, drafts or replay')
})
assert(!existsSync(encrypted) && !existsSync(encrypted + '.tmp'))

// A damaged file from a second, disposable profile must survive the next save and shutdown.
const brokenProfile = settings(),
  brokenFile = join(dataDir(brokenProfile), 'workspace.bin')
const brokenProject = join(brokenProfile, 'Obserwatorium')
mkdirSync(brokenProject)
preselect(brokenProfile, brokenProject)
const damaged = Buffer.from('invalid-test-workspace')
writeFileSync(brokenFile, damaged)
const locked = await launch(brokenProfile, { studio: true })
try {
  await waitIdle(locked.page)
  const current = await locked.read()
  assert.equal(current.models[0]?.name, 'Astra · symulator')
  assert(current.storageError)
  await locked.page.getByRole('alert').waitFor()
  await locked.page.getByRole('textbox', { name: 'Wiadomość' }).fill(draft)
  await until(
    locked.page,
    (s) => s.draft.text === draft && s.storageError && s.storageError !== current.storageError,
    5000,
  )
  assert.deepEqual(readFileSync(brokenFile), damaged)
} finally {
  await locked.stop()
}
assert.deepEqual(readFileSync(brokenFile), damaged)
assert(!readFileSync(join(dataDir(brokenProfile), 'luneta.json'), 'utf8').includes(draft))
console.log('PASS damaged workspace preserved after edit and shutdown, warning displayed')
