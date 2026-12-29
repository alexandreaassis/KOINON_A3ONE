import { useEffect, useRef, useState, DependencyList } from 'react'

/**
 * useMemo assíncrono: devolve o último resultado resolvido da função async
 * enquanto recalcula. Quando as dependências mudam e a PROMESSA ANTIGA resolve
 * por último, o valor obsoleto NÃO sobrescreve o novo (cancelamento por geração).
 *
 * Caso de uso (v0.0.441): montarNarrativaSessoes virou async — o fechamento
 * registral do modo encerramento resolve o rótulo real da unidade das cédulas
 * anuladas (collection unidades, campo identificador) por rede. Enquanto a
 * primeira resolução carrega, o valor inicial segue na tela; a narrativa não
 * pisca nem some.
 *
 * Rejeição NÃO derruba a árvore: o último valor válido permanece e o erro é
 * reregistrado no console (a lib já degrada internamente para '').
 */
export function useAsyncMemo<T>(fn: () => Promise<T>, deps: DependencyList, inicial: T): T {
  const [valor, setValor] = useState<T>(inicial)
  const geracaoRef = useRef(0)
  const montadoRef = useRef(true)

  useEffect(() => {
    montadoRef.current = true
    const geracao = ++geracaoRef.current
    fn()
      .then((res) => {
        if (montadoRef.current && geracao === geracaoRef.current) setValor(res)
      })
      .catch((erro) => {
        console.error('[Koinon] useAsyncMemo: falha ao calcular valor assíncrono:', erro)
      })
    return () => {
      montadoRef.current = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)

  return valor
}
