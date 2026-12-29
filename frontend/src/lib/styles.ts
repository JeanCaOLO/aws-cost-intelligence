/** Clases compartidas (sistema visual OLO) para controles, botones y tablas — sin librerías de componentes. */
const focusRing = 'focus:outline-none focus-visible:ring-4 focus-visible:ring-marca-700/20'

export const inputCls =
  'block w-full min-w-0 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-carbon shadow-xs transition-colors placeholder:text-slate-400 hover:border-slate-400 focus:border-marca-700 focus:outline-none focus:ring-4 focus:ring-marca-700/15 disabled:bg-slate-50 disabled:text-slate-500'

/** Variante compacta para filtros dentro de la cabecera de una tarjeta. */
export const inputSmCls =
  'block min-w-0 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-carbon shadow-xs transition-colors placeholder:text-slate-400 hover:border-slate-400 focus:border-marca-700 focus:outline-none focus:ring-4 focus:ring-marca-700/15'

export const labelCls = 'mb-1.5 block text-xs font-semibold text-slate-600'

const btnBase = `inline-flex min-h-10 items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50 disabled:active:scale-100 ${focusRing}`

export const btnPrimary = `${btnBase} btn-marca bg-marca-700 text-white shadow-sm hover:bg-marca-800`

export const btnSecondary = `${btnBase} border border-slate-300 bg-white text-carbon shadow-xs hover:border-slate-400 hover:bg-slate-50`

/** Botón tipo chip (agregar elementos, atajos). */
export const btnChip = `inline-flex items-center gap-1.5 rounded-full border border-dashed border-marca-600/50 bg-marca-50/60 px-3 py-1.5 text-xs font-semibold text-marca-800 transition hover:border-marca-700 hover:bg-marca-50 disabled:opacity-50 ${focusRing}`

export const btnGhost = `inline-flex items-center justify-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-slate-600 transition hover:bg-marca-50 hover:text-marca-800 disabled:opacity-50 ${focusRing}`

export const btnDanger = `inline-flex items-center justify-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-alerta-700 transition hover:bg-alerta-50 disabled:opacity-50 focus:outline-none focus-visible:ring-4 focus-visible:ring-alerta/20`

/** Enlace de acción dentro de tarjetas ("Ver detalle", "Historial"). */
export const linkCls =
  'inline-flex items-center gap-1 rounded-md text-xs font-semibold text-marca-700 transition hover:text-marca-800 hover:underline'

/** Contenedor de tabla con scroll propio: la cabecera queda fija al desplazarse. */
export const tableWrapCls = 'scroll-fino max-h-[70vh] overflow-auto'

/** Tamaño y color de texto viven en la tabla para que las celdas puedan sobrescribirlos sin conflictos. */
export const tableCls = 'min-w-full border-separate border-spacing-0 text-sm text-slate-700'

/** Cabecera de columna fija (sticky) dentro del contenedor con scroll. */
export const thCls =
  'sticky top-0 z-10 whitespace-nowrap border-b border-linea bg-cabecera px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500'

/** Fila con cebra y resaltado al pasar el mouse. */
export const trCls = 'transition-colors even:bg-cebra/70 hover:bg-cebra-hover'

export const tdCls = 'whitespace-nowrap border-b border-slate-100 px-4 py-2.5'
export const tdNum = 'whitespace-nowrap border-b border-slate-100 px-4 py-2.5 text-right tabular'
