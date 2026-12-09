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
