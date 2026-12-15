import { createClient } from '@supabase/supabase-js'
import type { Database } from './database.types'
import { env } from './env'

/**
 * Tipo de enlace de Supabase Auth con el que se abrió la app (invitación o recuperación).
 * Se lee del hash ANTES de crear el cliente, porque supabase-js lo consume al iniciar.
 */
function readAuthLinkType(): 'invite' | 'recovery' | null {
  if (typeof window === 'undefined') return null
  const params = new URLSearchParams(window.location.hash.replace(/^#/, ''))
  const type = params.get('type')
  return type === 'invite' || type === 'recovery' ? type : null
}

export const initialAuthLinkType = readAuthLinkType()

/**
 * Error con el que Supabase Auth devuelve al usuario tras un inicio con Google (p. ej. una cuenta
 * no invitada: "Signups not allowed for this instance"). Llega en el hash o en la query.
 */
function readAuthRedirectError(): string | null {
  if (typeof window === 'undefined') return null
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''))
  const query = new URLSearchParams(window.location.search)
  const description = hash.get('error_description') ?? query.get('error_description')
  const code = hash.get('error') ?? query.get('error')
  if (!description && !code) return null
  window.history.replaceState(null, '', window.location.pathname)
  return (description ?? code ?? '').replace(/\+/g, ' ')
}

export const initialAuthRedirectError = readAuthRedirectError()

/** Consulta a Supabase Auth si el proveedor Google está habilitado (endpoint público /auth/v1/settings). */
export async function fetchGoogleEnabled(): Promise<boolean> {
  try {
    const res = await fetch(`${env.supabaseUrl}/auth/v1/settings`, { headers: { apikey: env.supabaseKey } })
    if (!res.ok) return false
    const settings = (await res.json()) as { external?: Record<string, boolean> }
    return settings.external?.google === true
  } catch {
    return false
  }
}

// Si falta configuración, main.tsx muestra la pantalla de error y este cliente no se usa.
export const supabase = createClient<Database>(
  env.supabaseUrl || 'http://localhost.invalid',
  env.supabaseKey || 'missing-key',
  {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  },
)
