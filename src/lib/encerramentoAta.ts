/**
 * v0.0.402 — Reordenação do ENCERRAMENTO REGISTRAL da ata (linha de LOCAL E
 * DATA + fórmula "Nada mais havendo...") em relação à narrativa por sessão
 * (art. 1.353 do Código Civil).
 *
 * Problema corrigido (recorte do usuário, v0.0.397–401): a narrativa por
 * sessão é anexada ao FIM do conteudo_html salvo — DEPOIS da linha de
 * local/data — e as vias que renderizam o conteudo_html bruto exibiam
 * "Londrina-PR, 16 de outubro de 2026." ANTES da seção de votação, longe das
 * assinaturas. Duas causas:
 *   1. o preview da página /mesa/ata NÃO passava pelo separador (só PDF e
 *      impressão passavam na v0.0.401);
 *   2. a REGEX_DATA_FIM exigia mês com inicial MAIÚSCULA ("Outubro") e nunca
 *      reconhecia a data gravada em minúsculas ("16 de outubro de 2026").
 *
 * separarPartesCorpoAta devolve o corpo em três partes para que TODAS as vias
 * (preview, impressão e PDF) posicionem na mesma ordem:
 *   corpo → narrativa por sessão → [bloco de auditoria] → encerramento → assinaturas,
 * com o local/data imediatamente antes das linhas de assinatura, sem nada
 * entre eles e sem parágrafo vazio órfão sobrando.
 *
 * A função é somente leitura do HTML: não altera dados gravados na base.
 */

import { FUSO_BRASILIA } from '@/lib/dataHoraBrasilia'

export interface CorpoAtaPartes {
  /** Corpo da ata sem a narrativa e sem o bloco de encerramento. */
  corpo: string
  /** HTML da narrativa por sessão (inline salva no corpo ou passada como parâmetro). */
  narrativa: string
  /** HTML do bloco "Nada mais havendo..." + LOCAL E DATA ('' quando não detectado). */
  encerramento: string
}

/**
 * Fim de linha de data: "16 de outubro de 2026." (mês em QUALQUER caixa — a
 * mesa grava em minúsculas) ou lacunas "___ de ______ de 2026.".
 */
