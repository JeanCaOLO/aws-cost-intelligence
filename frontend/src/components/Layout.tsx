import { Suspense, useEffect, useState, type ReactNode } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router'
import { useAuth } from '../auth/context'
import { MayoreoMark, OloMark, ProductLockup } from './brand'
import {
  IconAccounts,
  IconCosts,
  IconDashboard,
  IconInventory,
  IconLogout,
  IconMenu,
  IconReconcile,
  IconSimulator,
  IconX,
} from './icons'
import { Spinner } from './ui'
import { useAccountFilter, withAccount } from '../lib/useAccountFilter'
import { useApplyBrand, useBrand } from '../lib/useBrand'

type NavItem = { to: string; label: string; icon: (p: { size?: number; className?: string }) => ReactNode; end?: boolean; adminOnly?: boolean; byAccount?: boolean }

const NAV_GROUPS: { title: string; items: NavItem[] }[] = [
  { title: 'General', items: [{ to: '/', label: 'Dashboard', icon: IconDashboard, end: true, byAccount: true }] },
  {
    title: 'Costos',
    items: [
      { to: '/costs', label: 'Costos', icon: IconCosts, byAccount: true },
      { to: '/reconciliation', label: 'Conciliación', icon: IconReconcile, adminOnly: true, byAccount: true },
    ],
  },
  {
    title: 'Recursos',
    items: [
      { to: '/accounts', label: 'Cuentas', icon: IconAccounts },
      { to: '/inventory', label: 'Inventario', icon: IconInventory, byAccount: true },
    ],
  },
  { title: 'Planificación', items: [{ to: '/simulator', label: 'Simulador', icon: IconSimulator }] },
]

function initials(email: string | undefined): string {
  if (!email) return '?'
  const local = email.split('@')[0] ?? ''
  const parts = local.split(/[._-]+/).filter(Boolean)
  const letters = parts.length >= 2 ? `${parts[0][0]}${parts[1][0]}` : local.slice(0, 2)
  return letters.toUpperCase() || '?'
}

