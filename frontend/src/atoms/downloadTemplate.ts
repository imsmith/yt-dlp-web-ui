import { atom } from 'jotai'
import { atomWithStorage } from 'jotai/utils'
import { ffetch } from '../lib/httpClient'
import { CustomTemplate } from '../types'
import { serverSideCookiesState, serverURL } from './settings'

export const cookiesTemplateState = atom<Promise<string>>(async (get) =>
  await get(serverSideCookiesState)
    ? '--cookies=cookies.txt'
    : ''
)

export const customArgsState = atomWithStorage(
  'customArgs',
  localStorage.getItem('customArgs') ?? ''
)

export const filenameTemplateState = atomWithStorage(
  'lastFilenameTemplate',
  localStorage.getItem('lastFilenameTemplate') ?? ''
)

export const savedTemplatesState = atom<Promise<CustomTemplate[]>>(async (get) => {
  try {
    return await ffetch<CustomTemplate[]>(`${get(serverURL)}/api/v1/template/all`)
  } catch {
    return []
  }
})
