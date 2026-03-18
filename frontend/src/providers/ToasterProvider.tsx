import { Alert, IconButton, Snackbar } from "@mui/material"
import CloseIcon from '@mui/icons-material/Close'
import { Toast, toastDuration, toastListState } from '../atoms/toast'
import { useCallback, useEffect } from 'react'
import { useAtom } from 'jotai'

const Toaster: React.FC = () => {
  const [toasts, setToasts] = useAtom(toastListState)

  const deletePredicate = (t: Toast) =>
    (Date.now() - t.createdAt) < toastDuration(t)

  const dismissToast = useCallback((index: number) => {
    setToasts(t => t.map((toast, i) =>
      i === index ? { ...toast, open: false } : toast
    ))
  }, [setToasts])

  useEffect(() => {
    if (toasts.length > 0) {
      const closer = setInterval(() => {
        setToasts(t => t.map(t => ({ ...t, open: deletePredicate(t) })))
      }, 900)

      const cleaner = setInterval(() => {
        setToasts(t => t.filter(deletePredicate))
      }, 8500)

      return () => {
        clearInterval(closer)
        clearInterval(cleaner)
      }
    }
  }, [setToasts, toasts.length])

  return (
    <>
      {toasts.map((toast, index) => (
        <Snackbar
          key={index}
          open={toast.open}
          sx={index > 0 ? { marginBottom: index * 6.5 } : null}
        >
          <Alert
            variant="filled"
            severity={toast.severity}
            action={
              <IconButton
                size="small"
                aria-label="close"
                color="inherit"
                onClick={() => dismissToast(index)}
              >
                <CloseIcon fontSize="small" />
              </IconButton>
            }
          >
            {toast.message}
          </Alert>
        </Snackbar>
      ))}
    </>
  )
}

export default Toaster