import type { ReactNode } from 'react'
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  type TooltipContentProps,
} from 'recharts'
import type { BurnRatePoint, DailyCost } from '../lib/api'
import { METRIC_LABEL, SERIES_COLORS, type CostMetric } from '../lib/metrics'
import { fmtDay, fmtHour, fmtPct, fmtUsd, fmtUsdCompact, fmtUsdHourly, fmtUsdTick } from '../lib/format'

/* Tinta y cromo de gráfico (tokens OLO): ejes y rejilla recesivos, líneas finas sólidas. */
const SURFACE = '#ffffff'
const INK_SECONDARY = 'var(--color-slate-500)'
const GRID_STROKE = 'var(--color-rejilla)' // un paso sobre la superficie
const AXIS_STROKE = 'var(--color-slate-300)'
const AXIS_TICK = { fontSize: 11, fill: INK_SECONDARY, style: { fontVariantNumeric: 'tabular-nums' } }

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
    <div className="min-w-52 rounded-xl border border-linea bg-white/95 px-3.5 py-2.5 text-xs shadow-realzada backdrop-blur">
      <div className="mb-1.5 font-semibold text-carbon">{title}</div>
      {payload.map((entry) => (
        <div key={String(entry.dataKey)} className="flex items-center justify-between gap-6 py-0.5">
          <span className="flex min-w-0 items-center gap-2 text-slate-600">
            <span className="h-2.5 w-2.5 shrink-0 rounded-[3px]" style={{ background: entry.color }} />
            <span className="truncate">{entry.name}</span>
          </span>
          <span className="tabular font-semibold text-carbon">{format(Number(entry.value ?? 0))}</span>
        </div>
      ))}
      {footer?.(payload)}
    </div>
  )
}

function LegendText(value: string) {
  return <span className="text-xs font-medium text-slate-600">{value}</span>
}

const METRIC_KEY: Record<CostMetric, keyof DailyCost> = {
  unblended: 'unblended_cost',
  net_amortized: 'net_amortized_cost',
}

/** El color sigue a la métrica (entidad), no a su posición en la lista: unblended = slot 1, net amortized = slot 2. */
const METRIC_COLOR: Record<CostMetric, string> = {
  unblended: SERIES_COLORS[0],
  net_amortized: SERIES_COLORS[1],
}

