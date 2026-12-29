import { useMemo, useState } from 'react'
import { IconAlert, IconTrash } from '../../components/icons'
import { Badge, Card, EmptyState, ErrorBanner, SkeletonRows } from '../../components/ui'
import {
  deleteScenario,
  fetchScenarioItems,
  fetchScenarios,
  type SavedScenario,
  type SavedScenarioItem,
} from '../../lib/api'
import { fmtDateTime, fmtNumber, fmtUsd, fmtUsdHourly } from '../../lib/format'
import { normalizeTrace, usesReferencePrices, type EstimateItem } from '../../lib/simulator'
import { btnDanger, btnGhost, btnSecondary, tableCls, tableWrapCls, tdCls, tdNum, thCls, trCls } from '../../lib/styles'
import { useAsync } from '../../lib/useAsync'
import { EstimateItemList } from './EstimateItemList'

const HOURS_PER_MONTH = 730

function ScenarioDetail({
  scenario,
  canDelete,
  serviceLabels,
  onClose,
  onLoad,
  onDeleted,
}: {
  scenario: SavedScenario
  canDelete: boolean
  serviceLabels: Map<string, string>
  onClose: () => void
  onLoad: (scenario: SavedScenario, items: SavedScenarioItem[]) => void
  onDeleted: () => void
}) {
  const items = useAsync(() => fetchScenarioItems(scenario.id), `items:${scenario.id}`)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)

  const estimateItems: EstimateItem[] = useMemo(
    () =>
      (items.data ?? []).map((i) => ({
        service_code: i.service_code,
        component_name: i.component_name,
        monthly_cost_usd: i.monthly_cost_usd,
        formula_trace: normalizeTrace(i.formula_trace),
      })),
    [items.data],
  )
  const subtotal = estimateItems.reduce((acc, i) => acc + i.monthly_cost_usd, 0)
  const reference = estimateItems.some((i) => usesReferencePrices(i.formula_trace))
  const drivers = Object.entries(scenario.business_drivers)
  const d = scenario.discount_profile

  async function onDelete() {
    if (!window.confirm(`¿Eliminar el escenario "${scenario.name}"? Esta acción no se puede deshacer.`)) return
    setDeleting(true)
    setDeleteError(null)
    try {
      await deleteScenario(scenario.id)
      onDeleted()
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : String(err))
      setDeleting(false)
    }
  }

  return (
    <div className="border-t border-linea bg-fondo p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-base font-bold tracking-tight text-carbon">{scenario.name}</h3>
          {scenario.description && <p className="mt-0.5 max-w-3xl text-xs text-slate-600">{scenario.description}</p>}
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
            <span>
              Región: <span className="font-mono">{scenario.target_region}</span>
            </span>
            <span>Plan de ahorro: {fmtNumber(d.savings_plan_pct)}%</span>
            <span>Descuento empresarial: {fmtNumber(d.edp_pct)}%</span>
            <span>Capa gratuita: {d.free_tier ? 'sí' : 'no'}</span>
            <span>Creado: {fmtDateTime(scenario.created_at)}</span>
          </div>
          {drivers.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1">
              {drivers.map(([k, v]) => (
                <span key={k} className="rounded-md bg-marca-50 px-1.5 py-0.5 text-[11px] text-marca-800 ring-1 ring-marca-100 ring-inset">
                  {k}: {typeof v === 'object' ? JSON.stringify(v) : String(v)}
                </span>
              ))}
            </div>
          )}
        </div>
        <div className="rounded-xl border border-linea bg-white px-4 py-3 text-right shadow-suave">
          <div className="text-xs font-medium text-slate-500">Total mensual</div>
          <div className="text-2xl font-bold tracking-tight text-carbon">{fmtUsd(scenario.total_monthly_usd)}</div>
          <div className="text-xs tabular text-slate-500">{fmtUsdHourly(scenario.total_monthly_usd / HOURS_PER_MONTH)}/h</div>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          className={btnSecondary}
          disabled={!items.data?.length}
          onClick={() => items.data && onLoad(scenario, items.data)}
          title="Copia los componentes al editor para recalcular con las tarifas actuales"
        >
          Cargar en el editor
        </button>
        {canDelete && (
          <button type="button" className={`${btnDanger} border border-alerta/20`} onClick={onDelete} disabled={deleting}>
            <IconTrash size={14} /> {deleting ? 'Eliminando…' : 'Eliminar'}
          </button>
        )}
        <button type="button" className={`${btnGhost} ml-auto`} onClick={onClose}>
          Cerrar
        </button>
      </div>

      {deleteError && (
        <div className="mt-3">
          <ErrorBanner error={deleteError} />
        </div>
      )}

      <div className="mt-4">
        {items.error ? (
          <ErrorBanner error={items.error} onRetry={items.reload} />
        ) : items.loading && !items.data ? (
          <SkeletonRows rows={3} />
        ) : estimateItems.length === 0 ? (
          <EmptyState compact title="El escenario no tiene componentes guardados" />
        ) : (
          <>
            {reference && (
              <p className="mb-2 flex items-center gap-1.5 text-xs text-amber-800">
                <IconAlert size={13} /> Este escenario se calculó con al menos una tarifa de referencia (no oficial).
              </p>
            )}
            <EstimateItemList items={estimateItems} subtotal={subtotal} serviceLabels={serviceLabels} />
            <p className="mt-2 text-[11px] text-slate-400">
              Valores y trazas tal como se guardaron. Las tarifas pueden haber cambiado desde entonces.
            </p>
          </>
        )}
      </div>
    </div>
  )
}

