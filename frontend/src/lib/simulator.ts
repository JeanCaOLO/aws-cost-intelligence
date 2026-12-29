/**
 * Cliente de la API FastAPI del simulador. Autentica con el access token de Supabase
 * (Authorization: Bearer). Los totales y la traza siempre se calculan en el servidor.
 */
import type { DiscountProfile } from './api'
import { env } from './env'
import { num } from './format'
import { supabase } from './supabase'

export type InputType = 'number' | 'select' | 'boolean'

export interface ServiceInputSpec {
  name: string
  label: string
  type: InputType
  default: unknown
  unit?: string
  options?: string[]
  min?: number
  help?: string
}

export interface SimulatorService {
  service_code: string
  label: string
  description: string
  formula: string
  inputs: ServiceInputSpec[]
}

export type InputValue = number | string | boolean

export interface EstimateItemRequest {
  service_code: string
  component_name: string
  inputs: Record<string, InputValue>
}

export interface EstimateRequest {
  target_region: string
  discount_profile: DiscountProfile
  items: EstimateItemRequest[]
}

export interface ScenarioCreateRequest extends EstimateRequest {
  name: string
  description?: string
  business_drivers?: Record<string, unknown>
}

/** Origen de una tarifa: catálogo oficial cacheado o valor de referencia (no oficial). */
export type PriceSource = 'pricing_catalog_cache' | 'reference_default' | (string & {})

export interface PriceQuote {
  key: string
  price: number
  unit: string
  source: PriceSource
  rate_code: string | null
}

export interface TraceStep {
  label: string
  expression: string
  value: number
}

export interface FormulaTrace {
  formula: string
  inputs: Record<string, unknown>
  prices: PriceQuote[]
  steps: TraceStep[]
}

export interface EstimateItem {
  service_code: string
  component_name: string
  monthly_cost_usd: number
  formula_trace: FormulaTrace
}

export interface EstimateResponse {
  target_region: string
  subtotal_monthly_usd: number
  edp_discount_usd: number
  total_monthly_usd: number
  hourly_burn_usd: number
  items: EstimateItem[]
}

export interface SavedScenarioResponse {
  id: string
  name: string
  total_monthly_usd: number
  items: (EstimateItem & { id: string })[]
}

export type SimulatorErrorKind = 'auth' | 'forbidden' | 'validation' | 'network' | 'server' | 'config'

export class SimulatorApiError extends Error {
  readonly kind: SimulatorErrorKind
  readonly status?: number
  constructor(kind: SimulatorErrorKind, message: string, status?: number) {
    super(message)
    this.name = 'SimulatorApiError'
    this.kind = kind
    this.status = status
  }
}

const obj = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {}
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])

/** FastAPI: `detail` es string (HTTPException) o lista de errores de validación (pydantic). */
function detailMessage(body: unknown): string | null {
  const detail = obj(body).detail
  if (typeof detail === 'string') return detail
  if (Array.isArray(detail)) {
    return detail
      .map((d) => {
        const e = obj(d)
        const loc = arr(e.loc).filter((p) => p !== 'body').join('.')
        return loc ? `${loc}: ${String(e.msg ?? '')}` : String(e.msg ?? '')
      })
      .join(' · ')
  }
  return null
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  if (!token) throw new SimulatorApiError('auth', 'La sesión expiró. Hay que iniciar sesión de nuevo.')

  let res: Response
  try {
    res = await fetch(`${env.simulatorApiUrl}${path}`, {
      ...init,
      headers: {
        Accept: 'application/json',
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        Authorization: `Bearer ${token}`,
        ...init.headers,
      },
    })
  } catch {
    throw new SimulatorApiError(
      'network',
      `No se pudo conectar con la API del simulador (${env.simulatorApiUrl}). Verifique que esté en ejecución y que permita este origen (CORS).`,
    )
  }

  let body: unknown = null
  const text = await res.text()
  if (text) {
    try {
      body = JSON.parse(text)
    } catch {
      body = null
    }
  }

  if (res.ok) return body as T

  const detail = detailMessage(body)
  if (res.status === 401) {
    throw new SimulatorApiError('auth', `Autenticación rechazada por la API del simulador${detail ? `: ${detail}` : ''}. Hay que iniciar sesión de nuevo.`, 401)
  }
  if (res.status === 403) {
    throw new SimulatorApiError('forbidden', detail ?? 'Tu usuario no tiene permiso para usar el simulador.', 403)
  }
  if (res.status === 422) {
    throw new SimulatorApiError('validation', detail ?? 'Los datos del escenario no son válidos.', 422)
  }
  throw new SimulatorApiError('server', detail ?? `Error ${res.status} en la API del simulador.`, res.status)
}

