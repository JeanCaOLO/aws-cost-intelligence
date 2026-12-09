import { useCallback, useEffect, useRef, useState } from 'react'

export interface AsyncState<T> {
  data: T | undefined
  error: Error | null
  loading: boolean
  reload: () => void
}

/**
 * Ejecuta `fn` cuando cambia `key` (y en cada reload). Ignora respuestas obsoletas si la
 * clave cambia antes de que termine la petición anterior. Conserva el último dato mientras
 * recarga para evitar parpadeos; `loading` se deriva de si la respuesta corresponde a la clave actual.
 */
export function useAsync<T>(fn: () => Promise<T>, key: string): AsyncState<T> {
  const fnRef = useRef(fn)
  const [tick, setTick] = useState(0)
  const requestKey = `${key}#${tick}`
  const [state, setState] = useState<{ for: string | null; data: T | undefined; error: Error | null }>({
    for: null,
    data: undefined,
    error: null,
  })

  useEffect(() => {
    fnRef.current = fn
  })

  useEffect(() => {
    let active = true
    fnRef.current().then(
      (data) => {
        if (active) setState({ for: requestKey, data, error: null })
      },
      (err: unknown) => {
        if (active) {
          const error = err instanceof Error ? err : new Error(String(err))
          setState((s) => ({ for: requestKey, data: s.data, error }))
        }
      },
    )
    return () => {
      active = false
    }
  }, [requestKey])

  const reload = useCallback(() => setTick((t) => t + 1), [])
  const current = state.for === requestKey
  return { data: state.data, error: current ? state.error : null, loading: !current, reload }
}
