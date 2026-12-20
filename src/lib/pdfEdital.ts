/**
 * Utilitário de Geração e Impressão de PDF para Documentos Oficiais (Edital, Atas, Boletins)
 * Utiliza o pipeline nativo de alta fidelidade e styling A4 via janela limpa de impressão
 * e trigger do driver de PDF/impressora do browser.
 */
import { gerarHtmlInstrucoesAcesso, type InstrucoesAcessoVotacao } from '@/lib/selo/honestidade'

export interface DadosEditalPdf {
  nomeCondominio: string
  logoUrl?: string
  titulo: string
  subtitulo?: string
  /** Endereço em linha PRÓPRIA abaixo do subtítulo (opcional). Ausente = derivado
   * do próprio subtitulo quebrando no separador "—" ou "|" (registros antigos). */
  endereco?: string
  textoAbertura: string
  /** Horário de INÍCIO da assembleia, ex. "19h00" (migration 0079 — quadro do complementar) */
  horarioAssembleia?: string
  /** Encerramento da coleta de votos eletrônica, ex. "15/12/2026 às 20h" (migration 0079) —
   * linha própria e rotulada no quadro de informações do edital complementar. */
  prazoFimVotacaoEletronica?: string
  dataAssembleia: string
  /** Opcionais: só usados no edital principal (complementar usa minuta de 5 seções) */
  primeiraConvocacao?: string
  segundaConvocacao?: string
  localTexto: string
  /** Linha de fecho "Local e Data da Convocação" (ex.: "São Paulo, 15 de janeiro de 2026.") */
  localDataConvocacao?: string
  itensPauta: Array<{ ordem: number; titulo: string; texto?: string }>
  ordemDiaCustom?: string
  /** Seções verbatim do edital complementar (migration 0077); só renderizam com complementar=true */
  secaoHibrido?: string
  secaoOrdemTitulo?: string
  secaoInstrucoes?: string
  secaoValidade?: string
  secaoDocumentos?: string
  /** Opcional: só usado no edital principal (complementar não renderiza) */
  disposicoesGerais?: string
  regrasParticipacao?: string
  sindicoNome: string
  sindicoCpf?: string
  cargoConvocante?: string
  status?: string
  hashAssinatura?: string | null
  dataAssinatura?: string | null
  /** Data/hora declarada pelo signatário no ato (recurso existente); exibida como tal */
  dataDeclaradaSignatario?: string | null
  dataEmissao?: string
  /** true quando esta via é uma reemissão (2ª via / cópia) */
  segundaVia?: boolean
  /** Referência ao original assinado para a 2ª via (hash + data original) */
  referenciaOriginal?: { hash: string; dataAssinatura: string } | null
  /** Frase curta: a organização adota a assinatura eletrônica descrita e onde conferi-la */
  fraseAdocaoAssinatura?: string
  /** Menção de que a convocação eletrônica não é vedada pelo documento normativo (artigo informado pela organização) */
  mencaoNormativaConvocacaoEletronica?: string
  /** Texto da regra de procuração escolhida pela organização (gerarTextoProcuracao) */
  textoProcuracao?: string
  instrucoesAcesso?: InstrucoesAcessoVotacao | null
  formatoAssinatura?: 'desenho' | 'texto' | 'em_branco'
  assinaturaVisual?: string
  assinaturaTexto?: string
  /**
   * Assinatura JÁ CONCLUÍDA por plataforma EXTERNA ao Koinon (gov.br, cartório,
   * etc.): substitui o quadro "Documento em fase de elaboração / aguardando
   * assinatura eletrônica oficial do convocante" por uma linha compatível com a
   * assinatura externa concluída. Derivado de hash_assinado no edital
   * complementar (useEditaisComplementares) — nunca exige preenchimento manual.
   * Ausente/false = comportamento atual (principal e rascunhos inalterados).
   */
  assinadoExternamente?: boolean
  /** Data/hora declarada da assinatura externa (exibida na linha, quando souber) */
  dataAssinaturaExterna?: string | null
  /** true na via gerada em bytes como anexo ZapSign — nota enxuta, sem bloco criptográfico (padrão da ata)
   */
  viaZapsign?: boolean
  /**
   * Cabeçalho editável (migração 0058). Vazio/ausente = texto padrão histórico
   * ('Edital Oficial de Convocação' / nome do condomínio / 'Assembleia Geral
   * de Condôminos') — nunca omitir a linha.
   */
  cabecalhoTag?: string
  cabecalhoCondominio?: string
  cabecalhoSubtitulo?: string
  /**
   * Protocolo "Impressão limpa (sem assinatura eletrônica)": omitir TODO bloco
   * de assinatura eletrônica (ICP-Brasil/MP 2.200-2, hash SHA-256, ZapSign),
   * mantendo linha em branco para assinatura com caneta. false/ausente = via padrão intacta.
   */
  impressaoLimpa?: boolean
  /**
   * Edital complementar (migration 0074): segundo edital da mesma assembleia
   * (ex.: "Sessão de Encerramento de Votação"). true = badge "COMPLEMENTAR" no
   * cabeçalho e chip "Edital Complementar" no headline do PDF. Ausente/false =
   * via do edital principal, renderização inalterada.
   */
  complementar?: boolean
}

