import { useAuth } from '../auth/context'
import { FullScreenMessage } from '../components/FullScreenMessage'
import { IconLock } from '../components/icons'
import { ErrorBanner } from '../components/ui'
import { btnPrimary, btnSecondary } from '../lib/styles'

/** Usuario autenticado pero fuera de finops_members (RLS le devolvería todo vacío). */
export function NoAccessPage() {
  const { user, membership, membershipError, recheckMembership, signOut } = useAuth()
  const failed = membership === 'error'

  return (
    <FullScreenMessage wide>
      <div className="flex items-start gap-3">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-700">
          <IconLock size={18} />
        </div>
        <div className="min-w-0">
          <h1 className="text-base font-semibold text-slate-900">
            {failed ? 'No se pudo verificar tu acceso' : 'Sin acceso a la plataforma FinOps'}
          </h1>
          {failed ? (
            <div className="mt-2">
              <ErrorBanner error={membershipError ?? 'Error desconocido'} />
            </div>
          ) : (
            <p className="mt-1 text-sm leading-relaxed text-slate-600">
              Tu usuario no tiene acceso a la plataforma FinOps; pide a un administrador que te agregue.
            </p>
          )}
          <dl className="mt-4 rounded-md bg-slate-50 px-3 py-2 text-xs text-slate-600">
            <div className="flex gap-2">
              <dt className="font-medium">Usuario:</dt>
              <dd className="truncate">{user?.email}</dd>
            </div>
            <div className="mt-1 flex gap-2">
              <dt className="font-medium">ID:</dt>
              <dd className="truncate font-mono">{user?.id}</dd>
            </div>
          </dl>
          <p className="mt-2 text-xs text-slate-500">
            Comparte este ID con el administrador: debe registrarlo en <span className="font-mono">finops_members</span>.
          </p>
          <div className="mt-5 flex gap-2">
            <button type="button" className={btnPrimary} onClick={recheckMembership}>
              Volver a verificar
            </button>
            <button type="button" className={btnSecondary} onClick={() => void signOut()}>
              Cerrar sesión
            </button>
          </div>
        </div>
      </div>
    </FullScreenMessage>
  )
}
