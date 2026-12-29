import { useAuth } from '../auth/context'
import { fetchAccounts } from '../lib/api'
import { inputSmCls } from '../lib/styles'
import { useAccountFilter } from '../lib/useAccountFilter'
import { useAsync } from '../lib/useAsync'
import { IconLock } from './icons'

function AccountSelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const accounts = useAsync(fetchAccounts, 'accounts')
  const list = accounts.data ?? []
  return (
    <select
      aria-label="Filtrar por cuenta AWS"
      className={`${inputSmCls} w-60 max-w-full`}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    >
      <option value="">{list.length === 2 ? 'Ambas cuentas' : 'Todas las cuentas'}</option>
      {list.map((a) => (
        <option key={a.account_id} value={a.account_id}>
          {a.account_name} ({a.account_id})
        </option>
      ))}
      {value && !list.some((a) => a.account_id === value) && <option value={value}>{value}</option>}
    </select>
  )
}

/** Cuenta del viewer: mismo lugar que el filtro del administrador, pero fija (la RLS ya limita sus datos). */
function FixedAccount() {
  const { accountIds } = useAuth()
  const accounts = useAsync(fetchAccounts, 'accounts')
  if (accountIds.length === 0) return null
  const label = accountIds.map((id) => {
    const name = accounts.data?.find((a) => a.account_id === id)?.account_name
    return name ? `${name} (${id})` : id
  }).join(', ')
  return (
    <div className="relative" title="Su usuario solo tiene acceso a esta cuenta">
      <IconLock size={13} className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-slate-500" />
      <select aria-label="Cuenta AWS asignada (no editable)" disabled className={`${inputSmCls} w-64 max-w-full cursor-not-allowed appearance-none bg-slate-100! pl-7.5 font-semibold text-slate-700! opacity-100`}>
        <option>{label}</option>
      </select>
    </div>
  )
}

/** Selector de cuenta de la pantalla: editable para el administrador, fijo para el viewer. */
export function AccountFilter() {
  const { isAdmin, accountId, setAccountId } = useAccountFilter()
  return isAdmin ? <AccountSelect value={accountId} onChange={setAccountId} /> : <FixedAccount />
}
