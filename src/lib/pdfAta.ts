/**
 * Utilitário de Geração e Impressão de PDF para a Ata de Assembleia Geral (Fase 2)
 * Formato institucional A4 com cabeçalho do condomínio, texto solene justificado,
 * selo de integridade criptográfica SHA-256 da ata e da urna, e assinaturas da mesa diretora.
 */

import { type FormatoAssinatura } from '@/lib/api'
import { separarPartesCorpoAta } from '@/lib/encerramentoAta'

/** Regex de local/data no fim do corpo (ex.: "Lago Azul, ___ de ____________ de 2026."). */
const REGEX_LOCAL_DATA_FIM =
  /((?:[A-ZÁÂÃÉÊÍÓÔÕÚÇ][\wÀ-ÿ'’.-]*(?:\s+(?:d[aeo]s?|d[aeo]|e|dos?|das?|de|do|da|em|no|na|ao|à|À|—|-|,|;)?)*[\wÀ-ÿ'’.-]*)?\s*,?\s*_{2,}(?:\s*d[eao]s?\s*_{2,})+\s*d[eo]\s*\d{4}\s*\.?)/

/** Regex de "Nada mais havendo..." (fórmula de encerramento antes do local/data). */
const REGEX_NADA_MAIS =
  /^(\s*(?:nada mais havendo|nada mais tendo|nada mais a constar|e,? nada mais havendo|e,? nada mais tendo)[^<]*)$/i

/** Fecha a divisão de um wrapper por marcação, se a marcação existe nele. */
const fecharPorMarca = (html: string, tagFecho: string): string =>
  html.includes('data-bloco-encerramento') ? `${html}${tagFecho}` : html

/**
 * v0.0.398 — Isola o ENCERRAMENTO REGISTRAL do corpo da ata em divisão
 * própria e indivisível: fórmula "Nada mais havendo..." (quando existir) e a
 * linha de LOCAL E DATA ("Lago Azul, ___ de ____________ de 2026.") ficam no
 * fim do conteúdo, imediatamente antes das assinaturas da mesa, sem nenhum
 * elemento entre eles. Roda ANTES do sanitizeHtml (opera o HTML bruto do
 * editor, que nunca chega a innerHTML/dangerouslySetInnerHTML).
 *
 * Marcação: data-bloco-encerramento="1" no wrapper final. Se nenhuma linha
 * reconhecível é encontrada, o HTML volta intacto (retrocompatível).
 */
export function isolarBlocoEncerramentoAta(htmlCorpo: string): string {
  if (!htmlCorpo || !htmlCorpo.trim()) return htmlCorpo

  const MARCA = 'data-bloco-encerramento="1"'
  if (htmlCorpo.includes(MARCA)) return htmlCorpo // já isolado (não duplica)

  const tagAbre = `<div ${MARCA} style="margin-top: 20px;">`
  const tagFecho = '</div>'

  // 1) Linha de LOCAL E DATA: último <p>/<div> cujo TEXTO casa com o padrão.
  const reP = /<(p|div)\b[^>]*>([\s\S]*?)<\/\1>/gi
  let m: RegExpExecArray | null
  let alvo: RegExpExecArray | null = null
  while ((m = reP.exec(htmlCorpo)) !== null) {
    const texto = m[2]
      .replace(/<[^>]*>/g, '')
      .replace(/&nbsp;/g, ' ')
      .trim()
    if (texto && REGEX_LOCAL_DATA_FIM.test(texto)) alvo = m
  }
  if (!alvo) return htmlCorpo
  const fimAlvo = reP.lastIndex

  // 2) "Nada mais havendo...": <p>/<div> imediatamente anterior ao local/data.
  const reAntes = /<(p|div)\b[^>]*>([\s\S]*?)<\/\1>/gi
  reAntes.lastIndex = alvo.index
  reAntes.lastIndex -= (alvo[0].match(/^<[a-z]+/) || ['<p'])[0].length
  let nadaMais: RegExpExecArray | null = null
  let m2: RegExpExecArray | null
  while ((m2 = reAntes.exec(htmlCorpo)) !== null) {
    const texto = m2[2]
      .replace(/<[^>]*>/g, '')
      .replace(/&nbsp;/g, ' ')
      .trim()
    if (texto && REGEX_NADA_MAIS.test(texto)) {
      nadaMais = m2
      break
    }
  }
  const inicioBloco = nadaMais ? nadaMais.index : alvo.index

  // 3) Fecha wrappers abertos antes do bloco (evita HTML cruzado).
  const pilha: string[] = []
  let profundidade = 0
  const reTag = /<(\/?)([a-z][a-z0-9]*)\b[^>]*>/gi
  let m3: RegExpExecArray | null
  while ((m3 = reTag.exec(htmlCorpo)) !== null) {
    const fechamento = m3[1] === '/'
    const nome = m3[2].toLowerCase()
    if (fechamento) {
      if (m3.index >= inicioBloco) break
      profundidade--
    } else if (!/^(?:br|img|hr|input|meta|link)$/.test(nome)) {
      if (m3.index >= inicioBloco) break
      profundidade++
      pilha.push(nome)
    }
  }
  const filhos = pilha.slice(-3)
  const prefixoFechos = Array.from({ length: Math.max(0, -profundidade) }, () => '').join('')
  const fechosAbertura = filhos.map(() => tagFecho).join('')

  const antes = htmlCorpo.slice(0, inicioBloco)
  const bloco = htmlCorpo.slice(inicioBloco, fimAlvo)
  const depois = htmlCorpo.slice(fimAlvo)

  const antesFechado = fecharPorMarca(`${antes}${fechosAbertura}`, tagFecho)
  const depoisAberto = prefixoFechos ? `${tagAbre}${depois}${tagFecho}` : depois

  return `${antesFechado}${tagAbre}${bloco}${tagFecho}${depoisAberto}`
}

