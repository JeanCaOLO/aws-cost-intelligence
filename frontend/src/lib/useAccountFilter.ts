import { useSearchParams } from 'react-router'
import { useAuth } from '../auth/context'

/**
 * Cuenta elegida por el administrador (`?account=` en la URL; '' = todas). Para un viewer siempre es '':
 * la RLS ya limita sus datos a las cuentas asignadas.
 */
export function useAccountFilter() {
  const { isAdmin } = useAuth()
  const [params, setParams] = useSearchParams()
  const accountId = isAdmin ? (params.get('account') ?? '') : ''
  const setAccountId = (value: string) => {
    const next = new URLSearchParams(params)
    if (value) next.set('account', value)
    else next.delete('account')
    setParams(next, { replace: true })
  }
  return { isAdmin, accountId, setAccountId }
}

/** Conserva la cuenta elegida al pasar de una pantalla a otra. */
export const withAccount = (path: string, accountId: string) =>
  accountId ? `${path}?account=${encodeURIComponent(accountId)}` : path
