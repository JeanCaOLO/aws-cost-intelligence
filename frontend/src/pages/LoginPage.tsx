import { useState, type FormEvent } from 'react'
import { Navigate, useLocation } from 'react-router'
import { useAuth } from '../auth/context'
import { FullScreenMessage } from '../components/FullScreenMessage'
import { ErrorBanner, Spinner } from '../components/ui'
import { btnPrimary, inputCls, labelCls } from '../lib/styles'

export function LoginPage() {
  const { session, initializing, signIn, sendPasswordReset } = useAuth()
  const location = useLocation()
  const [mode, setMode] = useState<'login' | 'reset'>('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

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

  return (
    <FullScreenMessage>
      <h1 className="text-base font-semibold text-slate-900">
        {mode === 'login' ? 'Iniciar sesión' : 'Recuperar contraseña'}
      </h1>
      <p className="mt-1 text-sm text-slate-500">
        {mode === 'login'
          ? 'Acceso solo por invitación. Usa el correo con el que fuiste invitado.'
          : 'Te enviaremos un enlace para definir una nueva contraseña.'}
      </p>
      <form className="mt-5 space-y-3" onSubmit={onSubmit}>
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
        {notice && <p className="rounded-md bg-blue-50 px-3 py-2 text-sm text-blue-800">{notice}</p>}
        <button type="submit" className={`${btnPrimary} w-full`} disabled={busy}>
          {busy ? 'Procesando…' : mode === 'login' ? 'Entrar' : 'Enviar enlace'}
        </button>
      </form>
      <button
        type="button"
        className="mt-4 text-xs font-medium text-slate-500 hover:text-slate-800"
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
