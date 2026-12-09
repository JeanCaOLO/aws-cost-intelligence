import { useMemo, useState } from 'react'
import { Badge, Card, EmptyState, ErrorBanner, PageHeader, RefreshButton, SkeletonRows } from '../components/ui'
import { fetchAccounts, fetchCostSummary } from '../lib/api'
import { fmtPeriod, fmtRelative, fmtUsd } from '../lib/format'
import { inputCls, tdCls, tdNum, thCls } from '../lib/styles'
import { useAsync } from '../lib/useAsync'

const ENV_TONE: Record<string, 'good' | 'warn' | 'info' | 'neutral'> = {
  prod: 'warn',
  production: 'warn',
  staging: 'info',
  qa: 'info',
  dev: 'good',
  development: 'good',
}

export default function AccountsPage() {
  const accounts = useAsync(fetchAccounts, 'accounts')
  const summary = useAsync(() => fetchCostSummary(), 'summary')
  const [query, setQuery] = useState('')

  const costByAccount = useMemo(
    () => new Map((summary.data?.by_account ?? []).map((r) => [r.key, r.unblended_cost])),
    [summary.data],
  )

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase()
    const list = accounts.data ?? []
    if (!q) return list
    return list.filter((a) =>
      [a.account_id, a.account_name, a.email, a.environment, a.business_unit].some((v) => v?.toLowerCase().includes(q)),
    )
  }, [accounts.data, query])

  const total = accounts.data?.length ?? 0
  const active = accounts.data?.filter((a) => a.is_active !== false).length ?? 0
  const period = summary.data?.billing_period

  return (
    <>
      <PageHeader
        title="Cuentas"
        subtitle={
          total
            ? `${total} cuentas de la AWS Organization · ${active} activas`
            : 'Cuentas miembro de la AWS Organization sincronizadas por el worker de organización.'
        }
        actions={
          <RefreshButton
            loading={accounts.loading}
            onClick={() => {
              accounts.reload()
              summary.reload()
            }}
          />
        }
      />
      {accounts.error && (
        <div className="mb-4">
          <ErrorBanner error={accounts.error} onRetry={accounts.reload} />
        </div>
      )}
      <Card
        bodyClassName="p-0"
        title="Cuentas registradas"
        subtitle={period ? `Costo unblended de ${fmtPeriod(period)}` : undefined}
        actions={
          <input
            type="search"
            placeholder="Buscar cuenta, correo, entorno…"
            aria-label="Buscar cuentas"
            className={`${inputCls} w-64 py-1 text-xs`}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        }
      >
        {accounts.loading && !accounts.data ? (
          <div className="p-4">
            <SkeletonRows rows={5} />
          </div>
        ) : total === 0 ? (
          <EmptyState
            title="No hay cuentas sincronizadas"
            description="El sincronizador de la organización (org_inventory_sync) registra aquí cada cuenta miembro y el rol de solo lectura desplegado por el StackSet."
          />
        ) : rows.length === 0 ? (
          <EmptyState compact title="Ninguna cuenta coincide con la búsqueda" />
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-100">
              <thead>
                <tr>
                  <th className={thCls}>Cuenta</th>
                  <th className={thCls}>Entorno</th>
                  <th className={thCls}>Unidad de negocio</th>
                  <th className={thCls}>Estado</th>
                  <th className={thCls}>Rol de lectura</th>
                  <th className={thCls}>Última sincronización</th>
                  <th className={`${thCls} text-right`}>Costo del período</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-50">
                {rows.map((a) => (
                  <tr key={a.account_id} className="hover:bg-slate-50">
                    <td className={tdCls}>
                      <div className="font-medium text-slate-900">{a.account_name}</div>
                      <div className="font-mono text-[11px] text-slate-400">
                        {a.account_id}
                        {a.email ? ` · ${a.email}` : ''}
                      </div>
                    </td>
                    <td className={tdCls}>
                      <Badge tone={ENV_TONE[(a.environment ?? '').toLowerCase()] ?? 'neutral'}>{a.environment ?? 'unassigned'}</Badge>
                    </td>
                    <td className={tdCls}>{a.business_unit ?? <span className="text-slate-400">—</span>}</td>
                    <td className={tdCls}>
                      {a.is_active === false ? <Badge>Inactiva</Badge> : <Badge tone="good">Activa</Badge>}
                    </td>
                    <td className={`${tdCls} max-w-64 truncate font-mono text-[11px]`} title={a.role_arn}>
                      {a.role_arn}
                    </td>
                    <td className={tdCls}>{fmtRelative(a.last_synced_at)}</td>
                    <td className={tdNum}>
                      {costByAccount.has(a.account_id) ? fmtUsd(costByAccount.get(a.account_id)) : <span className="text-slate-400">—</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  )
}
