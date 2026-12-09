/** Formato de cifras y fechas. Dinero en USD con 2 decimales; tarifas horarias con 4. */

const usd2 = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})
const usd4 = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 4,
  maximumFractionDigits: 4,
})
const usdCompact = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  notation: 'compact',
  maximumFractionDigits: 1,
})
const integer = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 })
const decimal = new Intl.NumberFormat('en-US', { maximumFractionDigits: 4 })
const precise = new Intl.NumberFormat('en-US', { maximumFractionDigits: 10 })
const pct = new Intl.NumberFormat('en-US', { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1 })

/** NUMERIC de PostgREST llega como string o number: siempre normalizar con esto. */
export function num(value: unknown): number {
  if (value === null || value === undefined || value === '') return 0
  const n = Number(value)
  return Number.isFinite(n) ? n : 0
}

export const fmtUsd = (v: unknown) => usd2.format(num(v))
export const fmtUsdHourly = (v: unknown) => usd4.format(num(v))
export const fmtUsdCompact = (v: unknown) => usdCompact.format(num(v))
export const fmtInt = (v: unknown) => integer.format(num(v))
export const fmtNumber = (v: unknown) => decimal.format(num(v))
export const fmtPrice = (v: unknown) => precise.format(num(v))
export const fmtPct = (ratio: number) => pct.format(Number.isFinite(ratio) ? ratio : 0)

/** Variación firmada en USD (+$1.00 / -$1.00). */
export function fmtUsdSigned(v: unknown): string {
  const n = num(v)
  return `${n > 0 ? '+' : n < 0 ? '-' : ''}${usd2.format(Math.abs(n))}`
}

/** Las columnas DATE ('2026-11-01') se interpretan en UTC para no correr el día. */
function parseDate(value: string): Date {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00Z`) : new Date(value)
}

const monthFmt = new Intl.DateTimeFormat('es', { month: 'long', year: 'numeric', timeZone: 'UTC' })
const dayFmt = new Intl.DateTimeFormat('es', { day: '2-digit', month: 'short', timeZone: 'UTC' })
const dateFmt = new Intl.DateTimeFormat('es', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' })
const dateTimeFmt = new Intl.DateTimeFormat('es', {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
})
const hourFmt = new Intl.DateTimeFormat('es', { hour: '2-digit', minute: '2-digit' })

function safe(fmt: Intl.DateTimeFormat, value: string | null | undefined, fallback = '—'): string {
  if (!value) return fallback
  const d = parseDate(value)
  return Number.isNaN(d.getTime()) ? value : fmt.format(d)
}

export const fmtPeriod = (v: string | null | undefined) => {
  const s = safe(monthFmt, v)
  return s.charAt(0).toUpperCase() + s.slice(1)
}
export const fmtDay = (v: string | null | undefined) => safe(dayFmt, v)
export const fmtDate = (v: string | null | undefined) => safe(dateFmt, v)
export const fmtDateTime = (v: string | null | undefined) => safe(dateTimeFmt, v)
export const fmtHour = (v: string | null | undefined) => safe(hourFmt, v)

/** "hace 5 min" para timestamps recientes. */
export function fmtRelative(value: string | null | undefined): string {
  if (!value) return '—'
  const d = parseDate(value)
  if (Number.isNaN(d.getTime())) return value
  const diff = Math.round((Date.now() - d.getTime()) / 1000)
  if (diff < 60) return 'hace segundos'
  if (diff < 3600) return `hace ${Math.floor(diff / 60)} min`
  if (diff < 86400) return `hace ${Math.floor(diff / 3600)} h`
  return fmtDateTime(value)
}
