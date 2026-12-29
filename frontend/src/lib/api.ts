/**
 * Acceso a datos vía supabase-js. RLS aplica: un usuario fuera de finops_members recibe vacío.
 * Todo NUMERIC se normaliza con num() porque PostgREST puede entregarlo como string.
 */
import type { PostgrestError } from '@supabase/supabase-js'
import type { Json, Tables } from './database.types'
import { num } from './format'
import { supabase } from './supabase'

export class DataError extends Error {
  readonly code?: string
  constructor(message: string, code?: string) {
    super(message)
    this.name = 'DataError'
    this.code = code
  }
}

function fail(context: string, error: PostgrestError): never {
  // El detalle técnico llega en inglés: va a la consola y al usuario solo el contexto y el código.
  console.error(context, error)
  throw new DataError(`${context}${error.code ? ` (código ${error.code})` : ''}.`, error.code)
}

function asObject(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

const str = (v: unknown, fallback = ''): string => (typeof v === 'string' ? v : v == null ? fallback : String(v))

// ---------------------------------------------------------------------------------------------
// Membresía
// ---------------------------------------------------------------------------------------------
export interface Membership {
  role: 'viewer' | 'admin'
  /** Entró con una contraseña temporal: la RLS no muestra datos hasta que la cambie. */
  mustChangePassword: boolean
  /** Cuentas asignadas (un admin ve todas y normalmente no tiene ninguna). */
  accountIds: string[]
}

/** Membresía del usuario, o null si no está en finops_members. */
export async function fetchMembership(userId: string): Promise<Membership | null> {
  const [member, accounts] = await Promise.all([
    supabase.from('finops_members').select('role, must_change_password').eq('user_id', userId).maybeSingle(),
    supabase.from('finops_member_accounts').select('account_id').eq('user_id', userId),
  ])
  const error = member.error ?? accounts.error
  if (error) fail('No se pudo verificar el acceso a la plataforma', error)
  if (!member.data) return null
  return {
    role: member.data.role,
    mustChangePassword: member.data.must_change_password,
    accountIds: (accounts.data ?? []).map((a) => a.account_id),
  }
}

export async function fetchIsAdmin(): Promise<boolean> {
  const { data, error } = await supabase.rpc('is_finops_admin')
  if (error) fail('No se pudo verificar el rol', error)
  return data === true
}

// ---------------------------------------------------------------------------------------------
// Costos (CUR 2.0)
// ---------------------------------------------------------------------------------------------

/** Períodos de facturación (YYYY-MM-DD, primer día del mes), más reciente primero. */
export async function fetchPeriods(): Promise<string[]> {
  const { data, error } = await supabase.rpc('cost_periods')
  if (error) fail('No se pudieron cargar los períodos', error)
  // SETOF DATE: PostgREST devuelve un arreglo de escalares; se tolera también [{cost_periods: ...}].
  return asArray(data)
    .map((row) => (typeof row === 'string' ? row : str(Object.values(asObject(row))[0])))
    .filter(Boolean)
}

export interface CostBreakdownRow {
  key: string
  label: string
  unblended_cost: number
  net_amortized_cost: number
}

export interface CostSummary {
  billing_period: string | null
  total_unblended: number
  total_net_amortized: number
  unallocated_unblended: number
  by_service: CostBreakdownRow[]
  by_account: CostBreakdownRow[]
  by_project: CostBreakdownRow[]
}

function breakdown(value: Json | undefined, keyField: string, labelOf: (row: Record<string, unknown>) => string) {
  return asArray(value).map((raw): CostBreakdownRow => {
    const row = asObject(raw)
    return {
      key: str(row[keyField], '—'),
      label: labelOf(row),
      unblended_cost: num(row.unblended_cost),
      net_amortized_cost: num(row.net_amortized_cost),
    }
  })
}

/** Período y cuenta opcionales: sin valor, la RPC usa el más reciente y todas las cuentas visibles. */
function costArgs(period?: string | null, accountId?: string | null) {
  const args: { p_period?: string; p_account_id?: string } = {}
  if (period) args.p_period = period
  if (accountId) args.p_account_id = accountId
  return args
}

export async function fetchCostSummary(period?: string | null, accountId?: string | null): Promise<CostSummary> {
  const { data, error } = await supabase.rpc('cost_summary', costArgs(period, accountId))
  if (error) fail('No se pudo cargar el resumen de costos', error)
  const o = asObject(data) as Record<string, Json | undefined>
  return {
    billing_period: typeof o.billing_period === 'string' ? o.billing_period : null,
    total_unblended: num(o.total_unblended),
    total_net_amortized: num(o.total_net_amortized),
    unallocated_unblended: num(o.unallocated_unblended),
    by_service: breakdown(o.by_service, 'service_code', (r) => str(r.service_code, '(sin servicio)')),
    by_account: breakdown(o.by_account, 'account_id', (r) =>
      r.account_name ? `${str(r.account_name)}` : str(r.account_id, '(sin cuenta)'),
    ),
    by_project: breakdown(o.by_project, 'project', (r) => str(r.project, '(sin proyecto)')),
  }
}

export interface ServiceProjectCost {
  service_code: string
  project: string
  unblended_cost: number
  net_amortized_cost: number
}

/** Cruce servicio × proyecto del período, para los desgloses jerárquicos. */
export async function fetchCostServiceProject(
  period?: string | null,
  accountId?: string | null,
): Promise<ServiceProjectCost[]> {
  const { data, error } = await supabase.rpc('cost_service_project', costArgs(period, accountId))
  if (error) fail('No se pudo cargar el desglose servicio × proyecto', error)
  return asArray(data as Json).map((raw) => {
    const row = asObject(raw)
    return {
      service_code: str(row.service_code, '(sin servicio)'),
      project: str(row.project, '(sin proyecto)'),
      unblended_cost: num(row.unblended_cost),
      net_amortized_cost: num(row.net_amortized_cost),
    }
  })
}

export interface DailyCost {
  usage_date: string
  unblended_cost: number
  net_amortized_cost: number
}

export async function fetchCostDaily(period?: string | null, accountId?: string | null): Promise<DailyCost[]> {
  const { data, error } = await supabase.rpc('cost_daily', costArgs(period, accountId))
  if (error) fail('No se pudo cargar el costo diario', error)
  return asArray(data).map((raw) => {
    const r = asObject(raw)
    return {
      usage_date: str(r.usage_date),
      unblended_cost: num(r.unblended_cost),
      net_amortized_cost: num(r.net_amortized_cost),
    }
  })
}

// ---------------------------------------------------------------------------------------------
// Capa Live
// ---------------------------------------------------------------------------------------------
export interface BurnRatePoint {
  snapshot_hour: string
  estimated_hourly_usd: number
  superseded_hourly_usd: number
}

export interface BurnRate {
  current_hourly_usd: number
  projected_monthly_usd: number
  series: BurnRatePoint[]
}

export async function fetchBurnRate(hours = 24, accountId?: string | null): Promise<BurnRate> {
  const { data, error } = await supabase.rpc('live_burn_rate', {
    p_hours: hours,
    ...(accountId ? { p_account_id: accountId } : {}),
  })
  if (error) fail('No se pudo cargar el gasto por hora', error)
  const o = asObject(data)
  return {
    current_hourly_usd: num(o.current_hourly_usd),
    projected_monthly_usd: num(o.projected_monthly_usd),
    series: asArray(o.series).map((raw) => {
      const r = asObject(raw)
      return {
        snapshot_hour: str(r.snapshot_hour),
        estimated_hourly_usd: num(r.estimated_hourly_usd),
        superseded_hourly_usd: num(r.superseded_hourly_usd),
      }
    }),
  }
}

export interface LiveEvent {
  event_id: string
  event_time: string
  account_id: string
  region: string
  service_code: string
  event_name: string
  resource_id: string | null
  hourly_cost_delta_usd: number
  monthly_impact_usd: number
}

export async function fetchLiveEvents(limit = 50, accountId?: string | null): Promise<LiveEvent[]> {
  let query = supabase
    .from('live_resource_events')
    .select(
      'event_id, event_time, account_id, region, service_code, event_name, resource_id, hourly_cost_delta_usd, monthly_impact_usd',
    )
    .order('event_time', { ascending: false })
    .limit(limit)
  if (accountId) query = query.eq('account_id', accountId)
  const { data, error } = await query
  if (error) fail('No se pudieron cargar los eventos en vivo', error)
  return (data ?? []).map((r) => ({
    ...r,
    hourly_cost_delta_usd: num(r.hourly_cost_delta_usd),
    monthly_impact_usd: num(r.monthly_impact_usd),
  }))
}

// ---------------------------------------------------------------------------------------------
// Cuentas, inventario y conciliación
// ---------------------------------------------------------------------------------------------
export type AwsAccount = Tables<'aws_accounts'>

export async function fetchAccounts(): Promise<AwsAccount[]> {
  const { data, error } = await supabase.from('aws_accounts').select('*').order('account_name')
  if (error) fail('No se pudieron cargar las cuentas', error)
  return data ?? []
}

export interface Reconciliation {
  billing_period: string
  cur_assembly_id: string
  cur_row_count: number
  cur_total_unblended: number
  db_total_unblended: number
  variance_amount: number
  cur_total_net_amortized: number
  status: 'reconciled' | 'mismatch'
  /** Cuentas que trae el CUR conciliado (una fila por CUR y período). */
  account_ids: string[]
  reconciled_at: string | null
}

export async function fetchReconciliations(limit?: number, accountId?: string | null): Promise<Reconciliation[]> {
  let query = supabase.from('bill_reconciliation').select('*').order('billing_period', { ascending: false })
  if (accountId) query = query.contains('account_ids', [accountId])
  if (limit) query = query.limit(limit)
  const { data, error } = await query
  if (error) fail('No se pudo cargar la conciliación', error)
  return (data ?? []).map((r) => ({
    ...r,
    cur_row_count: num(r.cur_row_count),
    cur_total_unblended: num(r.cur_total_unblended),
    db_total_unblended: num(r.db_total_unblended),
    variance_amount:
      r.variance_amount == null ? num(r.cur_total_unblended) - num(r.db_total_unblended) : num(r.variance_amount),
    cur_total_net_amortized: num(r.cur_total_net_amortized),
  }))
}

export type InventoryResource = Tables<'resources_inventory'>

export interface InventoryFilters {
  accountId?: string
  serviceCode?: string
  state?: string
  search?: string
}

export const INVENTORY_LIMIT = 200

export async function fetchInventory(filters: InventoryFilters): Promise<InventoryResource[]> {
  let query = supabase.from('resources_inventory').select('*')
  if (filters.accountId) query = query.eq('account_id', filters.accountId)
  if (filters.serviceCode) query = query.eq('service_code', filters.serviceCode)
  if (filters.state) query = query.eq('state', filters.state)
  const search = filters.search?.trim()
  if (search) {
    // Comodines de LIKE escapados: la búsqueda es literal.
    query = query.ilike('resource_id', `%${search.replace(/[\\%_]/g, (c) => `\\${c}`)}%`)
  }
  const { data, error } = await query.order('last_seen_at', { ascending: false }).limit(INVENTORY_LIMIT)
  if (error) fail('No se pudo cargar el inventario', error)
  return data ?? []
}

/** Valores distintos para los filtros del inventario (muestra acotada). */
export async function fetchInventoryFacets(accountId?: string | null): Promise<{ services: string[]; states: string[] }> {
  let query = supabase.from('resources_inventory').select('service_code, state').limit(5000)
  if (accountId) query = query.eq('account_id', accountId)
  const { data, error } = await query
  if (error) fail('No se pudieron cargar los filtros del inventario', error)
  const services = new Set<string>()
  const states = new Set<string>()
  for (const r of data ?? []) {
    if (r.service_code) services.add(r.service_code)
    if (r.state) states.add(r.state)
  }
  return { services: [...services].sort(), states: [...states].sort() }
}

// ---------------------------------------------------------------------------------------------
// Escenarios del simulador (lectura y borrado; la inserción la hace la API)
// ---------------------------------------------------------------------------------------------
export interface DiscountProfile {
  savings_plan_pct: number
  edp_pct: number
  free_tier: boolean
}

export interface SavedScenario {
  id: string
  name: string
  description: string | null
  target_region: string
  business_drivers: Record<string, unknown>
  discount_profile: DiscountProfile
  total_monthly_usd: number
  created_by: string | null
  created_at: string | null
}

export function normalizeDiscountProfile(value: unknown): DiscountProfile {
  const o = asObject(value)
  return { savings_plan_pct: num(o.savings_plan_pct), edp_pct: num(o.edp_pct), free_tier: o.free_tier === true }
}

export async function fetchScenarios(): Promise<SavedScenario[]> {
  const { data, error } = await supabase
    .from('simulation_scenarios')
    .select('id, name, description, target_region, business_drivers, discount_profile, total_monthly_usd, created_by, created_at')
    .order('created_at', { ascending: false })
  if (error) fail('No se pudieron cargar los escenarios', error)
  return (data ?? []).map((r) => ({
    ...r,
    business_drivers: asObject(r.business_drivers),
    discount_profile: normalizeDiscountProfile(r.discount_profile),
    total_monthly_usd: num(r.total_monthly_usd),
  }))
}

export interface SavedScenarioItem {
  id: string
  service_code: string
  component_name: string
  inputs: Record<string, unknown>
  formula_trace: unknown
  monthly_cost_usd: number
}

export async function fetchScenarioItems(scenarioId: string): Promise<SavedScenarioItem[]> {
  const { data, error } = await supabase
    .from('simulation_items')
    .select('id, service_code, component_name, inputs, formula_trace, monthly_cost_usd')
    .eq('scenario_id', scenarioId)
  if (error) fail('No se pudieron cargar los componentes del escenario', error)
  return (data ?? []).map((r) => ({
    ...r,
    inputs: asObject(r.inputs),
    monthly_cost_usd: num(r.monthly_cost_usd),
  }))
}

/**
 * Borra un escenario (los items caen por ON DELETE CASCADE). RLS solo permite al creador o a un admin;
 * si la política lo filtra, PostgREST no da error sino 0 filas, así que se verifica con `.select()`.
 */
export async function deleteScenario(id: string): Promise<void> {
  const { data, error } = await supabase.from('simulation_scenarios').delete().eq('id', id).select('id')
  if (error) fail('No se pudo eliminar el escenario', error)
  if (!data || data.length === 0) {
    throw new DataError('No se eliminó: solo quien creó el escenario o un administrador puede borrarlo.')
  }
}
