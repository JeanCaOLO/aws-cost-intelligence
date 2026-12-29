import type { AuthError, Session } from '@supabase/supabase-js'
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { fetchMembership } from '../lib/api'
import { initialAuthLinkType, supabase } from '../lib/supabase'
import { AuthContext, type AuthContextValue, type MembershipStatus } from './context'

const NO_ACCOUNTS: string[] = []

function translateAuthError(error: AuthError): string {
  const msg = error.message.toLowerCase()
  if (msg.includes('invalid login credentials')) return 'Correo o contraseña incorrectos.'
  if (msg.includes('email not confirmed')) return 'Tu correo aún no está confirmado. Revisa la invitación recibida.'
  if (msg.includes('rate limit') || error.status === 429) return 'Demasiados intentos. Espera un momento e inténtalo de nuevo.'
  if (msg.includes('password should be') || msg.includes('weak')) return 'La contraseña no cumple la política de seguridad (usa al menos 8 caracteres).'
  if (msg.includes('same password') || msg.includes('different from the old')) return 'La nueva contraseña debe ser distinta de la anterior.'
  if (msg.includes('fetch') || msg.includes('network')) return 'No se pudo contactar al servidor. Revisa tu conexión.'
  console.error(error)
  return `No se pudo completar la operación${error.code ? ` (código ${error.code})` : ''}.`
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [initializing, setInitializing] = useState(true)
  const [session, setSession] = useState<Session | null>(null)
  const [membershipTick, setMembershipTick] = useState(0)
  // Resultado de la última verificación, etiquetado con la clave (usuario + reintento) a la que corresponde.
  const [membership, setMembership] = useState<{
    for: string | null
    status: MembershipStatus
    error: string | null
    isAdmin: boolean
    accountIds: string[]
    mustChangePassword: boolean
  }>({ for: null, status: 'unknown', error: null, isAdmin: false, accountIds: NO_ACCOUNTS, mustChangePassword: false })
  const [passwordSetupRequired, setPasswordSetupRequired] = useState(initialAuthLinkType !== null)

  useEffect(() => {
    let active = true
    supabase.auth.getSession().then(({ data }) => {
      if (!active) return
      setSession(data.session)
      setInitializing(false)
    })
    // No llamar a otros métodos de supabase dentro del callback (puede bloquear el lock de auth).
    const { data } = supabase.auth.onAuthStateChange((event, next) => {
      setSession(next)
      setInitializing(false)
      if (event === 'PASSWORD_RECOVERY') setPasswordSetupRequired(true)
      if (event === 'SIGNED_OUT') setPasswordSetupRequired(false)
    })
    return () => {
      active = false
      data.subscription.unsubscribe()
    }
  }, [])

  const userId = session?.user.id ?? null
  const membershipKey = userId ? `${userId}#${membershipTick}` : null

  // RLS devuelve vacío a quien no está en finops_members: se detecta explícitamente tras el login.
  useEffect(() => {
    if (!membershipKey || !userId) return
    let active = true
    fetchMembership(userId).then(
      (m) => {
        if (!active) return
        setMembership({
          for: membershipKey,
          status: m ? 'member' : 'not_member',
          error: null,
          isAdmin: m?.role === 'admin',
          accountIds: m?.accountIds ?? NO_ACCOUNTS,
          mustChangePassword: m?.mustChangePassword ?? false,
        })
      },
      (err: unknown) => {
        if (active) {
          setMembership({
            for: membershipKey,
            status: 'error',
            error: err instanceof Error ? err.message : String(err),
            isAdmin: false,
            accountIds: NO_ACCOUNTS,
            mustChangePassword: false,
          })
        }
      },
    )
    return () => {
      active = false
    }
  }, [membershipKey, userId])

  const signIn = useCallback(async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
    return error ? translateAuthError(error) : null
  }, [])

  const signInWithGoogle = useCallback(async () => {
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: `${window.location.origin}/`, queryParams: { prompt: 'select_account' } },
    })
    return error ? translateAuthError(error) : null
  }, [])

  const signOut = useCallback(async () => {
    await supabase.auth.signOut()
  }, [])

  const sendPasswordReset = useCallback(async (email: string) => {
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${window.location.origin}/`,
    })
    return error ? translateAuthError(error) : null
  }, [])

  const updatePassword = useCallback(async (password: string) => {
    const { error } = await supabase.auth.updateUser({ password })
    if (error) return translateAuthError(error)
    setPasswordSetupRequired(false)
    setMembershipTick((t) => t + 1) // la base ya levantó el bloqueo de contraseña temporal
    if (window.location.hash) window.history.replaceState(null, '', window.location.pathname + window.location.search)
    return null
  }, [])

  const recheckMembership = useCallback(() => setMembershipTick((t) => t + 1), [])

  const value = useMemo<AuthContextValue>(() => {
    // Mientras no llegue la verificación de la clave actual, el estado es "checking".
    const current = membership.for === membershipKey ? membership : { status: 'checking' as const, error: null, isAdmin: false, accountIds: NO_ACCOUNTS, mustChangePassword: false }
    return {
      initializing,
      session,
      user: session?.user ?? null,
      membership: membershipKey ? current.status : 'unknown',
      membershipError: membershipKey ? current.error : null,
      isAdmin: current.isAdmin,
      accountIds: current.accountIds,
      passwordSetupRequired: (passwordSetupRequired || current.mustChangePassword) && session !== null,
      signIn,
      signInWithGoogle,
      signOut,
      sendPasswordReset,
      updatePassword,
      recheckMembership,
    }
  }, [initializing, session, membershipKey, membership, passwordSetupRequired, signIn, signInWithGoogle, signOut, sendPasswordReset, updatePassword, recheckMembership])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
