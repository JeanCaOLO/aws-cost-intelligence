import { useEffect, useState, type FormEvent } from 'react'
import { Navigate, useLocation } from 'react-router'
import { useAuth } from '../auth/context'
import { FullScreenMessage } from '../components/FullScreenMessage'
import { ErrorBanner, Spinner, SuccessBanner } from '../components/ui'
import { btnPrimary, btnSecondary, inputCls, labelCls } from '../lib/styles'
import { fetchGoogleEnabled, initialAuthRedirectError } from '../lib/supabase'

/** Errores que Supabase Auth devuelve en la URL al volver de Google. */
function translateRedirectError(description: string): string {
  const msg = description.toLowerCase()
  if (msg.includes('signups not allowed') || msg.includes('signup')) {
    return 'Tu cuenta de Google no tiene acceso. El ingreso es solo por invitación: pide a un administrador que te invite con ese correo.'
  }
  if (msg.includes('access_denied') || msg.includes('access denied')) return 'Se canceló el ingreso con Google.'
  if (msg.includes('provider is not enabled')) return 'El ingreso con Google no está habilitado.'
  console.error(description)
  return 'No se pudo ingresar con Google. Intenta de nuevo o usa tu correo y contraseña.'
}

// Se consume una sola vez: si el usuario vuelve a /login después, no se repite el mensaje.
let pendingRedirectError = initialAuthRedirectError

function GoogleLogo() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  )
}

export function LoginPage() {
  const { session, initializing, signIn, signInWithGoogle, sendPasswordReset } = useAuth()
  const location = useLocation()
  const [mode, setMode] = useState<'login' | 'reset'>('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(() =>
    pendingRedirectError ? translateRedirectError(pendingRedirectError) : null,
  )
  const [notice, setNotice] = useState<string | null>(null)
  const [googleEnabled, setGoogleEnabled] = useState(false)

  useEffect(() => {
    pendingRedirectError = null
  }, [])

  useEffect(() => {
    let active = true
    fetchGoogleEnabled().then((enabled) => {
      if (active) setGoogleEnabled(enabled)
    })
    return () => {
      active = false
    }
  }, [])

  const from = (location.state as { from?: string } | null)?.from
  const target = from && from.startsWith('/') && !from.startsWith('/login') ? from : '/'

  if (initializing) {
    return (
      <FullScreenMessage>
        <Spinner label="Restaurando sesión…" />
      </FullScreenMessage>
    )
  }
  if (session) return <Navigate to={target} replace />

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    setNotice(null)
    if (mode === 'login') {
      const err = await signIn(email, password)
      if (err) setError(err)
    } else {
      const err = await sendPasswordReset(email)
      if (err) setError(err)
      else setNotice('Si el correo está registrado, recibirás un enlace para definir una nueva contraseña.')
    }
    setBusy(false)
  }

  async function onGoogle() {
    setBusy(true)
    setError(null)
    setNotice(null)
    const err = await signInWithGoogle()
    // Sin error el navegador ya está yendo a Google: se deja el botón deshabilitado.
    if (err) {
      setError(err)
      setBusy(false)
    }
  }

  return (
    <FullScreenMessage>
      <h1 className="text-2xl font-bold tracking-tight text-carbon">
        {mode === 'login' ? 'Iniciar sesión' : 'Recuperar contraseña'}
      </h1>
      <p className="mt-1.5 text-sm leading-relaxed text-slate-500">
        {mode === 'login'
          ? 'Acceso solo por invitación. Usa el correo con el que fuiste invitado.'
          : 'Te enviaremos un enlace para definir una nueva contraseña.'}
      </p>
      {mode === 'login' && googleEnabled && (
        <>
          <button type="button" className={`${btnSecondary} mt-6 h-11 w-full`} onClick={onGoogle} disabled={busy}>
            <GoogleLogo />
            Continuar con Google
          </button>
          <div className="mt-5 flex items-center gap-3 text-xs font-medium text-slate-400">
            <span className="h-px flex-1 bg-slate-200" />o con tu correo y contraseña
            <span className="h-px flex-1 bg-slate-200" />
          </div>
        </>
      )}
      <form className={`${mode === 'login' && googleEnabled ? 'mt-5' : 'mt-6'} space-y-4`} onSubmit={onSubmit}>
        <div>
          <label htmlFor="email" className={labelCls}>
            Correo electrónico
          </label>
          <input
            id="email"
            type="email"
            autoComplete="username"
            required
            className={inputCls}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>
        {mode === 'login' && (
          <div>
            <label htmlFor="password" className={labelCls}>
              Contraseña
            </label>
            <input
              id="password"
              type="password"
              autoComplete="current-password"
              required
              className={inputCls}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>
        )}
        {error && <ErrorBanner error={error} />}
        {notice && <SuccessBanner>{notice}</SuccessBanner>}
        <button type="submit" className={`${btnPrimary} h-11 w-full`} disabled={busy}>
          {busy ? 'Procesando…' : mode === 'login' ? 'Entrar' : 'Enviar enlace'}
        </button>
      </form>
      <button
        type="button"
        className="mt-5 rounded-md text-sm font-semibold text-marca-700 hover:text-marca-800 hover:underline"
        onClick={() => {
          setMode(mode === 'login' ? 'reset' : 'login')
          setError(null)
          setNotice(null)
        }}
      >
        {mode === 'login' ? '¿Olvidaste tu contraseña?' : '← Volver a iniciar sesión'}
      </button>
    </FullScreenMessage>
  )
}
