import {
  Autocomplete,
  Box,
  FormControl,
  Grid,
  MenuItem,
  Select,
  SelectChangeEvent,
  TextField
} from '@mui/material'
import { FC, useState } from 'react'
import { useAtomValue } from 'jotai'
import { settingsState } from '../../atoms/settings'
import { availableDownloadPathsState } from '../../atoms/status'
import { useI18n } from '../../hooks/useI18n'

type Props = {
  filenameTemplate: string
  disabled: boolean
  onFilenameChange: (value: string) => void
  onPathChange: (path: string) => void
}

const FilenameOptions: FC<Props> = ({
  filenameTemplate,
  disabled,
  onFilenameChange,
  onPathChange,
}) => {
  const settings = useAtomValue(settingsState)
  const availableDownloadPaths = useAtomValue(availableDownloadPathsState)
  const { i18n } = useI18n()
  const [fileExtension, setFileExtension] = useState('.%(ext)s')

  const handleFileExtensionChange = (e: SelectChangeEvent<string>) => {
    setFileExtension(e.target.value)
  }

  const gridWidth = () => {
    if (!settings.autoFileExtension && !settings.pathOverriding) return 12
    if (!settings.autoFileExtension && settings.pathOverriding) return 8
    if (settings.autoFileExtension && !settings.pathOverriding) return 10
    return 6
  }

  // Nothing to show if none of the filename options are enabled
  if (!settings.fileRenaming && !settings.pathOverriding) return null

  return (
    <Grid container spacing={1} sx={{ mt: 1 }}>
      {settings.fileRenaming && (
        <Grid item xs={gridWidth()}>
          <TextField
            sx={{ mt: 1 }}
            fullWidth
            label={i18n.t('customFilename')}
            variant="outlined"
            value={filenameTemplate}
            onChange={(e) => onFilenameChange(e.target.value)}
            disabled={disabled}
          />
        </Grid>
      )}
      {settings.autoFileExtension && (
        <Grid item xs={2}>
          <Select
            sx={{ mt: 1 }}
            fullWidth
            label={i18n.t('autoFileExtension')}
            value={fileExtension}
            onChange={handleFileExtensionChange}
            variant="outlined"
          >
            <MenuItem value=".%(ext)s">Auto</MenuItem>
            <MenuItem value=".mp4">mp4</MenuItem>
            <MenuItem value=".mkv">mkv</MenuItem>
          </Select>
        </Grid>
      )}
      {settings.pathOverriding && (
        <Grid item xs={4}>
          <FormControl fullWidth>
            <Autocomplete
              disablePortal
              options={availableDownloadPaths.map((dir) => ({ label: dir, dir }))}
              autoHighlight
              getOptionLabel={(option) => option.label}
              onChange={(_, value) => onPathChange(value?.dir ?? '')}
              renderOption={(props, option) => (
                <Box
                  component="li"
                  sx={{ '& > img': { mr: 2, flexShrink: 0 } }}
                  {...props}
                >
                  {option.label}
                </Box>
              )}
              sx={{ width: '100%', mt: 1 }}
              renderInput={(params) => (
                <TextField {...params} label={i18n.t('customPath')} />
              )}
            />
          </FormControl>
        </Grid>
      )}
    </Grid>
  )
}

export default FilenameOptions
