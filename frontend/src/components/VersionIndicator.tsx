import { Chip } from '@mui/material'
import { ytdlpRpcVersionState } from '../atoms/status'
import { useAtomValue } from 'jotai'
import { useI18n } from '../hooks/useI18n'

const VersionIndicator: React.FC = () => {
  const version = useAtomValue(ytdlpRpcVersionState)
  const { i18n } = useI18n()

  return (
    <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
      <Chip label={`${i18n.t('versionUiLabel')} v${__APP_VERSION__}`} variant="outlined" size="small" />
      <Chip label={`${i18n.t('versionRpcLabel')} v${version.rpcVersion}`} variant="outlined" size="small" />
      <Chip label={`${i18n.t('versionYtdlpLabel')} v${version.ytdlpVersion}`} variant="outlined" size="small" />
    </div>
  )
}

export default VersionIndicator