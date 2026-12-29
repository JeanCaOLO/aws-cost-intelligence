import { MAYOREO_ISOTIPO } from '../lib/brand'

/**
 * Isotipo OLO en SVG (dos cuadrados redondeados y una L; el cuadrado derecho relleno en verde OLO).
 * La tinta usa `currentColor`, así funciona en blanco sobre superficies oscuras y en carbón sobre claras.
 */
export function OloMark({ className = 'h-6 w-auto', title }: { className?: string; title?: string }) {
  return (
    <svg
      viewBox="0 0 737 340"
      className={className}
      fill="currentColor"
      role={title ? 'img' : undefined}
      aria-hidden={title ? undefined : true}
      aria-label={title}
    >
      <path
        fillRule="evenodd"
        d="M48 0H242A48 48 0 0 1 290 48V190A48 48 0 0 1 242 238H48A48 48 0 0 1 0 190V48A48 48 0 0 1 48 0ZM45 35V205H246V35Z"
      />
      <path d="M345 0H388V298H588V340H345Z" />
      <path
        fillRule="evenodd"
        d="M495 0H689A48 48 0 0 1 737 48V190A48 48 0 0 1 689 238H495A48 48 0 0 1 447 190V48A48 48 0 0 1 495 0ZM490 35V205H692V35Z"
      />
      <rect x="490" y="35" width="202" height="170" fill="#00a887" />
    </svg>
  )
}

/** Isotipo oficial de Mayoreo, sin estirar ni recolorear. Mayoreo no tiene logotipo: sin el archivo, solo texto. */
export function MayoreoMark({ className = 'h-8' }: { className?: string }) {
  return MAYOREO_ISOTIPO ? (
    <img src={MAYOREO_ISOTIPO} alt="Mayoreo" className={`w-auto object-contain ${className}`} />
  ) : (
    <span className="text-[22px] leading-8 font-bold text-carbon">Mayoreo</span>
  )
}

/** Marca completa del producto: isotipo + nombre. `tone` según la superficie donde se muestra. */
export function ProductLockup({ tone = 'dark', compact }: { tone?: 'dark' | 'light'; compact?: boolean }) {
  const onDark = tone === 'dark'
  return (
    <div className="flex min-w-0 items-center gap-3">
      <OloMark className={`h-6 w-auto shrink-0 ${onDark ? 'text-white' : 'text-carbon'}`} title="OLO" />
      {!compact && (
        <div className={`min-w-0 border-l pl-3 leading-tight ${onDark ? 'border-white/15' : 'border-linea'}`}>
          <div className={`truncate text-sm font-bold tracking-tight ${onDark ? 'text-white' : 'text-carbon'}`}>
            Costos de AWS
          </div>
          <div className={`text-[11px] font-medium ${onDark ? 'text-marca' : 'text-marca-700'}`}>Control del gasto en la nube</div>
        </div>
      )}
    </div>
  )
}