// --- normalización de respuestas (defensiva ante decimales como string) ---

export function normalizeTrace(raw: unknown): FormulaTrace {
  const t = obj(raw)
  return {
    formula: String(t.formula ?? ''),
    inputs: obj(t.inputs),
    prices: arr(t.prices).map((p) => {
      const q = obj(p)
      return {
        key: String(q.key ?? ''),
        price: num(q.price),
        unit: String(q.unit ?? ''),
        source: String(q.source ?? 'reference_default'),
        rate_code: q.rate_code == null ? null : String(q.rate_code),
      }
    }),
    steps: arr(t.steps).map((s) => {
      const st = obj(s)
      return { label: String(st.label ?? ''), expression: String(st.expression ?? ''), value: num(st.value) }
    }),
  }
}


function normalizeItem(raw: unknown): EstimateItem {
  const i = obj(raw)
  return {
    service_code: String(i.service_code ?? ''),
    component_name: String(i.component_name ?? ''),
    monthly_cost_usd: num(i.monthly_cost_usd),
    formula_trace: normalizeTrace(i.formula_trace),
  }
}

function normalizeEstimate(raw: unknown): EstimateResponse {
  const e = obj(raw)
  return {
    target_region: String(e.target_region ?? ''),
    subtotal_monthly_usd: num(e.subtotal_monthly_usd),
    edp_discount_usd: num(e.edp_discount_usd),
    total_monthly_usd: num(e.total_monthly_usd),
    hourly_burn_usd: num(e.hourly_burn_usd),
    items: arr(e.items).map(normalizeItem),
  }
}

export async function fetchSimulatorServices(): Promise<SimulatorService[]> {
  const raw = await request<unknown>('/simulator/services')
  return arr(raw).map((s) => {
    const o = obj(s)
    return {
      service_code: String(o.service_code ?? ''),
      label: String(o.label ?? o.service_code ?? ''),
      description: String(o.description ?? ''),
      formula: String(o.formula ?? ''),
      inputs: arr(o.inputs).map((i) => {
        const spec = obj(i)
        const type = spec.type === 'select' || spec.type === 'boolean' ? spec.type : 'number'
        return {
          name: String(spec.name ?? ''),
          label: String(spec.label ?? spec.name ?? ''),
          type,
          default: spec.default,
          unit: typeof spec.unit === 'string' ? spec.unit : undefined,
          options: Array.isArray(spec.options) ? spec.options.map(String) : undefined,
          min: typeof spec.min === 'number' ? spec.min : undefined,
          help: typeof spec.help === 'string' ? spec.help : undefined,
        } satisfies ServiceInputSpec
      }),
    }
  })
}

export async function estimateScenario(body: EstimateRequest): Promise<EstimateResponse> {
  const raw = await request<unknown>('/simulator/estimate', { method: 'POST', body: JSON.stringify(body) })
  return normalizeEstimate(raw)
}

export async function saveScenario(body: ScenarioCreateRequest): Promise<SavedScenarioResponse> {
  const raw = obj(await request<unknown>('/simulator/scenarios', { method: 'POST', body: JSON.stringify(body) }))
  return {
    id: String(raw.id ?? ''),
    name: String(raw.name ?? body.name),
    total_monthly_usd: num(raw.total_monthly_usd),
    items: arr(raw.items).map((i) => ({ id: String(obj(i).id ?? ''), ...normalizeItem(i) })),
  }
}

/** Regiones ofrecidas en el formulario (la API acepta cualquier código; las tarifas dependen del catálogo sincronizado). */
export const REGIONS: { code: string; label: string }[] = [
  { code: 'us-east-1', label: 'US East (N. Virginia)' },
  { code: 'us-east-2', label: 'US East (Ohio)' },
  { code: 'us-west-1', label: 'US West (N. California)' },
  { code: 'us-west-2', label: 'US West (Oregon)' },
  { code: 'ca-central-1', label: 'Canada (Central)' },
  { code: 'sa-east-1', label: 'South America (São Paulo)' },
  { code: 'mx-central-1', label: 'Mexico (Central)' },
  { code: 'eu-west-1', label: 'Europe (Ireland)' },
  { code: 'eu-central-1', label: 'Europe (Frankfurt)' },
  { code: 'eu-west-2', label: 'Europe (London)' },
  { code: 'ap-southeast-1', label: 'Asia Pacific (Singapore)' },
  { code: 'ap-northeast-1', label: 'Asia Pacific (Tokyo)' },
]

/** true si alguna tarifa de la traza no proviene del catálogo oficial cacheado. */
export const usesReferencePrices = (trace: FormulaTrace) => trace.prices.some((p) => p.source === 'reference_default')
