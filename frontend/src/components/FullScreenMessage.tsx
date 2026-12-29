import type { ReactNode } from 'react'
import type { Brand } from '../lib/brand'
import { useApplyBrand } from '../lib/useBrand'
import { MayoreoMark, OloMark } from './brand'
import { IconActivity, IconCheck, IconShield, IconSimulator } from './icons'

const HIGHLIGHTS = [
  { icon: IconShield, title: 'Factura conciliada al 100%', body: 'La factura detallada (CUR) cuadrada contra la base de datos en cada período.' },
  { icon: IconActivity, title: 'Gasto por hora en vivo', body: 'Cambios de infraestructura detectados en minutos.' },
  { icon: IconSimulator, title: 'Simulador auditable', body: 'Cada cifra con su fórmula y tarifa de origen.' },
]

/** Panel de marca (izquierda en escritorio) para login, falta de acceso y errores de configuración. */
function BrandPanel() {
  return (
    <div className="patron-olo relative hidden overflow-hidden bg-carbon text-white lg:flex lg:w-[46%] lg:max-w-2xl lg:flex-col lg:justify-between lg:p-12 xl:p-16">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top_left,rgb(0_168_135/0.35),transparent_60%)]"
      />
      {/* Cuadrados redondeados decorativos (eco del isotipo) */}
      <div aria-hidden="true" className="pointer-events-none absolute -right-28 -bottom-28 h-80 w-80 rounded-[4rem] border-[36px] border-white/[0.04]" />
      <div aria-hidden="true" className="pointer-events-none absolute top-20 right-16 h-24 w-24 rounded-[1.5rem] bg-marca/15 ring-1 ring-marca/20 ring-inset" />

      <div className="relative">
        <OloMark className="h-10 w-auto text-white" title="OLO Logistics" />
      </div>

      <div className="relative max-w-md">
        <div className="mb-4 inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-xs font-semibold text-marca-100 ring-1 ring-white/15 ring-inset">
          <span className="h-1.5 w-1.5 rounded-full bg-marca" aria-hidden="true" />
          Control del gasto en la nube
        </div>
        <h2 className="text-4xl leading-tight font-bold tracking-tight">Inteligencia de costos AWS</h2>
        <p className="mt-3 text-base leading-relaxed text-white/70">
          Visibilidad completa del gasto en AWS de OLO Logistics: costos oficiales, estimación en vivo e inventario de
          recursos en un solo lugar.
        </p>
        <ul className="mt-8 space-y-4">
          {HIGHLIGHTS.map(({ icon: Icon, title, body }) => (
            <li key={title} className="flex items-start gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-marca/20 text-marca ring-1 ring-marca/30 ring-inset">
                <Icon size={18} />
              </div>
              <div>
                <div className="text-sm font-semibold">{title}</div>
                <div className="text-sm text-white/60">{body}</div>
              </div>
            </li>
          ))}
        </ul>
      </div>

      <div className="relative flex items-center gap-2 text-xs text-white/40">
        <IconCheck size={14} /> Acceso solo por invitación · OLO Logistics
      </div>
    </div>
  )
}

export function FullScreenMessage({ children, wide, brand = 'olo' }: { children: ReactNode; wide?: boolean; brand?: Brand }) {
  useApplyBrand(brand)
  if (brand === 'mayoreo') {
    return (
      <div className="flex min-h-full items-center justify-center bg-lienzo px-4 py-10">
        <div className={`w-full ${wide ? 'max-w-lg' : 'max-w-md'}`}>
          <div className="mb-6 flex flex-col items-center gap-3 text-center">
            <MayoreoMark className="h-14" />
            <div className="text-base font-semibold text-carbon">Inteligencia de costos AWS</div>
          </div>
          <div className="tarjeta p-6 sm:p-8">{children}</div>
        </div>
      </div>
    )
  }
  return (
    <div className="flex min-h-full bg-lienzo">
      <BrandPanel />
      <div className="relative flex flex-1 items-center justify-center overflow-hidden px-4 py-10 sm:px-8">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-32 -right-32 h-80 w-80 rounded-full bg-marca/10 blur-3xl"
        />
        <div className={`animate-aparecer relative w-full ${wide ? 'max-w-lg' : 'max-w-md'}`}>
          <div className="mb-8 flex flex-col items-center gap-3 text-center lg:items-start lg:text-left">
            <img src="/olo-logo.png" alt="OLO Logistics" className="h-9 w-auto lg:hidden" />
            <div className="lg:hidden">
              <div className="text-base font-bold tracking-tight text-carbon">Inteligencia de costos AWS</div>
              <div className="text-xs font-medium text-marca-700">Control del gasto en la nube</div>
            </div>
          </div>
          <div className="rounded-2xl border border-linea bg-white p-6 shadow-realzada sm:p-8">{children}</div>
          <p className="mt-6 text-center text-xs text-slate-500 lg:text-left">© OLO Logistics · Inteligencia de costos AWS</p>
        </div>
      </div>
    </div>
  )
}
