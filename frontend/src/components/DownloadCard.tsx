import {
  Button,
  Card,
  CardActionArea,
  CardActions,
  CardContent,
  CardMedia,
  Chip,
  IconButton,
  LinearProgress,
  Skeleton,
  Stack,
  Tooltip,
  Typography
} from '@mui/material'
import { useAtomValue } from 'jotai'
import { useCallback } from 'react'
import { useI18n } from '../hooks/useI18n'
import { serverURL } from '../atoms/settings'
import { RPCResult } from '../types'
import { base64URLEncode, ellipsis, formatSize, formatSpeedMiB, mapProcessStatus } from '../utils'
import ResolutionBadge from './ResolutionBadge'
import ClearIcon from '@mui/icons-material/Clear'
import StopCircleIcon from '@mui/icons-material/StopCircle'
import OpenInBrowserIcon from '@mui/icons-material/OpenInBrowser'
import SaveAltIcon from '@mui/icons-material/SaveAlt'
import ReplayIcon from '@mui/icons-material/Replay'
import { ProcessStatus } from '../types'

type Props = {
  download: RPCResult
  onStop: () => void
  onCopy: () => void
  onRetry?: () => void
}

const DownloadCard: React.FC<Props> = ({ download, onStop, onCopy, onRetry }) => {
  const serverAddr = useAtomValue(serverURL)
  const { i18n } = useI18n()

  const isCompleted = useCallback(
    () => download.progress.process_status === ProcessStatus.COMPLETED,
    [download.progress.process_status]
  )

  const isErrored = useCallback(
    () => download.progress.process_status === ProcessStatus.ERRORED,
    [download.progress.process_status]
  )

  const percentageToNumber = useCallback(
    () => isCompleted() || isErrored()
      ? 100
      : Number(download.progress.percentage.replace('%', '')),
    [download.progress.percentage, isCompleted, isErrored]
  )

  const viewFile = (path: string) => {
    const encoded = base64URLEncode(path)
    window.open(`${serverAddr}/filebrowser/v/${encoded}?token=${localStorage.getItem('token')}`)
  }

  const downloadFile = (path: string) => {
    const encoded = base64URLEncode(path)
    window.open(`${serverAddr}/filebrowser/d/${encoded}?token=${localStorage.getItem('token')}`)
  }

  return (
    <Card>
      <CardActionArea onClick={() => {
        navigator.clipboard.writeText(download.info.url)
        onCopy()
      }}>
        {download.info.thumbnail !== '' ?
          <CardMedia
            component="img"
            height={180}
            image={download.info.thumbnail}
          /> :
          <Skeleton variant="rectangular" height={180} />
        }
        {download.progress.percentage ?
          <LinearProgress
            variant="determinate"
            value={percentageToNumber()}
            color={isErrored() ? "error" : isCompleted() ? "success" : "primary"}
          /> :
          null
        }
        <CardContent>
          {download.info.title !== '' ?
            <Typography gutterBottom variant="h6" component="div">
              {ellipsis(download.info.title, 100)}
            </Typography> :
            <Skeleton />
          }
          <Stack direction="row" spacing={0.5} py={1}>
            <Chip
              label={
                isCompleted()
                  ? i18n.t('completedStatus')
                  : mapProcessStatus(download.progress.process_status)
              }
              color="primary"
              size="small"
            />
            <Typography>
              {!isCompleted() ? download.progress.percentage : ''}
            </Typography>
            <Typography>
              &nbsp;
              {!isCompleted() ? formatSpeedMiB(download.progress.speed) : ''}
            </Typography>
            <Typography>
              {formatSize(download.info.filesize_approx ?? 0)}
            </Typography>
            <ResolutionBadge resolution={download.info.resolution} />
          </Stack>
        </CardContent>
      </CardActionArea>
      <CardActions>
        {isErrored() ? (
          <>
            <Tooltip title={i18n.t('retryThisDownload')}>
              <IconButton onClick={onRetry}>
                <ReplayIcon />
              </IconButton>
            </Tooltip>
            <Tooltip title={i18n.t('clearFromView')}>
              <IconButton onClick={onStop}>
                <ClearIcon />
              </IconButton>
            </Tooltip>
          </>
        ) : isCompleted() ? (
          <>
            <Tooltip title={i18n.t('clearFromView')}>
              <IconButton onClick={onStop}>
                <ClearIcon />
              </IconButton>
            </Tooltip>
            <Tooltip title={i18n.t('downloadThisFile')}>
              <IconButton onClick={() => downloadFile(download.output.savedFilePath)}>
                <SaveAltIcon />
              </IconButton>
            </Tooltip>
            <Tooltip title={i18n.t('openInNewTab')}>
              <IconButton onClick={() => viewFile(download.output.savedFilePath)}>
                <OpenInBrowserIcon />
              </IconButton>
            </Tooltip>
          </>
        ) : (
          <Tooltip title={i18n.t('stopThisDownload')}>
            <IconButton onClick={onStop}>
              <StopCircleIcon />
            </IconButton>
          </Tooltip>
        )}
      </CardActions>
    </Card>
  )
}

export default DownloadCard