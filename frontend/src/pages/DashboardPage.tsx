import { useMemo } from 'react'
import { Link } from 'react-router'
import { AccountFilter } from '../components/AccountFilter'
import { BarList, BurnRateChart, DailyCostChart } from '../components/charts'
import { IconActivity, IconAlert, IconArrowRight, IconCheck, IconCosts, IconMinus, IconTrendUp, IconWallet } from '../components/icons'
import { LiveEventsTable } from '../components/LiveEventsTable'
import { Card, EmptyState, ErrorBanner, Kpi, PageHeader, RefreshButton, SkeletonRows } from '../components/ui'
import {
  fetchAccounts,
  fetchBurnRate,
  fetchCostDaily,
  fetchCostSummary,
  fetchLiveEvents,
  fetchReconciliations,
  type Reconciliation,
} from '../lib/api'
import { fmtDateTime, fmtInt, fmtPct, fmtPeriod, fmtUsd, fmtUsdHourly, fmtUsdSigned, shortServiceName } from '../lib/format'
import { linkCls } from '../lib/styles'
import { useAccountFilter, withAccount } from '../lib/useAccountFilter'
import { useAsync } from '../lib/useAsync'

/** La conciliación más reciente de cada CUR (las filas llegan de la más nueva a la más antigua). */
function latestByCur(rows: Reconciliation[]): Reconciliation[] {
  const seen = new Map<string, Reconciliation>()
  for (const r of rows) {
    const key = r.account_ids.join(',')
    if (!seen.has(key)) seen.set(key, r)
  }
  return [...seen.values()]
}

