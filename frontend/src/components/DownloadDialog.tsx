import CloseIcon from '@mui/icons-material/Close'
import {
  Box,
  Button,
  Container,
  Grid,
  IconButton,
  Paper
} from '@mui/material'
import AppBar from '@mui/material/AppBar'
import Dialog from '@mui/material/Dialog'
import Slide from '@mui/material/Slide'
import Toolbar from '@mui/material/Toolbar'
import Typography from '@mui/material/Typography'
import { TransitionProps } from '@mui/material/transitions'
import { useAtom, useAtomValue } from 'jotai'
import {
  FC,
  Suspense,
  forwardRef,
  useState,
  useTransition
} from 'react'
import {
  cookiesTemplateState,
  customArgsState,
  filenameTemplateState,
  savedTemplatesState
} from '../atoms/downloadTemplate'
import { settingsState } from '../atoms/settings'
import { connectedState } from '../atoms/status'
import FormatsGrid from './FormatsGrid'
import { useToast } from '../hooks/toast'
import { useI18n } from '../hooks/useI18n'
import { useRPC } from '../hooks/useRPC'
import type { DLMetadata } from '../types'
import { toFormatArgs } from '../utils'
import CustomArgsTextField from './CustomArgsTextField'
import ExtraDownloadOptions from './ExtraDownloadOptions'
import LoadingBackdrop from './LoadingBackdrop'
import UrlInput from './download/UrlInput'
import FilenameOptions from './download/FilenameOptions'

const Transition = forwardRef(function Transition(
  props: TransitionProps & { children: React.ReactElement },
  ref: React.Ref<unknown>,
) {
  return <Slide direction="up" ref={ref} {...props} />
})

type Props = {
  open: boolean
  onClose: () => void
  onDownloadStart: (url: string) => void
}