const REGEX_DATA_FIM =
  /(?:[_]{2,}|\d{1,2})(?:\s*d[eao]s?\s*(?:[_]{2,}|\d{1,2}|[A-Za-zÁ-ÿ][\wÀ-ÿ'-]*))?\s+d[eo]\s+(?:[_]{2,}|\d{4})\s*\.?$/

/** "Nada mais havendo..." / "E, nada mais tendo..." — fórmula de encerramento. */
const REGEX_NADA_MAIS = /^(?:e,?\s*)?nada mais (?:havendo|tendo|a constar)[^<]*$/i

/**
 * Número por extenso em minúsculas ("dezenove", "duas") para a leitura formal
 * da ata. Atende aos valores narrados no fechamento (1–20); acima disso,
 * devolve o dígito (a ata raramente passa disso neste parágrafo).
 */
const UNIDADES_EXTENSO = [
  'zero',
  'um',
  'dois',
  'três',
  'quatro',
  'cinco',
  'seis',
  'sete',
  'oito',
  'nove',
  'dez',
  'onze',
  'doze',
  'treze',
  'quatorze',
  'quinze',
  'dezesseis',
  'dezessete',
  'dezoito',
  'dezenove',
  'vinte',
]

const extensoMinusculas = (n: number): string =>
  n >= 0 && n <= 20 ? UNIDADES_EXTENSO[n] : String(n)

const escapeHtml = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const textoInterno = (html: string): string =>
  html
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()

/**
 * Remove parágrafos/divs VAZIOS pendurados no FIM do html (o parágrafo órfão
 * vazio que sobrava logo acima das linhas de assinatura). Vazio = só espaços,
 * &nbsp; ou <br>.
 */
const limparFimDoCorpo = (html: string): string => {
  let atual = html.replace(/(?:\s|&nbsp;)+$/gi, '')
  let anterior = ''
  while (atual !== anterior) {
    anterior = atual
    atual = atual
      .replace(/<(p|div)\b[^>]*>(?:(?:\s|&nbsp;|<br\s*\/?>)*)<\/\1>\s*$/i, '')
      .replace(/(?:\s|&nbsp;)+$/gi, '')
  }
  return atual
}

/**
 * Reconhece uma linha de LOCAL E DATA: curta, terminando com a data e
 * precedida de localidade com vírgula ("Londrina-PR," / "Lago Azul,") ou
 * apenas a data. Exige vírgula/prefixo curtíssimo para não arrastar
 * parágrafos narrativos que apenas terminam em data ("...realizada no dia
 * 16 de outubro de 2026.").
 */
const ehLinhaLocalData = (texto: string): boolean => {
  const t = texto.trim()
  if (!t || t.length > 120) return false
  const m = t.match(REGEX_DATA_FIM)
  if (!m || m.index === undefined) return false
  const antes = t.slice(0, m.index).trim()
  if (!antes) return true
  return antes.endsWith(',') || antes.split(/\s+/).length <= 3
}

/**
 * Extrai o bloco de encerramento (último <p>/<div> cujo TEXTO é a linha de
 * local/data, antecedido IMEDIATAMENTE de "Nada mais havendo..." quando
 * existir) e devolve o html restante SEM parágrafos vazios órfãos no fim.
 */
const extrairEncerramento = (html: string): { html: string; encerramento: string } => {
  const reBloco = /<(p|div)\b[^>]*>([\s\S]*?)<\/\1>/gi
  let m: RegExpExecArray | null
  let alvo: RegExpExecArray | null = null
  while ((m = reBloco.exec(html)) !== null) {
    if (ehLinhaLocalData(textoInterno(m[2]))) alvo = m
  }
  if (!alvo) return { html: limparFimDoCorpo(html), encerramento: '' }

  let inicio = alvo.index
  const reAntes = /<(p|div)\b[^>]*>([\s\S]*?)<\/\1>/gi
  let m2: RegExpExecArray | null
  while ((m2 = reAntes.exec(html)) !== null && m2.index < alvo.index) {
    const entre = html.slice(m2.index + m2[0].length, alvo.index)
    if (
      REGEX_NADA_MAIS.test(textoInterno(m2[2])) &&
      entre.replace(/<br\s*\/?>/gi, '').trim() === ''
    ) {
      inicio = m2.index
    }
  }
  const encerramento = html.slice(inicio, alvo.index + alvo[0].length)
  const restante = `${html.slice(0, inicio)}${html.slice(alvo.index + alvo[0].length)}`
  return { html: limparFimDoCorpo(restante), encerramento }
}

/**
 * Separa o conteudo_html da ata em corpo, narrativa e bloco de encerramento.
 * - narrativaHtml (parâmetro) tem precedência sobre a narrativa salva inline;
 *   a inline é removida do corpo em qualquer caso para nunca duplicar.
 * - A narrativa inline é detectada pelo h3 "Votações e presenças por sessão":
 *   o marcador data-narrativa-sessoes NÃO sobrevive ao sanitizeHtml.
 * - Quando nenhuma linha de local/data é reconhecida no corpo, procura TAMBÉM
 *   no fim da narrativa inline (caso raro do bloco salvo DEPOIS da narrativa).
 * - Quando nada é reconhecido, encerramento = '' e o corpo volta intacto
 *   (retrocompatível com atas antigas).
 */
export function separarPartesCorpoAta(
  conteudoHtml: string,
  narrativaHtml?: string,
): CorpoAtaPartes {
  let corpo = (conteudoHtml || '').trim()
  let narrativa = (narrativaHtml || '').trim()
  if (!corpo) return { corpo: '', narrativa, encerramento: '' }

  // 1) Narrativa por sessão salva inline no conteudo_html.
  let extraiuNarrativa = false
  const idxNarrativa = corpo.search(/<h3[^>]*>[^<]*vota[^<]*por sess/i)
  if (idxNarrativa >= 0) {
    if (!narrativa) narrativa = corpo.slice(idxNarrativa).trim()
    corpo = corpo.slice(0, idxNarrativa).trim()
    extraiuNarrativa = true
    // O corte pode arrastar parágrafos vazios pendurados no fim da narrativa.
    narrativa = limparFimDoCorpo(narrativa)
  }

  // 2) Bloco de encerramento no fim do corpo (caso normal: local/data após a
  //    lista de anexos, ANTES da narrativa).
  const resCorpo = extrairEncerramento(corpo)
  corpo = resCorpo.html
  let encerramento = resCorpo.encerramento

  // 3) Bloco salvo DEPOIS da narrativa inline: puxa o local/data de volta para
  //    junto das assinaturas (nunca o deixa dentro da seção de votação).
  if (!encerramento && extraiuNarrativa && narrativa) {
    const resNarr = extrairEncerramento(narrativa)
    narrativa = resNarr.html
    encerramento = resNarr.encerramento
  }

  return { corpo, narrativa, encerramento }
}

/**
 * Fatia 2b — FECHAMENTO REGISTRAL do MODO ENCERRAMENTO da ata (registro
 * atas_assembleia com tipo='encerramento', caso real orvq60ibgkilkbq).
 *
 * Cláusula FINAL do documento, concatena DEPOIS do rodapé de presenças da
 * narrativa e ANTES do local/data e das assinaturas (a chamada vive em
 * narrativaAtaSessoes.ts ~1177 — NÃO alterá-la). Narra, derivado SEMPRE do ISO
 * recebido (nunca data fixa em código):
 *   (a) coleta eletrônica encerrada na data/hora do encerramento da assembleia
 *       (encerramento_em da sessão de encerramento), formatada no fuso
 *       America/Sao_Paulo (FUSO_BRASILIA — correção de fuso é só de exibição);
 *   (b) a sessão de encerramento não teve votação presencial — serviu
 *       exclusivamente ao encerramento da coleta e à homologação do resultado;
 *   (c) os votos VÁLIDOS colhidos pela urna no intervalo, dentro do prazo —
 *       Fatia 3: a chamada passa o total de votos VÁLIDOS do intervalo
 *       (cédulas eletrônicas válidas + lançamento físico de recomposição da
 *       mesa), citado explicitamente ("os 19 (dezenove) votos válidos…");
 *       ausente/zero, o texto permanece neutro quanto à quantidade;
 *   (c2) as anulações da coleta com registro na trilha de auditoria encadeada
 *       (unidade 301 — cédula sem opção por falha de interface, voto
 *       recomposto pela mesa; unidade 1103 — alteração de voto pelo próprio
 *       condômino, com nova cédula válida). Derivadas dos dados passados pela
 *       chamada — quando a chamada não informa anulações, nada é narrado;
 *   (d) NENHUMA frase de continuidade, sessão futura ou prazo a abrir — é a
 *       última ata da assembleia.
 *
 * Somente leitura: não altera dados gravados. '' quando o ISO não chega (nada
 * de data vazia narrada).
 */
export interface AnulacaoIntervalo {
  /** Identificação da unidade, ex. "301" ou "1103". */
  unidade: string
  /** Recibo da cédula anulada, ex. "ZJAJUZN9". */
  recibo?: string
  /** Data da anulação por extenso, ex. "30 de novembro de 2026". */
  dataExtenso?: string
  /** Descrição formal do motivo, já no tom da ata. */
  descricao: string
}

export function montarFechamentoRegistralEncerramento(
  encerramentoAssembleiaIso?: string | null,
  totalVotosIntervalo?: number,
  anulacoes?: AnulacaoIntervalo[],
): string {
  if (!encerramentoAssembleiaIso) return ''
  const d = new Date(encerramentoAssembleiaIso)
  if (Number.isNaN(d.getTime())) return ''

  // Total de votos VÁLIDOS do período da coleta (Fatia 3): derivado dos dados
  // pela chamada — nunca fixado em código. Presente, o parágrafo (c) o cita
  // explicitamente; ausente, o texto permanece neutro quanto à quantidade.
  const paragrafoVotosIntervalo =
    totalVotosIntervalo !== undefined && totalVotosIntervalo > 0
      ? `<p>No período da coleta eletrônica foram colhidos ${totalVotosIntervalo} (${extensoMinusculas(totalVotosIntervalo)}) votos válidos, todos registrados dentro do prazo encerrado conforme acima.</p>`
      : `<p>Os votos colhidos pela urna eletrônica no intervalo entre a última sessão deliberativa e o encerramento da coleta são todos válidos e dentro do prazo.</p>`

  // (c2) Anulações do período, quando houver — sempre com menção ao registro
  // na trilha de auditoria encadeada. Sem anulações informadas, nada é narrado
  // (nunca "sem qualquer anulação": a ausência não é afirmada sem dados).
  //
  // v0.0.441 — GUARD do rótulo da unidade: documento registral NUNCA exibe
  // "unidade 0" nem o id interno da collection unidades ("UNIDADE_r5nt5c3n7abi3cw"
  // — hash gravado pela urna em cedulas.unidade_hash quando a resolução do
  // número falha no gerador). Rótulo ausente, zero, prefixado com UNIDADE_ ou
  // com cara de id do PocketBase (>= 10 chars alfanuméricos sem hífen, ex.
  // "r5nt5c3n7abi3cw") → o trecho "unidade X — " é OMITIDO e a anulação é
  // narrada só com data, motivo e recibo (fallback seguro; nunca dado corrompido).
  const rotuloUnidadeSeguro = (bruto: string): string => {
    const t = (bruto || '').trim()
    if (!t || t === '0' || /^unidade/i.test(t) || /^UNIDADE_/i.test(t)) return ''
    if (t.length >= 10 && /^[A-Za-z0-9]+$/.test(t)) return ''
    return t
  }
  const paragrafoAnulacoes =
    anulacoes && anulacoes.length > 0
      ? `<p>Registrou-se, ainda, ${anulacoes.length} (${extensoMinusculas(anulacoes.length)}) anulação(ões) de cédula(s) no período, devidamente registrada(s) na trilha de auditoria encadeada do sistema: ${anulacoes
          .map((a) => {
            const rotulo = rotuloUnidadeSeguro(a.unidade)
            return `${rotulo ? `unidade ${escapeHtml(rotulo)} — ` : ''}${
              a.dataExtenso ? `em ${escapeHtml(a.dataExtenso)}, ` : ''
            }${escapeHtml(a.descricao)}${a.recibo ? ` (recibo ${escapeHtml(a.recibo)})` : ''}`
          })
          .join('; ')}.</p>`
      : ''

  const dataExtenso = d.toLocaleDateString('pt-BR', {
    timeZone: FUSO_BRASILIA,
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  })
  const hora = d
    .toLocaleTimeString('pt-BR', { timeZone: FUSO_BRASILIA, hour: '2-digit', minute: '2-digit' })
    .replace(':', 'h')

  return (
    `<h4>Do encerramento da assembleia e da homologação do resultado</h4>` +
    `<p>A coleta eletrônica de votos foi encerrada em ${dataExtenso}, às ${hora}, horário de Brasília, no prazo estabelecido no edital de convocação.</p>` +
    `<p>A sessão de encerramento não teve votação presencial — reuniu-se a mesa diretora exclusivamente para o encerramento da coleta eletrônica e a homologação do resultado da votação.</p>` +
    paragrafoVotosIntervalo +
    paragrafoAnulacoes
  )
}