export interface DadosAtaPdf {
  nomeCondominio: string
  logoUrl?: string
  titulo: string
  subtitulo?: string
  conteudoHtml: string

  // Narrativa por sessão (art. 1.353): HTML pronto com votos por sessão,
  // votos do intervalo e presença de cada sessão. Ausente = nada impresso
  // (retrocompatível com atas antigas).
  narrativaSessoesHtml?: string

  // Cabeçalho editável (migration 0044): os três primeiros elementos do
  // cabeçalho. Ausente/vazio = retrocompatível com o padrão cravado em código.
  // cabecalhoCondominio e cabecalhoSubtitulo aceitam '' = linha omitida.
  cabecalhoTag?: string
  cabecalhoCondominio?: string
  cabecalhoSubtitulo?: string

  // Configuração de impressão do corpo, POR ATA (migration 0046):
  // alinhamento do texto e recuo da primeira linha de cada parágrafo.
  // Campo ausente/vazio = comportamento histórico (justificado + recuo),
  // preservando a impressão das atas antigas sem os campos novos.
  alinhamentoCorpo?: 'justificado' | 'esquerda'
  recuoParagrafo?: 'com' | 'sem'

  dataEmissao?: string
  status?: string
  hashAta?: string | null
  hashRaizUrna?: string | null
  dataPublicacao?: string | null

  // Fallback ou modo de assinatura
  viaAssinaturaManual?: boolean
  motivoFallbackManual?: string

  // Via destinada à assinatura eletrônica (ZapSign): omite o bloco
  // criptográfico e as caixas de publicação/homologação, usando nota enxuta
  // com o hash da urna (padrão espelhado da via manual).
  viaZapsign?: boolean

  /**
   * Protocolo "Impressão limpa (sem assinatura eletrônica)": omitir TODO bloco
   * de assinatura eletrônica (ICP-Brasil/MP 2.200-2, notas de hash, ZapSign),
   * mantendo linhas em branco para assinatura com caneta. false/ausente = via padrão intacta.
   */
  impressaoLimpa?: boolean

  // Presidente da Mesa
  presidenteNome: string
  presidenteCpf?: string
  presidenteFormato?: FormatoAssinatura
  presidenteAssinaturaVisual?: string
  presidenteAssinaturaTexto?: string
  presidenteAssinadoEm?: string | null
  presidenteHash?: string | null

  // Secretário(a) da Mesa
  secretarioNome: string
  secretarioCpf?: string
  secretarioFormato?: FormatoAssinatura
  secretarioAssinaturaVisual?: string
  secretarioAssinaturaTexto?: string
  secretarioAssinadoEm?: string | null
  secretarioHash?: string | null
}

