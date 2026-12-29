/**
 * Gerador de DOCX (Word) do Boletim de Urna Eletrônica — conteúdo idêntico
 * à versão PDF/impressa do BoletimUrnaDocumento.tsx, com as MESMAS fontes de
 * dados: apuração do hook apuracao_boletim.js + consolidação digital+físico
 * de consolidarItemApuracao (itens informativos FORA — itemEhInformativo).
 *
 * Usa o gerador OOXML nativo do projeto (docx/zipWriter.ts, já usado pelo
 * roteiroDocx) — sem dependência nova. Gera .docx com parágrafos, TABELAS
 * REAIS do Word (quadros de quórum, resultados por item, eleição por cargo,
 * consolidação) e rodapé institucional.
 */
import { criarZip, escapeXml, type ArquivoZip } from './zipWriter'
import { consolidarItemApuracao } from '@/lib/consolidacaoApuracao'
import { consolidarFisicoDoItem } from '@/lib/consolidacaoFisico'
import { itemEhInformativo } from '@/lib/api'
import { formatarPercentualPtBr } from '@/lib/eleicaoCabine'
import type {
  ApuracaoResponse,
  DeliberacaoRecord,
  LancamentoFisicoRecord,
  AssinaturaDocumentoRecord,
} from '@/lib/api'
import type { PresencasPorSessao } from '@/lib/listaPresencaSessoes'

// ---------------------------------------------------------------------------
// Helpers de OOXML
// ---------------------------------------------------------------------------

const FONTE_SERIF = 'Georgia'
const FONTE_SANS = 'Arial'
const COR_AZUL_ESCURO = '002B5E'
const COR_CINZA = '5A6B82'

function pTexto(
  texto: string,
  opts: {
    bold?: boolean
    italico?: boolean
    tamanho?: number
    cor?: string
    fonte?: string
    alinhamento?: 'center' | 'right'
    espacoAntes?: number
    espacoDepois?: number
    maiusculas?: boolean
    espacamento?: number
  } = {},
): string {
  const {
    bold,
    italico,
    tamanho = 20,
    cor = '0F172A',
    fonte = FONTE_SERIF,
    alinhamento,
    espacoAntes = 0,
    espacoDepois = 60,
    maiusculas,
    espacamento,
  } = opts
  const rPr = [
    `<w:rFonts w:ascii="${fonte}" w:hAnsi="${fonte}" w:cs="${fonte}"/>`,
    `<w:sz w:val="${tamanho}"/><w:szCs w:val="${tamanho}"/>`,
    `<w:color w:val="${cor}"/>`,
    bold ? '<w:b/>' : '',
    italico ? '<w:i/>' : '',
    maiusculas ? '<w:caps/>' : '',
    espacamento ? `<w:spacing w:val="${espacamento}"/>` : '',
  ].join('')
  // Ordem exigida pelo schema OOXML em w:pPr: pBdr → spacing → jc
  const pPr = [
    espacoAntes ? `<w:spacing w:before="${espacoAntes}" w:after="${espacoDepois}"/>` : '',
    alinhamento ? `<w:jc w:val="${alinhamento}"/>` : '',
  ].join('')
  return `<w:p><w:pPr>${pPr}</w:pPr><w:r><w:rPr>${rPr}</w:rPr><w:t xml:space="preserve">${escapeXml(texto)}</w:t></w:r></w:p>`
}

function pTituloSecao(texto: string): string {
  const linha = `<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="94A3B8"/></w:pBdr><w:spacing w:before="180" w:after="20"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="${FONTE_SANS}" w:hAnsi="${FONTE_SANS}"/><w:b/><w:caps/><w:sz w:val="17"/><w:color w:val="0F172A"/></w:rPr><w:t xml:space="preserve">${escapeXml(texto)}</w:t></w:r></w:p>`
  return linha
}

interface Larguras {
  larguras: number[]
  alinhamentos?: ('left' | 'center')[]
}

function celulaTabela(conteudo: string, opts: { bold?: boolean; fill?: string } = {}): string {
  const rPr = `<w:rFonts w:ascii="${FONTE_SANS}" w:hAnsi="${FONTE_SANS}"/><w:sz w:val="16"/><w:color w:val="0F172A"/>${opts.bold ? '<w:b/>' : ''}`
  const shd = opts.fill ? `<w:shd w:val="clear" w:fill="${opts.fill}"/>` : ''
  return `<w:tc><w:tcPr>${shd}<w:tcMar><w:top w:w="60" w:type="dxa"/><w:bottom w:w="60" w:type="dxa"/><w:left w:w="80" w:type="dxa"/><w:right w:w="80" w:type="dxa"/></w:tcMar></w:tcPr><w:p><w:r><w:rPr>${rPr}</w:rPr><w:t xml:space="preserve">${escapeXml(conteudo)}</w:t></w:r></w:p></w:tc>`
}

