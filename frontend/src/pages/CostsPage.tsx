import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'
import { DailyCostChart } from '../components/charts'
import { IconAlert } from '../components/icons'
import {
  Badge,
  Card,
  EmptyState,
  ErrorBanner,
  Kpi,
  PageHeader,
  RefreshButton,
  SegmentedControl,
  SkeletonRows,
} from '../components/ui'
import { fetchCostDaily, fetchCostSummary, fetchPeriods, type CostBreakdownRow } from '../lib/api'
import { METRIC_LABEL, type CostMetric } from '../lib/metrics'
import { fmtPct, fmtPeriod, fmtUsd, fmtUsdSigned } from '../lib/format'
import { inputCls, labelCls, tdCls, tdNum, thCls } from '../lib/styles'
import { useAsync } from '../lib/useAsync'

type Dimension = 'service' | 'account' | 'project'

const DIMENSIONS: { value: Dimension; label: string }[] = [
  { value: 'service', label: 'Servicio' },
  { value: 'account', label: 'Cuenta' },
  { value: 'project', label: 'Proyecto' },
]

const UNASSIGNED_PROJECT = '(sin proyecto)'

const metricValue = (row: CostBreakdownRow, metric: CostMetric) =>
  metric === 'unblended' ? row.unblended_cost : row.net_amortized_cost

