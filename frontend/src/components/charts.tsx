import type { ReactNode } from 'react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  type TooltipContentProps,
} from 'recharts'
import type { BurnRatePoint, DailyCost } from '../lib/api'
import { METRIC_LABEL, SERIES_COLORS, type CostMetric } from '../lib/metrics'
import { fmtDay, fmtHour, fmtPct, fmtUsd, fmtUsdCompact, fmtUsdHourly } from '../lib/format'

const AXIS_TICK = { fontSize: 11, fill: '#64748b' }
const GRID_STROKE = '#e2e8f0'

type Payload = TooltipContentProps<number, string>['payload']

function ChartTooltip({
  active,
  payload,
  title,
  format,
  footer,
}: {
  active: boolean
  payload: Payload
  title: ReactNode
  format: (v: number) => string
  footer?: (entries: Payload) => ReactNode
}) {
  if (!active || !payload?.length) return null
  return (
    <div className="min-w-44 rounded-md border border-slate-200 bg-white px-3 py-2 text-xs shadow-lg">
      <div className="mb-1 font-medium text-slate-800">{title}</div>
      {payload.map((entry) => (
        <div key={String(entry.dataKey)} className="flex items-center justify-between gap-4 py-0.5">
          <span className="flex items-center gap-1.5 text-slate-600">
            <span className="h-2 w-2 rounded-sm" style={{ background: entry.color }} />
            {entry.name}
          </span>
          <span className="tabular font-medium text-slate-900">{format(Number(entry.value ?? 0))}</span>
        </div>
      ))}
      {footer?.(payload)}
    </div>
  )
}

function LegendText(value: string) {
  return <span className="text-xs text-slate-600">{value}</span>
}

const METRIC_KEY: Record<CostMetric, keyof DailyCost> = {
  unblended: 'unblended_cost',
  net_amortized: 'net_amortized_cost',
}

/** Costo diario: una línea por métrica (máx. 2, mismo eje en USD). */
export function DailyCostChart({ data, metrics, height = 240 }: { data: DailyCost[]; metrics: CostMetric[]; height?: number }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <LineChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
        <CartesianGrid stroke={GRID_STROKE} vertical={false} />
        <XAxis
          dataKey="usage_date"
          tickFormatter={(v: string) => fmtDay(v)}
          tick={AXIS_TICK}
          tickLine={false}
          axisLine={{ stroke: GRID_STROKE }}
          minTickGap={24}
        />
        <YAxis tickFormatter={(v: number) => fmtUsdCompact(v)} tick={AXIS_TICK} tickLine={false} axisLine={false} width={56} />
        <Tooltip
          cursor={{ stroke: '#94a3b8', strokeDasharray: '3 3' }}
          content={(p) => (
            <ChartTooltip active={p.active} payload={p.payload} title={fmtDay(String(p.label ?? ''))} format={fmtUsd} />
          )}
        />
        {metrics.length > 1 && <Legend iconType="plainline" iconSize={14} formatter={LegendText} />}
        {metrics.map((m) => (
          <Line
            key={m}
            type="monotone"
            dataKey={METRIC_KEY[m]}
            name={METRIC_LABEL[m]}
            stroke={SERIES_COLORS[m === 'unblended' ? 0 : 1]}
            strokeWidth={2}
            dot={data.length <= 1 ? { r: 4 } : false}
            activeDot={{ r: 4, strokeWidth: 2, stroke: '#fff' }}
            isAnimationActive={false}
          />
        ))}
      </LineChart>
    </ResponsiveContainer>
  )
}

/** Burn rate por hora: barras apiladas estimado live vs. sustituido por CUR. */
export function BurnRateChart({ series, height = 240 }: { series: BurnRatePoint[]; height?: number }) {
  const max = Math.max(0, ...series.map((s) => s.estimated_hourly_usd + s.superseded_hourly_usd))
  const tick = (v: number) => (max >= 100 ? fmtUsdCompact(v) : `$${v.toFixed(max >= 1 ? 2 : 4)}`)
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={series} margin={{ top: 8, right: 12, bottom: 0, left: 0 }} barCategoryGap={2}>
        <CartesianGrid stroke={GRID_STROKE} vertical={false} />
        <XAxis
          dataKey="snapshot_hour"
          tickFormatter={(v: string) => fmtHour(v)}
          tick={AXIS_TICK}
          tickLine={false}
          axisLine={{ stroke: GRID_STROKE }}
          minTickGap={16}
        />
        <YAxis tickFormatter={tick} tick={AXIS_TICK} tickLine={false} axisLine={false} width={64} />
        <Tooltip
          cursor={{ fill: 'rgba(148,163,184,0.12)' }}
          content={(p) => (
            <ChartTooltip
              active={p.active}
              payload={p.payload}
              title={`Hora ${fmtHour(String(p.label ?? ''))}`}
              format={fmtUsdHourly}
              footer={(entries) => {
                const total = entries.reduce((acc, e) => acc + Number(e.value ?? 0), 0)
                return (
                  <div className="mt-1 flex justify-between border-t border-slate-100 pt-1 font-medium text-slate-900">
                    <span>Total/hora</span>
                    <span className="tabular">{fmtUsdHourly(total)}</span>
                  </div>
                )
              }}
            />
          )}
        />
        <Legend iconType="square" iconSize={10} formatter={LegendText} />
        <Bar
          dataKey="estimated_hourly_usd"
          name="Estimado live"
          stackId="burn"
          fill={SERIES_COLORS[0]}
          stroke="#fff"
          strokeWidth={1}
          isAnimationActive={false}
        />
        <Bar
          dataKey="superseded_hourly_usd"
          name="Sustituido por CUR"
          stackId="burn"
          fill={SERIES_COLORS[1]}
          stroke="#fff"
          strokeWidth={1}
          radius={[3, 3, 0, 0]}
          isAnimationActive={false}
        />
      </BarChart>
    </ResponsiveContainer>
  )
}

export interface BarListRow {
  key: string
  label: ReactNode
  value: number
  title?: string
}

/** Lista de barras horizontales con etiqueta directa (un solo color: magnitud). */
export function BarList({ rows, total, limit }: { rows: BarListRow[]; total: number; limit?: number }) {
  const visible = limit ? rows.slice(0, limit) : rows
  const max = Math.max(0, ...visible.map((r) => r.value))
  return (
    <ul className="space-y-1.5">
      {visible.map((r) => {
        const width = max > 0 ? Math.max(1, (r.value / max) * 100) : 0
        return (
          <li key={r.key} className="group" title={`${r.title ?? ''} ${fmtUsd(r.value)}`.trim()}>
            <div className="flex items-baseline justify-between gap-3 text-xs">
              <span className="min-w-0 truncate text-slate-700">{r.label}</span>
              <span className="shrink-0 tabular text-slate-900">
                {fmtUsd(r.value)}
                <span className="ml-1.5 text-slate-400">{total > 0 ? fmtPct(r.value / total) : ''}</span>
              </span>
            </div>
            <div className="mt-0.5 h-1.5 rounded-full bg-slate-100">
              <div
                className="h-1.5 rounded-full bg-series-1 transition-[width] group-hover:opacity-80"
                style={{ width: `${width}%` }}
              />
            </div>
          </li>
        )
      })}
    </ul>
  )
}