function montarTabela(rotulos: string[], linhas: string[][], cfg: Larguras): string {
  const total = cfg.larguras.reduce((s, v) => s + v, 0)
  const grid = cfg.larguras
    .map((l) => `<w:gridCol w:w="${Math.round((l / total) * 9360)}"/>`)
    .join('')
  const bordas =
    '<w:tblBorders><w:top w:val="single" w:sz="4" w:color="CBD5E1"/><w:left w:val="single" w:sz="4" w:color="CBD5E1"/><w:bottom w:val="single" w:sz="4" w:color="CBD5E1"/><w:right w:val="single" w:sz="4" w:color="CBD5E1"/><w:insideH w:val="single" w:sz="4" w:color="CBD5E1"/><w:insideV w:val="single" w:sz="4" w:color="CBD5E1"/></w:tblBorders>'
  const header = `<w:tr><w:trPr><w:tblHeader/></w:trPr>${rotulos
    .map((r) => celulaTabela(r, { bold: true, fill: 'F1F5F9' }))
    .join('')}</w:tr>`
  const corpo = linhas
    .map((linha) => `<w:tr>${linha.map((c) => celulaTabela(c)).join('')}</w:tr>`)
    .join('')
  return `<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/>${bordas}</w:tblPr><w:tblGrid>${grid}</w:tblGrid>${header}${corpo}</w:tbl><w:p><w:pPr><w:spacing w:after="40"/></w:pPr></w:p>`
}

interface OptsCelulaAvancada {
  bold?: boolean
  fill?: string
  /** Mesclagem horizontal (gridSpan) — linha de título do item de eleição. */
  colSpan?: number
  /** Mesclagem vertical — coluna "Item" e "Total do Item" entre as linhas
   *  Digital / Físico / Consolidado (mesma estrutura do PDF). */
  vMerge?: 'restart' | 'continue'
  align?: 'left' | 'center'
}

/** Célula OOXML com gridSpan/vMerge — para a tabela de consolidação (seção 5). */
function celulaTabelaAvancada(conteudo: string, opts: OptsCelulaAvancada = {}): string {
  const rPr = `<w:rFonts w:ascii="${FONTE_SANS}" w:hAnsi="${FONTE_SANS}"/><w:sz w:val="16"/><w:color w:val="0F172A"/>${opts.bold ? '<w:b/>' : ''}`
  const span = opts.colSpan ? `<w:gridSpan w:val="${opts.colSpan}"/>` : ''
  const vmerge = opts.vMerge
    ? `<w:vMerge${opts.vMerge === 'restart' ? ' w:val="restart"' : ''}/>`
    : ''
  const shd = opts.fill ? `<w:shd w:val="clear" w:fill="${opts.fill}"/>` : ''
  const jc = `<w:jc w:val="${opts.align ?? 'left'}"/>`
  return `<w:tc><w:tcPr>${span}${vmerge}${shd}<w:tcMar><w:top w:w="60" w:type="dxa"/><w:bottom w:w="60" w:type="dxa"/><w:left w:w="80" w:type="dxa"/><w:right w:w="80" w:type="dxa"/></w:tcMar></w:tcPr><w:p><w:pPr>${jc}</w:pPr><w:r><w:rPr>${rPr}</w:rPr><w:t xml:space="preserve">${escapeXml(conteudo)}</w:t></w:r></w:p></w:tc>`
}

// ---------------------------------------------------------------------------
// Montagem do boletim
// ---------------------------------------------------------------------------

export interface DadosBoletimDocx {
  boletim: ApuracaoResponse
  deliberacao: DeliberacaoRecord | null
  lancamentosFisicos: LancamentoFisicoRecord[]
  assinaturaPresidente: AssinaturaDocumentoRecord | null
  assinaturaSecretario: AssinaturaDocumentoRecord | null
  nomeCondominio: string
  rotuloUnidade: string
  totalElegiveis: number
  /** v0.0.442 — quadro 2: presenças REAIS do escopo (mesma fonte da ata), nunca comparecimentos */
  quadroQuorum: PresencasPorSessao
  dataEmissao: Date
}

// PocketBase grava timestamps em UTC — exibir sempre no fuso de Brasília
// (Intl com timeZone explícito, independente do fuso do dispositivo).
const TZ_BRASILIA = 'America/Sao_Paulo'

function formatarDataHoraDocx(isoDate?: string): string {
  if (!isoDate) return 'Não informada'
  try {
    return new Date(isoDate).toLocaleString('pt-BR', {
      timeZone: TZ_BRASILIA,
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })
  } catch {
    return isoDate
  }
}

