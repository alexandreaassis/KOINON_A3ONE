/**
 * FATIA 3 — APURAÇÃO FINAL CONSOLIDADA do MODO ENCERRAMENTO da ata (registro
 * atas_assembleia com tipo='encerramento', caso real orvq60ibgkilkbq).
 *
 * Bloco "Da apuração final consolidada do resultado": para cada item
 * deliberativo da pauta, o total SOMANDO TODAS as fontes — votos presenciais
 * das sessões deliberativas (lançamentos físicos da mesa + cédulas da urna
 * colhidas dentro das janelas de sessão) + votos da urna eletrônica no
 * intervalo da coleta (16/11 → 15/12/2026 no caso real). Caso real:
 *   - Item 1 (Convenção, quórum 2/3): 17 favoráveis da Sessão 1 (físico)
 *     + 18 votos do intervalo = 35 favoráveis — SEM declaração automática de
 *     aprovação (quórum qualificado nunca recebe declaração, mesma regra da
 *     narrativa por sessão);
 *   - Item 2 (Manutenção emergencial, maioria simples): aprovado na Sessão 1 —
 *     a consolidação mantém a declaração de aprovação, com a sessão derivada
 *     dos dados (bucket de sessão com favoráveis > 0).
 *
 * Os TOTAIS são derivados dos dados passados pela chamada (narrativaAtaSessoes
 * agrega a partir dos MESMOS buckets/contagens que já alimentam a narrativa —
 * nada é recalculado por fora, nada é fixo em código). O HASH DE INTEGRIDADE
 * da urna (hash raiz / última cédula, o mesmo do boletim) fecha o bloco.
 *
 * Renderização apenas: não altera cédulas, presenças, sessões nem a base.
 */

export interface ContagemOpcoes {
  favoraveis: number
  contrarios: number
  abstencoes: number
  nulos?: number
  brancos?: number
}

/** Uma linha da apuração final consolidada (um item deliberativo da pauta). */
export interface ApuracaoFinalItemEntrada {
  id: string
  ordem?: number
  titulo?: string
  /** Quórum de aprovação do item (quorum_aplicavel), ex. "2/3 dos proprietários". */
  quorum?: string
  /** Votos pela urna eletrônica DURANTE as sessões deliberativas. */
  urnaSessao: ContagemOpcoes
  /** Votos presenciais lançados pela mesa diretora (lançamentos físicos). */
  fisico: ContagemOpcoes
  /** Votos pela urna eletrônica NO INTERVALO da coleta eletrônica. */
  intervalo: ContagemOpcoes
  /** Números das sessões deliberativas com votos favoráveis > 0 no item. */
  sessoesComFavoraveis: number[]
}

export interface DadosApuracaoFinalEncerramento {
  itens: ApuracaoFinalItemEntrada[]
  /**
   * Hash de integridade da urna (hash raiz / última cédula — o mesmo hash
   * exibido pelo boletim). Opcional: sem ele o parágrafo de integridade sai.
   */
  hashUrna?: string | null
}

/** Mesma família do PREFIXO_ITEM_RE de narrativaAtaSessoes.ts. */
const PREFIXO_ITEM_RE = /^item\s*\d+\s*(?:º|ª|o|°)?\s*(?:·|[-–—:./])\s*/i
const PONTUACAO_FINAL_RE = /[;:.,\s]+$/

const escapeHtml = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** Rótulo do item, sem antepor "Item N" quando o título já traz (regra da ata). */
const rotuloItem = (it: ApuracaoFinalItemEntrada): string => {
  const ordem = it.ordem !== undefined ? `${it.ordem}` : ''
  const titulo = (it.titulo || '').trim().replace(PONTUACAO_FINAL_RE, '')
  if (titulo && PREFIXO_ITEM_RE.test(titulo)) return titulo
  return `Item ${ordem}${titulo ? ` — ${titulo}` : ''}`.trim()
}