function SidebarContent({ onNavigate, onClose }: { onNavigate?: () => void; onClose?: () => void }) {
  const { user, isAdmin, signOut } = useAuth()
  const { accountId } = useAccountFilter()
  const [signingOut, setSigningOut] = useState(false)

  return (
    <div className="patron-olo relative flex h-full flex-col bg-carbon text-slate-300">
      {/* Brillo verde sutil en la parte superior */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-48 bg-gradient-to-b from-marca/15 to-transparent"
      />
      <div className="relative flex items-center justify-between gap-2 px-5 pt-6 pb-5">
        <ProductLockup tone="dark" />
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar menú"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white"
          >
            <IconX size={18} />
          </button>
        )}
      </div>

      <nav className="scroll-fino relative flex-1 space-y-5 overflow-y-auto px-3 py-2" aria-label="Navegación principal">
        {NAV_GROUPS.map((group) => (
          <div key={group.title}>
            <div className="px-3 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">
              {group.title}
            </div>
            <ul className="space-y-0.5">
              {group.items.filter((i) => isAdmin || !i.adminOnly).map(({ to, label, icon: Icon, end, byAccount }) => (
                <li key={to}>
                  <NavLink
                    to={byAccount ? withAccount(to, accountId) : to}
                    end={end}
                    onClick={onNavigate}
                    className={({ isActive }) =>
                      `group relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors ${
                        isActive
                          ? 'bg-marca/15 text-white ring-1 ring-marca/25 ring-inset'
                          : 'text-slate-300 hover:bg-white/5 hover:text-white'
                      }`
                    }
                  >
                    {({ isActive }) => (
                      <>
                        <span
                          aria-hidden="true"
                          className={`absolute top-2 bottom-2 left-0 w-1 rounded-r-full bg-marca transition-opacity ${
                            isActive ? 'opacity-100' : 'opacity-0'
                          }`}
                        />
                        <Icon
                          size={18}
                          className={isActive ? 'text-marca' : 'text-slate-500 transition-colors group-hover:text-slate-300'}
                        />
                        {label}
                      </>
                    )}
                  </NavLink>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>

      <div className="relative border-t border-white/10 p-3">
        <div className="flex items-center gap-3 rounded-xl bg-white/5 p-2.5 ring-1 ring-white/10 ring-inset">
          <div
            aria-hidden="true"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-marca-700 text-xs font-bold text-white"
          >
            {initials(user?.email)}
          </div>
          <div className="min-w-0 flex-1 leading-tight">
            <div className="truncate text-xs font-semibold text-white" title={user?.email ?? ''}>
              {user?.email}
            </div>
            <div className="text-[11px] text-slate-500">{isAdmin ? 'Administrador' : 'Solo lectura'}</div>
          </div>
          <button
            type="button"
            disabled={signingOut}
            onClick={async () => {
              setSigningOut(true)
              await signOut()
            }}
            title="Cerrar sesión"
            aria-label="Cerrar sesión"
            className="rounded-lg p-2 text-slate-400 transition-colors hover:bg-white/10 hover:text-white disabled:opacity-50"
          >
            <IconLogout size={17} />
          </button>
        </div>
      </div>
    </div>
  )
}

/** Barra lateral de Mayoreo: blanca, 236px, isotipo de 32px centrado y ficha de usuario abajo. */
function MayoreoSidebar({ onNavigate, onClose }: { onNavigate?: () => void; onClose?: () => void }) {
  const { user, isAdmin, signOut } = useAuth()
  const { accountId } = useAccountFilter()
  return (
    <div className="relative flex h-full flex-col gap-6 border-r border-linea bg-white px-4 py-6">
      <div className="flex h-8 items-center justify-center">
        <MayoreoMark className="h-8" />
      </div>
      {onClose && (
        <button type="button" onClick={onClose} aria-label="Cerrar menú" className="absolute top-6 right-3 rounded-lg p-1.5 text-slate-600 hover:bg-slate-100">
          <IconX size={18} />
        </button>
      )}
      <nav className="scroll-fino flex-1 overflow-y-auto" aria-label="Navegación principal">
        <ul className="space-y-1">
          {NAV_GROUPS.flatMap((g) => g.items)
            .filter((i) => isAdmin || !i.adminOnly)
            .map(({ to, label, icon: Icon, end, byAccount }) => (
              <li key={to}>
                <NavLink
                  to={byAccount ? withAccount(to, accountId) : to}
                  end={end}
                  onClick={onNavigate}
                  className={({ isActive }) =>
                    `flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition-colors ${
                      isActive ? 'bg-marca font-semibold text-black' : 'text-slate-700 hover:bg-slate-100 hover:text-black'
                    }`
                  }
                >
                  <Icon size={18} />
                  {label}
                </NavLink>
              </li>
            ))}
        </ul>
      </nav>
      <div className="flex items-center gap-3 border-t border-linea pt-4">
        <div aria-hidden="true" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-marca text-xs font-semibold text-black">
          {initials(user?.email)}
        </div>
        <div className="min-w-0 flex-1 leading-tight">
          <div className="truncate text-sm font-semibold text-carbon" title={user?.email ?? ''}>
            {user?.email?.split('@')[0]}
          </div>
          <div className="text-xs text-slate-500">{isAdmin ? 'Administrador' : 'Solo lectura'}</div>
        </div>
        <button type="button" onClick={() => void signOut()} title="Cerrar sesión" aria-label="Cerrar sesión" className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 hover:text-black">
          <IconLogout size={17} />
        </button>
      </div>
    </div>
  )
}

export function Layout() {
  const brand = useBrand()
  const mayoreo = brand === 'mayoreo'
  useApplyBrand(brand)
  const Sidebar = mayoreo ? MayoreoSidebar : SidebarContent
  const [mobileOpen, setMobileOpen] = useState(false)
  const location = useLocation()

  // Cierra el menú móvil con Escape.
  useEffect(() => {
    if (!mobileOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [mobileOpen])

  return (
    <div className="flex h-full">
      {/* Barra lateral fija (escritorio) */}
      <aside className={`hidden shrink-0 lg:block ${mayoreo ? 'w-[236px]' : 'w-[17rem]'}`}>
        <Sidebar />
      </aside>

      {/* Menú lateral deslizable (móvil / tablet) */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label="Menú de navegación">
          <button
            type="button"
            aria-label="Cerrar menú"
            className="absolute inset-0 bg-carbon/60 backdrop-blur-sm"
            onClick={() => setMobileOpen(false)}
          />
          <div className="animate-deslizar relative h-full w-72 max-w-[85vw] shadow-2xl">
            <Sidebar onNavigate={() => setMobileOpen(false)} onClose={() => setMobileOpen(false)} />
          </div>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Barra superior (móvil / tablet) */}
        <header
          className={`sticky top-0 z-30 flex items-center gap-3 border-b px-4 py-3 lg:hidden ${mayoreo ? 'border-linea bg-white text-carbon' : 'border-white/10 bg-carbon text-white'}`}
        >
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            aria-label="Abrir menú"
            aria-expanded={mobileOpen}
            className={`rounded-lg p-1.5 ${mayoreo ? 'text-slate-700 hover:bg-slate-100' : 'text-slate-300 hover:bg-white/10 hover:text-white'}`}
          >
            <IconMenu size={20} />
          </button>
          {mayoreo ? <MayoreoMark className="h-6" /> : <OloMark className="h-5 w-auto text-white" title="OLO" />}
          <span className="truncate text-sm font-semibold">AWS Cost Intelligence</span>
        </header>

        <main className="scroll-fino min-w-0 flex-1 overflow-y-auto">
          {/* Franja de marca */}
          {!mayoreo && <div aria-hidden="true" className="h-1 bg-gradient-to-r from-marca via-marca-600 to-marca-800" />}
          {/* La marca va en la clave: al cambiarla se vuelve a pintar todo con su formato de cifras. */}
          <div
            key={`${brand}:${location.pathname}`}
            className={mayoreo ? 'p-4 sm:p-8' : 'animate-aparecer mx-auto max-w-[1440px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8'}
          >
            <Suspense fallback={<Spinner />}>
              <Outlet />
            </Suspense>
          </div>
        </main>
      </div>
    </div>
  )
}
