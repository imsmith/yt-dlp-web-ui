import * as O from 'fp-ts/Option'
import { useCallback, useEffect, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { take, timer } from 'rxjs'
import { downloadsState } from '../atoms/downloads'
import { rpcPollingTimeState } from '../atoms/rpc'
import { serverAddressAndPortState } from '../atoms/settings'
import { connectedState } from '../atoms/status'
import { useToast } from '../hooks/toast'
import { useI18n } from '../hooks/useI18n'
import { useRPC } from '../hooks/useRPC'
import { datetimeCompareFunc } from '../utils'
import { useAtom, useAtomValue, useSetAtom } from 'jotai'

interface Props extends React.HTMLAttributes<HTMLBaseElement> { }

const SocketSubscriber: React.FC<Props> = () => {
  const [connected, setIsConnected] = useAtom(connectedState)
  const setDownloads = useSetAtom(downloadsState)

  const serverAddressAndPort = useAtomValue(serverAddressAndPortState)
  const rpcPollingTime = useAtomValue(rpcPollingTimeState)

  const { i18n } = useI18n()
  const { client } = useRPC()
  const { pushMessage } = useToast()

  const navigate = useNavigate()

  const socketOnce$ = useMemo(() => client.socket$.pipe(take(1)), [])

  useEffect(() => {
    if (!connected) {
      socketOnce$.subscribe(() => {
        setIsConnected(true)
        pushMessage(
          `${i18n.t('toastConnected')} (${serverAddressAndPort})`,
          "success"
        )
      })
    }
  }, [connected])

  const pollRunning = useCallback(async () => {
    try {
      const response = await client.running()
      if (!response || response.error) { return }
      if (!Array.isArray(response.result)) { return }

      if (response.result) {
        setDownloads(
          O.of(response.result
            .filter(f => !!f.info.url).sort((a, b) => datetimeCompareFunc(
              b.info.created_at,
              a.info.created_at,
            )),
          )
        )
      } else {
        setDownloads(O.none)
      }
    } catch (err) {
      console.error(err)
      pushMessage(
        `${i18n.t('rpcConnErr')} (${serverAddressAndPort})`,
        "error"
      )
      navigate(`/error`)
    }
  }, [client, setDownloads, serverAddressAndPort, i18n, pushMessage, navigate])

  useEffect(() => {
    if (connected) {
      const sub = timer(0, rpcPollingTime).subscribe(() => pollRunning())
      return () => sub.unsubscribe()
    }
  }, [connected, pollRunning, rpcPollingTime])

  return null
}

export default SocketSubscriber
