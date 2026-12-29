import React, { useEffect, useState, useMemo } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import {
  api,
  itemEhInformativo,
  normalizarModalidadePresencial,
  normalizarVotosPorCandidato,
  type ApuracaoResponse,
  type DeliberacaoRecord,
  type UnidadeRecord,
  type AssinaturaDocumentoRecord,
  type FormatoAssinatura,
  type LancamentoFisicoRecord,
  type CandidatoEleicao,
  type PresencaRecord,
} from '@/lib/api'
import { useCondoConfig } from '@/context/CondoConfigContext'
import { useAuth } from '@/context/AuthContext'
import { formatarCpf } from '@/lib/cpf'
import { consolidarItemApuracao } from '@/lib/consolidacaoApuracao'
import { consolidarFisicoDoItem } from '@/lib/consolidacaoFisico'
import { apurarEleicaoPorCargo } from '@/lib/eleicaoPorCargo'
import { formatarPercentualPtBr } from '@/lib/eleicaoCabine'
import type { CedulaRecord } from '@/lib/api'
import { apuracaoExibidaBoletim, apurarItensPorSessao } from '@/lib/apuracaoPorSessao'
import { lancamentosDaSessao } from '@/lib/escopoSessaoVotos'
import {
  janelaDaSessao,
  janelaSessaoTextoCurto,
  presencaNaSessao,
  SESSAO_FILTRO_TODAS,
  tituloCurtoSessao,
  type PresencasPorSessao,
} from '@/lib/listaPresencaSessoes'
import type { SessaoAssembleiaRecord } from '@/lib/api'
import { Button } from '@/components/ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { toast } from '@/hooks/use-toast'
import { BlocoAssinaturaCompacto } from '@/components/assinatura/BlocoAssinaturaCompacto'
import { ModalAssinaturaEletronica } from '@/components/assinatura/ModalAssinaturaEletronica'
import { baixarBoletimDocx } from '@/lib/docx/boletimUrnaDocx'
import {
  Printer,
  FileDown,
  ArrowLeft,
  ShieldCheck,
  Building2,
  Calendar,
  Clock,
  MapPin,
  CheckCircle2,
  AlertTriangle,
  FileCheck2,
  Vote,
  PenLine,
} from 'lucide-react'

/**
 * Nome da sessão para o subtítulo do cabeçalho. Quando o título do campo já
 * começa com "Sessão N" (ex.: "Sessão 1 — 16/10/2026 (...)"), usa o título
 * como está, sem antepor outro "Sessão N —" (evita "Sessão 1 — Sessão 1 — ...").
 */
const nomeSessaoSemDuplicar = (s: SessaoAssembleiaRecord): string => {
  const titulo = (s.titulo || '').trim()
  const prefixo = titulo.match(/^Sessão\s+\d+/i)
  if (prefixo) return prefixo[0]
  return tituloCurtoSessao(s)
}

