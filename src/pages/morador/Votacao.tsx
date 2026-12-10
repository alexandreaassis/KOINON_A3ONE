import React, { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '@/context/AuthContext'
import { useCondoConfig } from '@/context/CondoConfigContext'
import {
  api,
  normalizarCandidatosEleicao,
  type DeliberacaoRecord,
  type ItemPautaRecord,
  type ComparecimentoRecord,
  type CredenciamentoRecord,
  type ComprovanteRecord,
} from '@/lib/api'
import { formatarIdentificadorUnidade, formatarUnidadeComBloco } from '@/lib/formatadorUnidade'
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
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import { toast } from '@/hooks/use-toast'
import { getErrorMessage } from '@/lib/pocketbase/errors'
import {
  lerSessaoAlterarVoto,
  limparSessaoAlterarVoto,
} from '@/components/morador/BotaoAlterarVoto'
import { formatarCpf, validarCpf, MSG_CPF_INVALIDO } from '@/lib/cpf'
import {
  Vote,
  ShieldCheck,
  KeyRound,
  CheckCircle2,
  AlertTriangle,
  Lock,
  ArrowRight,
  RotateCcw,
  ShieldAlert,
  Volume2,
  VolumeX,
} from 'lucide-react'
import { urnaAudio } from '@/lib/urnaAudio'
import { AvisoSemUnidadeVinculada } from '@/pages/morador/AvisoSemUnidadeVinculada'
import { SeletorDeliberacao } from '@/components/morador/SeletorDeliberacao'
import { DetalhesMobile } from '@/components/morador/DetalhesMobile'
import { Switch } from '@/components/ui/switch'
import { Checkbox } from '@/components/ui/checkbox'
import { agruparCandidatosPorCargo, chaveCargo, formatarPercentualPtBr } from '@/lib/eleicaoCabine'
import type { CandidatoEleicao } from '@/lib/api'

type PassoVotacao = '2fa_cpf' | '2fa_otp' | 'cabine' | 'revisao' | 'concluido'
type OpcaoVoto =
  | 'favoravel'
  | 'contrario'
  | 'abstencao'
  | `candidato:${number}`
  | `candidato:eleicao_${string}-${number}`

export const VotacaoPage: React.FC = () => {
  const { user, unidadeSelecionada, isOnline } = useAuth()
  const { somVotoUrl, rotuloUnidade, nomeCondominio } = useCondoConfig()
  const navigate = useNavigate()

  // Estados principais
  const [passo, setPasso] = useState<PassoVotacao>('2fa_cpf')
  const [deliberacao, setDeliberacao] = useState<DeliberacaoRecord | null>(null)
  const [itensPauta, setItensPauta] = useState<ItemPautaRecord[]>([])
  const [credenciamento, setCredenciamento] = useState<CredenciamentoRecord | null>(null)
  const [jaVotou, setJaVotou] = useState(false)
  const [isPresencial, setIsPresencial] = useState(false)
  const [carregando, setCarregando] = useState(true)

  // Estados 2FA / OTP
  const [cpf, setCpf] = useState('')
  const [cpfErro, setCpfErro] = useState<string | null>(null)
  const [sessaoId, setSessaoId] = useState<string | null>(null)
  const [tokenVoto, setTokenVoto] = useState<string | null>(null)
  const [celularMascara, setCelularMascara] = useState('')
  const [otpCodigo, setOtpCodigo] = useState('')
  // Fallback: código só volta a aparecer na tela quando a unidade NÃO tem e-mail algum
  const [devOtpCode, setDevOtpCode] = useState<string | null>(null)
  const [emailMascara, setEmailMascara] = useState('')
  const [tentativasRestantes, setTentativasRestantes] = useState(3)
  const [segundosRestantes, setSegundosRestantes] = useState(300)
  const [bloqueadoProgressivo, setBloqueadoProgressivo] = useState(false)

  // Estados dos votos { [itemId]: 'favoravel' | 'contrario' | 'abstencao' }
  const [votosSelecionados, setVotosSelecionados] = useState<Record<string, OpcaoVoto>>({})
  const [dialogConfirmacaoAberto, setDialogConfirmacaoAberto] = useState(false)
  const [declaracaoRepresentanteLegal, setDeclaracaoRepresentanteLegal] = useState(false)
  const [enviandoVoto, setEnviandoVoto] = useState(false)
  const [somUrnaAtivo, setSomUrnaAtivo] = useState(() => urnaAudio.isSomAtivado())
  const [resultadoRecibo, setResultadoRecibo] = useState<{
    reciboCodigo: string
    hashAbreviado: string
    dataHora: string
  } | null>(null)

  // MODO ALTERAÇÃO (hook votos_alterar.js): a flag vem da sessão gravada pelo
  // diálogo "Alterar meu voto" no /recibo ou /minha-situacao. Nela a cabine
  // pré-marca as escolhas anteriores da unidade e a submissão grava via
  // api.alterarVoto (anula as cédulas antigas e emite recibo novo).
  const [modoAlteracao, setModoAlteracao] = useState(false)
  const [prevSelecionadas, setPrevSelecionadas] = useState<Record<string, string>>({})

  // Lista de todas as assembleias EM_VOTACAO (pode haver mais de uma simultânea)
  const [deliberacoesAbertas, setDeliberacoesAbertas] = useState<DeliberacaoRecord[]>([])

  // Carregar dados iniciais
  useEffect(() => {
    let ativo = true
    const carregar = async () => {
      if (!unidadeSelecionada) {
        setCarregando(false)
        return
      }
      setCarregando(true)
      try {
        const [delibs, cred] = await Promise.all([
          api.getDeliberacoesEmVotacao(),
          api.getCredenciamentoPorUnidade(unidadeSelecionada.id),
        ])

        if (!ativo) return
        setDeliberacoesAbertas(delibs)
        setCredenciamento(cred)

        if (cred) {
          setCpf(cred.cpf)
          setCpfErro(null)
        }

        if (delibs.length === 0) {
          setDeliberacao(null)
        } else if (delibs.length === 1 || !unidadeSelecionada) {
          setDeliberacao(delibs[0])
        } else {
          // Com mais de uma assembleia EM_VOTACAO, abrir a cabine na que a
          // unidade ainda PODE votar (sem voto registrado e sem presença
          // presencial) — nunca presa na assembleia mais recente.
          setDeliberacao(delibs[0])
          const [comps, presencasPorDelib] = await Promise.all([
            Promise.all(
              delibs.map((d) =>
                api.getComparecimento(d.id, unidadeSelecionada.id).catch(() => null),
              ),
            ),
            Promise.all(delibs.map((d) => api.getPresencas(d.id).catch(() => []))),
          ])
          if (!ativo) return
          const idxLivre = delibs.findIndex((d, i) => {
            const presencas = Array.isArray(presencasPorDelib[i]) ? presencasPorDelib[i] : []
            return (
              !comps[i] &&
              !presencas.some((p) => p.unidade === unidadeSelecionada.id && p.tipo === 'presencial')
            )
          })
          if (idxLivre >= 0) setDeliberacao(delibs[idxLivre])
        }
      } catch (err) {
        console.error('Erro ao inicializar cabine de votação:', err)
      } finally {
        if (ativo) setCarregando(false)
      }
    }

    carregar()
    return () => {
      ativo = false
    }
  }, [unidadeSelecionada])

  // MODO ALTERAÇÃO: ler a flag de re-votação no carregamento da cabine e abrir
  // direto na assembleia em que o voto vai ser alterado. As escolhas anteriores
  // da unidade são reconstruídas a partir das CÉDULAS VÁLIDAS (recibo do último
  // comprovante não anulado — mesmo dado que o recibo antigo aponta) e
  // pré-marcadas na cabine.
  useEffect(() => {
    if (!unidadeSelecionada || carregando) return
    const idAlvo = lerSessaoAlterarVoto()
    if (!idAlvo) return
    const alvo = deliberacoesAbertas.find((d) => d.id === idAlvo)
    if (!alvo) {
      // A assembleia saiu de EM_VOTACAO: a alteração não é mais possível.
      limparSessaoAlterarVoto()
      return
    }
    if (alvo.id !== deliberacao?.id) {
      setDeliberacao(alvo)
      return
    }
    setModoAlteracao(true)
    // Pré-marcar as escolhas anteriores (cédulas válidas do último recibo).
    let ativo = true
    const premarcar = async () => {
      try {
        // O recibo antigo fica anulado após a alteração; o último comprovante
        // não anulado é o voto vigente — é dele que se copia a escolha.
        const comps = (
          await api.getComprovantesPorUnidade(unidadeSelecionada.id).catch(() => [])
        ).filter((c: ComprovanteRecord) => c.deliberacao === alvo.id)
        if (!ativo) return
        let valido: ComprovanteRecord | null = null
        for (let i = comps.length - 1; i >= 0; i--) {
          const resp = await api.getCedulaPorRecibo(comps[i].codigo_conferencia).catch(() => null)
          if (resp?.cedulas?.some((ced) => !ced.anulada)) {
            valido = comps[i]
            break
          }
        }
        if (!valido) return
        const resp = await api.getCedulaPorRecibo(valido.codigo_conferencia).catch(() => null)
        if (!ativo || !resp?.cedulas?.length) return
        const prev: Record<string, string> = {}
        for (const ced of resp.cedulas) {
          if (ced.anulada) continue
          const opcao = String(ced.opcao || '').trim()
          if (!opcao) continue
          prev[ced.item] = opcao
        }
        setPrevSelecionadas(prev)
      } catch {
        // silencioso
      }
    }
    premarcar()
    return () => {
      ativo = false
    }
  }, [unidadeSelecionada, carregando, deliberacoesAbertas, deliberacao?.id])
  // (a lista de dependências inclui deliberacao?.id para reexecutar quando a
  // assembleia-alvo da re-votação se torna a selecionada)

  // Dados da assembleia selecionada (itens, comparecimento, presenças) —
  // sempre amarrados à deliberação escolhida, nunca mesclados entre assembleias.
  useEffect(() => {
    let ativo = true
    const carregarDelib = async () => {
      if (!unidadeSelecionada || !deliberacao) {
        setItensPauta([])
        setJaVotou(false)
        setIsPresencial(false)
        return
      }
      try {
        // Itens de pauta
        const itens = await api.getItensPauta(deliberacao.id)
        if (!ativo) return
        setItensPauta(itens)

        // Já votou?
        const comp = await api.getComparecimento(deliberacao.id, unidadeSelecionada.id)
        if (!ativo) return
        setJaVotou(!!comp)

        // Presença física?
        const presencas = await api.getPresencas(deliberacao.id)
        if (!ativo) return
        const temPresencial = presencas.some(
          (p) => p.unidade === unidadeSelecionada.id && p.tipo === 'presencial',
        )
        setIsPresencial(temPresencial)
      } catch (err) {
        console.error('Erro ao carregar dados da assembleia selecionada:', err)
      }
    }

    carregarDelib()
    return () => {
      ativo = false
    }
  }, [unidadeSelecionada, deliberacao?.id])

  // Ao trocar de assembleia: zerar toda a sessão de voto (o 2FA é por
  // deliberação — enviarOtp leva deliberacaoId; token não vale entre sessões).
  const trocarDeliberacao = (id: string) => {
    if (id === deliberacao?.id) return
    const alvo = deliberacoesAbertas.find((d) => d.id === id) || null
    // Saiu da assembleia que estava em modo alteração? A sessão é por
    // deliberação (a flag carrega um id): só mantém o modo se for a mesma.
    if (modoAlteracao && alvo?.id !== lerSessaoAlterarVoto()) {
      setModoAlteracao(false)
    }
    setDeliberacao(alvo)
    setVotosSelecionados({})
    setPrevSelecionadas({})
    setTokenVoto(null)
    setSessaoId(null)
    setOtpCodigo('')
    setDevOtpCode(null)
    setCelularMascara('')
    setEmailMascara('')
    setTentativasRestantes(3)
    setSegundosRestantes(300)
    setBloqueadoProgressivo(false)
    setDialogConfirmacaoAberto(false)
    setDeclaracaoRepresentanteLegal(false)
    setResultadoRecibo(null)
    setPasso('2fa_cpf')
    setJaVotou(false)
    setIsPresencial(false)
  }

  // MODO ALTERAÇÃO: aplicar as escolhas anteriores (pré-marcadas) como votos
  // iniciais da cabine — o usuário pode mudar cada um antes de confirmar.
  // Roda quando itensPauta chega (o item de eleição precisa dos cargos, e a
  // chave da cabine é `${itemId}::${cargo}` por cargo, não itemId puro).
  useEffect(() => {
    if (!modoAlteracao || Object.keys(prevSelecionadas).length === 0) return
    if (itensPauta.length === 0) return
    setVotosSelecionados((atual) => {
      const base = { ...atual }
      for (const itemId of Object.keys(prevSelecionadas)) {
        const item = itensPauta.find((i) => i.id === itemId)
        if (!item) continue
        const opcao = prevSelecionadas[itemId]
        if (!opcao) continue
        if (item.tipo_eleicao === 'eleicao') {
          // Eleição: a opção gravada é `candidato:eleicao_<cargoSlug>-<idx>`.
          // Repor em TODOS os cargos cuja escolha anterior coincide (a cédula
          // grava uma linha por cargo, então o recibo pode ter mais de uma).
          const m = opcao.match(/^candidato:eleicao_(.+)-(\d+)$/)
          if (m) {
            const chave = `${itemId}::${m[1]}`
            if (!base[chave]) base[chave] = opcao as OpcaoVoto
          }
        } else if (!base[itemId]) {
          base[itemId] = opcao as OpcaoVoto
        }
      }
      return base
    })
  }, [modoAlteracao, prevSelecionadas, itensPauta])
  // Timer regressivo do OTP (5 minutos)
  useEffect(() => {
    if (passo !== '2fa_otp' || segundosRestantes <= 0) return
    const interval = setInterval(() => {
      setSegundosRestantes((prev) => {
        if (prev <= 1) {
          clearInterval(interval)
          return 0
        }
        return prev - 1
      })
    }, 1000)
    return () => clearInterval(interval)
  }, [passo, segundosRestantes])

  // 1. Enviar OTP (valida CPF e vínculo)
  const handleSolicitarOtp = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!deliberacao || !unidadeSelecionada) return

    const rawCpf = cpf.replace(/\D/g, '')
    if (!rawCpf) {
      setCpfErro('CPF é obrigatório para confirmar titularidade.')
      toast({
        title: 'CPF obrigatório',
        description: 'Informe o CPF do titular para solicitar o código de votação.',
        variant: 'destructive',
      })
      return
    }

    if (rawCpf.length !== 11 || !validarCpf(cpf)) {
      setCpfErro(MSG_CPF_INVALIDO)
      toast({
        title: 'CPF inválido',
        description: MSG_CPF_INVALIDO,
        variant: 'destructive',
      })
      return
    }
    setCpfErro(null)

    if (!isOnline) {
      toast({
        title: 'Sem conexão com a internet',
        description: 'Aguarde o restabelecimento da rede para solicitar o código OTP.',
        variant: 'destructive',
      })
      return
    }

    setCarregando(true)
    try {
      const resp = await api.enviarOtp({
        unidadeId: unidadeSelecionada.id,
        cpf: cpf,
        deliberacaoId: deliberacao.id,
        // Re-votação: a flag da sessão (koinon:alterar_voto) chega ao otp/send,
        // que isenta o bloqueio de comparecimento único quando a unidade tem
        // voto anterior (sessão consumida) e a assembleia está EM_VOTACAO.
        alterarVoto: modoAlteracao && lerSessaoAlterarVoto() === deliberacao.id,
      })

      setSessaoId(resp.sessaoId)
      setCelularMascara(resp.celularMascara)
      setEmailMascara(resp.emailMascara || '')
      setSegundosRestantes(resp.expiraEmSegundos || 300)
      // Banner (fallback): apenas quando o hook não conseguiu entregar por e-mail
      setDevOtpCode(resp.devOtpCode || null)
      setPasso('2fa_otp')
      toast({
        title: 'Código OTP Gerado',
        description: resp.emailMascara
          ? `Código enviado para o e-mail ${resp.emailMascara}. Ele expira em 5 minutos.`
          : `Código gerado para homologação da mesa (unidade sem e-mail cadastrado).`,
      })
    } catch (err: any) {
      console.error('Erro ao solicitar OTP:', err)
      const mensagemErro =
        getErrorMessage(err) ||
        err?.message ||
        'Verifique o CPF informado e a situação cadastral da unidade.'
      // Envio do e-mail falhou no servidor (OTP gerado, mas e-mail não saiu):
      // informar explicitamente, para o usuário não ficar esperando o código.
      const falhouEnvioEmail =
        /não foi possível enviar o e-mail/i.test(mensagemErro) ||
        /não foi possível enviar o e-mail/i.test(err?.response?.message || '')
      toast({
        title: falhouEnvioEmail ? 'Falha no envio do e-mail' : 'Falha na validação',
        description: mensagemErro,
        variant: 'destructive',
      })
    } finally {
      setCarregando(false)
    }
  }

  // 2. Validar OTP e emitir token de voto
  const handleValidarOtp = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!sessaoId || !otpCodigo) return

    setCarregando(true)
    try {
      const resp = await api.validarOtp({
        sessaoId: sessaoId,
        codigo: otpCodigo,
      })

      setTokenVoto(resp.tokenVoto)
      setPasso('cabine')
      toast({
        title: 'Identidade 2FA Confirmada',
        description: 'Token criptográfico de uso único emitido. Cabine de votação liberada.',
      })
    } catch (err: any) {
      console.error('Erro ao validar OTP:', err)
      const msg = getErrorMessage(err) || err?.message || ''
      if (msg.includes('tentativa')) {
        setTentativasRestantes((prev) => Math.max(0, prev - 1))
      }
      if (msg.includes('bloqueado') || msg.includes('Limite de 3 tentativas')) {
        setBloqueadoProgressivo(true)
      }
      toast({
        title: 'Código Inválido',
        description: msg || 'O código digitado está incorreto.',
        variant: 'destructive',
      })
    } finally {
      setCarregando(false)
    }
  }

  // Selecionar voto de um item
  const selecionarOpcao = (itemId: string, opcao: OpcaoVoto) => {
    setVotosSelecionados((prev) => ({
      ...prev,
      [itemId]: opcao,
    }))
  }

  // Determinar se o votante é inquilino/locatário pelo credenciamento
  const isLocatario = credenciamento?.tipo_vinculo === 'locatario'

  // Itens efetivamente deliberativos — item informativo (0063) fica FORA da
  // cabine: não recebe voto nem entra na conferência "todos os itens votados".
  const itensDeliberativos = itensPauta.filter((item) => !item.informativo)
  const itensInformativos = itensPauta.filter((item) => item.informativo)

  // Formatar a opção gravada (candidato:eleicao_<slug>-<idx> ou candidato:<idx>)
  // como nome do candidato, para revisão/recibo.
  const rotuloOpcao = (item: ItemPautaRecord, opcao: OpcaoVoto | undefined): string => {
    if (!opcao) return '—'
    if (!opcao.startsWith('candidato:')) return opcao
    const idx = Number(opcao.substring(opcao.lastIndexOf('-') + 1))
    const cands = normalizarCandidatosEleicao(item.candidatos_eleicao)
    return cands[idx]?.nome || 'Candidato'
  }

  // Cabeçalho de quadro de conferência (usado na revisão)
  const quadroPercentual = (votos: number, total: number) => formatarPercentualPtBr(votos, total)

  // Determinar se a pauta/deliberação ativa possui item restrito a proprietários
  // Verifica se algum item da pauta possui tipo_pauta === 'proprietarios' ou regra_locatario === 'somente_proprietario'
  // ou se a própria deliberação não permite voto de locatário por padrão
  const temPautaSomenteProprietarios =
    itensPauta.some(
      (item) =>
        item.tipo_pauta === 'proprietarios' || item.regra_locatario === 'somente_proprietario',
    ) ||
    (deliberacao?.locatario_pode_votar === false && itensPauta.length > 0)

  // Exigir declaração de representante legal quando votante for locatário E houver pauta restrita a proprietários
  const exigeDeclaracaoRepresentante = isLocatario && temPautaSomenteProprietarios

  // Verificar se todos os itens DELIBERATIVOS foram votados — item informativo
  // não exige voto. Para item de eleição, o lote é POR CARGO (chave
  // `${itemId}::${cargo}`): o item só está votado quando todo cargo tiver
  // exatamente uma escolha (a escolha por cargo é opcional individualmente,
  // mas o item completo exige todas as escolhas para gravar a cédula).
  const todosVotados =
    itensDeliberativos.length > 0 &&
    itensDeliberativos.every((item) => {
      if (item.tipo_eleicao === 'eleicao') {
        const grupos = agruparCandidatosPorCargo(
          normalizarCandidatosEleicao(item.candidatos_eleicao),
        )
        if (grupos.size === 0) return false
        for (const cargo of grupos.keys()) {
          const opcao = votosSelecionados[`${item.id}::${cargo}`]
          if (typeof opcao !== 'string' || opcao.trim() === '') return false
        }
        return true
      }
      const opcao = votosSelecionados[item.id]
      return typeof opcao === 'string' && opcao.trim() !== ''
    })

  // 3. Confirmar e Registrar Cédula na Urna Criptográfica
  const handleConfirmarVotoFinal = async () => {
    if (!deliberacao || !tokenVoto) return
    if (!todosVotados) {
      toast({
        title: 'Cédula incompleta',
        description:
          'Selecione a opção de voto (Favorável, Contrário, Abstenção ou candidato) em todos os itens antes de confirmar.',
        variant: 'destructive',
      })
      return
    }
    if (!isOnline) {
      toast({
        title: 'Modo Offline',
        description: 'Não é possível registrar votos enquanto estiver desconectado.',
        variant: 'destructive',
      })
      return
    }

    if (exigeDeclaracaoRepresentante && !declaracaoRepresentanteLegal) {
      toast({
        title: 'Declaração Obrigatória',
        description:
          'Inquilinos devem confirmar a declaração de representante legal do proprietário antes de confirmar o voto.',
        variant: 'destructive',
      })
      return
    }

    setEnviandoVoto(true)
    try {
      // Uma CÉDULA POR CARGO no item de eleição: cada escolha vira um voto no
      // lote, com opção `candidato:eleicao_<cargoSlug>-<índice>` (o hook grava
      // uma cédula separada e valida 1 escolha por cargo). Itens regulares
      // continuam 1 voto = 1 cédula. Item informativo NÃO entra no lote.
      const listaVotos: {
        itemId: string
        opcao: string
        declaracaoRepresentanteLegal?: boolean
      }[] = []
      for (const item of itensDeliberativos) {
        if (item.tipo_eleicao === 'eleicao') {
          const grupos = agruparCandidatosPorCargo(
            normalizarCandidatosEleicao(item.candidatos_eleicao),
          )
          for (const [cargo, idxs] of grupos.entries()) {
            const opcao = votosSelecionados[`${item.id}::${cargo}`]
            if (typeof opcao === 'string' && opcao.trim() !== '') {
              listaVotos.push({
                itemId: item.id,
                opcao,
                declaracaoRepresentanteLegal: exigeDeclaracaoRepresentante ? true : undefined,
              })
            }
          }
        } else {
          const opcao = votosSelecionados[item.id]
          if (typeof opcao === 'string' && opcao.trim() !== '') {
            listaVotos.push({
              itemId: item.id,
              opcao,
              declaracaoRepresentanteLegal: exigeDeclaracaoRepresentante ? true : undefined,
            })
          }
        }
      }

      const emModoAlteracao = modoAlteracao

      const resp = await (emModoAlteracao
        ? api.alterarVoto({
            deliberacaoId: deliberacao.id,
            votos: listaVotos,
            dispositivoId: navigator.userAgent,
            declaracaoRepresentanteLegal: exigeDeclaracaoRepresentante ? true : undefined,
          })
        : api.registrarVoto({
            tokenVoto: tokenVoto,
            deliberacaoId: deliberacao.id,
            votos: listaVotos,
            dispositivoId: navigator.userAgent,
            declaracaoRepresentanteLegal: exigeDeclaracaoRepresentante ? true : undefined,
          }))

      if (emModoAlteracao) {
        limparSessaoAlterarVoto()
        setModoAlteracao(false)
      }

      setResultadoRecibo({
        reciboCodigo: resp.reciboCodigo,
        hashAbreviado: resp.hashAbreviado,
        dataHora: resp.dataHora,
      })
      setDialogConfirmacaoAberto(false)
      setJaVotou(true)
      setPasso('concluido')

      // RECURSO 2: Tocar o som da urna estilo TSE (ou áudio customizado configurado no condomínio) APÓS confirmação real e bem-sucedida do backend
      try {
        await urnaAudio.tocarAudioCustomizadoOuSintetizado(somVotoUrl)
      } catch (audioErr) {
        // silencioso
      }

      toast({
        title: emModoAlteracao ? 'Voto alterado na urna' : 'Voto registrado na urna',
        description: emModoAlteracao
          ? 'Seu voto anterior foi anulado e o novo voto foi computado com sucesso.'
          : 'Seu voto foi criptografado e computado com sucesso.',
      })

      if (emModoAlteracao) {
        // Vai direto ao Recibo do NOVO voto (o hook devolve recibo novo; o
        // antigo passa a constar como anulado na tela de recibo).
        navigate('/recibo')
        return
      }
    } catch (err: any) {
      console.error('Erro ao registrar cédulas:', err)

      // RECURSO 2: Som de erro distinto (grave) quando a confirmação falhar
      try {
        urnaAudio.tocarSomErro()
      } catch {
        // silencioso
      }

      const status409 =
        err?.status === 409 ||
        err?.response?.status === 409 ||
        (getErrorMessage(err) || '').toLowerCase().includes('não está em votação')

      const mensagemErro =
        getErrorMessage(err) || err?.message || 'Não foi possível gravar o voto na urna.'

      if (status409 && modoAlteracao) {
        // A assembleia saiu de EM_VOTACAO enquanto a cabine estava aberta:
        // não há nada a alterar — limpa a sessão e fica na cabine (sem
        // redirecionar para recibo, que não existiria para este novo voto).
        limparSessaoAlterarVoto()
        setModoAlteracao(false)
        toast({
          title: 'Votação encerrada',
          description: 'A votação já foi encerrada — não é possível alterar o voto agora.',
          variant: 'destructive',
        })
      } else {
        toast({
          title: 'Falha no Registro',
          description: mensagemErro,
          variant: 'destructive',
        })
      }
    } finally {
      setEnviandoVoto(false)
    }
  }

  // Gestor (admin/mesa) sem unidade vinculada: sem unidade fantasma — a urna
  // só opera sobre uma unidade real credenciada.
  if (!unidadeSelecionada) {
    return <AvisoSemUnidadeVinculada modulo="Votação" />
  }

  // Casos impeditivos de votação — em modo ALTERAÇÃO o voto anterior não
  // impede: a cabine segue o fluxo 2FA normal e a submissão usa a rota de alteração.
  if (jaVotou && passo !== 'concluido' && !modoAlteracao) {
    return (
      <div className="max-w-2xl mx-auto py-8 space-y-6">
        {/* Com várias assembleias abertas, permite escolher outra mesmo com voto já computado nesta */}
        {deliberacoesAbertas.length > 1 && (
          <SeletorDeliberacao
            delibs={deliberacoesAbertas}
            selecionadaId={deliberacao?.id ?? null}
            onSelecionar={trocarDeliberacao}
          />
        )}
        <Card className="border-emerald-200 bg-emerald-50/40 text-center p-6 shadow-sm">
          <div className="mx-auto mb-3 flex h-16 w-16 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
            <CheckCircle2 className="h-10 w-10" />
          </div>
          <CardTitle className="text-xl font-bold text-slate-900">Voto Já Computado</CardTitle>
          <CardDescription className="text-sm text-slate-600 mt-2 max-w-md mx-auto">
            A unidade{' '}
            <strong>
              {formatarIdentificadorUnidade(
                unidadeSelecionada?.identificador,
                unidadeSelecionada?.tipo_unidade,
                rotuloUnidade,
              )}
            </strong>{' '}
            já registrou seu voto nesta deliberação.
          </CardDescription>
          {/* Explicação de segurança: no mobile fica recolhida sob toque
             (DetalhesMobile); no desktop aparece direto, como antes. */}
          <DetalhesMobile
            resumo="Por que o voto é irretratável?"
            className="max-w-md mx-auto mt-2 w-full"
          >
            <p className="text-sm text-slate-600 max-w-md mx-auto">
              Por segurança e integridade eleitoral (1 Unidade = 1 Voto), o voto é irretratável.
            </p>
          </DetalhesMobile>
          <div className="mt-6 flex justify-center gap-3">
            <Button
              className="bg-emerald-700 hover:bg-emerald-800 text-white"
              onClick={() => navigate('/recibo')}
            >
              Visualizar Comprovante Oficial
            </Button>
            <Button variant="outline" onClick={() => navigate('/')}>
              Voltar ao Início
            </Button>
          </div>
        </Card>
      </div>
    )
  }

  if (isPresencial) {
    return (
      <div className="max-w-2xl mx-auto py-8 space-y-6">
        {/* Com várias assembleias abertas, permite escolher outra cujo canal online não está bloqueado */}
        {deliberacoesAbertas.length > 1 && (
          <SeletorDeliberacao
            delibs={deliberacoesAbertas}
            selecionadaId={deliberacao?.id ?? null}
            onSelecionar={trocarDeliberacao}
          />
        )}
        <Card className="border-amber-200 bg-amber-50/40 text-center p-6 shadow-sm">
          <div className="mx-auto mb-3 flex h-16 w-16 items-center justify-center rounded-full bg-amber-100 text-amber-700">
            <ShieldAlert className="h-10 w-10" />
          </div>
          <CardTitle className="text-xl font-bold text-slate-900">Canal Online Bloqueado</CardTitle>
          <CardDescription className="text-sm text-slate-600 mt-2 max-w-md mx-auto">
            Foi registrada a presença física do representante do{' '}
            <strong>
              {formatarIdentificadorUnidade(
                unidadeSelecionada?.identificador,
                unidadeSelecionada?.tipo_unidade,
                rotuloUnidade,
              )}
            </strong>{' '}
            no plenário da assembleia.
          </CardDescription>
          {/* Explicação de prevalência: recolhível no mobile, direta no desktop. */}
          <DetalhesMobile
            resumo="Por que o canal online está bloqueado?"
            className="max-w-md mx-auto mt-2 w-full"
          >
            <p className="text-sm text-slate-600 max-w-md mx-auto">
              O voto presencial tem prevalência e impede a emissão de cédula eletrônica remota.
            </p>
          </DetalhesMobile>
          <div className="mt-6 flex justify-center">
            <Button variant="outline" onClick={() => navigate('/')}>
              Voltar para Minha Situação
            </Button>
          </div>
        </Card>
      </div>
    )
  }

  if (deliberacao && deliberacao.status !== 'EM_VOTACAO') {
    return (
      <div className="max-w-2xl mx-auto py-8">
        <Card className="border-slate-200 text-center p-6 shadow-sm">
          <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-slate-100 text-slate-600">
            <Lock className="h-7 w-7" />
          </div>
          <CardTitle className="text-xl font-bold text-slate-900">
            Votação Não Iniciada ou Encerrada
          </CardTitle>
          <CardDescription className="text-sm text-slate-600 mt-2 max-w-md mx-auto">
            A deliberação <strong>{deliberacao.titulo}</strong> encontra-se no estado{' '}
            <span className="font-semibold text-cyan-800">{deliberacao.status}</span>. A cabine de
            votação só fica aberta durante o status <strong>EM_VOTACAO</strong>.
          </CardDescription>
          <div className="mt-6 flex justify-center">
            <Button variant="outline" onClick={() => navigate('/')}>
              Voltar ao Início
            </Button>
          </div>
        </Card>
      </div>
    )
  }

  if (credenciamento && credenciamento.status !== 'aprovado') {
    return (
      <div className="max-w-2xl mx-auto py-8">
        <Card className="border-amber-200 bg-amber-50 text-center p-6 shadow-sm">
          <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-amber-100 text-amber-700">
            <AlertTriangle className="h-7 w-7" />
          </div>
          <CardTitle className="text-xl font-bold text-slate-900">
            Credenciamento Pendente
          </CardTitle>
          <CardDescription className="text-sm text-slate-600 mt-2 max-w-md mx-auto">
            Para votar, é necessário ter o credenciamento de titularidade ou procuração aprovado
            pela Mesa Diretora.
          </CardDescription>
          <div className="mt-6 flex justify-center gap-3">
            <Button
              className="bg-cyan-700 hover:bg-cyan-800"
              onClick={() => navigate('/credenciamento')}
            >
              Regularizar Credenciamento
            </Button>
            <Button variant="outline" onClick={() => navigate('/')}>
              Voltar
            </Button>
          </div>
        </Card>
      </div>
    )
  }

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      {/* Seletor entre assembleias simultâneas EM_VOTACAO (some com 1 só) */}
      <SeletorDeliberacao
        delibs={deliberacoesAbertas}
        selecionadaId={deliberacao?.id ?? null}
        onSelecionar={trocarDeliberacao}
      />

      {/* Indicador de Passos — no mobile, rótulos curtos e conectores finos
          (desktop inalterado) */}
      <div className="flex items-center justify-between px-2 py-2.5 sm:py-3 bg-white rounded-lg border border-slate-200 shadow-xs text-xs">
        <div
          className={`flex items-center gap-1.5 ${passo === '2fa_cpf' ? 'font-bold text-cyan-700' : 'text-slate-500'}`}
        >
          <span className="h-5 w-5 rounded-full flex items-center justify-center bg-cyan-100 text-cyan-800 text-[11px]">
            1
          </span>
          <span className="hidden sm:inline">Confirmação CPF</span>
          <span className="sm:hidden">CPF</span>
        </div>
        <div className="h-px w-3 sm:w-8 bg-slate-200" aria-hidden="true" />
        <div
          className={`flex items-center gap-1.5 ${passo === '2fa_otp' ? 'font-bold text-cyan-700' : 'text-slate-500'}`}
        >
          <span className="h-5 w-5 rounded-full flex items-center justify-center bg-cyan-100 text-cyan-800 text-[11px]">
            2
          </span>
          <span className="hidden sm:inline">Código 2FA</span>
          <span className="sm:hidden">2FA</span>
        </div>
        <div className="h-px w-3 sm:w-8 bg-slate-200" aria-hidden="true" />
        <div
          className={`flex items-center gap-1.5 ${passo === 'cabine' || passo === 'revisao' ? 'font-bold text-cyan-700' : 'text-slate-500'}`}
        >
          <span className="h-5 w-5 rounded-full flex items-center justify-center bg-cyan-100 text-cyan-800 text-[11px]">
            3
          </span>
          <span className="hidden sm:inline">Cédula de Votação</span>
          <span className="sm:hidden">Cédula</span>
        </div>
        <div className="h-px w-3 sm:w-8 bg-slate-200" aria-hidden="true" />
        <div
          className={`flex items-center gap-1.5 ${passo === 'concluido' ? 'font-bold text-emerald-700' : 'text-slate-500'}`}
        >
          <span className="h-5 w-5 rounded-full flex items-center justify-center bg-emerald-100 text-emerald-800 text-[11px]">
            4
          </span>
          <span className="hidden sm:inline">Recibo Criptográfico</span>
          <span className="sm:hidden">Recibo</span>
        </div>
      </div>

      {/* ================= PASSO 1: CONFIRMAÇÃO DO CPF ================= */}
      {passo === '2fa_cpf' && (
        <Card className="border-slate-200 shadow-sm">
          <CardHeader className="text-center pb-2">
            <div className="mx-auto mb-2 flex h-12 w-12 items-center justify-center rounded-xl bg-cyan-100 text-cyan-700">
              <ShieldCheck className="h-6 w-6" />
            </div>
            <CardTitle className="text-lg font-bold text-slate-900">
              Passo 1: Autenticação de Titularidade (Fator Conhecimento)
            </CardTitle>
            <CardDescription className="text-xs text-slate-500">
              Confirme seu CPF vinculado à unidade{' '}
              <strong>
                {formatarIdentificadorUnidade(
                  unidadeSelecionada?.identificador,
                  unidadeSelecionada?.tipo_unidade,
                  rotuloUnidade,
                )}
              </strong>{' '}
              para solicitar o código temporário de votação.
            </CardDescription>
          </CardHeader>
          <form onSubmit={handleSolicitarOtp}>
            <CardContent className="space-y-4 pt-3">
              <div className="space-y-1.5">
                <Label htmlFor="cpf" className="text-xs font-semibold text-slate-700">
                  CPF do Condômino Credenciado
                </Label>
                <Input
                  id="cpf"
                  required
                  maxLength={14}
                  placeholder="000.000.000-00"
                  value={cpf}
                  onChange={(e) => {
                    const formatado = formatarCpf(e.target.value)
                    setCpf(formatado)
                    if (cpfErro) {
                      const raw = formatado.replace(/\D/g, '')
                      if (raw.length === 11 && validarCpf(formatado)) {
                        setCpfErro(null)
                      }
                    }
                  }}
                  onBlur={() => {
                    const raw = cpf.replace(/\D/g, '')
                    if (!raw) {
                      setCpfErro('CPF é obrigatório para confirmar titularidade.')
                    } else if (raw.length !== 11 || !validarCpf(cpf)) {
                      setCpfErro(MSG_CPF_INVALIDO)
                    } else {
                      setCpfErro(null)
                    }
                  }}
                  className={`h-11 font-mono text-sm ${
                    cpfErro ? 'border-red-500 focus-visible:ring-red-500' : ''
                  }`}
                />
                {cpfErro && <p className="text-[11px] font-medium text-red-600">{cpfErro}</p>}
              </div>

              <div className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600 border border-slate-200 space-y-1">
                <p>
                  <strong>Unidade:</strong>{' '}
                  {formatarUnidadeComBloco(unidadeSelecionada, rotuloUnidade)}
                </p>
                <p>
                  <strong>Deliberação:</strong> {deliberacao?.titulo}
                </p>
                <p className="text-[11px] text-slate-500">
                  Um código OTP de uso único será gerado e vinculado a esta sessão de voto.
                </p>
              </div>
            </CardContent>
            <CardFooter className="flex justify-between border-t border-slate-100 pt-3">
              <Button type="button" variant="outline" size="sm" onClick={() => navigate('/')}>
                Cancelar
              </Button>
              <Button
                type="submit"
                disabled={carregando || !isOnline}
                className="bg-cyan-700 hover:bg-cyan-800 text-white font-semibold"
              >
                {carregando ? 'Validando...' : 'Enviar Código 2FA'}
                <ArrowRight className="ml-1.5 h-4 w-4" />
              </Button>
            </CardFooter>
          </form>
        </Card>
      )}

      {/* ================= PASSO 2: CÓDIGO OTP ================= */}
      {passo === '2fa_otp' && (
        <Card className="border-slate-200 shadow-sm">
          <CardHeader className="text-center pb-2">
            <div className="mx-auto mb-2 flex h-12 w-12 items-center justify-center rounded-xl bg-cyan-100 text-cyan-700">
              <KeyRound className="h-6 w-6" />
            </div>
            <CardTitle className="text-lg font-bold text-slate-900">
              Passo 2: Verificação em Dois Fatores (Fator Posse)
            </CardTitle>
            <CardDescription className="text-xs text-slate-500">
              {emailMascara
                ? 'Digite o código de 6 dígitos enviado para o e-mail '
                : 'Digite o código de 6 dígitos gerado para homologação da mesa (unidade sem e-mail cadastrado):'}
              {emailMascara && <strong>{emailMascara}</strong>}
            </CardDescription>
          </CardHeader>

          <form onSubmit={handleValidarOtp}>
            <CardContent className="space-y-4 pt-3">
              {bloqueadoProgressivo && (
                <Alert variant="destructive" className="border-red-300 bg-red-50 text-red-950">
                  <ShieldAlert className="h-4 w-4 text-red-600" />
                  <AlertTitle className="text-xs font-bold">Bloqueio Temporário Ativado</AlertTitle>
                  <AlertDescription className="text-xs">
                    Limite de 3 tentativas excedido. Para segurança do condomínio, a unidade está
                    bloqueada por 10 minutos.
                  </AlertDescription>
                </Alert>
              )}

              <div className="space-y-1.5 text-center">
                <Label htmlFor="otp" className="text-xs font-semibold text-slate-700 block">
                  Código de 6 Dígitos
                </Label>
                <Input
                  id="otp"
                  required
                  maxLength={6}
                  placeholder="000000"
                  value={otpCodigo}
                  disabled={bloqueadoProgressivo}
                  onChange={(e) => setOtpCodigo(e.target.value.replace(/\D/g, ''))}
                  className="h-12 text-center text-2xl font-mono tracking-widest max-w-[200px] mx-auto border-cyan-400 focus-visible:ring-cyan-600"
                />
              </div>

              {/* Banner de FALLBACK: apenas quando a unidade não tem e-mail algum.
                  Com e-mail, o código chega por notificação transacional (tipo otp_codigo). */}
              {devOtpCode && (
                <div className="p-2.5 rounded-md bg-amber-50 border border-amber-300 text-amber-900 text-xs text-center">
                  <span className="font-semibold">
                    Unidade sem e-mail cadastrado — código para homologação da mesa:
                  </span>
                  <div className="font-mono text-sm font-extrabold text-amber-950 mt-0.5">
                    Código OTP: {devOtpCode}
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between text-xs text-slate-500 px-2">
                <span>
                  Tentativas restantes: <strong>{tentativasRestantes}</strong> de 3
                </span>
                <span>
                  Expira em:{' '}
                  <strong>
                    {Math.floor(segundosRestantes / 60)}:
                    {(segundosRestantes % 60).toString().padStart(2, '0')}
                  </strong>
                </span>
              </div>
            </CardContent>

            <CardFooter className="flex justify-between border-t border-slate-100 pt-3">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setPasso('2fa_cpf')}
                className="text-xs text-slate-600"
              >
                <RotateCcw className="mr-1 h-3.5 w-3.5" /> Voltar
              </Button>
              <Button
                type="submit"
                disabled={carregando || bloqueadoProgressivo || otpCodigo.length !== 6}
                className="bg-cyan-700 hover:bg-cyan-800 text-white font-semibold"
              >
                {carregando ? 'Validando...' : 'Liberar Cabine de Voto'}
                <ArrowRight className="ml-1.5 h-4 w-4" />
              </Button>
            </CardFooter>
          </form>
        </Card>
      )}

      {/* ================= PASSO 3: CABINE DE VOTAÇÃO ================= */}
      {passo === 'cabine' && deliberacao && (
        <div className="space-y-6">
          {/* MODO ALTERAÇÃO: aviso claro no topo da cabine */}
          {modoAlteracao && (
            <Alert className="border-amber-300 bg-amber-50 text-amber-950">
              <ShieldAlert className="h-4 w-4 text-amber-600" />
              <AlertTitle className="text-sm font-bold">Você está alterando seu voto</AlertTitle>
              <AlertDescription className="text-xs">
                Seu voto anterior será anulado e substituído pelo novo. Ao confirmar, um novo recibo
                será emitido e o anterior ficará registrado como anulado.
              </AlertDescription>
            </Alert>
          )}

          {/* Cabeçalho da Deliberação */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
            <div className="flex items-center justify-between gap-2 mb-2">
              <Badge className="bg-emerald-600 text-white text-xs uppercase font-bold tracking-wider shrink-0 text-center leading-normal">
                Cabine de Voto Ativa
              </Badge>

              {/* Toggle de Preferência de Som Urna TSE */}
              <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 px-3 py-1 rounded-full text-xs">
                {somUrnaAtivo ? (
                  <Volume2 className="h-3.5 w-3.5 text-cyan-700" />
                ) : (
                  <VolumeX className="h-3.5 w-3.5 text-slate-400" />
                )}
                <span className="text-[11px] font-medium text-slate-700">Som de Urna TSE</span>
                <Switch
                  checked={somUrnaAtivo}
                  onCheckedChange={(val) => {
                    setSomUrnaAtivo(val)
                    urnaAudio.setSomAtivado(val)
                  }}
                  className="scale-75"
                />
              </div>

              <span className="text-xs text-slate-500 hidden sm:inline">
                Tipo de Cédula: <strong>{deliberacao.tipo_cedula.toUpperCase()}</strong>
              </span>
            </div>
            <h3 className="text-lg font-bold text-slate-900">{deliberacao.titulo}</h3>
            {deliberacao.descricao && (
              <p className="text-xs text-slate-600 mt-1">{deliberacao.descricao}</p>
            )}
            <div className="mt-3 flex flex-wrap gap-4 text-[11px] text-slate-500 pt-2 border-t border-slate-100">
              <span>
                <strong>Quórum de Instalação:</strong> {deliberacao.quorum_instalacao || 27}{' '}
                unidades
              </span>
              <span>
                <strong>Regra de Deliberação:</strong>{' '}
                {deliberacao.quorum_materia || 'Maioria Simples'}
              </span>
              <span>
                <strong>Unidade Votante:</strong>{' '}
                {formatarUnidadeComBloco(unidadeSelecionada, rotuloUnidade)}
              </span>
            </div>
          </div>

          {/* Itens da Pauta */}
          <div className="space-y-4">
            <h4 className="text-sm font-bold uppercase tracking-wider text-slate-700">
              Itens da Pauta em Votação ({itensDeliberativos.length})
            </h4>

            {itensInformativos.map((item) => (
              <Card key={item.id} className="border-dashed border-slate-300 bg-slate-50/60">
                <CardHeader className="pb-1">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-slate-500 bg-slate-100 px-2 py-0.5 rounded">
                      Item {item.ordem}
                    </span>
                    <Badge
                      variant="outline"
                      className="text-[10px] text-slate-600 border-slate-300 bg-white"
                    >
                      Informativo (não deliberativo)
                    </Badge>
                  </div>
                  <CardTitle className="text-base font-bold text-slate-700 mt-1">
                    {item.titulo}
                  </CardTitle>
                  {item.texto && (
                    <CardDescription className="text-xs text-slate-500 mt-1">
                      {item.texto}
                    </CardDescription>
                  )}
                </CardHeader>
                <CardContent className="pt-0">
                  <p className="text-[11px] text-slate-500 italic">
                    Item informativo — não recebe voto e não entra na apuração.
                  </p>
                </CardContent>
              </Card>
            ))}

            {itensDeliberativos.map((item) => {
              const votoAtual = votosSelecionados[item.id]

              return (
                <Card
                  key={item.id}
                  className={`border transition-all ${
                    votoAtual ? 'border-cyan-300 shadow-xs' : 'border-slate-200'
                  }`}
                >
                  <CardHeader className="pb-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-cyan-800 bg-cyan-50 px-2 py-0.5 rounded">
                          Item {item.ordem}
                        </span>
                        {item.regra_locatario === 'somente_proprietario' && (
                          <Badge
                            variant="outline"
                            className="text-[10px] text-amber-700 border-amber-300 bg-amber-50"
                          >
                            Somente Proprietário
                          </Badge>
                        )}
                        {item.regra_locatario === 'morador_substitui_ausente' && (
                          <Badge
                            variant="outline"
                            className="text-[10px] text-blue-700 border-blue-300 bg-blue-50"
                          >
                            Morador substitui ausente
                          </Badge>
                        )}
                        {item.regra_locatario === 'morador_vota_sempre' && (
                          <Badge
                            variant="outline"
                            className="text-[10px] text-purple-700 border-purple-300 bg-purple-50"
                          >
                            Despesas correntes (Morador vota)
                          </Badge>
                        )}
                      </div>
                      {item.quorum_aplicavel && (
                        <span className="text-[11px] text-slate-500">
                          Quórum exigido: <strong>{item.quorum_aplicavel}</strong>
                        </span>
                      )}
                    </div>
                    <CardTitle className="text-base font-bold text-slate-900 mt-1">
                      {item.titulo}
                    </CardTitle>
                    {item.texto && (
                      <CardDescription className="text-xs text-slate-600 mt-1">
                        {item.texto}
                      </CardDescription>
                    )}
                  </CardHeader>

                  <CardContent className="pt-2">
                    {item.tipo_eleicao === 'eleicao' &&
                    normalizarCandidatosEleicao(item.candidatos_eleicao).length > 0 ? (
                      // Eleição por cargo: um grupo (uma escolha) POR CARGO.
                      // Cada escolha grava UMA CÉDULA com opção
                      // `candidato:eleicao_<cargoSlug>-<índice>` (cédula por cargo).
                      <div className="space-y-4">
                        {[
                          ...agruparCandidatosPorCargo(
                            normalizarCandidatosEleicao(item.candidatos_eleicao),
                          ).entries(),
                        ].map(([cargo, idxs]) => {
                          const chave = `${item.id}::${cargo}`
                          const opcaoCargo = votosSelecionados[chave]
                          const cargoSlug =
                            cargo
                              .trim()
                              .toLowerCase()
                              .replace(/[^a-z0-9]+/g, '_')
                              .replace(/^_+|_+$/g, '') || 'sem_cargo'
                          return (
                            <div key={`${item.id}-cargo-${cargoSlug}`} className="space-y-2">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-bold uppercase tracking-wider text-violet-800 bg-violet-50 border border-violet-200 px-2 py-1 rounded">
                                  {cargo}
                                </span>
                                {opcaoCargo && (
                                  <Badge className="bg-violet-600 text-white text-[10px]">
                                    1 escolha registrada
                                  </Badge>
                                )}
                              </div>
                              <div
                                role="radiogroup"
                                aria-label={`Candidatos ao cargo ${cargo} no item ${item.ordem}`}
                                className="grid grid-cols-1 sm:grid-cols-2 gap-2.5"
                              >
                                {idxs.map((idx) => {
                                  const candidato = normalizarCandidatosEleicao(
                                    item.candidatos_eleicao,
                                  )[idx]
                                  const opcaoEleicao =
                                    `candidato:eleicao_${cargoSlug}-${idx}` as OpcaoVoto
                                  const selecionado = opcaoCargo === opcaoEleicao
                                  return (
                                    <button
                                      key={`${item.id}-cargo-${cargoSlug}-candidato-${idx}`}
                                      type="button"
                                      role="radio"
                                      aria-checked={selecionado}
                                      onClick={() => selecionarOpcao(chave, opcaoEleicao)}
                                      className={`p-3 rounded-lg border text-left transition-all flex items-center justify-between gap-2 ${
                                        selecionado
                                          ? 'bg-violet-600 text-white border-violet-700 shadow-sm font-bold'
                                          : 'bg-white text-slate-700 border-slate-200 hover:bg-violet-50 hover:border-violet-300'
                                      }`}
                                    >
                                      <span className="text-sm">
                                        {candidato?.nome || 'Candidato'}
                                      </span>
                                      {candidato?.vagas ? (
                                        <span
                                          className={`text-[10px] ${selecionado ? 'text-violet-100' : 'text-slate-400'}`}
                                        >
                                          {candidato.vagas} vaga{candidato.vagas > 1 ? 's' : ''}
                                        </span>
                                      ) : null}
                                      <span
                                        aria-hidden="true"
                                        className={`shrink-0 h-4 w-4 rounded-full border-2 flex items-center justify-center ${
                                          selecionado ? 'border-white' : 'border-slate-300'
                                        }`}
                                      >
                                        {selecionado && (
                                          <span className="h-2 w-2 rounded-full bg-white" />
                                        )}
                                      </span>
                                    </button>
                                  )
                                })}
                              </div>
                            </div>
                          )
                        })}
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        {/* Opção Favorável */}
                        <button
                          type="button"
                          onClick={() => selecionarOpcao(item.id, 'favoravel')}
                          className={`p-3 rounded-lg border text-center transition-all flex flex-col items-center justify-center gap-1 ${
                            votoAtual === 'favoravel'
                              ? 'bg-emerald-600 text-white border-emerald-700 shadow-sm font-bold'
                              : 'bg-white text-slate-700 border-slate-200 hover:bg-emerald-50 hover:border-emerald-300'
                          }`}
                        >
                          <span className="text-sm">Favorável (Sim)</span>
                          <span
                            className={`text-[10px] ${votoAtual === 'favoravel' ? 'text-emerald-100' : 'text-slate-400'}`}
                          >
                            Aprova a matéria
                          </span>
                        </button>

                        {/* Opção Contrário */}
                        <button
                          type="button"
                          onClick={() => selecionarOpcao(item.id, 'contrario')}
                          className={`p-3 rounded-lg border text-center transition-all flex flex-col items-center justify-center gap-1 ${
                            votoAtual === 'contrario'
                              ? 'bg-red-600 text-white border-red-700 shadow-sm font-bold'
                              : 'bg-white text-slate-700 border-slate-200 hover:bg-red-50 hover:border-red-300'
                          }`}
                        >
                          <span className="text-sm">Contrário (Não)</span>
                          <span
                            className={`text-[10px] ${votoAtual === 'contrario' ? 'text-red-100' : 'text-slate-400'}`}
                          >
                            Rejeita a matéria
                          </span>
                        </button>

                        {/* Opção Abstenção */}
                        <button
                          type="button"
                          onClick={() => selecionarOpcao(item.id, 'abstencao')}
                          className={`p-3 rounded-lg border text-center transition-all flex flex-col items-center justify-center gap-1 ${
                            votoAtual === 'abstencao'
                              ? 'bg-amber-600 text-white border-amber-700 shadow-sm font-bold'
                              : 'bg-white text-slate-700 border-slate-200 hover:bg-amber-50 hover:border-amber-300'
                          }`}
                        >
                          <span className="text-sm">Abstenção</span>
                          <span
                            className={`text-[10px] ${votoAtual === 'abstencao' ? 'text-amber-100' : 'text-slate-400'}`}
                          >
                            Não opinar
                          </span>
                        </button>
                      </div>
                    )}
                  </CardContent>
                </Card>
              )
            })}
          </div>

          {/* Declaração Regimental de Representante Legal (Obrigatório para Inquilinos em Pauta de Proprietários) */}
          {exigeDeclaracaoRepresentante && (
            <Card className="border-amber-300 bg-amber-50/70 p-4 shadow-xs">
              <div className="flex items-start gap-3">
                <Checkbox
                  id="declaracao-representante-cabine"
                  checked={declaracaoRepresentanteLegal}
                  onCheckedChange={(checked) => setDeclaracaoRepresentanteLegal(Boolean(checked))}
                  className="mt-1 data-[state=checked]:bg-amber-600 data-[state=checked]:border-amber-600 border-amber-400"
                />
                <div className="space-y-1 text-xs">
                  <Label
                    htmlFor="declaracao-representante-cabine"
                    className="font-bold text-amber-950 cursor-pointer block leading-snug"
                  >
                    Declaração Regimental de Representação Legal (Obrigatória)
                  </Label>
                  <p className="text-amber-900 leading-relaxed">
                    Declaro, sob as penas da lei e do Regimento Interno do {nomeCondominio}, que
                    atuo na presente deliberação devidamente investido como representante legal do
                    proprietário desta unidade para a votação de matérias restritas a proprietários.
                  </p>
                  {!declaracaoRepresentanteLegal && (
                    <p className="text-[11px] font-semibold text-amber-800 flex items-center gap-1 pt-1">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                      Marque esta declaração para liberar a revisão e confirmação do voto.
                    </p>
                  )}
                </div>
              </div>
            </Card>
          )}

          {/* Aviso de Sigilo & Irretratabilidade */}
          <Alert className="border-cyan-200 bg-cyan-50/70 text-cyan-950">
            <Lock className="h-4 w-4 text-cyan-700" />
            <AlertTitle className="text-xs font-bold">
              Sigilo e Irretratabilidade Eleitoral
            </AlertTitle>
            <AlertDescription className="text-xs mt-0.5">
              Após confirmar o envio, o voto será gravado atomicamente na urna criptográfica SHA-256
              e não poderá ser alterado nem cancelado. Condôminos não têm acesso a resultados
              parciais antes da publicação oficial.
            </AlertDescription>
          </Alert>

          {/* Botão de Revisão */}
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 pt-2">
            <span className="text-xs text-slate-500">
              {!todosVotados
                ? `Selecione a opção de voto para todos os ${itensDeliberativos.length} itens.`
                : exigeDeclaracaoRepresentante && !declaracaoRepresentanteLegal
                  ? 'Assinale a declaração de representante legal acima para prosseguir.'
                  : 'Todos os itens assinalados. Pronto para revisar e confirmar.'}
            </span>

            <Button
              size="lg"
              disabled={
                !todosVotados || (exigeDeclaracaoRepresentante && !declaracaoRepresentanteLegal)
              }
              onClick={() => setDialogConfirmacaoAberto(true)}
              className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold shadow-md w-full sm:w-auto"
            >
              <Vote className="mr-2 h-5 w-5" /> Revisar e Confirmar Voto
            </Button>
          </div>
        </div>
      )}

      {/* ================= MODAL DE DUPLA CHECAGEM / REVISÃO ================= */}
      <Dialog open={dialogConfirmacaoAberto} onOpenChange={setDialogConfirmacaoAberto}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold text-slate-900 flex items-center gap-2">
              <Vote className="h-5 w-5 text-emerald-600" /> Dupla Checagem da Cédula Eleitoral
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-600">
              Confira com atenção suas opções antes da gravação definitiva na urna criptográfica.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-2 max-h-72 overflow-y-auto">
            {itensDeliberativos.map((item) => {
              if (item.tipo_eleicao === 'eleicao') {
                const grupos = agruparCandidatosPorCargo(
                  normalizarCandidatosEleicao(item.candidatos_eleicao),
                )
                return (
                  <div key={item.id} className="space-y-1.5">
                    {[...grupos.entries()].map(([cargo, idxs]) => {
                      const opcao = votosSelecionados[`${item.id}::${cargo}`]
                      return (
                        <div
                          key={`${item.id}-${cargo}`}
                          className="p-2.5 rounded-lg border border-slate-200 bg-slate-50 flex items-center justify-between text-xs"
                        >
                          <div className="max-w-[280px]">
                            <span className="font-semibold text-slate-900 block truncate">
                              {item.titulo}
                            </span>
                            <span className="text-[10px] text-slate-500">
                              Item {item.ordem} • {cargo}
                            </span>
                          </div>
                          <Badge className="shrink-0 bg-violet-600 text-white text-center">
                            {rotuloOpcao(item, opcao)}
                          </Badge>
                        </div>
                      )
                    })}
                  </div>
                )
              }
              const opcao = votosSelecionados[item.id]
              return (
                <div
                  key={item.id}
                  className="p-2.5 rounded-lg border border-slate-200 bg-slate-50 flex items-center justify-between text-xs"
                >
                  <div className="max-w-[280px]">
                    <span className="font-semibold text-slate-900 block truncate">
                      {item.titulo}
                    </span>
                    <span className="text-[10px] text-slate-500">Item {item.ordem}</span>
                  </div>
                  <Badge
                    className={`shrink-0 text-center leading-normal uppercase ${
                      opcao === 'favoravel'
                        ? 'bg-emerald-600 text-white'
                        : opcao === 'contrario'
                          ? 'bg-red-600 text-white'
                          : opcao === 'abstencao'
                            ? 'bg-amber-600 text-white'
                            : 'bg-violet-600 text-white'
                    }`}
                  >
                    {opcao?.startsWith('candidato:')
                      ? normalizarCandidatosEleicao(item.candidatos_eleicao)[
                          Number(opcao.split(':')[1])
                        ]?.nome || 'Candidato'
                      : opcao}
                  </Badge>
                </div>
              )
            })}
          </div>

          {exigeDeclaracaoRepresentante && (
            <div className="p-3 rounded-lg bg-amber-50 border border-amber-300 text-amber-950 text-xs space-y-2">
              <div className="flex items-start gap-2.5">
                <Checkbox
                  id="declaracao-representante-modal"
                  checked={declaracaoRepresentanteLegal}
                  onCheckedChange={(checked) => setDeclaracaoRepresentanteLegal(Boolean(checked))}
                  className="mt-0.5 data-[state=checked]:bg-amber-600 data-[state=checked]:border-amber-600 border-amber-400"
                />
                <Label
                  htmlFor="declaracao-representante-modal"
                  className="font-medium text-amber-950 cursor-pointer leading-relaxed text-xs block"
                >
                  <strong>Declaração regimental:</strong> Declaro que atuo como representante legal
                  do proprietário desta unidade para a votação de matérias restritas a
                  proprietários.
                </Label>
              </div>
              {!declaracaoRepresentanteLegal && (
                <p className="text-[11px] font-semibold text-amber-800 flex items-center gap-1 pl-6">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  Confirmação obrigatória para inquilinos em pauta de proprietários.
                </p>
              )}
            </div>
          )}

          <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-slate-800 text-xs">
            <strong>Atenção:</strong> Ao clicar em &ldquo;Gravar Voto Definitivo&rdquo;, seu token
            de voto será consumido e um recibo de conferência de 8 caracteres será gerado para sua
            guarda.
          </div>

          <DialogFooter className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={enviandoVoto}
              onClick={() => setDialogConfirmacaoAberto(false)}
            >
              Voltar e Alterar
            </Button>
            <Button
              size="sm"
              disabled={
                enviandoVoto ||
                !todosVotados ||
                (exigeDeclaracaoRepresentante && !declaracaoRepresentanteLegal)
              }
              onClick={handleConfirmarVotoFinal}
              className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
            >
              {enviandoVoto ? 'Gravando Cédulas...' : 'Gravar Voto Definitivo'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ================= PASSO 4: RECIBO CONCLUÍDO ================= */}
      {passo === 'concluido' && resultadoRecibo && (
        <Card className="border-emerald-300 bg-emerald-50/50 shadow-md text-center p-6">
          <div className="mx-auto mb-3 flex h-16 w-16 items-center justify-center rounded-2xl bg-emerald-600 text-white shadow-md">
            <CheckCircle2 className="h-10 w-10" />
          </div>
          <CardTitle className="text-xl font-bold text-slate-900">
            Voto Registrado com Sucesso!
          </CardTitle>
          <CardDescription className="text-xs text-slate-600 mt-1 max-w-md mx-auto">
            Sua cédula foi computada na urna digital e encadeada na cadeia SHA-256 da assembleia.
          </CardDescription>

          <div className="my-6 max-w-sm mx-auto p-4 rounded-xl bg-white border border-emerald-200 shadow-xs text-left space-y-2">
            <div className="text-center pb-2 border-b border-slate-100">
              <span className="text-[10px] uppercase font-bold text-slate-400 block tracking-wider">
                Código de Conferência do Voto
              </span>
              <span className="text-2xl font-mono font-extrabold text-emerald-700 tracking-wider">
                {resultadoRecibo.reciboCodigo}
              </span>
            </div>
            <div className="text-xs space-y-1 text-slate-600 pt-1">
              <p className="flex justify-between">
                <span>Unidade:</span>
                <strong className="text-slate-900">
                  {formatarUnidadeComBloco(unidadeSelecionada, rotuloUnidade)}
                </strong>
              </p>
              <p className="flex justify-between">
                <span>Data/Hora:</span>
                <strong className="text-slate-900">{resultadoRecibo.dataHora}</strong>
              </p>
              <p className="flex justify-between">
                <span>Hash da Urna (Abreviado):</span>
                <strong className="font-mono text-slate-900">
                  {resultadoRecibo.hashAbreviado}
                </strong>
              </p>
            </div>
          </div>

          <div className="flex justify-center gap-3">
            <Button
              className="bg-emerald-700 hover:bg-emerald-800 text-white font-semibold"
              onClick={() => navigate('/recibo')}
            >
              Ir para Comprovante Completo
            </Button>
            <Button variant="outline" onClick={() => navigate('/')}>
              Voltar ao Início
            </Button>
          </div>
        </Card>
      )}
    </div>
  )
}
export default VotacaoPage
