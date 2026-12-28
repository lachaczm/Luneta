import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  isLanguage,
  suggestedLanguage,
  setLanguage,
  type LanguageChoice,
  type LanguageState,
} from '../i18n.ts'

export class LanguagePreference {
  private file: string
  state: LanguageState
  constructor(root: string, system: string) {
    this.file = join(root, 'language.json')
    this.state = { language: suggestedLanguage(system), selected: false, remember: true }
    try {
      if (existsSync(this.file)) {
        const value = JSON.parse(readFileSync(this.file, 'utf8'))
        if (isLanguage(value?.language))
          this.state = { language: value.language, remember: true, selected: true }
      }
    } catch {
      /* A damaged preference must not prevent selecting a language. */
    }
    setLanguage(this.state.language)
  }
  choose(input: LanguageChoice): LanguageState {
    if (!isLanguage(input?.language) || typeof input.remember !== 'boolean')
      throw Error('Invalid language choice')
    const { language, remember } = input
    try {
      if (remember) {
        writeFileSync(this.file + '.tmp', JSON.stringify({ language }), { flush: true })
        renameSync(this.file + '.tmp', this.file)
      } else if (existsSync(this.file)) rmSync(this.file)
    } catch {
      return { ...this.state, error: true }
    }
    setLanguage(language)
    return (this.state = { language, remember, selected: true })
  }
}
