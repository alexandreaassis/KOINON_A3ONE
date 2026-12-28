import React, { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  api,
  type DeliberacaoRecord,
  type AuditoriaEventRecord,
  type ApuracaoResponse,
  type UnidadeRecord,
  type AtaAssembleiaRecord,
  type LancamentoFisicoRecord,
  itemEhInformativo,
} from '@/lib/api'
import { formatarIdentificadorUnidade } from '@/lib/formatadorUnidade'
import { consolidarItemApuracao } from '@/lib/consolidacaoApuracao'
import { formatarPercentualPtBr } from '@/lib/eleicaoCabine'
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { useCondoConfig } from '@/context/CondoConfigContext'
import { toast } from '@/hooks/use-toast'
import { getErrorMessage } from '@/lib/pocketbase/errors'
import {
  History,
  FileCheck2,
  CheckCircle2,
  AlertTriangle,
  Printer,
  Copy,
  Hash,
  ShieldCheck,
  Building,
  KeyRound,
  Vote,
  Share2,
  FileSignature,
  ExternalLink,
  Ban,
  Search,
  Loader2,
} from 'lucide-react'

/**
 * Cédula consultada por recibo (GET /backend/v1/cedulas/por-recibo). A
 * anulação (migration 0064) NUNCA toca opcao/hash_* — grava só as flags
 * anulada_*, por isso o voto original permanece visível aqui.
 */
type CedulaConsulta = {
  id: string
  item_titulo: string
  opcao: string
  timestamp: string
  hash_abreviado: string
  anulada: boolean
  anulada_justificativa: string
  anulada_por: string
  anulada_em: string
}

/** Status da cédula: anulada > em branco (opcao vazia) > válida. */
const statusCedula = (c: CedulaConsulta): { rotulo: string; classe: string } =>
  c.anulada
    ? { rotulo: 'ANULADA', classe: 'bg-red-600 text-white border-red-600' }
    : c.opcao === ''
      ? { rotulo: 'EM BRANCO', classe: 'bg-amber-100 text-amber-800 border-amber-300' }
      : { rotulo: 'VÁLIDA', classe: 'bg-emerald-100 text-emerald-800 border-emerald-300' }

/** Rótulo legível da opção gravada na cédula (candidato:<índice> incluso). */
const rotuloOpcaoCedula = (opcao: string): string => {
  if (!opcao) return 'Voto em branco'
  if (opcao.startsWith('candidato:')) {
    const idx = parseInt(opcao.slice('candidato:'.length), 10)
    return Number.isFinite(idx) ? `Candidato ${idx + 1}` : opcao
  }
  const mapa: Record<string, string> = {
    favoravel: 'Favorável (Sim)',
    contrario: 'Contrário (Não)',
    abstencao: 'Abstenção',
  }
  return mapa[opcao] || opcao
}

