import { createContext, useContext } from 'react'
import type { Language } from '../i18n.ts'

// Memoized transcript components also need to react to a language change.
export const LocaleContext = createContext<Language>('pl')
export const useLocale = () => useContext(LocaleContext)