function ReconciliationLight({ row, account }: { row: Reconciliation | null; account?: string }) {
  const config = !row
    ? {
        dot: 'bg-slate-100',
        ring: 'ring-slate-50',
        panel: 'border-slate-200 bg-fondo',
        icon: <IconMinus size={20} className="text-slate-500" />,
        title: 'Sin datos de conciliación',
        body: 'Aún no se ha procesado ninguna factura detallada (CUR). Aquí aparecerá el cuadre de cada período.',
      }
    : row.status === 'reconciled'
      ? {
          dot: 'bg-bien-700',
          ring: 'ring-marca-100',
          panel: 'border-marca-100 bg-marca-50/60',
          icon: <IconCheck size={20} className="text-white" />,
          title: 'Conciliado al 100%',
          body: `Total de la factura (CUR) ${fmtUsd(row.cur_total_unblended)} = total en base de datos.`,
        }
      : {
          dot: 'bg-status-critical',
          ring: 'ring-alerta-50',
          panel: 'border-alerta/20 bg-alerta-50/60',
          icon: <IconAlert size={20} className="text-white" />,
          title: 'Descuadre detectado',
          body: `Varianza ${fmtUsdSigned(row.variance_amount)} (factura ${fmtUsd(row.cur_total_unblended)} frente a base de datos ${fmtUsd(row.db_total_unblended)}).`,
        }

  return (
    <div className={`flex flex-1 flex-col gap-4 rounded-xl border p-4 ${config.panel}`}>
      <div className="flex items-center gap-3">
        <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl ring-4 ${config.dot} ${config.ring}`}>
          {config.icon}
        </div>
        <div className="min-w-0">
          <div className="text-base font-bold tracking-tight text-carbon">{config.title}</div>
          {row && (
            <div className="text-xs font-medium text-slate-500">
              {account ? `${account} · ` : ''}
              {fmtPeriod(row.billing_period)}
            </div>
          )}
        </div>
      </div>
      <p className="text-sm leading-relaxed text-slate-600">{config.body}</p>
      {row && (
        <p className="mt-auto border-t border-black/5 pt-3 text-xs text-slate-500">
          {fmtInt(row.cur_row_count)} filas de la factura · {fmtDateTime(row.reconciled_at)}
        </p>
      )}
    </div>
  )
}

export default function DashboardPage() {
  const { isAdmin, accountId } = useAccountFilter()
  const summary = useAsync(() => fetchCostSummary(null, accountId), `summary:${accountId}`)
  const burn = useAsync(() => fetchBurnRate(24, accountId), `burn:${accountId}`)
  const recon = useAsync(() => fetchReconciliations(24, accountId), `recon:${accountId}`)
  const daily = useAsync(() => fetchCostDaily(null, accountId), `daily:${accountId}`)
  const events = useAsync(() => fetchLiveEvents(50, accountId), `events:${accountId}`)
  const accounts = useAsync(fetchAccounts, 'accounts')

  const accountNames = useMemo(
    () => new Map((accounts.data ?? []).map((a) => [a.account_id, a.account_name])),
    [accounts.data],
  )

  const loading = summary.loading || burn.loading || recon.loading || daily.loading || events.loading
  const reloadAll = () => {
    summary.reload()
    burn.reload()
    recon.reload()
    daily.reload()
    events.reload()
    accounts.reload()
  }

  const s = summary.data
  const hasCostData = Boolean(s?.billing_period)
  const periodLabel = hasCostData ? fmtPeriod(s?.billing_period) : 'Sin períodos cargados'
  const burnSeries = burn.data?.series ?? []
  const hasBurn = burnSeries.length > 0 || (burn.data?.current_hourly_usd ?? 0) > 0
  // Efecto de SP/RI, créditos y descuentos: net amortized − unblended (negativo = ahorro).
  const amortizationDelta = s ? s.total_net_amortized - s.total_unblended : 0

  return (
    <>
      <PageHeader
        eyebrow={hasCostData ? periodLabel : 'Resumen'}
        title="Panel"
        subtitle="Gasto facturado por AWS y estimación en vivo por cambios de infraestructura."
        actions={
          <>
            <AccountFilter />
            <RefreshButton onClick={reloadAll} loading={loading} />
          </>
        }
      />

      {summary.error && (
        <div className="mb-4">
          <ErrorBanner error={summary.error} onRetry={summary.reload} />
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi
          accent="hero"
          icon={<IconCosts size={18} />}
          label="Costo facturado"
          value={hasCostData ? fmtUsd(s?.total_unblended) : '—'}
          hint={periodLabel}
          loading={summary.loading && !s}
        />
        <Kpi
          icon={<IconWallet size={18} />}
          label="Costo neto amortizado"
          value={hasCostData ? fmtUsd(s?.total_net_amortized) : '—'}
          delta={
            hasCostData && s && amortizationDelta !== 0
              ? {
                  label: `${fmtUsdSigned(amortizationDelta)}${s.total_unblended ? ` · ${fmtPct(Math.abs(amortizationDelta) / s.total_unblended)}` : ''}`,
                  tone: amortizationDelta < 0 ? 'good' : 'bad',
                  title: 'Costo neto amortizado − costo facturado: efecto de planes de ahorro, instancias reservadas, créditos y descuentos',
                }
              : undefined
          }
          hint="frente al facturado · planes de ahorro y créditos"
          loading={summary.loading && !s}
        />
        <Kpi
          icon={<IconActivity size={18} />}
          label="Gasto por hora actual"
          value={hasBurn ? `${fmtUsdHourly(burn.data?.current_hourly_usd)}/h` : '—'}
          hint={hasBurn ? 'Última hora medida' : 'Sin datos en vivo'}
          loading={burn.loading && !burn.data}
        />
        <Kpi
          icon={<IconTrendUp size={18} />}
          label="Proyección mensual"
          value={hasBurn ? fmtUsd(burn.data?.projected_monthly_usd) : '—'}
          hint="Gasto por hora × 730 h"
          loading={burn.loading && !burn.data}
        />
      </div>

      <div className="mt-6 grid grid-cols-1 gap-6 xl:grid-cols-3">
        {isAdmin && (
          <Card
            title="Conciliación del último período"
            subtitle="Comprueba que estos costos coinciden con la factura de AWS"
            actions={
              <Link to={withAccount('/reconciliation', accountId)} className={linkCls}>
                Historial <IconArrowRight size={13} />
              </Link>
            }
          >
            {recon.error ? (
              <ErrorBanner error={recon.error} onRetry={recon.reload} />
            ) : recon.loading && !recon.data ? (
              <SkeletonRows rows={3} />
            ) : accountId && !recon.data?.length ? (
              <EmptyState
                compact
                title="Sin conciliación todavía"
                description="Falta la primera factura detallada (CUR) de esta cuenta. Mientras tanto, sus costos vienen de Cost Explorer."
              />
            ) : (
              <div className="flex h-full flex-col gap-3">
                {recon.data?.length ? (
                  latestByCur(recon.data).map((r) => (
                    <ReconciliationLight
                      key={r.account_ids.join(',')}
                      row={r}
                      account={r.account_ids.map((id) => accountNames.get(id) ?? id).join(', ')}
                    />
                  ))
                ) : (
                  <ReconciliationLight row={null} />
                )}
              </div>
            )}
          </Card>
        )}

        <Card
          className={isAdmin ? 'xl:col-span-2' : 'xl:col-span-3'}
          title="Costo diario"
          subtitle={hasCostData ? `${periodLabel} · facturado y neto amortizado` : 'Período más reciente'}
          actions={
            <Link to={withAccount('/costs', accountId)} className={linkCls}>
              Ver detalle <IconArrowRight size={13} />
            </Link>
          }
        >
          {daily.error ? (
            <ErrorBanner error={daily.error} onRetry={daily.reload} />
          ) : daily.loading && !daily.data ? (
            <SkeletonRows rows={6} />
          ) : daily.data?.length ? (
            <DailyCostChart data={daily.data} metrics={['unblended', 'net_amortized']} height={260} />
          ) : (
            <EmptyState
              compact
              title="Sin costos diarios todavía"
              description="Cuando se cargue la primera factura detallada (CUR) aparecerá aquí la evolución día a día."
            />
          )}
        </Card>
      </div>

      <div className="mt-6 grid grid-cols-1 gap-6 xl:grid-cols-3">
        <Card title="Servicios con mayor costo" subtitle={hasCostData ? `${periodLabel} · costo facturado` : undefined}>
          {summary.loading && !s ? (
            <SkeletonRows rows={6} />
          ) : s && s.by_service.length > 0 ? (
            <BarList
              total={s.total_unblended}
              limit={8}
              rows={s.by_service.map((r) => ({ key: r.key, label: shortServiceName(r.label), title: r.label, value: r.unblended_cost }))}
            />
          ) : (
            <EmptyState compact title="Sin servicios facturados" description="El desglose aparece tras la primera carga de CUR." />
          )}
        </Card>

        <Card
          className="xl:col-span-2"
          title="Gasto por hora, últimas 24 h"
          subtitle="USD por hora · estimado en vivo y cifra oficial de la factura (CUR)"
        >
          {burn.error ? (
            <ErrorBanner error={burn.error} onRetry={burn.reload} />
          ) : burn.loading && !burn.data ? (
            <SkeletonRows rows={6} />
          ) : burnSeries.length > 0 ? (
            <BurnRateChart series={burnSeries} height={280} />
          ) : (
            <EmptyState
              compact
              title="Sin snapshots horarios en las últimas 24 h"
              description="Aquí aparecerá el gasto estimado por hora."
            />
          )}
        </Card>
      </div>

      <Card
        className="mt-6"
        title="Últimos eventos en vivo"
        subtitle="Cambios de infraestructura detectados entre 1 y 5 minutos después"
        bodyClassName="p-0"
      >
        {events.error ? (
          <div className="p-4">
            <ErrorBanner error={events.error} onRetry={events.reload} />
          </div>
        ) : events.loading && !events.data ? (
          <div className="p-4">
            <SkeletonRows rows={5} />
          </div>
        ) : events.data?.length ? (
          <div className="scroll-fino max-h-96 overflow-auto">
            <LiveEventsTable events={events.data} accountNames={accountNames} />
          </div>
        ) : (
          <EmptyState
            title="Sin eventos registrados"
            description="Aquí aparecerán creaciones, cambios de estado y escalados de recursos con su impacto en el costo."
          />
        )}
      </Card>
    </>
  )
}
