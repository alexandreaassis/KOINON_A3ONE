/**
 * Helpers compartilhados de eleição por cargo (frontend).
 * Espelham a regra server-side de apuracao_boletim.js / ata_assembleia.js:
 * uma escolha por cargo, cédula por cargo, percentual de candidato medido
 * sobre o TOTAL de votos válidos do item (nunca por vaga/cargo).
 */
import type { CandidatoEleicao } from '@/lib/api'

/** Chave de agrupamento de cargo (trim; vazio vira rótulo padrão). */
export function chaveCargo(candidato: CandidatoEleicao | undefined): string {
  return (candidato?.cargo || '').trim() || 'Sem cargo definido'
}

/** Grupa índices dos candidatos por cargo, preservando a ordem de cadastro. */
export function agruparCandidatosPorCargo(candidatos: CandidatoEleicao[]): Map<string, number[]> {
  const porCargo = new Map<string, number[]>()
  candidatos.forEach((c, i) => {
    const cargo = chaveCargo(c)
    const lista = porCargo.get(cargo) || []
    lista.push(i)
    porCargo.set(cargo, lista)
  })
  return porCargo
}

/**
 * Formata percentual com 2 decimais pt-BR (vírgula): 12/17 = '70,59%'.
 * Regra permanente do Koinon — nunca Math.round inteiro.
 */
export function formatarPercentualPtBr(numerador: number, denominador: number): string {
  if (!denominador || denominador <= 0) return '0,00%'
  const pct = (numerador / denominador) * 100
  return (
    pct.toLocaleString('pt-BR', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }) + '%'
  )
}