// Formatar hash em blocos de 8 caracteres para quebra limpa
function formatarHashBlocosAta(h?: string | null): string {
  if (!h) return ''
  const limpo = h.trim()
  if (limpo.length !== 64) return limpo
  const blocos: string[] = []
  for (let i = 0; i < limpo.length; i += 8) {
    blocos.push(limpo.substring(i, i + 8))
  }
  return blocos.join(' ')
}

function renderAssinaturaVisual(
  formato?: FormatoAssinatura,
  visual?: string,
  texto?: string,
): string {
  if (formato === 'desenho' && visual) {
    return `<div style="min-height: 75px; display: flex; align-items: flex-end; justify-content: center; margin-bottom: -1px;">
      <img src="${visual}" alt="Assinatura" style="max-height: 75px; max-width: 92%; object-fit: contain; object-position: bottom center;" />
    </div>`
  }
  if (formato === 'texto' && texto) {
    return `<div style="height: 69px; display: flex; align-items: flex-end; justify-content: center; margin-bottom: -1px;">
      <span style="font-family: 'Dancing Script', 'Great Vibes', cursive; font-size: 35pt; color: #002B5E; font-weight: bold; line-height: 1;">${texto}</span>
    </div>`
  }
  return `<div style="height: 24px;"></div>`
}

