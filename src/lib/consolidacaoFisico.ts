import type { ApuracaoItemResult } from './api'
import type { LancamentoFisicoRecord } from './api'
import { normalizarVotosPorCandidato } from './api'

/**
 * Consolidação dos votos FÍSICOS (papel) por item — espelha a função
 * somarLancamentoFisicoCandidatos do hook apuracao_boletim.js. Com a migration
 * 0065 existem N lançamentos modo='individual' (favoraveis/contrarios/
 * abstencoes = 0, voto em opcao/candidato_indice, sem votos_por_candidato)
 * além dos modo='totais' — por isso "find" no primeiro lançamento zerava o
 * Físico (papel) do boletim e deslocava o voto individual para "Digital".
 *
 * Regra: total físico = somatório de TODOS os lançamentos do item.
 *  - individual + candidato:<índice> → incrementa porCandidato[idx];
 *  - individual + opção regular      → incrementa a respectiva opção;
 *  - modo='totais'                   → favoraveis/contrarios/abstencoes e
 *                                       votos_por_candidato diretos.
 */
export interface FisicoConsolidadoItem {
  favoraveis: number
  contrarios: number
  abstencoes: number
  /** por índice de candidatos_eleicao */
  porCandidato: number[]
  /** cédulas físicas depositadas (todas as opções somadas) */
  total: number
}

export function consolidarFisicoDoItem(
  item: Pick<ApuracaoItemResult, 'id'>,
  lancamentos: LancamentoFisicoRecord[],
): FisicoConsolidadoItem {
  const res: FisicoConsolidadoItem = {
    favoraveis: 0,
    contrarios: 0,
    abstencoes: 0,
    porCandidato: [],
    total: 0,
  }

  for (const l of lancamentos || []) {
    if (l.item !== item.id) continue
    const individual = (l.modo || 'totais') === 'individual'
    if (individual) {
      const opcao = typeof l.opcao === 'string' ? l.opcao : ''
      if (opcao === 'candidato') {
        const idx = Math.max(0, Math.round(Number(l.candidato_indice ?? 0)))
        res.porCandidato[idx] = (res.porCandidato[idx] || 0) + 1
        res.total += 1
      } else if (opcao === 'favoravel') {
        res.favoraveis += 1
        res.total += 1
      } else if (opcao === 'contrario') {
        res.contrarios += 1
        res.total += 1
      } else if (opcao === 'abstencao') {
        res.abstencoes += 1
        res.total += 1
      }
    } else {
      res.favoraveis += l.favoraveis || 0
      res.contrarios += l.contrarios || 0
      res.abstencoes += l.abstencoes || 0
      res.total += (l.favoraveis || 0) + (l.contrarios || 0) + (l.abstencoes || 0)
      const porCand = normalizarVotosPorCandidato(l.votos_por_candidato)
      porCand.forEach((v, i) => {
        res.porCandidato[i] = (res.porCandidato[i] || 0) + v
      })
    }
  }

  return res
}

/**
 * Votos em branco FÍSICOS: cédulas físicas que não correspondem a nenhum
 * lançamento individual — no caso do caso de teste real, cédulas de papel
 * depositadas sem voto (opcao='').
 */
export function totalFisicoEsperadoDoItem(
  item: Pick<ApuracaoItemResult, 'id'>,
  lancamentos: LancamentoFisicoRecord[],
): number {
  return consolidarFisicoDoItem(item, lancamentos).total
}
