import { FileUpload } from '@mui/icons-material'
import {
  Checkbox,
  FormControlLabel,
  Grid,
  IconButton,
  InputAdornment,
  TextField
} from '@mui/material'
import { FC, useRef } from 'react'
import { useI18n } from '../../hooks/useI18n'

type Props = {
  url: string
  isPlaylist: boolean
  disabled: boolean
  onUrlChange: (url: string) => void
  onPlaylistToggle: () => void
  onFileUpload: (urls: string[]) => void
}

const UrlInput: FC<Props> = ({
  url,
  isPlaylist,
  disabled,
  onUrlChange,
  onPlaylistToggle,
  onFileUpload,
}) => {
  const { i18n } = useI18n()
  const inputRef = useRef<HTMLInputElement>(null)

  const parseUrlListFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.currentTarget.files
    if (!files || files.length < 1) return

    const file = await files[0].text()
    const urls = file.split('\n').filter(Boolean)
    onFileUpload(urls)
  }

  return (
    <>
      <Grid container>
        <TextField
          multiline
          fullWidth
          ref={inputRef}
          label={i18n.t('urlInput')}
          variant="outlined"
          value={url}
          onChange={(e) => onUrlChange(e.target.value)}
          disabled={disabled}
          InputProps={{
            endAdornment: (
              <InputAdornment position="end">
                <label htmlFor="icon-button-file">
                  <input
                    hidden
                    id="icon-button-file"
                    type="file"
                    accept=".txt"
                    onChange={parseUrlListFile}
                  />
                  <IconButton
                    color="primary"
                    aria-label="upload file"
                    component="span"
                  >
                    <FileUpload />
                  </IconButton>
                </label>
              </InputAdornment>
            ),
          }}
        />
      </Grid>
      <Grid container spacing={1} pt={2}>
        <Grid item>
          <FormControlLabel
            control={<Checkbox onChange={onPlaylistToggle} />}
            checked={isPlaylist}
            label={i18n.t('playlistCheckbox')}
          />
        </Grid>
      </Grid>
    </>
  )
}

export default UrlInput
