import { Fragment, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'
import { DailyCostChart } from '../components/charts'
import { IconAlert, IconChevron, IconCosts, IconWallet } from '../components/icons'
import {
  Badge,
  Card,
  EmptyState,
  ErrorBanner,
  FilterBar,
  Kpi,
  PageHeader,
  RefreshButton,
  SegmentedControl,
  SkeletonRows,
} from '../components/ui'
import {
  fetchCostDaily,
  fetchCostServiceProject,
  fetchCostSummary,
  fetchPeriods,
  type CostBreakdownRow,
  type ServiceProjectCost,
} from '../lib/api'
import { METRIC_LABEL, type CostMetric } from '../lib/metrics'
import { fmtPct, fmtPeriod, fmtUsd, fmtUsdSigned, shortServiceName } from '../lib/format'
import { inputCls, inputSmCls, labelCls, tableCls, tdCls, tdNum, thCls, trCls } from '../lib/styles'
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

type Children = Record<string, CostBreakdownRow[]>

function ShareBar({ value, max, share, warn }: { value: number; max: number; share: string; warn?: boolean }) {
  return (
    <div className="flex items-center gap-2">
      <div className="h-2 flex-1 rounded-full bg-marca-50">
        <div
          className={`h-2 rounded-full ${warn ? 'bg-amber-400' : 'bg-series-1'}`}
          style={{ width: `${max > 0 ? Math.max(1, (value / max) * 100) : 0}%` }}
        />
      </div>
      <span className="w-12 text-right text-xs tabular text-slate-500">{share}</span>
    </div>
  )
}

function BreakdownTable({
  rows,
  metric,
  total,
  dimension,
  childRows,
}: {
  rows: CostBreakdownRow[]
  metric: CostMetric
  total: number
  dimension: Dimension
  /** Desglose del segundo nivel por clave de la fila padre (servicio → proyectos, proyecto → servicios). */
  childRows?: Children
}) {
  const sorted = useMemo(() => [...rows].sort((a, b) => metricValue(b, metric) - metricValue(a, metric)), [rows, metric])
  const max = Math.max(0, ...sorted.map((r) => metricValue(r, metric)))
  const other: CostMetric = metric === 'unblended' ? 'net_amortized' : 'unblended'
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set())
  const childDimension: Dimension | null = dimension === 'service' ? 'project' : dimension === 'project' ? 'service' : null
  const expandable = (key: string) => Boolean(childDimension && childRows?.[key]?.length)
  const allKeys = sorted.filter((r) => expandable(r.key)).map((r) => r.key)
  const allOpen = allKeys.length > 0 && allKeys.every((k) => expanded.has(k))

  const toggle = (key: string) =>
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })

  const label = (dim: Dimension, row: CostBreakdownRow) => (dim === 'service' ? shortServiceName(row.label) : row.label)

  return (
    <table className={tableCls}>
      <thead>
        <tr>
          <th className={thCls}>
            <div className="flex items-center gap-3">
              <span>
                {DIMENSIONS.find((d) => d.value === dimension)?.label}
                {childDimension && (
                  <span className="font-normal text-slate-400"> → {DIMENSIONS.find((d) => d.value === childDimension)?.label.toLowerCase()}s</span>
                )}
              </span>
              {allKeys.length > 0 && (
                <button
                  type="button"
                  className="rounded-md px-1.5 py-0.5 text-[11px] font-semibold text-marca-700 normal-case hover:bg-marca-50"
                  onClick={() => setExpanded(allOpen ? new Set() : new Set(allKeys))}
                >
                  {allOpen ? 'Contraer todo' : 'Expandir todo'}
                </button>
              )}
            </div>
          </th>
          <th className={`${thCls} w-1/3`}>Participación</th>
          <th className={`${thCls} text-right`}>{METRIC_LABEL[metric]}</th>
          <th className={`${thCls} text-right`}>{METRIC_LABEL[other]}</th>
          <th className={`${thCls} text-right`} title="Net amortized − unblended: efecto de SP/RI, créditos y descuentos">
            Diferencia
          </th>
        </tr>
      </thead>
      <tbody>
        {sorted.map((r) => {
          const value = metricValue(r, metric)
          const unassigned = dimension === 'project' && r.key === UNASSIGNED_PROJECT
          const shortLabel = label(dimension, r)
          const canExpand = expandable(r.key)
          const open = canExpand && expanded.has(r.key)
          const kids = open
            ? [...(childRows?.[r.key] ?? [])].sort((a, b) => metricValue(b, metric) - metricValue(a, metric))
            : []
          const kidMax = Math.max(0, ...kids.map((k) => metricValue(k, metric)))
          return (
            <Fragment key={r.key}>
              <tr
                className={`${unassigned ? 'bg-amber-50/80 transition-colors hover:bg-amber-50' : trCls} ${canExpand ? 'cursor-pointer' : ''}`}
                onClick={canExpand ? () => toggle(r.key) : undefined}
              >
                <td className={`${tdCls} max-w-80`}>
                  <div className="flex min-w-0 items-center gap-2">
                    {childDimension && (
                      <button
                        type="button"
                        aria-expanded={open}
                        aria-label={`${open ? 'Contraer' : 'Expandir'} ${r.label}`}
                        disabled={!canExpand}
                        onClick={(e) => {
                          e.stopPropagation()
                          toggle(r.key)
                        }}
                        className="-ml-1 grid size-6 shrink-0 place-items-center rounded-md text-slate-400 hover:bg-marca-50 hover:text-marca-700 disabled:invisible"
                      >
                        <IconChevron size={14} className={`transition-transform ${open ? 'rotate-90' : ''}`} />
                      </button>
                    )}
                    <span className="truncate font-semibold text-carbon" title={r.label}>
                      {shortLabel}
                    </span>
                    {unassigned && <Badge tone="warn">Sin asignar</Badge>}
                    {canExpand && (
                      <span className="shrink-0 rounded-full bg-fondo px-1.5 text-[10px] font-semibold text-slate-500 ring-1 ring-slate-100 ring-inset">
                        {childRows?.[r.key]?.length}
                      </span>
                    )}
                  </div>
                  {dimension === 'account' && r.label !== r.key && (
                    <div className="font-mono text-[11px] text-slate-400">{r.key}</div>
                  )}
                  {dimension === 'service' && shortLabel !== r.label && (
                    <div className={`truncate text-[11px] text-slate-400 ${childDimension ? 'pl-7' : ''}`} title={r.label}>
                      {r.label}
                    </div>
                  )}
                </td>
                <td className={`${tdCls} min-w-40`}>
                  <ShareBar value={value} max={max} share={total ? fmtPct(value / total) : '—'} warn={unassigned} />
                </td>
                <td className={`${tdNum} font-semibold text-carbon`}>{fmtUsd(value)}</td>
                <td className={`${tdNum} text-slate-500`}>{fmtUsd(metricValue(r, other))}</td>
                <td className={`${tdNum} text-slate-500`}>{fmtUsdSigned(r.net_amortized_cost - r.unblended_cost)}</td>
              </tr>
              {kids.map((k) => {
                const kv = metricValue(k, metric)
                const kidUnassigned = childDimension === 'project' && k.key === UNASSIGNED_PROJECT
                const kidLabel = label(childDimension as Dimension, k)
                return (
                  <tr key={`${r.key}::${k.key}`} className="bg-fondo/70 text-[13px]">
                    <td className={`${tdCls} max-w-80 py-1.5 pl-12`}>
                      <div className="flex min-w-0 items-center gap-2 border-l-2 border-marca-100 pl-3">
                        <span className={`truncate ${kidUnassigned ? 'text-amber-700' : 'text-slate-600'}`} title={k.label}>
                          {kidLabel}
                        </span>
                        {kidUnassigned && <Badge tone="warn">Sin asignar</Badge>}
                      </div>
                    </td>
                    <td className={`${tdCls} min-w-40 py-1.5`} title={`${total ? fmtPct(kv / total) : '—'} del total`}>
                      <ShareBar value={kv} max={kidMax} share={value ? fmtPct(kv / value) : '—'} warn={kidUnassigned} />
                    </td>
                    <td className={`${tdNum} py-1.5 text-slate-700`}>{fmtUsd(kv)}</td>
                    <td className={`${tdNum} py-1.5 text-slate-400`}>{fmtUsd(metricValue(k, other))}</td>
                    <td className={`${tdNum} py-1.5 text-slate-400`}>{fmtUsdSigned(k.net_amortized_cost - k.unblended_cost)}</td>
                  </tr>
                )
              })}
            </Fragment>
          )
        })}
      </tbody>
    </table>
  )
}

