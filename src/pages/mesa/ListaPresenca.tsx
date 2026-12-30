import React, { useState, useEffect, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  api,
  type DeliberacaoRecord,
  type UnidadeRecord,
  type PresencaAssinaturaRecord,
  type PresencaRecord,
  type ComprovanteRecord,
  type CredenciamentoRecord,
  type AssinaturaDocumentoRecord,
  type SessaoAssembleiaRecord,
} from '@/lib/api'
import { useCondoConfig } from '@/context/CondoConfigContext'
import { useAuth } from '@/context/AuthContext'
import { formatarCpf, validarCpf, MSG_CPF_INVALIDO } from '@/lib/cpf'
import {
  formatarIdentificadorUnidade,
  normalizarBloco,
  temBlocoReal,
} from '@/lib/formatadorUnidade'
import pb from '@/lib/pocketbase/client'
import { toast } from '@/hooks/use-toast'
import {
  type TipoGeracaoPdf,
  ROTULO_IMPRESSAO_LIMPA,
  imprimirHtmlDocumentoLimpo,
} from '@/lib/impressaoLimpa'
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  CardFooter,
} from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import {
  Printer,
  BookOpen,
  PenLine,
  UserCheck,
  PencilLine,
  CheckCircle2,
  FileText,
  AlertTriangle,
  Upload,
  RefreshCw,
  Search,
  ExternalLink,
  ShieldCheck,
  RotateCcw,
} from 'lucide-react'
import { BlocoAssinaturaCompacto } from '@/components/assinatura/BlocoAssinaturaCompacto'
import {
  SeletorAssinatura,
  DadosCapturaAssinatura,
} from '@/components/assinatura/SeletorAssinatura'
import { ModalAssinaturaEletronica } from '@/components/assinatura/ModalAssinaturaEletronica'
import { FormatoAssinatura } from '@/lib/api'
import { bytesToBase64 } from '@/lib/pdf/gerarPdfListaPresencaBytes'
import { ModalZapsignLinks } from '@/components/assinatura/ModalZapsignLinks'
import { getErrorMessage } from '@/lib/pocketbase/errors'
import { gerarPdfListaPresencaComHash } from '@/lib/pdfListaPresenca'
import { rotuloVotoRemoto } from '@/lib/listaPresencaRemoto'
import { resolverNomesTitularesEmLote } from '@/lib/titularUnidade'
import type { ZapSignSignatarioUrl } from '@/lib/api'
import { rotuloSessao } from '@/lib/api'
import {
  SESSAO_FILTRO_TODAS,
  janelaSessaoTextoCurto,
  presencaNaSessao,
  rotuloSessaoCabecalho,
  tituloCurtoSessao,
  type PresencaQualquer,
} from '@/lib/listaPresencaSessoes'
import { ModalRegistrarPresencaSessao } from '@/components/mesa/ModalRegistrarPresencaSessao'
import type { FormaPresencaSessao } from '@/components/mesa/ModalRegistrarPresencaSessao'
import { limparCpf } from '@/lib/cpf'
import { Textarea } from '@/components/ui/textarea'

/**
 * v0.0.389: dados de procurador em QUALQUER registro de presença —
 * presencas_assinatura usa nome_procurador/cpf_procurador; presencas
 * (presença por sessão, fluxo "Registrar presença em sessão") usa
 * procurador_nome/procurador_documento (nomenclatura distinta — nunca trocar).
 */
type DadosProcurador = { nome?: string; cpf?: string }
const dadosProcuradorDePresenca = (p?: PresencaQualquer | null): DadosProcurador => {
  if (!p) return {}
  const nome =
    ('nome_procurador' in p && p.nome_procurador?.trim()) ||
    ('procurador_nome' in p && p.procurador_nome?.trim()) ||
    ''
  const cpf =
    ('cpf_procurador' in p && p.cpf_procurador) ||
    ('procurador_documento' in p && p.procurador_documento) ||
    ''
  return { nome: nome || undefined, cpf: cpf || undefined }
}

