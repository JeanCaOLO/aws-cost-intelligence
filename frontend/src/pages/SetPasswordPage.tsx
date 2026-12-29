import { useState, type FormEvent } from 'react'
import { useAuth } from '../auth/context'
import { FullScreenMessage } from '../components/FullScreenMessage'
import { ErrorBanner } from '../components/ui'
import { useBrand } from '../lib/useBrand'
import { btnPrimary, btnSecondary, inputCls, labelCls } from '../lib/styles'

/** Tras abrir un enlace de invitación o recuperación, el usuario define su contraseña. */
export function SetPasswordPage() {
  const { user, updatePassword, signOut } = useAuth()
  const brand = useBrand()
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (password.length < 8) return setError('La contraseña debe tener al menos 8 caracteres.')
    if (password !== confirm) return setError('Las contraseñas no coinciden.')
    setBusy(true)
    setError(null)
    const err = await updatePassword(password)
    if (err) setError(err)
    setBusy(false)
  }

  return (
    <FullScreenMessage brand={brand}>
      <h1 className="text-xl font-bold tracking-tight text-carbon">Definir contraseña</h1>
      <p className="mt-1 text-sm text-slate-500">
        Cuenta: <span className="font-medium text-slate-700">{user?.email}</span>
      </p>
      <form className="mt-6 space-y-4" onSubmit={onSubmit}>
        <div>
          <label htmlFor="new-password" className={labelCls}>
            Nueva contraseña
          </label>
          <input
            id="new-password"
            type="password"
            autoComplete="new-password"
            required
            minLength={8}
            className={inputCls}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </div>
        <div>
          <label htmlFor="confirm-password" className={labelCls}>
            Confirmar contraseña
          </label>
          <input
            id="confirm-password"
            type="password"
            autoComplete="new-password"
            required
            className={inputCls}
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
          />
        </div>
        {error && <ErrorBanner error={error} />}
        <div className="flex gap-2">
          <button type="submit" className={`${btnPrimary} flex-1`} disabled={busy}>
            {busy ? 'Guardando…' : 'Guardar contraseña'}
          </button>
          <button type="button" className={btnSecondary} onClick={() => void signOut()}>
            Cancelar
          </button>
        </div>
      </form>
    </FullScreenMessage>
  )
}
