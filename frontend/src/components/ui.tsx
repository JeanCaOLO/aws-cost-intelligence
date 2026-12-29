import type { FormEvent, ReactNode } from 'react'
import { btnSecondary } from '../lib/styles'
import { useBrand } from '../lib/useBrand'
import { IconAlert, IconCheck, IconInbox, IconMinus, IconRefresh } from './icons'

export function PageHeader({
  title,
  subtitle,
  actions,
  eyebrow,
}: {
  title: string
  subtitle?: ReactNode
  actions?: ReactNode
  /** Texto pequeño sobre el título (sección / contexto). */
  eyebrow?: ReactNode
}) {
  // Mayoreo: barra superior blanca de 64px a todo el ancho; el contexto va debajo, en el contenido.
  if (useBrand() === 'mayoreo') {
    return (
      <>
        <div className="-mx-4 -mt-4 mb-4 flex min-h-16 flex-wrap items-center justify-between gap-3 border-b border-linea bg-white px-4 py-3 sm:-mx-8 sm:-mt-8 sm:mb-6 sm:px-8">
          <h1 className="text-[22px] leading-tight font-bold text-carbon">{title}</h1>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </div>
        {(eyebrow || subtitle) && (
          <p className="mb-4 max-w-3xl text-sm leading-relaxed text-slate-500">
            {eyebrow && <strong className="font-semibold text-carbon">{eyebrow}. </strong>}
            {subtitle}
          </p>
        )}
      </>
    )
  }
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {eyebrow && (
          <div className="mb-1 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-marca-700">
            <span className="h-1.5 w-1.5 rounded-full bg-marca" aria-hidden="true" />
            {eyebrow}
          </div>
        )}
        <h1 className="text-2xl font-bold tracking-tight text-carbon sm:text-[28px]">{title}</h1>
        {subtitle && <p className="mt-1 max-w-3xl text-sm leading-relaxed text-slate-500">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}

export function Card({
  title,
  subtitle,
  actions,
  children,
  className = '',
  bodyClassName = 'p-5',
}: {
  title?: ReactNode
  subtitle?: ReactNode
  actions?: ReactNode
  children: ReactNode
  className?: string
  bodyClassName?: string
}) {
  return (
    <section className={`flex min-w-0 flex-col overflow-hidden rounded-2xl border border-linea bg-white shadow-suave ${className}`}>
      {(title || actions) && (
        <header className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <div className="min-w-0">
            {title && <h2 className="text-[15px] font-semibold tracking-tight text-carbon">{title}</h2>}
            {subtitle && <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>}
          </div>
          {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className={`min-w-0 flex-1 ${bodyClassName}`}>{children}</div>
    </section>
  )
}

export type DeltaTone = 'good' | 'bad' | 'neutral'

const deltaTones: Record<DeltaTone, string> = {
  good: 'bg-bien-50 text-bien-800 ring-bien-100',
  bad: 'bg-alerta-50 text-alerta-700 ring-alerta/15',
  neutral: 'bg-slate-100 text-slate-600 ring-slate-200',
}

/**
 * Tile de KPI: etiqueta, cifra grande y sub-etiqueta, con delta opcional.
 * `accent="hero"` destaca la cifra principal de la vista (una por página).
 */
export function Kpi({
  label,
  value,
  hint,
  loading,
  accent = 'default',
  icon,
  delta,
}: {
  label: string
  value: ReactNode
  hint?: ReactNode
  loading?: boolean
  accent?: 'default' | 'warning' | 'hero'
  icon?: ReactNode
  delta?: { label: ReactNode; tone?: DeltaTone; title?: string }
}) {
  // Mayoreo: todas las tarjetas son blancas y planas (16/32/12), sin degradados ni tarjeta destacada.
  const mayoreo = useBrand() === 'mayoreo'
  if (mayoreo) {
    return (
      <div className="tarjeta flex min-w-0 flex-col gap-3 p-6">
        <div className="text-base leading-snug font-semibold text-carbon">{label}</div>
        <div className="text-[32px] leading-[1.1] font-bold break-words text-carbon">
          {loading ? <span className="inline-block h-8 w-36 animate-pulse rounded-lg bg-slate-200" /> : value}
        </div>
        {(hint || delta) && (
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            {delta && !loading && (
              <span title={delta.title} className={`rounded-full px-2 py-0.5 font-semibold tabular ring-1 ring-inset ${deltaTones[delta.tone ?? 'neutral']}`}>
                {delta.label}
              </span>
            )}
            {hint}
          </div>
        )}
      </div>
    )
  }
  const hero = accent === 'hero'
  const shell = hero
    ? 'border-marca-800 bg-gradient-to-br from-marca-700 via-marca-800 to-carbon text-white shadow-realzada'
    : accent === 'warning'
      ? 'border-amber-300 bg-gradient-to-br from-amber-50 to-white shadow-suave'
      : 'border-linea bg-white shadow-suave'
  const iconChip = hero
    ? 'bg-white/10 text-marca-100 ring-white/15'
    : accent === 'warning'
      ? 'bg-amber-100 text-amber-700 ring-amber-200'
      : 'bg-marca-50 text-marca-700 ring-marca-100'

  return (
    <div className={`relative flex min-w-0 flex-col overflow-hidden rounded-2xl border p-5 ${shell}`}>
      {hero && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-10 -right-10 h-36 w-36 rounded-[2rem] border-[14px] border-white/5"
        />
      )}
      <div className="flex items-start justify-between gap-3">
        <div className={`text-sm font-medium ${hero ? 'text-marca-100' : 'text-slate-600'}`}>{label}</div>
        {icon && (
          <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ring-1 ring-inset ${iconChip}`}>{icon}</div>
        )}
      </div>
      <div className={`mt-2 text-[28px] leading-tight font-bold tracking-tight ${hero ? 'text-white' : 'text-carbon'}`}>
        {loading ? (
          <span className={`inline-block h-8 w-36 animate-pulse rounded-lg ${hero ? 'bg-white/15' : 'bg-slate-200'}`} />
        ) : (
          value
        )}
      </div>
      {(hint || delta) && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {delta && !loading && (
            <span
              title={delta.title}
              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold tabular ring-1 ring-inset ${
                hero ? 'bg-white/10 text-white ring-white/20' : deltaTones[delta.tone ?? 'neutral']
              }`}
            >
              {delta.label}
            </span>
          )}
          {hint && <span className={`text-xs ${hero ? 'text-white/70' : 'text-slate-500'}`}>{hint}</span>}
        </div>
      )}
    </div>
  )
}

