import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { Controller, validatePrefs } from '../src/main/controller.ts'
import { Rpc, locate } from '../src/main/rpc.ts'
import { problem, clean, makeTurn, updateItem } from '../src/main/items.ts'
import { prompt, response } from '../src/main/approval.ts'

const cwd = mkdtempSync(join(tmpdir(), 'Luneta ścieżka Ł '))
const wait = async (f: () => boolean) => {
  for (let i = 0; i < 200; i++) {
    if (f()) return
    await delay(15)
  }
  assert.fail('Timeout')
}
function app() {
  return new Controller(
    () => {},
    () =>
      new Rpc({
        start: () =>
          spawn(process.execPath, [resolve('tests/peer.mjs')], { cwd, windowsHide: true, stdio: 'pipe' }),
      }),
  )
}
const draft = { text: 'Żółć\n" %PATH% | & $(() % !', model: 'unit-model', effort: 'high' }
test('launcher: only .cmd, never global env, isolated LOCALAPPDATA', () => {
  const env = { USERPROFILE: cwd, LOCALAPPDATA: join(cwd, 'isolated'), PATH: '' }
  assert.throws(() => locate(env), /codex-xingchi.cmd/)
  const path = join(cwd, '.local', 'bin')
  mkdirSync(path, { recursive: true })
  writeFileSync(join(path, 'codex-xingchi.cmd'), '')
  mkdirSync(join(cwd, 'AppData', 'Local', 'Codex-Xingchi'), { recursive: true })
  writeFileSync(join(cwd, 'AppData', 'Local', 'Codex-Xingchi', 'config.toml'), '')
  const res = locate(env)
  assert.equal(res.target, join(cwd, 'AppData', 'Local'))
  assert.equal(res.file, join(path, 'codex-xingchi.cmd'))
  assert.equal(env.LOCALAPPDATA, join(cwd, 'isolated'))
})
test('real stdio framing with simulated server, UTF-8, concurrent approvals, output and isolation', async (t) => {
  const c = app()
  t.after(() => c.close())
  await c.connect()
  await c.open(cwd)
  assert.equal(c.s.connection, 'online')
  assert.equal(c.s.sessions.length, 0)
  await assert.rejects(c.resume('elsewhere'), /Odśwież/)
  await c.send(draft)
  await wait(() => c.s.approvals.length === 2)
  const [a, b] = c.s.approvals
  assert.equal(a.type, 'command')
  assert.equal(b.type, 'permissions')
  assert.equal(c.s.turns[0].messages[0].text, draft.text)
  assert.equal(c.s.turns[0].messages.length, 1)
  await assert.rejects(
    c.run('new', () => c.fresh()),
    /zakończ/,
  )
  c.decide(a.key, true)
  assert.throws(() => c.decide(a.key, true))
  c.decide(b.key, false)
  await wait(() => !c.s.active)
  assert.equal(c.s.turns[0].status, 'completed')
  assert.equal(c.s.turns[0].messages.at(-1)?.text, 'Zażółć 🚀')
  assert.equal(c.s.turns[0].events[0].output, 'OK\n')
  assert.equal(c.s.approvals.length, 0)
})
test('turn/steer targets one active turn, deduplicates early/late echoes and keeps pending approvals', async (t) => {
  const c = app()
  t.after(() => c.close())
  await c.connect()
  await c.open(cwd)
  await c.send(draft)
  await wait(() => c.s.approvals.length === 2)
  const notes = ['Żółć „ń”\n%CMD% & | !', 'late', 'late']
  for (const text of notes) await c.steer(c.s.active, text)
  await wait(() => c.s.turns[0].messages.at(-1)?.id.startsWith('u-') === true)
  assert.equal(c.s.active, 'turn')
  assert.equal(c.s.turns.length, 1)
  assert.equal(c.s.approvals.length, 2)
  assert.deepEqual(
    c.s.turns[0].messages.filter((m) => m.steer).map((m) => m.text),
    notes,
  )
  await c.interrupt()
  await wait(() => !c.s.active)
  await assert.rejects(c.steer('turn', 'po zakończeniu'), /zakończyło/)
})
test('no fallback to turn/start on rejected, mismatched and stale steering, including an end race', async (t) => {
  const c = app()
  t.after(() => c.close())
  await c.connect()
  await c.open(cwd)
  await c.send(draft)
  await wait(() => c.s.approvals.length === 2)
  await assert.rejects(c.steer('old', 'po zmianie'), /zakończyło/)
  await assert.rejects(c.steer('turn', ' '), /Wpisz/)
  await assert.rejects(c.steer('turn', 'x'.repeat(100001)), /Wpisz/)
  await assert.rejects(c.steer('turn', 'refuse'), /przyjmuje/)
  await assert.rejects(c.steer('turn', 'mismatch'), /potwierdzenia/)
  await assert.rejects(c.steer('turn', 'ended'), /Szkic/)
  assert.equal(c.s.active, '')
  assert.equal(c.s.turns.length, 1)
  assert.equal(c.s.turns[0].messages.length, 1)
  assert.equal(c.s.connection, 'online')
})
test('historical turns distinguish the initial instruction from added guidance', () => {
  const items = ['Pierwsza', 'Druga', 'Trzecia'].map((text, id) => ({
    type: 'userMessage',
    id: String(id),
    content: [{ type: 'text', text }],
  }))
  assert.deepEqual(
    makeTurn({ id: 'turn', items }).messages.map((m) => m.steer),
    [false, true, true],
  )
})
test('interruption clears pending approvals without approval', async (t) => {
  const c = app()
  t.after(() => c.close())
  await c.connect()
  await c.open(cwd)
  await c.send(draft)
  await wait(() => c.s.approvals.length === 2)
  const key = c.s.approvals[0].key
  await c.interrupt()
  await wait(() => !c.s.active)
  assert.equal(c.s.turns[0].status, 'interrupted')
  assert.equal(c.s.approvals.length, 0)
  assert.throws(() => c.decide(key, true))
})
test('unsupported model and effort never reach CLI', async (t) => {
  const c = app()
  t.after(() => c.close())
  await c.connect()
  await c.open(cwd)
  await assert.rejects(c.send({ ...draft, model: 'other' }))
  await assert.rejects(c.send({ ...draft, effort: 'impossible' }))
  await assert.rejects(c.send({ ...draft, text: ' ' }))
  assert.equal(c.s.thread, '')
})
test('unexpected process exit rejects outstanding RPC and allows reconnect', async (t) => {
  const c = app()
  t.after(() => c.close())
  await c.connect()
  await c.open(cwd)
  await assert.rejects(c.send({ ...draft, text: 'exit' }), /17/)
  assert.equal(c.s.connection, 'offline')
  await c.fresh()
  await c.connect()
  assert.equal(c.s.connection, 'online')
})
test('approval payloads match protocol, permissions granted narrowly', () => {
  const msg = {
    method: 'item/permissions/requestApproval',
    params: { permissions: { fileSystem: null, network: { enabled: true } } },
  }
  assert.deepEqual(response(msg, true), { permissions: { network: { enabled: true } }, scope: 'turn' })
  assert.deepEqual(response(msg, false), { permissions: {}, scope: 'turn' })
  for (const method of ['item/fileChange/requestApproval', 'item/commandExecution/requestApproval']) {
    assert.deepEqual(response({ method }, true), { decision: 'accept' })
    assert.deepEqual(response({ method }, false), { decision: 'decline' })
  }
  assert.throws(() => response({ method: 'unknown' }, true))
  const t = makeTurn({ id: 'turn' })
  assert.equal(
    prompt({ method: 'item/fileChange/requestApproval', params: { itemId: 'nowhere' } }, t, cwd)?.canAllow,
    false,
  )
  assert.equal(
    prompt(
      { method: 'item/commandExecution/requestApproval', params: { command: 'Bearer example' } },
      t,
      cwd,
    )?.canAllow,
    false,
  )
})
test('no raw diagnostic output, strip obvious credential patterns', () => {
  for (const value of [
    'api_key="fictional"',
    'Bearer fictional',
    'authorization: fictional',
    'XINGCHI_API_KEY=fictional',
  ]) {
    assert(!clean(value).includes('fictional'))
  }
  assert(!problem('401 https://server.invalid/any').includes('invalid'))
  assert.match(problem('insufficient balance'), /środków/)
})
test('preserve HTTP status in streamed errors and restored history without returning raw diagnostics', () => {
  const message = 'stream disconnected before completion: https://server.invalid/private'
  const error = { message, codexErrorInfo: { responseTooManyFailedAttempts: { httpStatusCode: 503 } } }
  const turn = makeTurn({ id: 'failed', status: 'failed', error })
  assert.match(turn.error!, /HTTP 503/)
  assert.doesNotMatch(turn.error!, /Xingchi/)
  assert.equal(turn.error, problem(new Error('unexpected status 503 Service Unavailable')))
  assert.equal(
    turn.error,
    problem({ message, codexErrorInfo: { httpConnectionFailed: { httpStatusCode: 503 } } }),
  )
  assert(!turn.error!.includes('invalid'))
  assert.doesNotMatch(problem(message), /503/)
  assert.match(problem({ message, httpStatusCode: 429 }), /Limit zapytań/)
})
test('file patch and aggregated diff are distinct, completed items replace deltas', () => {
  const t = makeTurn({ id: 'turn' })
  updateItem(t, 'item/agentMessage/delta', { itemId: 'x', delta: 'str' })
  updateItem(t, 'item/completed', { item: { id: 'x', type: 'agentMessage', text: 'strumień' } })
  updateItem(t, 'item/fileChange/patchUpdated', {
    itemId: 'p',
    changes: [{ path: 'żaba', kind: { type: 'add' }, diff: 'zielona' }],
  })
  updateItem(t, 'item/completed', {
    item: { id: 'p', type: 'fileChange', status: 'declined', changes: [] },
  })
  updateItem(t, 'turn/diff/updated', { diff: 'agg' })
  assert.deepEqual(
    t.messages.map((m) => m.text),
    ['strumień'],
  )
  assert.equal(t.events[0].files?.[0].diff, 'zielona')
  assert.equal(t.events[0].status, 'declined')
  assert.equal(t.diff, 'agg')
})
test('history follows profile defaults, recognizes terminal origins in vscode, pages and validates IDs', async (t) => {
  const c = app()
  t.after(() => c.close())
  await c.connect()
  const id = '00000000-0000-7000-9000-000000000057'
  const a = { cwd, id, source: 'vscode', originator: 'codex-tui', name: 'Skrypt', updatedAt: 123 }
  const b = { ...a, id: id.slice(0, -1) + '8', originator: 'luneta_desktop' }
  let step = 0
  c.rpc!.call = async (method: string, p: any) => {
    assert.equal(method, 'thread/list')
    assert(!p.cwd && !p.modelProviders && !p.originators)
    if (step++ === 0) {
      assert.equal(p.searchTerm, 'Skrypt')
      return { data: [b], nextCursor: 'two' }
    }
    if (step === 2) {
      assert.equal(p.cursor, 'two')
      return { data: [a], nextCursor: 'three' }
    }
    if (step === 3) {
      assert.equal(p.cursor, 'three')
      return { data: [] }
    }
    assert.deepEqual(p.includedThreadIds, [id])
    return { data: [a] }
  }
  const first = await c.history('Skrypt', true, false)
  assert.equal(first.rows.length, 1)
  assert.equal(first.rows[0].source, 'Terminal')
  assert(first.more)
  assert.deepEqual((await c.history('Skrypt', true, true)).rows, [])
  assert.equal((await c.history(id, false, false)).rows[0].id, id)
  await assert.rejects(c.continueChat('..\\wrong'), /identyfikator/)
})
test('project history restores older pins without mixing projects, duplicates or page cursors', async (t) => {
  const c = app()
  t.after(() => c.close())
  await c.connect()
  const row = (id: string) => ({ id, cwd, updatedAt: 10, name: 'Rozmowa ' + id })
  const recent = Array.from({ length: 40 }, (_, i) => row(String(i)))
  const older = row('older')
  const calls: any[] = []
  c.s.pinned = ['0', 'older', 'child', 'other', 'temporary']
  c.rpc!.call = async (method, params = {}) => {
    calls.push({ method, ...params })
    if (params.cursor) return { data: [older, row('last')] }
    if (!params.includedThreadIds) return { data: recent, nextCursor: 'page2' }
    return {
      data: [
        older,
        older,
        row('unrequested'),
        { ...row('child'), parentThreadId: '0' },
        { ...row('other'), cwd: join(cwd, 'elsewhere') },
        { ...row('temporary'), ephemeral: true },
      ],
      nextCursor: 'pins-only',
    }
  }
  await c.open(cwd)
  assert.equal(c.s.sessions.length, 41)
  assert.equal(c.s.sessions.at(-1)?.id, 'older')
  assert.equal(c.s.more, true)
  assert.equal(calls[1].method, 'thread/list')
  assert.equal(calls[1].cwd, cwd)
  assert.deepEqual(calls[1].sourceKinds, calls[0].sourceKinds)
  assert.deepEqual(calls[1].includedThreadIds, ['older', 'child', 'other', 'temporary'])
  await c.list(true)
  assert.equal(calls[2].cursor, 'page2')
  assert.equal(calls.length, 3)
  assert.equal(c.s.sessions.length, 42)
  assert.equal(c.s.sessions.at(-1)?.id, 'last')
  assert.equal(c.s.more, false)
  await c.list()
  assert.equal(c.s.sessions.length, 41)
  assert.equal(c.s.sessions.at(-1)?.id, 'older')
  c.s.pinned = ['0']
  await c.list()
  assert.equal(c.s.sessions.length, 40)
  assert.equal(calls.length, 6)
})
test('failed or superseded pin lookups preserve the newest project history', async (t) => {
  const c = app()
  t.after(() => c.close())
  await c.connect()
  const recent = { id: 'new', cwd, updatedAt: 20 }
  c.s.pinned = ['old']
  c.rpc!.call = async (_, params = {}) => {
    if (params.includedThreadIds) throw Error('Test')
    return { data: [recent], nextCursor: 'page2' }
  }
  await c.open(cwd)
  assert.equal(c.s.sessions[0]?.id, 'new')
  assert.match(c.s.warning, /przypiętych/)
  assert.equal(c.s.more, true)
  const blocked = Promise.withResolvers<void>()
  const started = Promise.withResolvers<void>()
  c.rpc!.call = async (_, params = {}) => {
    if (!params.includedThreadIds) return { data: [recent], nextCursor: 'page2' }
    started.resolve()
    await blocked.promise
    return { data: [{ ...recent, id: 'old' }] }
  }
  const stale = c.list()
  await started.promise
  c.s.pinned = []
  await c.list()
  blocked.resolve()
  await stale
  assert.equal(c.s.warning, '')
  assert.equal(c.s.loadingList, false)
  assert.deepEqual(
    c.s.sessions.map((x) => x.id),
    ['new'],
  )
})
test('missing folder, active chat, wrong ID and wrong project do not replace the open conversation', async (t) => {
  const c = app()
  t.after(() => c.close())
  await c.connect()
  await c.open(cwd)
  const id = '00000000-0000-7000-9000-000000000057'
  c.s.thread = 'previous'
  const listed = { id, cwd, status: { type: 'idle' } }
  c.rpc!.call = async (method: string, p: any) => {
    if (method === 'thread/list') return { data: [listed] }
    assert.equal(method, 'thread/resume')
    assert.deepEqual(p, { threadId: id, excludeTurns: true })
    return { thread: { id, cwd: join(cwd, 'other') } }
  }
  await assert.rejects(c.continueChat(id), /innego folderu/)
  listed.status.type = 'active'
  await assert.rejects(c.continueChat(id), /trwa/)
  listed.status.type = 'idle'
  listed.cwd = join(cwd, 'not-present')
  await assert.rejects(c.continueChat(id), /niedostępny/)
  listed.id = id.slice(0, -1) + '1'
  await assert.rejects(c.continueChat(id), /Nie znaleziono/)
  assert.equal(c.s.thread, 'previous')
  assert.equal(c.s.project, cwd)
})
test('layout clamps invalid settings and restores at least one panel', () => {
  assert.deepEqual(validatePrefs({ theme: 'dark', left: 0, right: 9999, panels: [false, false, false] }), {
    ...validatePrefs({} as any),
    theme: 'dark',
    left: 200,
    right: 850,
    panels: [true, true, true],
  })
})
