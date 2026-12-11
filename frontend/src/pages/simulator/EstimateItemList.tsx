import { useState } from 'react'
import { IconAlert, IconChevron } from '../../components/icons'
import { Badge } from '../../components/ui'
import { fmtPct, fmtUsd } from '../../lib/format'
import { usesReferencePrices, type EstimateItem } from '../../lib/simulator'
import { FormulaTraceView } from './FormulaTraceView'

/** Lista de componentes con costo mensual; cada uno se expande para ver su traza. */
export function EstimateItemList({
  items,
  subtotal,
  serviceLabels,
}: {
  items: EstimateItem[]
  subtotal: number
  serviceLabels: Map<string, string>
}) {
  const [open, setOpen] = useState<Set<number>>(() => new Set())
  const toggle = (i: number) =>
    setOpen((prev) => {
      const next = new Set(prev)
      if (next.has(i)) next.delete(i)
      else next.add(i)
      return next
    })

  return (
    <ul className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-linea bg-white">
      {items.map((item, i) => {
        const isOpen = open.has(i)
        const reference = usesReferencePrices(item.formula_trace)
        return (
          <li key={i}>
            <button
              type="button"
              onClick={() => toggle(i)}
              aria-expanded={isOpen}
              className="flex w-full items-center gap-2 px-3 py-2.5 text-left transition-colors hover:bg-cebra-hover"
            >
              <IconChevron size={14} className={`shrink-0 text-slate-400 transition-transform ${isOpen ? 'rotate-90' : ''}`} />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="truncate text-sm font-semibold text-carbon">{item.component_name}</span>
                  {reference && (
                    <Badge tone="warn" title="Al menos una tarifa es de referencia, no del catálogo oficial">
                      <IconAlert size={11} /> Referencia
                    </Badge>
                  )}
                </div>
                <div className="text-[11px] text-slate-500">{serviceLabels.get(item.service_code) ?? item.service_code}</div>
              </div>
              <div className="text-right">
                <div className="text-sm font-semibold tabular text-carbon">{fmtUsd(item.monthly_cost_usd)}</div>
                <div className="text-[11px] tabular text-slate-400">{subtotal > 0 ? fmtPct(item.monthly_cost_usd / subtotal) : '—'}</div>
              </div>
            </button>
            {isOpen && (
              <div className="border-t border-slate-100 bg-fondo px-3 py-3">
                <FormulaTraceView trace={item.formula_trace} />
              </div>
            )}
          </li>
        )
      })}
    </ul>
  )
}
