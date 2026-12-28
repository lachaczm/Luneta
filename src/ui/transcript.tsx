import { useLocale } from './locale.ts'
import { tr, diagnostic, locale } from '../i18n.ts'
import { Fragment, memo, useMemo } from 'react'
import {
  CircleAlert,
  FileText,
  ImagePlus,
  MessageSquarePlus,
  PencilLine,
  RefreshCcw,
  Square,
  UserRound,
} from 'lucide-react'
import type { Turn, Msg } from '../shared.ts'
import { CopyButton, Prose, time } from './format.tsx'

export type Match = { turn: string; message: string }

export function useMatches(turns: Turn[], query: string) {
  const lang = useLocale()
  const term = query.trim().toLocaleLowerCase(locale())
  // Only a replaced turn needs to be searched again during streaming.
  const cache = useMemo(() => new WeakMap<Turn, Set<string>>(), [term, lang])
  return useMemo(() => {
    const matches: Match[] = []
    const hits = new Map<Turn, Set<string>>()
    if (term)
      for (const t of turns) {
        let ids = cache.get(t)
        if (!ids) {
          ids = new Set()
          for (const m of t.messages) {
            if (
              m.text.toLocaleLowerCase(locale()).includes(term) ||
              m.attachments?.some((a) => a.name.toLocaleLowerCase(locale()).includes(term))
            )
              ids.add(m.id)
          }
          cache.set(t, ids)
        }
        if (ids.size) hits.set(t, ids)
        for (const message of ids) matches.push({ turn: t.id, message })
      }
    return { matches, hits }
  }, [turns, term, cache])
}

// Highlight rendered text without rewriting Markdown or syntax spans.
export function markText(root: HTMLElement, query: string) {
  if (!query || !CSS.highlights) return
  const ranges = new Highlight()
  for (const body of root.querySelectorAll('[data-find] :is(.user-text,.prose,.message-files)')) {
    const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node && ranges.size < 1000; node = walker.nextNode()) {
      const source = node.textContent || ''
      const lowered = source.toLocaleLowerCase(locale())
      if (source.length !== lowered.length) continue
      for (
        let at = lowered.indexOf(query);
        at >= 0 && ranges.size < 1000;
        at = lowered.indexOf(query, at + query.length)
      ) {
        const range = new Range()
        range.setStart(node, at)
        range.setEnd(node, at + query.length)
        ranges.add(range)
      }
    }
  }
  CSS.highlights.set('chat-search', ranges)
  return () => {
    CSS.highlights.delete('chat-search')
  }
}
const Message = memo(function Message({
  assistant,
  reuse,
  hit,
  ...msg
}: Msg & {
  assistant: string
  reuse: (text: string) => void
  hit?: 'current' | 'match'
}) {
  useLocale()
  const user = msg.who === 'user'
  return (
    <article
      data-find={hit}
      className={'message ' + (user ? 'mine' : 'theirs') + (msg.steer ? ' guidance' : '')}
    >
      <header>
        {user ? (
          <span className="avatar">
            <UserRound size={14} />
          </span>
        ) : (
          <img src="./icon.png" alt="" />
        )}
        <b>{user ? tr('Ty') : assistant}</b>
        {msg.steer && (
          <span className="sent-note" title={tr('CLI przyjął dodatkową informację w tym zadaniu')}>
            <MessageSquarePlus size={13} /> {tr('Wskazówka')}
          </span>
        )}
        {!user && msg.phase && (
          <span className={'phase ' + msg.phase}>
            {msg.phase === 'commentary'
              ? tr('Postęp')
              : msg.phase === 'partial_answer'
                ? tr('Częściowa odpowiedź')
                : msg.phase === 'final_answer'
                  ? tr('Odpowiedź')
                  : ''}
          </span>
        )}
        <time>{time(msg.at)}</time>
        {user && !!msg.text.trim() && (
          <button
            className="icon"
            title={tr('Użyj ponownie jako szkicu')}
            aria-label={tr('Użyj ponownie jako szkicu')}
            onClick={() => reuse(msg.text)}
          >
            <PencilLine size={14} />
          </button>
        )}
        {!msg.live && <CopyButton text={msg.text} label={tr('Kopiuj wiadomość')} />}
      </header>
      {user ? (
        <>
          {!!msg.text.trim() && <div className="user-text">{msg.text}</div>}
          {!!msg.attachments?.length && (
            <div className="message-files">
              {msg.attachments.map((file, i) => (
                <span title={file.name} key={i}>
                  {file.kind === 'image' ? <ImagePlus size={13} /> : <FileText size={13} />}
                  <span>{file.name}</span>
                </span>
              ))}
            </div>
          )}
        </>
      ) : (
        <>
          <Prose text={msg.text} live={msg.live} />
          {msg.live && <span className="caret" />}
        </>
      )}
    </article>
  )
})

type Actions = { assistant: string; reuse: (text: string) => void; retryText?: string }
const TurnMessages = memo(function TurnMessages({
  t,
  assistant,
  reuse,
  retryText,
  hits,
  current,
}: Actions & { t: Turn; hits?: Set<string>; current?: string }) {
  useLocale()
  return (
    <>
      {t.messages
        .filter((m) => m.text.trim() || m.attachments?.length)
        .map((m) => (
          <Message
            key={m.id}
            {...m}
            assistant={assistant}
            reuse={reuse}
            hit={m.id === current ? 'current' : hits?.has(m.id) ? 'match' : undefined}
          />
        ))}
      {t.status === 'interrupted' && (
        <div className="working">
          <Square size={12} />
          {tr('Zadanie zatrzymane')}
        </div>
      )}
      {t.status === 'disconnected' && (
        <div className="working">
          <CircleAlert size={14} />
          {tr('Utracono połączenie w trakcie zadania')}
        </div>
      )}
      {t.error && (
        <div className="turn-error">
          <CircleAlert size={16} />
          <span>{diagnostic(t.error)}</span>
        </div>
      )}
      {['failed', 'disconnected'].includes(t.status) && retryText && (
        <button className="secondary retry" onClick={() => reuse(retryText)}>
          <RefreshCcw size={14} />
          {tr('Przywróć treść do ponowienia')}
        </button>
      )}
    </>
  )
})

export const Transcript = memo(function Transcript({
  turns,
  assistant,
  reuse,
  retryText,
  hits,
  match,
}: Actions & { turns: Turn[]; hits: Map<Turn, Set<string>>; match?: Match }) {
  return (
    <>
      {turns.map((t, index) => (
        <Fragment key={t.id}>
          {index > 0 && <div className="turn-sep" />}
          <TurnMessages
            t={t}
            assistant={assistant}
            reuse={reuse}
            retryText={index === turns.length - 1 ? retryText : undefined}
            hits={hits.get(t)}
            current={match?.turn === t.id ? match.message : undefined}
          />
        </Fragment>
      ))}
    </>
  )
})
