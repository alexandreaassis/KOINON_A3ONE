/**
 * Gerador de PDF da Lista de Presença em BYTES (Uint8Array) via jsPDF.
 * Exclusivo para o anexo enviado à ZapSign — a via de impressão/manual
 * (window.print com CSS @page) não é afetada.
 *
 * Margens oficiais Koinon (v0.0.142): 8,5mm topo / 15mm laterais / 15mm rodapé.
 * Área útil de captura: 180mm de largura.
 */
import { jsPDF } from 'jspdf'
import { rotuloVotoRemoto } from '@/lib/listaPresencaRemoto'

export interface SignatarioListaPresenca {
  nome: string
  cpf?: string
  cargo?: string
  email?: string
}

export interface LinhaPresencaPdf {
  identificadorUnidade: string
  nomeParticipante: string
  cpfParticipante?: string
  forma: string
  nomeProcurador?: string
  /** v0.0.393: CPF do procurador — segunda linha da célula Procurador(a) no PDF ZapSign */
  cpfProcurador?: string
  dataHora: string
  /** v0.0.343: momento do VOTO do participante remoto (comprovante) — Registro */
  momentoVoto?: string
  /** v0.0.346: ISO do voto remoto — desenha o registro legível no campo Assinatura */
  momentoVotoIso?: string
  modoAssinatura?: string
}

export interface DadosListaPresencaPdf {
  nomeCondominio: string
  logoDataUrl?: string | null
  tituloDeliberacao: string
  textoAbertura?: string
  dataAssembleia?: string | null
  localAssembleia?: string | null
  linhas: LinhaPresencaPdf[]
  /** Filtro por sessão (art. 1.353 CC): "Sessão 2 — Título" quando uma sessão está selecionada */
  sessaoTitulo?: string
  /** Janela curta da sessão: "16/10/2026 19:30 – 21:30" */
  sessaoJanela?: string
  /** v0.0.457: linha do Quórum Presente ("Quórum Presente: 17 de 52 unidades (32.7%) —
   *  sendo 15 no salão, 2 por procuração") — MESMA linha usada pela tela e pela
   * impressão limpa; impressa em linha PRÓPRIA, nunca sobreposta ao título. */
  quorumTexto?: string
  presidente?: SignatarioListaPresenca | null
  secretario?: SignatarioListaPresenca | null
  viaZapsign: true
}

const MARGEM_TOPO = 8.5
const MARGEM_LATERAL = 15
const MARGEM_RODAPE = 15
const LARGURA_UTIL = 210 - MARGEM_LATERAL * 2 // 180mm (A4)

const corTexto: [number, number, number] = [30, 41, 59]
const corDestaque: [number, number, number] = [0, 102, 255]
const corLinha: [number, number, number] = [203, 213, 225]
const corZebra: [number, number, number] = [241, 245, 249]

export const bytesToBase64 = (bytes: Uint8Array): string => {
  let bin = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk))
  }
  return btoa(bin)
}

const rotuloForma = (forma: string): string => {
  if (forma === 'presencial') return 'Presencial'
  if (forma === 'remoto') return 'Remoto'
  if (forma === 'procuracao') return 'Procuração'
  if (forma === 'ausente') return 'Ausente'
  return forma
}