/** true quando o quórum do item é maioria simples (sem acento/case). */
const ehQuorumMaioriaSimples = (quorum?: string | null): boolean =>
  (quorum || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .includes('maioria simples')

const totalDe = (c: ContagemOpcoes): number =>
  (c.favoraveis || 0) +
  (c.contrarios || 0) +
  (c.abstencoes || 0) +
  (c.nulos || 0) +
  (c.brancos || 0)

/** "18 favorável(is), 0 contrário(s)..." — só as opções com votos (padrão da ata). */
const listaOpcoes = (c: ContagemOpcoes): string => {
  const partes: string[] = []
  if (c.favoraveis) partes.push(`${c.favoraveis} favorável(is)`)
  if (c.contrarios) partes.push(`${c.contrarios} contrário(s)`)
  if (c.abstencoes) partes.push(`${c.abstencoes} abstenção(ões)`)
  if (c.nulos) partes.push(`${c.nulos} nulo(s)`)
  if (c.brancos) partes.push(`${c.brancos} branco(s)`)
  return partes.length ? partes.join(', ') : 'sem votos válidos'
}

/**
 * Monta o HTML do bloco "Da apuração final consolidada do resultado".
 * Retorna '' quando não há itens deliberativos (nada de bloco vazio).
 */
export function montarApuracaoFinalConsolidada(dados: DadosApuracaoFinalEncerramento): string {
  const itens = (dados?.itens || []).filter(Boolean)
  if (!itens.length) return ''

  const linhas = itens.map((it) => {
    const totalFisico = totalDe(it.fisico)
    const totalUrnaSessao = totalDe(it.urnaSessao)
    const totalIntervalo = totalDe(it.intervalo)
    const total = totalFisico + totalUrnaSessao + totalIntervalo

    const trechos: string[] = []
    if (totalFisico > 0) {
      trechos.push(
        `${totalFisico} voto(s) presencial(is) lançado(s) pela mesa diretora nas sessões deliberativas (${listaOpcoes(it.fisico)})`,
      )
    }
    if (totalUrnaSessao > 0) {
      trechos.push(
        `${totalUrnaSessao} voto(s) pela urna eletrônica durante as sessões deliberativas (${listaOpcoes(it.urnaSessao)})`,
      )
    }
    if (totalIntervalo > 0) {
      trechos.push(
        `${totalIntervalo} voto(s) pela urna eletrônica no intervalo da coleta eletrônica (${listaOpcoes(it.intervalo)})`,
      )
    }
    const corpo = trechos.length ? `sendo ${trechos.join(' e ')}` : 'nenhum voto registrado'

    // Quórum de aprovação do item, narrado (nunca aprovação automática para
    // quórum qualificado — mesma regra da narrativa por sessão).
    const quorum = it.quorum ? ` Quórum de aprovação: ${escapeHtml(it.quorum.trim())}.` : ''

    // Declaração de aprovação: SÓ maioria simples com favoráveis > 0. A sessão
    // vem dos dados (sessões com favoráveis no item): uma → "na Sessão N";
    // várias → "nas sessões deliberativas"; nenhuma → sem citação de sessão.
    const ehMaioriaSimples = ehQuorumMaioriaSimples(it.quorum)
    const favoraveisTotal =
      (it.fisico.favoraveis || 0) + (it.urnaSessao.favoraveis || 0) + (it.intervalo.favoraveis || 0)
    let declaracao = ''
    if (ehMaioriaSimples && favoraveisTotal > 0) {
      if (it.sessoesComFavoraveis.length === 1) {
        declaracao = ` <strong>Aprovado por maioria simples na Sessão ${it.sessoesComFavoraveis[0]}.</strong>`
      } else if (it.sessoesComFavoraveis.length > 1) {
        declaracao = ` <strong>Aprovado por maioria simples nas sessões deliberativas.</strong>`
      } else {
        declaracao = ` <strong>Aprovado por maioria simples.</strong>`
      }
    }

    return `<li><strong>${escapeHtml(rotuloItem(it))}</strong>: ${total} voto(s) no total, ${corpo}.${quorum}${declaracao}</li>`
  })

  const hash = (dados.hashUrna || '').trim()
  const paragrafoHash = hash
    ? `<p>A integridade da urna eletrônica é certificada pelo hash de integridade (SHA-256) do último voto apurado (hash raiz da urna), encadeado a todas as cédulas da coleta: <strong>${escapeHtml(hash)}</strong>.</p>`
    : ''

  return (
    `<h4>Da apuração final consolidada do resultado</h4>` +
    `<p>Encerrada a coleta eletrônica de votos, a mesa diretora apurou e consolidou o resultado de cada item da pauta, somando os votos presenciais colhidos nas sessões deliberativas e os votos colhidos pela urna eletrônica no intervalo da coleta:</p>` +
    `<ul>${linhas.join('')}</ul>` +
    paragrafoHash
  )
}
