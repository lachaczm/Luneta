import pkg from '../package.json' with { type: 'json' }
import type { UpdateAction, UpdateState } from './updates.ts'
import type { ProfileAction, ProfileResult, ProfileState } from './profiles.ts'
import type { Agent } from './main/agents.ts'
export type { Agent }
export type Theme = 'light' | 'dark'
export type Prefs = {
  theme: Theme
  left: number
  right: number
  panels: boolean[]
  system: boolean
  accent: 'iris' | 'sea' | 'coral'
  size: number
  compact: boolean
  model: string
  effort: string
  enter: 'ctrl' | 'enter'
  follow: boolean
  templates: { name: string; text: string }[]
  notifications: { done: boolean; errors: boolean; decisions: boolean }
  storeDrafts: boolean
  fx: {
    preview: boolean
    cinematic: boolean
    map: boolean
    particles: boolean
    border: boolean
    intensity: 'low' | 'high'
    sound: boolean
    eco: boolean
  }
}
export type Session = { id: string; name: string; at: number }
export type HistoryEntry = Session & { project: string; source: string; running: boolean }
export type HistoryPage = { rows: HistoryEntry[]; more: boolean; error?: string }
export type Model = {
  name: string
  efforts: string[]
  default: boolean
  defaultEffort?: string
  images?: boolean
  descriptions?: Record<string, string>
}
export type Msg = {
  id: string
  who: 'user' | 'agent'
  text: string
  at: number
  live: boolean
  clientId?: string
  steer?: boolean
  phase?: string
  attachments?: { name: string; kind: 'image' | 'file' }[]
}
export type Change = { path: string; kind: string; diff: string; move?: string }
export type EventItem = {
  id: string
  kind: 'cmd' | 'file' | 'tool' | 'plan' | 'info' | 'decision'
  title: string
  externalTitle?: boolean
  at: number
  status: string
  detail?: string
  output?: string
  files?: Change[]
  code?: number
  ms?: number
}
export type Turn = {
  threadId?: string
  agents?: Agent[]
  steps?: { step: string; status: string }[]
  explanation?: string
  usage?: { total: number; last: number; window: number | null }
  id: string
  status: string
  start: number
  end?: number
  messages: Msg[]
  events: EventItem[]
  diff?: string
  error?: string
}
export type Question = { id: string; title: string; options: { label: string; description: string }[] }
export type Approval = {
  key: string
  title: string
  type: 'file' | 'command' | 'permissions' | 'question' | 'mcp'
  scope: string
  reason: string
  detail: string
  cwd: string
  itemId: string
  files?: Change[]
  questions?: Question[]
  canAllow: boolean
}
export type Tab = {
  id: string
  project: string
  thread: string
  title: string
  status: string
  hasDraft: boolean
  waiting: number
}
export type Attachment = { id: string; name: string; kind: 'image' | 'file'; preview?: string }
export type Queued = { id: string; tabId: string; draft: Draft; created: number; uncertain?: boolean }
export type State = {
  profiles?: ProfileState
  draftRevision: number
  tabId: string
  tabs: Tab[]
  draft: Draft
  runningTab: string
  queue: Queued[]
  paused: string
  storageError: string
  pinned: string[]
  favorite: string[]
  fxStart?: { id: string; effort: string; model: string; at: number }
  draftPending?: boolean
  connection: 'connecting' | 'online' | 'offline'
  version: string
  problem: string
  warning: string
  historyWarning?: boolean
  fullAccess?: boolean
  prefs: Prefs
  project: string
  recent: string[]
  sessions: Session[]
  more: boolean
  loadingList: boolean
  thread: string
  older: boolean
  turns: Turn[]
  active: string
  approvals: Approval[]
  models: Model[]
  model: string
  effort: string
  permissions: string
  action: string
  retryText: string
}
export type Draft = {
  text: string
  model: string
  effort: string
  target?: string
  attachments?: Attachment[]
}
// The packet's state contains just the changed turns, in display order.
// ids describes the entire selection, including unchanged turns.
export type ViewPacket = { state: State; ids: string[]; full: boolean; sequence: number }
export type Bridge = {
  remote: (action: import('./remote-settings.ts').RemoteAction) => Promise<import('./remote-settings.ts').RemoteSettings>
  language: (choice?: import('./i18n.ts').LanguageChoice) => Promise<import('./i18n.ts').LanguageState>
  update: (action: UpdateAction) => Promise<UpdateState>
  onUpdate: (fn: (state: UpdateState) => void) => () => void
  profile: (action: ProfileAction) => Promise<ProfileResult>
  read: () => Promise<State>
  subscribe: (fn: (packet: ViewPacket) => void) => () => void
  pick: () => Promise<string>
  open: (index: number, expected: string) => Promise<string>
  forget: (index: number, expected: string) => Promise<string>
  fresh: () => Promise<string>
  resume: (id: string) => Promise<string>
  history: (
    query: string,
    terminal: boolean,
    more: boolean,
    archived?: boolean,
    projectOnly?: boolean,
  ) => Promise<HistoryPage>
  continueChat: (id: string) => Promise<string>
  more: () => Promise<string>
  older: () => Promise<string>
  draft: (tabId: string, draft: Draft) => Promise<string>
  send: (draft: Draft, tabId: string) => Promise<string>
  enqueue: (tabId: string, draft: Draft) => Promise<string>
  steer: (
    expectedTurnId: string,
    text: string,
    tabId: string,
    attachments?: Attachment[],
  ) => Promise<string>
  stop: (tabId?: string) => Promise<string>
  exportChat: (tabId: string) => Promise<string>
  pickImages: (tabId: string) => Promise<Attachment[]>
  pasteImage: (tabId: string, data: Uint8Array) => Promise<Attachment>
  files: (tabId: string, query: string) => Promise<Attachment[]>
  selectTab: (id: string) => Promise<string>
  closeTab: (id: string, discard?: boolean) => Promise<string>
  control: (
    action: 'pause' | 'resume' | 'delete' | 'edit' | 'move' | 'clear' | 'retry',
    id?: string,
    value?: string,
  ) => Promise<string>
  organize: (
    action: 'rename' | 'archive' | 'unarchive' | 'pin' | 'favorite',
    id: string,
    name?: string,
  ) => Promise<string>
  clearDrafts: () => Promise<string>
  decide: (key: string, allow: boolean, answers?: Record<string, string>) => Promise<string>
  reconnect: () => Promise<string>
  refresh: () => Promise<string>
  prefs: (p: Prefs) => Promise<string>
  copy: (text: string) => Promise<string>
}
declare global {
  interface Window {
    luneta: Bridge
  }
}
export const defaults: Prefs = {
  theme: 'dark',
  left: 250,
  right: 338,
  panels: [true, true, true],
  system: false,
  accent: 'iris',
  size: 15,
  compact: false,
  model: '',
  effort: '',
  enter: 'enter',
  follow: true,
  templates: [],
  notifications: { done: true, errors: true, decisions: true },
  storeDrafts: true,
  fx: {
    preview: true,
    cinematic: true,
    map: true,
    particles: true,
    border: true,
    intensity: 'high',
    sound: false,
    eco: true,
  },
}
export const emptyDraft = (): Draft => ({ text: '', model: '', effort: '' })
export const version = pkg.version