export function gerarCorpoBoletimDocx(dados: DadosBoletimDocx): string {
  const {
    boletim,
    deliberacao,
    lancamentosFisicos,
    assinaturaPresidente,
    assinaturaSecretario,
    nomeCondominio,
    rotuloUnidade,
    totalElegiveis,
    dataEmissao,
  } = dados
  const ap = boletim.apuracao
  const presencas = dados.quadroQuorum
  const totalParticipantes = presencas.total
  const itens = (ap.itens || []).filter((item) => !itemEhInformativo(item))

  const partes: string[] = []

  // --- Cabeçalho institucional (idêntico ao PDF/impresso) -------------------
  // Bloco do condomínio: nome vem da configuração (useCondoConfig), igual ao
  // BoletimUrnaDocumento.tsx — não é mais "KOINON • BOLETIM DE URNA...".
  partes.push(
    pTexto(nomeCondominio || 'CONDOMÍNIO', {
      bold: true,
      tamanho: 22,
      cor: '0F172A',
      fonte: FONTE_SANS,
      alinhamento: 'center',
      maiusculas: true,
      espacoDepois: 20,
    }),
  )
  partes.push(
    pTexto('SISTEMA DE VOTAÇÃO E DELIBERAÇÃO ELETRÔNICA', {
      tamanho: 16,
      cor: '334155',
      fonte: FONTE_SANS,
      alinhamento: 'center',
      maiusculas: true,
      espacoDepois: 20,
    }),
  )
  partes.push(
    pTexto('Documento Oficial Emitido pela Mesa Diretora da Assembleia', {
      tamanho: 14,
      cor: COR_CINZA,
      fonte: FONTE_SANS,
      alinhamento: 'center',
      espacoDepois: 60,
    }),
  )
  // Selo (v0.0.300): "VIA OFICIAL DE ATA" — sem "CARTÓRIO /", igual ao PDF.
  partes.push(
    pTexto('VIA OFICIAL DE ATA', {
      bold: true,
      tamanho: 18,
      cor: COR_AZUL_ESCURO,
      fonte: FONTE_SANS,
      alinhamento: 'center',
      maiusculas: true,
      espacamento: 30,
      espacoDepois: 20,
    }),
  )
  partes.push(
    pTexto(
      `Emissão: ${dataEmissao.toLocaleDateString('pt-BR', { timeZone: TZ_BRASILIA })} às ${dataEmissao.toLocaleTimeString('pt-BR', { timeZone: TZ_BRASILIA })}`,
      { tamanho: 14, cor: COR_CINZA, fonte: FONTE_SANS, alinhamento: 'center', espacoDepois: 120 },
    ),
  )

  partes.push(
    pTexto('BOLETIM DE URNA ELETRÔNICA', {
      bold: true,
      tamanho: 34,
      alinhamento: 'center',
      espacoAntes: 120,
      espacoDepois: 40,
    }),
  )
  partes.push(
    pTexto(boletim.deliberacao.titulo || '', {
      bold: true,
      tamanho: 22,
      alinhamento: 'center',
      espacoDepois: 60,
    }),
  )
  partes.push(
    pTexto(
      `Plenário Híbrido (Presencial no Salão Social e Remoto Online)  •  Abertura: ${deliberacao?.data_inicio ? formatarDataHoraDocx(deliberacao.data_inicio) : 'Não informada'}${deliberacao?.data_fim ? `  •  Encerramento: ${formatarDataHoraDocx(deliberacao.data_fim)}` : ''}`,
      { tamanho: 16, fonte: FONTE_SANS, cor: '334155', alinhamento: 'center', espacoDepois: 180 },
    ),
  )

  // --- 1. Identificação -----------------------------------------------------
  partes.push(pTituloSecao('1. Identificação e Parâmetros da Deliberação'))
  partes.push(
    montarTabela(
      ['Tipo de Cédula', 'Status da Urna', `${rotuloUnidade}s Elegíveis`, 'Quórum Regimental'],
      [
        [
          boletim.deliberacao.tipo_cedula === 'secreta' ? 'Secreta (Sigilosa)' : 'Nominal (Aberta)',
          String(boletim.deliberacao.status || ''),
          `${totalElegiveis} ${rotuloUnidade}s`,
          deliberacao?.quorum_materia || 'Maioria Simples',
        ],
      ],
      { larguras: [1, 1, 1, 1.4] },
    ),
  )
  if (deliberacao?.descricao) {
    partes.push(
      pTexto(`Objeto / Descrição: ${deliberacao.descricao}`, {
        italico: true,
        tamanho: 16,
        espacoDepois: 120,
      }),
    )
  }

  // --- 2. Quadro de Quórum --------------------------------------------------
  const percentualAtingido = formatarPercentualPtBr(totalParticipantes, totalElegiveis)
  partes.push(pTituloSecao('2. Quadro de Quórum e Comparecimento'))
  partes.push(
    montarTabela(
      [
        'Canal / Categoria',
        'Unidades Presentes',
        '% sobre Presentes',
        `% do Condomínio (${totalElegiveis})`,
      ],
      [
        [
          'Presencial Físico (Plenário Social)',
          String(presencas?.presencial ?? 0),
          formatarPercentualPtBr(presencas?.presencial ?? 0, totalParticipantes),
          formatarPercentualPtBr(presencas?.presencial ?? 0, totalElegiveis),
        ],
        [
          'Remoto Eletrônico (Canal Digital Seguro)',
          String(presencas?.remoto ?? 0),
          formatarPercentualPtBr(presencas?.remoto ?? 0, totalParticipantes),
          formatarPercentualPtBr(presencas?.remoto ?? 0, totalElegiveis),
        ],
        [
          'Total de Participantes Registrados',
          String(totalParticipantes),
          '100%',
          percentualAtingido,
        ],
      ],
      { larguras: [2.2, 1, 1, 1.2] },
    ),
  )
  const quorumInstalacao =
    deliberacao?.quorum_instalacao || boletim.deliberacao.quorum_instalacao || 0
  const quorumExigidoTxt =
    quorumInstalacao > 0
      ? `${quorumInstalacao} unidades (${formatarPercentualPtBr(quorumInstalacao, totalElegiveis || 0)} das unidades elegíveis)`
      : `Maioria absoluta (${Math.floor(totalElegiveis / 2) + 1} de ${totalElegiveis} unidades)`
  partes.push(
    pTexto(
      `Quórum de Instalação Mínimo Exigido: ${quorumExigidoTxt}  •  Condição Regimental: ${totalParticipantes >= quorumInstalacao ? 'Quórum Atendido para Votação Válida' : 'Quórum Registrado pela Mesa Diretora'}`,
      { tamanho: 15, fonte: FONTE_SANS, cor: '475569', espacoDepois: 120 },
    ),
  )

  // --- 3. Apuração item a item ----------------------------------------------
  partes.push(
    pTituloSecao(
      `3. Apuração dos Itens da Pauta Deliberativa — Total de matérias deliberativas: ${itens.length}`,
    ),
  )

  itens.forEach((item, idx) => {
    // Fonte única: consolidação digital + físico (mesma do PDF/tela) —
    // NUNCA item.votos direto.
    const cons = consolidarItemApuracao(item, lancamentosFisicos)
    const temFisicoNoItem = (lancamentosFisicos || []).some((l) => l.item === item.id)
    const totalItem = cons.total
    partes.push(
      pTexto(`Item ${item.ordem || idx + 1}`, {
        bold: true,
        tamanho: 16,
        fonte: FONTE_SANS,
        cor: COR_AZUL_ESCURO,
        maiusculas: true,
        espacamento: 20,
        espacoAntes: 160,
        espacoDepois: 20,
      }),
    )
    partes.push(pTexto(item.titulo || '', { bold: true, tamanho: 21, espacoDepois: 20 }))
    if (item.texto)
      partes.push(pTexto(item.texto, { tamanho: 16, cor: '475569', espacoDepois: 60 }))
    partes.push(
      pTexto(
        `Votos apurados: ${totalItem}${temFisicoNoItem ? ' • Urna digital + lançamento físico da mesa' : ''}${item.quorum_aplicavel ? ` • Exigência: ${item.quorum_aplicavel}` : ''}`,
        { tamanho: 15, fonte: FONTE_SANS, cor: '475569', espacoDepois: 60 },
      ),
    )

    if (
      cons.ehEleicao &&
      Array.isArray(item.candidatos_eleicao) &&
      item.candidatos_eleicao.length > 0
    ) {
      const pc = Array.isArray(item.porCandidato) ? item.porCandidato : []
      const cargos = cons.cargos
      const mapIndice = new Map<number, (typeof cargos)[number]['situacoes'][number]>()
      for (const cg of cargos) for (const s of cg.situacoes) mapIndice.set(s.indice, s)
      const linhas = item.candidatos_eleicao.map((c, i) => {
        const qtd = pc[i]?.total || 0
        // Percentual sobre o TOTAL DE PARTICIPANTES (regra permanente),
        // 2 decimais pt-BR.
        const pct = formatarPercentualPtBr(qtd, totalParticipantes)
        const situacao = mapIndice.get(i)
        const resultado = situacao?.empate
          ? 'Empate — decidir na mesa'
          : situacao?.eleito
            ? `Eleito${c.cargo ? ` — ${c.cargo}` : ''}`
            : 'Não eleito'
        return [c.nome || `Candidato ${i + 1}`, c.cargo || '—', String(qtd), pct, resultado]
      })
      if (cons.nulo > 0 || cons.branco > 0 || cons.anuladas > 0) {
        linhas.push([
          `Outros (nulos: ${cons.nulo})`,
          '—',
          String(cons.nulo),
          formatarPercentualPtBr(cons.nulo, totalItem),
          '—',
        ])
      }
      if (cons.branco > 0) {
        linhas.push([
          'Votos em branco',
          '—',
          String(cons.branco),
          formatarPercentualPtBr(cons.branco, totalItem),
          '—',
        ])
      }
      if (cons.anuladas > 0) {
        linhas.push([
          'Cédulas anuladas pela mesa',
          '—',
          String(cons.anuladas),
          '—',
          'Fora do total de votos válidos',
        ])
      }
      partes.push(
        montarTabela(['Candidato', 'Cargo', 'Votos', 'Percentual', 'Resultado'], linhas, {
          larguras: [2.2, 1.2, 0.7, 1, 1.4],
        }),
      )
    } else {
      // Percentual das opções sobre o TOTAL DE VOTOS APURADOS do item (mesmo
      // denominador da linha "Total de Votos Apurados" e do PDF): nenhuma
      // opção passa de 100%.
      const pctFav = formatarPercentualPtBr(cons.fav, totalItem)
      const pctCont = formatarPercentualPtBr(cons.cont, totalItem)
      const pctAbs = formatarPercentualPtBr(cons.abst, totalItem)
      const linhas: string[][] = [
        ['Favorável (Sim)', String(cons.fav), pctFav],
        ['Contrário (Não)', String(cons.cont), pctCont],
        ['Abstenção', String(cons.abst), pctAbs],
      ]
      if (cons.nulo > 0 || cons.branco > 0 || cons.anuladas > 0) {
        linhas.push([
          `Outros (nulos: ${cons.nulo})`,
          String(cons.nulo),
          formatarPercentualPtBr(cons.nulo, totalItem),
        ])
      }
      if (cons.branco > 0) {
        linhas.push([
          'Votos em branco',
          String(cons.branco),
          formatarPercentualPtBr(cons.branco, totalItem),
        ])
      }
      if (cons.anuladas > 0) {
        linhas.push(['Cédulas anuladas pela mesa', String(cons.anuladas), '—'])
      }
      linhas.push(['Total de Votos Apurados', String(totalItem), '100%'])
      partes.push(
        montarTabela(['Opção de Voto', 'Quantidade de Votos', 'Percentual'], linhas, {
          larguras: [2, 1.2, 1],
        }),
      )
      // Resultado da matéria (mesma regra de tituloItemPauta, aplicada no
      // consolidado — e não no voto digital).
      const aprovado = cons.fav > cons.cont && totalItem > 0
      const reprovado = totalItem > 0 && cons.cont >= cons.fav
      partes.push(
        pTexto(
          aprovado
            ? `APROVADO — ${cons.fav} votos favoráveis (${pctFav} dos votos apurados)`
            : reprovado
              ? `REPROVADO — ${cons.cont} votos contrários`
              : 'Sem votos suficientes para deliberação',
          {
            bold: true,
            tamanho: 16,
            fonte: FONTE_SANS,
            cor: aprovado ? COR_AZUL_ESCURO : 'B91C1C',
            espacoDepois: 120,
          },
        ),
      )
    }
  })

  // --- 4. Integridade criptográfica (mesmo conteúdo do PDF/impresso) ---------
  // Hash raiz honesto (v0.0.329): hash zerado = assembleia sem urna digital —
  // imprime rótulo honesto em vez de 64 zeros (espelha BoletimUrnaDocumento.tsx).
  const hashUrnaBruto = (ap.hashRaizUrna || deliberacao?.hash_raiz || '').trim()
  const semUrnaDigital = /^0{64}$/.test(hashUrnaBruto)
  const integridadeValida = ap.integridadeMatematica
  partes.push(pTituloSecao('4. Integridade Criptográfica e Conferência da Urna'))
  partes.push(
    pTexto('Cadeia de Custódia SHA-256 e Encadeamento Imutável', {
      bold: true,
      tamanho: 15,
      fonte: FONTE_SANS,
      cor: '0F172A',
      maiusculas: true,
      espacoDepois: 20,
    }),
  )
  partes.push(
    pTexto(integridadeValida ? 'Urna 100% Auditada e Íntegra' : 'Divergência sob Análise', {
      bold: true,
      tamanho: 14,
      fonte: FONTE_SANS,
      cor: integridadeValida ? COR_AZUL_ESCURO : 'B91C1C',
      maiusculas: true,
      espacoDepois: 40,
    }),
  )
  if (semUrnaDigital) {
    partes.push(
      pTexto('Urna Eletrônica: não utilizada nesta assembleia', {
        bold: true,
        tamanho: 14,
        fonte: FONTE_SANS,
        cor: '0F172A',
        maiusculas: true,
        espacoDepois: 20,
      }),
    )
    partes.push(
      pTexto(
        'Votação registrada integralmente nos lançamentos físicos da mesa — trilha auditável dos lançamentos em /mesa/auditoria (hash de custódia SHA-256 por lançamento). Não há hash raiz de urna digital a transcrever em ata.',
        {
          bold: true,
          tamanho: 14,
          fonte: FONTE_SANS,
          cor: '0F172A',
          espacoDepois: 60,
        },
      ),
    )
  } else {
    partes.push(
      pTexto('Hash Raiz da Urna Eletrônica (Transcrição Obrigatória em Ata de Assembleia):', {
        tamanho: 14,
        fonte: FONTE_SANS,
        cor: COR_CINZA,
        maiusculas: true,
        espacoDepois: 20,
      }),
    )
    partes.push(
      pTexto(hashUrnaBruto || '—', {
        bold: true,
        tamanho: 14,
        fonte: 'Consolas',
        cor: '0F172A',
        espacoDepois: 60,
      }),
    )
  }
  // Quadro de conferência: PARTICIPANTES (presenças da mesa, não só a urna
  // digital), CÉDULAS depositadas × esperado e CONFERÊNCIA matemática.
  partes.push(
    montarTabela(
      ['Total de Participantes', 'Total de Cédulas Depositadas', 'Conferência Matemática'],
      [
        [
          `${totalParticipantes} unidades`,
          `${ap.totalCedulas} cédulas (esperado: ${ap.esperadoCedulas})`,
          ap.totalCedulas === ap.esperadoCedulas
            ? 'Exata (100% conferida)'
            : 'Verificada pela Mesa',
        ],
      ],
      { larguras: [1, 1.3, 1] },
    ),
  )
  partes.push(
    pTexto('"APURAÇÃO ELETRÔNICA CONFERIDA E HOMOLOGADA PELA MESA DIRETORA DOS TRABALHOS"', {
      bold: true,
      tamanho: 16,
      fonte: FONTE_SERIF,
      cor: '0F172A',
      alinhamento: 'center',
      maiusculas: true,
      espacoAntes: 60,
      espacoDepois: 120,
    }),
  )

  // --- 5. Consolidação digital × físico --------------------------------------
  // Mesma estrutura do PDF/impresso (BoletimUrnaDocumento.tsx): um quadro com
  // colunas Item | Canal | Favoráveis | Contrários | Abstenções | Total, onde
  // itens regulares têm as linhas Digital (urna) / Físico (papel) / Consolidado
  // (mesclagem vertical) e itens de ELEIÇÃO têm o quadro POR CANDIDATO com
  // digital = consolidado − físico (fonte: item.porCandidato do hook, que já
  // vem digital + físico — NUNCA recalcular de item.votos sozinho).
  if (lancamentosFisicos.length > 0) {
    partes.push(
      pTituloSecao('5. Consolidação dos Votos Físicos (Presencial em Papel) com a Urna Eletrônica'),
    )
    const largurasCons = [2.4, 1.1, 1, 1, 1, 1.2]
    const totalCons = largurasCons.reduce((s, v) => s + v, 0)
    const gridCons = largurasCons
      .map((l) => `<w:gridCol w:w="${Math.round((l / totalCons) * 9360)}"/>`)
      .join('')
    const bordasCons =
      '<w:tblBorders><w:top w:val="single" w:sz="4" w:color="CBD5E1"/><w:left w:val="single" w:sz="4" w:color="CBD5E1"/><w:bottom w:val="single" w:sz="4" w:color="CBD5E1"/><w:right w:val="single" w:sz="4" w:color="CBD5E1"/><w:insideH w:val="single" w:sz="4" w:color="CBD5E1"/><w:insideV w:val="single" w:sz="4" w:color="CBD5E1"/></w:tblBorders>'
    const linhasCons: string[] = []

    linhasCons.push(
      `<w:tr><w:trPr><w:tblHeader/></w:trPr>` +
        celulaTabelaAvancada('Item da Pauta', { bold: true, fill: 'F1F5F9' }) +
        celulaTabelaAvancada('Canal', { bold: true, fill: 'F1F5F9', align: 'center' }) +
        celulaTabelaAvancada('Favoráveis', { bold: true, fill: 'F1F5F9', align: 'center' }) +
        celulaTabelaAvancada('Contrários', { bold: true, fill: 'F1F5F9', align: 'center' }) +
        celulaTabelaAvancada('Abstenções', { bold: true, fill: 'F1F5F9', align: 'center' }) +
        celulaTabelaAvancada('Total do Item', { bold: true, fill: 'F1F5F9', align: 'center' }) +
        `</w:tr>`,
    )

    itens.forEach((item, idx) => {
      const cons = consolidarItemApuracao(item, lancamentosFisicos)
      // Físico = somatório de TODOS os lançamentos do item (migration 0065:
      // modo 'individual' + modo 'totais') — espelha o memo consolidacaoPorItem
      // do BoletimUrnaDocumento.tsx. Um .find() no primeiro lançamento zerava
      // o Físico quando a mesa lançava por totais depois de individuais.
      const fis = consolidarFisicoDoItem(item, lancamentosFisicos)
      const tituloItem = `Item ${item.ordem || idx + 1} — ${item.titulo || ''}`

      // Sem lançamento físico neste item: uma única linha Digital (urna),
      // como no PDF (sem linhas de papel zeradas).
      if (fis.total <= 0) {
        linhasCons.push(
          `<w:tr>` +
            celulaTabelaAvancada(tituloItem, { bold: true }) +
            celulaTabelaAvancada('Digital (urna)', { align: 'center' }) +
            celulaTabelaAvancada(String(item.votos.favoravel || 0), { align: 'center' }) +
            celulaTabelaAvancada(String(item.votos.contrario || 0), { align: 'center' }) +
            celulaTabelaAvancada(String(item.votos.abstencao || 0), { align: 'center' }) +
            celulaTabelaAvancada(
              String(
                (item.votos.favoravel || 0) +
                  (item.votos.contrario || 0) +
                  (item.votos.abstencao || 0),
              ),
              { bold: true, align: 'center' },
            ) +
            `</w:tr>`,
        )
        linhasCons.push(
          `<w:tr>` +
            celulaTabelaAvancada('') +
            celulaTabelaAvancada('Votos em branco', { align: 'center' }) +
            celulaTabelaAvancada('—', { align: 'center' }) +
            celulaTabelaAvancada('—', { align: 'center' }) +
            celulaTabelaAvancada('—', { align: 'center' }) +
            celulaTabelaAvancada(String(item.votos.branco || 0), { align: 'center' }) +
            `</w:tr>`,
        )
        linhasCons.push(
          `<w:tr>` +
            celulaTabelaAvancada('') +
            celulaTabelaAvancada('Cédulas anuladas', { align: 'center' }) +
            celulaTabelaAvancada('—', { align: 'center' }) +
            celulaTabelaAvancada('—', { align: 'center' }) +
            celulaTabelaAvancada('—', { align: 'center' }) +
            celulaTabelaAvancada(String(item.cedulasAnuladas || 0), { align: 'center' }) +
            `</w:tr>`,
        )
        return
      }

      if (
        cons.ehEleicao &&
        Array.isArray(item.candidatos_eleicao) &&
        item.candidatos_eleicao.length > 0
      ) {
        // Eleição: quadro por candidato (idêntico ao PDF). Consolidado vem de
        // item.porCandidato (hook já soma digital + físico); físico do
        // lançamento (votos_por_candidato); digital = consolidado − físico.
        const pcConsolidado = (Array.isArray(item.porCandidato) ? item.porCandidato : []).map(
          (pc) => pc.total || 0,
        )
        const pcFisico = fis.porCandidato
        const mapIndice = new Map<number, (typeof cons.cargos)[number]['situacoes'][number]>()
        for (const cg of cons.cargos) for (const s of cg.situacoes) mapIndice.set(s.indice, s)

        linhasCons.push(
          `<w:tr>` +
            celulaTabelaAvancada(`${tituloItem} (eleição — apuração por candidato)`, {
              bold: true,
              fill: 'F1F5F9',
              colSpan: 6,
            }) +
            `</w:tr>`,
        )
        linhasCons.push(
          `<w:tr>` +
            celulaTabelaAvancada('Candidato', { bold: true }) +
            celulaTabelaAvancada('Cargo', { bold: true, align: 'center' }) +
            celulaTabelaAvancada('Digital (urna)', { bold: true, align: 'center' }) +
            celulaTabelaAvancada('Físico (papel)', { bold: true, align: 'center' }) +
            celulaTabelaAvancada('Consolidado', { bold: true, align: 'center' }) +
            celulaTabelaAvancada('Resultado', { bold: true }) +
            `</w:tr>`,
        )
        item.candidatos_eleicao.forEach((c, i) => {
          const totC = pcConsolidado[i] || 0
          const fisC = pcFisico[i] || 0
          const digC = Math.max(0, totC - fisC)
          const situacao = mapIndice.get(i)
          const resultado = situacao?.empate
            ? 'Empate — decidir na mesa'
            : situacao?.eleito
              ? `ELEITO${c.cargo ? ` — ${c.cargo}` : ''}`
              : 'Não eleito'
          linhasCons.push(
            `<w:tr>` +
              celulaTabelaAvancada(c.nome || `Candidato ${i + 1}`, { bold: true }) +
              celulaTabelaAvancada(c.cargo || '—', { align: 'center' }) +
              celulaTabelaAvancada(String(digC), { align: 'center' }) +
              celulaTabelaAvancada(String(fisC), { align: 'center' }) +
              celulaTabelaAvancada(String(totC), { bold: true, align: 'center' }) +
              celulaTabelaAvancada(resultado) +
              `</w:tr>`,
          )
        })
        linhasCons.push(
          `<w:tr>` +
            celulaTabelaAvancada('Votos em branco', { bold: true, colSpan: 5 }) +
            celulaTabelaAvancada(String(item.votos.branco || 0), { align: 'center' }) +
            `</w:tr>`,
        )
        linhasCons.push(
          `<w:tr>` +
            celulaTabelaAvancada('Cédulas anuladas', { bold: true, colSpan: 5 }) +
            celulaTabelaAvancada(String(item.cedulasAnuladas || 0), { align: 'center' }) +
            `</w:tr>`,
        )
        return
      }

      // Item regular: três linhas (Digital / Físico / Consolidado) com a
      // coluna "Item" e o total do item mesclados verticalmente (vMerge).
      // O hook (apuracao_boletim.js) JÁ soma os lançamentos físicos em
      // item.votos nos itens regulares: Consolidado = item.votos, Físico =
      // merge de TODOS os lançamentos, Digital = Consolidado − Físico
      // (somar o físico de novo sobre item.votos seria dupla contagem).
      const conFav = item.votos.favoravel || 0
      const conCont = item.votos.contrario || 0
      const conAbst = item.votos.abstencao || 0
      const fisFav = fis.favoraveis
      const fisCont = fis.contrarios
      const fisAbst = fis.abstencoes
      const digFav = Math.max(0, conFav - fisFav)
      const digCont = Math.max(0, conCont - fisCont)
      const digAbst = Math.max(0, conAbst - fisAbst)
      const totalItem = item.votos.total || conFav + conCont + conAbst

      linhasCons.push(
        `<w:tr>` +
          celulaTabelaAvancada(tituloItem, { bold: true, vMerge: 'restart' }) +
          celulaTabelaAvancada('Digital (urna)', { align: 'center' }) +
          celulaTabelaAvancada(String(digFav), { align: 'center' }) +
          celulaTabelaAvancada(String(digCont), { align: 'center' }) +
          celulaTabelaAvancada(String(digAbst), { align: 'center' }) +
          celulaTabelaAvancada(String(totalItem), {
            bold: true,
            vMerge: 'restart',
            align: 'center',
          }) +
          `</w:tr>`,
      )
      linhasCons.push(
        `<w:tr>` +
          celulaTabelaAvancada('', { vMerge: 'continue' }) +
          celulaTabelaAvancada('Físico (papel)', { align: 'center' }) +
          celulaTabelaAvancada(String(fisFav), { align: 'center' }) +
          celulaTabelaAvancada(String(fisCont), { align: 'center' }) +
          celulaTabelaAvancada(String(fisAbst), { align: 'center' }) +
          celulaTabelaAvancada('', { vMerge: 'continue' }) +
          `</w:tr>`,
      )
      linhasCons.push(
        `<w:tr>` +
          celulaTabelaAvancada('', { vMerge: 'continue' }) +
          celulaTabelaAvancada('Consolidado', { bold: true, fill: 'F1F5F9', align: 'center' }) +
          celulaTabelaAvancada(String(conFav), {
            bold: true,
            fill: 'F1F5F9',
            align: 'center',
          }) +
          celulaTabelaAvancada(String(conCont), {
            bold: true,
            fill: 'F1F5F9',
            align: 'center',
          }) +
          celulaTabelaAvancada(String(conAbst), {
            bold: true,
            fill: 'F1F5F9',
            align: 'center',
          }) +
          celulaTabelaAvancada('', { vMerge: 'continue' }) +
          `</w:tr>`,
      )
      // Votos em branco e cédulas anuladas — mesmas linhas do PDF (seção 5),
      // dentro do bloco mesclado do item.
      linhasCons.push(
        `<w:tr>` +
          celulaTabelaAvancada('', { vMerge: 'continue' }) +
          celulaTabelaAvancada('Votos em branco', { align: 'center' }) +
          celulaTabelaAvancada('—', { align: 'center' }) +
          celulaTabelaAvancada('—', { align: 'center' }) +
          celulaTabelaAvancada('—', { align: 'center' }) +
          celulaTabelaAvancada(String(item.votos.branco || 0), { align: 'center' }) +
          `</w:tr>`,
      )
      linhasCons.push(
        `<w:tr>` +
          celulaTabelaAvancada('', { vMerge: 'continue' }) +
          celulaTabelaAvancada('Cédulas anuladas', { align: 'center' }) +
          celulaTabelaAvancada('—', { align: 'center' }) +
          celulaTabelaAvancada('—', { align: 'center' }) +
          celulaTabelaAvancada('—', { align: 'center' }) +
          celulaTabelaAvancada(String(item.cedulasAnuladas || 0), { align: 'center' }) +
          `</w:tr>`,
      )
    })

    partes.push(
      `<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/>${bordasCons}</w:tblPr><w:tblGrid>${gridCons}</w:tblGrid>${linhasCons.join('')}</w:tbl><w:p><w:pPr><w:spacing w:after="40"/></w:pPr></w:p>`,
    )
  }

  // --- Assinaturas -------------------------------------------------------------
  const linhasAssinatura = (nome: string, cpf?: string, cargo?: string) =>
    `<w:p><w:pPr><w:pBdr><w:top w:val="single" w:sz="8" w:space="1" w:color="0F172A"/></w:pBdr><w:spacing w:before="480" w:after="20"/><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="${FONTE_SANS}" w:hAnsi="${FONTE_SANS}"/><w:b/><w:sz w:val="17"/><w:color w:val="0F172A"/></w:rPr><w:t xml:space="preserve">${escapeXml(nome)}</w:t></w:r></w:p>` +
    (cpf
      ? pTexto(`CPF: ${cpf}`, {
          tamanho: 14,
          fonte: FONTE_SANS,
          cor: '475569',
          alinhamento: 'center',
          espacoDepois: 20,
        })
      : '') +
    pTexto(cargo || '', {
      tamanho: 15,
      fonte: FONTE_SANS,
      cor: '334155',
      alinhamento: 'center',
      espacoDepois: 60,
    })

  partes.push(
    `<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/></w:tblPr><w:tblGrid><w:gridCol w:w="4680"/><w:gridCol w:w="4680"/></w:tblGrid><w:tr>` +
      `<w:tc><w:tcPr><w:tcBorders><w:top w:val="none"/><w:left w:val="none"/><w:bottom w:val="none"/><w:right w:val="none"/></w:tcBorders></w:tcPr>${linhasAssinatura(assinaturaPresidente?.assinante_nome || deliberacao?.mesa_presidente_nome || 'Presidente da Mesa Diretora', assinaturaPresidente?.assinante_cpf || deliberacao?.mesa_presidente_cpf, 'Presidente da Mesa Diretora')}</w:tc>` +
      `<w:tc><w:tcPr><w:tcBorders><w:top w:val="none"/><w:left w:val="none"/><w:bottom w:val="none"/><w:right w:val="none"/></w:tcBorders></w:tcPr>${linhasAssinatura(assinaturaSecretario?.assinante_nome || deliberacao?.mesa_secretario_nome || 'Secretário(a) dos Trabalhos', assinaturaSecretario?.assinante_cpf || deliberacao?.mesa_secretario_cpf, 'Secretário(a) dos Trabalhos')}</w:tc>` +
      `</w:tr></w:tbl>`,
  )

  // --- Rodapé institucional -----------------------------------------------------
  partes.push(
    pTexto(
      `Assembleia Eletrônica ${nomeCondominio} — apuração conferida e auditada pela mesa diretora.`,
      {
        tamanho: 14,
        fonte: FONTE_SANS,
        cor: COR_CINZA,
        alinhamento: 'center',
        espacoAntes: 160,
        espacoDepois: 20,
      },
    ),
  )
  partes.push(
    pTexto(
      'Sigilo de cédula criptografado SHA-256 • Em estrita conformidade com a Lei Geral de Proteção de Dados (LGPD - Lei nº 13.709/2018).',
      { tamanho: 14, fonte: FONTE_SANS, cor: COR_CINZA, alinhamento: 'center', espacoDepois: 20 },
    ),
  )
  partes.push(
    pTexto(
      `Documento emitido digitalmente em ${dataEmissao.toLocaleString('pt-BR', { timeZone: TZ_BRASILIA })} • Código Identificador da Urna: ${boletim.deliberacao.id}`,
      { tamanho: 13, fonte: FONTE_SANS, cor: '94A3B8', alinhamento: 'center', espacoDepois: 40 },
    ),
  )
  partes.push(
    pTexto('KOINON • uma solução A3ONE', {
      bold: true,
      tamanho: 14,
      fonte: FONTE_SANS,
      cor: COR_AZUL_ESCURO,
      alinhamento: 'center',
    }),
  )

  return partes.join('')
}

