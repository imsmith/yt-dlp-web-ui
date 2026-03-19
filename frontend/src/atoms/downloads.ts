import { RPCResult } from '../types'
import { atom } from 'jotai'

export const downloadsState = atom<RPCResult[] | null>(null)

export const loadingDownloadsState = atom<boolean>((get) => get(downloadsState) === null)

export const activeDownloadsState = atom<RPCResult[]>((get) => get(downloadsState) ?? [])