/**
 * Separa "Nome do Condomínio — Endereço" (ou "|") em duas partes. Registros
 * antigos gravam subtítulo e endereço numa única string de `subtitulo`; o PDF
 * renderiza o condomínio numa linha e o endereço na linha seguinte sem exigir
 * reedição do registro.
 */
export function separarSubtituloEndereco(subtitulo?: string | null): {
  condominio: string
  endereco: string
} {
  const s = (subtitulo || '').trim()
  if (!s) return { condominio: '', endereco: '' }
  const idxDash = s.indexOf('—')
  const idxPipe = s.indexOf('|')
  const idx =
    idxDash >= 0 && idxPipe >= 0 ? Math.min(idxDash, idxPipe) : idxDash >= 0 ? idxDash : idxPipe
  if (idx <= 0) return { condominio: s, endereco: '' }
  return {
    condominio: s
      .slice(0, idx)
      .trim()
      .replace(/[—|]\s*$/, '')
      .trim(),
    endereco: s.slice(idx + 1).trim(),
  }
}

function converterTextoParaHtmlSeguro(conteudo?: string | null): string {
  if (!conteudo || !conteudo.trim()) return ''
  const trimmed = conteudo.trim()
  const temHtml = /<\/?[a-z][\s\S]*>/i.test(trimmed)
  if (temHtml) {
    return trimmed
  }
  // Converter quebras em parágrafos para compatibilidade com texto puro
  const paragrafos = trimmed
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean)
  if (paragrafos.length === 0) {
    return `<p>${trimmed.replace(/\n/g, '<br />')}</p>`
  }
  return paragrafos
    .map((p) => `<p style="margin-bottom: 8px;">${p.replace(/\n/g, '<br />')}</p>`)
    .join('')
}