/** Gera o .docx completo do boletim e dispara o download. */
export async function baixarBoletimDocx(
  dados: DadosBoletimDocx,
  nomeArquivo: string,
): Promise<void> {
  const corpo = gerarCorpoBoletimDocx(dados)

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${corpo}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>`

  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="${FONTE_SERIF}" w:hAnsi="${FONTE_SERIF}" w:cs="${FONTE_SERIF}"/><w:sz w:val="20"/><w:szCs w:val="20"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="60" w:line="252" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults></w:styles>`

  const enc = new TextEncoder()
  const arquivos: ArquivoZip[] = [
    {
      nome: '[Content_Types].xml',
      dados: enc.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>`),
    },
    {
      nome: '_rels/.rels',
      dados: enc.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/></Relationships>`),
    },
    {
      nome: 'word/_rels/document.xml.rels',
      dados: enc.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`),
    },
    { nome: 'word/document.xml', dados: enc.encode(documentXml) },
    { nome: 'word/styles.xml', dados: enc.encode(stylesXml) },
    {
      nome: 'docProps/core.xml',
      dados: enc.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>Boletim de Urna Eletrônica — ${escapeXml(dados.boletim.deliberacao.titulo || '')}</dc:title><dc:creator>Koinon</dc:creator><cp:lastModifiedBy>Koinon</cp:lastModifiedBy></cp:coreProperties>`),
    },
    {
      nome: 'docProps/app.xml',
      dados: enc.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Koinon</Application></Properties>`),
    },
  ]

  const blob = criarZip(arquivos)
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = nomeArquivo
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}
