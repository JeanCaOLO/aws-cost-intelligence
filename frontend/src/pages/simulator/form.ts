/** Estado del formulario del simulador y su conversión al cuerpo de la API. */
import type { DiscountProfile } from '../../lib/api'
import type { EstimateRequest, InputValue, ServiceInputSpec, SimulatorService } from '../../lib/simulator'

/** Valores de inputs tal como los edita el usuario (números como texto). */
export type DraftInputs = Record<string, string | boolean>

export interface ItemDraft {
  key: string
  service_code: string
  component_name: string
  inputs: DraftInputs
}

export interface DiscountDraft {
  savings_plan_pct: string
  edp_pct: string
  free_tier: boolean
}

let seq = 0
export const newKey = () => `item-${Date.now().toString(36)}-${(seq++).toString(36)}`

function defaultValue(spec: ServiceInputSpec): string | boolean {
  if (spec.type === 'boolean') return spec.default === true
  if (spec.type === 'select') {
    const d = spec.default == null ? '' : String(spec.default)
    return d || spec.options?.[0] || ''
  }
  return spec.default == null ? '0' : String(spec.default)
}

export function defaultInputs(service: SimulatorService): DraftInputs {
  return Object.fromEntries(service.inputs.map((spec) => [spec.name, defaultValue(spec)]))
}

/** Rellena un borrador a partir de inputs guardados (escenario existente), usando defaults para lo que falte. */
export function inputsFromStored(service: SimulatorService, stored: Record<string, unknown>): DraftInputs {
  return Object.fromEntries(
    service.inputs.map((spec) => {
      const raw = stored[spec.name]
      if (raw === undefined || raw === null) return [spec.name, defaultValue(spec)]
      if (spec.type === 'boolean') return [spec.name, raw === true || raw === 'true']
      return [spec.name, String(raw)]
    }),
  )
}

export function newItem(service: SimulatorService): ItemDraft {
  return { key: newKey(), service_code: service.service_code, component_name: '', inputs: defaultInputs(service) }
}

export const DEFAULT_DISCOUNTS: DiscountDraft = { savings_plan_pct: '0', edp_pct: '0', free_tier: false }

function parsePct(value: string, label: string, errors: string[]): number {
  const n = Number(value.trim() === '' ? '0' : value)
  if (!Number.isFinite(n) || n < 0 || n > 100) {
    errors.push(`${label} debe estar entre 0 y 100.`)
    return 0
  }
  return n
}

export function buildDiscounts(d: DiscountDraft, errors: string[]): DiscountProfile {
  return {
    savings_plan_pct: parsePct(d.savings_plan_pct, 'Plan de ahorro %', errors),
    edp_pct: parsePct(d.edp_pct, 'Descuento empresarial %', errors),
    free_tier: d.free_tier,
  }
}

/** Errores por item (índice → mensajes) y la petición resultante si todo es válido. */
export function buildRequest(
  region: string,
  discounts: DiscountDraft,
  items: ItemDraft[],
  services: Map<string, SimulatorService>,
): { request: EstimateRequest | null; errors: string[]; itemErrors: Map<string, Record<string, string>> } {
  const errors: string[] = []
  const itemErrors = new Map<string, Record<string, string>>()
  const discount_profile = buildDiscounts(discounts, errors)
  if (items.length === 0) errors.push('Agrega al menos un componente.')

  const outItems = items.map((item, idx) => {
    const service = services.get(item.service_code)
    const inputs: Record<string, InputValue> = {}
    const fieldErrors: Record<string, string> = {}
    if (!service) {
      errors.push(`Componente ${idx + 1}: servicio no disponible (${item.service_code}).`)
    } else {
      for (const spec of service.inputs) {
        const value = item.inputs[spec.name]
        if (spec.type === 'boolean') {
          inputs[spec.name] = value === true
        } else if (spec.type === 'select') {
          const v = typeof value === 'string' ? value : ''
          if (spec.options && !spec.options.includes(v)) fieldErrors[spec.name] = 'Selecciona una opción válida'
          inputs[spec.name] = v
        } else {
          const text = typeof value === 'string' ? value.trim() : ''
          const n = Number(text)
          if (text === '' || !Number.isFinite(n)) fieldErrors[spec.name] = 'Debe ser un número'
          else if (spec.min !== undefined && n < spec.min) fieldErrors[spec.name] = `Debe ser ≥ ${spec.min}`
          inputs[spec.name] = n
        }
      }
    }
    if (Object.keys(fieldErrors).length) {
      itemErrors.set(item.key, fieldErrors)
      errors.push(`Componente ${idx + 1}: revisa los campos marcados.`)
    }
    return {
      service_code: item.service_code,
      component_name: item.component_name.trim() || service?.label || item.service_code,
      inputs,
    }
  })

  return {
    request: errors.length ? null : { target_region: region, discount_profile, items: outItems },
    errors,
    itemErrors,
  }
}