/** Agrupa el cruce servicio × proyecto por la dimensión padre. */
function groupChildren(cross: ServiceProjectCost[], parent: 'service' | 'project'): Children {
  const out: Children = {}
  for (const c of cross) {
    const [pk, ck] = parent === 'service' ? [c.service_code, c.project] : [c.project, c.service_code]
    ;(out[pk] ??= []).push({ key: ck, label: ck, unblended_cost: c.unblended_cost, net_amortized_cost: c.net_amortized_cost })
  }
  return out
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
  const cross = useAsync(() => fetchCostServiceProject(period || null), `cross:${period}`)
  const childRows = useMemo(
    () => (cross.data && dimension !== 'account' ? groupChildren(cross.data, dimension) : undefined),
    [cross.data, dimension],
  )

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
        eyebrow="Facturación oficial"
        title="Costos"
        subtitle="Facturación oficial CUR 2.0 conciliada: desglose por servicio, cuenta y proyecto."
        actions={
          <RefreshButton
            loading={summary.loading || daily.loading || cross.loading}
            onClick={() => {
              periods.reload()
              summary.reload()
              daily.reload()
              cross.reload()
            }}
          />
        }
      />

      <FilterBar>
        <div className="w-full sm:w-64">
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
        <p className="ml-auto max-w-md rounded-xl bg-fondo px-3.5 py-2.5 text-xs leading-relaxed text-slate-500 ring-1 ring-slate-100 ring-inset">
          <strong className="font-semibold text-carbon">Unblended</strong>: tarifa efectiva cobrada en el momento del uso.{' '}
          <strong className="font-semibold text-carbon">Net amortized</strong>: distribuye cargos anticipados de SP/RI y
          aplica créditos y descuentos.
        </p>
      </FilterBar>

      {(summary.error || periods.error || cross.error) && (
        <div className="mb-4 space-y-2">
          {summary.error && <ErrorBanner error={summary.error} onRetry={summary.reload} />}
          {periods.error && <ErrorBanner error={periods.error} onRetry={periods.reload} />}
          {cross.error && <ErrorBanner error={cross.error} onRetry={cross.reload} />}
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
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Kpi
              accent="hero"
              icon={<IconCosts size={18} />}
              label={`Total ${METRIC_LABEL[metric].toLowerCase()}`}
              value={fmtUsd(total)}
              hint={hasData ? fmtPeriod(s?.billing_period) : undefined}
              loading={summary.loading && !s}
            />
            <Kpi
              icon={<IconWallet size={18} />}
              label={metric === 'unblended' ? 'Net amortized' : 'Unblended'}
              value={fmtUsd(metric === 'unblended' ? s?.total_net_amortized : s?.total_unblended)}
              delta={
                s
                  ? {
                      label: fmtUsdSigned((s.total_net_amortized ?? 0) - (s.total_unblended ?? 0)),
                      tone:
                        s.total_net_amortized - s.total_unblended < 0
                          ? 'good'
                          : s.total_net_amortized - s.total_unblended > 0
                            ? 'bad'
                            : 'neutral',
                      title: 'Net amortized − unblended: efecto de SP/RI, créditos y descuentos',
                    }
                  : undefined
              }
              hint={s ? 'Diferencia net amortized − unblended' : undefined}
              loading={summary.loading && !s}
            />
            <Kpi
              accent={s && s.unallocated_unblended > 0 ? 'warning' : 'default'}
              icon={<IconAlert size={18} />}
              label="Cargos sin ID de recurso"
              value={fmtUsd(s?.unallocated_unblended)}
              hint={
                s && s.total_unblended
                  ? `${fmtPct(unallocatedShare)} del unblended · impuestos, Support, créditos, transferencias`
                  : 'Impuestos, Support, créditos, transferencias'
              }
              loading={summary.loading && !s}
            />
          </div>

          <div className="mt-6 grid grid-cols-1 gap-6 2xl:grid-cols-5">
            <Card
              className="2xl:col-span-3"
              title="Desglose"
              subtitle={`${METRIC_LABEL[metric]} · ordenado de mayor a menor${
                dimension === 'service' ? ' · expande un servicio para ver sus proyectos' : dimension === 'project' ? ' · expande un proyecto para ver sus servicios' : ''
              }`}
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
                <div className="scroll-fino max-h-[520px] overflow-auto">
                  <BreakdownTable
                    key={dimension}
                    rows={rows}
                    metric={metric}
                    total={total}
                    dimension={dimension}
                    childRows={childRows}
                  />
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
                  className={`${inputSmCls} w-56 max-w-full`}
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
