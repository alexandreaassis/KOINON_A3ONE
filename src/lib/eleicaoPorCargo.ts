import type { CandidatoEleicao } from '@/lib/api'

/**
 * Eleição multipartidária por cargo (vagas por cargo).
 *
 * Cada candidato de `candidatos_eleicao` pode carregar `vagas` (quantidade de
 * cadeiras do SEU cargo). Candidatos antigos sem `vagas` contam como 1 vaga.
 * Cargos diferentes NUNCA competem entre si: a apuração agrupa por cargo e, em
 * cada cargo, os N mais votados (N = vagas) recebem o selo "Eleito". Empate
 * REAL (mesma votação disputando a ÚLTIMA vaga do cargo) fica sinalizado para
 * decisão da mesa; empate acima do limite da vaga não impede a eleição.
 *
 * O índice usado em todo o módulo é a POSIÇÃO do candidato no array
 * candidatos_eleicao — mesmo índice gravado nas cédulas como
 * `candidato:<índice>` (migration 0061). Nunca reordenar o array do item sem
 * considerar as cédulas já registradas.
 */

export interface SituacaoCandidato {
  /** Posição do candidato no array candidatos_eleicao (índice das cédulas). */
  indice: number
  nome: string
  cargo: string
  vagas: number
  total: number
  /** true quando o candidato foi eleito dentro das vagas do seu cargo. */
  eleito: boolean
  /**
   * true quando o candidato está na contenda da ÚLTIMA vaga do cargo com a
   * mesma votação de outro candidato (empate real — decisão da mesa).
   */
  empate: boolean
}

export interface ResultadoCargo {
  cargo: string
  vagas: number
  totalVotos: number
  situacoes: SituacaoCandidato[]
  /** Quantos candidatos do cargo ficaram eleitos. */
  eleitosCount: number
  /** true quando há empate na disputa da última vaga. */
  empate: boolean
  /** Nota textual para a mesa (usada na apuração e na ata). */
  nota: string
}

const NOTA_EMPATE =
  'Há empate na disputa da última vaga do cargo. A mesa diretora deve decidir o desempate conforme o regimento.'

const NOTA_EMPATE_VAGAS_INSUFICIENTES =
  'O número de candidatos empatados excede as vagas do cargo. A mesa diretora deve decidir o desempate conforme o regimento.'

/** Vagas declaradas do cargo do candidato (ausente = 1; inválido = 1). */
export function vagasDoCandidato(candidato: CandidatoEleicao | undefined): number {
  const bruto = (candidato as { vagas?: unknown } | undefined)?.vagas
  const n = typeof bruto === 'number' ? Math.round(bruto) : parseInt(String(bruto ?? ''), 10)
  return Number.isFinite(n) && n >= 1 ? n : 1
}

/**
 * Apura a eleição por cargo a partir dos totais por candidato
 * (índice = posição no array candidatos_eleicao).
 *
 * @param candidatos array normalizado (normalizarCandidatosEleicao)
 * @param totais    contagem por índice do candidato
 */
export function apurarEleicaoPorCargo(
  candidatos: CandidatoEleicao[],
  totais: number[],
): ResultadoCargo[] {
  // Agrupa índices por cargo (normalização: trim + case/acentos preservados
  // como digitados; agrupamento exato por texto, padrão do cadastro da mesa).
  const porCargo = new Map<string, number[]>()
  candidatos.forEach((c, i) => {
    const cargo = (c.cargo || '').trim() || 'Sem cargo definido'
    const lista = porCargo.get(cargo) || []
    lista.push(i)
    porCargo.set(cargo, lista)
  })

  const resultado: ResultadoCargo[] = []
  for (const [cargo, indices] of porCargo) {
    const vagas = Math.max(1, ...indices.map((i) => vagasDoCandidato(candidatos[i])))
    const votosCargo = indices.map((i) => Math.max(0, Math.round(totais[i] || 0)))
    const totalVotos = votosCargo.reduce((s, v) => s + v, 0)

    // Ranking por votos; desempate estável pela ordem de cadastro (índice).
    const ordenados = indices
      .map((indiceOrdenado, pos) => ({ indiceOrdenado, votos: votosCargo[pos] }))
      .sort((a, b) => b.votos - a.votos || a.indiceOrdenado - b.indiceOrdenado)

    const eleitos = new Set<number>()
    const empatados = new Set<number>()
    let empate = false

    const limite = Math.min(vagas, ordenados.length)
    for (let pos = 0; pos < limite; pos++) {
      // Candidato sem voto nenhum não é eleito (cargo sem votação real).
      if (ordenados[pos].votos > 0) eleitos.add(ordenados[pos].indiceOrdenado)
    }

    // Empate real: o colocado no LIMITE das vagas tem a mesma votação de quem
    // ficou fora (a última vaga está em disputa). Também cobre o caso de
    // candidatos empatados excederem as vagas disponíveis.
    const fora = ordenados.slice(limite)
    const ultimoEleito = ordenados[limite - 1]
    if (
      fora.length > 0 &&
      ultimoEleito &&
      ultimoEleito.votos > 0 &&
      fora[0].votos === ultimoEleito.votos
    ) {
      empate = true
      empatados.add(ultimoEleito.indiceOrdenado)
      for (const f of fora) {
        if (f.votos === ultimoEleito.votos) empatados.add(f.indiceOrdenado)
      }
    }

    const nota = empate ? NOTA_EMPATE : ''

    resultado.push({
      cargo,
      vagas,
      totalVotos,
      eleitosCount: eleitos.size,
      empate,
      nota,
      situacoes: indices.map((indiceCand, pos) => ({
        indice: indiceCand,
        nome: candidatos[indiceCand].nome,
        cargo,
        vagas,
        total: votosCargo[pos],
        eleito: eleitos.has(indiceCand),
        empate: empatados.has(indiceCand),
      })),
    })
  }
  return resultado
}

/** Notas de empate (para alertas e atas). */
export const NOTAS_EMPATE_ELEICAO = {
  empate: NOTA_EMPATE,
  vagasInsuficientes: NOTA_EMPATE_VAGAS_INSUFICIENTES,
}

/**
 * Síntese textual da eleição por cargo — usada na ata
 * (o hook ata_assembleia.js replica esta lógica server-side).
 */
export function resumirEleicaoPorCargo(candidatos: CandidatoEleicao[], totais: number[]): string {
  const cargos = apurarEleicaoPorCargo(candidatos, totais)
  if (cargos.length === 0) return ''
  return cargos
    .map((c) => {
      const linhaCandidatos = c.situacoes
        .map(
          (s) =>
            `- ${s.nome}: ${s.total} voto(s) — ${
              s.empate ? 'EMPATE — decisão da mesa' : s.eleito ? 'ELEITO' : 'Não eleito'
            }`,
        )
        .join('\n')
      return (
        `Cargo: ${c.cargo} (${c.vagas} vaga(s))\n${linhaCandidatos}\n` +
        `Eleitos no cargo: ${c.eleitosCount} de ${c.vagas}` +
        (c.empate ? ` | ${NOTA_EMPATE}` : '')
      )
    })
    .join('\n')
}
