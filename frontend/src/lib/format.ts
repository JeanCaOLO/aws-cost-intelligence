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

/** 'latam' = coma decimal y punto de miles ($1.324,50), como pide la marca Mayoreo. */
let latam = false
export function setNumberStyle(style: 'us' | 'latam') {
  latam = style === 'latam'
}
const styled = (s: string) => (latam ? s.replace(/[.,]/g, (c) => (c === '.' ? ',' : '.')) : s)

/** NUMERIC de PostgREST llega como string o number: siempre normalizar con esto. */
export function num(value: unknown): number {
  if (value === null || value === undefined || value === '') return 0
  const n = Number(value)
  return Number.isFinite(n) ? n : 0
}

export const fmtUsd = (v: unknown) => styled(usd2.format(num(v)))
export const fmtUsdHourly = (v: unknown) => styled(usd4.format(num(v)))
export const fmtUsdCompact = (v: unknown) => styled(usdCompact.format(num(v)))
/** Marca de eje con decimales fijos. */
export const fmtUsdTick = (v: number, digits: number) => styled(`$${v.toFixed(digits)}`)
export const fmtInt = (v: unknown) => styled(integer.format(num(v)))
export const fmtNumber = (v: unknown) => styled(decimal.format(num(v)))
export const fmtPrice = (v: unknown) => styled(precise.format(num(v)))
export const fmtPct = (ratio: number) => styled(pct.format(Number.isFinite(ratio) ? ratio : 0))

/** Variación firmada en USD (+$1.00 / -$1.00). */
export function fmtUsdSigned(v: unknown): string {
  const n = num(v)
  return `${n > 0 ? '+' : n < 0 ? '-' : ''}${styled(usd2.format(Math.abs(n)))}`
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

/**
 * Nombres de servicio de AWS Cost Explorer / CUR suelen ser largos
 * ("Amazon Elastic Compute Cloud - Compute"). Devuelve una versión corta para ejes,
 * leyendas y listas; el nombre completo debe ir siempre en el `title`.
 */
const SERVICE_ABBREVIATIONS: [RegExp, string][] = [
  [/^Amazon Elastic Compute Cloud\b/i, 'EC2'],
  [/^Amazon EC2 Container Registry \(ECR\)$/i, 'ECR'],
  [/^Amazon Elastic Container Registry\b/i, 'ECR'],
  [/^Amazon Elastic Container Service for Kubernetes$/i, 'EKS'],
  [/^Amazon Elastic Kubernetes Service$/i, 'EKS'],
  [/^Amazon Elastic Container Service$/i, 'ECS'],
  [/^Amazon Relational Database Service$/i, 'RDS'],
  [/^Amazon Simple Storage Service$/i, 'S3'],
  [/^Amazon Simple Queue Service$/i, 'SQS'],
  [/^Amazon Simple Notification Service$/i, 'SNS'],
  [/^Amazon Simple Email Service$/i, 'SES'],
  [/^Amazon Virtual Private Cloud$/i, 'VPC'],
  [/^Amazon Elastic File System$/i, 'EFS'],
  [/^Amazon Elastic Load Balancing$/i, 'ELB'],
  [/^Elastic Load Balancing\b/i, 'ELB'],
  [/^Amazon Elastic Block Store$/i, 'EBS'],
  [/^Amazon ElastiCache$/i, 'ElastiCache'],
  [/^Amazon CloudFront$/i, 'CloudFront'],
  [/^AmazonCloudWatch$/i, 'CloudWatch'],
  [/^AWS Key Management Service$/i, 'KMS'],
  [/^AWS Identity and Access Management\b/i, 'IAM'],
  [/^AWS Database Migration Service$/i, 'DMS'],
  [/^Amazon API Gateway$/i, 'API Gateway'],
  [/^AWS Systems Manager$/i, 'Systems Manager'],
]

/** AWS agrega palabras en inglés a algunos nombres de servicio. */
const inSpanish = (name: string) =>
  name
    .replace(/ - Compute$/i, ' - Cómputo')
    .replace(/ - Other$/i, ' - Otros')
    .replace(/\(Amazon Bedrock Edition\)$/i, '(Amazon Bedrock)')

export function shortServiceName(name: string | null | undefined): string {
  if (!name) return '—'
  const trimmed = name.trim()
  for (const [re, short] of SERVICE_ABBREVIATIONS) {
    if (re.test(trimmed)) return inSpanish(trimmed.replace(re, short))
  }
  return inSpanish(trimmed.replace(/^(Amazon|AWS)\s+/i, ''))
}
