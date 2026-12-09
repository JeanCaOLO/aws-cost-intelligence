/** Configuración pública del frontend (Vite la incrusta en build). Nunca incluye secretos. */
const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL ?? '').trim()
const supabaseKey = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? '').trim()
const simulatorApiUrl = (import.meta.env.VITE_SIMULATOR_API_URL ?? '').trim() || 'http://localhost:8000/api/v1'

export const env = {
  supabaseUrl,
  supabaseKey,
  simulatorApiUrl: simulatorApiUrl.replace(/\/+$/, ''),
}

/** Variables obligatorias que faltan (vacío = configuración completa). */
export const missingEnv: string[] = [
  !supabaseUrl && 'VITE_SUPABASE_URL',
  !supabaseKey && 'VITE_SUPABASE_PUBLISHABLE_KEY',
].filter((v): v is string => Boolean(v))

/** Defensa: una clave service_role/secret nunca debe llegar al navegador. */
function looksLikeSecretKey(key: string): boolean {
  if (key.startsWith('sb_secret_')) return true
  const parts = key.split('.')
  if (parts.length !== 3) return false
  try {
    const payload = JSON.parse(atob(parts[1].replace(/-/g, '+').replace(/_/g, '/'))) as { role?: string }
    return payload.role === 'service_role'
  } catch {
    return false
  }
}

export const secretKeyDetected = supabaseKey !== '' && looksLikeSecretKey(supabaseKey)