/** Costo diario: una línea por métrica (máx. 2, mismo eje en USD); la primera lleva un lavado de área al ~10%. */
export function DailyCostChart({ data, metrics, height = 240 }: { data: DailyCost[]; metrics: CostMetric[]; height?: number }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <AreaChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
        <defs>
          {metrics.map((m) => (
            <linearGradient key={m} id={`wash-${m}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={METRIC_COLOR[m]} stopOpacity="var(--lavado-desde)" />
              <stop offset="100%" stopColor={METRIC_COLOR[m]} stopOpacity="var(--lavado-hasta)" />
            </linearGradient>
          ))}
        </defs>
        <CartesianGrid stroke={GRID_STROKE} vertical={false} />
        <XAxis
          dataKey="usage_date"
          tickFormatter={(v: string) => fmtDay(v)}
          tick={AXIS_TICK}
          tickLine={false}
          axisLine={{ stroke: AXIS_STROKE }}
          minTickGap={24}
          tickMargin={8}
        />
        <YAxis tickFormatter={(v: number) => fmtUsdCompact(v)} tick={AXIS_TICK} tickLine={false} axisLine={false} width={60} />
        <Tooltip
          cursor={{ stroke: AXIS_STROKE, strokeWidth: 1 }}
          content={(p) => (
            <ChartTooltip active={p.active} payload={p.payload} title={fmtDay(String(p.label ?? ''))} format={fmtUsd} />
          )}
        />
        {metrics.length > 1 && (
          <Legend verticalAlign="top" align="right" height={28} itemSorter={null} iconType="plainline" iconSize={14} formatter={LegendText} />
        )}
        {metrics.map((m, i) => (
          <Area
            key={m}
            type="monotone"
            dataKey={METRIC_KEY[m]}
            name={METRIC_LABEL[m]}
            stroke={METRIC_COLOR[m]}
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
            fill={i === 0 ? `url(#wash-${m})` : 'none'}
            dot={data.length <= 1 ? { r: 4, fill: METRIC_COLOR[m], stroke: SURFACE, strokeWidth: 2 } : false}
            activeDot={{ r: 5, strokeWidth: 2, stroke: SURFACE, fill: METRIC_COLOR[m] }}
            isAnimationActive={false}
          />
        ))}
      </AreaChart>
    </ResponsiveContainer>
  )
}

/** Burn rate por hora: barras apiladas estimado live vs. sustituido por CUR. */
export function BurnRateChart({ series, height = 240 }: { series: BurnRatePoint[]; height?: number }) {
  const max = Math.max(0, ...series.map((s) => s.estimated_hourly_usd + s.superseded_hourly_usd))
  const tick = (v: number) => (max >= 100 ? fmtUsdCompact(v) : fmtUsdTick(v, max >= 1 ? 2 : 4))
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={series} margin={{ top: 8, right: 12, bottom: 0, left: 0 }} barCategoryGap="18%" maxBarSize={24}>
        <CartesianGrid stroke={GRID_STROKE} vertical={false} />
        <XAxis
          dataKey="snapshot_hour"
          tickFormatter={(v: string) => fmtHour(v)}
          tick={AXIS_TICK}
          tickLine={false}
          axisLine={{ stroke: AXIS_STROKE }}
          minTickGap={16}
          tickMargin={8}
        />
        <YAxis tickFormatter={tick} tick={AXIS_TICK} tickLine={false} axisLine={false} width={64} />
        <Tooltip
          cursor={{ fill: 'var(--color-cursor)' }}
          content={(p) => (
            <ChartTooltip
              active={p.active}
              payload={p.payload}
              title={`Hora ${fmtHour(String(p.label ?? ''))}`}
              format={fmtUsdHourly}
              footer={(entries) => {
                const total = entries.reduce((acc, e) => acc + Number(e.value ?? 0), 0)
                return (
                  <div className="mt-1.5 flex justify-between border-t border-slate-100 pt-1.5 font-semibold text-carbon">
                    <span>Total/hora</span>
                    <span className="tabular">{fmtUsdHourly(total)}</span>
                  </div>
                )
              }}
            />
          )}
        />
        <Legend verticalAlign="top" align="right" height={28} itemSorter={null} iconType="square" iconSize={10} formatter={LegendText} />
        {/* Separación de 2px en el color de la superficie entre segmentos apilados */}
        <Bar
          dataKey="estimated_hourly_usd"
          name="Estimado en vivo"
          stackId="burn"
          fill={SERIES_COLORS[0]}
          stroke={SURFACE}
          strokeWidth={2}
          isAnimationActive={false}
        />
        <Bar
          dataKey="superseded_hourly_usd"
          name="Cifra oficial (CUR)"
          stackId="burn"
          fill={SERIES_COLORS[1]}
          stroke={SURFACE}
          strokeWidth={2}
          radius={[4, 4, 0, 0]}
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
  /** Texto completo (p. ej. nombre largo de servicio) que se muestra al pasar el mouse. */
  title?: string
}

/** Lista de barras horizontales con etiqueta directa (un solo color: magnitud). Etiquetas largas se truncan con title. */
export function BarList({ rows, total, limit }: { rows: BarListRow[]; total: number; limit?: number }) {
  const visible = limit ? rows.slice(0, limit) : rows
  const max = Math.max(0, ...visible.map((r) => r.value))
  return (
    <ol className="space-y-3">
      {visible.map((r, i) => {
        const width = max > 0 ? Math.max(1, (r.value / max) * 100) : 0
        return (
          <li key={r.key} className="group" title={`${r.title ?? (typeof r.label === 'string' ? r.label : '')}\n${fmtUsd(r.value)}`.trim()}>
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span className="flex min-w-0 items-baseline gap-2">
                <span className="w-4 shrink-0 text-right text-[11px] font-semibold tabular text-slate-400">{i + 1}</span>
                <span className="min-w-0 truncate font-medium text-slate-700">{r.label}</span>
              </span>
              <span className="shrink-0 tabular font-semibold text-carbon">
                {fmtUsd(r.value)}
                <span className="ml-2 inline-block w-12 text-right text-xs font-medium text-slate-400">
                  {total > 0 ? fmtPct(r.value / total) : ''}
                </span>
              </span>
            </div>
            <div className="mt-1.5 ml-6 h-2 rounded-full bg-marca-50">
              <div
                className="h-2 rounded-full bg-series-1 transition-[width,opacity] group-hover:opacity-80"
                style={{ width: `${width}%` }}
              />
            </div>
          </li>
        )
      })}
    </ol>
  )
}
