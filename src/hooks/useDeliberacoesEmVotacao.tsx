import { useState, useEffect, useCallback, useMemo } from 'react'
import { api, type DeliberacaoRecord } from '@/lib/api'

/**
 * Carrega TODAS as deliberações EM_VOTACAO (pode haver mais de uma assembleia
 * aberta simultaneamente — ex.: reabertura de assembleia anterior + assembleia
 * nova) e expõe a deliberação selecionada com troca em memória.
 *
 * Regras:
 * - Com 1 só deliberação, comportamento idêntico ao antigo getDeliberacaoAtiva.
 * - A troca NÃO recarrega a página: quem consome deve rebuscar itens,
 *   comparecimento e presenças da deliberação escolhida (o hook dispara o efeito
 *   via dependência `deliberacao?.id`).
 * - getDeliberacaoAtiva fica como fallback de compatibilidade: se a lista
 *   EM_VOTACAO vier vazia, usa-a para exibir a deliberação em andamento mais
 *   recente (ex.: ABERTA) — os guardas de status das telas tratam o caso.
 */
export function useDeliberacoesEmVotacao() {
  const [deliberacoes, setDeliberacoes] = useState<DeliberacaoRecord[]>([])
  const [selecionadaId, setSelecionadaId] = useState<string | null>(null)
  const [carregando, setCarregando] = useState(true)

  useEffect(() => {
    let ativo = true
    const carregar = async () => {
      try {
        const emVotacao = await api.getDeliberacoesEmVotacao()
        if (!ativo) return
        setDeliberacoes(emVotacao)
        if (emVotacao.length > 0) {
          // Sem seleção prévia: a MAIS ANTIGA primeiro (a reabertura escondida
          // era a mais antiga e era a que os moradores precisavam votar).
          setSelecionadaId((prev) =>
            prev && emVotacao.some((d) => d.id === prev)
              ? prev
              : (emVotacao[emVotacao.length - 1]?.id ?? null),
          )
        } else {
          setSelecionadaId(null)
        }
      } finally {
        if (ativo) setCarregando(false)
      }
    }
    carregar()
    return () => {
      ativo = false
    }
  }, [])

  const selecionar = useCallback((id: string) => {
    setSelecionadaId(id)
  }, [])

  const deliberacao = useMemo(
    () => deliberacoes.find((d) => d.id === selecionadaId) ?? null,
    [deliberacoes, selecionadaId],
  )

  return {
    deliberacoes,
    deliberacao,
    selecionadaId,
    selecionar,
    carregando,
    temMultiplas: deliberacoes.length > 1,
  }
}

/**
 * Seletor de assembleia (dropdown) exibido apenas quando há MAIS DE UMA
 * deliberação EM_VOTACAO. Com uma só, não renderiza nada — fluxo atual intacto.
 */
export const SeletorDeliberacao: React.FC<{
  deliberacoes: DeliberacaoRecord[]
  selecionadaId: string | null
  onSelect: (id: string) => void
  disabled?: boolean
  className?: string
  labelAcessivel?: string
}> = ({ deliberacoes, selecionadaId, onSelect, disabled, className, labelAcessivel }) => {
  if (deliberacoes.length <= 1) return null

  return (
    <div className={className}>
      <label className="sr-only" htmlFor={labelAcessivel ?? 'seletor-deliberacao'}>
        Escolher assembleia em votação
      </label>
      <select
        id={labelAcessivel ?? 'seletor-deliberacao'}
        value={selecionadaId ?? ''}
        disabled={disabled}
        onChange={(e) => onSelect(e.target.value)}
        aria-label="Escolher assembleia em votação"
        className="h-9 w-full rounded-md border border-slate-300 bg-white px-2 text-xs font-semibold text-slate-800 shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-600 disabled:opacity-50 sm:w-auto sm:max-w-[380px]"
      >
        {deliberacoes.map((d) => (
          <option key={d.id} value={d.id}>
            {d.titulo}
          </option>
        ))}
      </select>
    </div>
  )
}
