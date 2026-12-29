import type { LiveEvent } from '../lib/api'
import { eventEs } from '../lib/es'
import { fmtDateTime, fmtRelative, fmtUsd, fmtUsdHourly, num } from '../lib/format'
import { tableCls, tdCls, tdNum, thCls, trCls } from '../lib/styles'

function DeltaCell({ value, hourly }: { value: number; hourly?: boolean }) {
  const n = num(value)
  const text = hourly ? fmtUsdHourly(Math.abs(n)) : fmtUsd(Math.abs(n))
  const sign = n > 0 ? '+' : n < 0 ? '−' : ''
  const color = n > 0 ? 'text-alerta-700' : n < 0 ? 'text-marca-700' : 'text-slate-500'
  return (
    <span className={`font-semibold ${color}`}>
      {sign}
      {text}
    </span>
  )
}

export function LiveEventsTable({ events, accountNames }: { events: LiveEvent[]; accountNames: Map<string, string> }) {
  return (
    <table className={tableCls}>
      <thead>
        <tr>
          <th className={thCls}>Hora</th>
          <th className={thCls}>Evento</th>
          <th className={thCls}>Servicio</th>
          <th className={thCls}>Cuenta / región</th>
          <th className={thCls}>Recurso</th>
          <th className={`${thCls} text-right`}>Δ USD/hora</th>
          <th className={`${thCls} text-right`}>Impacto mensual</th>
        </tr>
      </thead>
      <tbody>
        {events.map((e) => (
          <tr key={e.event_id} className={trCls}>
            <td className={tdCls} title={fmtDateTime(e.event_time)}>
              {fmtRelative(e.event_time)}
            </td>
            <td className={`${tdCls} font-semibold text-carbon`}>{eventEs(e.event_name)}</td>
            <td className={tdCls}>
              <span className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-700">{e.service_code}</span>
            </td>
            <td className={tdCls}>
              <div>{accountNames.get(e.account_id) ?? e.account_id}</div>
              <div className="text-[11px] text-slate-400">{e.region}</div>
            </td>
            <td className={`${tdCls} max-w-56 truncate font-mono text-xs`} title={e.resource_id ?? ''}>
              {e.resource_id ?? '—'}
            </td>
            <td className={tdNum}>
              <DeltaCell value={e.hourly_cost_delta_usd} hourly />
            </td>
            <td className={tdNum}>
              <DeltaCell value={e.monthly_impact_usd} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