export const AuditoriaPage: React.FC = () => {
  const navigate = useNavigate()
  const { rotuloUnidade } = useCondoConfig()
  const [deliberacoes, setDeliberacoes] = useState<DeliberacaoRecord[]>([])
  const [deliberacaoAtiva, setDeliberacaoAtiva] = useState<DeliberacaoRecord | null>(null)
  const [eventos, setEventos] = useState<AuditoriaEventRecord[]>([])
  const [unidades, setUnidades] = useState<UnidadeRecord[]>([])
  const [boletim, setBoletim] = useState<ApuracaoResponse | null>(null)
  const [ata, setAta] = useState<AtaAssembleiaRecord | null>(null)
  // Lançamentos físicos da mesa — entram na MESMA consolidação (digital +
  // físico) da Apuração ao Vivo, do Boletim de Urna e do PDF do Relatório
  // Consolidado (consolidacaoApuracao.ts). A Auditoria NUNCA lê a collection
  // votos direto: consome a mesma apuração do hook apuracao_boletim.js.
  const [lancamentosFisicos, setLancamentosFisicos] = useState<LancamentoFisicoRecord[]>([])
  const [carregandoBoletim, setCarregandoBoletim] = useState(false)
  const [carregandoEventos, setCarregandoEventos] = useState(true)

  const carregarIniciais = async () => {
    try {
      const [delibs, aud, unids] = await Promise.all([
        api.getDeliberacoes(),
        api.getAuditoriaEvents(100),
        api.getUnidades(),
      ])
      setDeliberacoes(delibs)
      setEventos(aud.items)
      setUnidades(unids)

      if (delibs.length > 0 && !deliberacaoAtiva) {
        setDeliberacaoAtiva(delibs[0])
        buscarBoletim(delibs[0].id)
        buscarAta(delibs[0].id)
      }
    } catch (err) {
      console.error('Erro ao carregar auditoria:', err)
    } finally {
      setCarregandoEventos(false)
    }
  }

  const buscarBoletim = async (deliberacaoId: string) => {
    setCarregandoBoletim(true)
    try {
      const [data, lanc] = await Promise.all([
        api.getApuracao(deliberacaoId),
        api.getLancamentosFisicos(deliberacaoId).catch(() => [] as LancamentoFisicoRecord[]),
      ])
      setBoletim(data)
      setLancamentosFisicos(lanc)
    } catch (err) {
      console.error('Erro ao carregar boletim de urna:', err)
      setBoletim(null)
    } finally {
      setCarregandoBoletim(false)
    }
  }

  const buscarAta = async (deliberacaoId: string) => {
    try {
      const ataData = await api.getAta(deliberacaoId)
      setAta(ataData)
    } catch (err) {
      console.error('Erro ao carregar ata para auditoria:', err)
      setAta(null)
    }
  }

  useEffect(() => {
    carregarIniciais()
  }, [])

  const selecionarDeliberacao = (id: string) => {
    const d = deliberacoes.find((item) => item.id === id) || null
    setDeliberacaoAtiva(d)
    if (d) {
      buscarBoletim(d.id)
      buscarAta(d.id)
    }
  }

  // --- Anulação de cédula (hook cedula_anular.js, migration 0064) -----------
  const [dialogAnularAberto, setDialogAnularAberto] = useState(false)
  const [reciboBusca, setReciboBusca] = useState('')
  const [cedulasEncontradas, setCedulasEncontradas] = useState<CedulaConsulta[]>([])
  const [buscandoCedula, setBuscandoCedula] = useState(false)
  const [erroCedula, setErroCedula] = useState('')
  const [justificativaAnulacao, setJustificativaAnulacao] = useState('')
  const [anulando, setAnulando] = useState(false)

  const buscarCedula = async () => {
    const recibo = reciboBusca.trim().toUpperCase()
    if (!recibo) return
    setBuscandoCedula(true)
    setErroCedula('')
    setCedulasEncontradas([])
    try {
      const resp = await api.getCedulaPorRecibo(recibo)
      if (!resp.cedulas || resp.cedulas.length === 0) {
        setErroCedula('Nenhuma cédula encontrada para este recibo.')
        return
      }
      setCedulasEncontradas(resp.cedulas)
    } catch (err) {
      setErroCedula(
        getErrorMessage(
          err,
          'Não foi possível consultar o recibo. Verifique o código e tente novamente.',
        ),
      )
    } finally {
      setBuscandoCedula(false)
    }
  }

  const confirmarAnulacao = async () => {
    const justificativa = justificativaAnulacao.trim()
    if (justificativa.length < 10) {
      toast({
        title: 'Justificativa insuficiente',
        description: 'Descreva o motivo da anulação em pelo menos 10 caracteres.',
        variant: 'destructive',
      })
      return
    }
    setAnulando(true)
    try {
      const resp = await api.anularCedula(reciboBusca, justificativa)
      toast({
        title: resp.jaAnulada ? 'Justificativa complementada' : 'Cédula anulada',
        description: resp.jaAnulada
          ? 'A cédula já estava anulada — a nova justificativa foi registrada na trilha (irreversível).'
          : `${resp.cedulasAnuladas} cédula(s) do recibo ${resp.reciboCodigo} anulada(s). O voto e a corrente de hashes permanecem intactos.`,
      })
      setDialogAnularAberto(false)
      setJustificativaAnulacao('')
      setReciboBusca('')
      setCedulasEncontradas([])
      setErroCedula('')
      // Recarrega boletim e trilha — o evento cedula_anulada entra no log.
      if (deliberacaoAtiva) buscarBoletim(deliberacaoAtiva.id)
      try {
        const aud = await api.getAuditoriaEvents(100)
        setEventos(aud.items)
      } catch {
        // mantém a trilha atual em caso de falha de rede
      }
    } catch (err) {
      toast({
        title: 'Não foi possível anular a cédula',
        description: getErrorMessage(err, 'Tente novamente.'),
        variant: 'destructive',
      })
    } finally {
      setAnulando(false)
    }
  }

  const copiarHash = (h: string) => {
    navigator.clipboard.writeText(h)
    toast({
      title: 'Hash copiado',
      description: 'Hash SHA-256 copiado para a área de transferência.',
    })
  }

  // Data/hora COM segundos (padrão do log de lançamentos físicos, ex.:
  // "30/11/2026 23:49:54") — espelha a formatação que existia no boletim.
  const formatarDataHora = (isoDate?: string, comSegundos?: boolean) => {
    if (!isoDate) return 'Não informada'
    try {
      // PocketBase grava timestamps em UTC — exibir sempre no fuso de Brasília
      return new Date(isoDate).toLocaleString('pt-BR', {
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

  // Itens DELIBERATIVOS do boletim — o item "informativo (não deliberativo)"
  // (migration 0063) não recebe voto e fica FORA da auditoria, mesma regra da
  // Apuração ao Vivo, do Boletim de Urna e do PDF do Relatório Consolidado.
  const itensDeliberativos =
    boletim?.apuracao.itens.filter((item) => !itemEhInformativo(item)) ?? []

  const getBadgeEvento = (evento: string) => {
    const base = 'shrink-0 text-center leading-normal text-[10px] px-2 py-0.5'
    switch (evento) {
      case 'cedula_registrada':
        return <Badge className={`bg-emerald-600 text-white ${base}`}>Cédula Registrada</Badge>
      case 'cedula_anulada':
        return <Badge className={`bg-red-600 text-white ${base}`}>Cédula Anulada</Badge>
      case 'otp_validado':
        return <Badge className={`bg-cyan-600 text-white ${base}`}>OTP Validado</Badge>
      case 'otp_enviado':
        return <Badge className={`bg-blue-600 text-white ${base}`}>OTP Enviado</Badge>
      case 'otp_falhou':
        return <Badge className={`bg-red-600 text-white ${base}`}>OTP Falhou</Badge>
      case 'autenticacao_concluida':
        return <Badge className={`bg-teal-600 text-white ${base}`}>2FA Concluído</Badge>
      case 'token_emitido':
        return <Badge className={`bg-indigo-600 text-white ${base}`}>Token Emitido</Badge>
      case 'assembleia_aberta':
        return <Badge className={`bg-purple-600 text-white ${base}`}>Assembleia Aberta</Badge>
      case 'assembleia_encerrada':
        return <Badge className={`bg-amber-600 text-white ${base}`}>Votação Encerrada</Badge>
      case 'apuracao_concluida':
        return <Badge className={`bg-emerald-700 text-white ${base}`}>Apuração Concluída</Badge>
      case 'resultado_publicado':
        return <Badge className={`bg-slate-900 text-white ${base}`}>Resultado Publicado</Badge>
      case 'malha_unidades_gerada':
        return <Badge className={`bg-purple-700 text-white ${base}`}>Malha Gerada</Badge>
      case 'unidade_avulsa_criada':
        return <Badge className={`bg-fuchsia-700 text-white ${base}`}>Unidade Avulsa Criada</Badge>
      case 'configuracao_atualizada':
        return <Badge className={`bg-blue-700 text-white ${base}`}>Configuração Atualizada</Badge>
      case 'usuario_gerenciado':
        return <Badge className={`bg-violet-700 text-white ${base}`}>Usuário Gerenciado</Badge>
      case 'lancamento_fisico_registrado':
        return (
          <Badge className={`bg-sky-700 text-white ${base}`}>Lançamento Físico Registrado</Badge>
        )
      case 'lancamento_fisico_alterado':
        return (
          <Badge className={`bg-amber-700 text-white ${base}`}>Lançamento Físico Alterado</Badge>
        )
      case 'lancamento_fisico_registrado_retroativo':
        return (
          <Badge className={`bg-orange-700 text-white ${base}`}>Lançamento Físico Retroativo</Badge>
        )
      case 'lancamento_fisico_alterado_retroativo':
        return (
          <Badge className={`bg-orange-800 text-white ${base}`}>
            Lançamento Físico Alterado Retroativo
          </Badge>
        )
      default:
        return (
          <Badge variant="outline" className={base}>
            {evento}
          </Badge>
        )
    }
  }

  return (
    <div className="space-y-6">
      {/* Cabeçalho */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-slate-900 flex items-center gap-2">
            <History className="h-5 w-5 text-amber-600" /> Auditoria Geral e Boletim de Urna
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            Conferência matemática da cadeia SHA-256, boletim de urna por item e registro imutável
            de eventos.
          </p>
        </div>

        {/* Seletor de Deliberação */}
        {deliberacoes.length > 0 && (
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-slate-500">Assembleia:</span>
            <Select value={deliberacaoAtiva?.id || ''} onValueChange={selecionarDeliberacao}>
              <SelectTrigger className="w-[240px] text-xs h-9">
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

      <Tabs defaultValue="boletim" className="space-y-4">
        <TabsList className="bg-slate-200/80 p-1">
          <TabsTrigger value="boletim" className="text-xs">
            <FileCheck2 className="mr-1.5 h-3.5 w-3.5" /> Boletim de Urna Oficial
          </TabsTrigger>
          <TabsTrigger value="eventos" className="text-xs">
            <History className="mr-1.5 h-3.5 w-3.5" /> Log de Eventos Encadeados ({eventos.length})
          </TabsTrigger>
          <TabsTrigger value="zapsign" className="text-xs">
            <FileSignature className="mr-1.5 h-3.5 w-3.5" /> Assinatura ZapSign
            {ata?.zapsign_status && (
              <span
                className={`ml-1.5 px-1.5 py-0.2 rounded text-[10px] font-bold ${
                  ata.zapsign_status === 'signed'
                    ? 'bg-emerald-600 text-white'
                    : 'bg-blue-600 text-white'
                }`}
              >
                {ata.zapsign_status}
              </span>
            )}
          </TabsTrigger>
        </TabsList>

        {/* Diálogo de anulação de cédula (hook cedula_anular.js) — busca pelo
           recibo, exibição do voto original e justificativa obrigatória
           (mín. 10 caracteres). Irreversível; não altera opcao/hash. */}
        <Dialog open={dialogAnularAberto} onOpenChange={setDialogAnularAberto}>
          <DialogContent className="sm:max-w-lg">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-base">
                <Ban className="h-4 w-4 text-red-600" /> Anular cédula
              </DialogTitle>
              <DialogDescription className="text-xs">
                A anulação é irreversível e NÃO altera o voto nem a corrente de hashes: grava apenas
                a marca de anulação, a justificativa e o autor. Para corrigir a vontade do
                condômino, registre o voto corretivo no Lançamento Físico da mesa.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-3">
              <div className="space-y-1">
                <Label htmlFor="recibo-anular" className="text-xs">
                  Código do recibo
                </Label>
                <div className="flex gap-2">
                  <Input
                    id="recibo-anular"
                    value={reciboBusca}
                    onChange={(e) => setReciboBusca(e.target.value.toUpperCase())}
                    placeholder="Ex.: ZJAJUZN9"
                    className="font-mono uppercase h-9"
                    autoComplete="off"
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void buscarCedula()
                    }}
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => void buscarCedula()}
                    disabled={buscandoCedula || !reciboBusca.trim()}
                    className="h-9 shrink-0"
                  >
                    {buscandoCedula ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Search className="h-3.5 w-3.5" />
                    )}
                    Buscar
                  </Button>
                </div>
              </div>

              {erroCedula && <p className="text-xs text-red-700">{erroCedula}</p>}

              {cedulasEncontradas.length > 0 && (
                <div className="space-y-2">
                  {cedulasEncontradas.map((c) => {
                    const st = statusCedula(c)
                    return (
                      <div
                        key={c.id}
                        className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-slate-800">
                            {c.item_titulo || 'Item'}
                          </span>
                          <span
                            className={`text-[10px] font-bold px-2 py-0.5 rounded border shrink-0 ${st.classe}`}
                          >
                            {st.rotulo}
                          </span>
                        </div>
                        <p className="text-slate-600">
                          Voto registrado: <strong>{rotuloOpcaoCedula(c.opcao)}</strong>
                        </p>
                        <p className="text-slate-500 text-[11px]">
                          Registrada em {formatarDataHora(c.timestamp, true)} • hash{' '}
                          {c.hash_abreviado || '—'}
                        </p>
                        {c.anulada && (
                          <p className="text-[11px] text-red-700">
                            Anulada em {formatarDataHora(c.anulada_em, true)} por{' '}
                            {c.anulada_por || 'mesa'} — &ldquo;{c.anulada_justificativa}&rdquo;
                          </p>
                        )}
                      </div>
                    )
                  })}
                </div>
              )}

              <div className="space-y-1">
                <Label htmlFor="justificativa-anular" className="text-xs">
                  Justificativa (mínimo 10 caracteres)
                </Label>
                <Textarea
                  id="justificativa-anular"
                  value={justificativaAnulacao}
                  onChange={(e) => setJustificativaAnulacao(e.target.value)}
                  placeholder="Ex.: voto em branco registrado por engano; o condômino reapresentará o voto em papel."
                  rows={3}
                  maxLength={500}
                />
                <p className="text-[10px] text-slate-500">
                  Fica registrada na trilha de auditoria (evento <code>cedula_anulada</code>). Se a
                  cédula já estiver anulada, a nova justificativa apenas complementa a existente.
                </p>
              </div>
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setDialogAnularAberto(false)}
                disabled={anulando}
              >
                Cancelar
              </Button>
              <Button
                type="button"
                size="sm"
                className="bg-red-600 hover:bg-red-700 text-white"
                onClick={() => void confirmarAnulacao()}
                disabled={
                  anulando ||
                  cedulasEncontradas.length === 0 ||
                  justificativaAnulacao.trim().length < 10
                }
              >
                {anulando ? (
                  <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Ban className="mr-1 h-3.5 w-3.5" />
                )}
                Confirmar anulação
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* ================= ABA 1: BOLETIM DE URNA ================= */}
        <TabsContent value="boletim" className="space-y-4">
          {boletim ? (
            <>
              {/* Card Resumo do Boletim */}
              <Card className="border-slate-200 shadow-xs">
                <CardHeader className="pb-3 flex flex-row items-center justify-between">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge className="bg-slate-900 text-white text-[10px] shrink-0 text-center leading-normal">
                        BOLETIM DE URNA ELETRÔNICA
                      </Badge>
                      <Badge className="bg-emerald-600 text-white text-[10px] shrink-0 text-center leading-normal">
                        {boletim.apuracao.integridadeMatematica
                          ? 'Urna 100% Íntegra'
                          : 'Divergência'}
                      </Badge>
                    </div>
                    <CardTitle className="text-base font-bold text-slate-900 mt-1">
                      {boletim.deliberacao.titulo}
                    </CardTitle>
                    <CardDescription className="text-xs text-slate-500">
                      Tipo de Cédula: {boletim.deliberacao.tipo_cedula.toUpperCase()} • Status:{' '}
                      {boletim.deliberacao.status}
                    </CardDescription>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        const targetId = deliberacaoAtiva?.id || ''
                        navigate(
                          targetId
                            ? `/mesa/documentos/informativo/${targetId}`
                            : '/mesa/documentos/informativo',
                        )
                      }}
                      className="text-xs gap-1.5 border-slate-300 text-slate-700 hover:bg-slate-100"
                    >
                      <FileCheck2 className="h-3.5 w-3.5" /> Informativo de Deliberações
                    </Button>

                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        const targetId = deliberacaoAtiva?.id || ''
                        navigate(
                          targetId
                            ? `/mesa/auditoria/dossie/${targetId}`
                            : '/mesa/auditoria/dossie',
                        )
                      }}
                      className="text-xs gap-1.5 bg-amber-600 hover:bg-amber-700 text-white border-amber-600"
                    >
                      <Printer className="h-3.5 w-3.5" /> Gerar Dossiê Completo Cartório (PDF)
                    </Button>

                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        if (deliberacaoAtiva?.id) {
                          navigate(`/mesa/auditoria/boletim/${deliberacaoAtiva.id}`)
                        } else {
                          navigate('/mesa/auditoria/boletim')
                        }
                      }}
                      className="text-xs gap-1.5 bg-slate-900 text-white hover:bg-slate-800 hover:text-white border-slate-900"
                    >
                      <Printer className="h-3.5 w-3.5" /> Imprimir Boletim Oficial
                    </Button>

                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setDialogAnularAberto(true)}
                      className="text-xs gap-1.5 border-red-300 text-red-700 hover:bg-red-50 hover:text-red-800"
                    >
                      <Ban className="h-3.5 w-3.5" /> Anular cédula
                    </Button>
                  </div>
                </CardHeader>

                <CardContent className="space-y-4 pt-1">
                  {/* Hash Raiz da Urna */}
                  <div className="p-3.5 rounded-lg bg-slate-900 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-1">
                      <span className="text-[10px] uppercase font-bold text-slate-400 block tracking-wider">
                        Hash Raiz da Urna (SHA-256) — Transcrição Oficial em Ata
                      </span>
                      <span className="font-mono text-xs text-emerald-400 break-all select-all">
                        {boletim.apuracao.hashRaizUrna}
                      </span>
                    </div>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => copiarHash(boletim.apuracao.hashRaizUrna)}
                      className="bg-slate-800 text-slate-200 hover:text-white border-slate-700 text-xs shrink-0"
                    >
                      <Copy className="mr-1 h-3.5 w-3.5" /> Copiar Hash
                    </Button>
                  </div>

                  {/* Estatísticas de Comparecimento e Cédulas */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
                    <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                      <span className="text-[10px] uppercase font-bold text-slate-400 block">
                        Participantes
                      </span>
                      <span className="text-xl font-bold text-slate-900">
                        {boletim.apuracao.presencas.total || boletim.apuracao.totalComparecimentos}
                      </span>
                      <span className="text-[10px] text-slate-500 block">
                        presenças registradas
                      </span>
                    </div>

                    <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                      <span className="text-[10px] uppercase font-bold text-slate-400 block">
                        Cédulas Registradas
                      </span>
                      <span className="text-xl font-bold text-slate-900">
                        {boletim.apuracao.totalCedulas}
                      </span>
                      <span className="text-[10px] text-slate-500 block">
                        deliberativas — informativos fora (esperado:{' '}
                        {boletim.apuracao.esperadoCedulas})
                      </span>
                    </div>

                    <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                      <span className="text-[10px] uppercase font-bold text-slate-400 block">
                        Presenças Físicas
                      </span>
                      <span className="text-xl font-bold text-amber-700">
                        {boletim.apuracao.presencas.presencial}
                      </span>
                      <span className="text-[10px] text-slate-500 block">no plenário</span>
                    </div>

                    <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                      <span className="text-[10px] uppercase font-bold text-slate-400 block">
                        Presenças Remotas
                      </span>
                      <span className="text-xl font-bold text-cyan-700">
                        {boletim.apuracao.presencas.remoto}
                      </span>
                      <span className="text-[10px] text-slate-500 block">canal online</span>
                    </div>
                  </div>
                </CardContent>
              </Card>

              {/* Contagem por Item da Pauta */}
              <div className="space-y-4">
                <h3 className="text-sm font-bold uppercase tracking-wider text-slate-700">
                  Apuração Matéria por Matéria ({itensDeliberativos.length} itens)
                </h3>

                {itensDeliberativos.map((item) => {
                  // Consolidação DIGITAL + FÍSICO — a MESMA função do painel
                  // "Matérias Deliberadas" (/mesa/relatorios) e do gerador do
                  // PDF (pdfRelatorioConsolidado.ts), para os totais baterem.
                  const c = consolidarItemApuracao(item, lancamentosFisicos)
                  return (
                    <Card key={item.id} className="border-slate-200 shadow-xs">
                      <CardHeader className="pb-2">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-cyan-800 bg-cyan-50 px-2 py-0.5 rounded">
                            Item {item.ordem}
                          </span>
                          <span className="text-xs text-slate-500">
                            Total de Votos no Item: <strong>{c.total}</strong>
                          </span>
                        </div>
                        <CardTitle className="text-base font-bold text-slate-900 mt-1">
                          {item.titulo}
                        </CardTitle>
                        {item.quorum_aplicavel && (
                          <CardDescription className="text-xs text-slate-500">
                            Quórum Regimental: {item.quorum_aplicavel}
                          </CardDescription>
                        )}
                      </CardHeader>

                      <CardContent className="pt-2">
                        {c.ehEleicao ? (
                          /* Item de ELEIÇÃO: quadro por candidato agrupado por
                             cargo — MESMA apuração da Apuração ao Vivo e do PDF
                             (consolidarItemApuracao → apurarEleicaoPorCargo). O
                             quadro Favorável/Contrário não se aplica. */
                          <div className="space-y-3">
                            {c.cargos.map((cargo) => (
                              <div
                                key={cargo.cargo}
                                className="rounded-lg border border-slate-200 overflow-hidden"
                              >
                                <div className="flex items-center justify-between bg-slate-100/80 px-3 py-1.5">
                                  <span className="text-xs font-bold text-slate-800 uppercase">
                                    {cargo.cargo}
                                  </span>
                                  <span className="text-[11px] text-slate-500">
                                    {cargo.vagas} vaga(s) • {cargo.eleitosCount} eleito(s)
                                  </span>
                                </div>
                                <table className="w-full text-xs">
                                  <thead>
                                    <tr className="bg-slate-50 text-slate-500 text-left">
                                      <th className="px-3 py-1.5 font-semibold">Candidato</th>
                                      <th className="px-3 py-1.5 font-semibold text-center w-16">
                                        Votos
                                      </th>
                                      <th className="px-3 py-1.5 font-semibold text-center w-20">
                                        %
                                      </th>
                                      <th className="px-3 py-1.5 font-semibold text-center w-32">
                                        Situação
                                      </th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {cargo.situacoes.map((s, si) => (
                                      <tr key={si} className="border-t border-slate-100">
                                        <td className="px-3 py-1.5 font-semibold text-slate-800">
                                          {s.nome}
                                        </td>
                                        <td className="px-3 py-1.5 text-center font-bold text-slate-900">
                                          {s.total}
                                        </td>
                                        <td className="px-3 py-1.5 text-center text-slate-600">
                                          {/* Mesma regra do PDF e da Apuração ao
                                             Vivo: % sobre o total de participantes
                                             (17 votantes = 100%), nunca por vaga. */}
                                          {formatarPercentualPtBr(
                                            s.total,
                                            boletim.apuracao.presencas.total ||
                                              boletim.apuracao.totalComparecimentos ||
                                              0,
                                          )}
                                        </td>
                                        <td className="px-3 py-1.5 text-center font-bold text-[10px]">
                                          {s.empate ? (
                                            <span className="text-amber-700">
                                              EMPATE — decisão da mesa
                                            </span>
                                          ) : s.eleito ? (
                                            <span className="text-emerald-700">ELEITO</span>
                                          ) : (
                                            <span className="text-slate-500">Não eleito</span>
                                          )}
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            ))}
                            {c.empateEleicao && (
                              <p className="text-[11px] text-amber-700">
                                Empate na disputa da última vaga — a mesa diretora decide o
                                desempate conforme o regimento.
                              </p>
                            )}
                            {c.abst > 0 && (
                              <p className="text-[11px] text-slate-500">
                                {c.abst} abstenção(ões) — não computa para o resultado da eleição.
                              </p>
                            )}
                            {(c.branco > 0 || c.anuladas > 0) && (
                              <p className="text-[11px] text-slate-500">
                                Votos em branco: {c.branco} • Cédulas anuladas: {c.anuladas}
                              </p>
                            )}
                            {!c.temVotosEleicao && (
                              <p className="text-[11px] text-slate-500">Sem votos registrados.</p>
                            )}
                          </div>
                        ) : (
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-center">
                            {/* Favorável */}
                            <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200">
                              <span className="text-xs font-semibold text-emerald-900 block">
                                Favorável (Sim)
                              </span>
                              <span className="text-2xl font-black text-emerald-700">{c.fav}</span>
                              <span className="text-[11px] text-emerald-800 block">
                                {c.total > 0
                                  ? `${formatarPercentualPtBr(c.fav, c.total)} dos votos`
                                  : '0%'}
                              </span>
                            </div>

                            {/* Contrário */}
                            <div className="p-3 rounded-lg bg-red-50 border border-red-200">
                              <span className="text-xs font-semibold text-red-900 block">
                                Contrário (Não)
                              </span>
                              <span className="text-2xl font-black text-red-700">{c.cont}</span>
                              <span className="text-[11px] text-red-800 block">
                                {c.total > 0
                                  ? `${formatarPercentualPtBr(c.cont, c.total)} dos votos`
                                  : '0%'}
                              </span>
                            </div>

                            {/* Abstenção */}
                            <div className="p-3 rounded-lg bg-amber-50 border border-amber-200">
                              <span className="text-xs font-semibold text-amber-900 block">
                                Abstenção
                              </span>
                              <span className="text-2xl font-black text-amber-700">{c.abst}</span>
                              <span className="text-[11px] text-amber-800 block">
                                {c.total > 0
                                  ? `${formatarPercentualPtBr(c.abst, c.total)} dos votos`
                                  : '0%'}
                              </span>
                            </div>

                            {(c.nulo > 0 || c.branco > 0) && (
                              <p className="text-[11px] text-slate-500 sm:col-span-3">
                                {[
                                  c.nulo > 0 ? `${c.nulo} nulo(s)` : '',
                                  c.branco > 0 ? `${c.branco} branco(s)` : '',
                                  c.anuladas > 0 ? `${c.anuladas} cédula(s) anulada(s)` : '',
                                ]
                                  .filter(Boolean)
                                  .join(' • ')}
                              </p>
                            )}
                          </div>
                        )}
                      </CardContent>
                    </Card>
                  )
                })}
              </div>

              {/* Trilha de Auditoria dos Lançamentos Físicos — somente na
                 TELA: saiu do boletim impresso a pedido do usuário (v0.0.301);
                 aqui a mesa continua conferindo operador, data/hora, valores e
                 observações de cada lançamento físico (lancamentos_fisicos). */}
              {lancamentosFisicos.length > 0 && (
                <Card className="border-slate-200 shadow-xs">
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm font-bold uppercase tracking-wider text-slate-700">
                      Trilha de Auditoria dos Lançamentos Físicos
                    </CardTitle>
                    <CardDescription className="text-xs text-slate-500">
                      Cada lançamento registra operador, data/hora e valores anteriores (histórico
                      imutável na collection <code>lancamentos_fisicos</code>, hook
                      lancamento_fisico.js). Não sai mais no boletim impresso.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-2.5">
                    {lancamentosFisicos.map((lanc) => {
                      const itemDoLanc = boletim?.apuracao.itens.find((i) => i.id === lanc.item)
                      return (
                        <div
                          key={lanc.id}
                          className="rounded-lg border border-slate-200 bg-slate-50/60 px-3 py-2 text-xs"
                        >
                          <span className="font-semibold text-slate-800">
                            {itemDoLanc
                              ? `Item ${itemDoLanc.ordem} (${itemDoLanc.titulo})`
                              : 'Item — (item)'}
                          </span>{' '}
                          — {lanc.favoraveis} favoráveis, {lanc.contrarios} contrários,{' '}
                          {lanc.abstencoes} abstenções — lançado por {lanc.lancado_por || 'mesa'} —
                          registrado em {formatarDataHora(lanc.created, true)}
                          {/* Migration 0067: o lançamento RETROATIVO carrega a
                             justificativa em retroativo_justificativa (não em
                             observacao) — exibi-la é obrigatório na trilha. */}
                          {lanc.retroativo
                            ? ` — LANÇAMENTO RETROATIVO: "${lanc.retroativo_justificativa || 'sem justificativa'}"`
                            : lanc.observacao
                              ? ` — obs.: "${lanc.observacao}"`
                              : ''}
                        </div>
                      )
                    })}
                  </CardContent>
                </Card>
              )}
            </>
          ) : (
            <Card className="p-8 text-center border-slate-200">
              <FileCheck2 className="h-10 w-10 text-slate-400 mx-auto mb-2" />
              <p className="text-sm font-semibold text-slate-700">
                {carregandoBoletim ? 'Carregando boletim de urna...' : 'Nenhum boletim disponível'}
              </p>
            </Card>
          )}
        </TabsContent>

        {/* ================= ABA 2: LOG DE AUDITORIA ================= */}
        <TabsContent value="eventos" className="space-y-3">
          <Card className="border-slate-200 shadow-xs">
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-bold text-slate-800 flex items-center gap-2">
                <Hash className="h-4 w-4 text-cyan-700" /> Trilha de Auditoria Encadeada
                (Append-Only)
              </CardTitle>
              <CardDescription className="text-xs text-slate-500">
                Cada evento gera um hash SHA-256 atrelado ao hash do evento anterior, garantindo
                imunidade a adulterações.
              </CardDescription>
            </CardHeader>

            <CardContent className="pt-2">
              <div className="space-y-2 max-h-[600px] overflow-y-auto pr-2">
                {eventos.map((ev) => {
                  const unid = unidades.find((u) => u.id === ev.unidade)
                  return (
                    <div
                      key={ev.id}
                      className="p-3 rounded-lg border border-slate-200 bg-slate-50 text-xs space-y-1 hover:bg-white transition-colors"
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-slate-400 font-bold text-[11px]">
                            #{ev.sequencial || '—'}
                          </span>
                          {getBadgeEvento(ev.evento)}
                          {unid && (
                            <span className="font-semibold text-slate-800">
                              {formatarIdentificadorUnidade(
                                unid.identificador,
                                unid.tipo_unidade,
                                rotuloUnidade,
                              )}
                            </span>
                          )}
                        </div>
                        <span className="text-slate-500 text-[11px]">
                          {ev.data_hora
                            ? new Date(ev.data_hora).toLocaleString('pt-BR', {
                                timeZone: 'America/Sao_Paulo',
                              })
                            : ev.created}
                        </span>
                      </div>

                      {ev.fator && (
                        <p className="text-slate-600 text-[11px]">
                          <strong>Fator:</strong> {ev.fator}
                        </p>
                      )}

                      <div className="flex items-center justify-between text-[10px] text-slate-400 pt-1 font-mono">
                        <span className="truncate max-w-[280px]">
                          Hash anterior:{' '}
                          {ev.hash_anterior ? ev.hash_anterior.substring(0, 16) : '0000...'}...
                        </span>
                        <span className="truncate max-w-[280px] text-emerald-700 font-semibold">
                          Hash evento:{' '}
                          {ev.hash_evento ? ev.hash_evento.substring(0, 16) : '0000...'}...
                        </span>
                      </div>
                    </div>
                  )
                })}
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* ================= ABA 3: ASSINATURA ZAPSIGN / CARTÓRIO ================= */}
        <TabsContent value="zapsign" className="space-y-4">
          <Card className="border-slate-200 shadow-xs">
            <CardHeader className="pb-3 border-b border-slate-100">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <CardTitle className="text-sm font-bold text-slate-900 flex items-center gap-2">
                    <FileSignature className="h-4 w-4 text-[#0066FF]" /> Status da Assinatura
                    Externa (ZapSign)
                  </CardTitle>
                  <CardDescription className="text-xs text-slate-500 mt-0.5">
                    Trilha de auditoria da assinatura eletrônica qualificada/avançada da ata de
                    assembleia.
                  </CardDescription>
                </div>
                {ata && (
                  <Badge
                    className={`text-[11px] font-semibold px-2.5 py-0.5 ${
                      ata.zapsign_status === 'signed'
                        ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                        : ata.zapsign_status === 'pending' || ata.zapsign_status === 'aguardando'
                          ? 'bg-blue-100 text-blue-800 border-blue-300'
                          : ata.modo_assinatura === 'manual_impressao'
                            ? 'bg-amber-100 text-amber-800 border-amber-300'
                            : 'bg-slate-100 text-slate-700 border-slate-300'
                    }`}
                  >
                    {ata.zapsign_status === 'signed'
                      ? '✓ Ata Assinada'
                      : ata.zapsign_status === 'pending' || ata.zapsign_status === 'aguardando'
                        ? '⏳ Aguardando Signatários'
                        : ata.modo_assinatura === 'manual_impressao'
                          ? 'Fallback: Impressão Manual'
                          : 'Sem envio ZapSign'}
                  </Badge>
                )}
              </div>
            </CardHeader>

            <CardContent className="pt-4 space-y-4">
              {!ata ? (
                <div className="p-8 text-center text-xs text-slate-500">
                  Nenhuma ata registrada para a assembleia selecionada.
                </div>
              ) : (
                <div className="space-y-4">
                  {/* Grid de Metadados Criptográficos e de Validação */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                    <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                      <span className="text-[10px] uppercase font-bold text-slate-500 block">
                        Modo de Assinatura
                      </span>
                      <span className="font-semibold text-slate-900 mt-0.5 block font-mono">
                        {ata.modo_assinatura || 'eletronica_interna'}
                      </span>
                      <span className="text-[10px] text-slate-500">
                        {ata.modo_assinatura === 'manual_impressao'
                          ? 'Contingência sem selo eletrônico'
                          : ata.modo_assinatura === 'zapsign'
                            ? 'Validação jurídica via ZapSign'
                            : 'Assinatura eletrônica interna Koinon'}
                      </span>
                    </div>

                    <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                      <span className="text-[10px] uppercase font-bold text-slate-500 block">
                        Status ZapSign
                      </span>
                      <span className="font-semibold text-slate-900 mt-0.5 block capitalize">
                        {ata.zapsign_status || 'Não submetido'}
                      </span>
                      {ata.zapsign_assinado_em && (
                        <span className="text-[10px] text-slate-500">
                          Assinado em{' '}
                          {new Date(ata.zapsign_assinado_em).toLocaleString('pt-BR', {
                            timeZone: 'America/Sao_Paulo',
                          })}
                        </span>
                      )}
                    </div>

                    <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                      <span className="text-[10px] uppercase font-bold text-slate-500 block">
                        Token do Documento
                      </span>
                      <span className="font-mono text-[11px] text-[#002B5E] break-all block mt-0.5">
                        {ata.zapsign_doc_token || '—'}
                      </span>
                    </div>

                    <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 flex flex-col justify-between">
                      <div>
                        <span className="text-[10px] uppercase font-bold text-slate-500 block">
                          PDF Oficial Assinado
                        </span>
                        {ata.zapsign_pdf_assinado_url ? (
                          <a
                            href={ata.zapsign_pdf_assinado_url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] text-[#0066FF] hover:underline font-semibold mt-1"
                          >
                            <ExternalLink className="h-3 w-3" /> Baixar PDF com Carimbo
                          </a>
                        ) : (
                          <span className="text-[11px] text-slate-400">PDF ainda não emitido</span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Hash do PDF Assinado retornado pela ZapSign */}
                  {ata.zapsign_pdf_assinado_hash && (
                    <div className="p-3 rounded-lg bg-slate-900 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                      <div className="space-y-1">
                        <span className="text-[10px] uppercase font-bold text-slate-400 block tracking-wider">
                          Hash SHA-256 do PDF Assinado (Integridade Documental)
                        </span>
                        <span className="font-mono text-xs text-emerald-400 break-all select-all">
                          {ata.zapsign_pdf_assinado_hash}
                        </span>
                      </div>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => copiarHash(ata.zapsign_pdf_assinado_hash || '')}
                        className="bg-slate-800 text-slate-200 hover:text-white border-slate-700 text-xs shrink-0"
                      >
                        <Copy className="mr-1 h-3.5 w-3.5" /> Copiar Hash do PDF
                      </Button>
                    </div>
                  )}

                  {/* Relação dos Signatários */}
                  {ata.zapsign_signatarios && ata.zapsign_signatarios.length > 0 ? (
                    <div className="border border-slate-200 rounded-lg overflow-hidden">
                      <div className="bg-slate-100/80 px-3.5 py-2 border-b border-slate-200 text-xs font-bold text-slate-800">
                        Signatários da Mesa Registrados na ZapSign ({ata.zapsign_signatarios.length}
                        )
                      </div>
                      <div className="divide-y divide-slate-100">
                        {ata.zapsign_signatarios.map((sig, idx) => (
                          <div
                            key={idx}
                            className="p-3 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                          >
                            <div>
                              <div className="flex items-center gap-2">
                                <span className="font-semibold text-slate-900">{sig.nome}</span>
                                {sig.signed ? (
                                  <Badge className="bg-emerald-100 text-emerald-800 text-[10px] border-emerald-300">
                                    ✓ Assinado
                                  </Badge>
                                ) : (
                                  <Badge
                                    variant="outline"
                                    className="text-amber-700 border-amber-400 text-[10px]"
                                  >
                                    Pendente
                                  </Badge>
                                )}
                              </div>
                              {(sig.email || sig.telefone) && (
                                <span className="text-[11px] text-slate-500 block">
                                  {sig.email || ''} {sig.telefone ? `• ${sig.telefone}` : ''}
                                </span>
                              )}
                            </div>

                            {sig.sign_url && (
                              <a
                                href={sig.sign_url}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 text-[11px] text-[#0066FF] hover:underline"
                              >
                                Link de assinatura <ExternalLink className="h-3 w-3" />
                              </a>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-600">
                      Nenhum signatário registrado via ZapSign para esta ata. Para iniciar a coleta
                      de assinaturas via ZapSign, acesse a tela{' '}
                      <button
                        type="button"
                        onClick={() => navigate('/mesa')}
                        className="text-[#0066FF] hover:underline font-semibold"
                      >
                        Ata da Assembleia
                      </button>{' '}
                      e clique no botão <em>"Enviar para assinatura (ZapSign)"</em>.
                    </div>
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  )
}
export default AuditoriaPage
