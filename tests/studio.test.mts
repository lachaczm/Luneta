import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync, rmdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { Rpc } from '../src/main/rpc.ts'
import { Workspace } from '../src/main/workspace.ts'
import type { Draft } from '../src/shared.ts'

// Exercise the real line transport against a dedicated Node peer without starting the installed CLI.
async function fixture(t: TestContext) {
  const path = mkdtempSync(join(tmpdir(), 'Luneta test Łódź '))
  const file = join(path, 'gwiazdy.csv')
  const log = join(path, 'test.jsonl')
  writeFileSync(file, 'Nazwa,Jasność\nWega,0.03\n')
  const workspace = new Workspace(
    () => {},
    () =>
      new Rpc({
        start() {
          return spawn(process.execPath, [fileURLToPath(new URL('studio.mjs', import.meta.url))], {
            cwd: path,
            windowsHide: true,
            stdio: 'pipe',
            env: { ...process.env, LUNETA_QA_FOLDER: path, LUNETA_QA_LOG: log },
          })
        },
      }),
  )
  t.after(async () => {
    await workspace.close()
    rmSync(file, { force: true })
    rmSync(log, { force: true })
    rmdirSync(path)
  })
  await workspace.connect()
  await workspace.open(path)
  const state = workspace.snapshot
  assert.equal(state.connection, 'online')
  assert.equal(state.models[0].name, 'Astra · symulator')
  const draft: Draft = { text: 'Sprawdź gwiazdy', model: state.models[0].name, effort: 'ultra' }
  return { workspace, path, draft, tab: state.tabId, thread: state.sessions[0].id }
}

async function until(test: () => boolean) {
  const deadline = Date.now() + 5000
  while (!test()) {
    assert(Date.now() < deadline, 'Timed out waiting for an isolated studio response')
    await delay(15)
  }
}

test('studio RPC protects drafts and queued work from archival, restores history and clears pins', async (t) => {
  const { workspace: w, path, draft, thread } = await fixture(t)
  await w.organize('favorite', path)
  await w.organize('rename', thread, '  Zestawienie  ')
  await w.organize('pin', thread)
  await w.resume(thread)
  const id = w.snapshot.tabId
  assert.equal(w.snapshot.tabs[0].title, 'Zestawienie')
  w.setDraft(id, draft)
  await assert.rejects(w.organize('archive', thread))
  assert.equal(w.snapshot.draft.text, draft.text)
  w.enqueue(id, draft)
  await assert.rejects(w.organize('archive', thread))
  assert.equal(w.snapshot.queue.length, 1)
  assert.deepEqual(w.snapshot.pinned, [thread])
  w.control('clear')
  await w.organize('archive', thread)
  assert.equal(w.snapshot.thread, '')
  assert.deepEqual(w.snapshot.pinned, [])
  assert.deepEqual(w.snapshot.favorite, [path])
  assert.equal((await w.current.history('', false, false, false, true)).rows.length, 0)
  const page = await w.current.history('', false, false, true, true)
  assert.deepEqual(
    page.rows.map((r) => r.name),
    ['Zestawienie'],
  )
  await w.organize('unarchive', thread)
  assert.equal(w.snapshot.sessions[0].name, 'Zestawienie')
})

test('studio RPC ignores child completion and double parent notifications, sends a queued job only once', async (t) => {
  const { workspace: w, draft, tab } = await fixture(t)
  const alerts: string[] = []
  w.alert = (type) => alerts.push(type)
  await w.send(tab, draft)
  const parent = w.snapshot.active
  await until(() => w.snapshot.turns[0]?.agents?.length === 3)
  assert.deepEqual(w.snapshot.turns[0].usage, { total: 1234, last: 321, window: 120000 })
  assert.equal(w.snapshot.fxStart?.effort, 'ultra')
  await w.fresh()
  const other = w.snapshot.tabId
  const files = await w.files(other, 'gwiazdy')
  assert.deepEqual(
    files.map((f) => f.name),
    ['gwiazdy.csv'],
  )
  w.enqueue(other, { ...draft, effort: 'persistent', attachments: files })
  await w.steer(parent, 'Podsumuj terminy.', tab)
  const original = w.page(tab).ctl.s
  await until(() => !!original.turns[0]?.agents?.some((a) => a.status === 'completed'))
  assert.equal(original.active, parent)
  assert.equal(w.snapshot.runningTab, tab)
  assert.equal(w.snapshot.queue.length, 1)
  assert.deepEqual(alerts, [])
  await w.steer(parent, 'Zakończ przegląd.', tab)
  await until(() => !!w.snapshot.active && !w.snapshot.queue.length)
  assert.equal(w.snapshot.runningTab, other)
  assert.equal(w.snapshot.active, 'studio-2')
  assert.equal(w.snapshot.fxStart?.effort, 'persistent')
  assert.equal(original.turns[0].agents?.filter((a) => a.status === 'completed').length, 3)
  assert.deepEqual(alerts, ['done'])
  await w.stop(other)
  await until(() => !w.snapshot.runningTab)
  assert.deepEqual(alerts, ['done', 'errors'])
})
