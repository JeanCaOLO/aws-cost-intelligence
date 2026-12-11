import { Link } from 'react-router'
import { IconArrowRight, IconSearch } from '../components/icons'
import { Card, EmptyState } from '../components/ui'
import { btnPrimary } from '../lib/styles'

export default function NotFoundPage() {
  return (
    <Card className="mx-auto mt-10 max-w-xl">
      <EmptyState
        icon={<IconSearch size={22} />}
        title="Página no encontrada"
        description="La ruta solicitada no existe."
        action={
          <Link to="/" className={btnPrimary}>
            Ir al dashboard <IconArrowRight size={15} />
          </Link>
        }
      />
    </Card>
  )
}