export function gerarHtmlDocumentoAta(dados: DadosAtaPdf): string {
  // Impressão limpa: nenhuma via eletrônica ativa, apenas linhas em branco
  const limpa = !!dados.impressaoLimpa
  const viaManualAtiva = !limpa && !!dados.viaAssinaturaManual
  const viaZapAtiva = !limpa && !!dados.viaZapsign

  // Formatar data/hora no padrão institucional com segundos
  const formatarDataAssinaturaAta = (dataIso?: string | null): string => {
    if (!dataIso) return ''
    try {
      const d = new Date(dataIso)
      if (isNaN(d.getTime())) return dataIso
      return d.toLocaleString('pt-BR', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      })
    } catch {
      return dataIso
    }
  }

  const dataHoje =
    dados.dataEmissao ||
    new Date().toLocaleDateString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    })

  const horaHoje = new Date().toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
  })

  const statusLabel =
    dados.status === 'publicada'
      ? 'PUBLICADA E HOMOLOGADA'
      : dados.status === 'assinada'
        ? 'ASSINADA PELA MESA'
        : 'MINUTA / RASCUNHO'

  const statusCor =
    dados.status === 'publicada' ? '#0284c7' : dados.status === 'assinada' ? '#059669' : '#d97706'

  // Cabeçalho editável: campo ausente/vazio = default histórico (retrocompatível);
  // cabecalhoCondominio e cabecalhoSubtitulo aceitam '' explicitamente = omitir a linha.
  const tagCabecalho =
    dados.cabecalhoTag === '' ? '' : dados.cabecalhoTag || 'Ata de Assembleia e Deliberativa'
  const nomeCabecalho =
    dados.cabecalhoCondominio === '' ? '' : dados.cabecalhoCondominio || dados.nomeCondominio
  const subtituloCabecalho =
    dados.cabecalhoSubtitulo === ''
      ? ''
      : dados.cabecalhoSubtitulo || 'Assembleia Geral de Condôminos'

  // Corpo do texto: configuração da ata em edição (migration 0046).
  // Ausente/vazio = default histórico: justificado com recuo em cada parágrafo.
  const alinhamentoCorpo =
    dados.alinhamentoCorpo === 'esquerda'
      ? 'left'
      : dados.alinhamentoCorpo === 'justificado' || !dados.alinhamentoCorpo
        ? 'justify'
        : 'left'
  const recuoAtivo = !dados.recuoParagrafo || dados.recuoParagrafo === 'com'

  // v0.0.401 — ENCERRAMENTO REGISTRAL: separa do fim do conteudo_html (a) a
  // narrativa por sessão salva inline e (b) o bloco local/data + "Nada mais
  // havendo...". Ordem registral da montagem: corpo → narrativa → quadro
  // criptográfico → LOCAL E DATA → assinaturas, sem NENHUM elemento entre o
  // local/data e as linhas de assinatura. Somente leitura do HTML: dados da
  // base não são alterados.
  const partesCorpo = separarPartesCorpoAta(dados.conteudoHtml, dados.narrativaSessoesHtml)
  const corpoAtaHtml = partesCorpo.corpo || '<p>Ata em elaboração pela mesa diretora.</p>'
  const narrativaBlocoHtml = partesCorpo.narrativa
    ? `<div class="text-body rendered-document-html narrativa-sessoes">${partesCorpo.narrativa}</div>`
    : ''
  // isolarBlocoEncerramentoAta (v0.0.398) mantém "Nada mais havendo..." + local/data
  // num wrapper indivisível (com marca data-bloco-encerramento); o wrapper
  // .bloco-encerramento-ata garante o mesmo para datas preenchidas.
  const blocoEncerramentoHtml = partesCorpo.encerramento
    ? `<div class="bloco-encerramento-ata">${isolarBlocoEncerramentoAta(partesCorpo.encerramento)}</div>`
    : ''

  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <title>Ata de Assembleia - ${dados.nomeCondominio}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Dancing+Script:wght@600;700&family=Great+Vibes&display=swap" rel="stylesheet" />
  <link href="https://fonts.googleapis.com/css2?family=Archivo:wght@400;500;600;700&display=swap" rel="stylesheet" />
  <!-- v0.0.253: famílias ofertadas no RichTextEditor (e cabeçalhos) agora carregadas
       na janela de impressão — sem isto o navegador cai no fallback silencioso
       (Garamond→serif) e o impresso sai com a fonte padrão.
       Aptos NÃO entra nesta carga: é fonte PROPRIETÁRIA da Microsoft (padrão do
       Office), local do sistema — referenciada por nome na pilha font-family,
       igual a Times New Roman e Arial. Sem Aptos instalada, cai em Archivo. -->
  <link href="https://fonts.googleapis.com/css2?family=Poppins:wght@400;500;600;700;800&family=Inter:wght@400;500;600;700&family=EB+Garamond:ital,wght@0,400;0,500;0,600;0,700;1,400&display=swap" rel="stylesheet" />
  <style>
    @page {
      size: A4 portrait;
      /* Margens oficiais do documento: 8,5mm topo / 15mm laterais / 15mm rodapé */
      margin: 8.5mm 15mm 15mm 15mm;
    }
    * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    body {
      margin: 0;
      padding: 0;
      font-family: "Aptos", "Aptos Display", "Archivo", "Segoe UI", "Georgia", "Cambria", "Times New Roman", serif;
      color: #002B5E;
      background: #ffffff;
      line-height: 1.6;
      font-size: 11pt;
    }
    .document-page {
      width: 100%;
      /* 210mm - 2 x 15mm laterais = 180mm de área útil ≈ 680px @96dpi */
      max-width: 680px;
      margin: 0 auto;
      padding: 0;
    }
    header {
      border-bottom: 2px solid #002B5E;
      padding-bottom: 12px;
      margin-bottom: 18px;
      font-family: 'Poppins', -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
    }
    .header-content {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
    }
    .logo-condo {
      height: 52px;
      max-width: 120px;
      object-fit: contain;
    }
    .header-text {
      text-align: center;
      flex: 1;
    }
    .header-tag {
      font-size: 8pt;
      font-weight: 700;
      letter-spacing: 1.5px;
      text-transform: uppercase;
      color: #0066FF;
      margin-bottom: 2px;
    }
    .condo-title {
      font-size: 15pt;
      font-weight: 800;
      text-transform: uppercase;
      margin: 0;
      color: #002B5E;
      letter-spacing: 0.5px;
    }
    .header-sub {
      font-size: 9pt;
      color: #5A6B82;
      margin: 2px 0 0 0;
      text-transform: uppercase;
      font-weight: 600;
    }
    .emission-badge {
      text-align: right;
      font-family: monospace;
      font-size: 8pt;
      color: #64748b;
      white-space: nowrap;
    }
    .doc-headline {
      text-align: center;
      margin: 14px 0 18px 0;
      padding: 10px 14px;
      background-color: #F3F7FC;
      border: 1px solid #E2E8F0;
      border-radius: 6px;
      font-family: 'Poppins', -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    }
    .doc-headline h2 {
      margin: 0;
      font-size: 13pt;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.8px;
      color: #002B5E;
    }
    .doc-headline p {
      margin: 4px 0 0 0;
      font-size: 9.5pt;
      color: #5A6B82;
      font-family: 'Poppins', -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      font-weight: 500;
    }
    .text-body {
      text-align: ${alinhamentoCorpo};
      margin-bottom: 16px;
      line-height: 1.65;
    }
    .rendered-document-html p {
      margin-top: 0;
      margin-bottom: 10px;
      text-indent: ${recuoAtivo ? '28px' : '0'};
    }
    .rendered-document-html h3 {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      font-size: 11pt;
      font-weight: 800;
      text-transform: uppercase;
      color: #0f172a;
      margin: 16px 0 6px 0;
      border-bottom: 1px solid #cbd5e1;
      padding-bottom: 3px;
      text-indent: 0;
    }
    .rendered-document-html h4 {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      font-size: 10pt;
      font-weight: 700;
      color: #1e293b;
      margin: 12px 0 4px 0;
      text-indent: 0;
    }
    .rendered-document-html ul, .rendered-document-html ol {
      margin: 6px 0 10px 24px !important;
      padding-left: 4px !important;
    }
    .rendered-document-html li {
      margin-bottom: 4px;
    }
    /* Listas multiníveis: formato gravado em <ol type=.../data-list-format=...>
       pelo editor (alfabética a,b,c / romana i,ii,iii / numeração 1,2,3),
       com subníveis aninhados em recuo — idêntico ao editor (main.css). */
    .rendered-document-html ol[type='a'],
    .rendered-document-html ol[data-list-format='lower-alpha'] {
      list-style-type: lower-alpha !important;
    }
    .rendered-document-html ol[type='A'],
    .rendered-document-html ol[data-list-format='upper-alpha'] {
      list-style-type: upper-alpha !important;
    }
    .rendered-document-html ol[type='i'],
    .rendered-document-html ol[data-list-format='lower-roman'] {
      list-style-type: lower-roman !important;
    }
    .rendered-document-html ol[type='I'],
    .rendered-document-html ol[data-list-format='upper-roman'] {
      list-style-type: upper-roman !important;
    }
    .rendered-document-html ol ol,
    .rendered-document-html ol ul,
    .rendered-document-html ul ol,
    .rendered-document-html ul ul {
      margin-top: 2px;
      margin-bottom: 2px;
    }
    .rendered-document-html ol ol {
      list-style-type: lower-alpha !important;
    }
    .rendered-document-html ol ol ol {
      list-style-type: lower-roman !important;
    }
    .rendered-document-html li > ol,
    .rendered-document-html li > ul {
      margin-left: 14px;
    }
    .rendered-document-html blockquote {
      border-left: 3px solid #cbd5e1;
      padding-left: 12px;
      margin: 8px 0;
      color: #475569;
      font-style: italic;
    }
    .crypto-box {
      margin-top: 28px;
      padding: 14px 18px;
      background: linear-gradient(135deg, #F3F7FC 0%, #FFFFFF 100%);
      border: 1.5px solid #0066FF;
      border-radius: 8px;
      font-family: 'Poppins', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      font-size: 8.5pt;
      color: #002B5E;
      line-height: 1.4;
      page-break-inside: avoid;
      box-shadow: 0 1px 3px rgba(0,0,0,0.04);
    }
    .crypto-box-title {
      font-weight: 700;
      color: #002B5E;
      margin-bottom: 8px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      border-bottom: 1px solid rgba(0, 102, 255, 0.2);
      padding-bottom: 6px;
      font-size: 9.5pt;
      text-transform: uppercase;
      letter-spacing: 0.5px;
    }
    /* v0.0.401 — Bloco de encerramento registral (local/data): wrapper
       indivisível colado às assinaturas — nada pode intercalar entre ele e a
       seção de assinaturas (quebra de página ENTRE os dois é aceitável). */
    .bloco-encerramento-ata {
      margin-top: 20px;
      page-break-inside: avoid;
    }
    .signatures-section {
      margin-top: 36px;
      page-break-inside: avoid;
      font-family: 'Poppins', -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    }
    .signatures-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 24px;
      text-align: center;
      margin-top: 10px;
    }
    .signature-card {
      display: inline-block;
      width: 100%;
    }
    .signature-line {
      width: 92%;
      max-width: 346px;
      border-top: 1.5px solid #002B5E;
      margin: 8px auto 6px auto;
    }    .signature-name {
      font-size: 10.5pt;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.5px;
      color: #002B5E;
      margin: 0;
      line-height: 1.2;
    }
    .signature-cpf {
      font-size: 9pt;
      color: #5A6B82;
      font-family: monospace;
      font-weight: 600;
      margin: 2px 0 0 0;
      line-height: 1.2;
    }
    .signature-role {
      font-size: 8.5pt;
      color: #5A6B82;
      font-weight: 500;
      margin: 2px 0 0 0;
      line-height: 1.2;
    }
    .signature-hash-stamp {
      margin-top: 6px;
      padding: 4px 6px;
      background: #F8FAFC;
      border: 1px solid #E2E8F0;
      border-radius: 4px;
      font-size: 7.5pt;
      color: #0066FF;
      font-family: monospace;
      word-break: break-all;
    }    .footer-note {
      margin-top: 28px;
      padding-top: 12px;
      border-top: 1px solid #E2E8F0;
      font-size: 8pt;
      color: #5A6B82;
      text-align: center;
      font-family: 'Poppins', -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      page-break-inside: avoid;
    }
    .seal-a3one {
      display: inline-block;
      margin-top: 8px;
      padding: 4px 12px;
      border: 1px solid #E2E8F0;
      border-radius: 999px;
      background-color: #F3F7FC;
      font-size: 7.5pt;
      color: #5A6B82;
      letter-spacing: 0.3px;
    }
    .seal-a3one strong {
      color: #002B5E;
    }
    .seal-a3one .brand-a3one {
      color: #0066FF;
      font-weight: 700;
    }
    @media print {
      body {
        margin: 0;
        background: #ffffff;
      }
      .no-print {
        display: none !important;
      }
    }
  </style>
