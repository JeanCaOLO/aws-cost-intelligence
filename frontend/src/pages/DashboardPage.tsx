import { useMemo } from 'react'
import { Link } from 'react-router'
import { BarList, BurnRateChart, DailyCostChart } from '../components/charts'
import { IconAlert, IconCheck, IconMinus } from '../components/icons'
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
import { fmtDateTime, fmtInt, fmtPeriod, fmtUsd, fmtUsdHourly, fmtUsdSigned } from '../lib/format'
import { useAsync } from '../lib/useAsync'

function ReconciliationLight({ row }: { row: Reconciliation | null }) {
  const config = !row
    ? {
        dot: 'bg-slate-300',
        ring: 'ring-slate-200',
        icon: <IconMinus size={16} className="text-slate-500" />,
        title: 'Sin datos de conciliación',
        body: 'Aún no se ha procesado ningún corte de CUR 2.0. El ETL registra aquí el cuadre de cada período.',
      }
    : row.status === 'reconciled'
      ? {
          dot: 'bg-status-good',
          ring: 'ring-green-200',
          icon: <IconCheck size={16} className="text-white" />,
          title: 'Conciliado al 100%',
          body: `Total CUR ${fmtUsd(row.cur_total_unblended)} = total en base de datos.`,
        }
      : {
          dot: 'bg-status-critical',
          ring: 'ring-red-200',
          icon: <IconAlert size={16} className="text-white" />,
          title: 'Descuadre detectado',
          body: `Varianza ${fmtUsdSigned(row.variance_amount)} (CUR ${fmtUsd(row.cur_total_unblended)} vs. BD ${fmtUsd(row.db_total_unblended)}).`,
        }

  return (
    <div className="flex items-start gap-3">
      <div className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full ring-4 ${config.dot} ${config.ring}`}>
        {config.icon}
      </div>
      <div className="min-w-0">
        <div className="text-sm font-semibold text-slate-900">{config.title}</div>
        {row && <div className="text-xs text-slate-500">Período {fmtPeriod(row.billing_period)}</div>}
        <p className="mt-1 text-xs leading-relaxed text-slate-600">{config.body}</p>
        {row && (
          <p className="mt-1 text-[11px] text-slate-400">
            {fmtInt(row.cur_row_count)} filas CUR · {fmtDateTime(row.reconciled_at)}
          </p>
        )}
      </div>
    </div>
  )
}

export default function DashboardPage() {
  const summary = useAsync(() => fetchCostSummary(), 'summary')
  const burn = useAsync(() => fetchBurnRate(24), 'burn')
  const recon = useAsync(() => fetchReconciliations(1), 'recon')
  const daily = useAsync(() => fetchCostDaily(), 'daily')
  const events = useAsync(() => fetchLiveEvents(50), 'events')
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

  return (
    <>
      <PageHeader
        title="Dashboard"
        subtitle="Gasto oficial conciliado (CUR 2.0) y estimación en vivo de la capa EventBridge."
        actions={<RefreshButton onClick={reloadAll} loading={loading} />}
      />

      {summary.error && (
        <div className="mb-4">
          <ErrorBanner error={summary.error} onRetry={summary.reload} />
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi
          label="Unblended del período"
          value={hasCostData ? fmtUsd(s?.total_unblended) : '—'}
          hint={periodLabel}
          loading={summary.loading && !s}
        />
        <Kpi
          label="Net amortized"
          value={hasCostData ? fmtUsd(s?.total_net_amortized) : '—'}
          hint="Incluye amortización de SP/RI y créditos"
          loading={summary.loading && !s}
        />
        <Kpi
          label="Burn rate actual"
          value={hasBurn ? `${fmtUsdHourly(burn.data?.current_hourly_usd)}/h` : '—'}
          hint={hasBurn ? 'Última hora con snapshot' : 'Sin datos de la capa live'}
          loading={burn.loading && !burn.data}
        />
        <Kpi
          label="Proyección mensual"
          value={hasBurn ? fmtUsd(burn.data?.projected_monthly_usd) : '—'}
          hint="Burn rate actual × 730 h"
          loading={burn.loading && !burn.data}
        />
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Card title="Conciliación del último período" subtitle="CUR 2.0 Parquet vs. PostgreSQL" actions={<Link to="/reconciliation" className="text-xs font-medium text-blue-700 hover:underline">Historial</Link>}>
          {recon.error ? (
            <ErrorBanner error={recon.error} onRetry={recon.reload} />
          ) : recon.loading && !recon.data ? (
            <SkeletonRows rows={3} />
          ) : (
            <ReconciliationLight row={recon.data?.[0] ?? null} />
          )}
        </Card>

        <Card
          className="xl:col-span-2"
          title="Costo diario"
          subtitle={hasCostData ? `${periodLabel} · unblended vs. net amortized` : 'Período más reciente'}
          actions={<Link to="/costs" className="text-xs font-medium text-blue-700 hover:underline">Ver detalle</Link>}
        >
          {daily.error ? (
            <ErrorBanner error={daily.error} onRetry={daily.reload} />
          ) : daily.loading && !daily.data ? (
            <SkeletonRows rows={6} />
          ) : daily.data?.length ? (
            <DailyCostChart data={daily.data} metrics={['unblended', 'net_amortized']} height={220} />
          ) : (
            <EmptyState
              compact
              title="Sin costos diarios todavía"
              description="Cuando el ETL cargue el primer corte de CUR 2.0 verás aquí la evolución día a día."
            />
          )}
        </Card>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Card title="Top servicios" subtitle={hasCostData ? `${periodLabel} · unblended` : undefined}>
          {summary.loading && !s ? (
            <SkeletonRows rows={6} />
          ) : s && s.by_service.length > 0 ? (
            <BarList
              total={s.total_unblended}
              limit={8}
              rows={s.by_service.map((r) => ({ key: r.key, label: r.label, value: r.unblended_cost }))}
            />
          ) : (
            <EmptyState compact title="Sin servicios facturados" description="El desglose aparece tras la primera carga de CUR." />
          )}
        </Card>

        <Card
          className="xl:col-span-2"
          title="Burn rate últimas 24 h"
          subtitle="USD por hora · estimado en vivo vs. sustituido por la cifra oficial de CUR"
        >
          {burn.error ? (
            <ErrorBanner error={burn.error} onRetry={burn.reload} />
          ) : burn.loading && !burn.data ? (
            <SkeletonRows rows={6} />
          ) : burnSeries.length > 0 ? (
            <BurnRateChart series={burnSeries} height={220} />
          ) : (
            <EmptyState
              compact
              title="Sin snapshots horarios en las últimas 24 h"
              description="El worker live (EventBridge → SQS) publica aquí el burn rate estimado por hora."
            />
          )}
        </Card>
      </div>

      <Card
        className="mt-4"
        title="Últimos eventos live"
        subtitle="Cambios de infraestructura detectados vía EventBridge (1–5 min de latencia)"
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
          <div className="max-h-96 overflow-auto">
            <LiveEventsTable events={events.data} accountNames={accountNames} />
          </div>
        ) : (
          <EmptyState
            title="Sin eventos registrados"
            description="Aquí aparecerán creaciones, cambios de estado y escalados de recursos (RunInstances, CreateDBInstance, CreateNatGateway…) con su impacto en el costo."
          />
        )}
      </Card>
    </>
  )
}
