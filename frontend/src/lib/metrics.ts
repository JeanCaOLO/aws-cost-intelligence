/** Métricas de costo y paleta categórica compartidas por gráficos y tablas. */
export type CostMetric = 'unblended' | 'net_amortized'

export const METRIC_LABEL: Record<CostMetric, string> = {
  unblended: 'Unblended',
  net_amortized: 'Net amortized',
}

/** Paleta categórica en orden fijo (validada para daltonismo): azul, naranja. */
export const SERIES_COLORS = ['#257de0', '#f47230'] as const
