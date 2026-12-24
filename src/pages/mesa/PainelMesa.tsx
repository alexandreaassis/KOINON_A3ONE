import React, { useState, useEffect, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  api,
  type DeliberacaoRecord,
  type DeliberacaoStatus,
  type PresencaRecord,
  type ComparecimentoRecord,
  type UnidadeRecord,
  type CredenciamentoRecord,
  type CadastroUnidadeRecord,
} from '@/lib/api'
import { formatarCpf, validarCpf, MSG_CPF_INVALIDO } from '@/lib/cpf'
import { getErrorMessage } from '@/lib/pocketbase/errors'
import { useCondoConfig } from '@/context/CondoConfigContext'
import {
  formatarIdentificadorUnidade,
  normalizarBloco,
  temBlocoReal,
} from '@/lib/formatadorUnidade'
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Progress } from '@/components/ui/progress'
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
import { toast } from '@/hooks/use-toast'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  ShieldCheck,
  Users,
  Vote,
  Play,
  Square,
  FileCheck2,
  Share2,
  UserCheck,
  Building,
  CheckCircle,
  UserCog,
  Save,
  FileText,
  Clock,
  Scale,
  AlertTriangle,
  MessageCircle,
  Copy,
  UserX,
} from 'lucide-react'
import {
  montarMensagemAssembleiaAberta,
  montarLinkWhatsappCompartilhar,
  copiarTexto,
  URL_ACESSO_KOINON,
} from '@/lib/whatsapp'
import { SecaoAreaSindico } from '@/components/mesa/SecaoAreaSindico'
import { MeetCard } from '@/components/mesa/MeetCard'
import ModalEnviarMensagem from '@/components/mensagem/ModalEnviarMensagem'