export function EmptyState({
  title,
  description,
  icon,
  action,
  compact,
}: {
  title: string
  description?: ReactNode
  icon?: ReactNode
  action?: ReactNode
  compact?: boolean
}) {
  return (
    <div className={`flex flex-col items-center justify-center px-4 text-center ${compact ? 'py-8' : 'py-14'}`}>
      <div className="relative mb-4">
        <div aria-hidden="true" className="absolute inset-0 translate-x-1.5 translate-y-1.5 rounded-2xl bg-marca-100/70" />
        <div className="relative flex h-12 w-12 items-center justify-center rounded-2xl border border-marca-100 bg-white text-marca-700 shadow-suave">
          {icon ?? <IconInbox size={22} />}
        </div>
      </div>
      <p className="text-[15px] font-semibold text-carbon">{title}</p>
      {description && <p className="mt-1.5 max-w-md text-sm leading-relaxed text-slate-500">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  )
}

export function ErrorBanner({ error, onRetry }: { error: Error | string; onRetry?: () => void }) {
  const message = typeof error === 'string' ? error : error.message
  return (
    <div
      role="alert"
      className="flex items-start gap-2.5 rounded-xl border border-alerta/20 bg-alerta-50 px-3.5 py-2.5 text-sm font-medium text-alerta-700"
    >
      <IconAlert size={16} className="mt-0.5 shrink-0" />
      <div className="min-w-0 flex-1 break-words">{message}</div>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex shrink-0 items-center gap-1 rounded-md text-xs font-semibold underline-offset-2 hover:underline"
        >
          <IconRefresh size={12} /> Reintentar
        </button>
      )}
    </div>
  )
}

