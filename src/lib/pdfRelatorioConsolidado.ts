import logoA3OneOficial from '@/assets/a3one-solucoes-integradas-2-5349d.png'
import type {
  ApuracaoResponse,
  DeliberacaoRecord,
  UnidadeRecord,
  AssinaturaDocumentoRecord,
  LancamentoFisicoRecord,
} from '@/lib/api'
import { formatarCpf } from '@/lib/cpf'
import { decidirResultadoItemPauta, rotularItemPauta } from '@/lib/tituloItemPauta'
import { apurarEleicaoPorCargo } from '@/lib/eleicaoPorCargo'
import { formatarPercentualPtBr } from '@/lib/eleicaoCabine'
import { itemEhInformativo } from '@/lib/api'
import { consolidarItemApuracao } from '@/lib/consolidacaoApuracao'
import { FUSO_BRASILIA } from '@/lib/dataHoraBrasilia'

export interface DadosRelatorioConsolidadoPdf {
  nomeCondominio: string
  logoUrl?: string
  rotuloUnidade?: string
  deliberacao: DeliberacaoRecord
  apuracao: ApuracaoResponse['apuracao']
  unidades: UnidadeRecord[]
  /**
   * Lançamentos físicos da mesa (migration 0053/0055) — consolidados com as
   * cédulas digitais no PDF, mesmo critério da Apuração ao Vivo
   * (ApuracaoAoVivo.tsx). Os votos POR CANDIDATO já vêm consolidados no
   * item.porCandidato do hook apuracao_boletim.js — nunca somar de novo.
   */
  lancamentosFisicos?: LancamentoFisicoRecord[]
  assinaturas?: AssinaturaDocumentoRecord[]
  solicitanteNome?: string
}

function escapeHtml(text?: string | null): string {
  if (text === null || text === undefined) return ''
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function formatarDataHora(isoDate?: string): string {
  if (!isoDate) return 'Não informada'
  try {
    const d = new Date(isoDate)
    return d.toLocaleString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      // Somente EXIBIÇÃO: os timestamps gravados estão em UTC — exibir no
      // fuso de Brasília (mesmo padrão das telas corrigidas em v0.0.422/423).
      timeZone: FUSO_BRASILIA,
    })
  } catch {
    return escapeHtml(isoDate)
  }
}

