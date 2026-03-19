import { ffetch } from '../lib/httpClient'
import { RPCVersion } from '../types'
import { rpcClientState } from './rpc'
import { serverURL } from './settings'
import { atom } from 'jotai'

export const connectedState = atom(false)

export const freeSpaceBytesState = atom(async (get) => {
  return get(rpcClientState)
    .freeSpace()
    .catch(() => 0)
})

export const availableDownloadPathsState = atom(async (get) => {
  return get(rpcClientState).directoryTree()
    .catch(() => [] as string[])
})

export const ytdlpRpcVersionState = atom<Promise<RPCVersion>>(async (get) => {
  try {
    return await ffetch<RPCVersion>(`${get(serverURL)}/api/v1/version`)
  } catch {
    return {
      rpcVersion: 'unknown version',
      ytdlpVersion: 'unknown version',
    }
  }
})
