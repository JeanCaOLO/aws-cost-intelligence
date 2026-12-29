/** Marca visual según la cuenta AWS que se está viendo. OLO es la marca por defecto. */
export type Brand = 'olo' | 'mayoreo'

const ACCOUNT_BRAND: Record<string, Brand> = { '331384579644': 'mayoreo' }

/** Mayoreo solo cuando TODAS las cuentas de la vista son de Mayoreo; una vista mixta o vacía es OLO. */
export function brandFor(accountIds: string[]): Brand {
  return accountIds.length > 0 && accountIds.every((id) => ACCOUNT_BRAND[id] === 'mayoreo') ? 'mayoreo' : 'olo'
}

/**
 * Isotipo oficial de Mayoreo: se usa si existe src/assets/mayoreo-isotipo.png (se detecta al compilar).
 * No redibujarlo ni recolorearlo; sin el archivo se muestra el nombre en texto.
 */
const isotipo = import.meta.glob<string>('../assets/mayoreo-isotipo.png', { eager: true, query: '?url', import: 'default' })
export const MAYOREO_ISOTIPO: string | undefined = Object.values(isotipo)[0]
