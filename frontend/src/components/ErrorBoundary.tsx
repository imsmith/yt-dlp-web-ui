import ErrorIcon from '@mui/icons-material/Error'
import { Button, Container, SvgIcon, Typography, styled } from '@mui/material'
import { Link } from 'react-router-dom'
import { useI18n } from '../hooks/useI18n'

const FlexContainer = styled(Container)({
  display: 'flex',
  minWidth: '100%',
  minHeight: '80vh',
  alignItems: 'center',
  justifyContent: 'center',
  flexDirection: 'column'
})

const Title = styled(Typography)({
  display: 'flex',
  width: '100%',
  alignItems: 'center',
  justifyContent: 'center',
  paddingBottom: '0.5rem'
})

const ErrorBoundary: React.FC = () => {
  const { i18n } = useI18n()
  return (
    <FlexContainer>
      <Title fontWeight={'500'} fontSize={72} color={'gray'}>
        <SvgIcon sx={{ fontSize: '200px' }}>
          <ErrorIcon />
        </SvgIcon>
      </Title>
      <Title fontWeight={'500'} fontSize={36} color={'gray'}>
        {i18n.t('errorOccurred')}
      </Title>
      <Title fontWeight={'400'} fontSize={28} color={'gray'}>
        {i18n.t('errorCheckSettings')}
      </Title>
      <Link to={'/settings'} >
        <Button variant='contained' sx={{ mt: 2 }}>
          {i18n.t('errorGotoSettings')}
        </Button>
      </Link>
      <Typography sx={{ mt: 2 }} color={'gray'} fontWeight={500}>
        {i18n.t('errorOrLogin')}
      </Typography>
      <Link to={'/login'} >
        <Button variant='contained' sx={{ mt: 2 }}>
          {i18n.t('errorLoginButton')}
        </Button>
      </Link>
    </FlexContainer>
  )
}

export default ErrorBoundary
