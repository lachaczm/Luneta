import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { ArrowRight, Check, Languages } from 'lucide-react'
import {
  languages,
  setLanguage,
  tr,
  type Language,
  type LanguageState,
  type LanguageChoice,
} from '../i18n.ts'
import { Modal } from './format.tsx'
import { LocaleContext } from './locale.ts'
import { Sky } from './sky.tsx'
import './language.css'

export const LanguageContext = createContext<{
  state: LanguageState
  apply: (choice: LanguageChoice) => Promise<boolean>
} | null>(null)
export function LanguageGate({ children }: { children: ReactNode }) {
  const [state, show] = useState<LanguageState>()
  function display(next: LanguageState) {
    setLanguage(next.language)
    document.documentElement.lang = next.language
    show(next)
  }
  useEffect(() => {
    void window.luneta.language().then(display)
  }, [])
  if (!state) return null
  async function apply(choice: LanguageChoice) {
    try {
      const next = await window.luneta.language(choice)
      if (next.error) return false
      display(next)
      return true
    } catch {
      return false
    }
  }
  return (
    <LanguageContext.Provider value={{ state, apply }}>
      {state.selected ? (
        <LocaleContext.Provider value={state.language}>{children}</LocaleContext.Provider>
      ) : (
        <div id="app" className="dark language-start" data-accent="iris">
          <div className="titlebar">
            <div className="brand">
              <img alt="" src="./icon.png" />
              Luneta
            </div>
          </div>
          <main>
            <div className="language-card">
              <Sky />
              <Picker />
            </div>
          </main>
        </div>
      )}
    </LanguageContext.Provider>
  )
}
function Picker({ close }: { close?: () => void }) {
  const { state, apply } = useContext(LanguageContext)!
  const [lang, select] = useState(state.language)
  const [remember, persist] = useState(state.remember)
  const [pending, lock] = useState(false)
  const [error, warn] = useState(false)
  return (
    <form
      lang={lang}
      className="language-picker"
      onSubmit={async (e) => {
        e.preventDefault()
        if (pending) return
        lock(true)
        if (await apply({ language: lang, remember })) close?.()
        else warn(true)
        lock(false)
      }}
    >
      {!close && <h1 aria-live="polite">{tr('Wybierz język', lang)}</h1>}
      <fieldset disabled={pending} aria-label={tr('Wybierz język', lang)}>
        {(Object.keys(languages) as Language[]).map((code) => (
          <label lang={code} key={code}>
            <input
              type="radio"
              name="lang"
              value={code}
              checked={lang === code}
              onChange={() => select(code)}
            />
            <small>{code.toUpperCase()}</small>
            <b>{languages[code]}</b>
            {lang === code && <Check size={18} />}
          </label>
        ))}
      </fieldset>
      <label>
        <input
          type="checkbox"
          checked={remember}
          disabled={pending}
          onChange={(e) => persist(e.target.checked)}
        />
        {tr('Zapamiętaj mój wybór', lang)}
      </label>
      {error && (
        <p role="alert">
          {tr('Nie udało się zapisać wyboru. Sprawdź uprawnienia do folderu danych.', lang)}
        </p>
      )}
      <button disabled={pending} className="primary">
        {tr(close ? 'Zapisz' : 'Dalej', lang)}
        <ArrowRight size={16} />
      </button>
    </form>
  )
}
export function LanguageButton({ disabled = false }: { disabled?: boolean }) {
  const { state } = useContext(LanguageContext)!
  const [open, show] = useState(false)
  const close = () => show(false)
  return (
    <>
      <button
        type="button"
        className="secondary language-button"
        disabled={disabled}
        aria-label={tr('Wybierz język')}
        onClick={() => show(true)}
      >
        <Languages size={16} />
        {languages[state.language]}
      </button>
      {open && (
        <Modal title={tr('Wybierz język')} onClose={close}>
          <Picker close={close} />
        </Modal>
      )}
    </>
  )
}
