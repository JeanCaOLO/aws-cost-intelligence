import { FullScreenMessage } from '../components/FullScreenMessage'
import { IconAlert } from '../components/icons'

export function ConfigErrorPage({ missing, secretKey }: { missing: string[]; secretKey: boolean }) {
  return (
    <FullScreenMessage wide>
      <div className="flex items-start gap-3">
        <IconAlert size={20} className="mt-1 shrink-0 text-alerta" />
        <div>
          <h1 className="text-xl font-bold tracking-tight text-carbon">Configuración incompleta</h1>
          {secretKey ? (
            <p className="mt-1 text-sm text-slate-600">
              <span className="font-mono">VITE_SUPABASE_PUBLISHABLE_KEY</span> contiene una clave secreta (service_role).
              Esa clave omite RLS y nunca debe usarse en el navegador: reemplázala por la clave publishable/anon y rota
              la clave expuesta.
            </p>
          ) : (
            <>
              <p className="mt-1 text-sm text-slate-600">Faltan variables de entorno en el build del frontend:</p>
              <ul className="mt-2 list-inside list-disc font-mono text-xs text-slate-700">
                {missing.map((m) => (
                  <li key={m}>{m}</li>
                ))}
              </ul>
              <p className="mt-3 text-xs text-slate-500">
                Copia <span className="font-mono">.env.example</span> a <span className="font-mono">.env.local</span> y
                vuelve a iniciar <span className="font-mono">npm run dev</span>, o pásalas como build args de Docker.
              </p>
            </>
          )}
        </div>
      </div>
    </FullScreenMessage>
  )
}