export const BoletimUrnaDocumentoPage: React.FC = () => {
  const { deliberacaoId } = useParams<{ deliberacaoId: string }>()
  const navigate = useNavigate()
  const { nomeCondominio, logoUrl, rotuloUnidade } = useCondoConfig()

  const [boletim, setBoletim] = useState<ApuracaoResponse | null>(null)
  const [deliberacao, setDeliberacao] = useState<DeliberacaoRecord | null>(null)
  const [unidades, setUnidades] = useState<UnidadeRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [erro, setErro] = useState<string | null>(null)
  const { user } = useAuth()
  const [dataEmissao] = useState<Date>(new Date())

  // Assinaturas da Mesa Diretora (Presidente e Secretário)
  const [assinaturaPresidente, setAssinaturaPresidente] =
    useState<AssinaturaDocumentoRecord | null>(null)
  const [assinaturaSecretario, setAssinaturaSecretario] =
    useState<AssinaturaDocumentoRecord | null>(null)
  const [modalAssinaturaMesa, setModalAssinaturaMesa] = useState<
    'mesa_presidente' | 'mesa_secretario' | null
  >(null)
  const [salvandoMesa, setSalvandoMesa] = useState(false)

  // Lançamentos físicos (modalidade_presencial = 'manual', migration 0053)
  const [lancamentosFisicos, setLancamentosFisicos] = useState<LancamentoFisicoRecord[]>([])

  // Trilha da urna (v0.0.447): cédulas digitais — matéria-prima do recálculo
  // POR SESSÃO da apuração (apuracaoPorSessao.ts). Sem sessão selecionada o
  // recálculo é identidade e estas cédulas não alteram número nenhum.
  const [cedulasUrna, setCedulasUrna] = useState<CedulaRecord[]>([])

  // Presenças do escopo (quadro 2 do boletim, v0.0.442) + sessões (art. 1.353)
  const [presencasEscopo, setPresencasEscopo] = useState<PresencaRecord[]>([])
  const [sessoes, setSessoes] = useState<SessaoAssembleiaRecord[]>([])

  // Seletor de sessão do boletim (v0.0.443): com o motor apuracaoPorSessao
  // (v0.0.447) a escolha ESCOPA A APURAÇÃO (cédulas da urna + lançamentos
  // físicos recalcados no cliente, dedupe/escrutínio espelhando o hook
  // apuracao_boletim.js) e, desde a v0.0.448, TAMBÉM o quadro 2 de quórum
  // (presenças reais por sessão, v0.0.442).
  const [sessaoBoletim, setSessaoBoletim] = useState<string>(SESSAO_FILTRO_TODAS)
  const sessaoSelecionada = useMemo(
    () =>
      sessaoBoletim === SESSAO_FILTRO_TODAS
        ? null
        : sessoes.find((s) => s.id === sessaoBoletim) || null,
    [sessaoBoletim, sessoes],
  )
  // Nome da sessão SEM prefixo duplicado: quando o título do campo já começa
  // com "Sessão N", usa o título como está (evita "Sessão 1 — Sessão 1 — ...").
  const subtituloSessaoBoletim = sessaoSelecionada
    ? `Sessão: ${nomeSessaoSemDuplicar(sessaoSelecionada)} — ${janelaSessaoTextoCurto(sessaoSelecionada)}`
    : ''

  useEffect(() => {
    let cancel = false

    const carregarDados = async () => {
      setLoading(true)
      setErro(null)

      try {
        let idAlvo = deliberacaoId

        // Se nenhum ID na URL, buscar a primeira deliberação ou ativa
        if (!idAlvo) {
          const atv = await api.getDeliberacaoAtiva()
          if (atv) {
            idAlvo = atv.id
          } else {
            const todas = await api.getDeliberacoes()
            if (todas.length > 0) {
              idAlvo = todas[0].id
            }
          }
        }

        if (!idAlvo) {
          setErro('Nenhuma deliberação encontrada para emitir o boletim de urna.')
          setLoading(false)
          return
        }

        const [
          boletimData,
          delibData,
          unidadesData,
          assinaturasDoc,
          lancamentosFis,
          presencasData,
          sessoesData,
          cedulasData,
        ] = await Promise.all([
          api.getApuracao(idAlvo),
          api.getDeliberacao(idAlvo).catch(() => null),
          api.getUnidades().catch(() => [] as UnidadeRecord[]),
          api.getAssinaturasPorDeliberacao(idAlvo).catch(() => [] as AssinaturaDocumentoRecord[]),
          api.getLancamentosFisicos(idAlvo).catch(() => [] as LancamentoFisicoRecord[]),
          // Fonte do quadro 2 (v0.0.442): presenças reais do escopo, mesma
          // fonte do "Presença por sessão" da ata — nunca comparecimentos
          // (credenciados gerais).
          api.getPresencasPorSessao(idAlvo).catch(() => []),
          api.getSessoes(idAlvo).catch(() => [] as SessaoAssembleiaRecord[]),
          // Trilha da urna (v0.0.447): matéria-prima do recálculo POR SESSÃO
          // da apuração (apuracaoPorSessao.ts). Com 'Todas as sessões' não é
          // usada — identidade, números intactos.
          api.getCedulas(idAlvo).catch(() => [] as CedulaRecord[]),
        ])

        if (cancel) return

        setBoletim(boletimData)
        setDeliberacao(delibData)
        setUnidades(unidadesData)
        setLancamentosFisicos(lancamentosFis)
        setPresencasEscopo(presencasData)
        setSessoes(sessoesData)
        setCedulasUrna(cedulasData)

        const docIdBoletim = `boletim_${idAlvo}`
        const presMesa = assinaturasDoc.find(
          (a) =>
            (a.documento_id === docIdBoletim || a.documento_tipo === 'boletim_urna') &&
            a.tipo === 'mesa_presidente' &&
            a.status === 'valida',
        )
        const secMesa = assinaturasDoc.find(
          (a) =>
            (a.documento_id === docIdBoletim || a.documento_tipo === 'boletim_urna') &&
            a.tipo === 'mesa_secretario' &&
            a.status === 'valida',
        )
        setAssinaturaPresidente(presMesa || null)
        setAssinaturaSecretario(secMesa || null)
      } catch (err) {
        console.error('Erro ao carregar dados do boletim:', err)
        if (!cancel) {
          setErro('Falha ao obter os dados oficiais da apuração e boletim de urna.')
        }
      } finally {
        if (!cancel) {
          setLoading(false)
        }
      }
    }

    carregarDados()

    return () => {
      cancel = true
    }
  }, [deliberacaoId])

  // Total de unidades ativas / elegíveis
  const totalElegiveis = useMemo(() => {
    if (boletim?.apuracao.totalUnidadesElegiveis) {
      return boletim.apuracao.totalUnidadesElegiveis
    }
    const ativas = unidades.filter((u) => u.ativo !== false)
    return ativas.length > 0 ? ativas.length : unidades.length || 52
  }, [boletim, unidades])

  const quorumExigido = useMemo(() => {
    const qInstalacao = deliberacao?.quorum_instalacao || boletim?.deliberacao.quorum_instalacao
    if (qInstalacao && qInstalacao > 0) {
      return `${qInstalacao} unidades (${formatarPercentualPtBr(qInstalacao, totalElegiveis || 0)} das unidades elegíveis)`
    }
    const metade = Math.floor(totalElegiveis / 2) + 1
    return `Maioria absoluta (${metade} de ${totalElegiveis} unidades)`
  }, [deliberacao, boletim, totalElegiveis])

  // v0.0.442 — Quadro 2 usa as PRESENÇAS REAIS do escopo (mesma fonte do
  // "Presença por sessão" da ata: presencaNaSessao, com dedupe de
  // remota_intervalo_removida) — nunca comparecimentos/credenciados gerais.
  // v0.0.448 — a sessão selecionada no seletor ESCOPA TAMBÉM o quadro 2:
  // S1=17, S2=10, S3=3 presenças (mesmo critério da ata). A presença avulsa
  // sem vínculo de sessão (presencial lançada fora de reunião) fica FORA de
  // todos os quadros — inclusive em "Todas as sessões" (30, não 31):
  // presencaNaSessao só aceita sem-vínculo quando há janela de sessão para
  // classificar, e aqui cada registro entra apenas na SUA sessão (vínculo
  // explícito decidindo sozinho) — nada é contado duas vezes nem reclassificado.
  const quadroQuorum = useMemo<PresencasPorSessao>(() => {
    let presencial = 0
    let remoto = 0
    // Sessão selecionada: conta SÓ as presenças dela (vínculo explícito via
    // presencaNaSessao); "Todas as sessões": soma das três sessões (a avulsa
    // sem vínculo fica fora de todos os quadros).
    const escopoSessoes = sessaoSelecionada ? [sessaoSelecionada] : sessoes
    for (const sessao of escopoSessoes) {
      const j = janelaDaSessao(sessao)
      if (!j.abertura) continue
      for (const p of presencasEscopo) {
        if (!presencaNaSessao(p, sessao)) continue
        const tipo = 'forma' in p ? p.forma : p.tipo
        if (tipo === 'presencial' || tipo === 'procuracao') presencial++
        else remoto++
      }
    }
    return { presencial, remoto, total: presencial + remoto }
  }, [presencasEscopo, sessoes, sessaoSelecionada])

  const totalParticipantes = quadroQuorum.total
  const percentualAtingido = formatarPercentualPtBr(totalParticipantes, totalElegiveis)

  /**
   * Apuração exibida (v0.0.447): com uma sessão selecionada, RECALCULA os
   * votos por item restritos ao escopo da sessão (cédulas da urna +
   * lançamentos físicos, motor apuracaoPorSessao.ts — dedupe por unidade,
   * escrutínio por opção, modos físicos individual/totais/legado). Com
   * 'Todas as sessões' devolve a apuração do hook INTACTA (identidade —
   * números de antes, regressão zero).
   */
  const boletimExibido = useMemo(
    () =>
      boletim
        ? apuracaoExibidaBoletim(
            boletim,
            cedulasUrna,
            lancamentosFisicos,
            sessaoSelecionada,
            sessoes,
            deliberacao,
          )
        : null,
    [boletim, cedulasUrna, lancamentosFisicos, sessaoSelecionada, sessoes, deliberacao],
  )
  // Todos os quadros de VOTO do boletim (seções 3 e 5) consomem este alias —
  // nunca o estado bruto `boletim` diretamente.
  const apuracaoExibida = boletimExibido

  /**
   * Lançamentos físicos do ESCOPO da sessão selecionada (identidade = todos
   * quando nenhuma sessão escolhida): alimenta a consolidação digital+físico
   * e o rótulo "Urna digital + lançamento físico da mesa" — na sessão, só o
   * que foi lançado na reunião daquela sessão.
   */
  const lancamentosEscopo = useMemo(
    () => lancamentosDaSessao(lancamentosFisicos, sessaoSelecionada, sessoes, deliberacao),
    [lancamentosFisicos, sessaoSelecionada, sessoes, deliberacao],
  )

  /** Itens da apuração EXIBIDA (escopados quando há sessão selecionada). */
  const itensApuracaoExibida = apuracaoExibida?.apuracao.itens ?? []

  /**
   * Consolidação digital + físico por item (migration 0053): soma os votos da
   * urna eletrônica (voto remoto e/ou estação presencial) com os totais das
   * cédulas de papel lançados pela mesa (modalidade 'manual'). Com sessão
   * selecionada trabalha sobre os itens RECALCADOS e os lançamentos DO ESCOPO
   * — item.votos já inclui o físico do escopo (mesma regra do hook).
   */
  const consolidacaoPorItem = useMemo(() => {
    const porItem = new Map<
      string,
      {
        digital: { favoravel: number; contrario: number; abstencao: number }
        fisico: { favoraveis: number; contrarios: number; abstencoes: number }
        lancamento?: LancamentoFisicoRecord
        // Eleição: consolidado por candidato (hook), físico por candidato
        // (lançamentos) e digital = consolidado − físico
        eleicao: boolean
        candidatos: CandidatoEleicao[]
        porCandidatoConsolidado: number[]
        porCandidatoFisico: number[]
      }
    >()
    if (!boletim) return porItem
    for (const item of itensApuracaoExibida) {
      const ehEleicao =
        item.tipo_eleicao === 'eleicao' &&
        Array.isArray(item.candidatos_eleicao) &&
        item.candidatos_eleicao.length > 0
      const pc = Array.isArray(item.porCandidato) ? item.porCandidato : []
      // Físico = somatório de TODOS os lançamentos DO ESCOPO do item (0065:
      // individuais + totais) — consolidarFisicoDoItem, mesma regra do hook
      // apuracao_boletim.js. O loop antigo sobrescrevia a cada lançamento
      // (last-wins) e ignorava o voto individual, inflando o Digital.
      const fis = consolidarFisicoDoItem(item, lancamentosEscopo)
      // item.votos (hook ou recálculo por sessão) JÁ inclui os lançamentos
      // físicos do escopo — Digital exibida = votos − físico do escopo.
      porItem.set(item.id, {
        digital: {
          favoravel: Math.max(0, (item.votos.favoravel || 0) - fis.favoraveis),
          contrario: Math.max(0, (item.votos.contrario || 0) - fis.contrarios),
          abstencao: Math.max(0, (item.votos.abstencao || 0) - fis.abstencoes),
        },
        fisico: {
          favoraveis: fis.favoraveis,
          contrarios: fis.contrarios,
          abstencoes: fis.abstencoes,
        },
        lancamento: lancamentosEscopo.find((l) => l.item === item.id),
        eleicao: ehEleicao,
        candidatos: ehEleicao ? item.candidatos_eleicao : [],
        porCandidatoConsolidado: pc.map((p) => p.total || 0),
        porCandidatoFisico: ehEleicao ? [...fis.porCandidato] : [],
      })
    }
    return porItem
  }, [boletim, itensApuracaoExibida, lancamentosEscopo])

  const temLancamentosFisicos = lancamentosEscopo.length > 0
  const modalidadePresencialAtual = normalizarModalidadePresencial(
    deliberacao?.modalidade_presencial ?? boletim?.deliberacao.modalidade_presencial,
  )

  // Itens deliberativos do boletim. Item "informativo (não deliberativo)"
  // (migration 0063) NÃO recebe voto e fica FORA de quadro de resultado
  // nenhum — mesma regra do hook apuracao_boletim.js v0.0.286 (contagem de
  // cédulas), Auditoria, Relatórios e Relatório Consolidado em PDF.
  const itensApuradosBoletim = useMemo(
    () => itensApuracaoExibida.filter((item) => !itemEhInformativo(item)),
    [itensApuracaoExibida],
  )

  const handlePrint = () => {
    window.print()
  }

  // Exportação .docx (Word): mesmo conteúdo do PDF/impresso, gerado no
  // navegador pelo gerador OOXML nativo do projeto (docx/boletimUrnaDocx.ts,
  // mesmo gerador do roteiroDocx) — sem dependência nova e sem servidor.
  const [gerandoDocx, setGerandoDocx] = useState(false)
  const handleBaixarDocx = async () => {
    if (!boletimExibido) return
    setGerandoDocx(true)
    try {
      await baixarBoletimDocx(
        {
          // Apuração do ESCOPO da sessão selecionada (identidade = a do hook)
          // e lançamentos do escopo — .docx espelha o documento exibido.
          boletim: boletimExibido,
          deliberacao,
          lancamentosFisicos: lancamentosEscopo,
          assinaturaPresidente,
          assinaturaSecretario,
          nomeCondominio: nomeCondominio || 'Condomínio',
          rotuloUnidade,
          totalElegiveis,
          quadroQuorum,
          dataEmissao,
        },
        `boletim-urna-${deliberacao?.id || boletim.deliberacao.id}.docx`,
      )
      toast({
        title: 'Boletim exportado em .docx',
        description: 'Arquivo Word gerado com o mesmo conteúdo do documento oficial.',
      })
    } catch (err) {
      console.error('Erro ao gerar .docx do boletim:', err)
      toast({
        title: 'Erro ao gerar o arquivo .docx',
        description: 'Tente novamente ou use a opção de impressão em PDF.',
        variant: 'destructive',
      })
    } finally {
      setGerandoDocx(false)
    }
  }

  // Hash SHA-256 no browser
  const calcularSha256 = async (texto: string): Promise<string> => {
    const encoder = new TextEncoder()
    const data = encoder.encode(texto)
    const hashBuffer = await crypto.subtle.digest('SHA-256', data)
    return Array.from(new Uint8Array(hashBuffer))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')
  }

  // Assinar como Mesa Diretora (Presidente ou Secretário)
  const handleConfirmarAssinaturaMesa = async (dados: {
    nome: string
    cpf: string
    cargo?: string
    formato: FormatoAssinatura
    assinaturaVisual?: string
    assinaturaTexto?: string
  }) => {
    const targetDelibId = deliberacao?.id || boletim?.deliberacao.id
    if (!targetDelibId || !modalAssinaturaMesa) return

    setSalvandoMesa(true)
    try {
      const dataHoraIso = new Date().toISOString()
      const docId = `boletim_${targetDelibId}`

      const payloadHash = JSON.stringify({
        deliberacaoId: targetDelibId,
        tipoDocumento: 'boletim_urna',
        cargoMesa: modalAssinaturaMesa,
        nome: dados.nome,
        cpf: dados.cpf,
        hashRaizUrna: boletim?.apuracao.hashRaizUrna || deliberacao?.hash_raiz || '',
        totalCedulas: boletim?.apuracao.totalCedulas || 0,
        momentoAssinatura: dataHoraIso,
      })

      const hash = await calcularSha256(payloadHash)

      const reg = await api.registrarAssinaturaDocumento({
        documento_id: docId,
        documento_tipo: 'boletim_urna',
        deliberacao: targetDelibId,
        assinante_nome: dados.nome,
        assinante_cpf: dados.cpf,
        tipo: modalAssinaturaMesa,
        hash_documento: hash,
        data_hora: dataHoraIso,
        usuario: user?.id,
        ip_dispositivo: navigator.userAgent,
        formato_assinatura: dados.formato,
        assinatura_visual: dados.assinaturaVisual,
        assinatura_texto: dados.assinaturaTexto,
      })

      if (modalAssinaturaMesa === 'mesa_presidente') {
        setAssinaturaPresidente(reg)
      } else {
        setAssinaturaSecretario(reg)
      }

      await api.registrarEventoAuditoria({
        evento: 'assinatura_registrada',
        fator: `Mesa Diretora: ${dados.nome} assinou o Boletim de Urna (${modalAssinaturaMesa}) com modo ${dados.formato}`,
        dispositivo: navigator.userAgent,
      })

      setModalAssinaturaMesa(null)
      toast({
        title: 'Assinatura do boletim registrada',
        description: `Carimbo SHA-256 gerado: ${hash.substring(0, 16)}...`,
      })
    } catch (err: any) {
      const isRede =
        !err?.status ||
        err?.status === 0 ||
        err?.message?.includes('Failed to fetch') ||
        err?.message?.includes('NetworkError')
      const msg = isRede
        ? 'Falha de conexão com o servidor. O traço da sua assinatura foi preservado — clique em "Confirmar e Assinar" novamente.'
        : err?.message || 'Falha ao registrar assinatura eletrônica.'
      toast({
        title: 'Erro ao registrar assinatura no boletim',
        description: msg,
        variant: 'destructive',
      })
      throw err
    } finally {
      setSalvandoMesa(false)
    }
  }

  // PocketBase grava timestamps em UTC — exibir sempre no fuso de Brasília
  // (Intl com timeZone explícito, independente do fuso do dispositivo).
  const formatarDataHora = (isoDate?: string, comSegundos?: boolean) => {
    if (!isoDate) return 'Não informada'
    try {
      const d = new Date(isoDate)
      return d.toLocaleString('pt-BR', {
        timeZone: 'America/Sao_Paulo',
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        ...(comSegundos ? { second: '2-digit' } : {}),
      })
    } catch {
      return isoDate
    }
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-100 flex flex-col items-center justify-center p-4">
        <div className="flex flex-col items-center gap-3 bg-white p-8 rounded-lg shadow-sm border border-slate-200">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-slate-900 border-t-transparent" />
          <p className="text-sm font-semibold text-slate-800">
            Gerando documento oficial do Boletim de Urna...
          </p>
          <p className="text-xs text-slate-500">Conferindo integridade da cadeia de custódia</p>
        </div>
      </div>
    )
  }

  if (erro || !boletim) {
    return (
      <div className="min-h-screen bg-slate-100 flex flex-col items-center justify-center p-4">
        <div className="bg-white p-8 rounded-lg shadow-sm border border-slate-200 max-w-md w-full text-center space-y-4">
          <AlertTriangle className="h-10 w-10 text-amber-600 mx-auto" />
          <h2 className="text-lg font-bold text-slate-900">Boletim Não Disponível</h2>
          <p className="text-xs text-slate-600">
            {erro || 'Dados do boletim não puderam ser recuperados.'}
          </p>
          <Button
            onClick={() => navigate('/mesa/auditoria')}
            variant="outline"
            className="w-full text-xs"
          >
            <ArrowLeft className="mr-1.5 h-3.5 w-3.5" /> Voltar para Auditoria
          </Button>
        </div>
      </div>
    )
  }

  // Integridade e total de cédulas (seções 1 e 4) permanecem GLOBAIS (escopo
  // completo da assembleia): apuracaoExibidaBoletim só substitui `itens` —
  // a conferência de custódia da urna não é recortável por sessão.
  const integridadeValida = boletim.apuracao.integridadeMatematica

  // Hash raiz honesto (v0.0.329): numa assembleia sem cédulas digitais o
  // hash_raiz da urna vale a sequência de 64 zeros (urna vazia). Imprimir
  // zeros no documento oficial sugere urna comprometida — quando não há
  // urna digital, o boletim exibe rótulo honesto apontando para a trilha
  // dos lançamentos físicos da mesa (fonte única da apuração).
  const hashUrnaBruto = (boletim.apuracao.hashRaizUrna || deliberacao?.hash_raiz || '').trim()
  const semUrnaDigital = /^0{64}$/.test(hashUrnaBruto)
  const hashUrna = semUrnaDigital ? '' : hashUrnaBruto || '—'

  return (
    <div className="min-h-screen bg-slate-200/70 text-slate-900 print:bg-white print:p-0">
      {/* Barra superior de controle (NÃO APARECE NA IMPRESSÃO) */}
      <header className="sticky top-0 z-20 bg-slate-900 text-white px-4 py-3 shadow-md print:hidden">
        {/* Linha 1: ações alinhadas (voltar, seletor de sessão, exportações).
            Linha 2: informações textuais da exportação, compactas. */}
        <div className="max-w-[210mm] mx-auto flex flex-col gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 flex-wrap">
              <Button
                variant="outline"
                size="sm"
                onClick={() => navigate('/mesa/auditoria')}
                className="bg-slate-800 hover:bg-slate-700 text-slate-100 border-slate-700 text-xs h-8"
              >
                <ArrowLeft className="mr-1.5 h-3.5 w-3.5" /> Voltar à Auditoria
              </Button>

              {/* Seletor de sessão do boletim (alimenta sessaoBoletim). Fica na
                 barra escura, que já é print:hidden — não aparece na impressão. */}
              {sessoes.length > 0 && (
                <Select value={sessaoBoletim} onValueChange={setSessaoBoletim}>
                  <SelectTrigger
                    aria-label="Sessão do boletim"
                    className="bg-slate-800 hover:bg-slate-700 text-slate-100 border-slate-600 text-xs h-8 w-[200px]"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={SESSAO_FILTRO_TODAS}>Todas as sessões</SelectItem>
                    {[...sessoes]
                      .sort((a, b) => (a.numero || 0) - (b.numero || 0))
                      .map((s) => {
                        const abertura = s.abertura_em ? new Date(s.abertura_em) : null
                        const data =
                          abertura && !Number.isNaN(abertura.getTime())
                            ? abertura.toLocaleDateString('pt-BR', {
                                day: '2-digit',
                                month: '2-digit',
                                timeZone: 'America/Sao_Paulo',
                              })
                            : ''
                        return (
                          <SelectItem key={s.id} value={s.id}>
                            {`Sessão ${s.numero}${data ? ` - ${data}` : ''}`}
                          </SelectItem>
                        )
                      })}
                  </SelectContent>
                </Select>
              )}
            </div>

            {/* Escolha do formato de exportação: PDF (impressão nativa do
               navegador) ou .docx (Word editável, download direto). */}
            <div className="flex items-center gap-2 flex-wrap">
              <Button
                size="sm"
                onClick={handlePrint}
                className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs h-8 px-4 gap-1.5 shadow-sm"
              >
                <Printer className="h-3.5 w-3.5" /> Gerar PDF (Imprimir)
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={handleBaixarDocx}
                disabled={gerandoDocx}
                className="bg-slate-800 hover:bg-slate-700 text-slate-100 border-slate-600 font-bold text-xs h-8 px-4 gap-1.5 shadow-sm disabled:opacity-60"
              >
                <FileDown className="h-3.5 w-3.5" />
                {gerandoDocx ? 'Gerando .docx...' : 'Baixar .docx'}
              </Button>
            </div>
          </div>

          <p className="text-[11px] text-slate-400 leading-snug">
            <span className="font-semibold text-slate-200">Exportação:</span> PDF (Imprimir) ou
            .docx (Word) <span className="mx-1">•</span> Formato Folha A4{' '}
            <span className="mx-1">•</span> Padrão Jurídico para Ata de Assembleia
          </p>
        </div>
      </header>

      {/* Conteúdo: Folha A4 Centralizada na tela, somente ela é impressa */}
      <main className="py-8 px-4 flex justify-center print:p-0 print:m-0 print:block">
        <article
          id="boletim-urna-folha"
          className="bg-white text-slate-900 shadow-xl border border-slate-300 w-full max-w-[210mm] min-h-[297mm] p-10 sm:p-12 print:p-6 print:m-0 print:border-none print:shadow-none print:w-full print:max-w-none box-border flex flex-col font-serif"
          style={{ fontFamily: '"Georgia", "Cambria", "Times New Roman", serif' }}
        >
          {/* Topo / Cabeçalho Institucional */}
          <section className="border-b-2 border-slate-900 pb-4">
            <div className="flex items-start justify-between gap-4">
              {/* Logo e Nome do Condomínio */}
              <div className="flex items-center gap-4">
                {logoUrl ? (
                  <img
                    src={logoUrl}
                    alt={`Logo ${nomeCondominio}`}
                    className="h-16 w-16 object-contain rounded border border-slate-200 p-1"
                  />
                ) : (
                  <div className="h-16 w-16 rounded border border-slate-300 flex items-center justify-center bg-slate-50 text-slate-700">
                    <Building2 className="h-8 w-8" />
                  </div>
                )}
                <div>
                  <h1 className="text-lg sm:text-xl font-bold tracking-tight uppercase text-slate-950">
                    {nomeCondominio}
                  </h1>
                  <p className="text-xs text-slate-700 mt-0.5 tracking-wide uppercase font-sans">
                    Sistema de Votação e Deliberação Eletrônica
                  </p>
                  <p className="text-[11px] text-slate-600 font-sans">
                    Documento Oficial Emitido pela Mesa Diretora da Assembleia
                  </p>
                </div>
              </div>

              {/* Selo / Emissão */}
              <div className="text-right font-sans shrink-0">
                <span className="inline-block px-2.5 py-1 text-[10px] font-bold tracking-wider uppercase border border-slate-900 bg-slate-100 text-slate-900">
                  VIA OFICIAL DE ATA
                </span>
                <p className="text-[10px] text-slate-600 mt-1">
                  Emissão:{' '}
                  {dataEmissao.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })} às{' '}
                  {dataEmissao.toLocaleTimeString('pt-BR', {
                    timeZone: 'America/Sao_Paulo',
                    hour: '2-digit',
                    minute: '2-digit',
                    second: '2-digit',
                  })}
                </p>
              </div>
            </div>

            {/* Título Principal do Documento */}
            <div className="text-center mt-4 pt-3 border-t border-slate-300">
              <h2 className="text-xl sm:text-2xl font-bold tracking-wider uppercase text-slate-950 font-serif">
                BOLETIM DE URNA ELETRÔNICA
              </h2>
              <p className="text-sm font-semibold text-slate-800 mt-1">
                {boletim.deliberacao.titulo}
              </p>
              {subtituloSessaoBoletim && (
                <p className="text-xs font-semibold text-slate-700 mt-0.5 font-sans">
                  {subtituloSessaoBoletim}
                </p>
              )}
              <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-1 text-xs text-slate-700 mt-2 font-sans">
                <span className="inline-flex items-center gap-1">
                  <MapPin className="h-3 w-3 text-slate-500" />
                  Plenário Híbrido (Presencial no Salão Social e Remoto Online)
                </span>
                <span className="inline-flex items-center gap-1">
                  <Calendar className="h-3 w-3 text-slate-500" />
                  {/* Abertura = data_inicio (data da REUNIÃO) — nunca cair para
                     created (data de CADASTRO da assembleia no sistema). Se
                     data_inicio estiver vazia, mostra "Não informada". */}
                  Abertura:{' '}
                  {deliberacao?.data_inicio
                    ? formatarDataHora(deliberacao.data_inicio)
                    : 'Não informada'}
                </span>
                {deliberacao?.data_fim && (
                  <span className="inline-flex items-center gap-1">
                    <Clock className="h-3 w-3 text-slate-500" />
                    Encerramento: {formatarDataHora(deliberacao.data_fim)}
                  </span>
                )}
              </div>
            </div>
          </section>

          {/* Dados de Identificação da Deliberação */}
          <section className="my-2 font-sans">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-900 border-b border-slate-300 pb-1 mb-2 flex items-center gap-1.5">
              <FileCheck2 className="h-3.5 w-3.5 text-slate-700" /> 1. Identificação e Parâmetros da
              Deliberação
            </h3>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs items-stretch">
              <div className="p-2.5 border border-slate-300 bg-slate-50/50 h-full">
                <span className="text-[10px] uppercase font-bold text-slate-500 block">
                  Tipo de Cédula
                </span>
                <span className="font-bold text-slate-900 uppercase">
                  {boletim.deliberacao.tipo_cedula === 'secreta'
                    ? 'Secreta (Sigilosa)'
                    : 'Nominal (Aberta)'}
                </span>
              </div>
              <div className="p-2.5 border border-slate-300 bg-slate-50/50 h-full">
                <span className="text-[10px] uppercase font-bold text-slate-500 block">
                  Status da Urna
                </span>
                <span className="font-bold text-slate-900 uppercase">
                  {boletim.deliberacao.status}
                </span>
              </div>
              <div className="p-2.5 border border-slate-300 bg-slate-50/50 h-full">
                <span className="text-[10px] uppercase font-bold text-slate-500 block">
                  Unidades Elegíveis
                </span>
                <span className="font-bold text-slate-900">
                  {totalElegiveis} {rotuloUnidade}s
                </span>
              </div>
              <div className="p-2.5 border border-slate-300 bg-slate-50/50 h-full">
                <span className="text-[10px] uppercase font-bold text-slate-500 block">
                  Quórum Regimental
                </span>
                <span
                  className="font-semibold text-slate-900 block break-words hyphens-auto leading-snug"
                  title={deliberacao?.quorum_materia || quorumExigido}
                >
                  {deliberacao?.quorum_materia || 'Maioria Simples'}
                </span>
              </div>
            </div>

            {deliberacao?.descricao && (
              <div className="mt-2 p-2.5 border border-slate-200 bg-white text-xs text-slate-700 font-serif italic">
                <strong>Objeto / Descrição:</strong> {deliberacao.descricao}
              </div>
            )}
          </section>

          {/* Quadro de Quórum e Comparecimento */}
          <section className="my-2 font-sans">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-900 border-b border-slate-300 pb-1 mb-2 flex items-center gap-1.5">
              <Vote className="h-3.5 w-3.5 text-slate-700" /> 2. Quadro de Quórum e Comparecimento
            </h3>

            <table className="w-full text-xs border-collapse border border-slate-300">
              <thead>
                <tr className="bg-slate-100 text-slate-900 text-left">
                  <th className="border border-slate-300 p-2 font-bold">Canal / Categoria</th>
                  <th className="border border-slate-300 p-2 text-center font-bold">
                    Unidades Presentes
                  </th>
                  <th className="border border-slate-300 p-2 text-center font-bold">
                    % sobre Presentes
                  </th>
                  <th className="border border-slate-300 p-2 text-center font-bold">
                    % do Condomínio ({totalElegiveis})
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className="border border-slate-300 p-2">
                    Presencial Físico (Plenário Social)
                  </td>
                  <td className="border border-slate-300 p-2 text-center font-bold">
                    {quadroQuorum.presencial}
                  </td>
                  <td className="border border-slate-300 p-2 text-center">
                    {formatarPercentualPtBr(quadroQuorum.presencial, totalParticipantes)}
                  </td>
                  <td className="border border-slate-300 p-2 text-center">
                    {formatarPercentualPtBr(quadroQuorum.presencial, totalElegiveis)}
                  </td>
                </tr>
                <tr>
                  <td className="border border-slate-300 p-2">
                    Remoto Eletrônico (Canal Digital Seguro)
                  </td>
                  <td className="border border-slate-300 p-2 text-center font-bold">
                    {quadroQuorum.remoto}
                  </td>
                  <td className="border border-slate-300 p-2 text-center">
                    {formatarPercentualPtBr(quadroQuorum.remoto, totalParticipantes)}
                  </td>
                  <td className="border border-slate-300 p-2 text-center">
                    {formatarPercentualPtBr(quadroQuorum.remoto, totalElegiveis)}
                  </td>
                </tr>
                <tr className="bg-slate-50 font-bold">
                  <td className="border border-slate-300 p-2 text-slate-900">
                    Total de Participantes Registrados
                  </td>
                  <td className="border border-slate-300 p-2 text-center text-slate-900 text-sm">
                    {totalParticipantes}
                  </td>
                  <td className="border border-slate-300 p-2 text-center">100%</td>
                  <td className="border border-slate-300 p-2 text-center">{percentualAtingido}</td>
                </tr>
              </tbody>
            </table>

            <div className="mt-2 text-[11px] text-slate-600 flex flex-wrap items-center justify-between gap-2">
              <span>
                <strong>Quórum de Instalação Mínimo Exigido:</strong> {quorumExigido}
              </span>
              <span>
                <strong>Condição Regimental:</strong>{' '}
                <span className="font-semibold text-slate-900">
                  {quadroQuorum.total >= (deliberacao?.quorum_instalacao || 0)
                    ? 'Quórum Atendido para Votação Válida'
                    : 'Quórum Registrado pela Mesa Diretora'}
                </span>
              </span>
            </div>
          </section>

          {/* Votação Item a Item (Corpo Principal) */}
          <section className="my-2 font-sans">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-900 border-b border-slate-300 pb-1 mb-2 flex items-center justify-between">
              <span className="flex items-center gap-1.5">
                <FileCheck2 className="h-3.5 w-3.5 text-slate-700" /> 3. Apuração dos Itens da Pauta
                Deliberativa
              </span>
              <span className="text-[10px] font-normal text-slate-600">
                Total de matérias deliberativas: {itensApuradosBoletim.length}
              </span>
            </h3>

            {/* Espaço entre itens compactado (space-y-4 → space-y-2) para o
               quadro do item 1 (eleição) começar já na página 1 — pedido do
               usuário, caso mt6dwxfs1t4zj64. */}
            <div className="space-y-2">
              {itensApuradosBoletim.map((item, idx) => {
                // Consolidação DIGITAL + FÍSICO — MESMA função fonte única de
                // Relatórios (/mesa/relatorios), Auditoria e Relatório
                // Consolidado em PDF (consolidacaoApuracao.ts). NUNCA ler
                // item.votos direto aqui: ele traz só as cédulas da urna
                // digital (ex.: 5) e omite o lançamento físico da mesa
                // (ex.: 12 → 17 Sim no caso de teste mt6dwxfs1t4zj64).
                const cons = consolidarItemApuracao(item, lancamentosEscopo)
                // Houve lançamento físico da mesa NESTE item (rótulo "Urna
                // digital + lançamento físico da mesa" no total do quadro).
                const temFisicoNoItem = (lancamentosEscopo || []).some((l) => l.item === item.id)
                const fav = cons.fav
                const cont = cons.cont
                const abst = cons.abst
                const nulo = cons.nulo
                const branco = cons.branco
                // Cédulas ANULADAS pela mesa (migration 0064) — ficam fora do
                // total de votos válidos (consolidarItemApuracao já exclui) e
                // aparecem como linha dedicada no quadro do item.
                const anuladas = cons.anuladas
                const totalItem = cons.total
                // Percentuais de itens REGULARES sobre o TOTAL DE VOTOS APURADOS
                // do item (mesmo denominador da linha "Total de Votos Apurados"),
                // garantindo que nenhuma opção passe de 100%. 2 decimais pt-BR
                // (regra permanente do Koinon — nunca Math.round inteiro).
                const pctFav = formatarPercentualPtBr(fav, totalItem)
                const pctCont = formatarPercentualPtBr(cont, totalItem)
                const pctAbs = formatarPercentualPtBr(abst, totalItem)
                // Largura da barra em percentual NUMÉRICO (0–100). pctFav já é
                // "70,59%" — usá-lo em width gerava CSS inválido ("70,59%%") e
                // TODAS as barras 100% cheias, inclusive opções com 0 voto
                // (mesmo defeito já corrigido no Relatório Consolidado).
                const larguraBarra = (v: number) =>
                  totalItem > 0 ? Math.max(0, Math.min(100, (v / totalItem) * 100)) : 0

                return (
                  <div
                    key={item.id}
                    /* Sem break-inside-avoid: o quadro do item 1 (eleição)
                       é grande — se não couber inteiro, ele DEVE começar na
                       página 1 e continuar na 2 (pedido do usuário, caso
                       mt6dwxfs1t4zj64). Bloco atômico here jogava o quadro
                       inteiro para a página 2, deixando a página 1 vazia. */
                    className="border border-slate-300 p-3 bg-white"
                  >
                    <div className="flex items-start justify-between gap-2 border-b border-slate-200 pb-2 mb-2">
                      <div>
                        <span className="text-[10px] font-bold uppercase bg-slate-900 text-white px-2 py-0.5 tracking-wider inline-block">
                          Item {item.ordem || idx + 1}
                        </span>
                        <h4 className="text-sm font-bold text-slate-950 mt-1 font-serif">
                          {item.titulo}
                        </h4>
                        {item.texto && (
                          <p className="text-xs text-slate-600 mt-0.5 font-serif">{item.texto}</p>
                        )}
                      </div>
                      <div className="text-right text-[11px] text-slate-600 shrink-0">
                        <span>
                          Votos apurados: <strong>{totalItem}</strong>
                        </span>
                        {temFisicoNoItem && (
                          <p className="text-[10px] text-slate-500 font-sans">
                            Urna digital + lançamento físico da mesa
                          </p>
                        )}
                        {item.quorum_aplicavel && (
                          <p className="text-[10px] text-slate-500 font-sans">
                            Exigência: {item.quorum_aplicavel}
                          </p>
                        )}
                      </div>
                    </div>

                    {/* Tabela de Votação do Item */}
                    {cons.ehEleicao ? (
                      (() => {
                        // Quadro por CARGO (mesma apuração da tela e do PDF:
                        // consolidarItemApuracao → apurarEleicaoPorCargo) — os
                        // N mais votados de cada cargo (N = vagas) são eleitos;
                        // cargos não competem entre si. Os totais POR CANDIDATO
                        // já vêm CONSOLIDADOS (digital + físico) do hook
                        // apuracao_boletim.js em item.porCandidato — nunca
                        // somar de novo (regra consolidacaoApuracao.ts).
                        const cand = Array.isArray(item.candidatos_eleicao)
                          ? item.candidatos_eleicao
                          : []
                        const pc = Array.isArray(item.porCandidato) ? item.porCandidato : []
                        const cargos = cons.cargos
                        if (cand.length === 0) return null
                        const mapIndice = new Map<
                          number,
                          (typeof cargos)[number]['situacoes'][number]
                        >()
                        for (const cg of cargos) {
                          for (const s of cg.situacoes) mapIndice.set(s.indice, s)
                        }
                        const empate = cargos.some((cg) => cg.empate)
                        return (
                          <table className="w-full text-xs border-collapse">
                            <thead>
                              <tr className="bg-slate-100 text-slate-800 text-left text-[11px]">
                                <th className="p-1.5 border border-slate-200">Candidato</th>
                                <th className="p-1.5 border border-slate-200">Cargo</th>
                                <th className="p-1.5 border border-slate-200 text-center">Votos</th>
                                <th className="p-1.5 border border-slate-200 text-center">
                                  Percentual
                                </th>
                                <th className="p-1.5 border border-slate-200 text-left">
                                  Resultado
                                </th>
                              </tr>
                            </thead>
                            <tbody>
                              {cand.map((c, i) => {
                                // Total do candidato CONSOLIDADO (digital +
                                // físico) do hook apuracao_boletim.js — mesmo
                                // critério da coluna "Votos" do Relatório
                                // Consolidado em PDF.
                                const qtd = pc[i]?.total || 0
                                // Percentual do candidato sobre o TOTAL DE
                                // PARTICIPANTES (presenças presencial + remoto =
                                // votos válidos da eleição), mesmo critério do
                                // Relatório Consolidado e da Apuração ao Vivo.
                                const pct = formatarPercentualPtBr(qtd, totalParticipantes)
                                const situacao = mapIndice.get(i)
                                const eleito = situacao?.eleito && !situacao?.empate
                                return (
                                  <tr key={`${item.id}-cand-${i}`}>
                                    <td className="p-1.5 border border-slate-200 font-semibold text-slate-900">
                                      {c.nome}
                                    </td>
                                    <td className="p-1.5 border border-slate-200 text-slate-700">
                                      {c.cargo || '—'}
                                    </td>
                                    <td className="p-1.5 border border-slate-200 text-center font-bold text-slate-900">
                                      {qtd}
                                    </td>
                                    <td className="p-1.5 border border-slate-200 text-center font-bold">
                                      {pct}
                                    </td>
                                    <td className="p-1.5 border border-slate-200 text-left">
                                      {situacao?.empate ? (
                                        <span className="font-bold text-amber-700">
                                          Empate — decidir na mesa
                                        </span>
                                      ) : eleito ? (
                                        <span className="font-bold text-slate-950">
                                          Eleito {c.cargo ? `— ${c.cargo}` : ''}
                                        </span>
                                      ) : (
                                        <span className="text-slate-500">Não eleito</span>
                                      )}
                                    </td>
                                  </tr>
                                )
                              })}
                              {(nulo > 0 || branco > 0 || anuladas > 0) && (
                                <tr>
                                  <td
                                    className="p-1.5 border border-slate-200 text-slate-500"
                                    colSpan={2}
                                  >
                                    Outros (nulos: {nulo})
                                  </td>
                                  <td className="p-1.5 border border-slate-200 text-center font-bold text-slate-500">
                                    {nulo}
                                  </td>
                                  <td
                                    className="p-1.5 border border-slate-200 text-center font-bold text-slate-500"
                                    colSpan={2}
                                  >
                                    {formatarPercentualPtBr(nulo, totalItem)}
                                  </td>
                                </tr>
                              )}
                              {branco > 0 && (
                                <tr>
                                  <td
                                    className="p-1.5 border border-slate-200 text-slate-600"
                                    colSpan={2}
                                  >
                                    Votos em branco
                                  </td>
                                  <td className="p-1.5 border border-slate-200 text-center font-bold text-slate-600">
                                    {branco}
                                  </td>
                                  <td
                                    className="p-1.5 border border-slate-200 text-center font-bold text-slate-600"
                                    colSpan={2}
                                  >
                                    {formatarPercentualPtBr(branco, totalItem)}
                                  </td>
                                </tr>
                              )}
                              {anuladas > 0 && (
                                <tr>
                                  <td
                                    className="p-1.5 border border-slate-200 font-medium text-red-700"
                                    colSpan={2}
                                  >
                                    Cédulas anuladas pela mesa
                                  </td>
                                  <td className="p-1.5 border border-slate-200 text-center font-bold text-red-700">
                                    {anuladas}
                                  </td>
                                  <td
                                    className="p-1.5 border border-slate-200 text-center font-bold text-red-700"
                                    colSpan={2}
                                  >
                                    —
                                  </td>
                                </tr>
                              )}
                            </tbody>
                          </table>
                        )
                      })()
                    ) : (
                      <table className="w-full text-xs border-collapse">
                        <thead>
                          <tr className="bg-slate-100 text-slate-800 text-left text-[11px]">
                            <th className="p-1.5 border border-slate-200">Opção de Voto</th>
                            <th className="p-1.5 border border-slate-200 text-center">
                              Quantidade de Votos
                            </th>
                            <th className="p-1.5 border border-slate-200 text-center">
                              Percentual
                            </th>
                            <th className="p-1.5 border border-slate-200 text-left">
                              Representação Visual
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          <tr>
                            <td className="p-1.5 border border-slate-200 font-semibold text-slate-900">
                              Favorável (Sim)
                            </td>
                            <td className="p-1.5 border border-slate-200 text-center font-bold text-slate-900">
                              {fav}
                            </td>
                            <td className="p-1.5 border border-slate-200 text-center font-bold">
                              {pctFav}
                            </td>
                            <td className="p-1.5 border border-slate-200">
                              <div className="w-full bg-slate-200 h-2 rounded-xs overflow-hidden">
                                <div
                                  className="bg-slate-800 h-full"
                                  style={{ width: `${larguraBarra(fav)}%` }}
                                />
                              </div>
                            </td>
                          </tr>
                          <tr>
                            <td className="p-1.5 border border-slate-200 font-semibold text-slate-900">
                              Contrário (Não)
                            </td>
                            <td className="p-1.5 border border-slate-200 text-center font-bold text-slate-900">
                              {cont}
                            </td>
                            <td className="p-1.5 border border-slate-200 text-center font-bold">
                              {pctCont}
                            </td>
                            <td className="p-1.5 border border-slate-200">
                              <div className="w-full bg-slate-200 h-2 rounded-xs overflow-hidden">
                                <div
                                  className="bg-slate-600 h-full"
                                  style={{ width: `${larguraBarra(cont)}%` }}
                                />
                              </div>
                            </td>
                          </tr>
                          <tr>
                            <td className="p-1.5 border border-slate-200 font-semibold text-slate-900">
                              Abstenção
                            </td>
                            <td className="p-1.5 border border-slate-200 text-center font-bold text-slate-900">
                              {abst}
                            </td>
                            <td className="p-1.5 border border-slate-200 text-center font-bold">
                              {pctAbs}
                            </td>
                            <td className="p-1.5 border border-slate-200">
                              <div className="w-full bg-slate-200 h-2 rounded-xs overflow-hidden">
                                <div
                                  className="bg-slate-400 h-full"
                                  style={{ width: `${larguraBarra(abst)}%` }}
                                />
                              </div>
                            </td>
                          </tr>
                          {(nulo > 0 || branco > 0 || anuladas > 0) && (
                            <tr>
                              <td className="p-1.5 border border-slate-200 font-medium text-slate-500">
                                Outros (nulos: {nulo})
                              </td>
                              <td className="p-1.5 border border-slate-200 text-center text-slate-500">
                                {nulo}
                              </td>
                              <td className="p-1.5 border border-slate-200 text-center font-bold text-slate-500">
                                {formatarPercentualPtBr(nulo, totalItem)}
                              </td>
                              <td className="p-1.5 border border-slate-200">—</td>
                            </tr>
                          )}
                          {branco > 0 && (
                            <tr>
                              <td className="p-1.5 border border-slate-200 font-medium text-slate-600">
                                Votos em branco
                              </td>
                              <td className="p-1.5 border border-slate-200 text-center text-slate-600">
                                {branco}
                              </td>
                              <td className="p-1.5 border border-slate-200 text-center font-bold text-slate-600">
                                {formatarPercentualPtBr(branco, totalItem)}
                              </td>
                              <td className="p-1.5 border border-slate-200">—</td>
                            </tr>
                          )}
                          {anuladas > 0 && (
                            <tr>
                              <td className="p-1.5 border border-slate-200 font-medium text-red-700">
                                Cédulas anuladas pela mesa
                              </td>
                              <td className="p-1.5 border border-slate-200 text-center text-red-700">
                                {anuladas}
                              </td>
                              <td className="p-1.5 border border-slate-200 text-center font-bold text-red-700">
                                —
                              </td>
                              <td className="p-1.5 border border-slate-200 text-[11px] text-red-600">
                                Fora do total de votos válidos
                              </td>
                            </tr>
                          )}
                          <tr className="bg-slate-50">
                            <td className="p-1.5 border border-slate-200 font-bold">
                              Total de Votos Apurados
                            </td>
                            <td className="p-1.5 border border-slate-200 text-center font-bold">
                              {totalItem}
                            </td>
                            <td className="p-1.5 border border-slate-200 text-center font-bold">
                              100%
                            </td>
                            <td className="p-1.5 border border-slate-200 font-medium text-slate-700">
                              Urna digital{temFisicoNoItem ? ' + lançamento físico da mesa' : ''}
                            </td>
                          </tr>
                        </tbody>
                      </table>
                    )}
                  </div>
                )
              })}
            </div>
          </section>

          {/* Seção de Integridade Criptográfica e Cadeia de Custódia */}
          <section className="my-2 font-sans">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-900 border-b border-slate-300 pb-1 mb-2.5 flex items-center gap-1.5">
              <ShieldCheck className="h-3.5 w-3.5 text-slate-700" /> 4. Integridade Criptográfica e
              Conferência da Urna
            </h3>

            <div className="border-2 border-slate-900 p-3.5 bg-slate-50/70">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-300 pb-2">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-slate-900" />
                  <span className="text-xs font-bold uppercase tracking-wide text-slate-950">
                    Cadeia de Custódia SHA-256 e Encadeamento Imutável
                  </span>
                </div>
                <span className="text-[10px] font-bold uppercase px-2 py-0.5 border border-slate-800 bg-white text-slate-900">
                  {integridadeValida ? 'Urna 100% Auditada e Íntegra' : 'Divergência sob Análise'}
                </span>
              </div>

              {/* Hash Raiz em destaque — ou rótulo honesto quando a assembleia
                 não teve urna digital (hash zerado, v0.0.329) */}
              <div className="mt-3">
                {semUrnaDigital ? (
                  <>
                    <span className="text-[10px] uppercase font-bold text-slate-600 block tracking-wider">
                      Urna Eletrônica: não utilizada nesta assembleia
                    </span>
                    <p className="text-[11px] font-bold text-slate-900 bg-white p-2 border border-slate-400 mt-1">
                      Votação registrada integralmente nos lançamentos físicos da mesa — trilha
                      auditável dos lançamentos em /mesa/auditoria (hash de custódia SHA-256 por
                      lançamento). Não há hash raiz de urna digital a transcrever em ata.
                    </p>
                  </>
                ) : (
                  <>
                    <span className="text-[10px] uppercase font-bold text-slate-600 block tracking-wider">
                      Hash Raiz da Urna Eletrônica (Transcrição Obrigatória em Ata de Assembleia):
                    </span>
                    <p className="font-mono text-[11px] font-bold text-slate-950 bg-white p-2 border border-slate-400 mt-1 break-all select-all">
                      {hashUrna}
                    </p>
                  </>
                )}
              </div>

              {/* Conferência matemática cédulas vs comparecimento */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 mt-3 pt-2 border-t border-slate-200 text-xs">
                <div>
                  <span className="text-[10px] text-slate-500 uppercase font-semibold block">
                    Total de Participantes:
                  </span>
                  <span className="font-bold text-slate-900">{totalParticipantes} unidades</span>
                </div>
                <div>
                  <span className="text-[10px] text-slate-500 uppercase font-semibold block">
                    Total de Cédulas Depositadas:
                  </span>
                  <span className="font-bold text-slate-900">
                    {boletim.apuracao.totalCedulas} cédulas (esperado:{' '}
                    {boletim.apuracao.esperadoCedulas})
                  </span>
                </div>
                <div>
                  <span className="text-[10px] text-slate-500 uppercase font-semibold block">
                    Conferência Matemática:
                  </span>
                  <span className="font-bold text-slate-900">
                    {boletim.apuracao.totalCedulas === boletim.apuracao.esperadoCedulas
                      ? 'Exata (100% conferida)'
                      : 'Verificada pela Mesa'}
                  </span>
                </div>
              </div>

              <div className="mt-3 pt-2 border-t border-slate-300 text-center">
                <p className="text-xs font-bold text-slate-900 uppercase tracking-wide font-serif">
                  "Apuração eletrônica conferida e homologada pela Mesa Diretora dos Trabalhos"
                </p>
              </div>
            </div>
          </section>

          {/* Seção 5: Consolidação Digital + Físico (migration 0053) */}
          <section className="my-2 font-sans">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-900 border-b border-slate-300 pb-1 mb-2.5 flex items-center gap-1.5">
              <PenLine className="h-3.5 w-3.5 text-slate-700" /> 5. Consolidação dos Votos Físicos
              (Presencial em Papel) com a Urna Eletrônica
            </h3>

            {!temLancamentosFisicos && (
              <p className="text-xs text-slate-600 border border-slate-200 bg-white p-2.5">
                {modalidadePresencialAtual === 'estacao'
                  ? 'Modalidade desta assembleia: Estação de voto presencial — os votos do salão entram diretamente na urna eletrônica pelo tablet (rota /estacao), autenticados por CPF + senha ou CPF + código de uso único. Não há lançamento manual de cédulas de papel.'
                  : 'Nenhum lançamento físico de cédulas de papel foi registrado pela mesa diretora até a emissão deste boletim.'}
              </p>
            )}

            {temLancamentosFisicos && (
              <div className="border border-slate-300 p-3 bg-white">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-100 text-slate-800 text-left text-[11px]">
                      <th className="p-1.5 border border-slate-200">Item da Pauta</th>
                      <th className="p-1.5 border border-slate-200 text-center">Canal</th>
                      <th className="p-1.5 border border-slate-200 text-center">Favoráveis</th>
                      <th className="p-1.5 border border-slate-200 text-center">Contrários</th>
                      <th className="p-1.5 border border-slate-200 text-center">Abstenções</th>
                      <th className="p-1.5 border border-slate-200 text-center">Total do Item</th>
                    </tr>
                  </thead>
                  <tbody>
                    {itensApuradosBoletim.map((item, idx) => {
                      const cons = consolidacaoPorItem.get(item.id)
                      if (!cons) return null
                      const temFis = cons.lancamento !== undefined
                      const dig = cons.digital
                      const fis = cons.fisico
                      const totalConsolidado =
                        dig.favoravel +
                        dig.contrario +
                        dig.abstencao +
                        fis.favoraveis +
                        fis.contrarios +
                        fis.abstencoes
                      const lanc = cons.lancamento
                      // Item de ELEIÇÃO: quadro por candidato (mesma fonte
                      // porCandidato do hook, digital + físico consolidados),
                      // nunca linhas zeradas favorável/contrário/abstenção.
                      if (cons.eleicao && cons.candidatos.length > 0) {
                        const cargos = apurarEleicaoPorCargo(
                          cons.candidatos,
                          cons.porCandidatoConsolidado,
                        )
                        const mapIndice = new Map<
                          number,
                          (typeof cargos)[number]['situacoes'][number]
                        >()
                        for (const cg of cargos) {
                          for (const s of cg.situacoes) mapIndice.set(s.indice, s)
                        }
                        return (
                          <React.Fragment key={`eleicao-${item.id}`}>
                            <tr>
                              <td
                                colSpan={6}
                                className="p-1.5 border border-slate-200 font-semibold text-slate-900 bg-slate-50"
                              >
                                Item {item.ordem || idx + 1} — {item.titulo} (eleição — apuração por
                                candidato)
                              </td>
                            </tr>
                            <tr>
                              <td className="p-1.5 border border-slate-200 font-semibold text-slate-800">
                                Candidato
                              </td>
                              <td className="p-1.5 border border-slate-200 text-center font-semibold text-slate-800">
                                Cargo
                              </td>
                              <td className="p-1.5 border border-slate-200 text-center font-semibold text-slate-800">
                                Digital (urna)
                              </td>
                              <td className="p-1.5 border border-slate-200 text-center font-semibold text-slate-800">
                                Físico (papel)
                              </td>
                              <td className="p-1.5 border border-slate-200 text-center font-semibold text-slate-800">
                                Consolidado
                              </td>
                              <td className="p-1.5 border border-slate-200 text-left font-semibold text-slate-800">
                                Resultado
                              </td>
                            </tr>
                            {cons.candidatos.map((c, i) => {
                              const digC = Math.max(
                                0,
                                (cons.porCandidatoConsolidado[i] || 0) -
                                  (cons.porCandidatoFisico[i] || 0),
                              )
                              const fisC = cons.porCandidatoFisico[i] || 0
                              const totC = cons.porCandidatoConsolidado[i] || 0
                              const situacao = mapIndice.get(i)
                              const eleito = situacao?.eleito && !situacao?.empate
                              return (
                                <tr key={`eleicao-${item.id}-cand-${i}`}>
                                  <td className="p-1.5 border border-slate-200 font-semibold text-slate-900">
                                    {c.nome}
                                  </td>
                                  <td className="p-1.5 border border-slate-200 text-center text-slate-700">
                                    {c.cargo || '—'}
                                  </td>
                                  <td className="p-1.5 border border-slate-200 text-center">
                                    {digC}
                                  </td>
                                  <td className="p-1.5 border border-slate-200 text-center">
                                    {fisC}
                                  </td>
                                  <td className="p-1.5 border border-slate-200 text-center font-bold text-slate-900">
                                    {totC}
                                  </td>
                                  <td className="p-1.5 border border-slate-200 text-left">
                                    {situacao?.empate ? (
                                      <span className="font-bold text-amber-700">
                                        Empate — decidir na mesa
                                      </span>
                                    ) : eleito ? (
                                      <span className="font-bold text-slate-950">
                                        ELEITO {c.cargo ? `— ${c.cargo}` : ''}
                                      </span>
                                    ) : (
                                      <span className="text-slate-500">Não eleito</span>
                                    )}
                                  </td>
                                </tr>
                              )
                            })}
                          </React.Fragment>
                        )
                      }
                      return (
                        <React.Fragment key={item.id}>
                          <tr>
                            <td
                              className="p-1.5 border border-slate-200 font-semibold text-slate-900"
                              rowSpan={temFis ? 3 : 2}
                            >
                              Item {item.ordem || idx + 1} — {item.titulo}
                            </td>
                            <td className="p-1.5 border border-slate-200 text-center">
                              Digital (urna)
                            </td>
                            <td className="p-1.5 border border-slate-200 text-center">
                              {dig.favoravel}
                            </td>
                            <td className="p-1.5 border border-slate-200 text-center">
                              {dig.contrario}
                            </td>
                            <td className="p-1.5 border border-slate-200 text-center">
                              {dig.abstencao}
                            </td>
                            <td
                              className="p-1.5 border border-slate-200 text-center"
                              rowSpan={temFis ? 3 : 2}
                            >
                              <strong>{totalConsolidado}</strong>
                            </td>
                          </tr>
                          {temFis && (
                            <tr>
                              <td className="p-1.5 border border-slate-200 text-center">
                                Físico (papel)
                              </td>
                              <td className="p-1.5 border border-slate-200 text-center">
                                {fis.favoraveis}
                              </td>
                              <td className="p-1.5 border border-slate-200 text-center">
                                {fis.contrarios}
                              </td>
                              <td className="p-1.5 border border-slate-200 text-center">
                                {fis.abstencoes}
                              </td>
                            </tr>
                          )}
                          {temFis && (
                            <tr>
                              <td className="p-1.5 border border-slate-200 text-center font-bold bg-slate-50">
                                Consolidado
                              </td>
                              <td className="p-1.5 border border-slate-200 text-center font-bold bg-slate-50">
                                {dig.favoravel + fis.favoraveis}
                              </td>
                              <td className="p-1.5 border border-slate-200 text-center font-bold bg-slate-50">
                                {dig.contrario + fis.contrarios}
                              </td>
                              <td className="p-1.5 border border-slate-200 text-center font-bold bg-slate-50">
                                {dig.abstencao + fis.abstencoes}
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      )
                    })}
                  </tbody>
                </table>

                {/* A TRILHA DE AUDITORIA DOS LANÇAMENTOS FÍSICOS NÃO ENTRA MAIS
                 NO BOLETIM IMPRESSO — pedida fora do PDF pelo usuário
                 (v0.0.301). Ela continua disponível na tela /mesa/auditoria
                 (aba Boletim de Urna), card "Trilha de Auditoria dos
                 Lançamentos Físicos", e a consolidação da Seção 5 acima já
                 mostra digital × físico × consolidado por item. */}
              </div>
            )}
          </section>

          {/* Rodapé do Documento: Assinaturas da Mesa Diretora e Declaração LGPD.
             NUNCA break-inside-avoid no footer inteiro: ele tem ~350px de altura
             (área de assinatura 75px + linha + nome + bloco LGPD) — marcado como
             bloco atômico ele não cabia no restante da última página e era
             EMPURRADO INTEIRO para uma página nova, deixando o vão enorme antes
             das assinaturas que o usuário reportou. Cada parte quebra de forma
             independente (break-avoid só nas linhas de assinatura, por par). */}
          <footer className="mt-5 pt-4">
            {/* Linhas de Assinatura */}
            <div className="grid grid-cols-2 gap-8 text-center pt-6 pb-3 font-sans break-inside-avoid">
              {/* Presidente da Mesa */}
              <div className="flex flex-col items-center">
                <BlocoAssinaturaCompacto
                  nome={
                    deliberacao?.mesa_presidente_nome ||
                    boletim?.deliberacao.mesa_presidente_nome ||
                    'Presidente da Mesa Diretora'
                  }
                  cpf={deliberacao?.mesa_presidente_cpf || boletim?.deliberacao.mesa_presidente_cpf}
                  cargo="Presidente da Mesa Diretora"
                  formato={assinaturaPresidente?.formato_assinatura || 'em_branco'}
                  assinaturaVisual={assinaturaPresidente?.assinatura_visual}
                  assinaturaTexto={assinaturaPresidente?.assinatura_texto}
                  larguraLinha="w-60"
                />
                <div className="mt-1 print:hidden">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setModalAssinaturaMesa('mesa_presidente')}
                    className="h-6 text-[10px] px-2 text-slate-700 border-slate-300 gap-1"
                  >
                    <ShieldCheck className="h-3 w-3 text-cyan-700" />
                    {assinaturaPresidente ? 'Reassinar como Presidente' : 'Assinar como Presidente'}
                  </Button>
                </div>
              </div>

              {/* Secretário(a) da Mesa */}
              <div className="flex flex-col items-center">
                <BlocoAssinaturaCompacto
                  nome={
                    deliberacao?.mesa_secretario_nome ||
                    boletim?.deliberacao.mesa_secretario_nome ||
                    'Secretário(a) dos Trabalhos'
                  }
                  cpf={deliberacao?.mesa_secretario_cpf || boletim?.deliberacao.mesa_secretario_cpf}
                  cargo="Secretário(a) dos Trabalhos"
                  formato={assinaturaSecretario?.formato_assinatura || 'em_branco'}
                  assinaturaVisual={assinaturaSecretario?.assinatura_visual}
                  assinaturaTexto={assinaturaSecretario?.assinatura_texto}
                  larguraLinha="w-60"
                />
                <div className="mt-1 print:hidden">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setModalAssinaturaMesa('mesa_secretario')}
                    className="h-6 text-[10px] px-2 text-slate-700 border-slate-300 gap-1"
                  >
                    <ShieldCheck className="h-3 w-3 text-cyan-700" />
                    {assinaturaSecretario ? 'Reassinar como Secretário' : 'Assinar como Secretário'}
                  </Button>
                </div>
              </div>
            </div>

            {/* Aviso de conformidade com LGPD e alinhamento institucional.
               mt-6 → mt-3: a distância era excessiva na impressão (o vão
               reportado entre as assinaturas e o rodapé institucional). */}
            <div className="mt-3 pt-3 border-t border-slate-200 text-center text-[10px] text-slate-500 font-sans space-y-1">
              <p>
                Assembleia Eletrônica {nomeCondominio} — apuração conferida e auditada pela mesa
                diretora.
              </p>
              <p>
                Sigilo de cédula criptografado SHA-256 • Em estrita conformidade com a Lei Geral de
                Proteção de Dados (LGPD - Lei nº 13.709/2018).
              </p>
              <p className="text-[9px] text-slate-400">
                Documento emitido digitalmente em{' '}
                {dataEmissao.toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })} • Código
                Identificador da Urna: {deliberacao?.id || boletim.deliberacao.id}
              </p>
              <div className="pt-2">
                <span className="inline-block px-3 py-1 rounded-full border border-slate-200 bg-[#F3F7FC] text-[9px] text-[#5A6B82] tracking-wider">
                  <strong className="text-[#002B5E] font-bold">KOINON</strong> • uma solução{' '}
                  <strong className="text-[#0066FF] font-bold">A3ONE</strong>
                </span>
              </div>
            </div>
          </footer>
        </article>
      </main>

      {/* Modal Reutilizável de Assinatura Eletrônica da Mesa */}
      {modalAssinaturaMesa && (
        <ModalAssinaturaEletronica
          aberto={!!modalAssinaturaMesa}
          onOpenChange={(ab) => !ab && setModalAssinaturaMesa(null)}
          tituloDocumento="Boletim de Urna Eletrônica"
          subtitulo={`Assinatura da Mesa Diretora como ${
            modalAssinaturaMesa === 'mesa_presidente' ? 'Presidente' : 'Secretário(a)'
          } dos trabalhos`}
          nomeInicial={
            modalAssinaturaMesa === 'mesa_presidente'
              ? deliberacao?.mesa_presidente_nome || boletim?.deliberacao.mesa_presidente_nome || ''
              : deliberacao?.mesa_secretario_nome || boletim?.deliberacao.mesa_secretario_nome || ''
          }
          cpfInicial={
            modalAssinaturaMesa === 'mesa_presidente'
              ? deliberacao?.mesa_presidente_cpf || boletim?.deliberacao.mesa_presidente_cpf || ''
              : deliberacao?.mesa_secretario_cpf || boletim?.deliberacao.mesa_secretario_cpf || ''
          }
          cargoInicial={
            modalAssinaturaMesa === 'mesa_presidente'
              ? 'Presidente da Mesa Diretora'
              : 'Secretário(a) dos Trabalhos'
          }
          formatoInicial={
            (modalAssinaturaMesa === 'mesa_presidente'
              ? assinaturaPresidente?.formato_assinatura
              : assinaturaSecretario?.formato_assinatura) || 'desenho'
          }
          assinaturaVisualInicial={
            modalAssinaturaMesa === 'mesa_presidente'
              ? assinaturaPresidente?.assinatura_visual
              : assinaturaSecretario?.assinatura_visual
          }
          assinaturaTextoInicial={
            modalAssinaturaMesa === 'mesa_presidente'
              ? assinaturaPresidente?.assinatura_texto
              : assinaturaSecretario?.assinatura_texto
          }
          salvando={salvandoMesa}
          onConfirmar={handleConfirmarAssinaturaMesa}
        />
      )}
    </div>
  )
}

export default BoletimUrnaDocumentoPage
