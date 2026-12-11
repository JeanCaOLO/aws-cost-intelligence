import { useMemo, useState } from 'react'
import { IconAccounts, IconCheck, IconCosts, IconSearch } from '../components/icons'
import { Badge, Card, EmptyState, ErrorBanner, Kpi, PageHeader, RefreshButton, SkeletonRows } from '../components/ui'
import { fetchAccounts, fetchCostSummary } from '../lib/api'
import { fmtPeriod, fmtRelative, fmtUsd } from '../lib/format'
import { inputSmCls, tableCls, tableWrapCls, tdCls, tdNum, thCls, trCls } from '../lib/styles'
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
  const accountsWithCost = (accounts.data ?? []).filter((a) => costByAccount.has(a.account_id)).length

  return (
    <>
      <PageHeader
        eyebrow="AWS Organization"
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
      {total > 0 && (
        <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Kpi icon={<IconAccounts size={18} />} label="Cuentas registradas" value={total} hint="Miembros de la organización" />
          <Kpi
            icon={<IconCheck size={18} />}
            label="Cuentas activas"
            value={active}
            hint={total - active > 0 ? `${total - active} inactivas` : 'Todas activas'}
          />
          <Kpi
            icon={<IconCosts size={18} />}
            label="Con costo en el período"
            value={summary.data ? accountsWithCost : '—'}
            hint={period ? fmtPeriod(period) : 'Sin períodos cargados'}
            loading={summary.loading && !summary.data}
          />
        </div>
      )}
      <Card
        bodyClassName="p-0"
        title="Cuentas registradas"
        subtitle={period ? `Costo unblended de ${fmtPeriod(period)}` : undefined}
        actions={
          <div className="relative">
            <IconSearch size={14} className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              placeholder="Buscar cuenta, correo, entorno…"
              aria-label="Buscar cuentas"
              className={`${inputSmCls} w-64 max-w-full pl-8`}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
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
          <div className={tableWrapCls}>
            <table className={tableCls}>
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
              <tbody>
                {rows.map((a) => (
                  <tr key={a.account_id} className={trCls}>
                    <td className={tdCls}>
                      <div className="font-semibold text-carbon">{a.account_name}</div>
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
                    <td className={`${tdNum} font-semibold text-carbon`}>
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