</head>
<body>
  <div class="document-page">
    <header>
      <div class="header-content">
        ${
          dados.logoUrl
            ? `<img src="${dados.logoUrl}" alt="${dados.nomeCondominio}" class="logo-condo" />`
            : ''
        }
        <div class="header-text">
          ${tagCabecalho ? `<div class="header-tag">${tagCabecalho}</div>` : ''}
          ${nomeCabecalho ? `<h1 class="condo-title">${nomeCabecalho}</h1>` : ''}
          ${subtituloCabecalho ? `<p class="header-sub">${subtituloCabecalho}</p>` : ''}
        </div>
        <div class="emission-badge">
          <div><strong>Emissão:</strong> ${dataHoje}</div>
          <div>${horaHoje}</div>
          ${
            limpa
              ? ''
              : `<div style="margin-top: 3px; color: ${statusCor}; font-weight: bold;">${statusLabel}</div>`
          }
        </div>
      </div>
    </header>

    ${
      viaManualAtiva
        ? `
        <div style="margin: 12px 0 16px 0; padding: 10px 14px; background: #FFFBEB; border: 1.5px solid #F59E0B; border-radius: 6px; text-align: center; color: #92400E; font-family: 'Poppins', sans-serif;">
          <div style="font-weight: 700; font-size: 9.5pt; text-transform: uppercase; letter-spacing: 0.5px; margin-bottom: 2px;">
            ⚠️ VIA PARA ASSINATURA MANUAL (IMPRESSÃO)
          </div>
          <div style="font-size: 8pt; line-height: 1.35;">
            Este documento destina-se à coleta física de assinaturas a caneta pela Mesa Diretora. Não possui selo de certificação eletrônica externa neste exemplar impresso.
            ${dados.motivoFallbackManual ? `<br><span style="font-size: 7.5pt; color: #B45309;">(Motivo de contingência: ${dados.motivoFallbackManual})</span>` : ''}
          </div>
        </div>
        `
        : ''
    }

    <div class="doc-headline">
      <h2>${dados.titulo || 'ATA DA ASSEMBLEIA GERAL ORDINÁRIA/EXTRAORDINÁRIA'}</h2>
      ${dados.subtitulo ? `<p>${dados.subtitulo}</p>` : ''}
    </div>

    <!-- Corpo Solene da Ata (sem narrativa por sessão e sem bloco de encerramento) -->
    <div class="text-body rendered-document-html">
      ${corpoAtaHtml}
    </div>

    ${narrativaBlocoHtml}

    <!-- Bloco Criptográfico de Auditoria da Urna e da Ata (Omitido ou adaptado quando for via para assinatura manual; OMITIDO no modo impressão limpa) -->
    ${
      limpa
        ? ''
        : viaManualAtiva
          ? `
        <div style="margin-top: 24px; padding: 10px 14px; background: #F8FAFC; border: 1px dashed #94A3B8; border-radius: 6px; font-family: 'Poppins', sans-serif; font-size: 8pt; color: #475569;">
          <strong>Nota de Registro Cartorário/Manual:</strong>
          Via gerada para subscrição física de punho próprio pelos membros da mesa diretora designados abaixo. A integridade das cédulas digitais apuradas na urna eletrônica permanece resguardada no sistema com o hash:
          <span style="font-family: monospace; font-size: 7.5pt; color: #002B5E;">${dados.hashRaizUrna || 'Cédulas consolidadas no encerramento'}</span>.
        </div>
        `
          : viaZapAtiva
            ? `
        <div style="margin-top: 24px; padding: 10px 14px; background: #F8FAFC; border: 1px dashed #94A3B8; border-radius: 6px; font-family: 'Poppins', sans-serif; font-size: 8pt; color: #475569;">
          <strong>Nota de Assinatura Eletrônica (ZapSign):</strong>
          Via destinada à assinatura eletrônica via ZapSign; integridade da urna garantida pelo hash:
          <span style="font-family: monospace; font-size: 7.5pt; color: #002B5E;">${dados.hashRaizUrna || 'Cédulas consolidadas no encerramento'}</span>.
        </div>
        `
            : `
        <div class="crypto-box">
          <div class="crypto-box-title">
            <span style="display: flex; align-items: center; gap: 6px;">
              <span style="display: inline-block; width: 8px; height: 8px; border-radius: 50%; background: #0066FF;"></span>
              Certificação e Integridade Criptográfica (SHA-256)
            </span>
            <span style="font-size: 8pt; color: #0066FF; font-weight: 700; font-family: monospace;">KOINON</span>
          </div>

          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-bottom: 8px; font-size: 8.5pt;">
            <div style="background: rgba(255,255,255,0.85); padding: 6px 10px; border-radius: 4px; border: 1px solid #E2E8F0;">
              <span style="display: block; font-size: 7.5pt; font-weight: 700; text-transform: uppercase; color: #5A6B82;">Urna Auditada</span>
              <span style="font-family: monospace; font-size: 8pt; color: #002B5E; word-break: break-all;">${dados.hashRaizUrna || 'Cédulas consolidadas no encerramento'}</span>
            </div>
            <div style="background: rgba(255,255,255,0.85); padding: 6px 10px; border-radius: 4px; border: 1px solid #E2E8F0;">
              <span style="display: block; font-size: 7.5pt; font-weight: 700; text-transform: uppercase; color: #5A6B82;">Publicação Oficial</span>
              <span style="font-size: 8pt; color: #002B5E; font-family: monospace;">${dados.dataPublicacao ? new Date(dados.dataPublicacao).toLocaleString('pt-BR') : 'Aguardando publicação'}</span>
            </div>
          </div>

          ${
            dados.hashAta
              ? `
                <div style="background: #ffffff; padding: 6px 10px; border-radius: 4px; border: 1px solid #CBD5E1; margin-bottom: 6px;">
                  <span style="display: block; font-size: 7.5pt; font-weight: 700; text-transform: uppercase; color: #002B5E; margin-bottom: 2px;">Carimbo SHA-256 da Ata Homologada:</span>
                  <div style="font-family: monospace; font-size: 8pt; color: #002B5E; word-break: break-all; letter-spacing: 0.5px;">${formatarHashBlocosAta(dados.hashAta)}</div>
                </div>
              `
              : '<div style="font-size: 8pt; color: #5A6B82; padding: 4px 0;"><strong>Status:</strong> Minuta aguardando homologação e assinatura da mesa diretora.</div>'
          }

          <div style="color: #5A6B82; font-size: 7.5pt; margin-top: 4px; line-height: 1.25;">
            Esta ata foi lavrada sob a responsabilidade da Mesa Diretora eleita, com validade jurídica e integridade garantida por assinatura eletrônica e trilha de auditoria digital encadeada.
          </div>
        </div>
        `
    }

    <!-- ENCERRAMENTO REGISTRAL: linha de LOCAL E DATA imediatamente antes das assinaturas -->
    ${blocoEncerramentoHtml}

    <!-- Bloco de Assinaturas da Mesa Diretora (Presidente e Secretário) -->
    <div class="signatures-section">
      <div class="signatures-grid">
        <!-- Presidente da Mesa -->
        <div class="signature-card">
          ${renderAssinaturaVisual(
            limpa ? undefined : dados.presidenteFormato,
            limpa ? undefined : dados.presidenteAssinaturaVisual,
            limpa ? undefined : dados.presidenteAssinaturaTexto,
          )}
          <div class="signature-line"></div>
          <div class="signature-name">${dados.presidenteNome || 'Presidente da Mesa'}</div>
          ${dados.presidenteCpf ? `<div class="signature-cpf">CPF: ${dados.presidenteCpf}</div>` : ''}
          <div class="signature-role">Presidente da Assembleia</div>
          ${
            limpa
              ? ''
              : dados.presidenteHash
                ? `<div class="signature-hash-stamp">Assinado em ${formatarDataAssinaturaAta(dados.presidenteAssinadoEm)}<br>SHA: ${dados.presidenteHash.substring(0, 24)}...</div>`
                : '<div style="font-size: 7.5pt; color: #94a3b8; margin-top: 2px;">Aguardando assinatura</div>'
          }
        </div>

        <!-- Secretário(a) da Mesa -->
        <div class="signature-card">
          ${renderAssinaturaVisual(
            limpa ? undefined : dados.secretarioFormato,
            limpa ? undefined : dados.secretarioAssinaturaVisual,
            limpa ? undefined : dados.secretarioAssinaturaTexto,
          )}
          <div class="signature-line"></div>
          <div class="signature-name">${dados.secretarioNome || 'Secretário(a) da Mesa'}</div>
          ${dados.secretarioCpf ? `<div class="signature-cpf">CPF: ${dados.secretarioCpf}</div>` : ''}
          <div class="signature-role">Secretário(a) da Assembleia</div>
          ${
            limpa
              ? ''
              : dados.secretarioHash
                ? `<div class="signature-hash-stamp">Assinado em ${formatarDataAssinaturaAta(dados.secretarioAssinadoEm)}<br>SHA: ${dados.secretarioHash.substring(0, 24)}...</div>`
                : '<div style="font-size: 7.5pt; color: #94a3b8; margin-top: 2px;">Aguardando assinatura</div>'
          }
        </div>
      </div>
    </div>

    <div class="footer-note">
      Documento lavrado e homologado através da Plataforma Virtual Koinon.<br>
      ${
        limpa
          ? ''
          : viaManualAtiva
            ? 'Via emitida para assinatura manual e física (impressão). Dispensado de selo de certificação eletrônica externa neste suporte físico.'
            : viaZapAtiva
              ? 'Via destinada à assinatura eletrônica via ZapSign; integridade da urna garantida pelo hash.'
              : 'A integridade deste instrumento é atestada pelas assinaturas eletrônicas da Mesa Diretora e pelo Hash Raiz SHA-256 auditado — autoria e integridade comprovadas por outro meio com a anuência das partes (art. 10, §2º da MP 2.200-2/2001); referência: Lei 14.063/2020.'
      }
      <div>
        <span class="seal-a3one">
          <strong>KOINON</strong> • uma solução <span class="brand-a3one">A3ONE</span>
        </span>
      </div>
    </div>  </div>
</body>
</html>`
}

export function imprimirOuBaixarPdfAta(dados: DadosAtaPdf): void {
  const html = gerarHtmlDocumentoAta(dados)
  const janela = window.open('', '_blank', 'width=920,height=1000')

  if (!janela) {
    alert(
      'O navegador bloqueou a abertura da janela de impressão da Ata. Por favor, permita pop-ups para este site.',
    )
    return
  }

  janela.document.open()
  janela.document.write(html)
  janela.document.close()

  janela.focus()
  setTimeout(() => {
    janela.print()
  }, 400)
}
