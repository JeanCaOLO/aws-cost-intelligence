import type { ReactNode } from 'react'

/** Contenedor centrado para login, falta de acceso y errores de configuración. */
export function FullScreenMessage({ children, wide }: { children: ReactNode; wide?: boolean }) {
  return (
    <div className="flex min-h-full items-center justify-center bg-slate-100 px-4 py-10">
      <div className={`w-full ${wide ? 'max-w-lg' : 'max-w-sm'}`}>
        <div className="mb-6 flex items-center justify-center gap-2">
          <img src="/favicon.svg" alt="" className="h-8 w-8" />
          <span className="text-base font-semibold text-slate-900">AWS Cost Intelligence</span>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-6 shadow-sm">{children}</div>
      </div>
    </div>
  )
}