const DownloadDialog: FC<Props> = ({ open, onClose, onDownloadStart }) => {
  const settings = useAtomValue(settingsState)
  const isConnected = useAtomValue(connectedState)
  const savedTemplates = useAtomValue(savedTemplatesState)
  const customArgs = useAtomValue(customArgsState)
  const cookies = useAtomValue(cookiesTemplateState)

  const [filenameTemplate, setFilenameTemplate] = useAtom(filenameTemplateState)

  const [url, setUrl] = useState('')
  const [isPlaylist, setIsPlaylist] = useState(false)
  const [downloadPath, setDownloadPath] = useState('')
  const [downloadFormats, setDownloadFormats] = useState<DLMetadata>()
  const [pickedVideoFormat, setPickedVideoFormat] = useState('')
  const [pickedAudioFormat, setPickedAudioFormat] = useState('')
  const [pickedBestFormat, setPickedBestFormat] = useState('')
  const [isFormatsLoading, setIsFormatsLoading] = useState(false)

  const { i18n } = useI18n()
  const { client } = useRPC()
  const { pushMessage } = useToast()
  const [isPending, startTransition] = useTransition()

  const sendUrl = async (immediate?: string) => {
    for (const line of (immediate ? [immediate] : url.split('\n'))) {
      if (!line.trim()) continue

      const codes = new Array<string>()
      if (pickedVideoFormat) codes.push(pickedVideoFormat)
      if (pickedAudioFormat) codes.push(pickedAudioFormat)
      if (pickedBestFormat) codes.push(pickedBestFormat)

      const downloadTemplate = `${customArgs} ${cookies}`
        .replace(/  +/g, ' ')
        .trim()

      await new Promise(r => setTimeout(r, 10))
      client.download({
        url: line,
        args: `${toFormatArgs(codes)} ${downloadTemplate}`,
        pathOverride: downloadPath ?? '',
        renameTo: settings.fileRenaming
          ? filenameTemplate + (settings.autoFileExtension ? '.%(ext)s' : '')
          : '',
        playlist: isPlaylist,
      })

      onDownloadStart(line)
    }

    resetState()
  }

  const sendUrlFormatSelection = () => {
    setPickedAudioFormat('')
    setPickedVideoFormat('')
    setPickedBestFormat('')

    if (isPlaylist) {
      pushMessage(i18n.t('formatSelectionPlaylistWarning'), 'warning')
      resetState()
      onClose()
      return
    }

    setIsFormatsLoading(true)
    client.formats(url)
      ?.then(formats => {
        if (formats._type === 'playlist') {
          pushMessage(i18n.t('formatSelectionPlaylistInfo'), 'info')
          resetState()
          onClose()
          return
        }
        setDownloadFormats(formats)
      })
      .finally(() => setIsFormatsLoading(false))
  }

  const resetState = () => {
    setUrl('')
    setDownloadFormats(undefined)
    setPickedVideoFormat('')
    setPickedAudioFormat('')
    setPickedBestFormat('')
  }

  const formatsVisible = settings.formatSelection && downloadFormats != null

  return (
    <Dialog
      fullScreen
      open={open}
      onClose={onClose}
      TransitionComponent={Transition}
    >
      <LoadingBackdrop isLoading={isPending || isFormatsLoading} />
      <AppBar sx={{ position: 'relative' }}>
        <Toolbar>
          <IconButton edge="start" color="inherit" onClick={onClose} aria-label="close">
            <CloseIcon />
          </IconButton>
          <Typography sx={{ ml: 2, flex: 1 }} variant="h6" component="div">
            {i18n.t('downloadDialogTitle')}
          </Typography>
        </Toolbar>
      </AppBar>
      <Box sx={{
        backgroundColor: (theme) => theme.palette.background.default,
        minHeight: (theme) => `calc(99vh - ${theme.mixins.toolbar.minHeight}px)`
      }}>
        <Container sx={{ my: 4 }}>
          <Grid container spacing={2}>
            <Grid item xs={12}>
              <Paper elevation={4} sx={{ p: 2, display: 'flex', flexDirection: 'column' }}>
                <UrlInput
                  url={url}
                  isPlaylist={isPlaylist}
                  disabled={!isConnected || formatsVisible}
                  onUrlChange={setUrl}
                  onPlaylistToggle={() => setIsPlaylist(s => !s)}
                  onFileUpload={(urls) => urls.forEach(u => sendUrl(u))}
                />

                {settings.enableCustomArgs && (
                  <Grid container spacing={1} sx={{ mt: 1 }}>
                    <Grid item xs={12}>
                      <CustomArgsTextField />
                    </Grid>
                  </Grid>
                )}

                <FilenameOptions
                  filenameTemplate={filenameTemplate}
                  disabled={!isConnected || formatsVisible}
                  onFilenameChange={setFilenameTemplate}
                  onPathChange={setDownloadPath}
                />

                <Suspense>
                  {savedTemplates.length > 0 && <ExtraDownloadOptions />}
                </Suspense>

                <Grid container pt={2} justifyContent="flex-end">
                  <Grid item>
                    <Button
                      variant="contained"
                      disabled={url === ''}
                      onClick={() => settings.formatSelection
                        ? startTransition(() => sendUrlFormatSelection())
                        : startTransition(async () => await sendUrl())
                      }
                    >
                      {settings.formatSelection
                        ? i18n.t('selectFormatButton')
                        : i18n.t('startButton')
                      }
                    </Button>
                  </Grid>
                </Grid>
              </Paper>
            </Grid>
          </Grid>

          {downloadFormats && (
            <FormatsGrid
              downloadFormats={downloadFormats}
              onBestQualitySelected={(id) => {
                setPickedBestFormat(id)
                setPickedVideoFormat('')
                setPickedAudioFormat('')
              }}
              onVideoSelected={(id) => {
                setPickedVideoFormat(id)
                setPickedBestFormat('')
              }}
              onAudioSelected={(id) => {
                setPickedAudioFormat(id)
                setPickedBestFormat('')
              }}
              onClear={() => {
                setPickedAudioFormat('')
                setPickedVideoFormat('')
                setPickedBestFormat('')
              }}
              onSubmit={sendUrl}
              pickedBestFormat={pickedBestFormat}
              pickedVideoFormat={pickedVideoFormat}
              pickedAudioFormat={pickedAudioFormat}
            />
          )}
        </Container>
      </Box>
    </Dialog>
  )
}

export default DownloadDialog