/** Aviso de éxito (mismo formato que ErrorBanner). */
export function SuccessBanner({ children }: { children: ReactNode }) {
  return (
    <div
      role="status"
      className="flex items-start gap-2.5 rounded-xl border border-marca/25 bg-marca-50 px-3.5 py-2.5 text-sm font-medium text-marca-800"
    >
      <IconCheck size={16} className="mt-0.5 shrink-0" />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  )
}

export function Spinner({ label = 'Cargando…' }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-2.5 py-10 text-sm font-medium text-slate-500" role="status">
      <span className="h-5 w-5 animate-spin rounded-full border-2 border-marca-100 border-t-marca-700" />
      {label}
    </div>
  )
}

export function SkeletonRows({ rows = 4 }: { rows?: number }) {
  return (
    <div className="space-y-2.5 py-2" aria-hidden="true">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="h-4 animate-pulse rounded-md bg-slate-100" style={{ width: `${90 - i * 12}%` }} />
      ))}
    </div>
  )
}

type BadgeTone = 'neutral' | 'good' | 'bad' | 'warn' | 'info'

const badgeTones: Record<BadgeTone, string> = {
  neutral: 'bg-slate-100 text-slate-700 ring-slate-200',
  good: 'bg-bien-50 text-bien-800 ring-bien-100',
  bad: 'bg-alerta-50 text-alerta-700 ring-alerta/20',
  warn: 'bg-amber-50 text-amber-800 ring-amber-200',
  info: 'bg-sky-50 text-sky-800 ring-sky-200',
}

export function Badge({ tone = 'neutral', children, title }: { tone?: BadgeTone; children: ReactNode; title?: string }) {
  return (
    <span
      title={title}
      className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${badgeTones[tone]}`}
    >
      {children}
    </span>
  )
}

/** Estado de conciliación con icono + texto (el color nunca va solo). */
export function ReconciliationBadge({ status }: { status: 'reconciled' | 'mismatch' | null }) {
  if (status === 'reconciled') {
    return (
      <Badge tone="good">
        <IconCheck size={12} /> Conciliado
      </Badge>
    )
  }
  if (status === 'mismatch') {
    return (
      <Badge tone="bad">
        <IconAlert size={12} /> Descuadre
      </Badge>
    )
  }
  return (
    <Badge>
      <IconMinus size={12} /> Sin datos
    </Badge>
  )
}

export function RefreshButton({ onClick, loading }: { onClick: () => void; loading?: boolean }) {
  return (
    <button type="button" onClick={onClick} className={btnSecondary} disabled={loading} title="Actualizar datos">
      <IconRefresh size={15} className={loading ? 'animate-spin text-marca-700' : 'text-marca-700'} />
      Actualizar
    </button>
  )
}

export function SegmentedControl<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T
  options: { value: T; label: string }[]
  onChange: (v: T) => void
  label: string
}) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-xl bg-slate-100 p-1 ring-1 ring-slate-200 ring-inset">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
            value === o.value ? 'bg-white text-marca-800 shadow-sm ring-1 ring-slate-200' : 'text-slate-600 hover:text-carbon'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

/** Barra de filtros sobre el contenido que filtran. */
export function FilterBar({ children, as: As = 'div', onSubmit }: { children: ReactNode; as?: 'div' | 'form'; onSubmit?: (e: FormEvent) => void }) {
  const cls = 'mb-6 flex flex-wrap items-end gap-4 rounded-2xl border border-linea bg-white/80 px-5 py-4 shadow-suave backdrop-blur'
  return As === 'form' ? (
    <form className={cls} onSubmit={onSubmit}>
      {children}
    </form>
  ) : (
    <div className={cls}>{children}</div>
  )
}

export function Mono({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <span className={`font-mono text-xs ${className}`}>{children}</span>
}
