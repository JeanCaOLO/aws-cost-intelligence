import { Link } from 'react-router'
import { EmptyState } from '../components/ui'
import { btnSecondary } from '../lib/styles'

export default function NotFoundPage() {
  return (
    <EmptyState
      title="Página no encontrada"
      description="La ruta solicitada no existe."
      action={
        <Link to="/" className={btnSecondary}>
          Ir al dashboard
        </Link>
      }
    />
  )
}