function BreakdownTable({
  rows,
  metric,
  total,
  dimension,
}: {
  rows: CostBreakdownRow[]
  metric: CostMetric
  total: number
  dimension: Dimension
}) {
  const sorted = useMemo(() => [...rows].sort((a, b) => metricValue(b, metric) - metricValue(a, metric)), [rows, metric])
  const max = Math.max(0, ...sorted.map((r) => metricValue(r, metric)))
  const other: CostMetric = metric === 'unblended' ? 'net_amortized' : 'unblended'

  return (
    <table className="min-w-full divide-y divide-slate-100">
      <thead>
        <tr>
          <th className={thCls}>{DIMENSIONS.find((d) => d.value === dimension)?.label}</th>
          <th className={`${thCls} w-1/3`}>Participación</th>
          <th className={`${thCls} text-right`}>{METRIC_LABEL[metric]}</th>
          <th className={`${thCls} text-right`}>{METRIC_LABEL[other]}</th>
          <th className={`${thCls} text-right`} title="Net amortized − unblended: efecto de SP/RI, créditos y descuentos">
            Diferencia
          </th>
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-50">
        {sorted.map((r) => {
          const value = metricValue(r, metric)
          const unassigned = dimension === 'project' && r.key === UNASSIGNED_PROJECT
          return (
            <tr key={r.key} className={unassigned ? 'bg-amber-50/70' : 'hover:bg-slate-50'}>
              <td className={`${tdCls} max-w-72`}>
                <div className="flex items-center gap-2">
                  <span className="truncate font-medium text-slate-900" title={r.label}>
                    {r.label}
                  </span>
                  {unassigned && <Badge tone="warn">Sin asignar</Badge>}
                </div>
                {dimension === 'account' && r.label !== r.key && (
                  <div className="font-mono text-[11px] text-slate-400">{r.key}</div>
                )}
              </td>
              <td className={tdCls}>
                <div className="flex items-center gap-2">
                  <div className="h-1.5 flex-1 rounded-full bg-slate-100">
                    <div
                      className={`h-1.5 rounded-full ${unassigned ? 'bg-amber-400' : 'bg-series-1'}`}
                      style={{ width: `${max > 0 ? Math.max(1, (value / max) * 100) : 0}%` }}
                    />
                  </div>
                  <span className="w-12 text-right text-xs tabular text-slate-500">{total ? fmtPct(value / total) : '—'}</span>
                </div>
              </td>
              <td className={`${tdNum} font-medium`}>{fmtUsd(value)}</td>
              <td className={`${tdNum} text-slate-500`}>{fmtUsd(metricValue(r, other))}</td>
              <td className={`${tdNum} text-slate-500`}>{fmtUsdSigned(r.net_amortized_cost - r.unblended_cost)}</td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

export default function CostsPage() {
  const [params, setParams] = useSearchParams()
  const period = params.get('period') ?? ''
  const accountId = params.get('account') ?? ''
  const metric: CostMetric = params.get('metric') === 'net_amortized' ? 'net_amortized' : 'unblended'
  const [dimension, setDimension] = useState<Dimension>('service')

  const setParam = (key: string, value: string) => {
    const next = new URLSearchParams(params)
    if (value) next.set(key, value)
    else next.delete(key)
    setParams(next, { replace: true })
  }

  const periods = useAsync(fetchPeriods, 'periods')
  const summary = useAsync(() => fetchCostSummary(period || null), `summary:${period}`)
  const daily = useAsync(() => fetchCostDaily(period || null, accountId || null), `daily:${period}:${accountId}`)

  const s = summary.data
  const hasData = Boolean(s?.billing_period)
  const total = s ? (metric === 'unblended' ? s.total_unblended : s.total_net_amortized) : 0
  const rows = s ? (dimension === 'service' ? s.by_service : dimension === 'account' ? s.by_account : s.by_project) : []
  const unallocatedShare = s && s.total_unblended ? s.unallocated_unblended / s.total_unblended : 0
  const accountOptions = s?.by_account ?? []
  const selectedAccountLabel = accountOptions.find((a) => a.key === accountId)?.label ?? accountId

  return (
    <>
      <PageHeader
        title="Costos"
        subtitle="Facturación oficial CUR 2.0 conciliada: desglose por servicio, cuenta y proyecto."
        actions={
          <RefreshButton
            loading={summary.loading || daily.loading}
            onClick={() => {
              periods.reload()
              summary.reload()
              daily.reload()
            }}
          />
        }
      />

      <div className="mb-4 flex flex-wrap items-end gap-3 rounded-lg border border-slate-200 bg-white px-4 py-3 shadow-xs">
        <div className="w-52">
          <label htmlFor="period" className={labelCls}>
            Período de facturación
          </label>
          <select id="period" className={inputCls} value={period} onChange={(e) => setParam('period', e.target.value)}>
            <option value="">Más reciente{s?.billing_period && !period ? ` (${fmtPeriod(s.billing_period)})` : ''}</option>
            {(periods.data ?? []).map((p) => (
              <option key={p} value={p}>
                {fmtPeriod(p)}
              </option>
            ))}
          </select>
        </div>
        <div>
          <span className={labelCls}>Métrica</span>
          <SegmentedControl
            label="Métrica de costo"
            value={metric}
            onChange={(v) => setParam('metric', v === 'unblended' ? '' : v)}
            options={[
              { value: 'unblended', label: 'Unblended' },
              { value: 'net_amortized', label: 'Net amortized' },
            ]}
          />
        </div>
        <p className="ml-auto max-w-md text-xs leading-relaxed text-slate-500">
          <strong className="font-medium text-slate-700">Unblended</strong>: tarifa efectiva cobrada en el momento del uso.{' '}
          <strong className="font-medium text-slate-700">Net amortized</strong>: distribuye cargos anticipados de SP/RI y
          aplica créditos y descuentos.
        </p>
      </div>

      {(summary.error || periods.error) && (
        <div className="mb-4 space-y-2">
          {summary.error && <ErrorBanner error={summary.error} onRetry={summary.reload} />}
          {periods.error && <ErrorBanner error={periods.error} onRetry={periods.reload} />}
        </div>
      )}

      {summary.error && !s ? null : !summary.loading && !hasData ? (
        <Card>
          <EmptyState
            title="Todavía no hay costos cargados"
            description="La tabla cost_daily_facts está vacía. Cuando el ETL de CUR 2.0 procese el primer corte (8–24 h tras activar Data Exports), aquí verás el 100% de la factura desglosada."
          />
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Kpi
              label={`Total ${METRIC_LABEL[metric].toLowerCase()}`}
              value={fmtUsd(total)}
              hint={hasData ? fmtPeriod(s?.billing_period) : undefined}
              loading={summary.loading && !s}
            />
            <Kpi
              label={metric === 'unblended' ? 'Net amortized' : 'Unblended'}
              value={fmtUsd(metric === 'unblended' ? s?.total_net_amortized : s?.total_unblended)}
              hint={s ? `Diferencia ${fmtUsdSigned((s.total_net_amortized ?? 0) - (s.total_unblended ?? 0))}` : undefined}
              loading={summary.loading && !s}
            />
            <Kpi
              accent={s && s.unallocated_unblended > 0 ? 'warning' : 'default'}
              label="Cargos sin ID de recurso"
              value={
                <span className="flex items-center gap-2">
                  {s && s.unallocated_unblended > 0 && <IconAlert size={16} className="text-amber-600" />}
                  {fmtUsd(s?.unallocated_unblended)}
                </span>
              }
              hint={
                s && s.total_unblended
                  ? `${fmtPct(unallocatedShare)} del unblended · impuestos, Support, créditos, transferencias`
                  : 'Impuestos, Support, créditos, transferencias'
              }
              loading={summary.loading && !s}
            />
          </div>

          <div className="mt-4 grid grid-cols-1 gap-4 2xl:grid-cols-5">
            <Card
              className="2xl:col-span-3"
              title="Desglose"
              subtitle={`${METRIC_LABEL[metric]} · ordenado de mayor a menor`}
              actions={
                <SegmentedControl label="Dimensión del desglose" value={dimension} onChange={setDimension} options={DIMENSIONS} />
              }
              bodyClassName="p-0"
            >
              {summary.loading && !s ? (
                <div className="p-4">
                  <SkeletonRows rows={6} />
                </div>
              ) : rows.length ? (
                <div className="max-h-[480px] overflow-auto">
                  <BreakdownTable rows={rows} metric={metric} total={total} dimension={dimension} />
                </div>
              ) : (
                <EmptyState compact title="Sin filas para esta dimensión" />
              )}
            </Card>

            <Card
              className="2xl:col-span-2"
              title="Costo diario"
              subtitle={`${METRIC_LABEL[metric]}${accountId ? ` · ${selectedAccountLabel}` : ' · todas las cuentas'}`}
              actions={
                <select
                  aria-label="Filtrar por cuenta"
                  className={`${inputCls} w-48 py-1 text-xs`}
                  value={accountId}
                  onChange={(e) => setParam('account', e.target.value)}
                >
                  <option value="">Todas las cuentas</option>
                  {accountOptions.map((a) => (
                    <option key={a.key} value={a.key}>
                      {a.label === a.key ? a.key : `${a.label} (${a.key})`}
                    </option>
                  ))}
                  {accountId && !accountOptions.some((a) => a.key === accountId) && <option value={accountId}>{accountId}</option>}
                </select>
              }
            >
              {daily.error ? (
                <ErrorBanner error={daily.error} onRetry={daily.reload} />
              ) : daily.loading && !daily.data ? (
                <SkeletonRows rows={6} />
              ) : daily.data?.length ? (
                <DailyCostChart data={daily.data} metrics={[metric]} height={300} />
              ) : (
                <EmptyState compact title="Sin costos diarios para este filtro" />
              )}
            </Card>
          </div>
        </>
      )}
    </>
  )
}