export function ScenarioList({
  refreshKey,
  selectedId,
  onSelect,
  onLoad,
  currentUserId,
  isAdmin,
  serviceLabels,
}: {
  refreshKey: number
  selectedId: string | null
  onSelect: (id: string | null) => void
  onLoad: (scenario: SavedScenario, items: SavedScenarioItem[]) => void
  currentUserId: string | null
  isAdmin: boolean
  serviceLabels: Map<string, string>
}) {
  const scenarios = useAsync(fetchScenarios, `scenarios:${refreshKey}`)
  const rows = scenarios.data ?? []
  const selected = rows.find((s) => s.id === selectedId) ?? null

  return (
    <Card
      title="Escenarios guardados"
      subtitle="Se guardan con la traza completa calculada en el servidor"
      bodyClassName="p-0"
      actions={
        <button type="button" className={btnGhost} onClick={scenarios.reload} disabled={scenarios.loading}>
          Actualizar
        </button>
      }
    >
      {scenarios.error ? (
        <div className="p-4">
          <ErrorBanner error={scenarios.error} onRetry={scenarios.reload} />
        </div>
      ) : scenarios.loading && !scenarios.data ? (
        <div className="p-4">
          <SkeletonRows rows={3} />
        </div>
      ) : rows.length === 0 ? (
        <EmptyState
          title="Aún no hay escenarios guardados"
          description="Calcular un escenario y pulsar “Guardar escenario” para conservarlo con su traza auditable y compararlo más tarde."
        />
      ) : (
        <div className={tableWrapCls}>
          <table className={tableCls}>
            <thead>
              <tr>
                <th className={thCls}>Nombre</th>
                <th className={thCls}>Región</th>
                <th className={thCls}>Descuentos</th>
                <th className={`${thCls} text-right`}>Total mensual</th>
                <th className={thCls}>Creado</th>
                <th className={thCls} />
              </tr>
            </thead>
            <tbody>
              {rows.map((s) => {
                const isSelected = s.id === selectedId
                const mine = currentUserId !== null && s.created_by === currentUserId
                return (
                  <tr key={s.id} className={isSelected ? 'bg-marca-50 shadow-[inset_3px_0_0_var(--color-marca)]' : trCls}>
                    <td className={`${tdCls} max-w-80`}>
                      <div className="flex items-center gap-2">
                        <span className="truncate font-semibold text-carbon" title={s.name}>
                          {s.name}
                        </span>
                        {mine && <Badge tone="info">Mío</Badge>}
                      </div>
                      {s.description && <div className="truncate text-[11px] text-slate-500">{s.description}</div>}
                    </td>
                    <td className={`${tdCls} font-mono text-xs`}>{s.target_region}</td>
                    <td className={`${tdCls} text-xs`}>
                      Plan de ahorro {fmtNumber(s.discount_profile.savings_plan_pct)}% · empresarial {fmtNumber(s.discount_profile.edp_pct)}%
                      {s.discount_profile.free_tier ? ' · capa gratuita' : ''}
                    </td>
                    <td className={`${tdNum} font-semibold text-carbon`}>{fmtUsd(s.total_monthly_usd)}</td>
                    <td className={tdCls}>{fmtDateTime(s.created_at)}</td>
                    <td className={`${tdCls} text-right`}>
                      <button type="button" className={btnGhost} onClick={() => onSelect(isSelected ? null : s.id)}>
                        {isSelected ? 'Ocultar' : 'Abrir'}
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      {selected && (
        <ScenarioDetail
          key={selected.id}
          scenario={selected}
          canDelete={isAdmin || (currentUserId !== null && selected.created_by === currentUserId)}
          serviceLabels={serviceLabels}
          onClose={() => onSelect(null)}
          onLoad={onLoad}
          onDeleted={() => {
            onSelect(null)
            scenarios.reload()
          }}
        />
      )}
    </Card>
  )
}
