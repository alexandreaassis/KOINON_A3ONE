/**
 * v0.0.399 — Reordenação do ENCERRAMENTO REGISTRAL da ata (linha de LOCAL E
 * DATA + fórmula "Nada mais havendo...") em relação à narrativa por sessão
 * (art. 1.353 do Código Civil).
 *
 * Problema corrigido (recorte do usuário, v0.0.397/398): a narrativa por
 * sessão é anexada ao FIM do conteudo_html salvo — DEPOIS da linha de
 * local/data — e a via impressa (/mesa/ata/imprimir/:id) renderiza o
 * conteudo_html bruto, exibindo "Londrina-PR, 16 de outubro de 2026." ANTES
 * da seção de votação, longe das assinaturas. (O isolarBlocoEncerramentoAta
 * da v0.0.398 nunca foi chamado por nenhuma via e só reconhecia a data em
 * lacunas — nunca a data preenchida.)
 *
 * separarPartesCorpoAta devolve o corpo em três partes para que TODAS as vias
 * (impressão, pré-visualização e PDF) posicionem na mesma ordem:
 *   corpo → narrativa por sessão → [bloco de auditoria] → encerramento → assinaturas,
 * com o local/data imediatamente antes das linhas de assinatura, sem nada
 * entre eles.
 *
 * A função é somente leitura do HTML: não altera dados gravados na base.
 */

export interface CorpoAtaPartes {
  /** Corpo da ata sem a narrativa e sem o bloco de encerramento. */
  corpo: string
  /** HTML da narrativa por sessão (inline salva no corpo ou passada como parâmetro). */
  narrativa: string
  /** HTML do bloco "Nada mais havendo..." + LOCAL E DATA ('' quando não detectado). */
  encerramento: string
}

/** Fim de linha de data: "16 de outubro de 2026." ou lacunas "___ de ______ de 2026.". */
const REGEX_DATA_FIM =
  /(?:[_]{2,}|\d{1,2})(?:\s*d[eao]s?\s*(?:[_]{2,}|\d{1,2}|[A-ZÁÂÃÀÉÊÍÓÔÕÚÇ][\wÀ-ÿ'-]*))?\s+d[eo]\s+(?:[_]{2,}|\d{4})\s*\.?$/

/** "Nada mais havendo..." / "E, nada mais tendo..." — fórmula de encerramento. */
const REGEX_NADA_MAIS = /^(?:e,?\s*)?nada mais (?:havendo|tendo|a constar)[^<]*$/i

const textoInterno = (html: string): string =>
  html
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()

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
 * Separa o conteudo_html da ata em corpo, narrativa e bloco de encerramento.
 * - narrativaHtml (parâmetro) tem precedência sobre a narrativa salva inline;
 *   a inline é removida do corpo em qualquer caso para nunca duplicar.
 * - A narrativa inline é detectada pelo h3 "Votações e presenças por sessão":
 *   o marcador data-narrativa-sessoes NÃO sobrevive ao sanitizeHtml.
 * - Quando nenhuma linha de local/data é reconhecida, encerramento = '' e o
 *   corpo volta intacto (retrocompatível com atas antigas).
 */
export function separarPartesCorpoAta(
  conteudoHtml: string,
  narrativaHtml?: string,
): CorpoAtaPartes {
  let corpo = (conteudoHtml || '').trim()
  let narrativa = (narrativaHtml || '').trim()
  if (!corpo) return { corpo: '', narrativa, encerramento: '' }

  // 1) Narrativa por sessão salva inline no conteudo_html.
  const idxNarrativa = corpo.search(/<h3[^>]*>[^<]*vota[^<]*por sess/i)
  if (idxNarrativa >= 0) {
    if (!narrativa) narrativa = corpo.slice(idxNarrativa).trim()
    corpo = corpo.slice(0, idxNarrativa).trim()
  }

  // 2) Bloco de encerramento: último <p>/<div> cujo TEXTO é a linha de
  //    local/data, antecedido IMEDIATAMENTE de "Nada mais havendo..." quando
  //    existir (só separado por espaços/quebras).
  let encerramento = ''
  const reBloco = /<(p|div)\b[^>]*>([\s\S]*?)<\/\1>/gi
  let m: RegExpExecArray | null
  let alvo: RegExpExecArray | null = null
  while ((m = reBloco.exec(corpo)) !== null) {
    if (ehLinhaLocalData(textoInterno(m[2]))) alvo = m
  }
  if (alvo) {
    let inicio = alvo.index
    const reAntes = /<(p|div)\b[^>]*>([\s\S]*?)<\/\1>/gi
    let m2: RegExpExecArray | null
    while ((m2 = reAntes.exec(corpo)) !== null && m2.index < alvo.index) {
      const entre = corpo.slice(m2.index + m2[0].length, alvo.index)
      if (
        REGEX_NADA_MAIS.test(textoInterno(m2[2])) &&
        entre.replace(/<br\s*\/?>/gi, '').trim() === ''
      ) {
        inicio = m2.index
      }
    }
    encerramento = corpo.slice(inicio, alvo.index + alvo[0].length)
    corpo = `${corpo.slice(0, inicio)}${corpo.slice(alvo.index + alvo[0].length)}`.trim()
  }

  return { corpo, narrativa, encerramento }
}
