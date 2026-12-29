import { Navigate, Outlet, useLocation } from 'react-router'
import { Spinner } from '../components/ui'
import { NoAccessPage } from '../pages/NoAccessPage'
import { SetPasswordPage } from '../pages/SetPasswordPage'
import { useAuth } from './context'

/** Carga sin marca: todavía no se sabe si el usuario es de OLO o de Mayoreo. */
function Loading({ label }: { label: string }) {
  return (
    <div className="grid h-full place-items-center bg-white">
      <Spinner label={label} />
    </div>
  )
}

/** Protege las rutas: exige sesión y membresía en finops_members. */
export function RequireAuth() {
  const { initializing, session, membership, passwordSetupRequired } = useAuth()
  const location = useLocation()

  if (initializing) {
    return (
      <Loading label="Restaurando sesión…" />
    )
  }
  if (!session) {
    return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />
  }
  if (passwordSetupRequired) return <SetPasswordPage />
  if (membership === 'checking' || membership === 'unknown') {
    return (
      <Loading label="Verificando acceso a la plataforma…" />
    )
  }
  if (membership !== 'member') return <NoAccessPage />
  return <Outlet />
}
