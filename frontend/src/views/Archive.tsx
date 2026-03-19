import { Container, FormControl, Grid2, InputLabel, MenuItem, Pagination, Select } from '@mui/material'
import { useAtomValue } from 'jotai'
import { useI18n } from '../hooks/useI18n'
import { useEffect, useState, useTransition } from 'react'
import { serverURL } from '../atoms/settings'
import ArchiveCard from '../components/ArchiveCard'
import EmptyArchive from '../components/EmptyArchive'
import { useToast } from '../hooks/toast'
import { ffetch } from '../lib/httpClient'
import { ArchiveEntry, PaginatedResponse } from '../types'
import LoadingBackdrop from '../components/LoadingBackdrop'

const Archive: React.FC = () => {
  const [isLoading, setLoading] = useState(true)
  const [archiveEntries, setArchiveEntries] = useState<ArchiveEntry[]>()

  const [currentCursor, setCurrentCursor] = useState(0)
  const [cursor, setCursor] = useState({ first: 0, next: 0 })
  const [pageSize, setPageSize] = useState(25)

  const [isPending, startTransition] = useTransition()

  const serverAddr = useAtomValue(serverURL)
  const { pushMessage } = useToast()
  const { i18n } = useI18n()

  const fetchArchived = async (startCursor = 0) => {
    try {
      const r = await ffetch<PaginatedResponse<ArchiveEntry[]>>(`${serverAddr}/archive?id=${startCursor}&limit=${pageSize}`)
      setArchiveEntries(r.data)
      setCursor({ ...cursor, first: r.first, next: r.next })
    } catch (e) {
      pushMessage(String(e), 'error')
    }
  }

  const softDelete = async (id: string) => {
    try {
      await ffetch<ArchiveEntry[]>(`${serverAddr}/archive/soft/${id}`, { method: 'DELETE' })
      startTransition(async () => await fetchArchived())
    } catch (e) {
      pushMessage(String(e), 'error')
    }
  }

  const hardDelete = async (id: string) => {
    try {
      await ffetch<ArchiveEntry[]>(`${serverAddr}/archive/hard/${id}`, { method: 'DELETE' })
      startTransition(async () => await fetchArchived())
    } catch (e) {
      pushMessage(String(e), 'error')
    }
  }

  const setPage = (page: number) => setCurrentCursor(pageSize * (page - 1))

  useEffect(() => {
    fetchArchived(currentCursor).then(() => setLoading(false))
  }, [currentCursor])

  return (
    <Container maxWidth="xl" sx={{ mt: 4, mb: 8, minHeight: '80vh' }}>
      <LoadingBackdrop isLoading={isPending || isLoading} />
      {
        archiveEntries && archiveEntries.length !== 0 ?
          <Grid2
            container
            spacing={{ xs: 2, md: 2 }}
            columns={{ xs: 4, sm: 8, md: 12, xl: 12 }}
            pt={2}
            sx={{ minHeight: '77.5vh' }}
          >
            {
              archiveEntries.map((entry) => (
                <Grid2 size={{ xs: 4, sm: 8, md: 4, xl: 3 }} key={entry.id}>
                  <ArchiveCard
                    entry={entry}
                    onDelete={() => startTransition(async () => await softDelete(entry.id))}
                    onHardDelete={() => startTransition(async () => await hardDelete(entry.id))}
                  />
                </Grid2>
              ))
            }
          </Grid2>
          : <EmptyArchive />
      }
      <Pagination
        sx={{ mx: 'auto', pt: 2 }}
        count={Math.floor(cursor.next / pageSize) + 1}
        onChange={(_, v) => setPage(v)}
      />
      <FormControl variant="standard" sx={{ m: 1, minWidth: 120 }}>
        <InputLabel id="page-size-select-label">{i18n.t('pageSizeLabel')}</InputLabel>
        <Select
          labelId="page-size-select-label"
          value={pageSize}
          onChange={(e) => setPageSize(Number(e.target.value))}
          label={i18n.t('pageSizeLabel')}
        >
          <MenuItem value={25}>25</MenuItem>
          <MenuItem value={50}>50</MenuItem>
          <MenuItem value={100}>100</MenuItem>
        </Select>
      </FormControl>
    </Container>
  )
}

export default Archive