export function gerarHtmlRelatorioConsolidado(dados: DadosRelatorioConsolidadoPdf): string {
  const agora = new Date()
  const dataHoje = agora.toLocaleDateString('pt-BR', { timeZone: FUSO_BRASILIA })
  const horaHoje = agora.toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: FUSO_BRASILIA,
  })

  const rotulo = dados.rotuloUnidade || 'Unidade'
  const totalElegiveis =
    dados.unidades.length > 0 ? dados.unidades.length : dados.apuracao.totalUnidadesElegiveis || 0
  // Total de PARTICIPANTES = presenças registradas pela mesa (presencial +
  // remoto, collection presencas) — NUNCA comparecimentos (que só contam quem
  // votou online). Fallback ao totalComparecimentos apenas para assembleias
  // antigas sem nenhuma presença registrada.
  const totalParticipantes =
    dados.apuracao.presencas.total || dados.apuracao.totalComparecimentos || 0
  const taxaParticipacao = formatarPercentualPtBr(totalParticipantes, totalElegiveis)
  // Quórum de instalação (1ª chamada) = 50% das unidades aptas — NÃO o campo
  // quorum_instalacao da deliberação (seed "50% + 1", ex.: 27 para 52 unidades).
  // O campo só entra como fallback quando não há unidades carregadas.
  const primeiraChamada =
    totalElegiveis > 0 ? Math.floor(totalElegiveis / 2) : dados.deliberacao.quorum_instalacao || 0
  const quorumAtendido = primeiraChamada > 0 && totalParticipantes >= primeiraChamada
  // Chamada em que a assembleia se instalou: a deliberação não tem campo
  // próprio, então deriva da realidade — participantes abaixo da 1ª chamada
  // ⇒ instalada em 2ª chamada com os presentes (ex.: 17 < 26 ⇒ 2ª chamada).
  const instalouSegundaChamada = totalParticipantes > 0 && !quorumAtendido

  const presencial = dados.apuracao.presencas.presencial || 0
  const remoto = dados.apuracao.presencas.remoto || 0

  const presMesa = dados.deliberacao.mesa_presidente_nome || 'Presidente da Mesa Diretora'
  const presCpf = dados.deliberacao.mesa_presidente_cpf
    ? ` (CPF: ${formatarCpf(dados.deliberacao.mesa_presidente_cpf)})`
    : ''
  const secMesa = dados.deliberacao.mesa_secretario_nome || 'Secretário(a) dos Trabalhos'
  const secCpf = dados.deliberacao.mesa_secretario_cpf
    ? ` (CPF: ${formatarCpf(dados.deliberacao.mesa_secretario_cpf)})`
    : ''

  const hashUrna =
    dados.apuracao.hashRaizUrna || dados.deliberacao.hash_raiz || 'Em apuração pela Mesa Diretora'
  const integridadeOk = dados.apuracao.integridadeMatematica

  // Lançamentos físicos por item — a CONSOLIDAÇÃO (digital + físico) vem da
  // FONTE ÚNICA consolidacaoApuracao.ts, a mesma usada pelo painel "Matérias
  // Deliberadas" (/mesa/relatorios). Nunca uma segunda implementação.

  // Linhas dos itens de pauta. Item "informativo (não deliberativo)"
  // (migration 0063) NÃO recebe voto e fica FORA do relatório — mesma regra
  // da ata, boletim e Apuração ao Vivo. O filtro é aplicado UMA vez aqui e o
  // resultado alimenta TANTO o título da seção (contagem de matérias) quanto
  // os quadros — nunca usar apuracao.itens cru (o item informativo não pode
  // aparecer em quadro de resultado nenhum).
  const itensApurados = dados.apuracao.itens.filter((item) => !itemEhInformativo(item))
  const itensHtml = itensApurados
    .map((item, idx) => {
      // Consolidação digital + físico (cédulas com opção vazia — ex. cédula
      // legada ZJAJUZN9 — NÃO entram: o total é a soma dos votos apurados).
      const c = consolidarItemApuracao(item, dados.lancamentosFisicos)
      // Houve lançamento físico da mesa NESTE item (rótulo "Urna digital +
      // lançamento físico da mesa" no total do quadro regular).
      const fisico = (dados.lancamentosFisicos || []).some((l) => l.item === item.id)
      const fav = c.fav
      const cont = c.cont
      const abst = c.abst
      const nulo = c.nulo
      const branco = c.branco
      const totalItem = c.total

      // Item de ELEIÇÃO (migration 0054): quadro por candidato agrupado por
      // cargo, idêntico à Apuração ao Vivo. porCandidato já vem consolidado
      // (digital + lançamento físico) do hook apuracao_boletim.js.
      const ehEleicao = c.ehEleicao
      const cargos = c.cargos
      const empateEleicao = c.empateEleicao
      const eleitosTotal = c.eleitosTotal
      const temVotosEleicao = c.temVotosEleicao

      const resultado = decidirResultadoItemPauta({
        votos: { favoravel: fav, contrario: cont, abstencao: abst, nulo, branco, total: totalItem },
      })
      const badgeBase =
        'padding: 3px 8px; border-radius: 4px; font-weight: 700; font-size: 8pt; text-transform: uppercase;'
      const badgeResultado = ehEleicao
        ? !temVotosEleicao
          ? `<span style="background: #F1F5F9; color: #475569; border: 1px solid #CBD5E1; ${badgeBase}">Sem votos registrados</span>`
          : empateEleicao
            ? `<span style="background: #FFFBEB; color: #B45309; border: 1px solid #FCD34D; ${badgeBase}">Empate na última vaga</span>`
            : `<span style="background: #ECFDF5; color: #047857; border: 1px solid #A7F3D0; ${badgeBase}">Eleição apurada — ${eleitosTotal} eleito(s)</span>`
        : resultado === 'aprovado'
          ? `<span style="background: #ECFDF5; color: #047857; border: 1px solid #A7F3D0; ${badgeBase}">Aprovado</span>`
          : resultado === 'rejeitado'
            ? `<span style="background: #FEF2F2; color: #B91C1C; border: 1px solid #FECACA; ${badgeBase}">Rejeitado</span>`
            : `<span style="background: #F1F5F9; color: #475569; border: 1px solid #CBD5E1; ${badgeBase}">Sem votos registrados</span>`

      // Quadro por candidato, agrupado por cargo (mesma apuração da tela:
      // apurarEleicaoPorCargo — eleitos = N mais votados dentro das vagas).
      const quadroEleicaoHtml = ehEleicao
        ? cargos
            .map((cargo) => {
              const linhas = cargo.situacoes
                .map((s) => {
                  // Percentual do candidato sobre o TOTAL de votos válidos da
                  // eleição (= total de participantes, 17 votantes = 100%) —
                  // mesma regra da Apuração ao Vivo e do Boletim de Urna.
                  // Nunca sobre a somatória de votos do cargo (36).
                  const pct = formatarPercentualPtBr(s.total, totalParticipantes)
                  const fundo = s.empate ? '#FFFBEB' : s.eleito ? '#ECFDF5' : '#FFFFFF'
                  const situacao = s.empate
                    ? 'EMPATE — decisão da mesa'
                    : s.eleito
                      ? 'ELEITO'
                      : 'Não eleito'
                  const corSituacao = s.empate ? '#B45309' : s.eleito ? '#047857' : '#64748B'
                  return `
                <tr style="background: ${fundo};">
                  <td style="padding: 4px 6px; border: 1px solid #E2E8F0; font-weight: 600;">${escapeHtml(s.nome)}</td>
                  <td style="padding: 4px 6px; border: 1px solid #E2E8F0; text-align: center; font-weight: 700;">${s.total}</td>
                  <td style="padding: 4px 6px; border: 1px solid #E2E8F0; text-align: center;">${pct}</td>
                  <td style="padding: 4px 6px; border: 1px solid #E2E8F0; text-align: center; font-weight: 700; color: ${corSituacao}; font-size: 8pt;">${situacao}</td>
                </tr>`
                })
                .join('')
              return `
            <div style="margin-bottom: 8px;">
              <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 4px;">
                <span style="font-weight: 700; color: #002B5E; text-transform: uppercase; font-size: 8pt;">${escapeHtml(cargo.cargo)}</span>
                <span style="font-size: 7.5pt; color: #475569;">${cargo.vagas} vaga(s) • ${cargo.eleitosCount} eleito(s)</span>
              </div>
              <table>
                <thead>
                  <tr style="background: #F8FAFC; color: #334155; text-align: left;">
                    <th style="padding: 4px 6px; border: 1px solid #E2E8F0;">Candidato</th>
                    <th style="padding: 4px 6px; border: 1px solid #E2E8F0; text-align: center; width: 60px;">Votos</th>
                    <th style="padding: 4px 6px; border: 1px solid #E2E8F0; text-align: center; width: 60px;">%</th>
                    <th style="padding: 4px 6px; border: 1px solid #E2E8F0; text-align: center; width: 150px;">Situação</th>
                  </tr>
                </thead>
                <tbody>
                  ${linhas}
                </tbody>
              </table>
            </div>`
            })
            .join('') +
          `${
            empateEleicao
              ? `<div style="background: #FFFBEB; border: 1px solid #FCD34D; border-radius: 4px; padding: 8px 10px; margin-bottom: 8px; font-size: 8.5pt; color: #92400E;">
                   <strong>Empate na disputa da última vaga</strong> — a mesa diretora deve decidir o desempate conforme o regimento.
                 </div>`
              : ''
          }
          ${
            abst > 0
              ? `<div style="font-size: 8pt; color: #64748B; margin-top: 4px;">${abst} abstenção(ões) — não computa para o resultado da eleição.</div>`
              : ''
          }`
        : ''
      const pctFav = formatarPercentualPtBr(fav, totalItem)
      const pctCont = formatarPercentualPtBr(cont, totalItem)
      const pctAbst = formatarPercentualPtBr(abst, totalItem)
      // Largura da barra em percentual NUMÉRICO (0–100). formatarPercentualPtBr
      // já devolve "70,59%" — usá-lo em width gerava CSS inválido ("70,59%%")
      // e TODAS as barras apareciam 100% cheias, inclusive opções com 0 voto.
      const larguraBarra = (v: number) =>
        totalItem > 0 ? Math.max(0, Math.min(100, (v / totalItem) * 100)) : 0

      const quadroRegularHtml = `
        <table style="width: 100%; border-collapse: collapse; font-size: 8.5pt;">
          <thead>
            <tr style="background: #F8FAFC; color: #334155; text-align: left;">
              <th style="padding: 4px 6px; border: 1px solid #E2E8F0;">Opção</th>
              <th style="padding: 4px 6px; border: 1px solid #E2E8F0; text-align: center; width: 60px;">Votos</th>
              <th style="padding: 4px 6px; border: 1px solid #E2E8F0; text-align: center; width: 60px;">%</th>
              <th style="padding: 4px 6px; border: 1px solid #E2E8F0;">Distribuição</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td style="padding: 4px 6px; border: 1px solid #E2E8F0; font-weight: 600; color: #047857;">Favorável (Sim)</td>
              <td style="padding: 4px 6px; border: 1px solid #E2E8F0; text-align: center; font-weight: 700;">${fav}</td>
              <td style="padding: 4px 6px; border: 1px solid #E2E8F0; text-align: center;">${pctFav}</td>
              <td style="padding: 4px 6px; border: 1px solid #E2E8F0;">
                <div style="background: #E2E8F0; height: 8px; border-radius: 2px; overflow: hidden;">
                  <div style="background: #047857; height: 100%; width: ${larguraBarra(fav)}%;"></div>
                </div>
              </td>
            </tr>
            <tr>
              <td style="padding: 4px 6px; border: 1px solid #E2E8F0; font-weight: 600; color: #B91C1C;">Contrário (Não)</td>
              <td style="padding: 4px 6px; border: 1px solid #E2E8F0; text-align: center; font-weight: 700;">${cont}</td>
              <td style="padding: 4px 6px; border: 1px solid #E2E8F0; text-align: center;">${pctCont}</td>
              <td style="padding: 4px 6px; border: 1px solid #E2E8F0;">
                <div style="background: #E2E8F0; height: 8px; border-radius: 2px; overflow: hidden;">
                  <div style="background: #B91C1C; height: 100%; width: ${larguraBarra(cont)}%;"></div>
                </div>
              </td>
            </tr>
            <tr>
              <td style="padding: 4px 6px; border: 1px solid #E2E8F0; font-weight: 600; color: #64748B;">Abstenção</td>
              <td style="padding: 4px 6px; border: 1px solid #E2E8F0; text-align: center; font-weight: 700;">${abst}</td>
              <td style="padding: 4px 6px; border: 1px solid #E2E8F0; text-align: center;">${pctAbst}</td>
              <td style="padding: 4px 6px; border: 1px solid #E2E8F0;">
                <div style="background: #E2E8F0; height: 8px; border-radius: 2px; overflow: hidden;">
                  <div style="background: #64748B; height: 100%; width: ${larguraBarra(abst)}%;"></div>
                </div>
              </td>
            </tr>
            ${
              nulo > 0 || branco > 0
                ? `
            <tr>
              <td style="padding: 4px 6px; border: 1px solid #E2E8F0; font-weight: 500; color: #94A3B8;">Outros (Nulos: ${nulo} / Brancos: ${branco})</td>
              <td style="padding: 4px 6px; border: 1px solid #E2E8F0; text-align: center;">${nulo + branco}</td>
              <td style="padding: 4px 6px; border: 1px solid #E2E8F0; text-align: center;">${formatarPercentualPtBr(nulo + branco, totalItem)}</td>
              <td style="padding: 4px 6px; border: 1px solid #E2E8F0;">—</td>
            </tr>`
                : ''
            }
            <tr style="background: #F1F5F9; font-weight: 700;">
              <td style="padding: 4px 6px; border: 1px solid #E2E8F0;">Total de Votos Apurados</td>
              <td style="padding: 4px 6px; border: 1px solid #E2E8F0; text-align: center;">${totalItem}</td>
              <td style="padding: 4px 6px; border: 1px solid #E2E8F0; text-align: center;">100%</td>
              <td style="padding: 4px 6px; border: 1px solid #E2E8F0;">Urna digital${
                fisico ? ' + lançamento físico da mesa' : ''
              }</td>
            </tr>
          </tbody>
        </table>`

      // v0.0.290 — SEM cartão envolvente com borda: o paginador trata caixa com
      // borda/fundo como bloco ATÔMICO (ehCaixaFechada) e o cartão inteiro do
      // item (cabeçalho + todos os quadros de cargo) emigrava para a página
      // seguinte em bloco único — o grande espaço em branco no pé da página 1
      // do relato (a seção 2 inteira começava na página 2).
      // O item agora é um GRUPO de blocos menores: cabeçalho (caixa fechada,
      // atômico — nunca dividido), quadros por cargo / tabela regular (fluem
      // célula a célula, preenchendo o pé da página), nota de empate,
      // abstenções e um divisor de 1px fechando o item. NENHUM wrapper com
      // borda em volta do corpo — qualquer borda/fundo no wrapper o tornaria
      // atômico de novo e reproduziria o espaço vazio.
      const quadroCorpoHtml = ehEleicao ? quadroEleicaoHtml : quadroRegularHtml
      const divisorCabecalho =
        'border-bottom: 1px solid #E2E8F0; padding-bottom: 6px; margin-bottom: 8px;'
      return `
      <div style="margin-bottom: 16px;">
        <div style="${divisorCabecalho} display: flex; justify-content: space-between; align-items: flex-start;">
          <div>
            <div style="font-size: 10pt; font-weight: 700; color: #0F172A;">
              ${escapeHtml(rotularItemPauta(item, idx))}
            </div>
            ${item.texto ? `<div style="font-size: 8.5pt; color: #475569; margin-top: 2px;">${escapeHtml(item.texto)}</div>` : ''}
          </div>
          <div style="text-align: right; min-width: 120px;">
            ${badgeResultado}
            <div style="font-size: 8pt; color: #64748B; margin-top: 4px;">
              Quórum: <strong>${escapeHtml(item.quorum_aplicavel || dados.deliberacao.quorum_materia || 'Maioria Simples')}</strong>
            </div>
          </div>
        </div>

        ${quadroCorpoHtml}
        <div style="height: 1px; border-bottom: 1px solid #E2E8F0;"></div>
      </div>
    `
    })
    .join('')

  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <title>Relatório Consolidado de Assembleia — ${escapeHtml(dados.nomeCondominio)}</title>
  <style>
    /* A numeração real de páginas ("Página X de N") NÃO vem daqui: o CSS
       @page @bottom-center { content: counter(page) } não renderiza no
       Chromium (rodapé saía vazio). Ela é gravada pelo jsPDF em
       gerarPdfRelatorioConsolidadoBytes.ts (getNumberOfPages + setPage + text),
       mesmo pipeline do edital e da lista de presença. */
    @page {
      size: A4 portrait;
      margin: 12mm 14mm 18mm 14mm;
    }
    * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    body {
      /* v0.0.290 — Poppins, a fonte da interface da plataforma (fonte da marca
         Koinon, carregada em index.html). O container de captura replica esta
         família via opt fontFamily de montarContainerCaptura. */
      font-family: "Poppins", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
      color: #0F172A;
      background: #FFFFFF;
      margin: 0;
      padding: 0;
      font-size: 9pt;
      line-height: 1.45;
    }
    .header-bar {
      border-bottom: 3px solid #002B5E;
      padding-bottom: 10px;
      margin-bottom: 12px;
      display: flex;
      justify-content: space-between;
      align-items: center;
    }
    .condo-title {
      font-size: 14pt;
      font-weight: 800;
      color: #002B5E;
      text-transform: uppercase;
      letter-spacing: 0.5px;
    }
    .report-badge {
      display: inline-block;
      background: #0066FF;
      color: #FFFFFF;
      font-size: 7.5pt;
      font-weight: 700;
      /* Respiro vertical e horizontal generoso + white-space: o texto do selo
         não pode tocar nem ser cortado pela borda do retângulo azul no PDF
         (html2canvas pinta 1–2px além do retângulo medido). */
      padding: 6px 14px;
      border-radius: 3px;
      text-transform: uppercase;
      letter-spacing: 0.5px;
      line-height: 1.4;
      white-space: nowrap;
      vertical-align: middle;
    }
    .section-title {
      font-size: 9.5pt;
      font-weight: 800;
      color: #002B5E;
      text-transform: uppercase;
      letter-spacing: 0.5px;
      border-bottom: 1px solid #CBD5E1;
      padding-bottom: 3px;
      margin-top: 14px;
      margin-bottom: 8px;
    }
    .card-grid {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 8px;
      margin-bottom: 12px;
    }
    .stat-card {
      background: #F8FAFC;
      border: 1px solid #E2E8F0;
      border-radius: 4px;
      padding: 8px;
      text-align: center;
    }
    .stat-label {
      font-size: 7.5pt;
      font-weight: 700;
      color: #64748B;
      text-transform: uppercase;
    }
    .stat-value {
      font-size: 13pt;
      font-weight: 800;
      color: #002B5E;
      margin-top: 2px;
    }
    .stat-sub {
      font-size: 7.5pt;
      color: #475569;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 8.5pt;
    }
    th, td {
      border: 1px solid #CBD5E1;
      padding: 5px 8px;
      /* Centralização vertical do conteúdo de TODAS as células de todas as
         grades — antes alinhava na parte inferior da célula. */
      vertical-align: middle;
    }
    th {
      background: #F1F5F9;
      font-weight: 700;
      color: #1E293B;
    }
    .hash-box {
      background: #F8FAFC;
      border: 1px solid #002B5E;
      border-left: 4px solid #0066FF;
      padding: 8px 10px;
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 8pt;
      word-break: break-all;
      margin-top: 4px;
      color: #0F172A;
    }
    .signatures {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 20px;
      margin-top: 24px;
      page-break-inside: avoid;
    }
    .sig-line {
      border-top: 1px solid #0F172A;
      /* Respiro acima e abaixo do texto: a linha do cargo (2ª linha do bloco)
         não pode ser cortada pela borda inferior da célula no html2canvas. */
      padding-top: 6px;
      padding-bottom: 10px;
      text-align: center;
      font-size: 8.5pt;
      line-height: 1.6;
      white-space: nowrap;
      overflow: visible;
    }
    .footer-doc {
      margin-top: 20px;
      border-top: 1px solid #E2E8F0;
      padding-top: 8px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 7.5pt;
      color: #64748B;
      page-break-inside: avoid;
    }
    @media print {
      body { margin: 0; }
    }
  </style>
