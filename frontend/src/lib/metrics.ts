/** Métricas de costo y paleta categórica compartidas por gráficos y tablas. */
export type CostMetric = 'unblended' | 'net_amortized'

export const METRIC_LABEL: Record<CostMetric, string> = {
  unblended: 'Costo facturado',
  net_amortized: 'Costo neto amortizado',
}

/**
 * Paleta categórica OLO en orden fijo (nunca cíclico; color por entidad, no por ranking).
 * Anclada en el verde OLO y validada con el validador dataviz (claro, superficie #fff):
 * CVD adyacente ΔE ≥ 9.1, visión normal ≥ 17.9. Slots 1–3 ≥ 3:1 sobre blanco.
 * Los valores viven en index.css (--color-series-*): cada marca define los suyos.
 */
export const SERIES_COLORS = [
  'var(--color-series-1)', // verde OLO (marca-700)
  'var(--color-series-2)', // naranja
  'var(--color-series-3)', // azul
  'var(--color-series-4)', // amarillo
  'var(--color-series-5)', // violeta
  'var(--color-series-6)', // magenta
  'var(--color-series-7)', // ciruela
  'var(--color-series-8)', // rojo
] as const
