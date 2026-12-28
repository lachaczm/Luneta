import { existsSync } from 'node:fs'

// Item IDs intentionally repeat between turns, as they may in a real conversation.
export function historyPage({ cursor = '200', limit }) {
  const end = Number(cursor)
  const next = Math.max(0, end - limit)
  const data = Array.from({ length: end - next }, (_, i) => {
    const n = String(end - i).padStart(3, '0')
    const startedAt = 1700000000 + (end - i) * 60
    const content = [{ type: 'text', text: 'Obserwacja ' + n }]
    if (n === '141') content.push({ type: 'mention', name: 'mira.csv', path: 'mira.csv' })
    return {
      id: 'history-' + n,
      startedAt,
      completedAt: startedAt + 3,
      status: 'completed',
      items: [
        { type: 'userMessage', id: 'request', content },
        {
          type: 'commandExecution',
          id: 'command',
          command: 'node check.mjs ' + n,
          aggregatedOutput: ('Telescope ' + n + '   Vega   18h 36m 56s   +38° 47′   0.03\n').repeat(160),
          exitCode: 0,
        },
        { type: 'agentMessage', id: 'answer', text: '**Pomiar ' + n + '**\n\n- Wega\n- Jasność 0,03 mag' },
      ],
    }
  })
  return { data, nextCursor: next ? String(next) : null }
}

export const code = Array.from(
  { length: 480 },
  (_, i) => 'const star' + i + ': number = readings[' + i + '] ?? 0',
).join('\n')
export const answer = 'Analiza strumienia\n\n```typescript\n' + code + '\n```\n\nKoniec strumienia.'
export const chunks = 125
export function streamCode(job, duration, note, running, done) {
  let start
  let index = 0
  function send() {
    if (!running()) return
    // In the benchmark the driver first switches tabs and installs the observer.
    const gate = process.env.LUNETA_QA_GATE
    if (gate && index === 0 && !existsSync(gate)) {
      setTimeout(send, 20).unref()
      return
    }
    start ??= performance.now()
    const from = Math.floor((answer.length * index++) / chunks)
    const delta = answer.slice(from, Math.floor((answer.length * index) / chunks))
    note('item/agentMessage/delta', { ...job, itemId: 'answer', delta })
    if (index < chunks) {
      setTimeout(send, Math.max(1, start + (duration * index) / chunks - performance.now())).unref()
    } else {
      // No final replacement text. The UI must display the assembled stream exactly.
      done()
    }
  }
  send()
}
