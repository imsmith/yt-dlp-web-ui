import * as O from 'fp-ts/Option'
import { useEffect, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { downloadsState } from '../atoms/downloads'
import { apiEndpoint } from '../atoms/settings'
import { connectedState } from '../atoms/status'
import { serverAddressAndPortState } from '../atoms/settings'
import { useToast } from '../hooks/toast'
import { useI18n } from '../hooks/useI18n'
import { datetimeCompareFunc } from '../utils'
import { useAtom, useAtomValue, useSetAtom } from 'jotai'

interface Props extends React.HTMLAttributes<HTMLBaseElement> { }

const SocketSubscriber: React.FC<Props> = () => {
  const [connected, setIsConnected] = useAtom(connectedState)
  const setDownloads = useSetAtom(downloadsState)

  const serverAddressAndPort = useAtomValue(serverAddressAndPortState)
  const baseURL = useAtomValue(apiEndpoint)

  const { i18n } = useI18n()
  const { pushMessage } = useToast()
  const navigate = useNavigate()

  const connectedRef = useRef(connected)
  connectedRef.current = connected

  useEffect(() => {
    const token = localStorage.getItem('token') ?? ''
    const url = `${baseURL}/events${token ? `?token=${token}` : ''}`

    const es = new EventSource(url)

    es.addEventListener('downloads', (e) => {
      const result = JSON.parse(e.data)

      if (!connectedRef.current) {
        setIsConnected(true)
        pushMessage(
          `${i18n.t('toastConnected')} (${serverAddressAndPort})`,
          "success"
        )
      }

      if (Array.isArray(result) && result.length > 0) {
        setDownloads(
          O.of(result
            .filter((f: any) => !!f.info.url).sort((a: any, b: any) => datetimeCompareFunc(
              b.info.created_at,
              a.info.created_at,
            )),
          )
        )
      } else {
        setDownloads(O.none)
      }
    })

    es.onerror = (err) => {
      console.error('SSE error:', err)
      es.close()
      pushMessage(
        `${i18n.t('rpcConnErr')} (${serverAddressAndPort})`,
        "error"
      )
      navigate(`/error`)
    }

    return () => es.close()
  }, [baseURL])

  return null
}

export default SocketSubscriber