export const PainelMesaPage: React.FC = () => {
  const navigate = useNavigate()
  const { rotuloUnidade, config, nomeCondominio } = useCondoConfig()
  const [deliberacoes, setDeliberacoes] = useState<DeliberacaoRecord[]>([])
  const [deliberacaoAtiva, setDeliberacaoAtiva] = useState<DeliberacaoRecord | null>(null)
  const [presencas, setPresencas] = useState<PresencaRecord[]>([])
  const [comparecimentos, setComparecimentos] = useState<ComparecimentoRecord[]>([])
  const [unidades, setUnidades] = useState<UnidadeRecord[]>([])

  // Registro de presença presencial
  const [unidadePresencialId, setUnidadePresencialId] = useState<string>('')
  const [salvandoPresenca, setSalvandoPresenca] = useState(false)

  // Remoção de presença indevida (ex.: credenciamento cancelado após voto de teste)
  const [presencaParaRemover, setPresencaParaRemover] = useState<PresencaRecord | null>(null)
  const [motivoRemocaoPresenca, setMotivoRemocaoPresenca] = useState('')
  const [removendoPresenca, setRemovendoPresenca] = useState(false)

  // Edição da Mesa Diretora (Presidente e Secretário)
  const [modalMesaAberto, setModalMesaAberto] = useState(false)
  const modalMesaAbertoRef = useRef(false)
  modalMesaAbertoRef.current = modalMesaAberto

  const deliberacaoAtivaIdRef = useRef<string | null>(null)
  deliberacaoAtivaIdRef.current = deliberacaoAtiva?.id || null

  const [mesaPresNome, setMesaPresNome] = useState('')
  const [mesaPresCpf, setMesaPresCpf] = useState('')
  const [mesaPresCpfErro, setMesaPresCpfErro] = useState<string | null>(null)
  const [mesaSecNome, setMesaSecNome] = useState('')
  const [mesaSecCpf, setMesaSecCpf] = useState('')
  const [mesaSecCpfErro, setMesaSecCpfErro] = useState<string | null>(null)
  const [salvandoMesa, setSalvandoMesa] = useState(false)

  // Transição de estado
  const [novoStatusSelecionado, setNovoStatusSelecionado] = useState<DeliberacaoStatus | null>(null)
  const [dialogTransicaoAberto, setDialogTransicaoAberto] = useState(false)
  const [executandoTransicao, setExecutandoTransicao] = useState(false)

  const [carregando, setCarregando] = useState(true)

  // Texto pronto de abertura da cabine de votação (compartilhamento manual via WhatsApp)
  const textoAberturaWhats = deliberacaoAtiva
    ? montarMensagemAssembleiaAberta(deliberacaoAtiva.titulo, URL_ACESSO_KOINON)
    : ''

  const compartilharAberturaWhatsapp = () => {
    if (!textoAberturaWhats.trim()) return
    window.open(montarLinkWhatsappCompartilhar(textoAberturaWhats), '_blank', 'noopener,noreferrer')
  }

  const copiarAberturaWhatsapp = async () => {
    if (!textoAberturaWhats.trim()) return
    const ok = await copiarTexto(textoAberturaWhats)
    toast({
      title: ok ? 'Texto copiado' : 'Não foi possível copiar',
      description: ok
        ? 'Cole o comunicado na conversa do WhatsApp da assembleia.'
        : 'Copie manualmente o texto exibido no bloco.',
      variant: ok ? 'default' : 'destructive',
    })
  }

  // Google Meet (Fase 1): envio do link da sala no convite individual
  const [modalConvocacaoAberto, setModalConvocacaoAberto] = useState(false)
  const [linkConvocacao, setLinkConvocacao] = useState('')
  const [destinatarioConvocacao, setDestinatarioConvocacao] = useState<{
    nome: string
    telefone?: string | null
    email?: string | null
    unidade?: string
  } | null>(null)

  // Pendências da mesa: credenciamentos + cadastros públicos aguardando análise
  const [totalCredPendentes, setTotalCredPendentes] = useState(0)
  const [totalCadPendentes, setTotalCadPendentes] = useState(0)
  const [todosCadastros, setTodosCadastros] = useState<CadastroUnidadeRecord[]>([])
  const [todosCredenciamentos, setTodosCredenciamentos] = useState<CredenciamentoRecord[]>([])

  const carregarDados = async (isBackgroundPoll = false) => {
    try {
      const [delibs, unids, creds, cads] = await Promise.all([
        api.getDeliberacoes(),
        api.getUnidades(),
        api.getCredenciamentos().catch(() => [] as CredenciamentoRecord[]),
        api.getCadastrosUnidades().catch(() => [] as CadastroUnidadeRecord[]),
      ])
      setDeliberacoes(delibs)
      setUnidades(unids)
      setTodosCredenciamentos(creds)
      setTodosCadastros(cads)
      setTotalCredPendentes(creds.filter((c) => c.status === 'pendente').length)
      setTotalCadPendentes(
        cads.filter((c) => (c.status_aprovacao || 'aprovado') === 'pendente').length,
      )

      // Se o usuário já está visualizando uma deliberação específica, preserva ela; caso contrário pega a ativa
      const idAtual = deliberacaoAtivaIdRef.current
      const ativa =
        (idAtual ? delibs.find((d) => d.id === idAtual) : null) ||
        delibs.find((d) => d.status !== 'PUBLICADA') ||
        delibs[0] ||
        null

      setDeliberacaoAtiva(ativa)

      if (ativa) {
        // NUNCA sobrescrever os campos de digitação do modal se o modal da mesa estiver aberto ou se for background poll
        if (!modalMesaAbertoRef.current && !isBackgroundPoll) {
          setMesaPresNome(ativa.mesa_presidente_nome || '')
          setMesaPresCpf(formatarCpf(ativa.mesa_presidente_cpf || ''))
          setMesaPresCpfErro(null)
          setMesaSecNome(ativa.mesa_secretario_nome || '')
          setMesaSecCpf(formatarCpf(ativa.mesa_secretario_cpf || ''))
          setMesaSecCpfErro(null)
        }

        const [pres, comps] = await Promise.all([
          api.getPresencas(ativa.id),
          api.getComparecimentos(ativa.id),
        ])
        setPresencas(pres)
        setComparecimentos(comps)
      }
    } catch (err) {
      console.error('Erro ao carregar dados da mesa:', err)
    } finally {
      setCarregando(false)
    }
  }

  useEffect(() => {
    carregarDados(false)
    const timer = setInterval(() => {
      carregarDados(true)
    }, 10000)
    return () => clearInterval(timer)
  }, [])

  const selecionarDeliberacao = async (id: string) => {
    const d = deliberacoes.find((item) => item.id === id) || null
    setDeliberacaoAtiva(d)
    if (d) {
      if (!modalMesaAbertoRef.current) {
        setMesaPresNome(d.mesa_presidente_nome || '')
        setMesaPresCpf(formatarCpf(d.mesa_presidente_cpf || ''))
        setMesaPresCpfErro(null)
        setMesaSecNome(d.mesa_secretario_nome || '')
        setMesaSecCpf(formatarCpf(d.mesa_secretario_cpf || ''))
        setMesaSecCpfErro(null)
      }

      const [pres, comps] = await Promise.all([
        api.getPresencas(d.id),
        api.getComparecimentos(d.id),
      ])
      setPresencas(pres)
      setComparecimentos(comps)
    }
  }

  // Quórum ao vivo
  const totalUnidades = 52
  const presencasPresenciais = presencas.filter((p) => p.tipo === 'presencial')
  const presencasRemotas = presencas.filter((p) => p.tipo === 'remoto')
  const totalPresentes = presencas.length
  const quorumExigido = deliberacaoAtiva?.quorum_instalacao || 27 // 50% + 1
  const percentualQuorum = Math.min(100, Math.round((totalPresentes / quorumExigido) * 100))
  const quorumAtingido = totalPresentes >= quorumExigido

  // Remoção de presença indevida (ex.: credenciamento cancelado após voto de teste).
  // Ação registrada na trilha de auditoria pelo hook (evento 'presenca_removida').
  const ehDeliberacaoEmVotacao =
    deliberacaoAtiva?.status === 'ABERTA' || deliberacaoAtiva?.status === 'EM_VOTACAO'

  const confirmarRemocaoPresenca = async () => {
    if (!presencaParaRemover || !deliberacaoAtiva) return
    setRemovendoPresenca(true)
    try {
      const resp = await api.removerPresenca(presencaParaRemover.id, motivoRemocaoPresenca)
      toast({
        title: 'Presença removida',
        description: resp.message || 'A presença foi removida e a ação registrada na auditoria.',
      })
      setPresencaParaRemover(null)
      setMotivoRemocaoPresenca('')
      await selecionarDeliberacao(deliberacaoAtiva.id)
    } catch (err: any) {
      toast({
        title: 'Não foi possível remover a presença',
        description: getErrorMessage(err, 'Erro ao remover a presença indevida.'),
        variant: 'destructive',
      })
    } finally {
      setRemovendoPresenca(false)
    }
  }

  // Lista de credenciados presentes elegíveis para a Mesa Diretora
  const sindicoPodePresidir = config?.sindico_pode_presidir_mesa ?? false

  // Identificação do síndico / administração do condomínio para conferência de impedimento
  const identificadoresSindico = ['sindico', 'síndico', 'subsíndico', 'subsindico', 'administrador']

  const presentesElegiveisMesa = React.useMemo(() => {
    // Cruzar presenças registradas com credenciamentos aprovados ou cadastros de unidades
    const map = new Map<
      string,
      {
        nome: string
        cpf: string
        unidadeIdentificador: string
        impedido: boolean
        motivoImpedimento?: string
      }
    >()

    presencas.forEach((p) => {
      const unId = p.unidade
      const unid = unidades.find((u) => u.id === unId)
      const cred = todosCredenciamentos.find((c) => c.unidade === unId && c.status === 'aprovado')
      const cad = todosCadastros.find(
        (c) => c.unidade === unId && (c.status_aprovacao || 'aprovado') === 'aprovado',
      )

      const nome = cred?.titular_nome || cad?.nome || unid?.responsavel_nome || ''
      const cpf = cred?.cpf || cad?.cpf || ''
      const unNome = unid?.identificador ? `${rotuloUnidade} ${unid.identificador}` : 'Unidade'

      if (nome.trim()) {
        const nomeLower = nome.toLowerCase()
        const ehSindico =
          identificadoresSindico.some((termo) => nomeLower.includes(termo)) ||
          cad?.observacoes?.toLowerCase().includes('síndico') ||
          cad?.observacoes?.toLowerCase().includes('sindico')

        const impedido = !sindicoPodePresidir && Boolean(ehSindico)
        const chave = `${nome}-${cpf}`

        if (!map.has(chave)) {
          map.set(chave, {
            nome: nome.trim(),
            cpf: cpf.trim(),
            unidadeIdentificador: unNome,
            impedido,
            motivoImpedimento: impedido
              ? 'Impedido por convenção (Síndico/Parentes até 3º grau)'
              : undefined,
          })
        }
      }
    })

    return Array.from(map.values())
  }, [
    presencas,
    unidades,
    todosCredenciamentos,
    todosCadastros,
    rotuloUnidade,
    sindicoPodePresidir,
  ])

  // Salvar Mesa Diretora
  const handleSalvarMesaDiretora = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!deliberacaoAtiva) return

    // Validação regimental de impedimento do síndico/parentes quando a convenção veda
    if (!sindicoPodePresidir) {
      const presLower = mesaPresNome.toLowerCase()
      const secLower = mesaSecNome.toLowerCase()
      const presImpedido = identificadoresSindico.some((termo) => presLower.includes(termo))
      const secImpedido = identificadoresSindico.some((termo) => secLower.includes(termo))

      if (presImpedido || secImpedido) {
        toast({
          title: 'Impedimento Regimental da Mesa',
          description:
            'A convenção em vigor veda que o síndico ou familiares exerçam a Presidência ou Secretaria da Mesa.',
          variant: 'destructive',
        })
        return
      }
    }

    // Validação de CPF (se preenchido, deve ser válido de acordo com o cálculo da Receita Federal)
    let temErro = false
    const rawPresCpf = mesaPresCpf.replace(/\D/g, '')
    if (rawPresCpf.length > 0 && !validarCpf(mesaPresCpf)) {
      setMesaPresCpfErro(MSG_CPF_INVALIDO)
      temErro = true
    } else {
      setMesaPresCpfErro(null)
    }

    const rawSecCpf = mesaSecCpf.replace(/\D/g, '')
    if (rawSecCpf.length > 0 && !validarCpf(mesaSecCpf)) {
      setMesaSecCpfErro(MSG_CPF_INVALIDO)
      temErro = true
    } else {
      setMesaSecCpfErro(null)
    }

    if (temErro) {
      toast({
        title: 'CPF inválido',
        description: 'Corrija os campos de CPF destacados antes de salvar a Mesa Diretora.',
        variant: 'destructive',
      })
      return
    }

    setSalvandoMesa(true)
    try {
      const dataHoraEleicao = new Date().toISOString()
      const atualizada = await api.updateDeliberacao(deliberacaoAtiva.id, {
        mesa_presidente_nome: mesaPresNome.trim(),
        mesa_presidente_cpf: mesaPresCpf.trim(),
        mesa_secretario_nome: mesaSecNome.trim(),
        mesa_secretario_cpf: mesaSecCpf.trim(),
        mesa_eleita_em: dataHoraEleicao,
      })
      setDeliberacaoAtiva(atualizada)
      setDeliberacoes((prev) => prev.map((d) => (d.id === atualizada.id ? atualizada : d)))
      toast({
        title: 'Mesa Diretora Atualizada',
        description:
          'Os nomes do Presidente e Secretário(a) foram gravados e constarão no boletim de urna.',
      })
      setModalMesaAberto(false)
    } catch (err: any) {
      toast({
        title: 'Erro ao salvar Mesa Diretora',
        description: err?.message || 'Falha ao salvar dados da mesa.',
        variant: 'destructive',
      })
    } finally {
      setSalvandoMesa(false)
    }
  }

  // Registrar Presença Presencial (bloqueia canal online da unidade)
  const handleRegistrarPresencial = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!deliberacaoAtiva || !unidadePresencialId) return

    setSalvandoPresenca(true)
    try {
      const { reativada } = await api.registrarPresencaPresencial(
        deliberacaoAtiva.id,
        unidadePresencialId,
      )
      if (reativada) {
        // Auditoria: evento encadeado no fim da cadeia (nunca reescrita de logs antigos).
        // O encadeamento oficial (sequencial/hash_anterior) é gravado pelo hook
        // presenca_reativar.js ('presenca_presencial_reativada'); este complemento
        // registra o dispositivo do operador na cadeia via api.registrarEventoAuditoria.
        try {
          await api.registrarEventoAuditoria({
            evento: 'presenca_assinada',
            fator:
              'Mesa: presença presencial REATIVADA (lançamento retroativo) — registro de presença já existente nesta assembleia (ex.: remota do intervalo) foi atualizado para presencial.',
            unidade: unidadePresencialId,
            dispositivo: navigator.userAgent,
          })
        } catch (errAud) {
          console.error('Auditoria complementar falhou (não bloqueia a presença):', errAud)
        }
      }
      toast({
        title: reativada ? 'Presença Reativada' : 'Presença Física Registrada',
        description: reativada
          ? 'A unidade já tinha registro de presença nesta assembleia (remoção lógica). O registro foi atualizado para presencial e a unidade voltou a computar no quórum.'
          : 'A unidade foi computada no quórum e seu canal online foi bloqueado.',
      })
      setUnidadePresencialId('')
      carregarDados()
    } catch (err: any) {
      console.error(err)
      toast({
        title: 'Erro ao Registrar Presença',
        description:
          err?.status === 400 || err?.status === 403
            ? 'Não foi possível registrar a presença desta unidade. Verifique se ela já não consta como presente e tente novamente.'
            : err?.message || 'Falha inesperada ao registrar a presença. Tente novamente.',
        variant: 'destructive',
      })
    } finally {
      setSalvandoPresenca(false)
    }
  }

  // Confirmar Transição de Status
  const abrirConfirmacaoTransicao = (status: DeliberacaoStatus) => {
    setNovoStatusSelecionado(status)
    setDialogTransicaoAberto(true)
  }

  const handleExecutarTransicao = async () => {
    if (!deliberacaoAtiva || !novoStatusSelecionado) return

    setExecutandoTransicao(true)
    try {
      const resp = await api.transitarDeliberacao(deliberacaoAtiva.id, novoStatusSelecionado)
      toast({
        title: 'Status Alterado com Sucesso',
        description: resp.message || `Transição para ${novoStatusSelecionado} concluída.`,
      })
      setDialogTransicaoAberto(false)
      carregarDados()
    } catch (err: any) {
      toast({
        title: 'Falha na Transição',
        description: err?.message || 'Apenas membros da Mesa podem alterar o status.',
        variant: 'destructive',
      })
    } finally {
      setExecutandoTransicao(false)
    }
  }

  return (
    <div className="space-y-6">
      {/* Cabeçalho */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-slate-900 flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-amber-600" /> Painel de Controle da Mesa Diretora
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            Gestão do ciclo da assembleia, controle do quórum de instalação, presenças físicas e
            apuração oficial.
          </p>
        </div>

        {/* Seletor de Deliberação */}
        {deliberacoes.length > 0 && (
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-slate-500">Deliberação:</span>
            <Select value={deliberacaoAtiva?.id || ''} onValueChange={selecionarDeliberacao}>
              <SelectTrigger className="w-[260px] h-9 text-xs">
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
          </div>
        )}
      </div>

      {/* Cartão de Pendências da Mesa */}
      <Card
        className={`shadow-xs ${
          totalCredPendentes + totalCadPendentes > 0
            ? 'border-amber-400 bg-amber-50/50'
            : 'border-emerald-200 bg-emerald-50/40'
        }`}
      >
        <CardContent className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            {totalCredPendentes + totalCadPendentes > 0 ? (
              <Clock className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
            ) : (
              <CheckCircle className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
            )}
            <div className="min-w-0">
              <p className="text-sm font-bold text-slate-900">Pendências de Aprovação</p>
              <p className="text-xs text-slate-600 mt-0.5">
                {totalCredPendentes + totalCadPendentes > 0 ? (
                  <>
                    <span className="font-bold text-amber-700">
                      {totalCredPendentes + totalCadPendentes}
                    </span>{' '}
                    aguardando análise: <strong>{totalCadPendentes}</strong> cadastro
                    {totalCadPendentes !== 1 ? 's' : ''} de morador
                    {totalCadPendentes !== 1 ? 's' : ''} e <strong>{totalCredPendentes}</strong>{' '}
                    credenciamento{totalCredPendentes !== 1 ? 's' : ''} de assembleia.
                  </>
                ) : (
                  'Nenhum cadastro ou credenciamento aguardando análise da mesa.'
                )}
              </p>
            </div>
          </div>
          <Button
            size="sm"
            variant={totalCredPendentes + totalCadPendentes > 0 ? 'default' : 'outline'}
            onClick={() => navigate('/mesa/credenciamentos')}
            className={
              totalCredPendentes + totalCadPendentes > 0
                ? 'bg-amber-600 hover:bg-amber-700 text-white text-xs h-8 shrink-0'
                : 'text-xs h-8 shrink-0'
            }
          >
            <Users className="mr-1 h-3.5 w-3.5" /> Ver pendências
          </Button>
        </CardContent>
      </Card>

      {/* Ciclo de Vida da Deliberação Ativa */}
      {deliberacaoAtiva && (
        <Card className="border-amber-200 bg-amber-50/30 shadow-xs">
          <CardHeader className="pb-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="min-w-0 flex-1">
                <span className="text-[10px] uppercase font-bold text-amber-800 tracking-wider">
                  Controle de Ciclo Eleitoral
                </span>
                <CardTitle className="text-base font-bold text-slate-900 mt-0.5">
                  {deliberacaoAtiva.titulo}
                </CardTitle>
              </div>
              <div className="flex flex-wrap items-center gap-2 self-start sm:self-center">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => navigate('/mesa/documentos')}
                  className="text-xs h-7 bg-white text-slate-700 border-slate-300"
                >
                  <FileText className="h-3.5 w-3.5 mr-1 text-amber-600" /> Documentos & Edital
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => navigate('/mesa/presenca')}
                  className="text-xs h-7 bg-white text-slate-700 border-slate-300"
                >
                  <UserCheck className="h-3.5 w-3.5 mr-1 text-amber-600" /> Lista de Presença
                </Button>
                <Badge className="bg-amber-600 text-white text-xs uppercase px-2.5 py-1 shrink-0 text-center leading-normal">
                  Status Atual: {deliberacaoAtiva.status}
                </Badge>
              </div>
            </div>
          </CardHeader>

          <CardContent className="space-y-4 pt-1">
            <p className="text-xs text-slate-600">
              Conduza as etapas regimentais da assembleia em conformidade com a convenção do{' '}
              {nomeCondominio}:
            </p>

            {/* Bloco: Mesa Diretora (Presidente e Secretário da Assembleia) */}
            <div className="p-3.5 rounded-lg bg-white border border-amber-200/80 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <UserCog className="h-4 w-4 text-amber-700" />
                  <span className="text-xs font-bold text-slate-900 uppercase tracking-wide">
                    Mesa Diretora Designada
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-700">
                  <span>
                    <strong className="text-slate-900">Presidente:</strong>{' '}
                    {deliberacaoAtiva.mesa_presidente_nome ? (
                      <span className="text-slate-800 font-semibold">
                        {deliberacaoAtiva.mesa_presidente_nome}
                        {deliberacaoAtiva.mesa_presidente_cpf && (
                          <span className="text-slate-500 font-normal ml-1 font-mono">
                            (CPF: {formatarCpf(deliberacaoAtiva.mesa_presidente_cpf)})
                          </span>
                        )}
                      </span>
                    ) : (
                      <span className="text-amber-800 italic">
                        Não configurado (clique em Configurar)
                      </span>
                    )}
                  </span>
                  <span className="text-slate-300 hidden sm:inline">•</span>
                  <span>
                    <strong className="text-slate-900">Secretário(a):</strong>{' '}
                    {deliberacaoAtiva.mesa_secretario_nome ? (
                      <span className="text-slate-800 font-semibold">
                        {deliberacaoAtiva.mesa_secretario_nome}
                        {deliberacaoAtiva.mesa_secretario_cpf && (
                          <span className="text-slate-500 font-normal ml-1 font-mono">
                            (CPF: {formatarCpf(deliberacaoAtiva.mesa_secretario_cpf)})
                          </span>
                        )}
                      </span>
                    ) : (
                      <span className="text-amber-800 italic">Não configurado</span>
                    )}
                  </span>
                </div>
                <p className="text-[11px] text-slate-500">
                  Estes nomes e CPFs assinam o boletim de urna oficial (sem vinculação obrigatória
                  ao síndico).
                </p>
              </div>

              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setMesaPresNome(deliberacaoAtiva.mesa_presidente_nome || '')
                  setMesaPresCpf(formatarCpf(deliberacaoAtiva.mesa_presidente_cpf || ''))
                  setMesaPresCpfErro(null)
                  setMesaSecNome(deliberacaoAtiva.mesa_secretario_nome || '')
                  setMesaSecCpf(formatarCpf(deliberacaoAtiva.mesa_secretario_cpf || ''))
                  setMesaSecCpfErro(null)
                  setModalMesaAberto(true)
                }}
                className="text-xs border-amber-300 text-amber-900 hover:bg-amber-100 h-8 shrink-0 self-start md:self-center"
              >
                <UserCog className="mr-1.5 h-3.5 w-3.5 text-amber-700" /> Configurar Mesa Diretora
              </Button>
            </div>

            {/* Botoeira de Transições */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
              {/* 1. AGUARDANDO_ABERTURA */}
              <Button
                variant={deliberacaoAtiva.status === 'AGUARDANDO_ABERTURA' ? 'default' : 'outline'}
                size="sm"
                onClick={() => abrirConfirmacaoTransicao('AGUARDANDO_ABERTURA')}
                disabled={deliberacaoAtiva.status === 'AGUARDANDO_ABERTURA'}
                className="text-xs h-9 justify-center"
              >
                1. Aguardando
              </Button>

              {/* 2. ABERTA */}
              <Button
                variant={deliberacaoAtiva.status === 'ABERTA' ? 'default' : 'outline'}
                size="sm"
                onClick={() => abrirConfirmacaoTransicao('ABERTA')}
                disabled={deliberacaoAtiva.status === 'ABERTA'}
                className="text-xs h-9 justify-center bg-blue-600 hover:bg-blue-700 text-white"
              >
                <Play className="mr-1 h-3.5 w-3.5" /> 2. Abrir
              </Button>

              {/* 3. EM_VOTACAO */}
              <Button
                variant={deliberacaoAtiva.status === 'EM_VOTACAO' ? 'default' : 'outline'}
                size="sm"
                onClick={() => abrirConfirmacaoTransicao('EM_VOTACAO')}
                disabled={deliberacaoAtiva.status === 'EM_VOTACAO'}
                className="text-xs h-9 justify-center bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
              >
                <Vote className="mr-1 h-3.5 w-3.5" /> 3. Votação
              </Button>

              {/* 4. ENCERRADA */}
              <Button
                variant={deliberacaoAtiva.status === 'ENCERRADA' ? 'default' : 'outline'}
                size="sm"
                onClick={() => abrirConfirmacaoTransicao('ENCERRADA')}
                disabled={deliberacaoAtiva.status === 'ENCERRADA'}
                className="text-xs h-9 justify-center bg-amber-600 hover:bg-amber-700 text-white"
              >
                <Square className="mr-1 h-3.5 w-3.5" /> 4. Encerrar
              </Button>

              {/* 5. APURADA */}
              <Button
                variant={deliberacaoAtiva.status === 'APURADA' ? 'default' : 'outline'}
                size="sm"
                onClick={() => abrirConfirmacaoTransicao('APURADA')}
                disabled={deliberacaoAtiva.status === 'APURADA'}
                className="text-xs h-9 justify-center bg-indigo-600 hover:bg-indigo-700 text-white"
              >
                <FileCheck2 className="mr-1 h-3.5 w-3.5" /> 5. Apurar
              </Button>

              {/* 6. PUBLICADA */}
              <Button
                variant={deliberacaoAtiva.status === 'PUBLICADA' ? 'default' : 'outline'}
                size="sm"
                onClick={() => abrirConfirmacaoTransicao('PUBLICADA')}
                disabled={deliberacaoAtiva.status === 'PUBLICADA'}
                className="text-xs h-9 justify-center bg-teal-600 hover:bg-teal-700 text-white"
              >
                <Share2 className="mr-1 h-3.5 w-3.5" /> 6. Publicar
              </Button>
            </div>

            {/* Texto pronto de abertura da cabine (compartilhamento manual via WhatsApp) */}
            {textoAberturaWhats && (
              <div className="p-3.5 rounded-lg bg-white border border-emerald-200 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <MessageCircle className="h-4 w-4 text-emerald-700" />
                    <span className="text-xs font-bold text-slate-900 uppercase tracking-wide">
                      Comunicação de Abertura da Cabine
                    </span>
                  </div>
                  <p className="text-xs text-slate-700 break-words">{textoAberturaWhats}</p>
                  <p className="text-[11px] text-slate-500">
                    A mensagem usa o link público {URL_ACESSO_KOINON}. O envio pelo WhatsApp é
                    manual: escolha a conversa na janela que o botão abre.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2 shrink-0 self-start md:self-center">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={copiarAberturaWhatsapp}
                    className="text-xs h-8 border-emerald-300 text-emerald-900 hover:bg-emerald-50"
                  >
                    <Copy className="mr-1.5 h-3.5 w-3.5 text-emerald-700" /> Copiar texto
                  </Button>
                  <Button
                    size="sm"
                    onClick={compartilharAberturaWhatsapp}
                    className="text-xs h-8 bg-emerald-600 hover:bg-emerald-700 text-white"
                  >
                    <MessageCircle className="mr-1.5 h-3.5 w-3.5" /> Compartilhar no WhatsApp
                  </Button>
                </div>
              </div>
            )}

            {/* Card Google Meet (Fase 1) — criação da sala da assembleia */}
            <MeetCard
              deliberacaoId={deliberacaoAtiva.id}
              meetLink={deliberacaoAtiva.meet_link || undefined}
              onLinkAtualizado={(link) => {
                setDeliberacaoAtiva((prev) => (prev ? { ...prev, meet_link: link } : prev))
                setDeliberacoes((prev) =>
                  prev.map((d) => (d.id === deliberacaoAtiva.id ? { ...d, meet_link: link } : d)),
                )
              }}
              onAbrirConvocacao={(link) => {
                setLinkConvocacao(link)
                setDestinatarioConvocacao(null)
                setModalConvocacaoAberto(true)
              }}
            />
          </CardContent>
        </Card>
      )}

      {/* Quórum ao Vivo & Reconciliação */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Painel de Quórum */}
        <Card className="border-slate-200 shadow-xs lg:col-span-2">
          <CardHeader className="pb-2">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="min-w-0 flex-1">
                <CardTitle className="text-base font-bold text-slate-800 flex items-center gap-2">
                  <Users className="h-4 w-4 shrink-0 text-cyan-700" /> Quórum de Instalação e
                  Comparecimento
                </CardTitle>
                <CardDescription className="text-xs text-slate-500">
                  Total de 52 unidades • Exigência de quórum: {quorumExigido} unidades
                </CardDescription>
              </div>
              <Badge
                className={`self-start sm:self-center shrink-0 text-center leading-normal px-2.5 py-1 text-xs font-semibold ${
                  quorumAtingido ? 'bg-emerald-600 text-white' : 'bg-amber-600 text-white'
                }`}
              >
                {quorumAtingido ? 'Quórum Atingido' : 'Aguardando Quórum'}
              </Badge>
            </div>
          </CardHeader>

          <CardContent className="space-y-4 pt-2">
            {/* Barra de Progresso do Quórum */}
            <div>
              <div className="flex justify-between text-xs mb-1">
                <span className="font-semibold text-slate-700">
                  {totalPresentes} unidades presentes ({percentualQuorum}% da meta de instalação)
                </span>
                <span className="text-slate-500">Meta: {quorumExigido} unidades</span>
              </div>
              <Progress value={percentualQuorum} className="h-3" />
            </div>

            {/* Métricas Detalhadas */}
            <div className="grid grid-cols-3 gap-3 text-center">
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                <span className="text-[10px] uppercase font-bold text-slate-400 block">
                  Presenças Físicas
                </span>
                <span className="text-xl font-extrabold text-amber-700">
                  {presencasPresenciais.length}
                </span>
                <span className="text-[10px] text-slate-500 block">no plenário</span>
              </div>

              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                <span className="text-[10px] uppercase font-bold text-slate-400 block">
                  Presenças Remotas
                </span>
                <span className="text-xl font-extrabold text-cyan-700">
                  {presencasRemotas.length}
                </span>
                <span className="text-[10px] text-slate-500 block">via internet</span>
              </div>

              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                <span className="text-[10px] uppercase font-bold text-slate-400 block">
                  Cédulas Depositadas
                </span>
                <span className="text-xl font-extrabold text-emerald-700">
                  {comparecimentos.length}
                </span>
                <span className="text-[10px] text-slate-500 block">votos na urna</span>
              </div>
            </div>

            {/* Lista Resumida de Presentes */}
            <div>
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600 mb-2">
                Unidades com Presença Confirmada ({presencas.length})
              </h4>
              <div className="max-h-48 overflow-y-auto space-y-1 pr-1">
                {presencas.length === 0 ? (
                  <p className="text-xs text-slate-400 py-3 text-center">
                    Nenhuma presença computada ainda.
                  </p>
                ) : (
                  presencas.map((p) => {
                    const unid = unidades.find((u) => u.id === p.unidade)
                    return (
                      <div
                        key={p.id}
                        className="flex items-center justify-between p-2 rounded bg-slate-50 border border-slate-100 text-xs"
                      >
                        <div className="flex items-center gap-2">
                          <Building className="h-3.5 w-3.5 text-slate-400" />
                          <span className="font-semibold text-slate-800">
                            {unid
                              ? formatarIdentificadorUnidade(
                                  unid.identificador,
                                  unid.tipo_unidade,
                                  rotuloUnidade,
                                )
                              : p.unidade}
                          </span>
                          <span className="text-slate-500 text-[11px]">
                            ({unid?.responsavel_nome || 'Condômino'})
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <Badge
                            variant="outline"
                            className={`text-center leading-normal ${
                              p.tipo === 'presencial'
                                ? 'border-amber-400 text-amber-800 bg-amber-50 text-[10px]'
                                : 'border-cyan-400 text-cyan-800 bg-cyan-50 text-[10px]'
                            }`}
                          >
                            {p.tipo === 'presencial' ? 'Física' : 'Remota'}
                          </Badge>
                          {p.tipo === 'remoto' && ehDeliberacaoEmVotacao && (
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-6 px-2 text-[10px] text-red-700 hover:text-red-800 hover:bg-red-50"
                              onClick={() => {
                                setMotivoRemocaoPresenca('')
                                setPresencaParaRemover(p)
                              }}
                              aria-label={`Remover presença indevida de ${unid ? formatarIdentificadorUnidade(unid.identificador, unid.tipo_unidade, rotuloUnidade) : p.unidade}`}
                            >
                              <UserX className="h-3 w-3 mr-1" /> Remover
                            </Button>
                          )}
                        </div>
                      </div>
                    )
                  })
                )}
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Card: Registro de Presença Física / Procuração */}
        <Card className="border-slate-200 shadow-xs flex flex-col justify-between">
          <CardHeader className="pb-2">
            <CardTitle className="text-base font-bold text-slate-800 flex items-center gap-2">
              <UserCheck className="h-4 w-4 text-amber-600" /> Registro Presencial e Procurações
            </CardTitle>
            <CardDescription className="text-xs text-slate-500">
              Registrar presença física da unidade ou procurador presente no plenário.
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-4 pt-1">
            <form onSubmit={handleRegistrarPresencial} className="space-y-3">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700">Selecione a Unidade</label>
                <Select value={unidadePresencialId} onValueChange={setUnidadePresencialId}>
                  <SelectTrigger className="w-full text-xs h-10">
                    <SelectValue placeholder="Selecione a unidade presente..." />
                  </SelectTrigger>
                  <SelectContent className="max-h-60">
                    {unidades.map((u) => {
                      const jaPresente = presencas.some((p) => p.unidade === u.id)
                      const idFormatado = formatarIdentificadorUnidade(
                        u.identificador,
                        u.tipo_unidade,
                        rotuloUnidade,
                      )
                      return (
                        <SelectItem key={u.id} value={u.id} className="text-xs">
                          {idFormatado} — {u.responsavel_nome} {jaPresente ? '(Já presente)' : ''}
                        </SelectItem>
                      )
                    })}
                  </SelectContent>
                </Select>
              </div>

              <div className="p-2.5 rounded bg-amber-50 border border-amber-200 text-[11px] text-amber-900 space-y-1">
                <strong>Regra de Reconciliação:</strong> Ao registrar presença física, o canal de
                votação eletrônica remoto desta unidade será{' '}
                <strong>bloqueado imediatamente</strong> na urna, evitando duplicidade de voto (1
                Unidade = 1 Voto). Procuradores podem representar múltiplas unidades.
              </div>

              <Button
                type="submit"
                disabled={salvandoPresenca || !unidadePresencialId}
                className="w-full bg-amber-600 hover:bg-amber-700 text-white font-semibold text-xs h-10"
              >
                {salvandoPresenca ? 'Registrando...' : 'Confirmar Presença Física'}
              </Button>
            </form>
          </CardContent>

          <div className="p-3 border-t border-slate-100 text-[11px] text-slate-400 text-center">
            Auditoria encadeada ativada via Hook de Reconciliação.
          </div>
        </Card>
      </div>

      {/* Seção Nova: Área do Síndico & Governança Condominial */}
      <SecaoAreaSindico
        deliberacaoAtiva={deliberacaoAtiva}
        deliberacoes={deliberacoes}
        unidades={unidades}
        cadastros={todosCadastros}
        credenciamentos={todosCredenciamentos}
        presencas={presencas}
      />

      {/* Modal de Configuração da Mesa Diretora */}
      <Dialog open={modalMesaAberto} onOpenChange={setModalMesaAberto}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
              <UserCog className="h-5 w-5 text-amber-600" /> Configurar Mesa Diretora da Assembleia
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-600">
              Informe os dados do Presidente e do Secretário(a). Estes nomes substituirão
              referências fixas no boletim de urna e no encerramento da assembleia.
            </DialogDescription>
          </DialogHeader>

          {/* Aviso regimental sobre impedimento do síndico */}
          <div
            className={`p-3 rounded-xl border text-xs ${
              sindicoPodePresidir
                ? 'bg-blue-50/70 border-blue-200 text-blue-900'
                : 'bg-amber-50/70 border-amber-200 text-amber-950'
            }`}
          >
            <p className="font-semibold flex items-center gap-1.5">
              <Scale className="h-4 w-4 shrink-0" />
              Regra da Convenção:{' '}
              {sindicoPodePresidir
                ? 'Síndico permitido na mesa'
                : 'Impedimento Regimental do Síndico'}
            </p>
            <p className="text-[11px] mt-0.5 opacity-90">
              {sindicoPodePresidir
                ? 'A convenção do condomínio permite que o síndico seja eleito Presidente ou Secretário da mesa.'
                : 'A convenção veda síndico, subsíndico ou parentes até 3º grau na Mesa Diretora (prestação de contas isenta). Apenas condôminos ou procuradores presentes e credenciados devem compor a mesa.'}
            </p>
          </div>

          {/* Seleção rápida entre os presentes credenciados */}
          {presentesElegiveisMesa.length > 0 && (
            <div className="space-y-1.5 p-3 rounded-xl bg-slate-50 border border-slate-200">
              <span className="text-[11px] font-bold text-slate-800 uppercase tracking-wide flex items-center gap-1">
                <Users className="h-3.5 w-3.5 text-blue-600" />
                Eleição entre os Presentes Credenciados ({presentesElegiveisMesa.length})
              </span>
              <p className="text-[11px] text-slate-500">
                Selecione um participante presente para preencher rapidamente a mesa:
              </p>
              <div className="max-h-36 overflow-y-auto space-y-1 pr-1">
                {presentesElegiveisMesa.map((p, idx) => (
                  <div
                    key={idx}
                    className={`flex items-center justify-between p-2 rounded-lg text-xs border ${
                      p.impedido
                        ? 'bg-red-50/80 border-red-200 text-red-800'
                        : 'bg-white border-slate-200 text-slate-800'
                    }`}
                  >
                    <div>
                      <p className="font-semibold">{p.nome}</p>
                      <p className="text-[10px] text-slate-500">
                        {p.unidadeIdentificador} {p.cpf && `• CPF ${formatarCpf(p.cpf)}`}
                      </p>
                      {p.impedido && (
                        <p className="text-[10px] font-bold text-red-600 flex items-center gap-1 mt-0.5">
                          <AlertTriangle className="h-3 w-3" /> {p.motivoImpedimento}
                        </p>
                      )}
                    </div>
                    {!p.impedido ? (
                      <div className="flex items-center gap-1 shrink-0">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-6 text-[10px] px-2"
                          onClick={() => {
                            setMesaPresNome(p.nome)
                            if (p.cpf) {
                              setMesaPresCpf(formatarCpf(p.cpf))
                              setMesaPresCpfErro(null)
                            }
                          }}
                        >
                          Presidente
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-6 text-[10px] px-2"
                          onClick={() => {
                            setMesaSecNome(p.nome)
                            if (p.cpf) {
                              setMesaSecCpf(formatarCpf(p.cpf))
                              setMesaSecCpfErro(null)
                            }
                          }}
                        >
                          Secretário
                        </Button>
                      </div>
                    ) : (
                      <Badge
                        variant="outline"
                        className="border-red-300 text-red-700 bg-red-100 text-[10px] h-5"
                      >
                        Bloqueado
                      </Badge>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          <form onSubmit={handleSalvarMesaDiretora} className="space-y-4 py-2 text-xs">
            {/* Presidente */}
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] uppercase font-bold text-slate-700 block">
                  Presidente da Mesa
                </span>
                {!sindicoPodePresidir && (
                  <span className="text-[10px] text-amber-700 font-medium">Síndico vedado</span>
                )}
              </div>
              <div className="space-y-1">
                <Label className="text-[11px] font-semibold text-slate-700">Nome Completo</Label>
                <Input
                  value={mesaPresNome}
                  onChange={(e) => setMesaPresNome(e.target.value)}
                  placeholder="Ex: Carlos Eduardo Silveira"
                  className="text-xs h-8 bg-white"
                />
              </div>
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <Label className="text-[11px] font-semibold text-slate-700">CPF</Label>
                  <span className="text-[10px] text-slate-400">Opcional</span>
                </div>
                <Input
                  value={mesaPresCpf}
                  onChange={(e) => {
                    const formatado = formatarCpf(e.target.value)
                    setMesaPresCpf(formatado)
                    if (mesaPresCpfErro) {
                      const raw = formatado.replace(/\D/g, '')
                      if (raw.length === 0 || validarCpf(formatado)) {
                        setMesaPresCpfErro(null)
                      }
                    }
                  }}
                  onBlur={() => {
                    const raw = mesaPresCpf.replace(/\D/g, '')
                    if (raw.length > 0 && !validarCpf(mesaPresCpf)) {
                      setMesaPresCpfErro(MSG_CPF_INVALIDO)
                    } else {
                      setMesaPresCpfErro(null)
                    }
                  }}
                  placeholder="000.000.000-00"
                  maxLength={14}
                  className={`text-xs h-8 bg-white font-mono ${
                    mesaPresCpfErro ? 'border-red-500 focus-visible:ring-red-500' : ''
                  }`}
                />
                {mesaPresCpfErro && (
                  <p className="text-[11px] font-medium text-red-600">{mesaPresCpfErro}</p>
                )}
              </div>
            </div>

            {/* Secretário(a) */}
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] uppercase font-bold text-slate-700 block">
                  Secretário(a) da Mesa
                </span>
                {!sindicoPodePresidir && (
                  <span className="text-[10px] text-amber-700 font-medium">Síndico vedado</span>
                )}
              </div>
              <div className="space-y-1">
                <Label className="text-[11px] font-semibold text-slate-700">Nome Completo</Label>
                <Input
                  value={mesaSecNome}
                  onChange={(e) => setMesaSecNome(e.target.value)}
                  placeholder="Ex: Maria Fernandes de Souza"
                  className="text-xs h-8 bg-white"
                />
              </div>
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <Label className="text-[11px] font-semibold text-slate-700">CPF</Label>
                  <span className="text-[10px] text-slate-400">Opcional</span>
                </div>
                <Input
                  value={mesaSecCpf}
                  onChange={(e) => {
                    const formatado = formatarCpf(e.target.value)
                    setMesaSecCpf(formatado)
                    if (mesaSecCpfErro) {
                      const raw = formatado.replace(/\D/g, '')
                      if (raw.length === 0 || validarCpf(formatado)) {
                        setMesaSecCpfErro(null)
                      }
                    }
                  }}
                  onBlur={() => {
                    const raw = mesaSecCpf.replace(/\D/g, '')
                    if (raw.length > 0 && !validarCpf(mesaSecCpf)) {
                      setMesaSecCpfErro(MSG_CPF_INVALIDO)
                    } else {
                      setMesaSecCpfErro(null)
                    }
                  }}
                  placeholder="000.000.000-00"
                  maxLength={14}
                  className={`text-xs h-8 bg-white font-mono ${
                    mesaSecCpfErro ? 'border-red-500 focus-visible:ring-red-500' : ''
                  }`}
                />
                {mesaSecCpfErro && (
                  <p className="text-[11px] font-medium text-red-600">{mesaSecCpfErro}</p>
                )}
              </div>
            </div>

            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setModalMesaAberto(false)}
                disabled={salvandoMesa}
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={salvandoMesa}
                className="bg-amber-600 hover:bg-amber-700 text-white font-semibold"
              >
                <Save className="mr-1.5 h-3.5 w-3.5" />
                {salvandoMesa ? 'Gravando...' : 'Salvar Mesa Diretora'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Modal de Remoção de Presença Indevida */}
      <Dialog
        open={!!presencaParaRemover}
        onOpenChange={(aberto) => {
          if (!aberto) {
            setPresencaParaRemover(null)
            setMotivoRemocaoPresenca('')
          }
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
              <UserX className="h-5 w-5 text-red-600" /> Remover Presença Indevida
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-600">
              A presença sai da lista e da contagem de quórum. A ação é registrada na trilha de
              auditoria (quem removeu, quando e qual unidade) e não pode ser desfeita.
            </DialogDescription>
          </DialogHeader>

          {presencaParaRemover && (
            <div className="py-2 text-xs space-y-2">
              <p>
                <strong>Unidade:</strong>{' '}
                {(() => {
                  const unid = unidades.find((u) => u.id === presencaParaRemover.unidade)
                  return unid
                    ? formatarIdentificadorUnidade(
                        unid.identificador,
                        unid.tipo_unidade,
                        rotuloUnidade,
                      )
                    : presencaParaRemover.unidade
                })()}
                {' — '}
                {unidades.find((u) => u.id === presencaParaRemover.unidade)?.responsavel_nome ||
                  'Condômino'}
              </p>
              <p>
                <strong>Tipo:</strong> {presencaParaRemover.tipo === 'remoto' ? 'Remota' : 'Física'}
              </p>
              <p>
                <strong>Deliberação:</strong> {deliberacaoAtiva?.titulo}
              </p>
              <div className="space-y-1.5 pt-1">
                <Label htmlFor="motivo-remocao-presenca" className="text-[11px] font-semibold">
                  Motivo (registra na auditoria)
                </Label>
                <Input
                  id="motivo-remocao-presenca"
                  value={motivoRemocaoPresenca}
                  onChange={(ev) => setMotivoRemocaoPresenca(ev.target.value)}
                  placeholder="Ex.: credenciamento cancelado após voto de teste"
                  maxLength={200}
                  autoComplete="off"
                />
              </div>
              <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded p-2">
                Atenção: cédulas já depositadas pela unidade permanecem na urna (cadeia SHA-256 não
                permite exclusão). Se a unidade voltar a votar, a presença será recriada.
              </p>
            </div>
          )}

          <DialogFooter className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={removendoPresenca}
              onClick={() => {
                setPresencaParaRemover(null)
                setMotivoRemocaoPresenca('')
              }}
            >
              Cancelar
            </Button>
            <Button
              size="sm"
              disabled={removendoPresenca}
              onClick={confirmarRemocaoPresenca}
              className="bg-red-600 hover:bg-red-700 text-white font-semibold"
            >
              <UserX className="mr-1.5 h-3.5 w-3.5" />
              {removendoPresenca ? 'Removendo...' : 'Remover presença'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal de Convocação com link da sala Meet */}
      <ModalEnviarMensagem
        aberto={modalConvocacaoAberto}
        onOpenChange={setModalConvocacaoAberto}
        nome={destinatarioConvocacao?.nome || ''}
        telefone={destinatarioConvocacao?.telefone}
        email={destinatarioConvocacao?.email}
        unidade={destinatarioConvocacao?.unidade}
        link={linkConvocacao}
        tela="Painel da Mesa — Convocação com sala Meet"
      />

      {/* Modal de Confirmação de Transição */}
      <Dialog open={dialogTransicaoAberto} onOpenChange={setDialogTransicaoAberto}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-slate-900 flex items-center gap-2">
              <CheckCircle className="h-5 w-5 text-amber-600" /> Confirmação de Transição Regimental
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-600">
              Você está prestes a alterar o status da deliberação oficial:
            </DialogDescription>
          </DialogHeader>

          <div className="py-3 text-xs space-y-2">
            <p>
              <strong>Deliberação:</strong> {deliberacaoAtiva?.titulo}
            </p>
            <p>
              <strong>Status Atual:</strong> {deliberacaoAtiva?.status}
            </p>
            <p className="text-amber-800 font-bold">
              Novo Status Solicitado: {novoStatusSelecionado}
            </p>
            {novoStatusSelecionado === 'APURADA' && (
              <p className="p-2 rounded bg-indigo-50 border border-indigo-200 text-indigo-900 text-[11px]">
                A transição para APURADA consolida todas as cédulas e gera o Hash Raiz imutável da
                Urna Eletrônica.
              </p>
            )}
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              size="sm"
              disabled={executandoTransicao}
              onClick={() => setDialogTransicaoAberto(false)}
            >
              Cancelar
            </Button>
            <Button
              size="sm"
              disabled={executandoTransicao}
              onClick={handleExecutarTransicao}
              className="bg-amber-600 hover:bg-amber-700 text-white font-semibold"
            >
              {executandoTransicao ? 'Processando Transição...' : 'Confirmar e Gravar no Log'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
export default PainelMesaPage
