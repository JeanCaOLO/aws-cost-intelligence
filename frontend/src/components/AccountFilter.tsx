import { fetchAccounts } from '../lib/api'
import { inputSmCls } from '../lib/styles'
import { useAccountFilter } from '../lib/useAccountFilter'
import { useAsync } from '../lib/useAsync'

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

/** Selector de cuenta de la pantalla; solo lo ve el administrador. */
export function AccountFilter() {
  const { isAdmin, accountId, setAccountId } = useAccountFilter()
  return isAdmin ? <AccountSelect value={accountId} onChange={setAccountId} /> : null
}
