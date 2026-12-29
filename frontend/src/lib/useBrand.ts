import { useLayoutEffect } from 'react'
import { useAuth } from '../auth/context'
import { brandFor, type Brand } from './brand'
import { setNumberStyle } from './format'
import { useAccountFilter } from './useAccountFilter'

/** Viewer: la marca de sus cuentas asignadas. Admin: la de la cuenta que tenga filtrada. */
export function useBrand(): Brand {
  const { isAdmin, accountIds } = useAuth()
  const { accountId } = useAccountFilter()
  return brandFor(isAdmin ? (accountId ? [accountId] : []) : accountIds)
}

/** Aplica la marca al documento (tokens de index.css) y al formato de cifras. Lo llama cada pantalla raíz. */
export function useApplyBrand(brand: Brand) {
  // Antes de pintar los hijos: las cifras se formatean durante el render.
  setNumberStyle(brand === 'mayoreo' ? 'latam' : 'us')
  useLayoutEffect(() => {
    document.documentElement.dataset.marca = brand
  }, [brand])
}
