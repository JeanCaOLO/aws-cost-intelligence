import { useMemo, useRef, useState, type FormEvent } from 'react'
import { useAuth } from '../../auth/context'
import { IconAlert, IconInfo, IconPlus, IconSave, IconSimulator } from '../../components/icons'
import { Card, EmptyState, ErrorBanner, PageHeader, SkeletonRows, SuccessBanner } from '../../components/ui'
import { fetchIsAdmin, type SavedScenario, type SavedScenarioItem } from '../../lib/api'
import { fmtUsd, fmtUsdHourly } from '../../lib/format'
import {
  estimateScenario,
  fetchSimulatorServices,
  REGIONS,
  saveScenario,
  SimulatorApiError,
  usesReferencePrices,
  type EstimateResponse,
  type SimulatorService,
} from '../../lib/simulator'
import { btnChip, btnPrimary, btnSecondary, inputCls, labelCls } from '../../lib/styles'
import { useAsync } from '../../lib/useAsync'
import { ComponentEditor } from './ComponentEditor'
import { EstimateItemList } from './EstimateItemList'
import { buildRequest, DEFAULT_DISCOUNTS, defaultInputs, inputsFromStored, newItem, newKey, type DiscountDraft, type ItemDraft } from './form'
import { ScenarioList } from './ScenarioList'

function ApiErrorBanner({ error, onSignOut }: { error: Error; onSignOut: () => void }) {
  const auth = error instanceof SimulatorApiError && error.kind === 'auth'
  return (
    <div className="space-y-2">
      <ErrorBanner error={error} />
      {auth && (
        <button type="button" className={btnSecondary} onClick={onSignOut}>
          Iniciar sesión de nuevo
        </button>
      )}
    </div>
  )
}

