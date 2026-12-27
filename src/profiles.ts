export type Profile = {
  id: string
  kind: 'manual' | 'local'
  name: string
  baseUrl: string
  model: string
  models: string[]
  localId?: string
}
export type ProfileInput = Omit<Profile, 'id'> & { id?: string; key?: string }
export type LocalCLI = { id: string; name: string; detail: string }
export type ProfileState = { active: string; list: Profile[]; local: LocalCLI[]; error: string }
export type ProfileAction =
  | { action: 'save' | 'models' | 'test'; input: ProfileInput }
  | { action: 'switch' | 'delete'; id: string }
  | { action: 'scan' }
export type ProfileResult = { error?: string; message?: string; models?: string[] }