</head>
<body>

  <!-- Topo -->
  <div class="header-bar">
    <div style="display: flex; align-items: center; gap: 10px;">
      ${dados.logoUrl ? `<img src="${dados.logoUrl}" style="height: 40px; max-width: 80px; object-contain;" alt="Logo" />` : ''}
      <div>
        <div class="condo-title">${escapeHtml(dados.nomeCondominio)}</div>
        <div style="font-size: 8pt; color: #64748B;">Sistema Koinon de Assembleias e Votação Eletrônica</div>
      </div>
    </div>
    <div style="text-align: right;">
      <span class="report-badge">Relatório Consolidado Oficial</span>
      <div style="font-size: 7.5pt; color: #64748B; margin-top: 3px;">
        Emissão: ${dataHoje} às ${horaHoje}
      </div>
    </div>
  </div>

  <!-- Identificação da Assembleia -->
  <!-- v0.0.291 — quadro STATUS em float:right na PRIMEIRA posição do fluxo:
       alinha o seu topo à altura do título (antes ficava alguns px abaixo,
       flex items-start com o bloco esquerdo mais alto) e o TEXTO DA PAUTA flui
       ocupando toda a largura restante, contornando o quadro — sem o retângulo
       vazio do topo direito da página 1. O overflow:hidden no wrapper cria BFC
       e mantém o float dentro do cartão de identificação. O quadro NÃO é bloco
       da paginação (foraDoFluxo ignora float) — o texto ao redor é pintado pelo
       html2canvas na posição real e a fatia vertical não o afeta. -->
  <div style="background: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 4px; padding: 10px; margin-bottom: 12px;">
    <div style="overflow: hidden;">
      <span style="float: right; margin-left: 12px; background: #002B5E; color: #FFFFFF; font-size: 8pt; font-weight: 700; padding: 6px 14px; border-radius: 3px; text-transform: uppercase; line-height: 1.4; white-space: nowrap; display: inline-block;">
        Status: ${escapeHtml(dados.deliberacao.status)}
      </span>
      <div style="font-size: 12pt; font-weight: 800; color: #002B5E;">
        ${escapeHtml(dados.deliberacao.titulo)}
      </div>
      <!-- v0.0.292 — respiro no bloco de texto da pauta: o quadro STATUS flutuante
           é ~4px mais alto que a linha do título; com margin-top: 2px a PRIMEIRA
           linha do parágrafo nascia dentro da faixa vertical do float (encurtada
           pelo desvio e com o topo espremido sob o quadro — o corte do print do
           usuário). O texto sobe "abaixo" do float quando nasce após o seu fundo:
           18px põe a 1ª linha (line-height ~16px) inteira ABAIXO do quadro — sem
           cortes, sem coluna vazia ao lado (o float é baixo, não alto). -->
      <div style="font-size: 8.5pt; color: #475569; margin-top: 18px;">
        ${dados.deliberacao.descricao ? escapeHtml(dados.deliberacao.descricao) : 'Deliberação e escrutínio oficial da assembleia geral condominial.'}
      </div>
    </div>

    <div style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; margin-top: 10px; padding-top: 8px; border-top: 1px solid #E2E8F0; font-size: 8pt;">
      <div>
        <strong style="color: #64748B; text-transform: uppercase;">Período / Data:</strong><br />
        ${formatarDataHora(dados.deliberacao.data_inicio)} até ${formatarDataHora(dados.deliberacao.data_fim)}
      </div>
      <div>
        <strong style="color: #64748B; text-transform: uppercase;">Presidente da Mesa:</strong><br />
        ${escapeHtml(presMesa)}${presCpf}
      </div>
      <div>
        <strong style="color: #64748B; text-transform: uppercase;">Secretário(a) da Mesa:</strong><br />
        ${escapeHtml(secMesa)}${secCpf}
      </div>
    </div>
  </div>

  <!-- Indicadores Principais -->
  <div class="card-grid">
    <div class="stat-card">
      <div class="stat-label">Total de ${escapeHtml(rotulo)}s</div>
      <div class="stat-value">${totalElegiveis}</div>
      <div class="stat-sub">unidades aptas</div>
    </div>
    <div class="stat-card">
      <div class="stat-label">Comparecimento</div>
      <div class="stat-value">${totalParticipantes}</div>
      <div class="stat-sub">${taxaParticipacao} de participação</div>
    </div>
    <div class="stat-card">
      <div class="stat-label">Quórum de Instalação</div>
      <div class="stat-value">${primeiraChamada > 0 ? `${primeiraChamada} un.` : '—'}</div>
      <div class="stat-sub">1ª chamada — 50% das unidades aptas</div>
      <div class="stat-sub" style="color: ${quorumAtendido ? '#047857' : '#B91C1C'}; font-weight: 700;">
        ${
          totalParticipantes <= 0
            ? 'Instalação não registrada'
            : instalouSegundaChamada
              ? `Instalada em 2ª chamada com ${totalParticipantes} participantes`
              : `✓ Instalada em 1ª chamada (${totalParticipantes} participantes)`
        }
      </div>
    </div>
    <div class="stat-card">
      <div class="stat-label">Integridade da Urna</div>
      <div class="stat-value" style="font-size: 11pt; color: ${integridadeOk ? '#047857' : '#B91C1C'};">
        ${integridadeOk ? '100% Válida' : 'Divergência'}
      </div>
      <div class="stat-sub">SHA-256 encadeado</div>
    </div>
  </div>

  <!-- Quadro de Presenças por Canal -->
  <div class="section-title">1. Presenças e Participação por Canal</div>
  <table style="margin-bottom: 12px;">
    <thead>
      <tr>
        <th>Canal de Participação</th>
        <th style="text-align: center; width: 110px;">Unidades Presentes</th>
        <th style="text-align: center; width: 110px;">% sobre Votantes</th>
        <th style="text-align: center; width: 110px;">% do Condomínio</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td><strong>Presencial Físico</strong> (Plenário / Assembleia presencial)</td>
        <td style="text-align: center; font-weight: 700;">${presencial}</td>
        <td style="text-align: center;">${formatarPercentualPtBr(presencial, totalParticipantes)}</td>
        <td style="text-align: center;">${formatarPercentualPtBr(presencial, totalElegiveis)}</td>
      </tr>
      <tr>
        <td><strong>Remoto Eletrônico</strong> (Plataforma Koinon com OTP / 2FA)</td>
        <td style="text-align: center; font-weight: 700;">${remoto}</td>
        <td style="text-align: center;">${formatarPercentualPtBr(remoto, totalParticipantes)}</td>
        <td style="text-align: center;">${formatarPercentualPtBr(remoto, totalElegiveis)}</td>
      </tr>
      <tr style="background: #F8FAFC; font-weight: 700;">
        <td>Total Geral de Comparecimentos</td>
        <td style="text-align: center; color: #002B5E; font-size: 9.5pt;">${totalParticipantes}</td>
        <td style="text-align: center;">100%</td>
        <td style="text-align: center;">${taxaParticipacao}</td>
      </tr>
    </tbody>
  </table>

  <!-- Apuração dos Itens da Pauta -->
  <div class="section-title">2. Apuração e Escrutínio dos Itens de Pauta (${itensApurados.length} matérias)</div>
  ${itensHtml}

  <!-- Integridade Criptográfica e Cadeia de Custódia -->
  <div class="section-title">3. Verificação de Integridade Criptográfica (Urna Eletrônica)</div>
  <div style="background: #F8FAFC; border: 1px solid #CBD5E1; border-radius: 4px; padding: 10px; font-size: 8.5pt;">
    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;">
      <span style="font-weight: 700; color: #002B5E; text-transform: uppercase;">Hash Raiz Imutável (Merkle Root / SHA-256):</span>
      <span style="font-size: 7.5pt; background: ${integridadeOk ? '#ECFDF5' : '#FEF2F2'}; color: ${integridadeOk ? '#047857' : '#B91C1C'}; border: 1px solid ${integridadeOk ? '#A7F3D0' : '#FECACA'}; padding: 2px 6px; border-radius: 3px; font-weight: 700;">
        ${integridadeOk ? '✓ Cadeia Verificada sem Alterações' : '⚠ Análise Requerida'}
      </span>
    </div>
    <div class="hash-box">${escapeHtml(hashUrna)}</div>
    <div style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; margin-top: 8px; font-size: 8pt; color: #475569;">
      <div>• Cédulas depositadas: <strong>${dados.apuracao.totalCedulas}</strong></div>
      <div>• Cédulas esperadas: <strong>${dados.apuracao.esperadoCedulas}</strong></div>
      <div>• Conferência: <strong>${dados.apuracao.totalCedulas === dados.apuracao.esperadoCedulas ? 'Matematicamente Exata' : 'Auditada'}</strong></div>
    </div>
  </div>

  <!-- Assinaturas da Mesa Diretora -->
  <!-- signature-area: o paginador trata o quadro INTEIRO como bloco atômico —
       nunca divide entre páginas (nome/cargo não são cortados pela borda). -->
  <div class="signatures signature-area">
    <div class="sig-line">
      <strong>${escapeHtml(presMesa)}</strong><br />
      Presidente da Mesa Diretora${presCpf}
    </div>
    <div class="sig-line">
      <strong>${escapeHtml(secMesa)}</strong><br />
      Secretário(a) dos Trabalhos${secCpf}
    </div>
  </div>

  <!-- Rodapé Institucional (a numeração de páginas é gravada pelo jsPDF) -->
  <div class="footer-doc">
    <div>
      Koinon — Sistema de Deliberação Eletrônica Condominial • Padrão A3ONE Soluções Integradas
    </div>
    <div style="display: flex; align-items: center; gap: 8px;">
      <img src="${logoA3OneOficial}" style="height: 18px; width: auto;" alt="A3ONE Soluções Integradas" />
    </div>
  </div>

