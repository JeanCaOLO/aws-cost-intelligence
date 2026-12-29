import type { Session, User } from '@supabase/supabase-js'
import { createContext, useContext } from 'react'

export type MembershipStatus = 'unknown' | 'checking' | 'member' | 'not_member' | 'error'

export interface AuthContextValue {
  /** true hasta que supabase-js restaura (o descarta) la sesión persistida. */
  initializing: boolean
  session: Session | null
  user: User | null
  membership: MembershipStatus
  membershipError: string | null
  /** admin: ve todas las cuentas y la conciliación; viewer: solo sus cuentas asignadas. */
  isAdmin: boolean
  /** Cuentas asignadas al viewer (vacío para un admin). */
  accountIds: string[]
  /** Llegó desde un enlace de invitación/recuperación o entró con una contraseña temporal. */
  passwordSetupRequired: boolean
  signIn: (email: string, password: string) => Promise<string | null>
  /** Redirige a Google; solo devuelve si no se pudo iniciar (mensaje de error). */
  signInWithGoogle: () => Promise<string | null>
  signOut: () => Promise<void>
  sendPasswordReset: (email: string) => Promise<string | null>
  updatePassword: (password: string) => Promise<string | null>
  recheckMembership: () => void
}

export const AuthContext = createContext<AuthContextValue | null>(null)

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth debe usarse dentro de <AuthProvider>')
  return ctx
}
