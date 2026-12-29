import { IconAlert, IconCheck } from '../../components/icons'
import { Badge } from '../../components/ui'
import { inputKeyEs, optionEs, priceKeyEs, unitEs } from '../../lib/es'
import { fmtNumber, fmtPrice } from '../../lib/format'
import type { FormulaTrace, PriceSource } from '../../lib/simulator'
import { tableCls, tdCls, thCls, trCls } from '../../lib/styles'

export function PriceSourceBadge({ source }: { source: PriceSource }) {
  if (source === 'pricing_catalog_cache') {
    return (
      <Badge tone="good" title="Tarifa pública del catálogo oficial de precios de AWS">
        <IconCheck size={11} /> Tarifa oficial
      </Badge>
    )
  }
  if (source === 'reference_default') {
    return (
      <Badge tone="warn" title="No está en el catálogo de precios para la región: se usó un valor de referencia">
        <IconAlert size={11} /> Tarifa de referencia
      </Badge>
    )
  }
  return <Badge>{source}</Badge>
}

function formatInput(value: unknown): string {
  if (typeof value === 'boolean') return value ? 'sí' : 'no'
  if (typeof value === 'number') return fmtNumber(value)
  return value == null ? '—' : optionEs(String(value))
}

/** Traza auditable de un componente: fórmula, inputs, tarifas con su origen y pasos del cálculo. */
export function FormulaTraceView({ trace }: { trace: FormulaTrace }) {
  const inputs = Object.entries(trace.inputs)
  return (
    <div className="space-y-3">
      <div>
        <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">Fórmula</div>
        <pre className="overflow-x-auto whitespace-pre-wrap rounded bg-slate-900 px-3 py-2 font-mono text-xs text-slate-100">
          {trace.formula || '—'}
        </pre>
      </div>

      {inputs.length > 0 && (
        <div>
          <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">Datos de entrada</div>
          <div className="flex flex-wrap gap-1">
            {inputs.map(([k, v]) => (
              <span key={k} className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-700">
                {inputKeyEs(k)}: <span className="text-slate-900">{formatInput(v)}</span>
              </span>
            ))}
          </div>
        </div>
      )}

      <div>
        <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">Tarifas utilizadas</div>
        {trace.prices.length === 0 ? (
          <div className="text-xs text-slate-400">El cálculo no consultó tarifas.</div>
        ) : (
          <div className="scroll-fino overflow-x-auto rounded-xl border border-linea">
            <table className={`${tableCls} bg-white`}>
              <thead>
                <tr>
                  <th className={thCls}>Tarifa</th>
                  <th className={`${thCls} text-right`}>Precio USD</th>
                  <th className={thCls}>Unidad</th>
                  <th className={thCls}>Origen</th>
                  <th className={thCls}>Código de tarifa</th>
                </tr>
              </thead>
              <tbody>
                {trace.prices.map((p) => (
                  <tr key={p.key} className={p.source === 'reference_default' ? 'bg-amber-50/60' : trCls}>
                    <td className={`${tdCls} text-xs`} title={p.key}>{priceKeyEs(p.key)}</td>
                    <td className={`${tdCls} text-right font-mono text-xs tabular`}>{fmtPrice(p.price)}</td>
                    <td className={`${tdCls} text-xs`}>{unitEs(p.unit)}</td>
                    <td className={tdCls}>
                      <PriceSourceBadge source={p.source} />
                    </td>
                    <td className={`${tdCls} max-w-48 truncate font-mono text-[11px] text-slate-500`} title={p.rate_code ?? ''}>
                      {p.rate_code ?? '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div>
        <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">Pasos del cálculo</div>
        <ol className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-linea bg-white">
          {trace.steps.map((s, i) => {
            const last = i === trace.steps.length - 1
            return (
              <li key={`${s.label}-${i}`} className={`flex items-start gap-3 px-3 py-2 ${last ? 'bg-marca-50' : ''}`}>
                <span className="w-5 shrink-0 text-right text-[11px] text-slate-400 tabular">{i + 1}</span>
                <div className="min-w-0 flex-1">
                  <div className={`text-xs ${last ? 'font-semibold text-slate-900' : 'text-slate-700'}`}>{s.label}</div>
                  <div className="break-all font-mono text-[11px] text-slate-500">{s.expression}</div>
                </div>
                <span className={`shrink-0 font-mono text-xs tabular ${last ? 'font-semibold text-slate-900' : 'text-slate-700'}`}>
                  {fmtNumber(s.value)}
                </span>
              </li>
            )
          })}
          {trace.steps.length === 0 && <li className="px-3 py-2 text-xs text-slate-400">Sin pasos registrados.</li>}
        </ol>
      </div>
    </div>
  )
}
