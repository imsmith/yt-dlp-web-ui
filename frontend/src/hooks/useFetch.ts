import { useAtomValue } from 'jotai'
import { useEffect, useState } from 'react'
import { serverURL } from '../atoms/settings'
import { ffetch } from '../lib/httpClient'
import { useToast } from './toast'

const useFetch = <R>(resource: string) => {
  const base = useAtomValue(serverURL)

  const { pushMessage } = useToast()

  const [data, setData] = useState<R>()
  const [error, setError] = useState<string>()

  const fetcher = async () => {
    try {
      const result = await ffetch<R>(`${base}${resource}`)
      setData(result)
    } catch (e) {
      const msg = String(e)
      setError(msg)
      pushMessage(msg, 'error')
    }
  }

  useEffect(() => {
    fetcher()
  }, [])

  return { data, error, fetcher }
}

export default useFetch
