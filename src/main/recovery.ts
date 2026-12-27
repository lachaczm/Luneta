import type { State } from '../shared.ts'

// Only the transport can be restarted here. Resending messages and unpausing
// the queue are deliberately outside this interface.
type Connection = {
  readonly global: Pick<State, 'connection' | 'action'>
  readonly running: string
  connect(): Promise<void>
}
const delays = [2000, 5000, 15000]
const stablePeriod = 30000

export class Recovery {
  private target: Connection
  private timer?: ReturnType<typeof setTimeout>
  private onlineSince?: number
  private attempt = 0
  private armed = false
  private connecting = false
  private closed = false

  constructor(target: Connection) {
    this.target = target
  }

  private cancel() {
    clearTimeout(this.timer)
    this.timer = undefined
  }

  observe() {
    if (this.closed || this.connecting) return
    const { connection, action } = this.target.global
    if (connection !== 'offline') {
      this.cancel()
      if (connection === 'connecting') {
        // Explicit reconnect supersedes this entire retry cycle.
        this.armed = false
        this.attempt = 0
        this.onlineSince = undefined
      } else {
        this.armed = true
        this.onlineSince ??= Date.now()
      }
      return
    }
    // Do not start an endless cycle when a broken launcher briefly comes
    // online and exits immediately after every successful handshake.
    if (this.onlineSince !== undefined && Date.now() - this.onlineSince >= stablePeriod) this.attempt = 0
    this.onlineSince = undefined
    if (!this.armed || this.timer || this.attempt >= delays.length || action || this.target.running) return
    this.timer = setTimeout(() => void this.retry(), delays[this.attempt])
  }

  private async retry() {
    this.timer = undefined
    const { connection, action } = this.target.global
    if (this.closed || connection !== 'offline' || action || this.target.running) return
    this.attempt++
    this.connecting = true
    try {
      await this.target.connect()
    } catch {
      // Workspace has already recorded connection or history errors. An
      // unavailable history entry does not justify another transport restart.
    } finally {
      this.connecting = false
      this.observe()
    }
  }

  close() {
    this.closed = true
    this.cancel()
  }
}