export function gerarHtmlDocumentoEdital(dados: DadosEditalPdf): string {
  // Rótulo COMPLEMENTAR (migration 0074): edital complementar carrega selo no
  // cabeçalho (badge lateral) e chip inline no headline — nunca afeta o edital
  // principal (complementar ausente/false = renderização idêntica à anterior).
  const rotuloComplementarHeader = dados.complementar
    ? `<div style="text-align: right; margin-top: 3px;">
         <span style="display: inline-block; padding: 2px 8px; border-radius: 4px; background: #0066FF; color: #ffffff; font-size: 7pt; font-weight: 800; letter-spacing: 1px; text-transform: uppercase;">COMPLEMENTAR</span>
       </div>`
    : ''
  const rotuloComplementarHeadline = dados.complementar
    ? `<div style="margin: 6px 0 0 0;">
         <span style="display: inline-block; padding: 2px 10px; border-radius: 999px; background: rgba(0, 102, 255, 0.12); border: 1px solid #0066FF; color: #0066FF; font-size: 8pt; font-weight: 800; letter-spacing: 1px; text-transform: uppercase;">Edital Complementar</span>
       </div>`
    : ''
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

  // Bloco OBRIGATÓRIO de instruções de acesso e votação eletrônica
  const blocoInstrucoesAcesso = dados.instrucoesAcesso
    ? gerarHtmlInstrucoesAcesso(dados.instrucoesAcesso)
    : ''

  // Frase curta de adoção do método de assinatura + referência de conferência
  // (omitida no modo impressão limpa: menciona assinatura eletrônica)
  const fraseAdocao =
    !dados.impressaoLimpa && dados.fraseAdocaoAssinatura?.trim()
      ? `<div style="border: 1px solid #E2E8F0; border-radius: 6px; padding: 8px 12px; margin: 12px 0; font-size: 9pt; color: #334155; background: #F8FAFC;">
         ${converterTextoParaHtmlSeguro(dados.fraseAdocaoAssinatura)}
       </div>`
      : ''

  // Seções numeradas do edital complementar (migration 0077): cada uma só entra
  // quando tem conteúdo — o edital principal (complementar ausente) nunca usa.
  // Quadro de informações do COMPLEMENTAR (migration 0079): "Data da Assembleia"
  // mostra a data com o horário de INÍCIO (horarioAssembleia) — nunca o de
  // encerramento da coleta, que ganha linha própria rotulada ("Encerramento da
  // votação eletrônica"). Registro LEGADO (minuta antiga) gravava o
  // encerramento no próprio data_assembleia ("15/12/2026 - 20h00") — corrigido
  // AQUI, na geração, sem exigir reedição do registro: o horário do campo vira
  // a linha de encerramento e o horário de início é resgatado do texto oficial
  // de convocação ("... a realizar-se no dia 15/12/2026, às 19h00, ...").
  const dataLimpa = (dados.dataAssembleia || '').split(/[-–—|]/)[0].trim()
  const horarioInicio = dados.horarioAssembleia?.trim()
  let quadroDataAssembleia: string
  let quadroEncerramento: string
  if (horarioInicio) {
    quadroDataAssembleia = `${dataLimpa || 'Conforme cronograma da assembleia'}${
      dataLimpa ? ' - ' : ''
    }${horarioInicio}`
    quadroEncerramento = dados.prazoFimVotacaoEletronica?.trim()
      ? `<div><strong>• Encerramento da votação eletrônica:</strong> ${dados.prazoFimVotacaoEletronica.trim()}</div>`
      : ''
  } else {
    const legadoHorario = (dados.dataAssembleia || '').match(/[-–—|]\s*(\d{1,2}[h:]\d{0,2})\s*$/i)
    const inicioDoTexto = (dados.textoAbertura || '').match(/às\s+(\d{1,2}[h:]\d{2})/i)?.[1]
    if (legadoHorario && dados.prazoFimVotacaoEletronica?.trim()) {
      // Encerramento já rotulado em campo próprio: o horário legado do campo é
      // tratado como início (caso raro) — mantém comportamento de data+horário.
      quadroDataAssembleia = `${dataLimpa} - ${legadoHorario[1]}`
      quadroEncerramento = `<div><strong>• Encerramento da votação eletrônica:</strong> ${dados.prazoFimVotacaoEletronica.trim()}</div>`
    } else if (legadoHorario && inicioDoTexto && inicioDoTexto !== legadoHorario[1]) {
      // Caso do edital legado salvo: campo trazia o ENCERRAMENTO (ex. 20h00) e o
      // texto de convocação traz o INÍCIO (ex. 19h00) — separa os dois.
      quadroDataAssembleia = `${dataLimpa} - ${inicioDoTexto}`
      quadroEncerramento = `<div><strong>• Encerramento da votação eletrônica:</strong> ${dataLimpa} às ${legadoHorario[1]}</div>`
    } else if (legadoHorario) {
      // Horário legado sem início resgatável do texto: assume ser o início.
      quadroDataAssembleia = `${dataLimpa} - ${legadoHorario[1]}`
      quadroEncerramento = ''
    } else {
      quadroDataAssembleia = dados.dataAssembleia || 'Conforme cronograma da assembleia'
      quadroEncerramento = dados.prazoFimVotacaoEletronica?.trim()
        ? `<div><strong>• Encerramento da votação eletrônica:</strong> ${dados.prazoFimVotacaoEletronica.trim()}</div>`
        : ''
    }
  }

  const secaoHibridoRender =
    dados.complementar && dados.secaoHibrido?.trim()
      ? `
    <div class="section-title">1. Da Realização em Formato Híbrido (Meio Eletrônico)</div>
    <div class="text-body rendered-document-html" style="font-size: 10.5pt; margin-bottom: 10px;">
      ${converterTextoParaHtmlSeguro(dados.secaoHibrido)}
    </div>`
      : ''

  const secaoOrdemTituloRender =
    dados.complementar && (dados.secaoOrdemTitulo?.trim() || dados.ordemDiaCustom?.trim())
      ? `<div class="section-title">${dados.secaoOrdemTitulo?.trim() || '2. Ordem do Dia'}</div>`
      : dados.complementar
        ? ''
        : '<div class="section-title">Ordem do Dia / Pauta de Deliberações</div>'

  const secaoOrdemTextoRender =
    dados.complementar && dados.ordemDiaCustom?.trim()
      ? `<div class="rendered-document-html" style="font-size: 10.5pt; margin-bottom: 10px; margin-left: 8px;">${converterTextoParaHtmlSeguro(dados.ordemDiaCustom)}</div>`
      : ''

  const secaoInstrucoesRender =
    dados.complementar && dados.secaoInstrucoes?.trim()
      ? `
    <div class="section-title">3. Instruções de Acesso e de Votação Eletrônica</div>
    <div class="text-body rendered-document-html" style="font-size: 10.5pt; margin-bottom: 10px;">
      ${converterTextoParaHtmlSeguro(dados.secaoInstrucoes)}
    </div>`
      : ''

  const secaoValidadeRender =
    dados.complementar && dados.secaoValidade?.trim()
      ? `
    <div class="section-title">4. Da Validade dos Votos, do Quórum e do Prazo Legal</div>
    <div class="text-body rendered-document-html" style="font-size: 10.5pt; margin-bottom: 10px;">
      ${converterTextoParaHtmlSeguro(dados.secaoValidade)}
    </div>`
      : ''

  const secaoDocumentosRender =
    dados.complementar && dados.secaoDocumentos?.trim()
      ? `
    <div class="section-title">5. Dos Documentos Anexos</div>
    <div class="text-body rendered-document-html" style="font-size: 10.5pt; margin-bottom: 10px;">
      ${converterTextoParaHtmlSeguro(dados.secaoDocumentos)}
    </div>`
      : ''

  const pautaRender =
    dados.ordemDiaCustom && dados.ordemDiaCustom.trim().length > 0
      ? `<div class="rendered-document-html" style="margin-left: 8px;">${converterTextoParaHtmlSeguro(dados.ordemDiaCustom)}</div>`
      : `<ol style="margin: 4px 0 0 20px; padding: 0;">
          ${
            dados.itensPauta.length > 0
              ? dados.itensPauta
                  .map(
                    (it) => `
                <li style="margin-bottom: 8px;">
                  <strong>${it.titulo}</strong>
                  ${
                    it.texto
                      ? `<div style="color: #475569; font-size: 11pt; margin-top: 2px;">${it.texto}</div>`
                      : ''
                  }
                </li>`,
                  )
                  .join('')
              : '<li style="color: #64748b; font-style: italic;">Nenhum item cadastrado na ordem do dia.</li>'
          }
        </ol>`

  // Formatar hash em blocos de 8 caracteres para quebra limpa e não estourar a página A4
  const formatarHashBlocos = (h?: string | null): string => {
    if (!h) return ''
    const limpo = h.trim()
    if (limpo.length !== 64) return limpo
    const blocos: string[] = []
    for (let i = 0; i < limpo.length; i += 8) {
      blocos.push(limpo.substring(i, i + 8))
    }
    return blocos.join(' ')
  }

  const formatarDataAssinatura = (dataIso?: string | null): string => {
    if (!dataIso) return 'Registrada no ato de assinatura'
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

  // Padrão da ata (v0.0.144): na via ZapSign o bloco de certificação criptográfica
  // nativa ("Documento Assinado Eletronicamente", caixas Signatário Oficial / datas /
  // hash) NÃO é renderizado — a via ainda não foi assinada e a certificação nativa
  // não se aplica. Substituído pela nota enxuta com o hash da urna, sem qualquer
  // menção ao art. 10, §2º da MP 2.200-2/2001 (ICP-Brasil) nesta via. A via de
  // impressão/manual permanece inalterada.
  // No modo IMPRESSÃO LIMPA nenhum bloco é renderizado: a via é para assinatura
  // com caneta, sem qualquer menção a assinatura eletrônica, hash ou ZapSign.
  const seloAssinatura = dados.impressaoLimpa
    ? ''
    : dados.viaZapsign
      ? `
      <div style="margin-top: 24px; padding: 10px 14px; background: #F8FAFC; border: 1px dashed #94A3B8; border-radius: 6px; font-family: 'Poppins', sans-serif; font-size: 8pt; color: #475569;">
        <strong>Nota de Assinatura Eletrônica (ZapSign):</strong>
        Via destinada à assinatura eletrônica via ZapSign; integridade da urna garantida pelo hash:
        <span style="font-family: monospace; font-size: 7.5pt; color: #002B5E;">${dados.hashAssinatura || 'Hash calculado no envio'}</span>.
      </div>
    `
      : dados.assinadoExternamente
        ? `
      <div style="margin-top: 24px; padding: 10px 14px; background: #F8FAFC; border: 1px dashed #94A3B8; border-radius: 6px; font-family: 'Poppins', sans-serif; font-size: 8pt; color: #475569;">
        <strong>Assinatura externa:</strong> documento assinado pelo convocante fora da plataforma${dados.dataAssinaturaExterna ? ` em ${formatarDataAssinatura(dados.dataAssinaturaExterna)}` : ''}. A autenticidade desta via é atestada pelo hash SHA-256 registrado no rodapé do documento.
      </div>
    `
        : dados.hashAssinatura
          ? `
      <div style="margin-top: 24px; padding: 14px 18px; border: 1.5px solid #0066FF; background: linear-gradient(135deg, #F3F7FC 0%, #FFFFFF 100%); border-radius: 8px; font-family: 'Poppins', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; text-align: left; box-shadow: 0 1px 3px rgba(0,0,0,0.04);">
        <div style="display: flex; align-items: center; justify-content: space-between; border-bottom: 1px solid rgba(0, 102, 255, 0.2); padding-bottom: 8px; margin-bottom: 10px;">
          <div style="display: flex; align-items: center; gap: 8px;">
            <div style="width: 22px; height: 22px; border-radius: 50%; background: #0066FF; color: #ffffff; display: flex; align-items: center; justify-content: center; font-size: 11pt; font-weight: bold; line-height: 1;">✓</div>
            <div>
              <span style="font-size: 9.5pt; font-weight: 700; text-transform: uppercase; letter-spacing: 0.6px; color: #002B5E;">Documento Assinado Eletronicamente</span>
              <span style="display: inline-block; margin-left: 6px; padding: 1px 6px; border-radius: 4px; background: rgba(0, 102, 255, 0.12); color: #0066FF; font-size: 8pt; font-weight: 700; font-family: monospace;">SHA-256</span>
            </div>
          </div>
          <div style="text-align: right; font-size: 8pt; font-weight: 700; color: #0066FF; letter-spacing: 0.5px;">
            ${dados.segundaVia ? '2ª VIA / CÓPIA' : 'VIA AUTENTICADA'}
          </div>
        </div>

        ${
          dados.segundaVia
            ? `<div style="background: #FFF7ED; border: 1px solid #FDBA74; border-radius: 6px; padding: 8px 10px; margin-bottom: 10px; font-size: 8.5pt; color: #7C2D12;">
                 <strong>2ª via / cópia</strong> — não é o original assinado. Referência do original: hash <span style="font-family: monospace;">${formatarHashBlocos(dados.referenciaOriginal?.hash || dados.hashAssinatura)}</span>, assinado em ${formatarDataAssinatura(dados.referenciaOriginal?.dataAssinatura || dados.dataAssinatura)}.
               </div>`
            : ''
        }

        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-bottom: 10px; font-size: 8.5pt;">
          <div style="background: rgba(255,255,255,0.8); border: 1px solid #E2E8F0; border-radius: 6px; padding: 8px 10px;">
            <span style="display: block; font-size: 7.5pt; font-weight: 700; text-transform: uppercase; color: #5A6B82; letter-spacing: 0.5px; margin-bottom: 2px;">Signatário Oficial</span>
            <strong style="color: #002B5E; font-size: 9.5pt;">${dados.sindicoNome || 'Síndico(a) / Mesa'}</strong>
            <div style="color: #5A6B82; font-size: 8pt; margin-top: 1px;">
              ${dados.cargoConvocante || 'Convocante'}${dados.sindicoCpf ? ` • <span style="font-family: monospace;">CPF: ${dados.sindicoCpf}</span>` : ''}
            </div>
          </div>

          <div style="background: rgba(255,255,255,0.8); border: 1px solid #E2E8F0; border-radius: 6px; padding: 8px 10px;">
            <span style="display: block; font-size: 7.5pt; font-weight: 700; text-transform: uppercase; color: #5A6B82; letter-spacing: 0.5px; margin-bottom: 2px;">Data de assinatura (registrada pela plataforma)</span>
            <strong style="color: #002B5E; font-size: 9.5pt; font-family: monospace;">${formatarDataAssinatura(dados.dataAssinatura)}</strong>
            ${dados.dataDeclaradaSignatario ? `<div style="color: #7C2D12; font-size: 8pt; margin-top: 2px;"><strong>Data declarada pelo signatário:</strong> ${formatarDataAssinatura(dados.dataDeclaradaSignatario)}</div>` : ''}
            <div style="color: #5A6B82; font-size: 8pt; margin-top: 1px;">Registro da assinatura eletrônica, com segundos</div>
          </div>
        </div>

        <div style="background: rgba(255,255,255,0.8); border: 1px solid #E2E8F0; border-radius: 6px; padding: 8px 10px; margin-bottom: 10px; font-size: 8.5pt;">
          <span style="display: block; font-size: 7.5pt; font-weight: 700; text-transform: uppercase; color: #5A6B82; letter-spacing: 0.5px; margin-bottom: 2px;">Data de emissão desta via</span>
          <strong style="color: #002B5E; font-size: 9.5pt; font-family: monospace;">${dataHoje} às ${horaHoje}</strong>
          <div style="color: #5A6B82; font-size: 8pt; margin-top: 1px;">Momento da geração deste documento (independe da assinatura)</div>
        </div>

        <div style="background: #ffffff; border: 1px solid #CBD5E1; border-radius: 6px; padding: 8px 10px;">
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 3px;">
            <span style="font-size: 7.5pt; font-weight: 700; text-transform: uppercase; color: #002B5E; letter-spacing: 0.5px;">Hash Criptográfico de Integridade (SHA-256)</span>
            <span style="font-size: 7pt; color: #5A6B82; font-family: monospace;">256-bit Digest</span>
          </div>
          <div style="font-family: 'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, monospace; font-size: 8.5pt; color: #002B5E; font-weight: 600; line-height: 1.4; word-break: break-all; letter-spacing: 0.5px; background: #F8FAFC; padding: 6px 8px; border-radius: 4px; border: 1px solid #E2E8F0;">
            ${formatarHashBlocos(dados.hashAssinatura)}
          </div>
          <div style="color: #5A6B82; font-size: 7.5pt; margin-top: 4px; line-height: 1.2;">
            Assinatura eletrônica: autoria e integridade comprovadas por outro meio com a anuência das partes (art. 10, §2º da MP 2.200-2/2001) — referência: Lei 14.063/2020. A alteração de qualquer caractere invalida a verificação deste hash.
          </div>
        </div>
      </div>
    `
          : `
      <div style="margin-top: 24px; padding: 12px 16px; border: 1px dashed #cbd5e1; background: #f8fafc; border-radius: 6px; font-family: 'Poppins', sans-serif; font-size: 9pt; color: #64748b; text-align: center;">
        Documento em fase de elaboração / aguardando assinatura eletrônica oficial do convocante.
      </div>
    `

  // Subtítulo e endereço em linhas SEPARADAS no headline (pedido do usuário):
  // o endereço explícito (campo próprio) tem prioridade; sem ele, o subtítulo
  // antigo combinado ("Condomínio — Endereço | Cidade-UF") é quebrado no
  // separador "—" ou "|" — o registro já salvo renderiza sem reedição.
  const enderecoExplicito = dados.endereco?.trim() || ''
  const { condominio: condominioSubtitulo, endereco: enderecoDoSubtitulo } =
    separarSubtituloEndereco(dados.subtitulo)
  const linhaEndereco = enderecoExplicito || enderecoDoSubtitulo
  const linhaCondominio = enderecoExplicito ? dados.subtitulo?.trim() || '' : condominioSubtitulo
  const linhasHeadline = [
    linhaEndereco ? linhaCondominio : dados.subtitulo?.trim() || '',
    linhaEndereco,
  ].filter((l) => l && l.trim())
  const renderSubtituloHeadline = linhasHeadline
    .map((linha) =>
      linha === linhaEndereco ? `<p class="doc-headline-endereco">${linha}</p>` : `<p>${linha}</p>`,
    )
    .join('')

  const temDesenho =
    !dados.impressaoLimpa && dados.formatoAssinatura === 'desenho' && !!dados.assinaturaVisual
  const temTexto =
    !dados.impressaoLimpa && dados.formatoAssinatura === 'texto' && !!dados.assinaturaTexto

  const areaGraficaAssinatura = temDesenho
    ? `<div style="min-height: 75px; display: flex; align-items: flex-end; justify-content: center; margin-bottom: -1px;">
         <img src="${dados.assinaturaVisual}" alt="Assinatura" style="max-height: 75px; max-width: 346px; object-fit: contain; object-position: bottom center;" />
       </div>`
    : temTexto
      ? `<div style="height: 69px; display: flex; align-items: flex-end; justify-content: center; margin-bottom: -1px;">
           <span style="font-family: 'Dancing Script', 'Great Vibes', cursive; font-size: 37pt; color: #002B5E; font-weight: bold; line-height: 1;">${dados.assinaturaTexto}</span>
         </div>`
      : `<div style="height: 24px;"></div>`

  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <title>Edital de Convocação - ${dados.nomeCondominio}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Dancing+Script:wght@600;700&family=Great+Vibes&display=swap" rel="stylesheet" />
  <!-- v0.0.253: famílias ofertadas no RichTextEditor (e cabeçalhos) agora carregadas
       na janela de impressão — sem isto o navegador cai no fallback silencioso
       (Garamond→serif) e o impresso sai com a fonte padrão. -->
  <link href="https://fonts.googleapis.com/css2?family=Poppins:wght@400;500;600;700;800&family=Inter:wght@400;500;600;700&family=Archivo:wght@400;500;600;700&family=EB+Garamond:ital,wght@0,400;0,500;0,600;0,700;1,400&display=swap" rel="stylesheet" />
  <!-- Aptos NÃO entra nesta carga: é fonte PROPRIETÁRIA da Microsoft (padrão do
       Office), local do sistema — referenciada por nome na pilha font-family,
       igual a Times New Roman e Arial. Sem Aptos instalada, cai em Archivo. -->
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
     /* v0.0.254: corpo herdando a pilha da opção "Aptos" — fonte local do
        Office/Windows; sem ela o fallback segue Archivo (webfont carregada). */
      font-family: "Aptos", "Aptos Display", "Archivo", "Segoe UI", "Georgia", "Cambria", "Times New Roman", serif;
      color: #002B5E;
      background: #ffffff;
      line-height: 1.5;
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
      margin-bottom: 16px;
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
      margin: 16px 0 16px 0;
      padding: 8px 12px;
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
      margin: 3px 0 0 0;
      font-size: 9.5pt;
      color: #5A6B82;
      font-style: italic;
      font-family: 'Poppins', -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    }
    /* Endereço em linha própria no headline: 9pt = mesmo tamanho da fonte do
       título fixo "ASSEMBLEIA GERAL DE CONDÔMINOS" (.header-sub). */
    .doc-headline .doc-headline-endereco {
      font-size: 9pt;
      font-style: normal;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.3px;
    }
    .text-body {
      text-align: justify;
      margin-bottom: 14px;
      line-height: 1.5;
    }
    .rendered-document-html p {
      margin-top: 0;
      margin-bottom: 8px;
    }
    .rendered-document-html p:last-child {
      margin-bottom: 0;
    }
    .rendered-document-html ul {
      list-style-type: disc !important;
      margin: 4px 0 8px 22px !important;
      padding-left: 2px !important;
    }
    .rendered-document-html ol {
      list-style-type: decimal !important;
      margin: 4px 0 8px 22px !important;
      padding-left: 2px !important;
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
    .rendered-document-html mark {
      background-color: #fef08a;
      padding: 1px 3px;
      border-radius: 2px;
    }
    .rendered-document-html sub {
      vertical-align: sub;
      font-size: 75%;
    }
    .rendered-document-html sup {
      vertical-align: super;
      font-size: 75%;
    }
    .rendered-document-html u {
      text-decoration: underline;
    }
    .rendered-document-html blockquote {
      border-left: 3px solid #cbd5e1;
      padding-left: 10px;
      margin: 4px 0;
      color: #475569;
      font-style: italic;
    }
    .box-condicoes {
      background: #F3F7FC;
      border: 1px solid #E2E8F0;
      border-left: 4px solid #0066FF;
      border-radius: 6px;
      padding: 10px 14px;
      margin: 14px 0;
      font-family: 'Poppins', -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      font-size: 9.5pt;
      color: #002B5E;
    }
    .box-condicoes div {
      margin-bottom: 4px;
    }
    .box-condicoes div:last-child {
      margin-bottom: 0;
    }
    .section-title {
      font-family: 'Poppins', -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      font-size: 9.5pt;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.8px;
      color: #002B5E;
      margin: 14px 0 6px 0;
      border-bottom: 1.5px solid #0066FF;
      padding-bottom: 3px;
    }
    .signature-area {
      margin-top: 36px;
      padding-top: 20px;
      text-align: center;
      font-family: 'Poppins', -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      page-break-inside: avoid;
    }
    .signature-box {
      display: inline-block;
      text-align: center;
      line-height: 1.2;
    }
    .signature-line {
      width: 346px;
      border-top: 1.5px solid #002B5E;
      margin: 6px auto;
    }    .signature-name {
      font-size: 11pt;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.5px;
      color: #002B5E;
      margin: 0;
      padding: 0;
      line-height: 1.2;
    }
    .signature-cpf {
      font-size: 9.5pt;
      color: #5A6B82;
      font-family: monospace;
      font-weight: 600;
      margin: 2px 0 0 0;
      padding: 0;
      line-height: 1.2;
    }
    .signature-role {
      font-size: 9pt;
      color: #5A6B82;
      font-weight: 500;
      margin: 2px 0 0 0;
      padding: 0;
      line-height: 1.2;
    }
    .footer-note {
      margin-top: 24px;
      padding-top: 10px;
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
          <div class="header-tag">${dados.cabecalhoTag?.trim() || 'Edital Oficial de Convocação'}</div>
          <h1 class="condo-title">${dados.cabecalhoCondominio?.trim() || dados.nomeCondominio}</h1>
         <p class="header-sub">${dados.cabecalhoSubtitulo?.trim() || 'Assembleia Geral de Condôminos'}</p>
       </div>
        <div class="emission-badge">
          <div><strong>Emissão desta via:</strong> ${dataHoje}</div>
          <div>${horaHoje}</div>
          <div style="margin-top: 3px; color: #0066FF; font-weight: bold;">${dados.segundaVia ? '2ª VIA / CÓPIA' : 'VIA OFICIAL'}</div>
          ${rotuloComplementarHeader}
        </div>
      </div>
    </header>

    <div class="doc-headline">
      <h2>${dados.titulo}</h2>
      ${renderSubtituloHeadline}
      ${rotuloComplementarHeadline}
    </div>

    <div class="text-body rendered-document-html">
      ${converterTextoParaHtmlSeguro(dados.textoAbertura)}
    </div>

    ${
      dados.complementar
        ? `
    <div class="box-condicoes">
      <div><strong>• Data da Assembleia:</strong> ${quadroDataAssembleia}</div>
      ${quadroEncerramento}
      <div><strong>• Local e Plataforma:</strong> ${dados.localTexto || 'Salão de Festas / Plataforma Virtual Koinon'}</div>
    </div>

    ${secaoHibridoRender}
    ${secaoOrdemTituloRender}
    ${secaoOrdemTextoRender}
    ${secaoInstrucoesRender}
    ${secaoValidadeRender}
    ${secaoDocumentosRender}
    `
        : `
    <div class="box-condicoes">
      <div><strong>• Data da Assembleia:</strong> ${dados.dataAssembleia || 'Conforme cronograma da assembleia'}</div>
      <div><strong>• 1ª Convocação:</strong> às ${dados.primeiraConvocacao || '19:00'} horas (com quórum regimental da Convenção).</div>
      <div><strong>• 2ª Convocação:</strong> às ${dados.segundaConvocacao || '19:30'} horas (com qualquer número de condôminos presentes).</div>
      <div><strong>• Local e Plataforma:</strong> ${dados.localTexto || 'Salão de Festas / Plataforma Virtual Koinon'}</div>
    </div>

    <div class="section-title">Ordem do Dia / Pauta de Deliberações</div>
    <div style="font-size: 10.5pt; margin-bottom: 12px;">
      ${pautaRender}
    </div>

    <div class="section-title">Disposições Gerais e Instruções aos Condôminos</div>
    <div class="text-body rendered-document-html" style="font-size: 10pt; color: #334155; margin-bottom: 8px;">
      ${converterTextoParaHtmlSeguro(dados.disposicoesGerais)}
    </div>
    `
    }

    ${
      dados.regrasParticipacao && dados.regrasParticipacao.trim().length > 0
        ? `
      <div class="section-title">Regras Regimentais e Legais de Participação</div>
      <div class="text-body rendered-document-html" style="font-size: 9.5pt; color: #475569; margin-bottom: 10px;">
        ${converterTextoParaHtmlSeguro(dados.regrasParticipacao)}
      </div>
    `
        : ''
    }

    ${
      dados.textoProcuracao && dados.textoProcuracao.trim().length > 0
        ? `
      <div class="section-title">Procurações</div>
      <div class="text-body rendered-document-html" style="font-size: 10pt; color: #334155; margin-bottom: 10px;">
        ${converterTextoParaHtmlSeguro(dados.textoProcuracao)}
      </div>
    `
        : ''
    }

    ${
      dados.mencaoNormativaConvocacaoEletronica?.trim()
        ? `<div class="text-body rendered-document-html" style="font-size: 9.5pt; color: #475569; margin-bottom: 10px;">
             ${converterTextoParaHtmlSeguro(dados.mencaoNormativaConvocacaoEletronica)}
           </div>`
        : ''
    }

    ${blocoInstrucoesAcesso}

    ${fraseAdocao}

    ${
      dados.localDataConvocacao && dados.localDataConvocacao.trim().length > 0
        ? `<div style="margin: 16px 0 0 0; font-size: 10.5pt; color: #1E293B;">
             ${converterTextoParaHtmlSeguro(dados.localDataConvocacao)}
           </div>`
        : ''
    }

    <div class="signature-area">
      <div class="signature-box">
        ${areaGraficaAssinatura}
        <div class="signature-line"></div>
        <div class="signature-name">${dados.sindicoNome || 'Síndico(a) / Mesa Diretora'}</div>
        ${dados.sindicoCpf ? `<div class="signature-cpf">CPF: ${dados.sindicoCpf}</div>` : ''}
        <div class="signature-role">${dados.cargoConvocante || `Representante Legal do ${dados.nomeCondominio}`}</div>
      </div>

      ${seloAssinatura}
    </div>

    ${
      dados.impressaoLimpa
        ? ''
        : dados.viaZapsign
          ? `<div style="margin-top: 10px; font-size: 8pt; color: #5A6B82; font-style: italic;">
             Nota: esta via destina-se à assinatura eletrônica via plataforma ZapSign (assinatura eletrônica simples). Após a conclusão, o PDF assinado pela ZapSign passa a ser a via oficial, com hash SHA-256 registrado no documento.
           </div>`
          : ''
    }

    <div class="footer-note">
      Documento gerado${
        dados.impressaoLimpa ? '' : ' eletronicamente'
      } pela Plataforma Virtual Koinon.<br>
      ${
        dados.impressaoLimpa
          ? ''
          : dados.viaZapsign
            ? `Hash da urna (SHA-256): <span style="font-family: monospace;">${dados.hashAssinatura || '—'}</span>`
            : 'A autenticidade deste edital pode ser confirmada por meio do hash SHA-256 e da chave de assinatura criptográfica.'
      }
      <div>
        <span class="seal-a3one">
          <strong>KOINON</strong> • uma solução <span class="brand-a3one">A3ONE</span>
        </span>
      </div>
    </div>
  </div>
</body>
</html>`
}

/**
 * Abre a janela de visualização dedicada e dispara o print/salvar em PDF
 */
export function imprimirOuBaixarPdfEdital(dados: DadosEditalPdf): void {
  const html = gerarHtmlDocumentoEdital(dados)
  const janela = window.open('', '_blank', 'width=900,height=1000')

  if (!janela) {
    alert(
      'O navegador bloqueou a abertura da janela do documento. Por favor, permita pop-ups para este site.',
    )
    return
  }

  janela.document.open()
  janela.document.write(html)
  janela.document.close()

  // Aguardar carregamento de imagens/fontes antes de chamar print
  janela.focus()
  setTimeout(() => {
    janela.print()
  }, 400)
}
