/** Métricas de costo y paleta categórica compartidas por gráficos y tablas. */
export type CostMetric = 'unblended' | 'net_amortized'

export const METRIC_LABEL: Record<CostMetric, string> = {
  unblended: 'Unblended',
  net_amortized: 'Net amortized',
}

/**
 * Paleta categórica OLO en orden fijo (nunca cíclico; color por entidad, no por ranking).
 * Anclada en el verde OLO y validada con el validador dataviz (claro, superficie #fff):
 * CVD adyacente ΔE ≥ 9.1, visión normal ≥ 17.9. Slots 1–3 ≥ 3:1 sobre blanco.
 * Mantener en sincronía con --color-series-* de index.css.
 */
export const SERIES_COLORS = [
  '#08785c', // verde OLO (marca-700)
  '#e76624', // naranja
  '#257de0', // azul
  '#f2a600', // amarillo
  '#6a4ce2', // violeta
  '#ee7fac', // magenta
  '#a05195', // ciruela
  '#ec4647', // rojo
] as const
