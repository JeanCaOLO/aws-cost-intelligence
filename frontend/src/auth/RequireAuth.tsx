import { Navigate, Outlet, useLocation } from 'react-router'
import { FullScreenMessage } from '../components/FullScreenMessage'
import { Spinner } from '../components/ui'
import { NoAccessPage } from '../pages/NoAccessPage'
import { SetPasswordPage } from '../pages/SetPasswordPage'
import { useAuth } from './context'

/** Protege las rutas: exige sesión y membresía en finops_members. */
export function RequireAuth() {
  const { initializing, session, membership, passwordSetupRequired } = useAuth()
  const location = useLocation()

  if (initializing) {
    return (
      <FullScreenMessage>
        <Spinner label="Restaurando sesión…" />
      </FullScreenMessage>
    )
  }
  if (!session) {
    return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />
  }
  if (passwordSetupRequired) return <SetPasswordPage />
  if (membership === 'checking' || membership === 'unknown') {
    return (
      <FullScreenMessage>
        <Spinner label="Verificando acceso a la plataforma…" />
      </FullScreenMessage>
    )
  }
  if (membership !== 'member') return <NoAccessPage />
  return <Outlet />
}
