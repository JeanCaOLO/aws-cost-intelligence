import { Suspense, useState } from 'react'
import { NavLink, Outlet } from 'react-router'
import { useAuth } from '../auth/context'
import {
  IconAccounts,
  IconCosts,
  IconDashboard,
  IconInventory,
  IconLogout,
  IconReconcile,
  IconSimulator,
} from './icons'
import { Spinner } from './ui'

const NAV = [
  { to: '/', label: 'Dashboard', icon: IconDashboard, end: true },
  { to: '/costs', label: 'Costos', icon: IconCosts },
  { to: '/accounts', label: 'Cuentas', icon: IconAccounts },
  { to: '/inventory', label: 'Inventario', icon: IconInventory },
  { to: '/reconciliation', label: 'Conciliación', icon: IconReconcile },
  { to: '/simulator', label: 'Simulador', icon: IconSimulator },
]

export function Layout() {
  const { user, signOut } = useAuth()
  const [signingOut, setSigningOut] = useState(false)

  return (
    <div className="flex h-full">
      <aside className="flex w-56 shrink-0 flex-col bg-slate-900 text-slate-300">
        <div className="flex items-center gap-2 border-b border-slate-800 px-4 py-3.5">
          <img src="/favicon.svg" alt="" className="h-7 w-7" />
          <div className="leading-tight">
            <div className="text-sm font-semibold text-white">AWS Cost Intelligence</div>
            <div className="text-[11px] text-slate-400">Plataforma FinOps</div>
          </div>
        </div>
        <nav className="flex-1 space-y-0.5 px-2 py-3" aria-label="Navegación principal">
          {NAV.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                `flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm transition-colors ${
                  isActive ? 'bg-slate-800 font-medium text-white' : 'hover:bg-slate-800/60 hover:text-white'
                }`
              }
            >
              <Icon size={16} />
              {label}
            </NavLink>
          ))}
        </nav>
        <div className="border-t border-slate-800 px-3 py-3">
          <div className="truncate px-1 text-xs text-slate-400" title={user?.email ?? ''}>
            {user?.email}
          </div>
          <button
            type="button"
            disabled={signingOut}
            onClick={async () => {
              setSigningOut(true)
              await signOut()
            }}
            className="mt-2 flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-sm hover:bg-slate-800 hover:text-white disabled:opacity-50"
          >
            <IconLogout size={16} />
            Cerrar sesión
          </button>
        </div>
      </aside>
      <main className="min-w-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-[1440px] px-6 py-5">
          <Suspense fallback={<Spinner />}>
            <Outlet />
          </Suspense>
        </div>
      </main>
    </div>
  )
}