export default function SimulatorPage() {
  const { user, signOut } = useAuth()
  const servicesState = useAsync(fetchSimulatorServices, 'simulator-services')
  const admin = useAsync(fetchIsAdmin, 'is-admin')
  const services = useMemo(() => servicesState.data ?? [], [servicesState.data])
  const serviceMap = useMemo(() => new Map(services.map((s) => [s.service_code, s])), [services])
  const serviceLabels = useMemo(() => new Map(services.map((s) => [s.service_code, s.label])), [services])

  const [region, setRegion] = useState('us-east-1')
  const [discounts, setDiscounts] = useState<DiscountDraft>(DEFAULT_DISCOUNTS)
  const [items, setItems] = useState<ItemDraft[]>([])
  const [showValidation, setShowValidation] = useState(false)

  const [result, setResult] = useState<EstimateResponse | null>(null)
  const [resultFor, setResultFor] = useState<string | null>(null)
  const [calculating, setCalculating] = useState(false)
  const [calcError, setCalcError] = useState<Error | null>(null)

  const [saveOpen, setSaveOpen] = useState(false)
  const [scenarioName, setScenarioName] = useState('')
  const [scenarioDescription, setScenarioDescription] = useState('')
  const [driversText, setDriversText] = useState('')
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<Error | null>(null)
  const [saveNotice, setSaveNotice] = useState<string | null>(null)

  const [scenarioRefresh, setScenarioRefresh] = useState(0)
  const [selectedScenario, setSelectedScenario] = useState<string | null>(null)
  const editorTop = useRef<HTMLDivElement>(null)

  const built = useMemo(() => buildRequest(region, discounts, items, serviceMap), [region, discounts, items, serviceMap])
  const requestJson = built.request ? JSON.stringify(built.request) : null
  const stale = result !== null && requestJson !== resultFor
  const referenceCount = result ? result.items.filter((i) => usesReferencePrices(i.formula_trace)).length : 0

  const updateItem = (key: string, next: ItemDraft) => setItems((prev) => prev.map((i) => (i.key === key ? next : i)))
  const changeService = (key: string, code: string) => {
    const service = serviceMap.get(code)
    if (!service) return
    setItems((prev) => prev.map((i) => (i.key === key ? { ...i, service_code: code, inputs: defaultInputs(service) } : i)))
  }
  const addItem = (service: SimulatorService) => setItems((prev) => [...prev, newItem(service)])

  async function onCalculate() {
    setShowValidation(true)
    setSaveNotice(null)
    if (!built.request || !requestJson) return
    setCalculating(true)
    setCalcError(null)
    try {
      const estimate = await estimateScenario(built.request)
      setResult(estimate)
      setResultFor(requestJson)
    } catch (err) {
      setCalcError(err instanceof Error ? err : new Error(String(err)))
    } finally {
      setCalculating(false)
    }
  }

  async function onSave(e: FormEvent) {
    e.preventDefault()
    setShowValidation(true)
    setSaveError(null)
    setSaveNotice(null)
    if (!built.request) return
    const name = scenarioName.trim()
    if (!name) return setSaveError(new Error('El nombre del escenario es obligatorio.'))

    let business_drivers: Record<string, unknown> = {}
    if (driversText.trim()) {
      try {
        const parsed: unknown = JSON.parse(driversText)
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error()
        business_drivers = parsed as Record<string, unknown>
      } catch {
        return setSaveError(new Error('Los business drivers deben ser un objeto JSON, p. ej. {"usuarios_activos": 10000}.'))
      }
    }

    setSaving(true)
    try {
      const saved = await saveScenario({
        ...built.request,
        name,
        description: scenarioDescription.trim() || undefined,
        business_drivers,
      })
      setSaveNotice(`Escenario “${saved.name}” guardado (${fmtUsd(saved.total_monthly_usd)}/mes).`)
      setSaveOpen(false)
      setScenarioName('')
      setScenarioDescription('')
      setDriversText('')
      setScenarioRefresh((n) => n + 1)
      setSelectedScenario(saved.id || null)
    } catch (err) {
      setSaveError(err instanceof Error ? err : new Error(String(err)))
    } finally {
      setSaving(false)
    }
  }

  function loadScenario(scenario: SavedScenario, stored: SavedScenarioItem[]) {
    setRegion(scenario.target_region)
    setDiscounts({
      savings_plan_pct: String(scenario.discount_profile.savings_plan_pct),
      edp_pct: String(scenario.discount_profile.edp_pct),
      free_tier: scenario.discount_profile.free_tier,
    })
    setItems(
      stored.map((s) => {
        const service = serviceMap.get(s.service_code)
        return {
          key: newKey(),
          service_code: s.service_code,
          component_name: s.component_name,
          inputs: service ? inputsFromStored(service, s.inputs) : {},
        }
      }),
    )
    setResult(null)
    setResultFor(null)
    setCalcError(null)
    setShowValidation(false)
    editorTop.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  const regionKnown = REGIONS.some((r) => r.code === region)
  const servicesUnavailable = !servicesState.loading && (servicesState.error || services.length === 0)

  return (
    <>
      <div ref={editorTop} />
      <PageHeader
        eyebrow="Planificación"
        title="Simulador de costos"
        subtitle="C_mensual = Σ(Qᵢ · Pᵢ) + C_fijos − D · BurnRate_hora = C_mensual / 730. Cada cifra trae su traza auditable."
      />

      {saveNotice && (
        <div className="mb-6">
          <SuccessBanner>{saveNotice}</SuccessBanner>
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-5">
        <div className="space-y-6 xl:col-span-3">
          <Card title="Parámetros del escenario">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="lg:col-span-2">
                <label htmlFor="region" className={labelCls}>
                  Región destino
                </label>
                <select id="region" className={inputCls} value={region} onChange={(e) => setRegion(e.target.value)}>
                  {REGIONS.map((r) => (
                    <option key={r.code} value={r.code}>
                      {r.code} — {r.label}
                    </option>
                  ))}
                  {!regionKnown && <option value={region}>{region}</option>}
                </select>
              </div>
              <div>
                <label htmlFor="sp" className={labelCls}>
                  Savings Plan (%)
                </label>
                <input
                  id="sp"
                  type="number"
                  min={0}
                  max={100}
                  step="any"
                  className={`${inputCls} tabular`}
                  value={discounts.savings_plan_pct}
                  onChange={(e) => setDiscounts({ ...discounts, savings_plan_pct: e.target.value })}
                />
              </div>
              <div>
                <label htmlFor="edp" className={labelCls}>
                  EDP (%)
                </label>
                <input
                  id="edp"
                  type="number"
                  min={0}
                  max={100}
                  step="any"
                  className={`${inputCls} tabular`}
                  value={discounts.edp_pct}
                  onChange={(e) => setDiscounts({ ...discounts, edp_pct: e.target.value })}
                />
              </div>
            </div>
            <label className="mt-4 inline-flex cursor-pointer items-center gap-2.5 rounded-xl border border-linea bg-fondo px-3.5 py-2.5 text-sm font-medium text-slate-700">
              <input
                type="checkbox"
                className="h-4 w-4 rounded border-slate-300"
                checked={discounts.free_tier}
                onChange={(e) => setDiscounts({ ...discounts, free_tier: e.target.checked })}
              />
              Aplicar capa gratuita (free tier) donde corresponda
            </label>
          </Card>

          <Card
            title="Componentes"
            subtitle={items.length ? `${items.length} componente${items.length === 1 ? '' : 's'}` : undefined}
          >
            {servicesState.loading && !servicesState.data ? (
              <SkeletonRows rows={4} />
            ) : servicesUnavailable ? (
              <div className="space-y-3">
                {servicesState.error ? (
                  <ApiErrorBanner error={servicesState.error} onSignOut={() => void signOut()} />
                ) : (
                  <ErrorBanner error="La API del simulador no devolvió servicios." />
                )}
                <button type="button" className={btnSecondary} onClick={servicesState.reload}>
                  Reintentar conexión
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                {items.length === 0 ? (
                  <EmptyState
                    compact
                    icon={<IconSimulator size={18} />}
                    title="Escenario vacío"
                    description="Agregar uno o varios componentes (Lambda, EC2, RDS/Aurora, S3, red…) y ajustar sus parámetros."
                  />
                ) : (
                  items.map((item, idx) => (
                    <ComponentEditor
                      key={item.key}
                      index={idx}
                      item={item}
                      service={serviceMap.get(item.service_code)}
                      services={services}
                      errors={showValidation ? built.itemErrors.get(item.key) : undefined}
                      onChange={(next) => updateItem(item.key, next)}
                      onChangeService={(code) => changeService(item.key, code)}
                      onRemove={() => setItems((prev) => prev.filter((i) => i.key !== item.key))}
                    />
                  ))
                )}
                <div className="flex flex-wrap items-center gap-2 border-t border-dashed border-slate-200 pt-4">
                  <span className="mr-1 text-xs font-semibold text-slate-500">Agregar componente:</span>
                  {services.map((s) => (
                    <button key={s.service_code} type="button" className={btnChip} onClick={() => addItem(s)} title={s.description}>
                      <IconPlus size={14} /> {s.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </Card>
        </div>

        <div className="xl:col-span-2">
          <div className="space-y-6 xl:sticky xl:top-6">
            <Card
              title="Resultado"
              subtitle={result ? `Región ${result.target_region}` : 'Calculado en el servidor con el catálogo de tarifas'}
            >
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className={btnPrimary}
                  onClick={onCalculate}
                  disabled={calculating || items.length === 0 || Boolean(servicesUnavailable)}
                >
                  {calculating ? 'Calculando…' : 'Calcular'}
                </button>
                <button
                  type="button"
                  className={btnSecondary}
                  onClick={() => {
                    setSaveOpen((o) => !o)
                    setSaveError(null)
                  }}
                  disabled={items.length === 0 || Boolean(servicesUnavailable)}
                >
                  <IconSave size={14} /> Guardar escenario
                </button>
              </div>

              {showValidation && built.errors.length > 0 && (
                <ul className="mt-3 list-inside list-disc space-y-1 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
                  {built.errors.map((e) => (
                    <li key={e}>{e}</li>
                  ))}
                </ul>
              )}

              {saveOpen && (
                <form onSubmit={onSave} className="mt-4 space-y-3 rounded-xl border border-linea bg-fondo p-4">
                  <div>
                    <label htmlFor="sc-name" className={labelCls}>
                      Nombre *
                    </label>
                    <input
                      id="sc-name"
                      className={inputCls}
                      maxLength={160}
                      required
                      value={scenarioName}
                      onChange={(e) => setScenarioName(e.target.value)}
                      placeholder="p. ej. Plataforma pagos — 100k usuarios"
                    />
                  </div>
                  <div>
                    <label htmlFor="sc-desc" className={labelCls}>
                      Descripción
                    </label>
                    <textarea
                      id="sc-desc"
                      rows={2}
                      className={inputCls}
                      value={scenarioDescription}
                      onChange={(e) => setScenarioDescription(e.target.value)}
                    />
                  </div>
                  <div>
                    <label htmlFor="sc-drivers" className={labelCls}>
                      Business drivers (JSON opcional)
                    </label>
                    <textarea
                      id="sc-drivers"
                      rows={2}
                      className={`${inputCls} font-mono text-xs`}
                      value={driversText}
                      onChange={(e) => setDriversText(e.target.value)}
                      placeholder='{"usuarios_activos": 100000}'
                    />
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Se guardan los componentes actuales; el servidor recalcula totales y traza antes de persistir.
                  </p>
                  {saveError && <ApiErrorBanner error={saveError} onSignOut={() => void signOut()} />}
                  <div className="flex gap-2">
                    <button type="submit" className={btnPrimary} disabled={saving}>
                      {saving ? 'Guardando…' : 'Guardar'}
                    </button>
                    <button type="button" className={btnSecondary} onClick={() => setSaveOpen(false)}>
                      Cancelar
                    </button>
                  </div>
                </form>
              )}

              {calcError && (
                <div className="mt-3">
                  <ApiErrorBanner error={calcError} onSignOut={() => void signOut()} />
                </div>
              )}

              {result ? (
                <div className={`mt-4 transition-opacity ${stale ? 'opacity-60' : ''}`}>
                  {stale && (
                    <p className="mb-2 flex items-center gap-1.5 text-xs text-slate-600">
                      <IconInfo size={13} /> Los parámetros cambiaron: pulsar “Calcular” para actualizar el resultado.
                    </p>
                  )}
                  <div className="grid grid-cols-2 gap-3">
                    <div className="relative col-span-2 overflow-hidden rounded-2xl panel-realce bg-gradient-to-br from-marca-700 via-marca-800 to-carbon px-5 py-4 text-white shadow-realzada">
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute -top-8 -right-8 h-28 w-28 rounded-[1.75rem] border-[12px] border-white/5"
                      />
                      <div className="text-sm font-medium text-marca-100">Total mensual</div>
                      <div className="mt-1 text-[32px] leading-tight font-bold tracking-tight">{fmtUsd(result.total_monthly_usd)}</div>
                      <div className="mt-1 inline-flex rounded-full bg-white/10 px-2 py-0.5 text-xs font-semibold tabular ring-1 ring-white/20 ring-inset">
                        Burn rate {fmtUsdHourly(result.hourly_burn_usd)}/hora
                      </div>
                    </div>
                    <div className="rounded-xl border border-linea bg-fondo px-4 py-3">
                      <div className="text-xs font-medium text-slate-500">Subtotal</div>
                      <div className="mt-0.5 text-lg font-bold text-carbon">{fmtUsd(result.subtotal_monthly_usd)}</div>
                    </div>
                    <div className="rounded-xl border border-linea bg-fondo px-4 py-3">
                      <div className="text-xs font-medium text-slate-500">Descuento EDP</div>
                      <div className="mt-0.5 text-lg font-bold text-marca-700">
                        {result.edp_discount_usd > 0 ? `−${fmtUsd(result.edp_discount_usd)}` : fmtUsd(0)}
                      </div>
                    </div>
                  </div>

                  {referenceCount > 0 && (
                    <div className="mt-3 flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
                      <IconAlert size={14} className="mt-0.5 shrink-0" />
                      <span>
                        {referenceCount} de {result.items.length} componente{result.items.length === 1 ? '' : 's'} usa
                        {referenceCount === 1 ? '' : 'n'} <strong>tarifas de referencia</strong> en lugar de la tarifa oficial
                        cacheada para {result.target_region}. Sincroniza el catálogo de precios (AWS Price List Bulk API) para
                        esa región antes de usar la cifra en una decisión.
                      </span>
                    </div>
                  )}

                  <div className="mt-3">
                    <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      Detalle por componente · expandir para ver la traza
                    </div>
                    <EstimateItemList items={result.items} subtotal={result.subtotal_monthly_usd} serviceLabels={serviceLabels} />
                  </div>
                </div>
              ) : (
                !calcError && (
                  <p className="mt-4 rounded-xl border border-dashed border-marca-600/30 bg-marca-50/40 px-4 py-8 text-center text-sm leading-relaxed text-slate-500">
                    Configurar los componentes y pulsar <strong>Calcular</strong> para ver el costo mensual, el burn rate por hora y la
                    traza de cada fórmula.
                  </p>
                )
              )}
            </Card>
          </div>
        </div>
      </div>

      <div className="mt-6">
        <ScenarioList
          refreshKey={scenarioRefresh}
          selectedId={selectedScenario}
          onSelect={setSelectedScenario}
          onLoad={loadScenario}
          currentUserId={user?.id ?? null}
          isAdmin={admin.data === true}
          serviceLabels={serviceLabels}
        />
      </div>
    </>
  )
}