export const ListaPresencaPage: React.FC = () => {
  const navigate = useNavigate()
  const { nomeCondominio, logoUrl, rotuloUnidade } = useCondoConfig()
  const { user } = useAuth()

  const [deliberacoes, setDeliberacoes] = useState<DeliberacaoRecord[]>([])
  const [deliberacaoAtiva, setDeliberacaoAtiva] = useState<DeliberacaoRecord | null>(null)
  const [unidades, setUnidades] = useState<UnidadeRecord[]>([])
  const [presencasAssinadas, setPresencasAssinadas] = useState<PresencaAssinaturaRecord[]>([])
  const [presencasAntigas, setPresencasAntigas] = useState<PresencaRecord[]>([])
  // v0.0.344: comprovantes da deliberação — momento do VOTO dos participantes remotos
  const [comprovantes, setComprovantes] = useState<ComprovanteRecord[]>([])
  const [credenciamentos, setCredenciamentos] = useState<CredenciamentoRecord[]>([])
  // v0.0.227: nome do titular resolvido como na v0.0.218 — cadastros_unidade
  // (vínculo aprovado/ativo) primeiro; unidades.responsavel_nome só como
  // fallback. Unidades sem nome confiável NÃO entram no mapa.
  const [nomesTitulares, setNomesTitulares] = useState<Record<string, string>>({})
  const [carregando, setCarregando] = useState(true)

  // Filtro
  const [busca, setBusca] = useState('')
  // v0.0.385: filtro por sessão permanente (art. 1.353 CC) — rodada 3.
  // Sem sessões cadastradas, o seletor não aparece e tudo funciona como hoje.
  const [sessoes, setSessoes] = useState<SessaoAssembleiaRecord[]>([])
  const [sessaoFiltro, setSessaoFiltro] = useState<string>(SESSAO_FILTRO_TODAS)

  // Modal Assinatura / Registro de Presença
  const [modalPresencaAberto, setModalPresencaAberto] = useState(false)
  const [unidadeSelecionadaId, setUnidadeSelecionadaId] = useState('')
  const [participanteNome, setParticipanteNome] = useState('')
  const [participanteCpf, setParticipanteCpf] = useState('')
  const [cpfErro, setCpfErro] = useState<string | null>(null)
  const [formaPresenca, setFormaPresenca] = useState<'presencial' | 'remoto' | 'procuracao'>(
    'presencial',
  )
  const [nomeProcurador, setNomeProcurador] = useState('')
  const [cpfProcurador, setCpfProcurador] = useState('')
  const [procuradorCpfErro, setProcuradorCpfErro] = useState<string | null>(null)
  const [arquivoProcuracao, setArquivoProcuracao] = useState<File | null>(null)
  const [salvando, setSalvando] = useState(false)
  const [capturaPresenca, setCapturaPresenca] = useState<DadosCapturaAssinatura>({
    formato: 'desenho',
  })

  // Assinaturas da Mesa Diretora (Presidente e Secretário)
  const [modalAssinaturaMesa, setModalAssinaturaMesa] = useState<
    'mesa_presidente' | 'mesa_secretario' | null
  >(null)
  const [salvandoMesa, setSalvandoMesa] = useState(false)
  const [assinaturaPresidente, setAssinaturaPresidente] =
    useState<AssinaturaDocumentoRecord | null>(null)
  const [assinaturaSecretario, setAssinaturaSecretario] =
    useState<AssinaturaDocumentoRecord | null>(null)

  // ZapSign (mesmo padrão da ata): status/links persistidos na collection listas_presenca
  const [zapsignStatus, setZapsignStatus] = useState<string>('')
  const [zapsignDocToken, setZapsignDocToken] = useState<string | null>(null)
  const [zapsignSignatarios, setZapsignSignatarios] = useState<ZapSignSignatarioUrl[] | null>(null)
  const [zapsignEnviando, setZapsignEnviando] = useState(false)
  const [zapsignMotivo, setZapsignMotivo] = useState<string | null>(null)
  const [modalZapsignAberto, setModalZapsignAberto] = useState(false)
  const [listaDbId, setListaDbId] = useState<string | null>(null)

  // Protocolo "Impressão limpa (sem assinatura eletrônica)"
  const [tipoGeracao, setTipoGeracao] = useState<TipoGeracaoPdf>('padrao')

  // v0.0.386: fluxo oficial de lançamento de presença POR SESSÃO (art. 1.353 CC),
  // inclusive RETROATIVO (sessão encerrada) com checkbox + justificativa auditada.
  const [modalSessaoAberto, setModalSessaoAberto] = useState(false)
  const [sessaoIdSessao, setSessaoIdSessao] = useState('')
  const [unidadeIdSessao, setUnidadeIdSessao] = useState('')
  const [retroativoSessao, setRetroativoSessao] = useState(false)
  const [justificativaSessao, setJustificativaSessao] = useState('')
  const [dataHoraSessao, setDataHoraSessao] = useState('')
  const [salvandoSessao, setSalvandoSessao] = useState(false)
  // v0.0.388: forma do comparecimento na sessão — presencial (padrão) ou por
  // procuração (nome/CPF obrigatórios de quem representa a unidade).
  const [formaSessao, setFormaSessao] = useState<FormaPresencaSessao>('presencial')
  const [nomeProcuradorSessao, setNomeProcuradorSessao] = useState('')
  const [cpfProcuradorSessao, setCpfProcuradorSessao] = useState('')
  // v0.0.392: modo EDIÇÃO do modal — corrige presença existente (unidade+sessão)
  // via hook oficial presenca_corrigir.js (UPDATE in place, auditoria encadeada).
  const [correcaoEmEdicao, setCorrecaoEmEdicao] = useState<{
    presencaId: string
    unidadeId: string
    sessaoId: string
  } | null>(null)

  // Carregar dados
  const carregarDados = async (delibId?: string) => {
    setCarregando(true)
    try {
      const [delibs, unids, creds] = await Promise.all([
        api.getDeliberacoes(),
        api.getUnidades(),
        api.getCredenciamentos("status = 'aprovado'"),
      ])

      setDeliberacoes(delibs)
      setUnidades(unids)
      setCredenciamentos(creds)

      // Nome de titular por unidade (cadastros_unidade com fallback) —
      // alimenta unidades ausentes na tabela e na impressão limpa.
      resolverNomesTitularesEmLote(unids)
        .then(setNomesTitulares)
        .catch(() => setNomesTitulares({}))

      const delib = delibId
        ? delibs.find((d) => d.id === delibId) || delibs[0]
        : delibs.find((d) => d.status !== 'PUBLICADA' && d.status !== 'ENCERRADA') || delibs[0]

      setDeliberacaoAtiva(delib || null)
      setSessaoFiltro(SESSAO_FILTRO_TODAS)

      if (delib) {
        // Sessões da assembleia (art. 1.353) — falha tolerável: sem sessões,
        // o seletor mostra só "Todas as sessões" e nada mais muda.
        api
          .getSessoes(delib.id)
          .then(setSessoes)
          .catch(() => setSessoes([]))

        const [assList, presList, assinaturasDoc, comps] = await Promise.all([
          api.getPresencasAssinatura(delib.id),
          api.getPresencas(delib.id),
          api.getAssinaturasPorDeliberacao(delib.id),
          api.getComprovantesPorDeliberacao(delib.id).catch(() => []),
        ])
        setPresencasAssinadas(assList)
        setPresencasAntigas(presList)
        setComprovantes(comps)

        const docIdLista = `lista_presenca_${delib.id}`
        const presMesa = assinaturasDoc.find(
          (a) =>
            (a.documento_id === docIdLista || a.documento_tipo === 'lista_presenca') &&
            a.tipo === 'mesa_presidente' &&
            a.status === 'valida',
        )
        const secMesa = assinaturasDoc.find(
          (a) =>
            (a.documento_id === docIdLista || a.documento_tipo === 'lista_presenca') &&
            a.tipo === 'mesa_secretario' &&
            a.status === 'valida',
        )
        setAssinaturaPresidente(presMesa || null)
        setAssinaturaSecretario(secMesa || null)

        // Restaurar estado ZapSign persistido no registro da lista de presença
        try {
          const lista = await api.obterListaPresencaDocumento(delib.id)
          if (lista) {
            setListaDbId(lista.id)
            setZapsignStatus(lista.zapsign_status || '')
            setZapsignDocToken(lista.zapsign_documento_token || null)
            setZapsignSignatarios(
              (lista.zapsign_urls as ZapSignSignatarioUrl[] | undefined) || null,
            )
            setZapsignMotivo(lista.zapsign_motivo_falha || null)
          } else {
            setListaDbId(null)
            setZapsignStatus('')
            setZapsignDocToken(null)
            setZapsignSignatarios(null)
            setZapsignMotivo(null)
          }
        } catch {
          /* collection ainda sem registro para esta deliberação — estado limpo */
        }
      }
    } catch (err: any) {
      console.error('Erro ao carregar lista de presença:', err)
      toast({
        title: 'Erro ao carregar lista de presença',
        description: err?.message,
        variant: 'destructive',
      })
    } finally {
      setCarregando(false)
    }
  }

  useEffect(() => {
    carregarDados()
  }, [])

  // Ao selecionar uma unidade no modal, pré-preencher com credenciamento aprovado se existir
  const handleSelecionarUnidadeModal = (uId: string) => {
    setUnidadeSelecionadaId(uId)
    const cred = credenciamentos.find((c) => c.unidade === uId)
    if (cred) {
      setParticipanteNome(cred.titular_nome)
      setParticipanteCpf(formatarCpf(cred.cpf))
      if (cred.tipo_vinculo === 'procurador') {
        setFormaPresenca('procuracao')
      }
    } else {
      // Somente nomes resolvíveis (cadastro de vínculo ou responsavel_nome real).
      // Placeholders "Condômino Apto NNNN" nunca pré-preenchem o modal:
      // sem nome confiável, o campo fica vazio para a mesa digitar.
      const u = unidades.find((item) => item.id === uId)
      if (u && nomesTitulares[u.id]) {
        setParticipanteNome(nomesTitulares[u.id])
      }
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

  // Submeter Registro de Presença com Assinatura Eletrônica
  const handleSalvarPresenca = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!deliberacaoAtiva || !unidadeSelecionadaId) {
      toast({ title: 'Selecione a unidade', variant: 'destructive' })
      return
    }

    if (!participanteNome.trim()) {
      toast({ title: 'Nome do participante obrigatório', variant: 'destructive' })
      return
    }

    const rawCpf = participanteCpf.replace(/\D/g, '')
    if (rawCpf.length > 0 && !validarCpf(participanteCpf)) {
      setCpfErro(MSG_CPF_INVALIDO)
      return
    }
    setCpfErro(null)

    if (formaPresenca === 'procuracao') {
      if (!nomeProcurador.trim()) {
        toast({ title: 'Nome do procurador obrigatório', variant: 'destructive' })
        return
      }
      const rawCpfProc = cpfProcurador.replace(/\D/g, '')
      if (rawCpfProc.length > 0 && !validarCpf(cpfProcurador)) {
        setProcuradorCpfErro(MSG_CPF_INVALIDO)
        return
      }
      setProcuradorCpfErro(null)
    }

    setSalvando(true)
    try {
      const dataHora = new Date().toISOString()
      const payloadHash = JSON.stringify({
        deliberacao: deliberacaoAtiva.id,
        unidade: unidadeSelecionadaId,
        nome: participanteNome.trim(),
        cpf: rawCpf,
        forma: formaPresenca,
        nomeProcurador: nomeProcurador.trim(),
        cpfProcurador: cpfProcurador.replace(/\D/g, ''),
        momento: dataHora,
        formatoAssinatura: capturaPresenca.formato,
      })

      const hashAssinatura = await calcularSha256(payloadHash)

      // Checar se já existe registro prévio desta unidade
      const existente = presencasAssinadas.find((p) => p.unidade === unidadeSelecionadaId)

      // Por procuração, o campo principal (nome/cpf) é SEMPRE do proprietário aprovado da unidade;
      // o procurador vai somente em nome_procurador/cpf_procurador.
      let nomeTitular = participanteNome.trim()
      let cpfTitular = rawCpf
      if (formaPresenca === 'procuracao') {
        const proprietarios = await api.getCadastrosUnidades({
          unidadeId: unidadeSelecionadaId,
          vinculo: 'proprietario',
          statusAprovacao: 'aprovado',
        })
        const proprietario = proprietarios[0]
        if (!proprietario) {
          toast({
            title: 'Proprietário aprovado não encontrado',
            description:
              'Cadastre e aprove o proprietário desta unidade antes de registrar a procuração.',
            variant: 'destructive',
          })
          return
        }
        nomeTitular = proprietario.nome
        cpfTitular = (proprietario.cpf || '').replace(/\D/g, '')
      }

      const formData = new FormData()
      formData.append('deliberacao', deliberacaoAtiva.id)
      formData.append('unidade', unidadeSelecionadaId)
      formData.append('nome', nomeTitular)
      formData.append('cpf', cpfTitular)
      formData.append('forma', formaPresenca)
      formData.append('assinatura_hash', hashAssinatura)
      formData.append('data_hora_assinatura', dataHora)
      formData.append('ip_dispositivo', navigator.userAgent)
      formData.append('formato_assinatura', capturaPresenca.formato)
      if (capturaPresenca.formato === 'desenho' && capturaPresenca.assinaturaVisual) {
        formData.append('assinatura_visual', capturaPresenca.assinaturaVisual)
      }
      if (capturaPresenca.formato === 'texto' && capturaPresenca.assinaturaTexto) {
        formData.append('assinatura_texto', capturaPresenca.assinaturaTexto)
      }

      if (formaPresenca === 'procuracao') {
        formData.append('nome_procurador', nomeProcurador.trim())
        formData.append('cpf_procurador', cpfProcurador.replace(/\D/g, ''))
        if (arquivoProcuracao) {
          formData.append('procuracao_arquivo', arquivoProcuracao)
        }
      }

      await api.salvarPresencaAssinatura(formData, existente?.id)

      // Registrar também na collection legada `presencas` se ainda não estiver
      try {
        await api.registrarPresencaPresencial(deliberacaoAtiva.id, unidadeSelecionadaId)
      } catch {
        /* intentionally ignored */
      }

      // Gravar auditoria
      await api.registrarEventoAuditoria({
        evento: 'presenca_assinada',
        fator: `Mesa: presença registrada (${formaPresenca}) para unidade ${unidadeSelecionadaId} - Assinante: ${participanteNome}`,
        unidade: unidadeSelecionadaId,
        dispositivo: navigator.userAgent,
      })

      toast({
        title: 'Presença e assinatura registradas',
        description: `Carimbo SHA-256 gerado: ${hashAssinatura.substring(0, 16)}...`,
      })

      setModalPresencaAberto(false)
      setUnidadeSelecionadaId('')
      setParticipanteNome('')
      setParticipanteCpf('')
      setNomeProcurador('')
      setCpfProcurador('')
      setArquivoProcuracao(null)
      setCapturaPresenca({ formato: 'desenho' })

      if (deliberacaoAtiva) {
        const assList = await api.getPresencasAssinatura(deliberacaoAtiva.id)
        setPresencasAssinadas(assList)
      }
    } catch (err: any) {
      toast({
        title: 'Erro ao registrar presença',
        description: err?.message,
        variant: 'destructive',
      })
    } finally {
      setSalvando(false)
    }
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
    if (!deliberacaoAtiva || !modalAssinaturaMesa) return

    setSalvandoMesa(true)
    try {
      const dataHoraIso = new Date().toISOString()
      const docId = `lista_presenca_${deliberacaoAtiva.id}`

      const payloadHash = JSON.stringify({
        deliberacaoId: deliberacaoAtiva.id,
        tipoDocumento: 'lista_presenca',
        cargoMesa: modalAssinaturaMesa,
        nome: dados.nome,
        cpf: dados.cpf,
        totalPresentes,
        momentoAssinatura: dataHoraIso,
      })

      const hash = await calcularSha256(payloadHash)

      const reg = await api.registrarAssinaturaDocumento({
        documento_id: docId,
        documento_tipo: 'lista_presenca',
        deliberacao: deliberacaoAtiva.id,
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
        fator: `Mesa Diretora: ${dados.nome} assinou a Lista de Presença (${modalAssinaturaMesa}) com modo ${dados.formato}`,
        dispositivo: navigator.userAgent,
      })

      setModalAssinaturaMesa(null)
      toast({
        title: 'Assinatura da mesa registrada',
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
        : err?.message || 'Falha ao registrar assinatura da mesa.'
      toast({
        title: 'Erro ao registrar assinatura da mesa',
        description: msg,
        variant: 'destructive',
      })
      throw err
    } finally {
      setSalvandoMesa(false)
    }
  }

  // Definição e Larguras padrão das Colunas da Tabela
  // v0.0.237: chave v2 — larguras salvas na v1 podiam estar congeladas estreitas
  // para a coluna Procurador(a) (medidas antes do CPF entrar na mesma linha),
  // o que reproduzia a quebra em duas linhas. A troca de chave descarta de uma
  // vez o estado antigo e aplica as larguras calibradas atuais.
  // v0.0.340: chave v3 — a coluna Nome passa a ser calibrada pela linha completa
  // "Nome — CPF: 000.000.000-00" e a Procurador(a) recolhe quando não há procurador;
  // calibragens v2 antigas não podem congelar a largura antiga.
  // v0.0.341: chave v4 — a folga que sobrava ia para a coluna Nome (v3), que
  // esticava até o teto 480px; na v4 o Nome fica ajustado ao CONTEÚDO e a folga
  // vai para Assinatura; Procurador(a) recolhida = 72px, cabeçalho legível.
  // v0.0.344: chave v5 — a Procurador(a) recolhida passa a ser calibrada pela
  // MEDIDA REAL do cabeçalho "Procurador(a)" (nunca 72px fixo) e a célula Nome
  // vira DUAS linhas (nome/CPF ou "Cadastrado") — calibragens v4 antigas,
  // feitas para a célula de UMA linha, não podem congelar a largura nova.
  // v0.0.346: chave v6 — a Assinatura encolhe MAIS (padrão 216→150px, mínimo
  // 140→96px) para o título "Procurador(a)" aparecer inteiro; a folga liberada
  // vai para Procurador(a)/Nome. Calibragens v5 antigas são descartadas.
  const STORAGE_KEY_LARGURAS = 'koinon_lista_presenca_colunas_v6'
  const LARGURAS_PADRAO: Record<string, number> = {
    unidade: 74, // largura da palavra "Unidade" (cabeçalho)
    titular: 280, // v0.0.193: maior nome de TITULAR em UMA linha, sem folga excessiva
    situacao: 92, // largura da maior palavra (ex.: "Presencial")
    // v0.0.237: "Edilaine Pereira Lima Zanoni — CPF: 000.000.000-00" em UMA linha
    procuracao: 340,
    // v0.0.346: encolhe MAIS — a folga vai para Procurador(a)/Nome
    assinatura: 150,
  }
  const LARGURAS_MINIMAS: Record<string, number> = {
    unidade: 64,
    titular: 130,
    situacao: 80,
    // v0.0.341: mínimo 120px travava a largura recalibrada da coluna
    // Procurador(a) (quando sobrava largura livre) e mantinha o truncamento
    // do cabeçalho. v0.0.342: mínimo 96px, nunca menos — cabeçalho inteiro.
    procuracao: 96,
    assinatura: 96,
  }

  // v0.0.237: chave v2 — larguras salvas na v1 podiam estar congeladas estreitas
  // para a coluna Procurador(a) (medidas antes de incluir o CPF na mesma linha),
  // o que reproduzia a quebra em duas linhas. A troca de chave descarta de uma
  // vez o estado antigo e aplica as larguras calibradas atuais.
  // v0.0.233: larguras salvas no localStorage podem estar antigas, zeradas ou
  // fora de escala (salvas antes de uma correção de layout) — todo valor é
  // saneado com clamp entre mínimo e máximo antes de entrar no estado.
  const LARGURAS_MAXIMAS: Record<string, number> = {
    unidade: 200,
    titular: 480,
    situacao: 200,
    procuracao: 480,
    assinatura: 480,
  }
  const LARGURA_TOTAL_MAXIMA_A4 = 1000
  const clampLargura = (colKey: string, valor: unknown): number => {
    const n = typeof valor === 'number' && Number.isFinite(valor) ? Math.round(valor) : 0
    const min = LARGURAS_MINIMAS[colKey] || 60
    const max = LARGURAS_MAXIMAS[colKey] || 480
    if (n <= 0) return LARGURAS_PADRAO[colKey] || 100
    return Math.min(max, Math.max(min, n))
  }
  const sanearLarguras = (entrada: unknown): Record<string, number> => {
    if (!entrada || typeof entrada !== 'object') return { ...LARGURAS_PADRAO }
    const fonte = entrada as Record<string, unknown>
    return Object.keys(LARGURAS_PADRAO).reduce<Record<string, number>>(
      (acc, key) => ({ ...acc, [key]: clampLargura(key, fonte[key]) }),
      {},
    )
  }
  /** Ajusta a soma ao papel mantendo as proporções entre colunas. */
  const escalarParaA4 = (l: Record<string, number>): Record<string, number> => {
    const total = Object.values(l).reduce((s, v) => s + v, 0)
    if (total <= LARGURA_TOTAL_MAXIMA_A4) return l
    const fator = LARGURA_TOTAL_MAXIMA_A4 / total
    return Object.keys(l).reduce<Record<string, number>>(
      (acc, key) => ({ ...acc, [key]: Math.max(40, Math.round(l[key] * fator)) }),
      {},
    )
  }

  const [largurasColunas, setLargurasColunas] = useState<Record<string, number>>(() => {
    try {
      const salvo = localStorage.getItem(STORAGE_KEY_LARGURAS)
      if (salvo) {
        const parsed = JSON.parse(salvo)
        return sanearLarguras({ ...LARGURAS_PADRAO, ...parsed })
      }
    } catch {
      /* ignore */
    }
    return { ...LARGURAS_PADRAO }
  })

  // Salvar larguras ao alterar
  const salvarLarguraColuna = (colKey: string, novaLargura: number) => {
    setLargurasColunas((antigas) => {
      const min = LARGURAS_MINIMAS[colKey] || 60
      const ajustada = Math.max(min, Math.round(novaLargura))
      const novo = { ...antigas, [colKey]: ajustada }
      try {
        localStorage.setItem(STORAGE_KEY_LARGURAS, JSON.stringify(novo))
      } catch {
        /* ignore */
      }
      return novo
    })
  }

  // Restaurar larguras ao padrão
  const restaurarLargurasPadrao = () => {
    setLargurasColunas(LARGURAS_PADRAO)
    try {
      localStorage.removeItem(STORAGE_KEY_LARGURAS)
    } catch {
      /* ignore */
    }
    toast({
      title: 'Larguras restauradas',
      description: 'As colunas da lista de presença voltaram à largura padrão.',
    })
  }

  // Iniciar arraste de redimensionamento (Mouse ou Touch)
  const iniciarRedimensionamento = (
    colKey: string,
    eventoInicial: React.MouseEvent | React.TouchEvent,
  ) => {
    eventoInicial.preventDefault()
    eventoInicial.stopPropagation()

    const clientXInicial =
      'touches' in eventoInicial ? eventoInicial.touches[0].clientX : eventoInicial.clientX
    const larguraInicial = largurasColunas[colKey] || LARGURAS_PADRAO[colKey] || 100
    const min = LARGURAS_MINIMAS[colKey] || 60

    let larguraAtual = larguraInicial

    const onPointerMove = (e: MouseEvent | TouchEvent) => {
      const currentX = 'touches' in e ? e.touches[0].clientX : (e as MouseEvent).clientX
      const deltaX = currentX - clientXInicial
      larguraAtual = Math.max(min, Math.round(larguraInicial + deltaX))

      setLargurasColunas((prev) => ({
        ...prev,
        [colKey]: larguraAtual,
      }))
    }

    const onPointerUp = () => {
      window.removeEventListener('mousemove', onPointerMove)
      window.removeEventListener('mouseup', onPointerUp)
      window.removeEventListener('touchmove', onPointerMove)
      window.removeEventListener('touchend', onPointerUp)
      window.removeEventListener('touchcancel', onPointerUp)

      document.body.style.cursor = ''
      document.body.style.userSelect = ''

      // Persistir valor final
      setLargurasColunas((prev) => {
        const finalObj = { ...prev, [colKey]: larguraAtual }
        try {
          localStorage.setItem(STORAGE_KEY_LARGURAS, JSON.stringify(finalObj))
        } catch {
          /* ignore */
        }
        return finalObj
      })
    }

    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'

    window.addEventListener('mousemove', onPointerMove, { passive: true })
    window.addEventListener('mouseup', onPointerUp)
    window.addEventListener('touchmove', onPointerMove, { passive: true })
    window.addEventListener('touchend', onPointerUp)
    window.addEventListener('touchcancel', onPointerUp)
  }

  // Unidades combinadas com status de presença
  const mapaPresencas = new Map<string, PresencaAssinaturaRecord>()
  presencasAssinadas.forEach((p) => mapaPresencas.set(p.unidade, p))

  // v0.0.344: momento do VOTO dos remotos — comprovante mais recente por unidade
  // (comprovantes chegam em -created; a primeira ocorrência de cada unidade vence).
  const momentoVotoPorUnidade = useMemo(() => {
    const mapa = new Map<string, string>()
    comprovantes.forEach((c) => {
      if (c.unidade && !mapa.has(c.unidade)) mapa.set(c.unidade, c.data_hora)
    })
    return mapa
  }, [comprovantes])
  // Momento de registro da presença: comprovante (voto) > assinatura > legado
  const momentoRegistroDe = (p: PresencaAssinaturaRecord | PresencaRecord): string => {
    const iso =
      momentoVotoPorUnidade.get(p.unidade) ||
      ('data_hora_assinatura' in p ? p.data_hora_assinatura : undefined) ||
      ('data_hora' in p ? p.data_hora : undefined) ||
      ''
    return iso ? new Date(iso).toLocaleString('pt-BR') : '—'
  }

  // v0.0.385: sessão selecionada no filtro (null = "Todas as sessões")
  const sessaoSelecionada =
    sessaoFiltro !== SESSAO_FILTRO_TODAS ? sessoes.find((s) => s.id === sessaoFiltro) || null : null

  // Presença por unidade respeitando o filtro de sessão (helper
  // listaPresencaSessoes): 'remota_intervalo_removida' NUNCA aparece como
  // presente — nem em "Todas as sessões"; com uma sessão selecionada, só entra
  // a presença vinculada (presencas.sessao) ou dentro da janela daquela sessão.
  // Dedupe por unidade mantido: o registro com assinatura (presencas_assinatura)
  // prevalece sobre o legado quando passa no filtro (percorre do fim ao início).
  const presencaFiltrada = new Map<string, PresencaQualquer>()
  {
    const candidatos = new Map<string, PresencaQualquer[]>()
    presencasAntigas.forEach((p) => {
      if (!p.unidade) return
      const arr = candidatos.get(p.unidade)
      if (arr) arr.push(p)
      else candidatos.set(p.unidade, [p])
    })
    presencasAssinadas.forEach((p) => {
      if (!p.unidade) return
      const arr = candidatos.get(p.unidade)
      if (arr) arr.push(p)
      else candidatos.set(p.unidade, [p])
    })
    candidatos.forEach((registros, uId) => {
      const momento = momentoVotoPorUnidade.get(uId)
      for (let i = registros.length - 1; i >= 0; i--) {
        if (presencaNaSessao(registros[i], sessaoSelecionada, momento)) {
          presencaFiltrada.set(uId, registros[i])
          break
        }
      }
    })
  }
  // Rótulo da sessão para o quadro "Sessão:" da impressão limpa / tela
  // (v0.0.456): "Sessão 1 - 16/10/2026 - 19:30 - 21:30" — UMA ocorrência do
  // nome da sessão, sem duplicar o prefixo do título nem o "Sessão: " da linha.
  const sessaoRotuloImpressao = rotuloSessaoCabecalho(sessaoSelecionada)

  // Calibração por MEDIDA DE TEXTO real (canvas) — v0.0.193:
  //   Nome          = maior nome de TITULAR em UMA linha, sem folga excessiva;
  //   Procurador(a) = maior nome de PROCURADOR em UMA linha (ex.: "Edilaine
  //                   Pereira Lima Zanoni" não pode quebrar em duas).
  //   Assinatura continua recebendo o espaço que sobrar.
  const FONTE_MEDICAO = '600 12px Inter, "Segoe UI", Arial, sans-serif'
  const medirTextoPx = (txt: string, fonte?: string): number => {
    const t = (txt || '').trim()
    if (!t) return 0
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d')
    if (!ctx) return t.length * 6.2
    // v0.0.344: cabeçalho da tabela usa outra fonte/tamanho (11px semibold) —
    // medir com a fonte real evita subestimar a largura do título.
    ctx.font = fonte || FONTE_MEDICAO
    return ctx.measureText(t).width
  }
  // v0.0.344: o cabeçalho é uppercase + letter-spacing; a medida soma os dois.
  const medirCabecalhoThPx = (txt: string, fonte: string, espacamentoPx: number): number => {
    const t = (txt || '').trim().toUpperCase()
    if (!t) return 0
    return medirTextoPx(t, fonte) + Math.max(0, t.length - 1) * espacamentoPx
  }
  const larguraIdealTitular = useMemo(() => {
    // v0.0.344: a célula do titular vai em DUAS linhas (nome em cima, CPF ou
    // "Cadastrado" embaixo) — a coluna mede o MAIOR NOME puro (e o rótulo
    // "CPF: 000.000.000-00", quando houver CPF na lista), nunca a linha antiga.
    const candidatos = [
      ...presencasAssinadas.map((p) => p.nome || ''),
      // Só nomes resolvíveis: placeholder "Condômino Apto NNNN" não mede largura.
      ...unidades.map((u) => nomesTitulares[u.id] || ''),
    ]
    if (presencasAssinadas.some((p) => !!p.cpf)) {
      candidatos.push('CPF: 000.000.000-00')
    }
    const maiorPx = candidatos.reduce((m, n) => Math.max(m, medirTextoPx(n)), 0)
    const ideal = Math.ceil(maiorPx) + 26 // padding das células + folga mínima
    return Math.min(400, Math.max(LARGURAS_MINIMAS.titular, ideal))
    // nomesTitulares participa da medição (nome resolvido pode ser maior)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [presencasAssinadas, unidades, nomesTitulares])

  // v0.0.237: a célula Procurador(a) renderiza "Nome — CPF: 000.000.000-00" em
  // UMA linha só (whitespace-nowrap), então a largura tem de medir o CONTEÚDO
  // completo da linha (nome + " — CPF: 000.000.000-00"), não só o nome — era
  // essa diferença que quebrava a célula em duas linhas.
  const larguraIdealProcuracao = useMemo(() => {
    // v0.0.390: procurador vindo de qualquer fonte — presencas_assinatura
    // (nome_procurador) e presencas (procurador_nome, fluxo por sessão).
    const candidatos = [
      ...presencasAssinadas
        .filter((p) => p.forma === 'procuracao')
        .map((p) => p.nome_procurador || ''),
      ...presencasAntigas.map((p) => p.procurador_nome || ''),
    ].filter((n) => n.trim().length > 0)
    const maior = candidatos.reduce((m, n) => (n.length > m.length ? n : m), '')
    if (!maior) return LARGURAS_PADRAO.procuracao
    // v0.0.392: nome e CPF agora são DUAS linhas (nome em cima, CPF embaixo) —
    // a coluna mede o NOME PURO, nunca a linha antiga "Nome — CPF: ...".
    const ideal = Math.ceil(medirTextoPx(maior)) + 26
    return Math.min(480, Math.max(LARGURAS_MINIMAS.procuracao, ideal))
  }, [presencasAssinadas, presencasAntigas])

  const [largurasAplicadas, setLargurasAplicadas] = useState<Record<string, number>>(() =>
    sanearLarguras(largurasColunas),
  )
  const jaAjustado = useMemo(() => {
    try {
      return !!localStorage.getItem(STORAGE_KEY_LARGURAS)
    } catch {
      return false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (jaAjustado) return
    setLargurasAplicadas((prev) => ({
      ...prev,
      titular: larguraIdealTitular,
      procuracao: larguraIdealProcuracao,
    }))
  }, [jaAjustado, larguraIdealTitular, larguraIdealProcuracao])
  // v0.0.233: raiz do defeito de impressão — a largura impressa deriva SEMPRE
  // do estado real da tabela no momento da impressão, saneado e contido ao
  // papel; o localStorage nunca é aplicado cru.
  const largurasFinais = escalarParaA4(jaAjustado ? largurasColunas : largurasAplicadas)
  // v0.0.339: sem NENHUM procurador na assembleia, a coluna Procurador(a) recolhe.
  // v0.0.344: a largura recolhida é calibrada pela MEDIDA REAL do cabeçalho —
  // medirTextoPx("PROCURADOR(A)") + padding das células (nunca 72px fixo), para o
  // título nunca truncar. v0.0.341: a folga que sobra NUNCA vai para a coluna
  // Nome (que deve terminar logo após o maior nome) — vai para Assinatura.
  // Com procuradores, a coluna volta à largura calibrada (comportamento anterior).
  // v0.0.390: também presencas (fluxo por sessão, procurador_nome) — só
  // presencas_assinatura recolhia a coluna quando o procurador vinha do fluxo novo.
  const temProcuradorNaAssembleia =
    presencasAssinadas.some((p) => p.forma === 'procuracao' || !!p.nome_procurador) ||
    presencasAntigas.some((p) => !!p.procurador_nome)
  // Cabeçalho da tela é text-[11px] uppercase tracking-wider semibold.
  const LARGURA_PROCURADOR_RECOLHIDA = Math.max(
    72,
    Math.ceil(medirCabecalhoThPx('Procurador(a)', '600 11px Poppins, sans-serif', 0.6)) + 22,
  )
  const larguraColProcurador = temProcuradorNaAssembleia
    ? largurasFinais.procuracao
    : LARGURA_PROCURADOR_RECOLHIDA
  // v0.0.341: a coluna Nome NÃO recebe a largura da Procurador(a) recolhida —
  // fica no conteúdo (largurasFinais.titular) e a sobra vai para Assinatura.
  const larguraCols: Record<string, number> = {
    unidade: largurasFinais.unidade,
    titular: largurasFinais.titular,
    situacao: largurasFinais.situacao,
    procuracao: larguraColProcurador,
    assinatura: largurasFinais.assinatura + (largurasFinais.procuracao - larguraColProcurador),
  }
  const percentuais: Record<string, string> = (() => {
    const total = Object.values(larguraCols).reduce((s, v) => s + v, 0) || 1
    return Object.keys(larguraCols).reduce<Record<string, string>>((acc, key) => {
      return { ...acc, [key]: `${((larguraCols[key] / total) * 100).toFixed(2)}%` }
    }, {})
  })()
  // Toda célula que pode receber nome/cpf quebra em vez de estourar a coluna.
  const ESTILO_CELULA_UNIDADE =
    'style="padding:6px 8px;border:1px solid #D5DCE5;text-align:center;font-weight:bold;word-break:break-word;overflow-wrap:anywhere;"'
  // v0.0.339: nome/CPF em UMA linha (nowrap) — corta com reticências se exceder a coluna
  const ESTILO_CELULA_TEXTO =
    'style="padding:6px 8px;border:1px solid #D5DCE5;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;"'
  // v0.0.344: célula Nome da impressão limpa em DUAS linhas (nome/CPF ou
  // nome/"Cadastrado") — nome quebra se exceder, segunda linha nunca estica.
  const ESTILO_CELULA_NOME =
    'style="padding:6px 8px;border:1px solid #D5DCE5;word-break:break-word;overflow-wrap:anywhere;"'
  const ESTILO_CELULA_CENTRO =
    'style="padding:6px 8px;border:1px solid #D5DCE5;text-align:center;word-break:break-word;overflow-wrap:anywhere;"'
  // v0.0.237: célula Procurador(a) da impressão limpa — nome e CPF em UMA linha
  // só (white-space:nowrap), sem a quebra global de td; overflow extremo some
  // pela largura fixa da coluna (table-layout:fixed), nunca quebra por padrão.
  // v0.0.341: cabeçalho Procurador(a) SEMPRE completo e legível (nowrap, sem
  // encolher) mesmo com a coluna recolhida a 72px.
  // v0.0.392: célula Procurador(a) da impressão limpa em DUAS linhas (nome em
  // cima, CPF embaixo em mono 9px) — nome quebra se exceder a coluna; a segunda
  // linha nunca estica a célula (mesmo padrão da célula Nome, v0.0.344).
  const ESTILO_CELULA_PROCURADOR =
    'style="padding:6px 8px;border:1px solid #D5DCE5;word-break:break-word;overflow-wrap:anywhere;"'
  const ESTILO_TH_PROCURADOR = 'style="white-space:nowrap;overflow:hidden;"'

  // Utilitário para extrair apenas a numeração da unidade
  const formatarApenasNumeroUnidade = (identificador?: string): string => {
    if (!identificador) return '—'
    const limpo = identificador.trim()
    // 1. Tentar casar dígitos (ex: "Unidade 12" -> "12", "Apto 304" -> "304", "101A" -> "101")
    const matchNumero = limpo.match(/\d+/)
    if (matchNumero) {
      return matchNumero[0]
    }
    // 2. Se não contiver número explícito, remover palavras como "Unidade", "Apto", "Lote", "Casa"
    const semPrefixo = limpo.replace(
      /^(unidade|unid\.?|apto\.?|apartamento|lote|casa|sala|bloco)\s*/i,
      '',
    )
    return semPrefixo || limpo
  }

  // Descrição completa da unidade para tooltip / title
  const obterDescricaoCompletaUnidade = (u: UnidadeRecord): string => {
    const rotulo = u.tipo_unidade || rotuloUnidade || 'Unidade'
    const partes: string[] = [`${rotulo} ${u.identificador || ''}`.trim()]
    if (u.bloco) partes.push(`Bloco: ${u.bloco}`)
    if (u.andar) partes.push(`Andar: ${u.andar}`)
    if (u.posicao_numero) partes.push(`Posição: ${u.posicao_numero}`)
    return partes.join(' • ')
  }

  // Unidades filtradas pela busca
  const unidadesFiltradas = unidades.filter((u) => {
    // v0.0.385: com uma sessão selecionada, só entram unidades presentes naquela sessão
    if (sessaoSelecionada && !presencaFiltrada.has(u.id)) return false
    if (!busca.trim()) return true
    const termo = busca.toLowerCase()
    const ident = (u.identificador || '').toLowerCase()
    const num = formatarApenasNumeroUnidade(u.identificador).toLowerCase()
    const bloco = (u.bloco || '').toLowerCase()
    // Busca por nome só em nomes resolvíveis — placeholder nunca é termo de busca.
    const resp = (nomesTitulares[u.id] || '').toLowerCase()
    const pres = mapaPresencas.get(u.id)
    const proc = (pres?.nome_procurador || '').toLowerCase()
    return (
      ident.includes(termo) ||
      num.includes(termo) ||
      bloco.includes(termo) ||
      resp.includes(termo) ||
      proc.includes(termo)
    )
  })

  // v0.0.338: o Quórum Presente da Lista soma TODAS as presenças registradas da
  // assembleia — presencas_assinatura (presencial/remoto/procuração) + presencas
  // (legado: credenciamento remoto/digital e registros pré-assinatura), que é o
  // comparecimento que a mesa considera. Dedup por UNIDADE: uma unidade com mais
  // de um registro (ex.: troca de credenciamento) conta uma vez só; o registro
  // com assinatura prevalece sobre o legado.
  // v0.0.385: presenças unificadas = presencaFiltrada (filtro de sessão
  // aplicado; remota_intervalo_removida fora — nem em "Todas as sessões").
  // Dedupe por unidade mantido (assinatura prevalece sobre o legado).
  const presencasUnificadas = Array.from(presencaFiltrada.values())
  const formaDaPresenca = (p: PresencaAssinaturaRecord | PresencaRecord): string =>
    'forma' in p ? p.forma : p.tipo
  const totalPresentes = presencasUnificadas.length
  const totalPresencial = presencasUnificadas.filter(
    (p) => formaDaPresenca(p) === 'presencial',
  ).length
  const totalRemoto = presencasUnificadas.filter((p) => formaDaPresenca(p) === 'remoto').length
  const totalProcuracao = presencasUnificadas.filter(
    (p) => formaDaPresenca(p) === 'procuracao',
  ).length
  // Desdobramento discreto exibido ao lado do quórum (tela e impressão limpa)
  // v0.0.336: termo escolhido pelo usuário — "no salão" no lugar de "presenciais"
  const partesDesdobramento = [
    totalPresencial > 0 ? `${totalPresencial} no salão` : '',
    totalRemoto > 0 ? `${totalRemoto} remota${totalRemoto > 1 ? 's' : ''}` : '',
    totalProcuracao > 0 ? `${totalProcuracao} por procuração` : '',
  ].filter(Boolean)
  const desdobramentoQuorum = partesDesdobramento.length
    ? ` — sendo ${partesDesdobramento.join(', ')}`
    : ''
  // v0.0.457: linha única do Quórum Presente, compartilhada pelas três saídas
  // da Lista de Presença (tela, impressão limpa e PDF ZapSign) — texto idêntico,
  // impresso em linha PRÓPRIA abaixo do título da assembleia (nunca sobreposto).
  const textoQuorumPresente = `Quórum Presente: ${totalPresentes} de ${unidades.length} unidades (${((totalPresentes / (unidades.length || 1)) * 100).toFixed(1)}%)${desdobramentoQuorum}`

  // v0.0.386: fluxo oficial — REGISTRAR PRESENÇA EM SESSÃO (inclusive retroativa).
  // Grava via hook oficial (presenca_registrar_sessao.js) com evento de auditoria
  // encadeado 'presenca_vinculada_sessao' e justificativa do operador. Nada é
  // inserido fora do fluxo da UI.
  const abrirModalRegistrarSessao = () => {
    // Pré-seleciona a sessão do filtro (se houver) e limpa o formulário
    setSessaoIdSessao(sessaoSelecionada?.id || '')
    setUnidadeIdSessao('')
    setRetroativoSessao(false)
    setJustificativaSessao('')
    setDataHoraSessao('')
    setFormaSessao('presencial')
    setNomeProcuradorSessao('')
    setCpfProcuradorSessao('')
    setCorrecaoEmEdicao(null)
    setModalSessaoAberto(true)
  }

  // v0.0.392: abrir o modal em modo EDIÇÃO — dados atuais pré-carregados (forma,
  // procurador nome/CPF), justificativa vazia; grava via hook presenca_corrigir.js
  // (UPDATE in place, auditoria encadeada) — nunca novo registro.
  const abrirModalCorrigirPresenca = (unidadeId: string, sessaoId: string) => {
    const presFiltrada = presencaFiltrada.get(unidadeId)
    if (!presFiltrada) return
    // Guarda INVERTIDA (fix v0.0.392): o hook presenca_corrigir.js só atualiza a
    // collection `presencas` (fluxo novo por sessão, campo `tipo`). O campo
    // `forma` existe só em `presencas_assinatura` (lista assinada legado) —
    // essas, sim, não são corrigíveis por aqui.
    if ('forma' in presFiltrada) {
      toast({
        title: 'Correção não disponível',
        description:
          'Presenças do fluxo antigo (assinatura em papel) não são corrigíveis por aqui.',
        variant: 'destructive',
      })
      return
    }
    const procDados = dadosProcuradorDePresenca(presFiltrada)
    // v0.0.454: 'remoto' entra como forma corrigível (a 3ª forma) — pré-carregada
    // quando o registro da sessão está gravado como remoto (caso: unidade 701).
    const formaAtual: FormaPresencaSessao =
      presFiltrada.tipo === 'procuracao'
        ? 'procuracao'
        : presFiltrada.tipo === 'remoto'
          ? 'remoto'
          : 'presencial'
    setSessaoIdSessao(sessaoId)
    setUnidadeIdSessao(unidadeId)
    setFormaSessao(formaAtual)
    setNomeProcuradorSessao(procDados.nome || '')
    setCpfProcuradorSessao(procDados.cpf ? formatarCpf(procDados.cpf) : '')
    setRetroativoSessao(false)
    setJustificativaSessao('')
    setDataHoraSessao('')
    setCorrecaoEmEdicao({
      presencaId: presFiltrada.id,
      unidadeId,
      sessaoId,
    })
    setModalSessaoAberto(true)
  }

  const handleConfirmarPresencaSessao = async () => {
    if (!deliberacaoAtiva || !sessaoIdSessao || !unidadeIdSessao) return
    if (retroativoSessao && justificativaSessao.trim().length < 5) {
      toast({
        title: 'Justificativa obrigatória',
        description: 'Descreva em pelo menos 5 caracteres o motivo do lançamento retroativo.',
        variant: 'destructive',
      })
      return
    }
    setSalvandoSessao(true)
    try {
      // v0.0.388: por procuração, valida nome (≥3) e CPF (padrão brasileiro)
      const porProcuracao = formaSessao === 'procuracao'
      const nomeProc = nomeProcuradorSessao.trim()
      if (porProcuracao && nomeProc.length < 3) {
        toast({
          title: 'Nome do procurador(a) obrigatório',
          description: 'Informe o nome de quem representa a unidade.',
          variant: 'destructive',
        })
        return
      }
      if (porProcuracao && !validarCpf(cpfProcuradorSessao)) {
        toast({
          title: 'CPF do procurador(a) inválido',
          description: MSG_CPF_INVALIDO,
          variant: 'destructive',
        })
        return
      }
      if (correcaoEmEdicao) {
        // v0.0.392: correção — justificativa sempre obrigatória; UPDATE in place
        // via hook oficial presenca_corrigir.js (auditoria 'presenca_corrigida')
        if (justificativaSessao.trim().length < 5) {
          toast({
            title: 'Justificativa obrigatória',
            description: 'Descreva em pelo menos 5 caracteres o motivo da correção.',
            variant: 'destructive',
          })
          return
        }
        const resp = await api.corrigirPresenca({
          presencaId: correcaoEmEdicao.presencaId,
          forma: formaSessao,
          nomeProcurador: porProcuracao ? nomeProc : '',
          cpfProcurador: porProcuracao ? limparCpf(cpfProcuradorSessao) : '',
          justificativa: justificativaSessao.trim(),
        })
        toast({
          title: 'Presença corrigida',
          description: resp?.message || 'Registro atualizado com justificativa auditada.',
        })
      } else {
        // datetime-local → ISO local (sem conversão de fuso: horário de Brasília)
        const dataHoraIso = dataHoraSessao ? new Date(dataHoraSessao).toISOString() : undefined
        const resp = await api.registrarPresencaEmSessao({
          deliberacaoId: deliberacaoAtiva.id,
          unidadeId: unidadeIdSessao,
          sessaoId: sessaoIdSessao,
          retroativo: retroativoSessao,
          justificativa: retroativoSessao ? justificativaSessao.trim() : '',
          dataHoraComparecimento: dataHoraIso,
          forma: formaSessao,
          nomeProcurador: porProcuracao ? nomeProc : undefined,
          cpfProcurador: porProcuracao ? limparCpf(cpfProcuradorSessao) : undefined,
        })
        toast({
          title: 'Presença registrada',
          description:
            resp?.message ||
            (retroativoSessao
              ? 'Lançamento retroativo gravado com justificativa auditada.'
              : 'Presença vinculada à sessão com sucesso.'),
        })
      }
      setModalSessaoAberto(false)
      setCorrecaoEmEdicao(null)
      // Recarrega presenças para refletir o novo registro da sessão
      await carregarDados(deliberacaoAtiva.id)
      if (sessaoIdSessao) setSessaoFiltro(sessaoIdSessao)
    } catch (err: any) {
      toast({
        title: 'Não foi possível registrar a presença',
        description: getErrorMessage(err) || 'Tente novamente em instantes.',
        variant: 'destructive',
      })
    } finally {
      setSalvandoSessao(false)
    }
  }

  // Imprimir Documento A4 — protocolo "Impressão limpa (sem assinatura eletrônica)"
  const handleImprimirA4 = () => {
    if (tipoGeracao !== 'impressao_limpa') {
      // Via padrão: impressão nativa da própria tela (comportamento atual)
      window.print()
      return
    }

    // Modo limpo: HTML dedicado sem coluna de carimbo SHA-256 e sem rodapé
    // de assinaturas eletrônicas — linha em branco para assinatura a caneta.
    const esc = (s?: string | null) =>
      (s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

    const linhas = unidadesFiltradas
      .map((u) => {
        const presFiltrada = presencaFiltrada.get(u.id)
        const pres = sessaoSelecionada
          ? presFiltrada && 'forma' in presFiltrada
            ? presFiltrada
            : undefined
          : mapaPresencas.get(u.id)
        const forma =
          pres?.forma === 'procuracao'
            ? 'Procuração'
            : pres?.forma === 'remoto'
              ? 'Remoto'
              : pres
                ? 'Presencial'
                : (sessaoSelecionada
                    ? presFiltrada && !('forma' in presFiltrada)
                      ? presFiltrada.tipo
                      : undefined
                    : presencasAntigas.find(
                        (p) => p.unidade === u.id && p.tipo !== 'remota_intervalo_removida',
                      )?.tipo) || 'Ausente'
        // Placeholder "Condômino Apto NNNN" não entra como nome na impressão limpa.
        const nome = pres?.nome || nomesTitulares[u.id] || ''
        // v0.0.389: procurador de presença por sessão (presencas: procurador_nome/
        // procurador_documento) também entra — com sessão, presFiltrada pode ser
        // registro de presencas; sem sessão, a presença legada da unidade.
        const procDe =
          pres ||
          (sessaoSelecionada
            ? presFiltrada && !('forma' in presFiltrada)
              ? presFiltrada
              : undefined
            : presencasAntigas.find(
                (p) => p.unidade === u.id && p.tipo !== 'remota_intervalo_removida',
              ))
        const procDados = dadosProcuradorDePresenca(procDe)
        const proc = procDados.nome || ''
        // v0.0.344: DUAS linhas na célula Nome — presente: nome em cima e CPF
        // embaixo; ausente: nome em cima e "Cadastrado" embaixo.
        const celulaNome = pres
          ? pres.cpf
            ? `${esc(nome)}<br /><span style="font-size:9px;color:#5C6B7A;font-family:monospace;">CPF: ${esc(formatarCpf(pres.cpf))}</span>`
            : esc(nome)
          : nome
            ? `${esc(nome)}<br /><span style="font-size:9px;color:#5C6B7A;font-style:italic;">Cadastrado</span>`
            : '&nbsp;'
        // v0.0.344: remotos com voto gravado têm registro do momento do voto.
        // v0.0.346: o registro do voto remoto É a assinatura do remoto — aparece
        // no campo Assinatura em fonte manuscrita (mesmo slot da tela e do PDF),
        // não como microtexto mono; sem comprovante, linha em branco.
        const momentoVoto = pres?.forma === 'remoto' ? momentoVotoPorUnidade.get(u.id) : undefined
        const celulaAssinatura =
          pres?.forma === 'remoto'
            ? `<span style="font-size:13px;color:#12314F;font-weight:bold;font-family:'Brush Script MT','Segoe Script','Lucida Handwriting',cursive;">${esc(rotuloVotoRemoto(momentoVoto))}</span>`
            : '&nbsp;'
        // v0.0.236: a célula Nome mostra SOMENTE o responsável/titular
        // (nome + CPF). O procurador tem coluna própria ("Procurador(a)") —
        // nunca duplicado com o sufixo "— Procurador: X" na célula de Nome.
        return `<tr>
        <td ${ESTILO_CELULA_UNIDADE}>${esc(formatarApenasNumeroUnidade(u.identificador))}${u.bloco ? `<span style="font-size:8px;font-weight:normal;color:#5C6B7A;display:inline;"> ${esc(u.bloco.replace(/^Bloco\s+/i, 'Bl. '))}</span>` : ''}</td>
        <td ${ESTILO_CELULA_NOME}>${celulaNome}</td>
        <td ${ESTILO_CELULA_CENTRO}>${esc(forma)}</td>
        <td ${ESTILO_CELULA_PROCURADOR}>${proc ? esc(proc) : '&nbsp;'}${procDados.cpf ? `<br /><span style="font-size:9px;color:#5C6B7A;font-family:monospace;">CPF: ${esc(formatarCpf(procDados.cpf))}</span>` : ''}</td>
        <td ${ESTILO_CELULA_CENTRO}>${celulaAssinatura}</td>
      </tr>`
      })
      .join('')

    const html = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8" />
<title>Lista de Presença — ${esc(deliberacaoAtiva?.titulo || nomeCondominio)}</title>
<style>
  @page { size: A4; margin: 8.5mm 15mm 15mm 15mm; }
  body { font-family: Georgia, 'Times New Roman', serif; color: #12314F; margin: 0; }
  /* v0.0.233: layout fixo + larguras em % derivadas da tabela da tela —
     localStorage nunca aplicado cru; texto quebra sem estourar a coluna. */
  table { width: 100%; table-layout: fixed; border-collapse: collapse; font-family: Arial, Helvetica, sans-serif; font-size: 11px; }
 th { background: #F1F4F8; border: 1px solid #D5DCE5; padding: 6px 8px; font-size: 10px; text-transform: uppercase; letter-spacing: 0.05em; word-break: break-word; overflow-wrap: anywhere; }
 thead { display: table-header-group; }
 tr { page-break-inside: avoid; }
 /* v0.0.237: td SEM quebra global — apenas a coluna Procurador(a) recebe
    white-space:nowrap inline; colunas Nome/Unidade preservam a quebra por
    overflow (break-word) via classes inline de cada célula. */
 td { padding: 6px 8px; border: 1px solid #D5DCE5; }
</style>
</head>
<body>
  <header style="border-bottom:2px solid #12314F;padding-bottom:12px;margin-bottom:18px;text-align:center;font-family:Arial,Helvetica,sans-serif;">
    <div style="display:flex;align-items:center;justify-content:space-between;">
      ${logoUrl ? `<img src="${logoUrl}" alt="${esc(nomeCondominio)}" style="height:48px;width:48px;object-fit:contain;" />` : ''}
      <div style="flex:1;min-width:0;text-align:center;padding:0 16px;">
        <span style="font-size:10px;text-transform:uppercase;letter-spacing:0.15em;font-weight:bold;color:#1F6B94;display:block;">Plataforma Virtual Koinon</span>
        <h1 style="font-size:18px;font-weight:bold;text-transform:uppercase;margin:2px 0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(nomeCondominio)}</h1>
        <p style="font-size:12px;color:#5C6B7A;margin:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">Lista Oficial de Presença e Registro de Comparecimento em Assembleia</p>
      </div>
      <div style="text-align:right;font-size:11px;font-family:monospace;color:#5C6B7A;">Emissão:<br /><strong style="color:#12314F;">${new Date().toLocaleDateString('pt-BR')}</strong></div>
    </div>
    <!-- v0.0.457: título SEM o prefixo "Assembleia:" e quórum em linha PRÓPRIA
         abaixo — duas linhas empilhadas, nunca sobrepostas (recorte do usuário). -->
    <div style="background:#F1F4F8;border:1px solid #D5DCE5;padding:8px 10px;border-radius:4px;font-size:12px;font-weight:600;margin-top:8px;">
      <div style="overflow-wrap:anywhere;line-height:1.4;">${esc(deliberacaoAtiva?.titulo || '—')}</div>
      <div style="white-space:nowrap;line-height:1.6;">${esc(textoQuorumPresente)}</div>
    </div>
    ${sessaoRotuloImpressao ? `<div style="background:#F1F4F8;border:1px solid #D5DCE5;border-top:none;padding:6px 10px;font-size:11px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(sessaoRotuloImpressao)}</div>` : ''}
  </header>

  <table>
    <thead>
      <tr>
        <th style="width:${percentuais.unidade};">Unidade</th>
        <th style="width:${percentuais.titular};">Nome</th>
        <th style="width:${percentuais.situacao};">Situação</th>
        <th style="width:${percentuais.procuracao};${ESTILO_TH_PROCURADOR}">Procurador(a)</th>
        <th style="width:${percentuais.assinatura};">Assinatura</th>
      </tr>
    </thead>
    <tbody>
      ${linhas || '<tr><td colspan="5" style="padding:24px;text-align:center;color:#5C6B7A;font-style:italic;">Nenhuma unidade encontrada para os critérios selecionados.</td></tr>'}
    </tbody>
  </table>

  <footer style="margin-top:10px;font-family:Arial,Helvetica,sans-serif;">
    <div style="display:flex;justify-content:space-around;text-align:center;">
      <div style="width:45%;">
        <div style="border-bottom:1px solid #12314F;height:48px;"></div>
        <p style="margin:6px 0 0;font-size:12px;font-weight:bold;">${esc(deliberacaoAtiva?.mesa_presidente_nome || 'Presidente da Mesa Diretora')}</p>
        <p style="margin:2px 0 0;font-size:10px;color:#5C6B7A;">Presidente da Assembleia${deliberacaoAtiva?.mesa_presidente_cpf ? ` — CPF: ${esc(formatarCpf(deliberacaoAtiva.mesa_presidente_cpf))}` : ''}</p>
      </div>
      <div style="width:45%;">
        <div style="border-bottom:1px solid #12314F;height:48px;"></div>
        <p style="margin:6px 0 0;font-size:12px;font-weight:bold;">${esc(deliberacaoAtiva?.mesa_secretario_nome || 'Secretário(a) da Mesa')}</p>
        <p style="margin:2px 0 0;font-size:10px;color:#5C6B7A;">Secretário(a) dos Trabalhos${deliberacaoAtiva?.mesa_secretario_cpf ? ` — CPF: ${esc(formatarCpf(deliberacaoAtiva.mesa_secretario_cpf))}` : ''}</p>
      </div>
    </div>
    <p style="margin-top:24px;padding-top:10px;border-top:1px solid #D5DCE5;text-align:center;font-size:9px;color:#5C6B7A;">
      Documento emitido pela Plataforma Virtual Koinon — ${esc(nomeCondominio)} em conformidade com a Lei 10.406/2002 e LGPD (Lei 13.709/2018).
    </p>
  </footer>
</body>
</html>`

    imprimirHtmlDocumentoLimpo(html, 'Lista de Presença')
  }

  // Enviar a Lista de Presença para assinatura via ZapSign (mesmo padrão da ata)
  const handleEnviarZapsign = async () => {
    if (!deliberacaoAtiva) {
      toast({ title: 'Selecione uma deliberação', variant: 'destructive' })
      return
    }
    if (presencasAssinadas.length === 0) {
      toast({
        title: 'Nenhuma presença registrada',
        description: 'Registre ao menos uma presença antes de enviar à ZapSign.',
        variant: 'destructive',
      })
      return
    }

    setZapsignEnviando(true)
    try {
      // 1. Garantir registro da lista no banco (persistência de status/links)
      let listaId = listaDbId
      if (!listaId) {
        const criada = await api.criarListaPresenca({
          deliberacao: deliberacaoAtiva.id,
          titulo: deliberacaoAtiva.titulo || 'Lista de Presença',
        })
        listaId = criada.id
        setListaDbId(listaId)
      }

      // 2. Gerar PDF completo em bytes (margens oficiais Koinon)
      // v0.0.237: nomeProcurador carrega "Nome — CPF: 000.000.000-00" completo —
      // o PDF ZapSign calibra a largura da coluna Procurador(a) por essa string
      // e a renderiza em uma linha só (getTextWidth/split), nunca quebrada.
      // v0.0.338: mesma fonte unificada do Quórum Presente — presencas_assinatura
      // + presencas legado (credenciamento remoto), deduplicado por unidade.
      // Unidade presente só no legado entra com o nome do titular resolvido.
      // v0.0.344: a lista espelha a TELA — TODAS as unidades entram (presentes
      // com CPF na segunda linha; ausentes com "Cadastrado"); remotos levam o
      // MOMENTO DO VOTO (comprovante) na coluna Registro.
      const mapaUnificadas = new Map(presencasUnificadas.map((p) => [p.unidade, p]))
      // v0.0.385: com sessão selecionada, o PDF espelha a TELA — só as unidades
      // presentes naquela sessão entram; "Todas as sessões" mantém as unidades todas.
      const unidadesParaPdf = sessaoSelecionada ? unidadesFiltradas : unidades
      const linhas = unidadesParaPdf.map((u) => {
        const p = mapaUnificadas.get(u.id)
        const assinada = p && 'forma' in p ? p : undefined
        const legada = p && !('forma' in p) ? p : undefined
        return {
          identificadorUnidade: formatarIdentificadorUnidade(
            u.identificador,
            u.tipo_unidade,
            rotuloUnidade,
          ),
          nomeParticipante: (p ? p.nome : nomesTitulares[u.id]) || '—',
          cpfParticipante: assinada?.cpf || undefined,
          forma: p ? assinada?.forma || legada!.tipo || 'presencial' : 'ausente',
          // v0.0.389: procurador de presença por sessão (presencas:
          // procurador_nome/procurador_documento) entra como fonte alternativa
          // ao presencas_assinatura (nome_procurador/cpf_procurador).
          // v0.0.393: nome e CPF separados — o PDF monta DUAS linhas
          // (nome em cima, CPF embaixo); largura mede só o nome puro.
          nomeProcurador: (() => {
            const procAssinada = assinada ? dadosProcuradorDePresenca(assinada) : undefined
            const procLegada = legada ? dadosProcuradorDePresenca(legada) : undefined
            return procAssinada?.nome || procLegada?.nome
          })(),
          cpfProcurador: (() => {
            const procAssinada = assinada ? dadosProcuradorDePresenca(assinada) : undefined
            const procLegada = legada ? dadosProcuradorDePresenca(legada) : undefined
            const cpf = procAssinada?.cpf || procLegada?.cpf
            return cpf ? formatarCpf(cpf) : undefined
          })(),
          dataHora: assinada?.data_hora_assinatura
            ? new Date(assinada.data_hora_assinatura).toLocaleString('pt-BR')
            : legada?.data_hora
              ? new Date(legada.data_hora).toLocaleString('pt-BR')
              : '',
          momentoVoto: momentoVotoPorUnidade.get(u.id)
            ? new Date(momentoVotoPorUnidade.get(u.id) as string).toLocaleString('pt-BR')
            : undefined,
          // v0.0.346: ISO bruto do comprovante — desenha a assinatura/registro do
          // remoto ("Voto às HH:MM") no campo Assinatura do PDF ZapSign
          momentoVotoIso: (momentoVotoPorUnidade.get(u.id) as string) || undefined,
          modoAssinatura: assinada?.formato_assinatura || undefined,
        }
      })

      const bytes = await gerarPdfListaPresencaComHash({
        nomeCondominio: nomeCondominio || 'Condomínio',
        logoDataUrl: logoUrl || null,
        tituloDeliberacao: deliberacaoAtiva.titulo || 'Lista de Presença',
        dataAssembleia: deliberacaoAtiva.data_assembleia
          ? new Date(deliberacaoAtiva.data_assembleia).toLocaleDateString('pt-BR')
          : null,
        localAssembleia: deliberacaoAtiva.local_assembleia || null,
        linhas,
        // v0.0.456: cabeçalho ZapSign com o rótulo ÚNICO da sessão no formato
        // "Sessão 1 - 16/10/2026 - 19:30 - 21:30" (sem duplicar o prefixo
        // "Sessão N" do título, que já vem dedupe em rotuloSessaoCabecalho)
        sessaoTitulo: sessaoSelecionada ? rotuloSessaoCabecalho(sessaoSelecionada) : undefined,
        sessaoJanela: undefined,
        // v0.0.457: linha do Quórum Presente no PDF ZapSign — MESMO texto da tela
        // e da impressão limpa (textoQuorumPresente), em linha própria abaixo
        // do título da assembleia.
        quorumTexto: textoQuorumPresente,
        presidente: assinaturaPresidente
          ? { nome: assinaturaPresidente.assinante_nome, cpf: assinaturaPresidente.assinante_cpf }
          : null,
        secretario: assinaturaSecretario
          ? { nome: assinaturaSecretario.assinante_nome, cpf: assinaturaSecretario.assinante_cpf }
          : null,
        viaZapsign: true,
      })

      const base64 = bytesToBase64(bytes)

      // 3. Enviar ao hook ZapSign
      const resp = await api.enviarListaPresencaZapsign(listaId, {
        deliberacaoId: deliberacaoAtiva.id,
        pdfBase64: base64,
        nomeDocumento: `Lista de Presença — ${deliberacaoAtiva.titulo || 'Assembleia'}${
          sessaoSelecionada ? ` (${tituloCurtoSessao(sessaoSelecionada)})` : ''
        }`,
        signatarios: [
          {
            nome: assinaturaPresidente?.assinante_nome || user?.name || 'Presidente da Assembleia',
            email: user?.email || '',
          },
          ...(assinaturaSecretario
            ? [
                {
                  nome: assinaturaSecretario.assinante_nome,
                  email: user?.email || '',
                },
              ]
            : []),
        ],
      })

      setZapsignStatus(resp.zapsign_status || resp.status || '')
      setZapsignDocToken(resp.documento_token)
      setZapsignSignatarios(resp.zapsign_urls || null)
      setZapsignMotivo(resp.message || null)
      setModalZapsignAberto(true)

      await api.registrarEventoAuditoria({
        evento: 'documento_upload',
        fator: `Mesa: Lista de Presença enviada à ZapSign (${resp.zapsign_status}) - token ${resp.documento_token || 'n/d'}`,
        dispositivo: navigator.userAgent,
      })

      const statusFinal = resp.zapsign_status || resp.status || ''
      toast({
        title:
          statusFinal === 'fallback_manual'
            ? 'ZapSign não criou o documento — via manual liberada'
            : 'Lista de Presença enviada à ZapSign',
        description:
          statusFinal === 'fallback_manual'
            ? resp.motivo || resp.message || 'Verifique o motivo exibido no modal.'
            : resp.message || undefined,
        variant: statusFinal === 'fallback_manual' ? 'destructive' : 'default',
      })
    } catch (err: unknown) {
      const msg = getErrorMessage(err, 'Falha ao enviar a Lista de Presença à ZapSign.')
      setZapsignMotivo(msg)
      setZapsignStatus('erro')
      setModalZapsignAberto(true)
      toast({ title: 'Erro ao enviar à ZapSign', description: msg, variant: 'destructive' })
    } finally {
      setZapsignEnviando(false)
    }
  }

  return (
    <div className="space-y-6">
      {/* Cabeçalho de Tela (Oculto em impressão) */}
      <div className="print:hidden flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-slate-900 flex items-center gap-2">
            <UserCheck className="h-5 w-5 text-amber-600" /> Lista de Presença & Assinatura
            Eletrônica
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            Controle de quórum de instalação, presenças remotas/presenciais, indicadores de
            procuração e assinatura digital.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {deliberacoes.length > 0 && (
            <Select
              value={deliberacaoAtiva?.id || ''}
              onValueChange={(val) => {
                const encontrada = deliberacoes.find((d) => d.id === val)
                if (encontrada) carregarDados(encontrada.id)
              }}
            >
              <SelectTrigger className="w-56 text-xs h-9 bg-white border-slate-300">
                <SelectValue placeholder="Selecione a deliberação" />
              </SelectTrigger>
              <SelectContent>
                {deliberacoes.map((d) => (
                  <SelectItem key={d.id} value={d.id} className="text-xs">
                    {d.titulo} ({d.status})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}

          <Button
            size="sm"
            onClick={() => navigate('/mesa/presenca/manual')}
            variant="outline"
            className="text-xs h-9 border-[#0066FF] text-[#0066FF] hover:bg-blue-50 font-medium"
            title="Abrir o Manual de Uso da Lista de Presença com layout profissional para impressão em PDF"
          >
            <BookOpen className="h-4 w-4 mr-1.5" /> Manual (PDF)
          </Button>

          {/* Protocolo "Impressão limpa (sem assinatura eletrônica)" */}
          <Select
            value={tipoGeracao}
            onValueChange={(val) => setTipoGeracao(val as TipoGeracaoPdf)}
          >
            <SelectTrigger
              className="w-64 text-xs h-9 bg-white border-slate-300"
              title={
                tipoGeracao === 'impressao_limpa'
                  ? ROTULO_IMPRESSAO_LIMPA
                  : 'Vias padrão (assinatura eletrônica)'
              }
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="padrao" className="text-xs">
                Vias padrão (assinatura eletrônica)
              </SelectItem>
              <SelectItem value="impressao_limpa" className="text-xs">
                {ROTULO_IMPRESSAO_LIMPA}
              </SelectItem>
            </SelectContent>
          </Select>

          <Button
            size="sm"
            onClick={handleImprimirA4}
            variant="outline"
            className="text-xs h-9 border-slate-300"
          >
            <Printer className="h-4 w-4 mr-1.5" /> Imprimir Documento A4
          </Button>

          <Button
            size="sm"
            onClick={handleEnviarZapsign}
            disabled={zapsignEnviando || !deliberacaoAtiva}
            variant="outline"
            className="text-xs h-9 border-[#0066FF] text-[#0066FF] hover:bg-blue-50 font-medium"
            title="Enviar a Lista de Presença para assinatura eletrônica via ZapSign"
          >
            {zapsignEnviando ? (
              <RefreshCw className="h-4 w-4 mr-1.5 animate-spin" />
            ) : (
              <PenLine className="h-4 w-4 mr-1.5" />
            )}
            Enviar para assinatura (ZapSign)
            {zapsignStatus === 'enviado' && (
              <Badge className="ml-1.5 bg-emerald-100 text-emerald-700 border-emerald-200 text-[10px]">
                Enviado
              </Badge>
            )}
            {(zapsignStatus === 'assinado' || zapsignStatus === 'concluido') && (
              <Badge className="ml-1.5 bg-emerald-600 text-white text-[10px]">Assinado</Badge>
            )}
          </Button>

          <Button
            size="sm"
            onClick={() => setModalPresencaAberto(true)}
            className="bg-amber-600 hover:bg-amber-700 text-white text-xs h-9"
            disabled={!deliberacaoAtiva}
          >
            <UserCheck className="h-4 w-4 mr-1.5" /> Registrar Presença / Assinatura
          </Button>
        </div>
      </div>

      {/* Cards de Métricas (Oculto em impressão) */}
      <div className="print:hidden grid grid-cols-2 sm:grid-cols-4 gap-4">
        <Card className="p-4 border-slate-200">
          <span className="text-xs text-slate-500 font-semibold block">Total de Presentes</span>
          <div className="flex items-baseline gap-2 mt-1">
            <span className="text-2xl font-bold text-slate-900">{totalPresentes}</span>
            <span className="text-xs text-slate-500">/ {unidades.length} unidades</span>
          </div>
        </Card>

        <Card className="p-4 border-slate-200">
          <span className="text-xs text-slate-500 font-semibold block">Presencial</span>
          <span className="text-2xl font-bold text-emerald-700 mt-1 block">{totalPresencial}</span>
        </Card>

        <Card className="p-4 border-slate-200">
          <span className="text-xs text-slate-500 font-semibold block">Remoto / Online</span>
          <span className="text-2xl font-bold text-cyan-700 mt-1 block">{totalRemoto}</span>
        </Card>

        <Card className="p-4 border-slate-200">
          <span className="text-xs text-slate-500 font-semibold block">Por Procuração</span>
          <span className="text-2xl font-bold text-amber-700 mt-1 block">{totalProcuracao}</span>
        </Card>
      </div>

      {/* Barra de Busca e Ações de Tabela (Oculto em impressão) */}
      <div className="print:hidden flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        {/* v0.0.385: seletor de sessão (art. 1.353) — só aparece com sessões cadastradas */}
        {sessoes.length > 0 && (
          <Select value={sessaoFiltro} onValueChange={setSessaoFiltro}>
            <SelectTrigger
              className="w-full sm:w-72 text-xs h-9 bg-white border-[#D5DCE5] text-[#12314F]"
              aria-label="Filtrar lista por sessão"
            >
              <SelectValue placeholder="Filtrar por sessão" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={SESSAO_FILTRO_TODAS} className="text-xs">
                Todas as sessões
              </SelectItem>
              {sessoes.map((s) => (
                <SelectItem key={s.id} value={s.id} className="text-xs">
                  {rotuloSessao(s)}
                  {janelaSessaoTextoCurto(s) ? ` — ${janelaSessaoTextoCurto(s)}` : ''}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        {/* v0.0.386: fluxo oficial de lançamento de presença por sessão —
            inclusive retroativo (sessão encerrada) com justificativa auditada */}
        {sessoes.length > 0 && deliberacaoAtiva && (
          <Button
            type="button"
            size="sm"
            onClick={abrirModalRegistrarSessao}
            className="text-[11px] h-8 px-2.5 bg-[#12314F] hover:bg-[#0D2740] text-white rounded-[8px]"
            title="Registrar presença presencial numa sessão, inclusive retroativa"
          >
            <UserCheck className="h-3.5 w-3.5 mr-1" /> Registrar presença em sessão
          </Button>
        )}
        <div className="relative flex-1 max-w-sm">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-[#5C6B7A]" />
          <Input
            type="text"
            placeholder="Buscar por unidade, condômino ou procurador..."
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            className="pl-9 text-xs h-9 bg-white border-[#D5DCE5] text-[#12314F]"
          />
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={restaurarLargurasPadrao}
            className="text-[11px] h-8 px-2.5 border-[#D5DCE5] text-[#5C6B7A] hover:text-[#12314F] hover:bg-[#F1F4F8] rounded-[8px]"
            title="Restaurar a largura padrão de todas as colunas"
          >
            <RotateCcw className="h-3.5 w-3.5 mr-1 text-[#1F6B94]" /> Restaurar larguras
          </Button>

          <div className="p-2 rounded-[8px] bg-[#F1F4F8] border border-[#D5DCE5] text-[11px] text-[#5C6B7A]">
            <strong className="text-[#12314F]">Dica:</strong> arraste a divisória dos cabeçalhos
            para ajustar as colunas (ou duplo clique para resetar).
          </div>
        </div>
      </div>

      {/* DOCUMENTO OFICIAL A4 IMPRIMÍVEL (Mesmo padrão do Boletim de Urna) */}
      <article className="border border-[#D5DCE5] shadow-[0_4px_24px_rgba(18,49,79,0.06)] bg-white rounded-[14px] p-6 sm:p-8 max-w-[960px] mx-auto print:border-none print:shadow-none print:p-0 print:max-w-none text-[#12314F] font-serif leading-normal">
        {/* Cabeçalho Institucional do Documento */}
        <header className="border-b-2 border-[#12314F] pb-4 mb-6 text-center font-sans">
          <div className="flex items-center justify-between mb-2">
            {logoUrl && (
              <img
                src={logoUrl}
                alt={nomeCondominio}
                className="h-12 w-12 object-contain print:h-10 print:w-10"
              />
            )}
            <div className="flex-1 min-w-0 text-center px-4">
              <span className="text-[10px] uppercase tracking-widest font-bold text-[#1F6B94] block">
                Plataforma Virtual Koinon
              </span>
              <h1 className="text-[clamp(13px,2.4vw,18px)] font-bold text-[#12314F] uppercase whitespace-nowrap truncate">
                {nomeCondominio}
              </h1>
              <p className="text-[clamp(9px,1.4vw,12px)] text-[#5C6B7A] whitespace-nowrap truncate">
                Lista Oficial de Presença e Registro de Comparecimento em Assembleia
              </p>
            </div>
            <div className="text-right text-[11px] font-mono text-[#5C6B7A]">
              <span>Emissão:</span>
              <br />
              <strong className="text-[#12314F]">{new Date().toLocaleDateString('pt-BR')}</strong>
            </div>
          </div>

          {/* v0.0.457: título SEM o prefixo "Assembleia:" e quórum em linha PRÓPRIA
              abaixo — duas linhas empilhadas, nunca sobrepostas (recorte do usuário). */}
          <div className="bg-[#F1F4F8] border border-[#D5DCE5] p-2.5 rounded text-[clamp(9px,1.5vw,12px)] font-semibold text-[#12314F] mt-2 font-mono space-y-1">
            <div className="min-w-0 break-words leading-snug">
              {deliberacaoAtiva?.titulo || '—'}
            </div>
            <div className="whitespace-nowrap leading-snug">{textoQuorumPresente}</div>
          </div>
          {sessaoRotuloImpressao && (
            <div className="bg-[#F1F4F8] border border-t-0 border-[#D5DCE5] p-2 rounded-b text-[clamp(9px,1.5vw,12px)] font-semibold text-[#12314F] font-mono whitespace-nowrap overflow-x-auto">
              {sessaoRotuloImpressao}
            </div>
          )}
        </header>

        {/* Tabela de Assinaturas e Presenças com Colunas Redimensionáveis */}
        <section className="font-sans text-xs">
          <div className="overflow-x-auto w-full rounded-md border border-[#D5DCE5]">
            <table
              className="w-full text-left border-collapse"
              style={{
                tableLayout: 'fixed',
                minWidth:
                  larguraCols.unidade +
                  larguraCols.titular +
                  larguraCols.situacao +
                  larguraCols.procuracao +
                  larguraCols.assinatura,
              }}
            >
              <colgroup>
                <col style={{ width: `${larguraCols.unidade}px` }} />
                <col style={{ width: `${larguraCols.titular}px` }} />
                <col style={{ width: `${larguraCols.situacao}px` }} />
                <col style={{ width: `${larguraCols.procuracao}px` }} />
                <col style={{ width: `${larguraCols.assinatura}px` }} />
              </colgroup>
              <thead>
                <tr className="bg-[#F1F4F8] text-[#12314F] font-semibold text-[11px] uppercase tracking-wider select-none border-b border-[#D5DCE5]">
                  {/* Coluna 1: Unidade (apenas numeração) */}
                  <th
                    className="p-2 border-r border-[#D5DCE5] text-center relative group"
                    title="Unidade (exibindo apenas numeração; passe o mouse para detalhes da torre/bloco)"
                  >
                    <span className="truncate block font-semibold text-[#12314F]">Unidade</span>
                    <span
                      role="separator"
                      aria-orientation="vertical"
                      title="Arrastar para redimensionar (duplo clique para restaurar)"
                      className="absolute right-0 top-0 bottom-0 w-2.5 cursor-col-resize hover:bg-[#1F6B94]/40 active:bg-[#1F6B94] z-10 print:hidden flex items-center justify-center touch-none"
                      onMouseDown={(e) => iniciarRedimensionamento('unidade', e)}
                      onTouchStart={(e) => iniciarRedimensionamento('unidade', e)}
                      onDoubleClick={() => salvarLarguraColuna('unidade', LARGURAS_PADRAO.unidade)}
                    >
                      <span className="w-0.5 h-3.5 bg-[#5C6B7A]/30 rounded-full group-hover:bg-[#1F6B94]" />
                    </span>
                  </th>

                  {/* Coluna 2: Nome Completo abreviado para Nome */}
                  <th
                    className="p-2 border-r border-[#D5DCE5] relative group"
                    title="Nome Completo do Titular ou Representante"
                  >
                    <span className="truncate block font-semibold text-[#5C6B7A]">Nome</span>
                    <span
                      role="separator"
                      aria-orientation="vertical"
                      title="Arrastar para redimensionar (duplo clique para restaurar)"
                      className="absolute right-0 top-0 bottom-0 w-2.5 cursor-col-resize hover:bg-[#1F6B94]/40 active:bg-[#1F6B94] z-10 print:hidden flex items-center justify-center touch-none"
                      onMouseDown={(e) => iniciarRedimensionamento('titular', e)}
                      onTouchStart={(e) => iniciarRedimensionamento('titular', e)}
                      onDoubleClick={() => salvarLarguraColuna('titular', LARGURAS_PADRAO.titular)}
                    >
                      <span className="w-0.5 h-3.5 bg-[#5C6B7A]/30 rounded-full group-hover:bg-[#1F6B94]" />
                    </span>
                  </th>

                  {/* Coluna 3: Situação de Presença abreviada para Situação */}
                  <th
                    className="p-2 border-r border-[#D5DCE5] text-center relative group"
                    title="Situação de Presença (Presencial, Remoto, Por Procuração ou Ausente)"
                  >
                    <span className="truncate block font-semibold text-[#5C6B7A]">Situação</span>
                    <span
                      role="separator"
                      aria-orientation="vertical"
                      title="Arrastar para redimensionar (duplo clique para restaurar)"
                      className="absolute right-0 top-0 bottom-0 w-2.5 cursor-col-resize hover:bg-[#1F6B94]/40 active:bg-[#1F6B94] z-10 print:hidden flex items-center justify-center touch-none"
                      onMouseDown={(e) => iniciarRedimensionamento('situacao', e)}
                      onTouchStart={(e) => iniciarRedimensionamento('situacao', e)}
                      onDoubleClick={() =>
                        salvarLarguraColuna('situacao', LARGURAS_PADRAO.situacao)
                      }
                    >
                      <span className="w-0.5 h-3.5 bg-[#5C6B7A]/30 rounded-full group-hover:bg-[#1F6B94]" />
                    </span>
                  </th>

                  {/* Coluna 4: Poderes de Procuração / Representante */}
                  <th
                    className="p-2 border-r border-[#D5DCE5] relative group"
                    title="Poderes de Procuração / Representante Legal com CPF e documento anexo"
                  >
                    <span className="truncate block font-semibold text-[#5C6B7A] whitespace-nowrap">
                      Procurador(a)
                    </span>
                    <span
                      role="separator"
                      aria-orientation="vertical"
                      title="Arrastar para redimensionar (duplo clique para restaurar)"
                      className="absolute right-0 top-0 bottom-0 w-2.5 cursor-col-resize hover:bg-[#1F6B94]/40 active:bg-[#1F6B94] z-10 print:hidden flex items-center justify-center touch-none"
                      onMouseDown={(e) => iniciarRedimensionamento('procuracao', e)}
                      onTouchStart={(e) => iniciarRedimensionamento('procuracao', e)}
                      onDoubleClick={() =>
                        salvarLarguraColuna('procuracao', LARGURAS_PADRAO.procuracao)
                      }
                    >
                      <span className="w-0.5 h-3.5 bg-[#5C6B7A]/30 rounded-full group-hover:bg-[#1F6B94]" />
                    </span>
                  </th>

                  {/* Coluna 5: Assinatura / Carimbo SHA-256 abreviado para Assinatura */}
                  <th
                    className="p-2 text-center relative group"
                    title="Assinatura Eletrônica, Credenciado às (Data/Hora) e Carimbo Hash SHA-256"
                  >
                    <span className="truncate block font-semibold text-[#5C6B7A]">Assinatura</span>
                    <span
                      role="separator"
                      aria-orientation="vertical"
                      title="Arrastar para redimensionar (duplo clique para restaurar)"
                      className="absolute right-0 top-0 bottom-0 w-2.5 cursor-col-resize hover:bg-[#1F6B94]/40 active:bg-[#1F6B94] z-10 print:hidden flex items-center justify-center touch-none"
                      onMouseDown={(e) => iniciarRedimensionamento('assinatura', e)}
                      onTouchStart={(e) => iniciarRedimensionamento('assinatura', e)}
                      onDoubleClick={() =>
                        salvarLarguraColuna('assinatura', LARGURAS_PADRAO.assinatura)
                      }
                    >
                      <span className="w-0.5 h-3.5 bg-[#5C6B7A]/30 rounded-full group-hover:bg-[#1F6B94]" />
                    </span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#D5DCE5]">
                {unidadesFiltradas.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="p-6 text-center text-[#5C6B7A] italic bg-white">
                      Nenhuma unidade encontrada para os critérios selecionados.
                    </td>
                  </tr>
                ) : (
                  unidadesFiltradas.map((u) => {
                    const presFiltrada = presencaFiltrada.get(u.id)
                    // v0.0.385: com sessão selecionada, a presença vem do filtro;
                    // em "Todas", comportamento atual (menos remota_intervalo_removida)
                    const pres = sessaoSelecionada
                      ? presFiltrada && 'forma' in presFiltrada
                        ? presFiltrada
                        : undefined
                      : mapaPresencas.get(u.id)
                    const presLegada = pres
                      ? undefined
                      : sessaoSelecionada
                        ? presFiltrada && !('forma' in presFiltrada)
                          ? presFiltrada
                          : undefined
                        : presencasAntigas.find(
                            (p) => p.unidade === u.id && p.tipo !== 'remota_intervalo_removida',
                          )
                    const estaPresente = !!pres || !!presLegada
                    const numeroUnidade = formatarApenasNumeroUnidade(u.identificador)
                    const descricaoUnidade = obterDescricaoCompletaUnidade(u)
                    // v0.0.389: procurador também da presença por sessão (presencas:
                    // procurador_nome/procurador_documento) e do legado — não só de
                    // presencas_assinatura (nome_procurador/cpf_procurador).
                    const procDados = dadosProcuradorDePresenca(pres || presLegada)

                    return (
                      <tr
                        key={u.id}
                        className={
                          estaPresente
                            ? 'bg-white hover:bg-[#F1F4F8]/50'
                            : 'bg-[#F1F4F8]/40 text-[#5C6B7A]'
                        }
                      >
                        {/* 1. Unidade: APENAS a numeração, com bloco em tooltip ou badge discreto */}
                        <td
                          className="p-2 border-r border-[#D5DCE5] font-bold text-center text-[#12314F]"
                          title={descricaoUnidade}
                        >
                          <span className="font-mono text-sm block tracking-tight">
                            {numeroUnidade}
                          </span>
                          {u.bloco && (
                            <span
                              className="inline-block text-[9px] font-normal text-[#5C6B7A] bg-[#F1F4F8] border border-[#D5DCE5] px-1 rounded mt-0.5 truncate max-w-full"
                              title={`Bloco: ${u.bloco}`}
                            >
                              {u.bloco.replace(/^Bloco\s+/i, 'Bl. ')}
                            </span>
                          )}
                        </td>

                        {/* 2. Nome do Titular / Representante — v0.0.236: SOMENTE o
                            responsável/titular da unidade (nome + CPF). O procurador
                            aparece exclusivamente na coluna Procurador(a) (col. 4) —
                            nunca duplicado na célula de Nome. */}
                        <td className="p-2 border-r border-[#D5DCE5] overflow-hidden">
                          {pres ? (
                            <div className="min-w-0">
                              {/* v0.0.344: DUAS linhas — nome em cima, CPF embaixo */}
                              <span
                                className="text-[#12314F] block truncate font-semibold"
                                title={pres.nome}
                              >
                                {pres.nome}
                              </span>
                              {pres.cpf && (
                                <span className="text-[10px] text-[#5C6B7A] font-mono block whitespace-nowrap">
                                  CPF: {formatarCpf(pres.cpf)}
                                </span>
                              )}
                            </div>
                          ) : nomesTitulares[u.id] ? (
                            <div className="truncate">
                              <span
                                className="text-[#12314F] block truncate"
                                title={nomesTitulares[u.id]}
                              >
                                {nomesTitulares[u.id]}
                              </span>
                              <span className="text-[10px] text-[#5C6B7A] italic block">
                                Cadastrado
                              </span>
                            </div>
                          ) : (
                            <span className="text-[#5C6B7A]/60 italic text-[11px]">
                              Não registrado
                            </span>
                          )}
                        </td>

                        {/* 3. Situação de Presença — v0.0.395: overflow-hidden trava o
                            conteúdo (botão Corrigir/badge) DENTRO da coluna fixa de
                            92px: nada invade a coluna Procurador(a) vizinha. */}
                        <td className="p-2 border-r border-[#D5DCE5] text-center overflow-hidden align-top">
                          {/* v0.0.393: fluxo oficial de correção — só quando existe
                              presença na sessão filtrada; abre o modal em modo
                              edição com os dados atuais pré-carregados */}
                          {presencaFiltrada.has(u.id) && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => {
                                const sId = presencaFiltrada.get(u.id)?.sessao
                                  ? presencaFiltrada.get(u.id)!.sessao!
                                  : sessaoSelecionada?.id || ''
                                abrirModalCorrigirPresenca(u.id, sId)
                              }}
                              disabled={!sessaoSelecionada}
                              className="print:hidden text-[10px] h-6 max-w-full px-1.5 mb-1 text-[#5C6B7A] hover:text-[#12314F] hover:bg-[#F1F4F8]"
                              title="Corrigir forma/procurador desta presença (UPDATE auditado)"
                              aria-label="Corrigir presença"
                            >
                              <PencilLine className="h-3 w-3 shrink-0" /> Corrigir
                            </Button>
                          )}
                          {pres ? (
                            <Badge
                              variant="outline"
                              className={`text-[9px] uppercase px-1.5 py-0.5 font-bold tracking-wider rounded-[6px] ${
                                pres.forma === 'procuracao'
                                  ? 'border-[#1F6B94]/30 text-[#12314F] bg-[#1F6B94]/10'
                                  : pres.forma === 'remoto'
                                    ? 'border-[#1F6B94]/30 text-[#1F6B94] bg-[#1F6B94]/10'
                                    : 'border-[#4E8B7E]/40 text-[#12314F] bg-[#4E8B7E]/15'
                              }`}
                              title={`Presença via ${pres.forma}`}
                            >
                              {pres.forma === 'procuracao'
                                ? 'Procuração'
                                : pres.forma === 'remoto'
                                  ? 'Remoto'
                                  : 'Presencial'}
                            </Badge>
                          ) : presLegada ? (
                            <Badge
                              variant="outline"
                              className="text-[9px] uppercase px-1.5 py-0.5 rounded-[6px] border-[#D5DCE5] bg-[#F1F4F8] text-[#12314F]"
                              title={`Presença via ${presLegada.tipo}`}
                            >
                              {presLegada.tipo}
                            </Badge>
                          ) : (
                            <span className="text-[10px] text-[#5C6B7A]/70 font-medium">
                              Ausente
                            </span>
                          )}
                        </td>

                        {/* 4. Procurador / Representante — v0.0.235: na MESMA LINHA
                            do nome (inline), não mais empilhado em bloco próprio.
                            v0.0.237: nome+CPF em UMA linha só (whitespace-nowrap),
                            sem quebra; overflow extremo corta, nunca quebra. */}
                        <td className="p-2 border-r border-[#D5DCE5] overflow-hidden">
                          {procDados?.nome ? (
                            <div className="min-w-0">
                              {/* v0.0.392: DUAS linhas — nome em cima, CPF embaixo */}
                              <span
                                className="text-[#12314F] block truncate font-medium"
                                title={procDados.nome}
                              >
                                {procDados.nome}
                              </span>
                              {procDados.cpf && (
                                <span className="text-[10px] text-[#5C6B7A] font-mono block whitespace-nowrap">
                                  CPF: {formatarCpf(procDados.cpf)}
                                </span>
                              )}
                              {pres?.procuracao_arquivo && (
                                <a
                                  href={pb.files.getURL(pres, pres.procuracao_arquivo)}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 text-[10px] text-[#1F6B94] hover:underline print:hidden font-medium"
                                  title="Abrir arquivo da procuração anexado"
                                >
                                  <ExternalLink className="h-3 w-3" /> Anexo
                                </a>
                              )}
                            </div>
                          ) : (
                            <span className="text-[#5C6B7A]/50 text-[11px]">—</span>
                          )}
                        </td>

                        {/* 5. Assinatura Eletrônica / Carimbo */}
                        <td className="p-2 text-center overflow-hidden">
                          {pres?.assinatura_hash ? (
                            <div className="flex flex-col items-center">
                              {/* Renderização gráfica se houver (desenho ou cursiva) */}
                              {pres.formato_assinatura === 'desenho' && pres.assinatura_visual ? (
                                <img
                                  src={pres.assinatura_visual}
                                  alt="Assinatura"
                                  className="max-h-7 max-w-[130px] object-contain mb-0.5"
                                />
                              ) : pres.formato_assinatura === 'texto' && pres.assinatura_texto ? (
                                <span
                                  style={{ fontFamily: '"Dancing Script", "Great Vibes", cursive' }}
                                  className="text-sm text-[#12314F] font-bold leading-none mb-0.5 block truncate max-w-[140px]"
                                  title={pres.assinatura_texto}
                                >
                                  {pres.assinatura_texto}
                                </span>
                              ) : null}

                              <div className="font-mono text-[9px] leading-tight text-[#12314F]">
                                <span className="font-bold text-[#4E8B7E] block">✓ ASSINADO</span>
                                <span
                                  className="break-all text-[8px] text-[#5C6B7A] block"
                                  title={`Carimbo SHA-256 completo: ${pres.assinatura_hash}`}
                                >
                                  {pres.assinatura_hash.substring(0, 14)}...
                                </span>
                                {(pres.data_hora_assinatura || momentoVotoPorUnidade.get(u.id)) && (
                                  <span
                                    className="text-[8px] text-[#5C6B7A] block"
                                    title={`Registro: ${momentoRegistroDe(pres)}`}
                                  >
                                    {/* v0.0.344: remotos mostram o momento do VOTO */}
                                    {pres.forma === 'remoto' && momentoVotoPorUnidade.get(u.id)
                                      ? 'Voto às '
                                      : 'Credenciado às '}
                                    {momentoRegistroDe(pres).split(' ')[1] ||
                                      new Date(
                                        momentoVotoPorUnidade.get(u.id) ||
                                          pres.data_hora_assinatura ||
                                          '',
                                      ).toLocaleTimeString('pt-BR', {
                                        hour: '2-digit',
                                        minute: '2-digit',
                                      })}
                                  </span>
                                )}
                              </div>
                            </div>
                          ) : (
                            /* v0.0.344: linha de assinatura EXISTE para todos, inclusive
                               remotos — remoto com voto gravado mostra o registro do
                               momento do voto; sem registro, fica a linha em branco */
                            <div className="flex flex-col items-center">
                              {/* v0.0.346: assinatura do REMOTO — registro legível do voto
                                  ("Voto às HH:MM") em fonte manuscrita sobre a linha; sem
                                  comprovante, permanece a linha em branco */}
                              {pres && pres.forma === 'remoto' && (
                                <span
                                  style={{
                                    fontFamily: '"Dancing Script", "Great Vibes", cursive',
                                  }}
                                  className="text-sm text-[#12314F] font-bold leading-none mb-0.5 block truncate max-w-[150px]"
                                  title={`Registro do voto remoto: ${momentoRegistroDe(pres)}`}
                                >
                                  {rotuloVotoRemoto(momentoVotoPorUnidade.get(u.id))}
                                </span>
                              )}
                              <div className="border-b border-dashed border-[#D5DCE5] h-6 w-full max-w-[150px]" />
                            </div>
                          )}
                        </td>
                      </tr>
                    )
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>

        {/* Rodapé Institucional com Assinatura da Mesa e Resalva LGPD */}
        {/* v0.0.196: linha separadora entre o fim da tabela e as assinaturas removida
            (pedido do usuário) — sem border-t; permanecem as linhas de assinatura em si */}
        {/* v0.0.347: espaço entre a última unidade e a assinatura da mesa = um
            espaço duplo (pedido do usuário) — mt-8/pt-6 → mt-4/pt-2 */}
        <footer className="mt-4 font-sans break-inside-avoid">
          <div className="grid grid-cols-2 gap-8 text-center pt-2 pb-2">
            {/* Presidente */}
            <div className="flex flex-col items-center">
              <BlocoAssinaturaCompacto
                nome={deliberacaoAtiva?.mesa_presidente_nome || 'Presidente da Mesa Diretora'}
                cpf={deliberacaoAtiva?.mesa_presidente_cpf}
                cargo="Presidente da Assembleia"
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

            {/* Secretário */}
            <div className="flex flex-col items-center">
              <BlocoAssinaturaCompacto
                nome={deliberacaoAtiva?.mesa_secretario_nome || 'Secretário(a) da Mesa'}
                cpf={deliberacaoAtiva?.mesa_secretario_cpf}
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

          <div className="mt-6 pt-3 border-t border-slate-200 text-center text-[10px] text-slate-500 space-y-1">
            <p>
              Documento emitido pela Plataforma Virtual Koinon — {nomeCondominio} em conformidade
              com a Lei 10.406/2002 e LGPD (Lei 13.709/2018).
            </p>
            <p className="text-slate-400 text-[9px]">
              Assinaturas eletrônicas com integridade criptográfica SHA-256 vinculadas aos registros
              de auditoria.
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

      {/* Modal Reutilizável para Assinatura da Mesa Diretora */}
      {modalAssinaturaMesa && (
        <ModalAssinaturaEletronica
          aberto={!!modalAssinaturaMesa}
          onOpenChange={(ab) => !ab && setModalAssinaturaMesa(null)}
          tituloDocumento="Lista Oficial de Presença"
          subtitulo={`Assinatura da Mesa como ${
            modalAssinaturaMesa === 'mesa_presidente' ? 'Presidente' : 'Secretário(a)'
          } dos trabalhos`}
          nomeInicial={
            modalAssinaturaMesa === 'mesa_presidente'
              ? deliberacaoAtiva?.mesa_presidente_nome || ''
              : deliberacaoAtiva?.mesa_secretario_nome || ''
          }
          cpfInicial={
            modalAssinaturaMesa === 'mesa_presidente'
              ? deliberacaoAtiva?.mesa_presidente_cpf || ''
              : deliberacaoAtiva?.mesa_secretario_cpf || ''
          }
          cargoInicial={
            modalAssinaturaMesa === 'mesa_presidente'
              ? 'Presidente da Mesa Diretora'
              : 'Secretário(a) da Mesa Diretora'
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

      {/* v0.0.386: Modal Registrar Presença em Sessão (art. 1.353, retroativo
          com justificativa) — fluxo oficial, hook presenca_registrar_sessao.js */}
      <ModalRegistrarPresencaSessao
        aberto={modalSessaoAberto}
        onOpenChange={(aberto) => {
          setModalSessaoAberto(aberto)
          if (!aberto) setCorrecaoEmEdicao(null)
        }}
        sessoes={sessoes}
        sessaoId={sessaoIdSessao}
        onSessaoChange={setSessaoIdSessao}
        unidades={unidades}
        unidadeId={unidadeIdSessao}
        onUnidadeChange={setUnidadeIdSessao}
        retroativo={retroativoSessao}
        onRetroativoChange={setRetroativoSessao}
        justificativa={justificativaSessao}
        onJustificativaChange={setJustificativaSessao}
        dataHora={dataHoraSessao}
        onDataHoraChange={setDataHoraSessao}
        forma={formaSessao}
        onFormaChange={setFormaSessao}
        nomeProcurador={nomeProcuradorSessao}
        onNomeProcuradorChange={setNomeProcuradorSessao}
        cpfProcurador={cpfProcuradorSessao}
        onCpfProcuradorChange={setCpfProcuradorSessao}
        salvando={salvandoSessao}
        onConfirmar={handleConfirmarPresencaSessao}
        modoEdicao={!!correcaoEmEdicao}
      />

      {/* Modal ZapSign: links individuais por signatário (mesmo padrão do edital) */}
      <ModalZapsignLinks
        aberto={modalZapsignAberto}
        onOpenChange={setModalZapsignAberto}
        tituloDocumento={
          deliberacaoAtiva?.titulo
            ? `Lista de Presença — ${deliberacaoAtiva.titulo}`
            : 'Lista de Presença'
        }
        signatarios={zapsignSignatarios}
        status={zapsignStatus}
        motivo={zapsignMotivo}
      />

      {/* Modal Registrar Presença / Assinatura */}
      <Dialog open={modalPresencaAberto} onOpenChange={setModalPresencaAberto}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-slate-900">
              Registrar Presença e Assinatura Eletrônica
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-500">
              Registre a presença do condômino ou procurador com geração instantânea de carimbo
              SHA-256.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSalvarPresenca} className="space-y-3 text-xs">
            {/* Seletor de Unidade */}
            <div className="space-y-1">
              <Label className="text-xs text-slate-700">Selecione a Unidade</Label>
              <Select value={unidadeSelecionadaId} onValueChange={handleSelecionarUnidadeModal}>
                <SelectTrigger className="text-xs h-9">
                  <SelectValue placeholder="Escolha a unidade..." />
                </SelectTrigger>
                <SelectContent className="max-h-56">
                  {unidades.map((u) => {
                    const jaRegistrado = mapaPresencas.has(u.id)
                    const idFormatado = formatarIdentificadorUnidade(
                      u.identificador,
                      u.tipo_unidade,
                      rotuloUnidade,
                    )
                    const blocoRotulo = temBlocoReal(u.bloco, u.tipo_unidade)
                      ? normalizarBloco(u.bloco, u.tipo_unidade)
                      : '—'
                    return (
                      <SelectItem key={u.id} value={u.id} className="text-xs">
                        {idFormatado} ({blocoRotulo}){jaRegistrado ? ' — [JÁ PRESENTE]' : ''}
                      </SelectItem>
                    )
                  })}
                </SelectContent>
              </Select>
            </div>

            {/* Modalidade de Participação */}
            <div className="space-y-1">
              <Label className="text-xs text-slate-700">Modalidade de Presença</Label>
              <Select value={formaPresenca} onValueChange={(val) => setFormaPresenca(val as any)}>
                <SelectTrigger className="text-xs h-9">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="presencial">Presencial (No local da assembleia)</SelectItem>
                  <SelectItem value="remoto">Remoto (Plataforma Virtual Koinon)</SelectItem>
                  <SelectItem value="procuracao">Por Procuração / Representante Legal</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {/* Titular da Unidade */}
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <Label className="text-xs text-slate-700">Nome do Titular</Label>
                <Input
                  type="text"
                  placeholder="Nome do condômino"
                  value={participanteNome}
                  onChange={(e) => setParticipanteNome(e.target.value)}
                  required
                  className="text-xs h-9"
                />
              </div>

              <div className="space-y-1">
                <Label className="text-xs text-slate-700">CPF do Titular</Label>
                <Input
                  type="text"
                  placeholder="000.000.000-00"
                  value={participanteCpf}
                  onChange={(e) => {
                    setParticipanteCpf(formatarCpf(e.target.value))
                    setCpfErro(null)
                  }}
                  className={`text-xs h-9 ${cpfErro ? 'border-red-500' : ''}`}
                />
                {cpfErro && <p className="text-[10px] text-red-600">{cpfErro}</p>}
              </div>
            </div>

            {/* Campos Específicos se for por Procuração */}
            {formaPresenca === 'procuracao' && (
              <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 space-y-3">
                <div className="flex items-center gap-1.5 text-amber-900 font-bold text-xs">
                  <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
                  <span>Dados do Procurador / Representante</span>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <Label className="text-xs text-slate-700">Nome do Procurador</Label>
                    <Input
                      type="text"
                      placeholder="Nome completo do procurador"
                      value={nomeProcurador}
                      onChange={(e) => setNomeProcurador(e.target.value)}
                      required
                      className="text-xs h-8 bg-white"
                    />
                  </div>

                  <div className="space-y-1">
                    <Label className="text-xs text-slate-700">CPF do Procurador</Label>
                    <Input
                      type="text"
                      placeholder="000.000.000-00"
                      value={cpfProcurador}
                      onChange={(e) => {
                        setCpfProcurador(formatarCpf(e.target.value))
                        setProcuradorCpfErro(null)
                      }}
                      className={`text-xs h-8 bg-white ${procuradorCpfErro ? 'border-red-500' : ''}`}
                    />
                    {procuradorCpfErro && (
                      <p className="text-[10px] text-red-600">{procuradorCpfErro}</p>
                    )}
                  </div>
                </div>

                <div className="space-y-1">
                  <Label className="text-xs text-slate-700">
                    Cópia da Procuração Digitalizada (PDF ou imagem)
                  </Label>
                  <Input
                    type="file"
                    accept=".pdf,image/png,image/jpeg"
                    onChange={(e) => {
                      if (e.target.files && e.target.files[0]) {
                        setArquivoProcuracao(e.target.files[0])
                      }
                    }}
                    className="text-xs h-8 bg-white"
                  />
                  <span className="text-[10px] text-slate-500">
                    Opcional no momento da assinatura, mas recomendado para conferência cartorária.
                  </span>
                </div>
              </div>
            )}

            {/* Componente Reutilizável de Escolha da Assinatura: Tela, Nome ou Deixar em Branco */}
            <div className="pt-2">
              <SeletorAssinatura
                valorInicial={capturaPresenca}
                nomeSugerido={
                  formaPresenca === 'procuracao'
                    ? nomeProcurador || participanteNome
                    : participanteNome
                }
                onChange={(dados) => setCapturaPresenca(dados)}
                disabled={salvando}
              />
            </div>

            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setModalPresencaAberto(false)}
                className="text-xs"
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                size="sm"
                className="bg-amber-600 hover:bg-amber-700 text-white text-xs"
                disabled={salvando}
              >
                {salvando ? 'Gravando Assinatura...' : 'Confirmar Presença e Assinar'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}

export default ListaPresencaPage