export const gerarPdfListaPresencaBytes = async (
  dados: DadosListaPresencaPdf,
): Promise<Uint8Array> => {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' })
  const pageH = doc.internal.pageSize.getHeight()

  let y = MARGEM_TOPO

  // Cabeçalho: logo/título
  if (dados.logoDataUrl) {
    try {
      doc.addImage(dados.logoDataUrl, 'PNG', MARGEM_LATERAL, y, 24, 24)
    } catch {
      /* logo inválida: seguir sem imagem */
    }
  }

  // v0.0.340: cabeçalho em UMA linha por campo — o nome reduz a fonte (até 9pt)
  // e, se ainda não couber, é cortado com reticências; nunca quebra.
  const recuoCabecalho = dados.logoDataUrl ? 28 : 0
  doc.setTextColor(...corTexto)
  doc.text(
    ajustarTextoLinha(
      doc,
      dados.nomeCondominio || 'Condomínio',
      LARGURA_UTIL - recuoCabecalho,
      'bold',
      13,
      9,
    ),
    MARGEM_LATERAL + recuoCabecalho,
    y + 8,
  )

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(9)
  doc.setTextColor(100, 116, 139)
  doc.text('Lista de Presença de Assembleia', MARGEM_LATERAL + (dados.logoDataUrl ? 28 : 0), y + 13)

  y += 30

  // Título da deliberação
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(11)
  doc.setTextColor(...corDestaque)
  // v0.0.340: título em UMA linha (reduz a fonte até 7pt antes de cortar)
  doc.text(
    ajustarTextoLinha(doc, dados.tituloDeliberacao, LARGURA_UTIL, 'bold', 11, 7),
    MARGEM_LATERAL,
    y,
  )
  y += 8

  // v0.0.457: linha do Quórum Presente em linha PRÓPRIA, logo abaixo do título —
  // o MESMO texto da tela e da impressão limpa (textoQuorumPresente), sem
  // sobreposição com a linha do título (recorte do usuário).
  if (dados.quorumTexto) {
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(9)
    doc.setTextColor(100, 116, 139)
    doc.text(
      ajustarTextoLinha(doc, dados.quorumTexto, LARGURA_UTIL, 'normal', 9, 7),
      MARGEM_LATERAL,
      y,
    )
    y += 5
  }

  // Filtro por sessão (art. 1.353 CC): linha "Sessão N — Título — janela" logo
  // abaixo do título; campos ausentes = nada impresso (retrocompatível).
  if (dados.sessaoTitulo) {
    const linhaSessao = dados.sessaoJanela
      ? `${dados.sessaoTitulo} — ${dados.sessaoJanela}`
      : dados.sessaoTitulo
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(10)
    doc.setTextColor(...corTexto)
    doc.text(ajustarTextoLinha(doc, linhaSessao, LARGURA_UTIL, 'bold', 10, 7), MARGEM_LATERAL, y)
    y += 6
  }

  // Dados da assembleia
  doc.setTextColor(...corTexto)
  const infoAssembleia: string[] = []
  if (dados.dataAssembleia) infoAssembleia.push(`Data: ${dados.dataAssembleia}`)
  if (dados.localAssembleia) infoAssembleia.push(`Local: ${dados.localAssembleia}`)
  if (infoAssembleia.length) {
    doc.text(
      ajustarTextoLinha(doc, infoAssembleia.join('  •  '), LARGURA_UTIL, 'normal', 9, 7),
      MARGEM_LATERAL,
      y,
    )
    doc.setFontSize(9)
    y += 5
  }

  if (dados.textoAbertura) {
    const aberturaLinhas = doc.splitTextToSize(dados.textoAbertura, LARGURA_UTIL)
    doc.text(aberturaLinhas, MARGEM_LATERAL, y)
    y += aberturaLinhas.length * 4.5 + 2
  }

  y += 3

  // Tabela de presenças
  // v0.0.193: rebalanceamento espelhando a tela /mesa/presenca — Nome estreito
  // (maior titular em uma linha), Procurador(a) dedicado com largura calibrada
  // pela MEDIDA DE TEXTO real (doc.getTextWidth) do maior nome de procurador
  // (ex.: "Edilaine Pereira Lima Zanoni" em UMA linha), em vez do antigo
  // "Procurador: ..." dentro da coluna Registro. Margens oficiais e 180mm intactas.
  // v0.0.237: colunas fixas enxugadas (Unidade 18, Forma 18, Registro 30) para
  // a coluna Procurador(a) acomodar "Nome — CPF: 000.000.000-00" em UMA linha
  // sem cortar o CPF; 180mm oficiais preservados.
  // v0.0.341: a coluna Participante termina LOGO APÓS o maior conteúdo real
  // ("Nome — CPF: 000.000.000-00" medido por getTextWidth), com folga de
  // respiro; a largura que sobra vai para a coluna Registro, não para o nome.
  // v0.0.342: célula Nome em DUAS linhas (nome em cima, CPF/"Cadastrado" embaixo);
  // Registro recebe "Voto remoto em ..." para participantes remotos.
  const colUnidade = 18
  const colForma = 18
  // v0.0.341: colData virou colRegistro — largura derivada (180mm − demais colunas)
  // Participante: medida real do maior "Nome — CPF: 000.000.000-00" das linhas.
  // v0.0.342: a célula Nome vai em DUAS linhas (nome em cima, CPF/"Cadastrado"
  // embaixo) — a coluna Participante mede apenas o MAIOR NOME puro, com teto
  // 120mm; a sobra vai para a coluna Registro.
  // v0.0.343: a lista passa a incluir TODAS as unidades — ausentes entram com
  // a palavra "Cadastrado" na segunda linha da célula Nome (mesma regra da
  // tela e da impressão limpa).
  const colNome = ((): number => {
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(8.5)
    const maior = dados.linhas.reduce((m, l) => {
      const candidato = (l.nomeParticipante || '').trim()
      return candidato.length > m.length ? candidato : m
    }, '')
    const larguraTexto = doc.getTextWidth(maior)
    return Math.min(120, Math.max(30, Math.ceil((larguraTexto + 4) * 10) / 10))
  })()
  // Procurador(a): largura calibrada pela medida de texto real do maior conteúdo
  // da coluna ("Nome — CPF: 000.000.000-00" em UMA linha, v0.0.237); SEM
  // procuradores recolhe pela MEDIDA REAL do cabeçalho "Procurador(a)" (bold,
  // 8.5pt, via getTextWidth) + padding — nunca 0 e nunca valor fixo: o título
  // inteiro fica legível em qualquer fonte/ambiente (v0.0.342).
  // v0.0.393: célula Procurador(a) em DUAS linhas (nome em cima, CPF embaixo) —
  // a largura mede o NOME PURO (nunca "Nome — CPF: ..." concatenado).
  const larguraProcurador = ((): number => {
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(8.5)
    const larguraCabecalho = doc.getTextWidth('Procurador(a)')
    const maior = dados.linhas.reduce(
      (m, l) => ((l.nomeProcurador || '').length > m.length ? l.nomeProcurador || '' : m),
      '',
    )
    if (!maior) return Math.ceil((larguraCabecalho + 5) * 10) / 10
    doc.setFont('helvetica', 'bold')
    const larguraTexto = doc.getTextWidth(maior)
    return Math.min(
      85,
      Math.max(
        Math.ceil((larguraCabecalho + 5) * 10) / 10,
        Math.ceil((larguraTexto + 5) * 10) / 10,
      ),
    )
  })()
  const colProcurador = larguraProcurador
  // v0.0.346: a coluna Registro (Assinatura) encolhe para dar espaço ao
  // Procurador(a) — os remotos exibem nele a assinatura/registro do voto
  // ("Voto às HH:MM"), que cabe em largura menor. Piso de 22mm.
  const registroIdeal = (() => {
    doc.setFont('helvetica', 'italic')
    doc.setFontSize(9)
    const rotuloMaior = dados.linhas.reduce((m, l) => {
      const r = l.forma === 'remoto' ? rotuloVotoRemoto(l.momentoVotoIso || '') : ''
      return r.length > m.length ? r : m
    }, 'Voto às 00:00')
    return Math.ceil((doc.getTextWidth(rotuloMaior) + 5) * 10) / 10
  })()
  const colRegistro = Math.max(
    22,
    Math.min(
      LARGURA_UTIL - colUnidade - colNome - colForma - colProcurador,
      Math.max(registroIdeal, 24),
    ),
  )
  // Sobra que o Registro liberou volta para o Procurador(a) — nunca para o Nome
  const folgaRegistro = LARGURA_UTIL - colUnidade - colNome - colForma - colRegistro
  const colProcuradorFinal = Math.min(85, Math.max(colProcurador, folgaRegistro))

  // v0.0.342: linha da tabela em altura dupla — nome em cima, CPF (presente)
  // ou "Cadastrado" (sem CPF) embaixo, nas três saídas (tela, impressão, PDF).
  const ALTURA_LINHA = 12
  const yCentro = (py: number) => py + ALTURA_LINHA / 2 + 1.5

  const desenharCabecalho = (py: number): number => {
    doc.setFillColor(...corDestaque)
    doc.rect(MARGEM_LATERAL, py, LARGURA_UTIL, 8, 'F')
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(8.5)
    doc.setTextColor(255, 255, 255)
    doc.text('Unidade', MARGEM_LATERAL + 2, py + 5.5)
    doc.text('Participante', MARGEM_LATERAL + colUnidade + 2, py + 5.5)
    doc.text('Forma', MARGEM_LATERAL + colUnidade + colNome + 2, py + 5.5)
    doc.text('Procurador(a)', MARGEM_LATERAL + colUnidade + colNome + colForma + 2, py + 5.5)
    doc.text(
      'Registro',
      MARGEM_LATERAL + colUnidade + colNome + colForma + colProcuradorFinal + 2,
      py + 5.5,
    )
    return py + 8
  }

  y = desenharCabecalho(y)

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(8.5)

  if (dados.linhas.length === 0) {
    doc.setTextColor(100, 116, 139)
    doc.text('Nenhuma presença registrada até o momento.', MARGEM_LATERAL + 2, y + 5)
    y += 10
  }

  dados.linhas.forEach((linha, idx) => {
    // Quebra de página: redesenha cabeçalho (margens oficiais preservadas)
    if (y > pageH - MARGEM_RODAPE - ALTURA_LINHA - 6) {
      doc.addPage()
      y = MARGEM_TOPO
      y = desenharCabecalho(y)
      doc.setFont('helvetica', 'normal')
      doc.setFontSize(8.5)
    }

    if (idx % 2 === 1) {
      doc.setFillColor(...corZebra)
      doc.rect(MARGEM_LATERAL, y, LARGURA_UTIL, ALTURA_LINHA, 'F')
    }

    doc.setTextColor(...corTexto)
    // v0.0.340: cada célula em UMA linha, cortada pela MEDIDA real do texto
    // (não por contagem de caracteres) para nunca invadir a coluna vizinha.
    doc.text(
      ajustarTextoLinha(doc, linha.identificadorUnidade, colUnidade - 4, 'normal', 8.5, 8.5),
      MARGEM_LATERAL + 2,
      yCentro(y),
    )
    // v0.0.342: célula Nome em DUAS linhas — nome em cima; CPF (presente com
    // CPF) ou "Cadastrado" embaixo, em fonte menor e discreta.
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(8.5)
    doc.text(
      ajustarTextoLinha(doc, linha.nomeParticipante, colNome - 4, 'bold', 8.5, 8.5),
      MARGEM_LATERAL + colUnidade + 2,
      y + 5,
    )
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(7)
    doc.setTextColor(100, 116, 139)
    // v0.0.342: segunda linha da célula Nome — PRESENTE: CPF; AUSENTE (sem
    // CPF na lista): exatamente a palavra "Cadastrado".
    doc.text(
      ajustarTextoLinha(
        doc,
        linha.cpfParticipante ? `CPF: ${linha.cpfParticipante}` : 'Cadastrado',
        colNome - 4,
        'normal',
        7,
        7,
      ),
      MARGEM_LATERAL + colUnidade + 2,
      y + 9.5,
    )
    doc.setFontSize(8.5)
    doc.setTextColor(...corTexto)
    doc.text(rotuloForma(linha.forma), MARGEM_LATERAL + colUnidade + colNome + 2, yCentro(y))
    if (linha.forma === 'procuracao' && linha.nomeProcurador) {
      // v0.0.393: DUAS linhas — nome em cima, CPF embaixo (7pt, mono não
      // disponível no core: helvetica menor e cinza, mesmo padrão da célula Nome)
      doc.setTextColor(...corTexto)
      doc.setFont('helvetica', 'bold')
      doc.setFontSize(8.5)
      doc.text(
        ajustarTextoLinha(doc, linha.nomeProcurador, colProcuradorFinal - 2, 'bold', 8.5, 8.5),
        MARGEM_LATERAL + colUnidade + colNome + colForma + 2,
        y + 5,
      )
      doc.setFont('helvetica', 'normal')
      doc.setFontSize(7)
      doc.setTextColor(100, 116, 139)
      doc.text(
        ajustarTextoLinha(
          doc,
          linha.cpfProcurador ? `CPF: ${linha.cpfProcurador}` : '',
          colProcuradorFinal - 2,
          'normal',
          7,
          7,
        ),
        MARGEM_LATERAL + colUnidade + colNome + colForma + 2,
        y + 9.5,
      )
      doc.setFontSize(8.5)
      doc.setTextColor(...corTexto)
    }
    // v0.0.343: coluna Registro — remotos recebem o MOMENTO DO VOTO (comprovante,
    // com fallback para a data da participação); ausentes ficam sem registro.
    const registroLinha =
      linha.forma === 'remoto'
        ? linha.momentoVoto || linha.dataHora
          ? `Voto remoto em ${linha.momentoVoto || linha.dataHora}`
          : 'Voto remoto'
        : linha.forma === 'ausente'
          ? ''
          : linha.dataHora
    doc.setTextColor(100, 116, 139)
    doc.text(
      ajustarTextoLinha(doc, registroLinha, colRegistro - 4, 'normal', 8.5, 8.5),
      MARGEM_LATERAL + colUnidade + colNome + colForma + colProcuradorFinal + 2,
      yCentro(y),
    )
    // v0.0.346: assinatura do REMOTO no campo Assinatura/Registro — o registro
    // legível do voto ("Voto às HH:MM") em itálico manuscrito sobre a linha,
    // espelhando a tela e a impressão limpa.
    if (linha.forma === 'remoto') {
      const rotulo = rotuloVotoRemoto(linha.momentoVotoIso || '')
      if (rotulo) {
        doc.setFont('helvetica', 'italic')
        doc.setFontSize(9)
        doc.setTextColor(30, 41, 59)
        doc.text(
          rotulo,
          MARGEM_LATERAL + colUnidade + colNome + colForma + colProcuradorFinal + 2,
          y + 6.5,
        )
      }
    }
    doc.setTextColor(...corTexto)
    doc.setDrawColor(...corLinha)
    doc.line(MARGEM_LATERAL, y + ALTURA_LINHA, MARGEM_LATERAL + LARGURA_UTIL, y + ALTURA_LINHA)
    y += ALTURA_LINHA
  })

  // v0.0.347: espaço entre a última unidade e a assinatura da mesa = um
  // espaço duplo (pedido do usuário) — era y += 6.
  y += 2.4
  if (y > pageH - MARGEM_RODAPE - 30) {
    doc.addPage()
    y = MARGEM_TOPO
  }
  doc.setFont('helvetica', 'italic')
  doc.setFontSize(8)
  doc.setTextColor(100, 116, 139)
  const nota = doc.splitTextToSize(
    'Documento assinado eletronicamente por meio da plataforma ZapSign, com registro de IP, e-mail e data/hora de cada signatário.',
    LARGURA_UTIL,
  )
  doc.text(nota, MARGEM_LATERAL, y)
  y += nota.length * 4 + 4

  // Blocos de assinatura da mesa (sem linhas para preencher — assinatura é na ZapSign)
  const blocos: SignatarioListaPresenca[] = []
  if (dados.presidente) blocos.push({ ...dados.presidente, cargo: 'Presidente da Assembleia' })
  if (dados.secretario) blocos.push({ ...dados.secretario, cargo: 'Secretário(a) da Assembleia' })

  if (blocos.length > 0) {
    if (y > pageH - MARGEM_RODAPE - 34) {
      doc.addPage()
      y = MARGEM_TOPO
    }
    const larguraBloco = blocos.length === 2 ? (LARGURA_UTIL - 10) / 2 : LARGURA_UTIL
    blocos.forEach((b, i) => {
      const x = MARGEM_LATERAL + i * (larguraBloco + 10)
      doc.setDrawColor(...corTexto)
      doc.setLineWidth(0.4)
      doc.line(x, y + 14, x + larguraBloco, y + 14)
      doc.setFont('helvetica', 'bold')
      doc.setFontSize(9)
      doc.setTextColor(...corTexto)
      doc.text(b.nome || '—', x, y + 19, { maxWidth: larguraBloco })
      doc.setFont('helvetica', 'normal')
      doc.setFontSize(8)
      doc.setTextColor(100, 116, 139)
      doc.text(b.cargo || '', x, y + 23.5, { maxWidth: larguraBloco })
    })
    y += 30
  }

  // v0.0.459: nota de emissão em DUAS linhas literais (sem travessão) —
  // mesmo texto do rodapé da tela e da impressão limpa da Lista de Presença.
  const LINHA_NOTA_1 = 'Documento emitido pela Plataforma Virtual Koinon'
  const LINHA_NOTA_2 = `${dados.nomeCondominio || 'Condomínio'} em conformidade com a Lei 10.406/2002 e LGPD (Lei 13.709/2018).`
  if (y > pageH - MARGEM_RODAPE - 14) {
    doc.addPage()
    y = MARGEM_TOPO
  }
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(7.5)
  doc.setTextColor(100, 116, 139)
  doc.text(LINHA_NOTA_1, MARGEM_LATERAL, y + 6, { maxWidth: LARGURA_UTIL })
  doc.text(LINHA_NOTA_2, MARGEM_LATERAL, y + 10, { maxWidth: LARGURA_UTIL })
  y += 14

  // Rodapé (nota de emissão)
  const paginas = doc.getNumberOfPages()
  for (let p = 1; p <= paginas; p++) {
    doc.setPage(p)
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(7.5)
    doc.setTextColor(148, 163, 184)
    doc.text(
      `Emitido pelo Koinon em ${new Date().toLocaleString('pt-BR')}  •  Página ${p} de ${paginas}`,
      MARGEM_LATERAL,
      pageH - 8,
    )
  }

  return new Uint8Array(doc.output('arraybuffer'))
}

/**
 * v0.0.340: devolve o texto pronto para UMA linha na largura (mm) dada.
 * Primeiro reduz a fonte (até `tamMin`); se ainda não couber, corta com
 * reticências medindo o texto real. Deixa a fonte no tamanho final escolhido.
 */
const ajustarTextoLinha = (
  doc: jsPDF,
  texto: string | undefined,
  larguraMax: number,
  estilo: 'normal' | 'bold',
  tamMax: number,
  tamMin: number,
): string => {
  const t = (texto || '').trim()
  doc.setFont('helvetica', estilo)
  let tam = tamMax
  doc.setFontSize(tam)
  while (tam > tamMin && doc.getTextWidth(t) > larguraMax) {
    tam = Math.max(tamMin, tam - 0.5)
    doc.setFontSize(tam)
  }
  if (doc.getTextWidth(t) <= larguraMax) return t
  let corte = t
  while (corte.length > 1 && doc.getTextWidth(`${corte}…`) > larguraMax) {
    corte = corte.slice(0, -1)
  }
  return `${corte.trimEnd()}…`
}
