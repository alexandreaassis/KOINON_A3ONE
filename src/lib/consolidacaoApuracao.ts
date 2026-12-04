import type { ApuracaoItemResult, LancamentoFisicoRecord } from '@/lib/api'
import { apurarEleicaoPorCargo } from '@/lib/eleicaoPorCargo'

/**
 * Consolidação DIGITAL + FÍSICO de um item de pauta — FONTE ÚNICA usada
 * TANTO pelo painel "Matérias Deliberadas" (/mesa/relatorios) QUANTO pelo
 * gerador do Relatório Consolidado (pdfRelatorioConsolidado.ts).
 *
 * Regras (v0.0.286+):
 * - favoraveis/contrarios/abstencoes do lançamento físico da mesa SOMAM com
 *   os votos digitais do item (cédulas da urna).
 * - votos POR CANDIDATO já vêm consolidados (digital + físico) no
 *   item.porCandidato do hook apuracao_boletim.js — NUNCA somar de novo.
 * - cédulas com opção vazia (cédula legada) não entram: o total é a soma
 *   dos votos apurados.
 */

/** Resultado consolidado de um item para exibição em painel/relatório. */
export interface ItemConsolidado {
  fav: number
  cont: number
  abst: number
  nulo: number
  branco: number
  /** fav + cont + abst + nulo + branco */
  total: number
  /** true quando o item é do modo eleição com candidatos e votos apurados. */
  ehEleicao: boolean
  /** Quadro por cargo (só quando ehEleicao) — mesma apuração da tela. */
  cargos: ReturnType<typeof apurarEleicaoPorCargo>
  /** Empate real na última vaga de algum cargo. */
  empateEleicao: boolean
  /** Total de candidatos eleitos em todos os cargos. */
  eleitosTotal: number
  /** Algum candidato recebeu voto (critério do badge "Eleição apurada"). */
  temVotosEleicao: boolean
  /** Cédulas anuladas pela mesa referentes a este item (migration 0064). */
  anuladas: number
}

/**
 * Consolida um item da apuração com o lançamento físico correspondente.
 * O mapa de lançamentos físicos é indexado pelo id do item
 * (lancamentosFisicos do mesmo critério de ApuracaoAoVivo/PDF).
 */
export function consolidarItemApuracao(
  item: ApuracaoItemResult,
  lancamentosFisicos: LancamentoFisicoRecord[] | undefined,
): ItemConsolidado {
  const fisico = (lancamentosFisicos || []).find((l) => l.item === item.id)

  const fav = (item.votos.favoravel || 0) + (fisico?.favoraveis || 0)
  const cont = (item.votos.contrario || 0) + (fisico?.contrarios || 0)
  const abst = (item.votos.abstencao || 0) + (fisico?.abstencoes || 0)
  const nulo = item.votos.nulo || 0
  const branco = item.votos.branco || 0
  // Cédulas anuladas (migration 0064) não somam em nenhuma opção — só entram
  // na conferência válidas + brancos + anuladas = depositadas (boletim).
  const anuladas = item.cedulasAnuladas || 0
  const total = fav + cont + abst + nulo + branco

  const candidatos = Array.isArray(item.candidatos_eleicao) ? item.candidatos_eleicao : []
  const ehEleicao = item.tipo_eleicao === 'eleicao' && candidatos.length > 0
  const totaisCandidatos = (Array.isArray(item.porCandidato) ? item.porCandidato : []).map(
    (p) => p.total || 0,
  )
  const cargos = ehEleicao ? apurarEleicaoPorCargo(candidatos, totaisCandidatos) : []
  const empateEleicao = cargos.some((c) => c.empate)
  const eleitosTotal = cargos.reduce((s, c) => s + c.eleitosCount, 0)
  const temVotosEleicao = totaisCandidatos.some((v) => v > 0)

  return {
    fav,
    cont,
    abst,
    nulo,
    branco,
    total,
    ehEleicao,
    cargos,
    empateEleicao,
    eleitosTotal,
    temVotosEleicao,
    anuladas,
  }
}
