import { AlertColor } from '@mui/material'
import { atom } from 'jotai'

export type Toast = {
  open: boolean,
  message: string
  autoClose: boolean
  createdAt: number,
  severity?: AlertColor
}

/** Return auto-close duration in ms based on toast severity. */
export const toastDuration = (t: Toast): number =>
  t.severity === 'error' ? 8000 : 2000

export const toastListState = atom<Toast[]>([])