</body>
</html>`
}

/**
 * Gera o Relatório Consolidado em PDF com o pipeline jsPDF do projeto
 * (montarContainerCaptura → capturarContainer → paginarCanvasPorBloco) e
 * dispara o DOWNLOAD do arquivo — com o rodapé real "Página X de N" gravado
 * pelo jsPDF em TODAS as páginas (o @bottom-center/counter(page) do CSS não
 * renderiza no Chromium, rodapé saía vazio).
 *
 * A função continua síncrona do ponto de vista do chamador — a captura/
 * paginação roda assíncrona em segundo plano; erros de geração são
 * sinalizados pelo retorno da promise (o chamador pode aguardá-la).
 */
export function imprimirOuBaixarPdfConsolidado(
  dados: DadosRelatorioConsolidadoPdf,
): Promise<{ nomeArquivo: string; totalPaginas: number }> {
  // Import dinâmico: o gerador de bytes importa gerarHtmlRelatorioConsolidado
  // daqui — o carregamento tardio evita o ciclo de import no bundle.
  return import('@/lib/pdf/gerarPdfRelatorioConsolidadoBytes')
    .then(({ gerarPdfRelatorioConsolidadoBytes }) => gerarPdfRelatorioConsolidadoBytes(dados))
    .then((prova) => {
      const url = URL.createObjectURL(prova.blob)
      const link = document.createElement('a')
      link.href = url
      link.download = prova.nomeArquivo
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)
      setTimeout(() => URL.revokeObjectURL(url), 5000)
      return { nomeArquivo: prova.nomeArquivo, totalPaginas: prova.totalPaginas }
    })
}
