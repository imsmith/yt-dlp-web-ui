import { Button, TextField } from '@mui/material'
import { useMemo } from 'react'
import { Subject, debounceTime, distinctUntilChanged } from 'rxjs'
import { serverSideCookiesState, serverURL } from '../atoms/settings'
import { useSubscription } from '../hooks/observable'
import { useToast } from '../hooks/toast'
import { ffetch } from '../lib/httpClient'
import { useAtomValue } from 'jotai'
import { useI18n } from '../hooks/useI18n'

const { i18n } = useI18n()

function validateCookie(cookie: string): { ok: true, value: string[] } | { ok: false, error: string } {
  const fields = cookie.split('\t')
  if (fields.length !== 7) return { ok: false, error: 'missing parts' }
  if (fields[0].length === 0) return { ok: false, error: 'missing domain' }
  if (fields[1] !== 'TRUE' && fields[1] !== 'FALSE') return { ok: false, error: 'invalid include subdomains' }
  if (fields[2].length === 0) return { ok: false, error: 'invalid path' }
  if (fields[3] !== 'TRUE' && fields[3] !== 'FALSE') return { ok: false, error: 'invalid secure flag' }
  if (!isFinite(Number(fields[4]))) return { ok: false, error: 'invalid expiration' }
  if (fields[5].length === 0) return { ok: false, error: 'invalid name' }
  if (fields[6].length === 0) return { ok: false, error: 'invalid value' }
  return { ok: true, value: fields }
}

const isCommentOrNewLine = (s: string) => s === '' || s.startsWith('\n') || s.startsWith('#')

const CookiesTextField: React.FC = () => {
  const serverAddr = useAtomValue(serverURL)
  const savedCookies = useAtomValue(serverSideCookiesState)

  const { pushMessage } = useToast()

  const cookies$ = useMemo(() => new Subject<string>(), [])

  const submitCookies = (cookies: string) =>
    ffetch(`${serverAddr}/api/v1/cookies`, {
      method: 'POST',
      body: JSON.stringify({
        cookies
      })
    })

  const deleteCookies = async () => {
    try {
      await ffetch(`${serverAddr}/api/v1/cookies`, {
        method: 'DELETE',
      })
      pushMessage(i18n.t('cookiesDeleted'), 'success')
      pushMessage(i18n.t('cookiesReloadMessage'), 'info')
    } catch (e) {
      pushMessage(String(e), 'error')
    }
  }

  const validateNetscapeCookies = (cookies: string): string | null => {
    const lines = cookies.split('\n')
    const validLines: string[] = []

    lines.forEach((line, i) => {
      if (isCommentOrNewLine(line)) return

      const result = validateCookie(line)
      if (!result.ok) {
        pushMessage(`${i18n.t('cookiesErrorLine')} ${i + 1}: ${result.error}`, 'warning')
        return
      }
      validLines.push(result.value.join('\t'))
    })

    if (validLines.length === 0) return null
    return validLines.map(l => `${l}\n`).join('')
  }

  useSubscription(
    cookies$.pipe(
      debounceTime(650),
      distinctUntilChanged()
    ),
    async (cookies) => {
      const parsed = validateNetscapeCookies(cookies)
      if (parsed === null) {
        pushMessage(i18n.t('cookiesNoValid'), 'warning')
        return
      }
      try {
        await submitCookies(parsed.trimEnd())
        pushMessage(`${i18n.t('cookiesSaved')} (${parsed.split('\n').length})`, 'success')
        pushMessage(i18n.t('cookiesReloadMessage'), 'info')
      } catch (e) {
        pushMessage(`${e}`, 'error')
      }
    }
  )

  return (
    <>
      <TextField
        label={i18n.t('netscapeCookiesLabel')}
        multiline
        maxRows={20}
        minRows={4}
        fullWidth
        defaultValue={savedCookies}
        onChange={(e) => cookies$.next(e.currentTarget.value)}
      />
      <Button onClick={deleteCookies}>{i18n.t('deleteCookies')}</Button>
    </>
  )
}

export default CookiesTextField
