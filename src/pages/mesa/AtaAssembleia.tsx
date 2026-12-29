import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  api,
  type DeliberacaoRecord,
  type ItemPautaRecord,
  type AtaAssembleiaRecord,
  type FormatoAssinatura,
} from '@/lib/api'
import { useCondoConfig } from '@/context/CondoConfigContext'
import { useAuth } from '@/context/AuthContext'
import { formatarCpf } from '@/lib/cpf'
import {
  resolverNomeCabecalhoAta,
  resolverSubtituloCabecalhoAta,
  resolverSubtituloDocumentoAta,
  resolverTagCabecalhoAta,
} from '@/lib/cabecalhoAta'
import pb from '@/lib/pocketbase/client'
import { toast } from '@/hooks/use-toast'
import { imprimirOuBaixarPdfAta, type DadosAtaPdf } from '@/lib/pdfAta'
import { type TipoGeracaoPdf, ROTULO_IMPRESSAO_LIMPA } from '@/lib/impressaoLimpa'
import { gerarPdfAtaComHash, type ProvaAtaPdf } from '@/lib/pdf/gerarPdfAtaBytes'
import { getErrorMessage } from '@/lib/pocketbase/errors'
import type { ZapSignSignatarioUrl } from '@/lib/api'
import { BlocoAssinaturaCompacto } from '@/components/assinatura/BlocoAssinaturaCompacto'
import { ModalAssinaturaEletronica } from '@/components/assinatura/ModalAssinaturaEletronica'
import { RichTextEditor } from '@/components/editor/RichTextEditor'
import { SafeHtml } from '@/components/editor/SafeHtml'
import { sanitizeHtml } from '@/lib/sanitizeHtml'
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
import { Textarea } from '@/components/ui/textarea'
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  FileText,
  Sparkles,
  Loader2,
  Printer,
  Download,
  Send,
  Save,
  CheckCircle2,
  AlertTriangle,
  ShieldCheck,
  RefreshCw,
  Clock,
  ExternalLink,
  Users,
  Eye,
  Mic,
  Square,
  UploadCloud,
  FileUp,
  Volume2,
  FileSignature,
  Copy,
  MessageCircle,
  Phone,
} from 'lucide-react'
import { normalizarNumeroWhatsapp, copiarTexto, montarLinkWhatsapp } from '@/lib/whatsapp'
import { montarTextoInicial } from '@/lib/modelosMensagem'
import type { CadastroUnidadeRecord } from '@/lib/api'
import { formatarUnidadeComBloco } from '@/lib/formatadorUnidade'
import type {
  CedulaRecord,
  LancamentoFisicoRecord,
  PresencaRecord,
  SessaoAssembleiaRecord,
} from '@/lib/api'
import { montarNarrativaSessoes } from '@/lib/narrativaAtaSessoes'
import { useAsyncMemo } from '@/hooks/useAsyncMemo'
import { separarPartesCorpoAta } from '@/lib/encerramentoAta'

export const AtaAssembleiaPage: React.FC = () => {
  const navigate = useNavigate()
  const { nomeCondominio, logoUrl, modelosMensagem } = useCondoConfig()
  const { user } = useAuth()

  // Lista de deliberações e deliberação ativa
  const [deliberacoes, setDeliberacoes] = useState<DeliberacaoRecord[]>([])
  const [deliberacaoAtiva, setDeliberacaoAtiva] = useState<DeliberacaoRecord | null>(null)
  const [itensPauta, setItensPauta] = useState<ItemPautaRecord[]>([])
  const [carregando, setCarregando] = useState(true)

  // Narrativa por sessão (art. 1.353) — fontes somente leitura
  const [sessoesNarrativa, setSessoesNarrativa] = useState<SessaoAssembleiaRecord[]>([])
  const [cedulasNarrativa, setCedulasNarrativa] = useState<CedulaRecord[]>([])
  const [presencasNarrativa, setPresencasNarrativa] = useState<PresencaRecord[]>([])
  const [lancamentosNarrativa, setLancamentosNarrativa] = useState<LancamentoFisicoRecord[]>([])
  // Votos presenciais da deliberação de ORIGEM (abertura) — migration 0092.
  const [lancamentosOrigemNarrativa, setLancamentosOrigemNarrativa] = useState<
    LancamentoFisicoRecord[]
  >([])
  const [itensOrigemNarrativa, setItensOrigemNarrativa] = useState<ItemPautaRecord[]>([])
  // Prazo de fim da coleta eletrônica (edital da deliberação) — alimenta a
  // frase de continuidade dos itens sem votos na sessão da narrativa.
  const [prazoFimVotacaoEletronica, setPrazoFimVotacaoEletronica] = useState('')

  // Registro da Ata persistente no banco
  const [ataDbId, setAtaDbId] = useState<string | null>(null)
  const [statusAta, setStatusAta] = useState<'rascunho' | 'assinada' | 'publicada'>('rascunho')
  const [tituloAta, setTituloAta] = useState('')
  const [subtituloAta, setSubtituloAta] = useState(
    'Assembleia Geral de Condôminos • Convocação Editalícia',
  )
  const [textoEntradaBruto, setTextoEntradaBruto] = useState('')
  const [conteudoHtml, setConteudoHtml] = useState('')

  // Cabeçalho editável do PDF (migration 0044): tag, nome do condomínio e subtítulo.
  // Vazio = linha omitida no PDF (retrocompatível: campo ausente no banco = default).
  const [cabecalhoTag, setCabecalhoTag] = useState('Ata de Assembleia e Deliberativa')
  const [cabecalhoCondominio, setCabecalhoCondominio] = useState('')
  const [cabecalhoSubtitulo, setCabecalhoSubtitulo] = useState('Assembleia Geral de Condôminos')

  // Subtítulo do documento (migration 0045): linha impressa no bloco doc-headline,
  // ABAIXO do título da ata (diferente do cabecalho_subtitulo, que é o cabeçalho).
  // Vazio = linha simplesmente não é impressa no PDF.
  const [subtituloDocumento, setSubtituloDocumento] = useState(
    'Assembleia Geral de Condôminos • Convocação Editalícia',
  )

  // Linhas resolvidas do cabeçalho (mesma resolução aplicada à via do morador):
  // '' gravado = linha omitida; campo ausente = default histórico.
  const tagCabecalho = resolverTagCabecalhoAta({ cabecalho_tag: cabecalhoTag })
  const nomeCabecalho = resolverNomeCabecalhoAta(
    { cabecalho_condominio: cabecalhoCondominio },
    nomeCondominio,
  )
  const subtituloCabecalho = resolverSubtituloCabecalhoAta({
    cabecalho_subtitulo: cabecalhoSubtitulo,
  })

  // Configuração de impressão do corpo, POR ATA (migration 0046).
  // Campo ausente/vazio no banco = comportamento histórico (justificado + recuo).
  const [alinhamentoCorpo, setAlinhamentoCorpo] = useState<'justificado' | 'esquerda'>(
    'justificado',
  )
  const [recuoParagrafo, setRecuoParagrafo] = useState<'com' | 'sem'>('com')

  // Assinaturas da Mesa Diretora
  const [presidenteNome, setPresidenteNome] = useState('')
  const [presidenteCpf, setPresidenteCpf] = useState('')
  const [presidenteFormato, setPresidenteFormato] = useState<FormatoAssinatura>('desenho')
  const [presidenteAssinaturaVisual, setPresidenteAssinaturaVisual] = useState<string | undefined>()
  const [presidenteAssinaturaTexto, setPresidenteAssinaturaTexto] = useState<string | undefined>()
  const [presidenteAssinadoEm, setPresidenteAssinadoEm] = useState<string | null>(null)
  const [presidenteHash, setPresidenteHash] = useState<string | null>(null)

  const [secretarioNome, setSecretarioNome] = useState('')
  const [secretarioCpf, setSecretarioCpf] = useState('')
  const [secretarioFormato, setSecretarioFormato] = useState<FormatoAssinatura>('desenho')
  const [secretarioAssinaturaVisual, setSecretarioAssinaturaVisual] = useState<string | undefined>()
  const [secretarioAssinaturaTexto, setSecretarioAssinaturaTexto] = useState<string | undefined>()
  const [secretarioAssinadoEm, setSecretarioAssinadoEm] = useState<string | null>(null)
  const [secretarioHash, setSecretarioHash] = useState<string | null>(null)

  // Snapshot criptográfico e integridade
  const [snapshotAssinado, setSnapshotAssinado] = useState<string | null>(null)
  const [hashAta, setHashAta] = useState<string | null>(null)
  const [hashRaizUrna, setHashRaizUrna] = useState<string | null>(null)
  const [dataPublicacao, setDataPublicacao] = useState<string | null>(null)

  // Integração ZapSign (Fase 3)
  const [zapsignStatus, setZapsignStatus] = useState<string | null>(null)

  // Protocolo "Impressão limpa (sem assinatura eletrônica)"
  const [tipoGeracao, setTipoGeracao] = useState<TipoGeracaoPdf>('padrao')
  const [zapsignDocToken, setZapsignDocToken] = useState<string | null>(null)
  const [zapsignModoAssinatura, setZapsignModoAssinatura] = useState<string | null>(null)
  const [zapsignSignatarios, setZapsignSignatarios] = useState<ZapSignSignatarioUrl[] | null>(null)
  const [zapsignAssinadoEm, setZapsignAssinadoEm] = useState<string | null>(null)
  const [zapsignPdfUrl, setZapsignPdfUrl] = useState<string | null>(null)
  const [zapsignPdfHash, setZapsignPdfHash] = useState<string | null>(null)
  const [enviandoZapsign, setEnviandoZapsign] = useState(false)
  const [modalZapsignAberto, setModalZapsignAberto] = useState(false)

  // Estados de Operação
  const [gerandoIa, setGerandoIa] = useState(false)
  const [salvandoManual, setSalvandoManual] = useState(false)
  const [publicandoAta, setPublicandoAta] = useState(false)
  const [enviarEmailPublicacao, setEnviarEmailPublicacao] = useState(true)
  const [modalConfirmarRegeneracao, setModalConfirmarRegeneracao] = useState(false)
  const [modalPublicarAberto, setModalPublicarAberto] = useState(false)

  // Envio manual por WhatsApp (ata publicada) — sem integração de API
  const [painelWhatsAberto, setPainelWhatsAberto] = useState(false)
  const [moradoresWhats, setMoradoresWhats] = useState<CadastroUnidadeRecord[]>([])
  const [carregandoWhats, setCarregandoWhats] = useState(false)
  const [mensagemWhatsAta, setMensagemWhatsAta] = useState('')

  // Fase 3: Gravação de Áudio e Extração de Documentos
  const [gravandoAudio, setGravandoAudio] = useState(false)
  const [tempoGravacaoSegundos, setTempoGravacaoSegundos] = useState(0)
  const [modalConfirmarCancelarGravacao, setModalConfirmarCancelarGravacao] = useState(false)
  const [transcrevendoAudio, setTranscrevendoAudio] = useState(false)
  const [extraindoDocumento, setExtraindoDocumento] = useState(false)
  const [nomeArquivoProcessando, setNomeArquivoProcessando] = useState<string | null>(null)

  const mediaRecorderRef = useRef<MediaRecorder | null>(null)
  const mediaStreamRef = useRef<MediaStream | null>(null)
  const audioChunksRef = useRef<Blob[]>([])
  const timerGravacaoRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const inputDocumentoRef = useRef<HTMLInputElement | null>(null)

  // Modal Único de Assinatura Eletrônica (Mesa)
  const [modalAssinaturaMesa, setModalAssinaturaMesa] = useState<
    'presidente' | 'secretario' | null
  >(null)
  const [salvandoAssinatura, setSalvandoAssinatura] = useState(false)

  // Autosave
  const [autosaveStatus, setAutosaveStatus] = useState<
    'idle' | 'pending' | 'saving' | 'saved' | 'error'
  >('idle')
  const [ultimoSalvoHora, setUltimoSalvoHora] = useState<string | null>(null)

  // Aba ativa: 'editor' | 'previa'
  const [abaAtiva, setAbaAtiva] = useState<string>('editor')

  // Refs para controle de concorrência e debounce
  const ataDbIdRef = useRef(ataDbId)
  ataDbIdRef.current = ataDbId

  // Fatia 1 — Modo da ata: 'padrao' = ata de continuação (fluxo atual);
  // 'encerramento' = ata de encerramento (registro SEPARADO, tipo='encerramento',
  // criado sob demanda na primeira gravação). Cada modo tem rascunho, autosave,
  // assinaturas e ZapSign próprios — nada é compartilhado entre os registros.
  const [modoAta, setModoAta] = useState<'padrao' | 'encerramento'>('padrao')
  const modoAtaRef = useRef(modoAta)
  modoAtaRef.current = modoAta

  const deliberacaoAtivaRef = useRef(deliberacaoAtiva)
  deliberacaoAtivaRef.current = deliberacaoAtiva

  const textoEntradaBrutoRef = useRef(textoEntradaBruto)
  textoEntradaBrutoRef.current = textoEntradaBruto

  const conteudoHtmlRef = useRef(conteudoHtml)
  conteudoHtmlRef.current = conteudoHtml

  const tituloAtaRef = useRef(tituloAta)
  tituloAtaRef.current = tituloAta

  const cabecalhoTagRef = useRef(cabecalhoTag)
  cabecalhoTagRef.current = cabecalhoTag

  const cabecalhoCondominioRef = useRef(cabecalhoCondominio)
  cabecalhoCondominioRef.current = cabecalhoCondominio

  const cabecalhoSubtituloRef = useRef(cabecalhoSubtitulo)
  cabecalhoSubtituloRef.current = cabecalhoSubtitulo

  const subtituloDocumentoRef = useRef(subtituloDocumento)
  subtituloDocumentoRef.current = subtituloDocumento

  const alinhamentoCorpoRef = useRef(alinhamentoCorpo)
  alinhamentoCorpoRef.current = alinhamentoCorpo
  const recuoParagrafoRef = useRef(recuoParagrafo)
  recuoParagrafoRef.current = recuoParagrafo

  const statusAtaRef = useRef(statusAta)
  statusAtaRef.current = statusAta

  const snapshotAssinadoRef = useRef(snapshotAssinado)
  snapshotAssinadoRef.current = snapshotAssinado

  const isCarregandoRef = useRef(true)
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const isSavingRef = useRef(false)
  const needsResaveRef = useRef(false)

  // Normaliza a lista de signatários retornada pela ZapSign (campos com nomes
  // divergentes: nome vs name, signed vs status) em ZapSignSignatarioUrl.
  const normalizarSignatarios = useCallback((lista: unknown): ZapSignSignatarioUrl[] => {
    if (!Array.isArray(lista)) return []
    return lista
      .filter((s): s is Record<string, unknown> => !!s && typeof s === 'object')
      .map((s, idx) => {
        const nome = typeof s.nome === 'string' ? s.nome : typeof s.name === 'string' ? s.name : ''
        const email = typeof s.email === 'string' ? s.email : undefined
        const telefone =
          typeof s.phone === 'string'
            ? s.phone
            : typeof s.telefone === 'string'
              ? s.telefone
              : undefined
        const token = typeof s.token === 'string' ? s.token : undefined
        const signUrl =
          typeof s.sign_url === 'string' && s.sign_url
            ? s.sign_url
            : token
              ? `https://app.zapsign.com.br/verificar/${token}`
              : typeof s.signUrl === 'string'
                ? s.signUrl
                : undefined
        const status = typeof s.status === 'string' ? s.status : undefined
        const signed =
          s.signed === true || s.signed === 'true' || s.signed === 'Signed' || status === 'signed'
        return {
          nome: nome || `Signatário ${idx + 1}`,
          email,
          telefone,
          token,
          sign_url: signUrl || undefined,
          status,
          signed_at:
            typeof s.signed_at === 'string'
              ? s.signed_at
              : s.signedAt && typeof s.signedAt === 'string'
                ? s.signedAt
                : null,
          ...(signed ? { signed: true } : {}),
        } as ZapSignSignatarioUrl & { signed?: boolean }
      })
  }, [])

  // Gerar Hash SHA-256 no browser
  const calcularSha256 = async (texto: string): Promise<string> => {
    const encoder = new TextEncoder()
    const data = encoder.encode(texto)
    const hashBuffer = await crypto.subtle.digest('SHA-256', data)
    return Array.from(new Uint8Array(hashBuffer))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')
  }

  // Snapshot do conteúdo atual para detectar se o texto foi modificado pós-assinatura
  const snapshotAtual = useMemo(() => {
    return JSON.stringify({
      titulo: tituloAta.trim(),
      conteudo: sanitizeHtml(conteudoHtml).trim(),
    })
  }, [tituloAta, conteudoHtml])

  // A ata está em processo/via de assinatura pela ZapSign (zapsign_status preenchido
  // com um status real de processo — não confundir com fallback manual).
  const viaZapsignAtiva = useMemo(
    () => !!zapsignStatus && zapsignStatus !== 'nao_enviado' && zapsignStatus !== 'fallback_manual',
    [zapsignStatus],
  )

  // Checar se a assinatura da mesa está desatualizada (alerta visual)
  const assinaturaDesatualizada = useMemo(() => {
    if (!presidenteHash && !secretarioHash) return false
    if (!snapshotAssinado) return false
    return snapshotAtual !== snapshotAssinado
  }, [presidenteHash, secretarioHash, snapshotAssinado, snapshotAtual])

  const assinaturaDesatualizadaRef = useRef(assinaturaDesatualizada)
  assinaturaDesatualizadaRef.current = assinaturaDesatualizada

  // Limpar recursos de mídia se o componente for desmontado
  useEffect(() => {
    return () => {
      if (timerGravacaoRef.current) {
        clearInterval(timerGravacaoRef.current)
      }
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.stop()
        } catch {
          /* intentionally ignored */
        }
      }
    }
  }, [])

  // Formatação de cronômetro mm:ss
  const formatarTempo = (totalSegundos: number) => {
    const min = Math.floor(totalSegundos / 60)
    const seg = totalSegundos % 60
    return `${min.toString().padStart(2, '0')}:${seg.toString().padStart(2, '0')}`
  }

  // Anexar texto ao campo de matéria bruta existente
  const anexarAoTextoBruto = (novoTrecho: string, cabecalho: string) => {
    const textoLimpo = novoTrecho.trim()
    if (!textoLimpo) return

    setTextoEntradaBruto((anterior) => {
      const dataHora = new Date().toLocaleTimeString('pt-BR', {
        hour: '2-digit',
        minute: '2-digit',
      })
      const bloco = `\n\n--- [${cabecalho} • ${dataHora}] ---\n${textoLimpo}\n`
      return anterior.trim() ? `${anterior.trim()}${bloco}` : bloco.trim()
    })
  }

  // Iniciar Gravação de Áudio via MediaRecorder
  const handleIniciarGravacao = async () => {
    if (!deliberacaoAtiva) {
      toast({
        title: 'Selecione uma assembleia',
        description: 'É necessário ter uma assembleia selecionada para gravar.',
        variant: 'destructive',
      })
      return
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      toast({
        title: 'Gravação não suportada',
        description: 'Seu navegador não suporta captura de microfone via MediaDevices.',
        variant: 'destructive',
      })
      return
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      audioChunksRef.current = []

      // Escolher melhor mimeType suportado pelo browser
      let options: MediaRecorderOptions = {}
      if (MediaRecorder.isTypeSupported('audio/webm;codecs=opus')) {
        options = { mimeType: 'audio/webm;codecs=opus' }
      } else if (MediaRecorder.isTypeSupported('audio/webm')) {
        options = { mimeType: 'audio/webm' }
      } else if (MediaRecorder.isTypeSupported('audio/mp4')) {
        options = { mimeType: 'audio/mp4' }
      } else if (MediaRecorder.isTypeSupported('audio/ogg;codecs=opus')) {
        options = { mimeType: 'audio/ogg;codecs=opus' }
      }

      const recorder = new MediaRecorder(stream, options)
      mediaRecorderRef.current = recorder

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          audioChunksRef.current.push(event.data)
        }
      }

      mediaStreamRef.current = stream

      recorder.onstop = async () => {
        // Parar todas as faixas do microfone
        stream.getTracks().forEach((track) => track.stop())
        if (mediaStreamRef.current === stream) {
          mediaStreamRef.current = null
        }

        const duracao = tempoGravacaoSegundosRef.current
        const mimeTypeFinal = options.mimeType || 'audio/webm'
        const audioBlob = new Blob(audioChunksRef.current, { type: mimeTypeFinal })

        if (audioBlob.size === 0) {
          toast({
            title: 'Gravação vazia',
            description: 'Nenhum sinal de áudio foi capturado pelo microfone.',
            variant: 'destructive',
          })
          return
        }

        // Enviar para o backend para transcrição
        await processarEnvioAudio(audioBlob, duracao)
      }

      recorder.start(1000) // Emitir chunks a cada 1 segundo
      setGravandoAudio(true)
      setTempoGravacaoSegundos(0)

      if (timerGravacaoRef.current) clearInterval(timerGravacaoRef.current)
      timerGravacaoRef.current = setInterval(() => {
        setTempoGravacaoSegundos((prev) => prev + 1)
      }, 1000)

      toast({
        title: 'Gravação Iniciada',
        description: 'Fale claramente ao microfone. Clique em "Parar e Transcrever" ao concluir.',
      })
    } catch (err: any) {
      console.error('Erro ao acessar microfone:', err)
      toast({
        title: 'Microfone Bloqueado ou Indisponível',
        description:
          err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError'
            ? 'Permissão de microfone negada no navegador. Autorize o acesso ao microfone nas configurações.'
            : err?.message || 'Não foi possível inicializar a gravação de áudio.',
        variant: 'destructive',
      })
    }
  }

  // Ref para capturar duração no callback de onstop
  const tempoGravacaoSegundosRef = useRef(tempoGravacaoSegundos)
  tempoGravacaoSegundosRef.current = tempoGravacaoSegundos

  // Parar gravação
  const handlePararGravacao = async () => {
    if (timerGravacaoRef.current) {
      clearInterval(timerGravacaoRef.current)
      timerGravacaoRef.current = null
    }

    const recorder = mediaRecorderRef.current
    setGravandoAudio(false)

    // Se o recorder ainda estiver ativo, parar normalmente (o onstop cuidará do envio)
    if (recorder && recorder.state !== 'inactive') {
      recorder.stop()
      return
    }

    // Proteger o caso "track morreu": navegador interrompeu a gravação em segundo plano
    // ou recorder já transitou para inactive antes do clique
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop())
      mediaStreamRef.current = null
    }

    const duracao = tempoGravacaoSegundosRef.current
    const mimeTypeFinal = recorder?.mimeType || 'audio/webm'
    const audioBlob = new Blob(audioChunksRef.current, { type: mimeTypeFinal })

    if (audioBlob.size > 0 && audioChunksRef.current.length > 0) {
      // Há áudio recuperável acumulado
      toast({
        title: 'Finalizando gravação',
        description: 'Processando os fragmentos de áudio capturados antes da interrupção...',
      })
      await processarEnvioAudio(audioBlob, duracao)
    } else {
      setTempoGravacaoSegundos(0)
      toast({
        title: 'Gravação interrompida',
        description: 'A gravação foi interrompida pelo navegador. Grave novamente.',
        variant: 'destructive',
      })
    }
  }

  // Solicitar cancelamento (abre diálogo de confirmação sem parar a gravação)
  const handleSolicitarCancelarGravacao = () => {
    setModalConfirmarCancelarGravacao(true)
  }

  // Confirmar descarte do áudio gravado
  const handleConfirmarDescarteGravacao = () => {
    setModalConfirmarCancelarGravacao(false)

    if (timerGravacaoRef.current) {
      clearInterval(timerGravacaoRef.current)
      timerGravacaoRef.current = null
    }

    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      // Remover listener onstop antes de parar para não processar
      mediaRecorderRef.current.onstop = null
      mediaRecorderRef.current.stop()
      mediaRecorderRef.current.stream.getTracks().forEach((track) => track.stop())
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop())
      mediaStreamRef.current = null
    }

    audioChunksRef.current = []
    setGravandoAudio(false)
    setTempoGravacaoSegundos(0)
    toast({
      title: 'Gravação cancelada',
      description: 'O áudio gravado foi descartado.',
    })
  }

  // Enviar áudio para o backend transcrever
  const processarEnvioAudio = async (audioBlob: Blob, duracao: number) => {
    if (!deliberacaoAtiva) return

    setTranscrevendoAudio(true)
    try {
      const resp = await api.transcreverAudioAta(deliberacaoAtiva.id, audioBlob, duracao)
      if (resp.success && resp.textoTranscrito) {
        anexarAoTextoBruto(resp.textoTranscrito, 'Transcrição de Áudio da Mesa')
        toast({
          title: 'Áudio transcrito via Groq Whisper',
          description: `Áudio processado e transcrito integralmente (${resp.duracaoSegundos ? `${resp.duracaoSegundos}s` : 'concluído'}). O texto foi anexado como matéria bruta para geração da ata.`,
        })
      } else {
        toast({
          title: 'Transcrição Concluída',
          description: resp.message || 'Nenhum texto detectado no áudio enviado.',
        })
      }
    } catch (err: any) {
      console.error('Erro na transcrição de áudio:', err)
      const msg =
        err?.data?.message ||
        err?.response?.message ||
        err?.message ||
        'Falha temporária ao transcrever áudio no servidor.'
      toast({
        title: 'Falha na Transcrição de Áudio',
        description: msg,
        variant: 'destructive',
      })
    } finally {
      setTranscrevendoAudio(false)
      setTempoGravacaoSegundos(0)
    }
  }

  // Upload e Extração de Documentos (PDF, TXT, MD, Imagens)
  const handleArquivoSelecionado = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files
    if (!files || files.length === 0 || !deliberacaoAtiva) return

    const arquivo = files[0]
    // Limpar o input para permitir selecionar o mesmo arquivo novamente
    e.target.value = ''

    const maxBytes = 10 * 1024 * 1024 // 10 MB
    if (arquivo.size > maxBytes) {
      toast({
        title: 'Arquivo muito grande',
        description: `O arquivo selecionado (${(arquivo.size / (1024 * 1024)).toFixed(1)} MB) excede o limite de 10 MB.`,
        variant: 'destructive',
      })
      return
    }

    setExtraindoDocumento(true)
    setNomeArquivoProcessando(arquivo.name)

    try {
      const resp = await api.extrairDocumentoAta(deliberacaoAtiva.id, arquivo)
      if (resp.success && resp.textoExtraido) {
        anexarAoTextoBruto(resp.textoExtraido, `Documento Digitalizado: ${arquivo.name}`)
        toast({
          title: 'Documento extraído com sucesso',
          description: `Conteúdo de "${arquivo.name}" importado (${resp.caracteres ? `${resp.caracteres} caracteres` : 'extração concluída'}). O texto foi anexado como matéria bruta para redação da ata.`,
        })
      } else {
        toast({
          title: 'Processamento de Documento',
          description: resp.message || 'Nenhum texto extraído do documento.',
        })
      }
    } catch (err: any) {
      console.error('Erro na extração de documento:', err)
      const msg =
        err?.data?.message ||
        err?.message ||
        'Não foi possível extrair o texto do arquivo selecionado.'
      toast({
        title: 'Falha ao Extrair Documento',
        description: msg,
        variant: 'destructive',
      })
    } finally {
      setExtraindoDocumento(false)
      setNomeArquivoProcessando(null)
    }
  }

  // Carregar dados da assembleia e da ata correspondente (modo = tipo da ata)
  const carregarDados = async (
    delibId?: string,
    modo: 'padrao' | 'encerramento' = modoAtaRef.current,
  ) => {
    isCarregandoRef.current = true
    setCarregando(true)
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current)
      debounceTimerRef.current = null
    }
    setAutosaveStatus('idle')

    try {
      const delibs = await api.getDeliberacoes()
      setDeliberacoes(delibs)

      const delibAtual = delibId
        ? delibs.find((d) => d.id === delibId) || delibs[0]
        : delibs.find((d) => d.status === 'APURADA' || d.status === 'PUBLICADA') ||
          delibs.find((d) => d.status !== 'ENCERRADA') ||
          delibs[0]

      setDeliberacaoAtiva(delibAtual || null)

      if (delibAtual) {
        // Vínculo de origem (migration 0092): só a narrativa usa estes votos.
        const origemId = delibAtual.deliberacao_origem || ''
        const [
          itens,
          ataSalva,
          sessoesDados,
          cedulasDados,
          presencasDados,
          lancamentosDados,
          itensOrigemPauta,
        ] = await Promise.all([
          api.getItensPauta(delibAtual.id),
          api.getAtaPorDeliberacao(delibAtual.id, modo).catch(() => null),
          // Narrativa por sessão (art. 1.353): falhas não travam a ata
          api.getSessoes(delibAtual.id).catch(() => []),
          api.getCedulas(delibAtual.id).catch(() => []),
          api.getPresencasPorSessao(delibAtual.id).catch(() => []),
          api.getLancamentosFisicos(delibAtual.id).catch(() => []),
          // Itens da deliberação de ORIGEM (deliberacao_origem, migration 0092):
          // a continuação pode ter pauta parcial (caso orvq60ibgkilkbq: só o
          // item 1) e a pauta completa vive na origem — os votos de origem e a
          // linha de pauta que falta saem daqui. Usado também na leitura do
          // quorum_aplicavel do item homônimo (dedupe por ordem+título).
          origemId
            ? api.getItensPauta(origemId).catch(() => [])
            : Promise.resolve([] as ItemPautaRecord[]),
        ])

        setSessoesNarrativa(sessoesDados || [])
        setCedulasNarrativa(cedulasDados || [])
        setPresencasNarrativa(presencasDados || [])
        setLancamentosNarrativa(lancamentosDados || [])
        const [lancamentosOrigemDados, itensOrigemDados] = origemId
          ? await Promise.all([
              api.getLancamentosFisicos(origemId).catch(() => []),
              api.getItensPauta(origemId).catch(() => []),
            ])
          : [[], []]
        setLancamentosOrigemNarrativa(lancamentosOrigemDados)
        setItensOrigemNarrativa(itensOrigemDados)
        // Pauta completa = itens da deliberação atual + itens da origem
        // (dedupe na lib pela ORDEM: continuação é pauta parcial da mesma
        // assembleia — mesma ordem = mesmo item, mesmo com títulos divergentes;
        // o item mantido é o que tem contagem). Assim o Item 2 ("Manutenção
        // emergencial", maioria simples) ganha linha na Sessão 1 e na Sessão 2
        // da continuação, e o item de ordem 1 da continuação ("Revisão e
        // Modernização…", SEM contagem) é descartado em favor do da origem
        // ("Item 1 - Aprovação nova Convenção", com os 17 favoráveis da
        // Sessão 1) — a linha extra não aparece em lugar nenhum da ata.
        setItensPauta([...itens, ...(itensOrigemPauta || [])])

        // Prazo de fim da coleta eletrônica — frase de continuidade da
        // narrativa (edital da própria deliberação, não o da origem). Pode
        // morar no edital principal OU no complementar (migration 0079);
        // falha de leitura degrada para vazio (frase só com a próxima sessão).
        Promise.all([
          api.getEditalPorDeliberacao(delibAtual.id).catch(() => null),
          api.listarEditaisComplementares(delibAtual.id).catch(() => []),
        ])
          .then(([principal, complementares]) => {
            const prazo =
              principal?.prazo_fim_votacao_eletronica ||
              complementares.find((c) => c.prazo_fim_votacao_eletronica)
                ?.prazo_fim_votacao_eletronica ||
              ''
            setPrazoFimVotacaoEletronica(prazo)
          })
          .catch(() => setPrazoFimVotacaoEletronica(''))

        // Título default reflete o modo: a mesa nunca duvida de qual ata edita.
        const defaultTitulo =
          modo === 'encerramento'
            ? `ATA DE ENCERRAMENTO DA ASSEMBLEIA GERAL — ${delibAtual.titulo}`
            : `ATA DA ASSEMBLEIA GERAL ORDINÁRIA/EXTRAORDINÁRIA — ${delibAtual.titulo}`

        if (ataSalva) {
          setAtaDbId(ataSalva.id)
          setStatusAta(ataSalva.status || 'rascunho')
          setTituloAta(ataSalva.titulo || defaultTitulo)
          // Subtítulo do documento (doc-headline): campo ausente em ata antiga =
          // default histórico; '' gravado = usuário apagou de propósito (omitir)
          setSubtituloDocumento(
            ataSalva.subtitulo ?? 'Assembleia Geral de Condôminos • Convocação Editalícia',
          )
          setTextoEntradaBruto(ataSalva.texto_entrada_bruto || '')
          setConteudoHtml(ataSalva.conteudo_html || '')

          // Cabeçalho editável: registro gravado antes da migration (campo
          // ausente) continua com o cabeçalho padrão; '' gravado = linha apagada
          setCabecalhoTag(
            ataSalva.cabecalho_tag ??
              (modo === 'encerramento'
                ? 'Ata de Encerramento'
                : 'Ata de Assembleia e Deliberativa'),
          )
          setCabecalhoCondominio(ataSalva.cabecalho_condominio ?? nomeCondominio)
          setCabecalhoSubtitulo(ataSalva.cabecalho_subtitulo ?? 'Assembleia Geral de Condôminos')

          // Configuração de impressão do corpo (migration 0046): campo ausente
          // em ata antiga = default histórico (justificado + recuo)
          setAlinhamentoCorpo(
            ataSalva.alinhamento_corpo === 'esquerda' ? 'esquerda' : 'justificado',
          )
          setRecuoParagrafo(ataSalva.recuo_paragrafo === 'sem' ? 'sem' : 'com')

          setPresidenteNome(ataSalva.presidente_nome || delibAtual.mesa_presidente_nome || '')
          setPresidenteCpf(
            formatarCpf(ataSalva.presidente_cpf || delibAtual.mesa_presidente_cpf || ''),
          )
          setPresidenteFormato(ataSalva.presidente_formato || 'desenho')
          setPresidenteAssinaturaVisual(ataSalva.presidente_assinatura_visual || undefined)
          setPresidenteAssinaturaTexto(ataSalva.presidente_assinatura_texto || undefined)
          setPresidenteAssinadoEm(ataSalva.presidente_assinado_em || null)
          setPresidenteHash(ataSalva.presidente_hash || null)

          setSecretarioNome(ataSalva.secretario_nome || delibAtual.mesa_secretario_nome || '')
          setSecretarioCpf(
            formatarCpf(ataSalva.secretario_cpf || delibAtual.mesa_secretario_cpf || ''),
          )
          setSecretarioFormato(ataSalva.secretario_formato || 'desenho')
          setSecretarioAssinaturaVisual(ataSalva.secretario_assinatura_visual || undefined)
          setSecretarioAssinaturaTexto(ataSalva.secretario_assinatura_texto || undefined)
          setSecretarioAssinadoEm(ataSalva.secretario_assinado_em || null)
          setSecretarioHash(ataSalva.secretario_hash || null)

          setSnapshotAssinado(ataSalva.conteudo_assinado_snapshot || null)
          setHashAta(ataSalva.hash_ata || null)
          setHashRaizUrna(ataSalva.hash_raiz_urna || delibAtual.hash_raiz || null)
          setDataPublicacao(ataSalva.data_publicacao || null)

          // ZapSign
          setZapsignStatus(ataSalva.zapsign_status || null)
          setZapsignDocToken(ataSalva.zapsign_documento_token || null)
          setZapsignModoAssinatura(ataSalva.modo_assinatura || null)
          setZapsignSignatarios(normalizarSignatarios(ataSalva.zapsign_urls))
          setZapsignAssinadoEm(ataSalva.zapsign_concluido_em || null)
          setZapsignPdfUrl(ataSalva.zapsign_pdf_assinado_url || null)
          setZapsignPdfHash(ataSalva.zapsign_pdf_assinado_hash || null)
        } else {
          // Inicializar nova ata vazia
          setAtaDbId(null)
          setStatusAta('rascunho')
          setTituloAta(defaultTitulo)
          setSubtituloDocumento('Assembleia Geral de Condôminos • Convocação Editalícia')
          setTextoEntradaBruto('')
          setConteudoHtml('')

          setCabecalhoTag(
            modo === 'encerramento' ? 'Ata de Encerramento' : 'Ata de Assembleia e Deliberativa',
          )
          setCabecalhoCondominio(nomeCondominio)
          setCabecalhoSubtitulo('Assembleia Geral de Condôminos')

          setAlinhamentoCorpo('justificado')
          setRecuoParagrafo('com')

          setPresidenteNome(delibAtual.mesa_presidente_nome || '')
          setPresidenteCpf(formatarCpf(delibAtual.mesa_presidente_cpf || ''))
          setPresidenteFormato('desenho')
          setPresidenteAssinaturaVisual(undefined)
          setPresidenteAssinaturaTexto(undefined)
          setPresidenteAssinadoEm(null)
          setPresidenteHash(null)

          setSecretarioNome(delibAtual.mesa_secretario_nome || '')
          setSecretarioCpf(formatarCpf(delibAtual.mesa_secretario_cpf || ''))
          setSecretarioFormato('desenho')
          setSecretarioAssinaturaVisual(undefined)
          setSecretarioAssinaturaTexto(undefined)
          setSecretarioAssinadoEm(null)
          setSecretarioHash(null)

          setSnapshotAssinado(null)
          setHashAta(null)
          setHashRaizUrna(delibAtual.hash_raiz || null)
          setDataPublicacao(null)

          setZapsignStatus(null)
          setZapsignDocToken(null)
          setZapsignModoAssinatura(null)
          setZapsignSignatarios(null)
          setZapsignAssinadoEm(null)
          setZapsignPdfUrl(null)
          setZapsignPdfHash(null)
        }
      }
    } catch (err: any) {
      console.error('Erro ao carregar dados da Ata:', err)
      toast({
        title: 'Erro ao carregar ata',
        description: err?.message,
        variant: 'destructive',
      })
    } finally {
      setCarregando(false)
      setTimeout(() => {
        isCarregandoRef.current = false
      }, 100)
    }
  }

  useEffect(() => {
    carregarDados()
  }, [])

  // Troca de modo (fatia 1): recarrega o registro da ata do tipo escolhido.
  // O registro de encerramento é criado sob demanda, na primeira ação que
  // precisar dele (salvamento/autosave/assinatura/ZapSign) — nunca ao só abrir.
  const handleTrocarModo = (novoModo: 'padrao' | 'encerramento') => {
    if (novoModo === modoAtaRef.current) return
    setModoAta(novoModo)
    modoAtaRef.current = novoModo
    setAbaAtiva('editor')
    carregarDados(deliberacaoAtiva?.id, novoModo)
  }

  // Ação de Envio para Assinatura via ZapSign (ou fallback manual)
  const handleEnviarZapSign = async () => {
    if (!deliberacaoAtiva) {
      toast({
        title: 'Nenhuma deliberação ativa',
        description: 'Selecione uma deliberação antes de enviar para assinatura.',
        variant: 'destructive',
      })
      return
    }

    // Salvar antes de enviar para garantir que a ata esteja atualizada no banco
    setEnviandoZapsign(true)
    try {
      const ataSalva = await persistirAtaNoBanco(false)
      const ataIdTarget = ataSalva?.id || ataDbId
      if (!ataIdTarget) {
        throw new Error('Não foi possível identificar o registro da ata para envio.')
      }

      // Montar lista de signatários da mesa
      let signatariosEnvio: Array<{ nome: string; email?: string; telefone?: string }> = []
      if (presidenteNome.trim()) {
        signatariosEnvio.push({
          nome: presidenteNome.trim(),
          email: deliberacaoAtiva.mesa_presidente_email || user?.email || undefined,
        })
      }
      if (secretarioNome.trim()) {
        signatariosEnvio.push({
          nome: secretarioNome.trim(),
          email: deliberacaoAtiva.mesa_secretario_email || undefined,
        })
      }

      // Anexar o PDF completo da ata (mesma estrutura do PDF de impressão),
      // gerado em bytes no navegador — sem ele a ZapSign renderiza apenas o título.
      let pdfBase64: string | undefined
      let provaPdf: ProvaAtaPdf | null = null
      try {
        provaPdf = await gerarPdfAtaComHash(dadosPdf)
        pdfBase64 = provaPdf.pdfBase64
      } catch (errPdf: unknown) {
        console.error('Falha ao gerar PDF da ata em bytes para ZapSign:', errPdf)
        toast({
          title: 'PDF da ata não pôde ser anexado',
          description:
            getErrorMessage(errPdf, 'Falha desconhecida na geração do PDF.') +
            ' O envio continuará sem o anexo — a ZapSign receberá apenas o texto simples da ata.',
          variant: 'destructive',
        })
      }

      const resp = await api.enviarAtaZapsign(ataIdTarget, {
        pdf_base64: pdfBase64,
        signatarios: signatariosEnvio,
      })

      // A lista da ZapSign usa "name"/"sign_url" — o front-end espera
      // "nome"/"sign_url". Normalizar ANTES de usar em qualquer lugar.
      const signatariosNormalizados = normalizarSignatarios(resp.signatarios)
      if (signatariosNormalizados.length > 0) {
        signatariosEnvio = signatariosNormalizados
      }

      if (resp.modo_assinatura === 'manual_impressao' || resp.fallback) {
        setZapsignModoAssinatura('manual_impressao')
        toast({
          title: 'Contingência: Assinatura Manual Ativada',
          description:
            resp.motivo ||
            'A integração ZapSign não possui token configurado. A ata foi preparada para assinatura manual impressa com caneta.',
        })
        // Gerar automaticamente o PDF com advertência e sem selo eletrônico
        const dadosPdfManual: DadosAtaPdf = {
          ...dadosPdf,
          viaAssinaturaManual: true,
          motivoFallbackManual:
            resp.motivo || 'ZapSign não configurada — contingência manual ativada',
        }
        imprimirOuBaixarPdfAta(dadosPdfManual)
      } else {
        // O hook pode retornar o token como "documento_token" ou "doc_token";
        // aceitar ambos evita modal sem token e sem links.
        let docToken: string | null = resp.doc_token || resp.documento_token || null
        let signatariosRetornados: ZapSignSignatarioUrl[] | null =
          signatariosNormalizados.length > 0 ? signatariosNormalizados : null

        // Se a resposta não trouxe os signatários no corpo, recarrega a ata:
        // o hook persiste token e lista de links em zapsign_urls.
        if (!signatariosRetornados || signatariosRetornados.length === 0 || !docToken) {
          try {
            const ataAtualizada = await api.getAta(ataIdTarget)
            if (!docToken && ataAtualizada?.zapsign_documento_token) {
              docToken = ataAtualizada.zapsign_documento_token
            }
            const urlsRecarregadas = normalizarSignatarios(ataAtualizada?.zapsign_urls)
            if (urlsRecarregadas.length > 0) {
              signatariosRetornados = urlsRecarregadas
            }
          } catch (errRecarga) {
            console.error('Não foi possível recarregar os dados ZapSign da ata:', errRecarga)
          }
        }

        setZapsignStatus(resp.status || 'aguardando')
        setZapsignDocToken(docToken)
        setZapsignModoAssinatura('zapsign')
        setZapsignSignatarios(normalizarSignatarios(signatariosRetornados))

        // Persistir token + links na ata para sobreviverem ao recarregamento
        try {
          await api.salvarAta(ataIdTarget, {
            zapsign_documento_token: docToken || undefined,
            zapsign_urls: signatariosRetornados || undefined,
          })
        } catch (errPersist: unknown) {
          console.error('Falha ao persistir links ZapSign na ata:', errPersist)
          toast({
            title: 'Não foi possível salvar os links ZapSign na ata',
            description: getErrorMessage(
              errPersist,
              'Os links continuam disponíveis neste modal — copie-os antes de fechar.',
            ),
            variant: 'destructive',
          })
        }

        setModalZapsignAberto(true)
        toast({
          title: 'Documento ZapSign Criado!',
          description:
            'A ata foi enviada à ZapSign. Copie os links de assinatura ou aguarde o retorno do webhook.',
        })

        // Aviso honesto: documento criado, mas nenhum link individual voltou
        const semLinks = !signatariosRetornados || signatariosRetornados.length === 0
        if (semLinks) {
          toast({
            title: 'Links individuais não retornados',
            description:
              'O documento foi criado na ZapSign, mas a resposta não trouxe os links de assinatura. Clique em "Reenviar / Atualizar ZapSign" para buscar novamente.',
            variant: 'destructive',
          })
        }
      }
    } catch (err: unknown) {
      console.error('Erro ao enviar ata para ZapSign:', err)
      toast({
        title: 'Erro ao enviar para ZapSign',
        description: getErrorMessage(err, 'Falha ao contatar o servidor para envio ZapSign.'),
        variant: 'destructive',
      })
    } finally {
      setEnviandoZapsign(false)
    }
  }

  // Persistência unificada no banco (salvamento manual e autosave debounce)
  const persistirAtaNoBanco = useCallback(
    async (isAutosave = false) => {
      const delib = deliberacaoAtivaRef.current
      if (!delib) return null

      if (isSavingRef.current) {
        needsResaveRef.current = true
        return null
      }

      isSavingRef.current = true
      if (!isAutosave) {
        setSalvandoManual(true)
      } else {
        setAutosaveStatus('saving')
      }

      // Capturar o modo no início: grava sempre no registro do modo corrente
      // (encerramento é criado sob demanda aqui, via salvarAta com tipo).
      const modoCorrente = modoAtaRef.current

      try {
        const conteudoSanitizado = sanitizeHtml(conteudoHtmlRef.current).trim()
        const tituloSanitizado = tituloAtaRef.current.trim() || `ATA — ${delib.titulo}`
        const rawPresCpf = presidenteCpf.replace(/\D/g, '')
        const rawSecCpf = secretarioCpf.replace(/\D/g, '')

        const ambosAssinaramValido =
          presidenteHash && secretarioHash && !assinaturaDesatualizadaRef.current

        let novoStatus = statusAtaRef.current
        if (novoStatus !== 'publicada') {
          novoStatus = ambosAssinaramValido ? 'assinada' : 'rascunho'
        }

        const payload: Partial<AtaAssembleiaRecord> = {
          tipo: modoCorrente,
          titulo: tituloSanitizado,
          subtitulo: subtituloDocumentoRef.current.trim(),
          texto_entrada_bruto: textoEntradaBrutoRef.current,
          conteudo_html: conteudoSanitizado,
          cabecalho_tag: cabecalhoTagRef.current,
          cabecalho_condominio: cabecalhoCondominioRef.current,
          cabecalho_subtitulo: cabecalhoSubtituloRef.current,
          alinhamento_corpo: alinhamentoCorpoRef.current,
          recuo_paragrafo: recuoParagrafoRef.current,
          status: novoStatus,
          presidente_nome: presidenteNome.trim(),
          presidente_cpf: rawPresCpf,
          presidente_formato: presidenteFormato,
          presidente_assinatura_visual: presidenteAssinaturaVisual,
          presidente_assinatura_texto: presidenteAssinaturaTexto,
          presidente_assinado_em: presidenteAssinadoEm || undefined,
          presidente_hash: presidenteHash || undefined,

          secretario_nome: secretarioNome.trim(),
          secretario_cpf: rawSecCpf,
          secretario_formato: secretarioFormato,
          secretario_assinatura_visual: secretarioAssinaturaVisual,
          secretario_assinatura_texto: secretarioAssinaturaTexto,
          secretario_assinado_em: secretarioAssinadoEm || undefined,
          secretario_hash: secretarioHash || undefined,

          conteudo_assinado_snapshot: snapshotAssinadoRef.current || undefined,
          hash_ata: hashAta || undefined,
          hash_raiz_urna: hashRaizUrna || delib.hash_raiz || undefined,
          data_publicacao: dataPublicacao || undefined,
        }

        const registroSalvo = await api.salvarAta(
          delib.id,
          payload,
          ataDbIdRef.current || undefined,
        )

        setAtaDbId(registroSalvo.id)
        setStatusAta(registroSalvo.status)

        const hora = new Date().toLocaleTimeString('pt-BR', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        })
        setUltimoSalvoHora(hora)
        setAutosaveStatus('saved')

        return registroSalvo
      } catch (err: any) {
        console.error('Erro ao persistir ata:', err)
        setAutosaveStatus('error')
        if (!isAutosave) {
          toast({
            title: 'Erro ao salvar ata',
            description: err?.message || 'Falha de comunicação com o servidor.',
            variant: 'destructive',
          })
        }
        return null
      } finally {
        isSavingRef.current = false
        if (!isAutosave) setSalvandoManual(false)

        if (needsResaveRef.current) {
          needsResaveRef.current = false
          setTimeout(() => persistirAtaNoBanco(true), 400)
        }
      }
    },
    [
      presidenteNome,
      presidenteCpf,
      presidenteFormato,
      presidenteAssinaturaVisual,
      presidenteAssinaturaTexto,
      presidenteAssinadoEm,
      presidenteHash,
      secretarioNome,
      secretarioCpf,
      secretarioFormato,
      secretarioAssinaturaVisual,
      secretarioAssinaturaTexto,
      secretarioAssinadoEm,
      secretarioHash,
      hashAta,
      hashRaizUrna,
      dataPublicacao,
    ],
  )

  // Disparo automático do debounce ~2s ao editar o HTML ou o título
  useEffect(() => {
    if (isCarregandoRef.current) return
    if (gerandoIa) return

    setAutosaveStatus('pending')
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current)
    }

    debounceTimerRef.current = setTimeout(() => {
      persistirAtaNoBanco(true)
    }, 2000)

    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current)
      }
    }
  }, [
    conteudoHtml,
    tituloAta,
    textoEntradaBruto,
    subtituloDocumento,
    cabecalhoTag,
    cabecalhoCondominio,
    cabecalhoSubtitulo,
    alinhamentoCorpo,
    recuoParagrafo,
    persistirAtaNoBanco,
    gerandoIa,
  ])

  // Ação de Geração com IA (Agente Skip Cloud)
  const handleGerarAtaIa = async () => {
    if (!deliberacaoAtiva) return

    // Fatia 1: a narrativa específica da ata de encerramento (intervalo, Sessão 3,
    // votos pós-20h, apuração final) vem na fatia 2 — aqui o modo é editor próprio.
    if (modoAtaRef.current === 'encerramento') {
      toast({
        title: 'Geração por IA indisponível na ata de encerramento',
        description:
          'Nesta etapa a ata de encerramento funciona como editor próprio (rascunho, autosave e assinaturas). A narrativa gerada chega na próxima fatia.',
      })
      return
    }

    // Se já houver conteúdo editado, pedir confirmação
    if (conteudoHtml.trim().length > 30 && !modalConfirmarRegeneracao) {
      setModalConfirmarRegeneracao(true)
      return
    }

    setModalConfirmarRegeneracao(false)
    setGerandoIa(true)

    const temAnotacoesDigitadas = textoEntradaBruto.trim().length > 0
    try {
      const resp = await api.gerarAtaComIa(deliberacaoAtiva.id, textoEntradaBruto)
      if (resp.success && resp.conteudoHtml) {
        setConteudoHtml(resp.conteudoHtml)
        if (resp.hashRaizUrna) {
          setHashRaizUrna(resp.hashRaizUrna)
        }

        // Se regenerou, invalidar assinaturas anteriores da mesa
        setPresidenteHash(null)
        setPresidenteAssinadoEm(null)
        setSecretarioHash(null)
        setSecretarioAssinadoEm(null)
        setSnapshotAssinado(null)
        setHashAta(null)
        setStatusAta('rascunho')

        toast({
          title: 'Minuta da ata gerada',
          description: temAnotacoesDigitadas
            ? 'A inteligência estruturou a ata conforme anotações brutas e diretrizes jurídicas. Revise os detalhes abaixo.'
            : 'A ata foi estruturada conforme os dados cadastrais da assembleia. Você pode revisá-la e editá-la.',
        })
      }
    } catch (err: any) {
      console.error('Erro na geração da ata por IA:', err)
      toast({
        title: 'Não foi possível gerar a ata com IA',
        description:
          err?.message ||
          'O serviço de IA está temporariamente ocupado. O texto digitado foi integralmente preservado. Tente novamente em instantes.',
        variant: 'destructive',
      })
    } finally {
      setGerandoIa(false)
    }
  }

  // Apor Assinatura Eletrônica da Mesa (Presidente ou Secretário)
  const handleConfirmarAssinaturaMesa = async (dados: {
    nome: string
    cpf: string
    cargo?: string
    formato: FormatoAssinatura
    assinaturaVisual?: string
    assinaturaTexto?: string
    dataHoraAssinatura?: string
  }) => {
    if (!deliberacaoAtiva || !modalAssinaturaMesa) return

    setSalvandoAssinatura(true)
    try {
      // 1. Garantir que a ata está salva antes de assinar
      await persistirAtaNoBanco(false)

      const dataHoraIso = dados.dataHoraAssinatura || new Date().toISOString()
      const snapshotParaAssinatura = JSON.stringify({
        titulo: tituloAta.trim(),
        conteudo: sanitizeHtml(conteudoHtml).trim(),
      })

      // Gerar hash individual do assinante
      const payloadAssinante = JSON.stringify({
        deliberacaoId: deliberacaoAtiva.id,
        papelMesa: modalAssinaturaMesa,
        nome: dados.nome,
        cpf: dados.cpf,
        snapshot: snapshotParaAssinatura,
        dataHora: dataHoraIso,
      })
      const hashIndividual = await calcularSha256(payloadAssinante)

      // Registrar também na collection institucional de assinaturas
      await api.registrarAssinaturaDocumento({
        documento_id: ataDbId || `ata_${deliberacaoAtiva.id}`,
        documento_tipo: 'ata_assembleia',
        deliberacao: deliberacaoAtiva.id,
        assinante_nome: dados.nome,
        assinante_cpf: dados.cpf,
        tipo: modalAssinaturaMesa === 'presidente' ? 'mesa_presidente' : 'mesa_secretario',
        hash_documento: hashIndividual,
        data_hora: dataHoraIso,
        usuario: user?.id,
        ip_dispositivo: navigator.userAgent,
        formato_assinatura: dados.formato,
        assinatura_visual: dados.assinaturaVisual,
        assinatura_texto: dados.assinaturaTexto,
      })

      if (modalAssinaturaMesa === 'presidente') {
        setPresidenteNome(dados.nome)
        setPresidenteCpf(formatarCpf(dados.cpf))
        setPresidenteFormato(dados.formato)
        setPresidenteAssinaturaVisual(dados.assinaturaVisual)
        setPresidenteAssinaturaTexto(dados.assinaturaTexto)
        setPresidenteAssinadoEm(dataHoraIso)
        setPresidenteHash(hashIndividual)
      } else {
        setSecretarioNome(dados.nome)
        setSecretarioCpf(formatarCpf(dados.cpf))
        setSecretarioFormato(dados.formato)
        setSecretarioAssinaturaVisual(dados.assinaturaVisual)
        setSecretarioAssinaturaTexto(dados.assinaturaTexto)
        setSecretarioAssinadoEm(dataHoraIso)
        setSecretarioHash(hashIndividual)
      }

      setSnapshotAssinado(snapshotParaAssinatura)

      // Calcular Hash Geral da Ata
      const hashGeral = await calcularSha256(
        `ATA:${deliberacaoAtiva.id}:${snapshotParaAssinatura}:${dataHoraIso}`,
      )
      setHashAta(hashGeral)

      // Registrar evento na trilha de auditoria
      await api.registrarEventoAuditoria({
        evento: 'assinatura_registrada',
        fator: `Mesa Diretora: ${dados.nome} assinou a Ata da Assembleia (${modalAssinaturaMesa})`,
        dispositivo: navigator.userAgent,
      })

      setModalAssinaturaMesa(null)
      toast({
        title: `Assinatura de ${modalAssinaturaMesa === 'presidente' ? 'Presidente' : 'Secretário(a)'} concluída`,
        description: `Carimbo SHA-256 gerado: ${hashIndividual.substring(0, 16)}...`,
      })
    } catch (err: any) {
      console.error('Erro ao apor assinatura na ata:', err)
      toast({
        title: 'Erro ao assinar ata',
        description: err?.message || 'Falha ao registrar assinatura eletrônica.',
        variant: 'destructive',
      })
      throw err
    } finally {
      setSalvandoAssinatura(false)
    }
  }

  const dataAssembleiaWhats = useMemo(() => {
    const iso = deliberacaoAtiva?.data_inicio
    return iso ? new Date(iso).toLocaleDateString('pt-BR') : ''
  }, [deliberacaoAtiva?.data_inicio])

  const abrirPainelWhatsapp = async () => {
    setPainelWhatsAberto(true)
    setMensagemWhatsAta(
      montarTextoInicial(modelosMensagem, 'whatsapp', 'ata_publicada', {
        dataAssembleia: dataAssembleiaWhats,
      }),
    )
    setCarregandoWhats(true)
    try {
      const lista = await api.getCadastrosUnidades({ ativo: true, statusAprovacao: 'aprovado' })
      // Só quem tem celular cadastrado; dedup por número normalizado (mesmo número = um contato)
      const vistos = new Set<string>()
      const comCelular: CadastroUnidadeRecord[] = []
      for (const c of lista) {
        const num = normalizarNumeroWhatsapp(c.telefone)
        if (!num.valido || vistos.has(num.internacional)) continue
        vistos.add(num.internacional)
        comCelular.push(c)
      }
      setMoradoresWhats(comCelular)
    } catch (err: unknown) {
      toast({
        title: 'Erro ao carregar moradores',
        description: getErrorMessage(err, 'Não foi possível listar os cadastros aprovados.'),
        variant: 'destructive',
      })
    } finally {
      setCarregandoWhats(false)
    }
  }

  const copiarListaWhats = async () => {
    const linhas = moradoresWhats.map((m) => {
      const num = normalizarNumeroWhatsapp(m.telefone)
      const unid = m.expand?.unidade
      const unidTxt = unid ? unid.identificador : m.unidade
      return `${m.nome} — ${unidTxt} — ${num.internacional}`
    })
    const texto = `${mensagemWhatsAta}\n\nContatos:\n${linhas.join('\n')}`
    const ok = await copiarTexto(texto)
    toast({
      title: ok ? 'Lista copiada' : 'Não foi possível copiar',
      description: ok
        ? 'Mensagem e contatos copiados. Cole onde preferir e envie.'
        : 'Copie os contatos manualmente da lista na tela.',
      variant: ok ? 'default' : 'destructive',
    })
  }

  // Ação de Publicar Ata aos Moradores
  const handlePublicarAta = async () => {
    if (!ataDbId) {
      toast({
        title: 'Salve a ata antes de publicar',
        description: 'É necessário que a ata esteja salva no sistema.',
        variant: 'destructive',
      })
      return
    }

    setPublicandoAta(true)
    try {
      const resp = await api.publicarAta(ataDbId, enviarEmailPublicacao)
      setStatusAta('publicada')
      setDataPublicacao(new Date().toISOString())
      setModalPublicarAberto(false)

      toast({
        title: 'Ata publicada oficialmente',
        description: resp.message,
      })
    } catch (err: any) {
      console.error('Erro ao publicar ata:', err)
      toast({
        title: 'Erro ao publicar ata',
        description: err?.message || 'Falha ao publicar ata aos condôminos.',
        variant: 'destructive',
      })
    } finally {
      setPublicandoAta(false)
    }
  }

  // Narrativa por sessão (art. 1.353) — reutilizada pelo preview e pelo PDF.
  // Escopo da ata padrão (continuação da AGE de 16/11): somente as Sessões 1 e 2
  // (16/10 e 16/11/2026). Nada após o fim da Sessão 2 entra aqui — intervalos,
  // votos e lançamentos posteriores pertencem à ata de encerramento (15/12).
  const LIMITE_SESSOES_ATA_PADRAO = new Date('2026-11-16T23:59:59Z')
  const sessoesAtaPadrao = sessoesNarrativa.filter((s) => {
    const d = s.abertura_em ? new Date(s.abertura_em) : null
    if (d && !Number.isNaN(d.getTime())) return d <= LIMITE_SESSOES_ATA_PADRAO
    // Sem data de abertura no cadastro: fixa as Sessões 1 e 2.
    return (s.numero ?? 0) <= 2
  })
  // Sessão 1 (16/10): recebe os votos presenciais da deliberação de origem.
  const sessaoUmAta = [...sessoesAtaPadrao].sort((a, b) => (a.numero ?? 0) - (b.numero ?? 0))[0]
  const narrativaSessoesHtml = useAsyncMemo<string>(
    async () =>
      await montarNarrativaSessoes({
        sessoes: sessoesNarrativa,
        cedulas: cedulasNarrativa,
        presencas: presencasNarrativa,
        // Itens da deliberação de origem entram para rotular os votos de origem
        // (itens homônimos — ordem+título — são deduplados na lib).
        itens: [...itensPauta, ...itensOrigemNarrativa],
        lancamentos: lancamentosNarrativa,
        sessoesIncluidas: sessoesAtaPadrao.length ? sessoesAtaPadrao.map((s) => s.id) : undefined,
        ateDataIso: '2026-11-16T23:59:59Z',
        prazoFimVotacaoEletronica: prazoFimVotacaoEletronica,
        lancamentosOrigem: sessaoUmAta
          ? { sessaoId: sessaoUmAta.id, lancamentos: lancamentosOrigemNarrativa }
          : undefined,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      sessoesNarrativa,
      cedulasNarrativa,
      presencasNarrativa,
      itensPauta,
      itensOrigemNarrativa,
      lancamentosNarrativa,
      lancamentosOrigemNarrativa,
      prazoFimVotacaoEletronica,
    ],
    '',
  )

  // Fatia 2a: narrativa do MODO ENCERRAMENTO — mesmos dados, parâmetros
  // aditivos (modoEncerramento + intervaloInicioIso = INSTALAÇÃO da assembleia
  // em sessão permanente, Sessão 1 de 16/10/2026 19h30 BRT). O intervalo
  // 16/10 → prazo_fim_votacao_eletronica (15/12 20h) é narrado no bloco
  // "Do intervalo e da coleta eletrônica", que entra ANTES das sessões.
  // A continuação (modoAta='padrao') permanece EXATAMENTE como validada
  // (v0.0.412–v0.0.424): mesmos parâmetros, sem bloco novo.
  const narrativaSessoesHtmlEncerramento = useAsyncMemo<string>(
    async () =>
      await montarNarrativaSessoes({
        sessoes: sessoesNarrativa,
        cedulas: cedulasNarrativa,
        presencas: presencasNarrativa,
        itens: [...itensPauta, ...itensOrigemNarrativa],
        lancamentos: lancamentosNarrativa,
        sessoesIncluidas: sessoesAtaPadrao.length ? sessoesAtaPadrao.map((s) => s.id) : undefined,
        ateDataIso: '2026-11-16T23:59:59Z',
        prazoFimVotacaoEletronica: prazoFimVotacaoEletronica,
        lancamentosOrigem: sessaoUmAta
          ? { sessaoId: sessaoUmAta.id, lancamentos: lancamentosOrigemNarrativa }
          : undefined,
        modoEncerramento: true,
        // Fatia 2b — SESSÃO DE ENCERRAMENTO: a última sessão do escopo
        // (Sessão 3 de 15/12/2026 no caso real) — id alimenta o bloco
        // "Sessão de encerramento" e encerramento_em alimenta o fechamento
        // registral (cláusula final, antes do local/data e das assinaturas).
        sessaoEncerramentoId: sessoesNarrativa.length
          ? sessoesNarrativa[sessoesNarrativa.length - 1].id
          : undefined,
        encerramentoAssembleiaIso: sessoesNarrativa.length
          ? sessoesNarrativa[sessoesNarrativa.length - 1].encerramento_em || undefined
          : undefined,
        // Fatia 2a — INÍCIO DA COLETA: a assembleia em sessão permanente começa
        // na INSTALAÇÃO (Sessão 1, 16/10/2026 19h30) — o sistema de votação
        // remota está aberto desde lá; a data da Sessão 2 (16/11) só marca a
        // suspensão. BRT = UTC-3 em ambas as datas (sem DST em 2026) — o
        // instante 16/10 19h30 BRT é 2026-10-16T22:30Z.
        intervaloInicioIso: '2026-10-16T22:30:00Z',
        // Fatia 3 — HASH DE INTEGRIDADE DA URNA no bloco "Da apuração final
        // consolidada do resultado" (mesmo hash do boletim/quadro da ata).
        hashUrna: hashRaizUrna || deliberacaoAtiva?.hash_raiz || undefined,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      sessoesNarrativa,
      cedulasNarrativa,
      presencasNarrativa,
      itensPauta,
      itensOrigemNarrativa,
      lancamentosNarrativa,
      lancamentosOrigemNarrativa,
      prazoFimVotacaoEletronica,
      hashRaizUrna,
      deliberacaoAtiva?.hash_raiz,
    ],
    '',
  )

  const narrativaSessoesHtmlModo =
    modoAta === 'padrao' ? narrativaSessoesHtml : narrativaSessoesHtmlEncerramento

  // v0.0.402 — mesma separação do PDF e da impressão: corpo → narrativa por
  // sessão → (quadro criptográfico) → LOCAL E DATA → assinaturas, sem nada
  // entre o local/data e as assinaturas. O bloco gravado no fim do
  // conteudo_html (após a lista de anexos) é extraído pelo separador e
  // renderizado imediatamente antes do rodapé de assinaturas do preview.
  const partesCorpoPreview = useMemo(
    () =>
      separarPartesCorpoAta(
        sanitizeHtml(conteudoHtml),
        narrativaSessoesHtmlModo ? sanitizeHtml(narrativaSessoesHtmlModo) : undefined,
      ),
    [conteudoHtml, narrativaSessoesHtmlModo],
  )

  // Dados para PDF / Impressão A4
  const dadosPdf: DadosAtaPdf = useMemo(
    () => ({
      nomeCondominio,
      logoUrl,
      titulo: tituloAta,
      cabecalhoTag,
      cabecalhoCondominio,
      cabecalhoSubtitulo,
      alinhamentoCorpo,
      recuoParagrafo,
      subtitulo: subtituloDocumento,
      conteudoHtml: sanitizeHtml(conteudoHtml),
      narrativaSessoesHtml: narrativaSessoesHtmlModo
        ? sanitizeHtml(narrativaSessoesHtmlModo)
        : undefined,
      // Fatia 2a: narrativaSessoesHtmlModo já cobre os dois modos (continuação
      // usa narrativaSessoesHtml; encerramento usa narrativaSessoesHtmlEncerramento).
      status: statusAta,
      hashAta,
      hashRaizUrna: hashRaizUrna || deliberacaoAtiva?.hash_raiz || null,
      dataPublicacao,

      presidenteNome: presidenteNome || deliberacaoAtiva?.mesa_presidente_nome || '',
      presidenteCpf: formatarCpf(presidenteCpf || deliberacaoAtiva?.mesa_presidente_cpf || ''),
      presidenteFormato,
      presidenteAssinaturaVisual,
      presidenteAssinaturaTexto,
      presidenteAssinadoEm,
      presidenteHash,

      secretarioNome: secretarioNome || deliberacaoAtiva?.mesa_secretario_nome || '',
      secretarioCpf: formatarCpf(secretarioCpf || deliberacaoAtiva?.mesa_secretario_cpf || ''),
      secretarioFormato,
      secretarioAssinaturaVisual,
      secretarioAssinaturaTexto,
      secretarioAssinadoEm,
      secretarioHash,
    }),
    [
      nomeCondominio,
      logoUrl,
      tituloAta,
      subtituloDocumento,
      cabecalhoTag,
      cabecalhoCondominio,
      cabecalhoSubtitulo,
      alinhamentoCorpo,
      recuoParagrafo,
      conteudoHtml,
      narrativaSessoesHtml,
      narrativaSessoesHtmlEncerramento,
      statusAta,
      // narrativa é derivada de fonte somente leitura; incluir no memo
      sessoesNarrativa,
      cedulasNarrativa,
      presencasNarrativa,
      lancamentosNarrativa,
      itensPauta,
      hashAta,
      hashRaizUrna,
      deliberacaoAtiva,
      dataPublicacao,
      presidenteNome,
      presidenteCpf,
      presidenteFormato,
      presidenteAssinaturaVisual,
      presidenteAssinaturaTexto,
      presidenteAssinadoEm,
      presidenteHash,
      secretarioNome,
      secretarioCpf,
      secretarioFormato,
      secretarioAssinaturaVisual,
      secretarioAssinaturaTexto,
      secretarioAssinadoEm,
      secretarioHash,
    ],
  )

  if (carregando) {
    return (
      <div className="flex min-h-[400px] items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <Loader2 className="h-8 w-8 animate-spin text-cyan-700" />
          <p className="text-xs font-medium text-slate-600">
            Carregando Módulo de Ata da Assembleia...
          </p>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {/* Barra de Topo com Seleção de Deliberação e Indicador de Autosave */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
        <div className="flex-1 space-y-1">
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-cyan-800">
              Módulo da Mesa Diretora
            </span>
            <Badge
              variant="outline"
              className={`text-[10px] uppercase font-bold ${
                statusAta === 'publicada'
                  ? 'border-emerald-500 text-emerald-700 bg-emerald-50'
                  : statusAta === 'assinada'
                    ? 'border-blue-500 text-blue-700 bg-blue-50'
                    : 'border-amber-500 text-amber-700 bg-amber-50'
              }`}
            >
              {statusAta === 'publicada'
                ? 'Publicada aos Condôminos'
                : statusAta === 'assinada'
                  ? 'Assinada pela Mesa'
                  : 'Rascunho em Elaboração'}
            </Badge>
          </div>
          <h2 className="text-xl font-bold tracking-tight text-slate-900 flex items-center gap-2">
            <FileText className="h-5 w-5 text-cyan-700" />
            {modoAta === 'encerramento'
              ? 'Ata de Encerramento da Assembleia'
              : 'Ata de Continuação da Assembleia'}
          </h2>
          <p className="text-xs text-slate-500">
            Geração assistida por IA, editor rich text Tiptap, salvamento contínuo e assinaturas
            eletrônicas da mesa.
          </p>
        </div>

        {/* Seletor de modo da ata (fatia 1): continuação vs encerramento */}
        <div className="shrink-0">
          <Label
            className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold mb-1 block"
            id="rotulo-modo-ata"
          >
            Modo da Ata
          </Label>
          <div
            role="group"
            aria-labelledby="rotulo-modo-ata"
            className="flex rounded-lg border border-slate-300 overflow-hidden"
          >
            <Button
              type="button"
              aria-pressed={modoAta === 'padrao'}
              onClick={() => handleTrocarModo('padrao')}
              className={`h-9 rounded-none border-0 text-xs font-semibold ${
                modoAta === 'padrao'
                  ? 'bg-cyan-700 text-white hover:bg-cyan-800'
                  : 'bg-white text-slate-600 hover:bg-slate-100'
              }`}
            >
              Ata de continuação
            </Button>
            <Button
              type="button"
              aria-pressed={modoAta === 'encerramento'}
              onClick={() => handleTrocarModo('encerramento')}
              className={`h-9 rounded-none border-0 text-xs font-semibold ${
                modoAta === 'encerramento'
                  ? 'bg-cyan-700 text-white hover:bg-cyan-800'
                  : 'bg-white text-slate-600 hover:bg-slate-100'
              }`}
            >
              Ata de encerramento
            </Button>
          </div>
        </div>

        {/* Seletor de Assembleia */}
        <div className="flex items-center gap-2 shrink-0">
          <div className="w-64 sm:w-80">
            <Label className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold mb-1 block">
              Assembleia Selecionada
            </Label>
            <Select value={deliberacaoAtiva?.id || ''} onValueChange={(val) => carregarDados(val)}>
              <SelectTrigger className="text-xs h-9 bg-slate-50 border-slate-300">
                <SelectValue placeholder="Selecione a assembleia" />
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
        </div>
      </div>

      {deliberacaoAtiva ? (
        <div className="space-y-6">
          {/* Alerta de Assinatura Desatualizada */}
          {assinaturaDesatualizada && (
            <div className="p-3.5 bg-amber-50 border-2 border-amber-300 rounded-lg flex items-start gap-3 text-amber-900 shadow-xs">
              <AlertTriangle className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
              <div className="text-xs space-y-1">
                <p className="font-bold">Atenção: Assinatura da Mesa Desatualizada</p>
                <p className="text-amber-800">
                  O teor da ata foi modificado após ter sido assinado pela mesa. Para assegurar a
                  validade jurídica, é necessário recolher novamente as assinaturas eletrônicas do
                  Presidente e Secretário(a).
                </p>
              </div>
            </div>
          )}

          {/* Barra de Ações Rápidas: Autosave, Impressão, Download, Publicação */}
          <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-50 p-3 rounded-lg border border-slate-200 text-xs">
            {/* Status do Autosave */}
            <div className="flex items-center gap-2 text-slate-600">
              {autosaveStatus === 'saving' ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-cyan-600" />
                  <span>Salvando alterações automaticamente...</span>
                </>
              ) : autosaveStatus === 'saved' ? (
                <>
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                  <span>
                    Salvo automaticamente às <strong>{ultimoSalvoHora}</strong>
                  </span>
                </>
              ) : autosaveStatus === 'pending' ? (
                <>
                  <Clock className="h-3.5 w-3.5 text-amber-600" />
                  <span>Alterações pendentes de salvamento...</span>
                </>
              ) : autosaveStatus === 'error' ? (
                <>
                  <AlertTriangle className="h-3.5 w-3.5 text-red-600" />
                  <span className="text-red-700 font-medium">
                    Erro ao salvar rascunho automaticamente
                  </span>
                </>
              ) : (
                <>
                  <Save className="h-3.5 w-3.5 text-slate-400" />
                  <span>Pronto para edição</span>
                </>
              )}
            </div>

            {/* Botões de Ação */}
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => persistirAtaNoBanco(false)}
                disabled={salvandoManual}
                className="text-xs h-8 gap-1.5 bg-white border-slate-300"
              >
                {salvandoManual ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Save className="h-3.5 w-3.5 text-slate-600" />
                )}
                Salvar Rascunho
              </Button>

              {/* Protocolo "Impressão limpa (sem assinatura eletrônica)" */}
              <Select
                value={tipoGeracao}
                onValueChange={(val) => setTipoGeracao(val as TipoGeracaoPdf)}
              >
                <SelectTrigger
                  className="w-64 text-xs h-8 bg-white border-slate-300"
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
                variant="outline"
                size="sm"
                onClick={() =>
                  imprimirOuBaixarPdfAta(
                    tipoGeracao === 'impressao_limpa'
                      ? { ...dadosPdf, impressaoLimpa: true }
                      : dadosPdf,
                  )
                }
                className="text-xs h-8 gap-1.5 bg-white border-slate-300"
              >
                <Printer className="h-3.5 w-3.5 text-slate-700" />
                Imprimir / PDF
              </Button>

              <Button
                variant="outline"
                size="sm"
                disabled={enviandoZapsign}
                onClick={handleEnviarZapSign}
                className="text-xs h-8 gap-1.5 bg-[#F3F7FC] border-[#0066FF]/30 text-[#002B5E] hover:bg-[#0066FF]/10 font-semibold shadow-xs"
              >
                {enviandoZapsign ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0066FF]" />
                ) : (
                  <FileSignature className="h-3.5 w-3.5 text-[#0066FF]" />
                )}
                Enviar para assinatura (ZapSign)
              </Button>

              <Button
                variant="outline"
                size="sm"
                onClick={() => navigate(`/mesa/ata/imprimir/${deliberacaoAtiva.id}`)}
                className="text-xs h-8 gap-1.5 bg-white border-slate-300"
                title="Abrir página dedicada em formato A4"
              >
                <ExternalLink className="h-3.5 w-3.5 text-slate-700" />
                Visão A4 Dedicada
              </Button>

              {statusAta !== 'publicada' ? (
                <Button
                  size="sm"
                  onClick={() => setModalPublicarAberto(true)}
                  className="bg-emerald-700 hover:bg-emerald-800 text-white text-xs h-8 gap-1.5"
                >
                  <Send className="h-3.5 w-3.5" />
                  Publicar Ata aos Condôminos
                </Button>
              ) : (
                <Badge className="bg-emerald-100 text-emerald-800 border-emerald-300 text-xs py-1 px-2.5">
                  ✓ Ata Publicada aos Moradores
                </Badge>
              )}

              <Button
                variant="outline"
                size="sm"
                onClick={abrirPainelWhatsapp}
                className="text-xs h-8 gap-1.5 bg-white border-emerald-300 text-emerald-700 hover:bg-emerald-50"
                title="Compor e copiar mensagem para envio manual pelo WhatsApp"
              >
                <MessageCircle className="h-3.5 w-3.5" />
                Notificar moradores por WhatsApp
              </Button>
            </div>
          </div>

          {/* Abas Principais: Entrada & Editor vs Visualização A4 */}
          <Tabs value={abaAtiva} onValueChange={setAbaAtiva} className="space-y-4">
            <TabsList className="bg-slate-200/80 p-1">
              <TabsTrigger value="editor" className="text-xs gap-1.5">
                <FileText className="h-3.5 w-3.5" /> Elaboração & Editor da Ata
              </TabsTrigger>
              <TabsTrigger value="previa" className="text-xs gap-1.5">
                <Eye className="h-3.5 w-3.5" /> Pré-Visualização Oficial A4
              </TabsTrigger>
            </TabsList>

            {/* ABA 1: ELABORAÇÃO, IA E EDITOR TIPTAP */}
            <TabsContent value="editor" className="space-y-6">
              {/* ETAPA 1: ENTRADA DE TEXTO BRUTO + IA */}
              <Card className="border-slate-300 shadow-xs bg-white">
                <CardHeader className="pb-3 border-b border-slate-100">
                  <div className="flex items-center justify-between">
                    <div>
                      <CardTitle className="text-sm font-bold text-slate-900 flex items-center gap-2">
                        <Sparkles className="h-4 w-4 text-cyan-600" /> 1. Matéria Bruta & Geração
                        por IA
                      </CardTitle>
                      <CardDescription className="text-xs text-slate-500 mt-0.5">
                        Cole ou digite os rascunhos, transcrições e anotações da mesa. A IA
                        consolidará o texto com os dados reais de presença, quórum, pautas e votos.
                      </CardDescription>
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="pt-4 space-y-3">
                  {/* Barra de Ações de Entrada: Gravar Áudio + Upload Documento */}
                  <div className="p-3 bg-slate-50/90 rounded-lg border border-slate-200/90 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold text-slate-800 flex items-center gap-1.5">
                        <Volume2 className="h-3.5 w-3.5 text-cyan-700" />
                        Métodos de Captura de Matéria Bruta:
                      </span>
                      <span className="text-[10px] text-slate-500">
                        Áudio, Documento Digitalizado ou Digitação Direta
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {/* Botão de Gravação de Áudio */}
                      {!gravandoAudio ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={handleIniciarGravacao}
                          disabled={transcrevendoAudio || extraindoDocumento || gerandoIa}
                          className="text-xs h-9 min-h-[44px] px-3 gap-1.5 bg-white border-slate-300 hover:bg-red-50 hover:border-red-300 hover:text-red-700 transition-colors"
                        >
                          <Mic className="h-4 w-4 text-red-600" />
                          Gravar Áudio da Sessão
                        </Button>
                      ) : (
                        <div className="w-full sm:w-auto flex flex-wrap items-center justify-between gap-3 bg-red-50/90 px-3 py-2 rounded-lg border border-red-300 shadow-xs">
                          <div className="flex items-center gap-2">
                            <span className="h-2.5 w-2.5 rounded-full bg-red-600 animate-ping shrink-0" />
                            <span className="text-xs font-mono font-bold text-red-700">
                              Gravando: {formatarTempo(tempoGravacaoSegundos)}
                            </span>
                          </div>

                          <div className="flex items-center gap-3">
                            <Button
                              type="button"
                              onClick={handlePararGravacao}
                              className="bg-red-600 hover:bg-red-700 text-white text-xs font-semibold h-11 min-h-[44px] px-4 gap-2 shadow-xs transition-colors"
                            >
                              <Square className="h-3.5 w-3.5 fill-current" />
                              Parar e Transcrever
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              onClick={handleSolicitarCancelarGravacao}
                              className="text-xs font-medium h-11 min-h-[44px] px-3 bg-white/80 border-slate-300 text-slate-600 hover:text-red-700 hover:bg-red-50 hover:border-red-200 transition-colors"
                            >
                              Cancelar
                            </Button>
                          </div>
                        </div>
                      )}

                      {/* Botão de Upload de Documento Digitalizado / Arquivo de Texto */}
                      <input
                        ref={inputDocumentoRef}
                        type="file"
                        accept=".pdf,.png,.jpg,.jpeg,.webp,.txt,.md"
                        className="hidden"
                        onChange={handleArquivoSelecionado}
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => inputDocumentoRef.current?.click()}
                        disabled={
                          gravandoAudio || transcrevendoAudio || extraindoDocumento || gerandoIa
                        }
                        className="text-xs h-8 gap-1.5 bg-white border-slate-300 hover:bg-cyan-50 hover:border-cyan-300 hover:text-cyan-800 transition-colors"
                      >
                        <FileUp className="h-3.5 w-3.5 text-cyan-700" />
                        Anexar Documento Digitalizado (PDF/Img/TXT)
                      </Button>

                      {/* Limpar matéria bruta se houver */}
                      {textoEntradaBruto.trim().length > 0 &&
                        !gravandoAudio &&
                        !transcrevendoAudio && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                              if (
                                window.confirm(
                                  'Deseja realmente limpar toda a matéria bruta digitada/anexada?',
                                )
                              ) {
                                setTextoEntradaBruto('')
                              }
                            }}
                            className="text-[11px] h-8 px-2 text-slate-500 hover:text-red-600 ml-auto"
                          >
                            Limpar Texto
                          </Button>
                        )}
                    </div>

                    {/* Feedback visual durante processamento de áudio ou documento */}
                    {transcrevendoAudio && (
                      <div className="flex items-center gap-2 p-2 bg-cyan-50 rounded border border-cyan-200 text-xs text-cyan-900">
                        <Loader2 className="h-4 w-4 animate-spin text-cyan-700 shrink-0" />
                        <span>
                          Transcrevendo áudio gravado via inteligência artificial... Aguarde.
                        </span>
                      </div>
                    )}

                    {extraindoDocumento && (
                      <div className="flex items-center gap-2 p-2 bg-cyan-50 rounded border border-cyan-200 text-xs text-cyan-900">
                        <Loader2 className="h-4 w-4 animate-spin text-cyan-700 shrink-0" />
                        <span>
                          Extraindo conteúdo do documento{' '}
                          <strong>{nomeArquivoProcessando || 'selecionado'}</strong>... Aguarde.
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <Label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                        <span>
                          Rascunhos, Notas de Debate e Transcrição da Assembleia (Fonte Primária):
                        </span>
                        {textoEntradaBruto.trim().length > 0 && (
                          <Badge
                            variant="outline"
                            className="text-[10px] bg-cyan-50 border-cyan-200 text-cyan-800 font-normal"
                          >
                            {textoEntradaBruto.trim().length} caracteres fornecidos
                          </Badge>
                        )}
                      </Label>
                    </div>
                    <Textarea
                      placeholder="Ex: A assembleia iniciou com a palavra do Presidente. Houve debate acalorado sobre a reforma da guarita e os condôminos aprovaram o orçamento número 2. Foram registradas manifestações dos moradores sobre a taxa de condomínio... (Você também pode gravar áudio ou anexar documento acima)"
                      value={textoEntradaBruto}
                      onChange={(e) => setTextoEntradaBruto(e.target.value)}
                      rows={7}
                      disabled={gerandoIa}
                      className="text-xs font-mono bg-slate-50/50 resize-y border-slate-300 focus:bg-white"
                    />
                    <p className="text-[11px] text-cyan-900 bg-cyan-50/70 p-2 rounded border border-cyan-100 flex items-start gap-1.5">
                      <Sparkles className="h-3.5 w-3.5 text-cyan-700 shrink-0 mt-0.5" />
                      <span>
                        <strong>Fonte Primária dos Debates:</strong> A IA prioriza todo o conteúdo
                        deste campo (seja digitado, gravado por voz ou extraído de documentos) para
                        redigir a narrativa fática dos trabalhos, mantendo as intervenções e nomes
                        de condôminos.
                      </span>
                    </p>
                  </div>

                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                    <p className="text-[11px] text-slate-500">
                      O agente inteligente incorporará automaticamente a qualificação da Mesa
                      Diretora, a lista de presença (física e remota) e a apuração da urna.
                    </p>
                    <Button
                      type="button"
                      onClick={handleGerarAtaIa}
                      disabled={gerandoIa}
                      className="bg-cyan-700 hover:bg-cyan-800 text-white text-xs h-9 gap-2 shrink-0 shadow-xs"
                    >
                      {gerandoIa ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin text-cyan-200" />
                          Redigindo Ata com IA (Aguarde)...
                        </>
                      ) : (
                        <>
                          <Sparkles className="h-4 w-4 text-cyan-200" />
                          {conteudoHtml.trim().length > 0
                            ? 'Regenerar Ata com IA'
                            : 'Gerar Ata com IA'}
                        </>
                      )}
                    </Button>
                  </div>
                </CardContent>
              </Card>

              {/* ETAPA 2: EDITOR DE TEXTO FORMATADO TIPTAP */}
              <Card className="border-slate-300 shadow-xs bg-white">
                <CardHeader className="pb-3 border-b border-slate-100">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <CardTitle className="text-sm font-bold text-slate-900 flex items-center gap-2">
                        <FileText className="h-4 w-4 text-cyan-700" /> 2. Editor da Ata de
                        Assembleia (Tiptap Rich Text)
                      </CardTitle>
                      <CardDescription className="text-xs text-slate-500 mt-0.5">
                        Edite o texto formal conforme a soberania da mesa diretora antes de colher
                        as assinaturas eletrônicas.
                      </CardDescription>
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="pt-4 space-y-4">
                  {/* Título da Ata */}
                  <div className="space-y-1">
                    <Label className="text-xs font-semibold text-slate-700">
                      Título Formal do Documento:
                    </Label>
                    <Input
                      type="text"
                      value={tituloAta}
                      onChange={(e) => setTituloAta(e.target.value)}
                      placeholder="Ex: ATA DA ASSEMBLEIA GERAL ORDINÁRIA DE 25 DE MARÇO DE 2026"
                      className="text-xs font-semibold h-9 bg-slate-50"
                    />
                  </div>

                  {/* Cabeçalho editável do PDF (tag, condomínio e subtítulo) */}
                  <div className="rounded-md border border-slate-200 bg-slate-50/60 p-3 space-y-3">
                    <div>
                      <Label className="text-xs font-semibold text-slate-700">
                        Cabeçalho — 1ª linha (etiqueta):
                      </Label>
                      <Input
                        type="text"
                        value={cabecalhoTag}
                        onChange={(e) => setCabecalhoTag(e.target.value)}
                        placeholder="Ex: ATA DE ASSEMBLEIA GERAL EXTRAORDINÁRIA"
                        className="text-xs h-9 bg-white mt-1"
                      />
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <Label className="text-xs font-semibold text-slate-700">
                          Cabeçalho — 2ª linha (nome do condomínio):
                        </Label>
                        <Input
                          type="text"
                          value={cabecalhoCondominio}
                          onChange={(e) => setCabecalhoCondominio(e.target.value)}
                          placeholder="Vazio = linha não é impressa"
                          className="text-xs h-9 bg-white mt-1"
                        />
                      </div>
                      <div>
                        <Label className="text-xs font-semibold text-slate-700">
                          Cabeçalho — 3ª linha (subtítulo):
                        </Label>
                        <Input
                          type="text"
                          value={cabecalhoSubtitulo}
                          onChange={(e) => setCabecalhoSubtitulo(e.target.value)}
                          placeholder="Vazio = linha não é impressa"
                          className="text-xs h-9 bg-white mt-1"
                        />
                      </div>
                    </div>
                    <p className="text-[11px] text-slate-500">
                      As linhas em branco ficam de fora do PDF — a logomarca e o rodapé já
                      identificam a origem do documento.
                    </p>
                  </div>

                  {/* Configuração de impressão do corpo, por ata (migration 0046) */}
                  <div className="rounded-md border border-slate-200 bg-slate-50/60 p-3">
                    <Label className="text-xs font-semibold text-slate-700">
                      Impressão do corpo do texto:
                    </Label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-1">
                      <div>
                        <Label className="text-[11px] font-medium text-slate-500">
                          Alinhamento:
                        </Label>
                        <select
                          aria-label="Alinhamento do corpo do texto"
                          value={alinhamentoCorpo}
                          onChange={(e) =>
                            setAlinhamentoCorpo(
                              e.target.value === 'esquerda' ? 'esquerda' : 'justificado',
                            )
                          }
                          className="text-xs h-9 bg-white border border-slate-300 rounded-md px-2 mt-1 w-full"
                        >
                          <option value="justificado">Justificado</option>
                          <option value="esquerda">Esquerda</option>
                        </select>
                      </div>
                      <div>
                        <Label className="text-[11px] font-medium text-slate-500">
                          Recuo na primeira linha de cada parágrafo:
                        </Label>
                        <select
                          aria-label="Recuo de parágrafo"
                          value={recuoParagrafo}
                          onChange={(e) =>
                            setRecuoParagrafo(e.target.value === 'sem' ? 'sem' : 'com')
                          }
                          className="text-xs h-9 bg-white border border-slate-300 rounded-md px-2 mt-1 w-full"
                        >
                          <option value="com">Com recuo</option>
                          <option value="sem">Sem recuo</option>
                        </select>
                      </div>
                    </div>
                    <p className="text-[11px] text-slate-500 mt-2">
                      Vale para o PDF desta ata (inclusive Impressão limpa). Atas antigas sem essa
                      escolha continuam imprimindo justificadas e com recuo, como sempre.
                    </p>
                  </div>

                  {/* Subtítulo do documento (doc-headline, abaixo do título) */}
                  <div>
                    <Label className="text-xs font-semibold text-slate-700">
                      Subtítulo do documento (linha abaixo do título):
                    </Label>
                    <Input
                      type="text"
                      value={subtituloDocumento}
                      onChange={(e) => setSubtituloDocumento(e.target.value)}
                      placeholder="Ex: Assembleia Geral de Condôminos • Convocação Editalícia — vazio = linha não é impressa"
                      className="text-xs h-9 bg-white mt-1"
                    />
                    <p className="text-[11px] text-slate-500">
                      Apagando o conteúdo, a linha abaixo do título some do PDF impresso.
                    </p>
                  </div>

                  {/* Editor Tiptap */}
                  <div className="space-y-1">
                    <Label className="text-xs font-semibold text-slate-700">Corpo da Ata:</Label>
                    <RichTextEditor
                      value={conteudoHtml}
                      onChange={(html) => setConteudoHtml(html)}
                      minHeight="420px"
                      placeholder="O texto estruturado da ata aparecerá aqui para você ler, editar e formatar..."
                    />
                  </div>
                </CardContent>
              </Card>

              {/* ETAPA 3: INTEGRAÇÃO ZAPSIGN / ASSINATURA ELETRÔNICA EXTERNA */}
              <Card className="border-[#002B5E]/20 shadow-xs bg-white overflow-hidden">
                <CardHeader className="pb-3 border-b border-slate-100 bg-[#F3F7FC]/70">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <CardTitle className="text-sm font-bold text-[#002B5E] flex items-center gap-2">
                        <FileSignature className="h-4 w-4 text-[#0066FF]" /> Assinatura Digital e
                        Eletrônica (ZapSign)
                      </CardTitle>
                      <CardDescription className="text-xs text-[#5A6B82] mt-0.5">
                        Envio da ata para signatários da mesa com links exclusivos de assinatura,
                        validação jurídica e retorno via webhook.
                      </CardDescription>
                    </div>

                    <div className="flex items-center gap-2">
                      <Badge
                        className={`text-[11px] font-semibold px-2.5 py-0.5 ${
                          zapsignStatus === 'signed'
                            ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                            : zapsignStatus === 'pending' || zapsignStatus === 'aguardando'
                              ? 'bg-blue-100 text-blue-800 border-blue-300'
                              : zapsignModoAssinatura === 'manual_impressao'
                                ? 'bg-amber-100 text-amber-800 border-amber-300'
                                : 'bg-slate-100 text-slate-700 border-slate-300'
                        }`}
                      >
                        {zapsignStatus === 'signed'
                          ? '✓ Ata Assinada (ZapSign)'
                          : zapsignStatus === 'pending' || zapsignStatus === 'aguardando'
                            ? '⏳ Aguardando Signatários'
                            : zapsignModoAssinatura === 'manual_impressao'
                              ? 'Fallback: Impressão Manual'
                              : 'Não enviada à ZapSign'}
                      </Badge>

                      <Button
                        type="button"
                        size="sm"
                        disabled={enviandoZapsign}
                        onClick={handleEnviarZapSign}
                        className="bg-[#002B5E] hover:bg-[#002B5E]/90 text-white text-xs h-8 gap-1.5 shadow-xs"
                      >
                        {enviandoZapsign ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Send className="h-3.5 w-3.5" />
                        )}
                        {zapsignDocToken
                          ? 'Reenviar / Atualizar ZapSign'
                          : 'Enviar para assinatura (ZapSign)'}
                      </Button>
                    </div>
                  </div>
                </CardHeader>

                <CardContent className="pt-4 space-y-4">
                  {/* Alerta de Fallback Manual */}
                  {zapsignModoAssinatura === 'manual_impressao' && (
                    <div className="p-3.5 rounded-lg border border-amber-300 bg-amber-50/80 text-amber-950 text-xs space-y-2">
                      <div className="flex items-center gap-2 font-bold text-amber-900">
                        <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0" />
                        Modo de Contingência Ativo: Assinatura Manual Impressa
                      </div>
                      <p className="text-amber-800 leading-relaxed">
                        A integração ZapSign não possui token cadastrado ou o serviço externo está
                        indisponível. O documento foi configurado no modo{' '}
                        <strong>manual_impressao</strong>: gere o PDF pela impressão oficial para
                        colher as assinaturas físicas a caneta. O PDF gerado incluirá uma tarja de
                        advertência explícita, sem selo eletrônico.
                      </p>
                      <div className="pt-1">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            const dadosPdfManual: DadosAtaPdf = {
                              ...dadosPdf,
                              viaAssinaturaManual: true,
                              motivoFallbackManual:
                                'ZapSign não configurada — contingência manual ativada',
                            }
                            imprimirOuBaixarPdfAta(dadosPdfManual)
                          }}
                          className="bg-white border-amber-300 text-amber-900 hover:bg-amber-100 text-xs h-8 gap-1.5"
                        >
                          <Printer className="h-3.5 w-3.5" /> Imprimir Documento com Tarja Manual
                        </Button>
                      </div>
                    </div>
                  )}

                  {/* Detalhes do Documento ZapSign quando criado */}
                  {zapsignDocToken && (
                    <div className="space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                        <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                          <span className="text-[10px] uppercase font-bold text-slate-500 block">
                            Token do Documento ZapSign
                          </span>
                          <span className="font-mono text-[11px] text-[#002B5E] break-all font-semibold">
                            {zapsignDocToken}
                          </span>
                        </div>

                        <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                          <span className="text-[10px] uppercase font-bold text-slate-500 block">
                            Status do Processo
                          </span>
                          <span className="font-semibold text-slate-800 capitalize">
                            {zapsignStatus || 'Aguardando'}
                          </span>
                          {zapsignAssinadoEm && (
                            <span className="text-[10px] text-slate-500 block mt-0.5">
                              Concluído em: {new Date(zapsignAssinadoEm).toLocaleString('pt-BR')}
                            </span>
                          )}
                        </div>

                        <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 flex flex-col justify-between">
                          <div>
                            <span className="text-[10px] uppercase font-bold text-slate-500 block">
                              PDF Assinado / Hash
                            </span>
                            {zapsignPdfHash ? (
                              <span className="font-mono text-[10px] text-emerald-800 truncate block">
                                {zapsignPdfHash.slice(0, 20)}...
                              </span>
                            ) : (
                              <span className="text-[11px] text-slate-500">
                                Aguardando assinaturas
                              </span>
                            )}
                          </div>
                          {zapsignPdfUrl && (
                            <a
                              href={zapsignPdfUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 text-[11px] text-[#0066FF] hover:underline font-semibold mt-1"
                            >
                              <ExternalLink className="h-3 w-3" /> Abrir PDF Oficial Assinado
                            </a>
                          )}
                        </div>
                      </div>

                      {/* Tabela de Signatários e Links de Assinatura */}
                      {zapsignSignatarios && zapsignSignatarios.length > 0 && (
                        <div className="border border-slate-200 rounded-lg overflow-hidden">
                          <div className="bg-slate-100/80 px-3.5 py-2 border-b border-slate-200 text-xs font-bold text-slate-800 flex items-center justify-between">
                            <span>Links de Assinatura dos Signatários</span>
                            <span className="text-[11px] text-slate-500 font-normal">
                              Compartilhe com cada membro da mesa
                            </span>
                          </div>
                          <div className="divide-y divide-slate-100">
                            {zapsignSignatarios.map((sig, idx) => (
                              <div
                                key={idx}
                                className="p-3 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                              >
                                <div className="space-y-0.5">
                                  <div className="flex items-center gap-2">
                                    <span className="font-semibold text-slate-900">{sig.nome}</span>
                                    {sig.signed ? (
                                      <Badge className="bg-emerald-100 text-emerald-800 text-[10px] border-emerald-300">
                                        ✓ Assinou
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
                                    <span className="text-[11px] text-slate-500">
                                      {sig.email || ''} {sig.telefone ? `• ${sig.telefone}` : ''}
                                    </span>
                                  )}
                                </div>

                                {sig.sign_url ? (
                                  <div className="flex flex-col items-stretch sm:items-end gap-1.5 shrink-0">
                                    <span
                                      className="text-[10px] font-mono text-slate-500 break-all max-w-full sm:max-w-xs"
                                      title={sig.sign_url}
                                    >
                                      {sig.sign_url}
                                    </span>
                                    <div className="flex items-center gap-2">
                                      <Button
                                        type="button"
                                        variant="outline"
                                        size="sm"
                                        onClick={() => {
                                          navigator.clipboard.writeText(sig.sign_url || '')
                                          toast({
                                            title: 'Link copiado!',
                                            description: `Link de assinatura de ${sig.nome} copiado para a área de transferência.`,
                                          })
                                        }}
                                        className="text-xs h-7 gap-1 border-slate-300"
                                      >
                                        <Copy className="h-3 w-3" /> Copiar Link
                                      </Button>
                                      <a
                                        href={sig.sign_url}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#0066FF] hover:bg-[#0052cc] text-white text-xs font-medium h-7"
                                      >
                                        <ExternalLink className="h-3 w-3" /> Assinar Agora
                                      </a>
                                    </div>
                                  </div>
                                ) : (
                                  <span className="text-[11px] text-slate-400 italic">
                                    Link enviado diretamente por e-mail/WhatsApp
                                  </span>
                                )}
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {!zapsignDocToken && zapsignModoAssinatura !== 'manual_impressao' && (
                    <div className="p-3 text-xs text-slate-600 bg-slate-50 rounded-lg border border-slate-200">
                      Clique no botão <strong>"Enviar para assinatura (ZapSign)"</strong> acima para
                      submeter a ata à ZapSign. Se as credenciais estiverem configuradas em{' '}
                      <em>Configurações do Condomínio</em>, os links de assinatura serão gerados
                      imediatamente; caso contrário, o sistema ativa a contingência para assinatura
                      física a caneta.
                    </div>
                  )}
                </CardContent>
              </Card>

              {/* ETAPA 3: ASSINATURA ELETRÔNICA DA MESA DIRETORA */}
              <Card className="border-slate-300 shadow-xs bg-white">
                <CardHeader className="pb-3 border-b border-slate-100">
                  <CardTitle className="text-sm font-bold text-slate-900 flex items-center gap-2">
                    <ShieldCheck className="h-4 w-4 text-cyan-700" /> 3. Assinaturas Eletrônicas da
                    Mesa Diretora
                  </CardTitle>
                  <CardDescription className="text-xs text-slate-500 mt-0.5">
                    Conforme o Código Civil e a convenção, a ata deve ser assinada pelo Presidente e
                    pelo(a) Secretário(a).
                  </CardDescription>
                </CardHeader>

                <CardContent className="pt-4">
                  {/* Aviso de contexto: assinatura da mesa em andamento via ZapSign */}
                  {viaZapsignAtiva && (
                    <div className="mb-4 p-3 rounded-md border border-blue-200 bg-blue-50/80 text-[11px] text-blue-900 leading-relaxed">
                      <span className="font-semibold text-blue-950 block mb-0.5">
                        Assinatura da mesa sendo colhida via ZapSign:
                      </span>
                      {zapsignStatus === 'signed'
                        ? 'A ata foi assinada eletronicamente pela ZapSign (ver aba ZapSign). A assinatura nativa abaixo é opcional/complementar — serve apenas como registro adicional colhido pela plataforma Koinon.'
                        : 'A ata foi enviada para assinatura eletrônica pela ZapSign e aguarda os signatários (ver aba ZapSign). A assinatura nativa abaixo é opcional/complementar — serve apenas como registro adicional colhido pela plataforma Koinon.'}
                    </div>
                  )}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6 p-4 bg-slate-50 border border-slate-200 rounded-lg">
                    {/* Presidente da Mesa */}
                    <div className="space-y-3 p-4 bg-white rounded-md border border-slate-200 flex flex-col justify-between">
                      <div>
                        <div className="flex items-center justify-between mb-2">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-cyan-800">
                            Presidente da Mesa
                          </span>
                          {presidenteHash && !assinaturaDesatualizada ? (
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
                          {viaZapsignAtiva && (
                            <span className="text-[9px] font-semibold uppercase tracking-wider text-blue-800 bg-blue-50 border border-blue-200 rounded px-1.5 py-0.5">
                              Via ZapSign — nativa opcional
                            </span>
                          )}
                        </div>

                        {/* Bloco Compacto Padronizado */}
                        <div className="py-2 text-center">
                          <BlocoAssinaturaCompacto
                            nome={presidenteNome || 'Presidente da Mesa'}
                            cpf={presidenteCpf}
                            cargo="Presidente da Assembleia"
                            formato={presidenteFormato}
                            assinaturaVisual={presidenteAssinaturaVisual}
                            assinaturaTexto={presidenteAssinaturaTexto}
                            larguraLinha="w-56"
                          />
                        </div>

                        {presidenteHash && (
                          <div className="mt-2 p-2 bg-emerald-50 rounded border border-emerald-200 text-[10px] text-emerald-900 font-mono space-y-0.5">
                            <p className="font-semibold">
                              Assinado em:{' '}
                              {new Date(presidenteAssinadoEm || '').toLocaleString('pt-BR', {
                                day: '2-digit',
                                month: '2-digit',
                                year: 'numeric',
                                hour: '2-digit',
                                minute: '2-digit',
                                second: '2-digit',
                              })}
                            </p>
                            <p className="truncate">Hash SHA-256: {presidenteHash}</p>
                          </div>
                        )}
                      </div>

                      <Button
                        type="button"
                        onClick={() => setModalAssinaturaMesa('presidente')}
                        variant={presidenteHash && !assinaturaDesatualizada ? 'outline' : 'default'}
                        className={`w-full text-xs h-8 gap-1.5 ${
                          presidenteHash && !assinaturaDesatualizada
                            ? 'bg-white hover:bg-slate-100 text-slate-700'
                            : 'bg-cyan-700 hover:bg-cyan-800 text-white'
                        }`}
                      >
                        <ShieldCheck className="h-3.5 w-3.5" />
                        {presidenteHash ? 'Substituir Assinatura' : 'Assinar como Presidente'}
                      </Button>
                    </div>

                    {/* Secretário(a) da Mesa */}
                    <div className="space-y-3 p-4 bg-white rounded-md border border-slate-200 flex flex-col justify-between">
                      <div>
                        <div className="flex items-center justify-between mb-2">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-cyan-800">
                            Secretário(a) da Mesa
                          </span>
                          {secretarioHash && !assinaturaDesatualizada ? (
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
                          {viaZapsignAtiva && (
                            <span className="text-[9px] font-semibold uppercase tracking-wider text-blue-800 bg-blue-50 border border-blue-200 rounded px-1.5 py-0.5">
                              Via ZapSign — nativa opcional
                            </span>
                          )}
                        </div>

                        {/* Bloco Compacto Padronizado */}
                        <div className="py-2 text-center">
                          <BlocoAssinaturaCompacto
                            nome={secretarioNome || 'Secretário(a) da Mesa'}
                            cpf={secretarioCpf}
                            cargo="Secretário(a) da Assembleia"
                            formato={secretarioFormato}
                            assinaturaVisual={secretarioAssinaturaVisual}
                            assinaturaTexto={secretarioAssinaturaTexto}
                            larguraLinha="w-56"
                          />
                        </div>

                        {secretarioHash && (
                          <div className="mt-2 p-2 bg-emerald-50 rounded border border-emerald-200 text-[10px] text-emerald-900 font-mono space-y-0.5">
                            <p className="font-semibold">
                              Assinado em:{' '}
                              {new Date(secretarioAssinadoEm || '').toLocaleString('pt-BR', {
                                day: '2-digit',
                                month: '2-digit',
                                year: 'numeric',
                                hour: '2-digit',
                                minute: '2-digit',
                                second: '2-digit',
                              })}
                            </p>
                            <p className="truncate">Hash SHA-256: {secretarioHash}</p>
                          </div>
                        )}
                      </div>

                      <Button
                        type="button"
                        onClick={() => setModalAssinaturaMesa('secretario')}
                        variant={secretarioHash && !assinaturaDesatualizada ? 'outline' : 'default'}
                        className={`w-full text-xs h-8 gap-1.5 ${
                          secretarioHash && !assinaturaDesatualizada
                            ? 'bg-white hover:bg-slate-100 text-slate-700'
                            : 'bg-cyan-700 hover:bg-cyan-800 text-white'
                        }`}
                      >
                        <ShieldCheck className="h-3.5 w-3.5" />
                        {secretarioHash ? 'Substituir Assinatura' : 'Assinar como Secretário(a)'}
                      </Button>
                    </div>
                  </div>

                  {/* Ressalva Jurídica Padronizada */}
                  <div className="mt-4 p-3 bg-slate-50 border border-slate-200 rounded-md text-[11px] text-slate-600 leading-relaxed">
                    <span className="font-semibold text-slate-900 block mb-0.5">
                      Validade Jurídica:
                    </span>
                    {viaZapsignAtiva ? (
                      <>
                        As assinaturas colhidas pela via ZapSign seguem a certificação da própria
                        ZapSign, impressa no PDF por ela devolvido. Já a via de assinatura nativa
                        abaixo, quando utilizada, consiste em assinaturas eletrônicas simples
                        coletadas pela plataforma Koinon, com integridade e tempestividade
                        auditáveis mediante carimbo SHA-256 encadeado à urna de votação, conforme o
                        Código Civil Brasileiro (arts. 1.331 e 1.350, referentes a quem lavra e
                        assina a ata).
                      </>
                    ) : (
                      <>
                        As assinaturas eletrônicas apostas nesta via são assinaturas eletrônicas
                        simples coletadas pela plataforma Koinon, com integridade e tempestividade
                        auditáveis mediante carimbo SHA-256 encadeado à urna de votação, conforme o
                        Código Civil Brasileiro (arts. 1.331 e 1.350, referentes a quem lavra e
                        assina a ata).
                      </>
                    )}
                  </div>
                </CardContent>
              </Card>
            </TabsContent>

            {/* ABA 2: PRÉ-VISUALIZAÇÃO OFICIAL FORMATO A4 */}
            <TabsContent value="previa" className="space-y-4">
              <div className="flex items-center justify-between pb-2">
                <span className="text-xs text-slate-500">
                  Visualização fidedigna de impressão em folha formato A4 institucional.
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    onClick={() =>
                      imprimirOuBaixarPdfAta(
                        tipoGeracao === 'impressao_limpa'
                          ? { ...dadosPdf, impressaoLimpa: true }
                          : dadosPdf,
                      )
                    }
                    className="bg-cyan-700 hover:bg-cyan-800 text-white text-xs h-8 gap-1.5"
                  >
                    <Printer className="h-3.5 w-3.5" /> Imprimir Documento A4
                  </Button>
                </div>
              </div>

              {/* Folha A4 renderizada */}
              <article className="max-w-[850px] mx-auto bg-white border border-slate-300 shadow-md p-8 sm:p-12 rounded-lg font-serif leading-relaxed text-slate-900">
                {/* Cabeçalho */}
                <header className="border-b-2 border-slate-900 pb-4 mb-6 font-sans">
                  <div className="flex items-center justify-between gap-4">
                    {logoUrl && (
                      <img
                        src={logoUrl}
                        alt={nomeCondominio}
                        className="h-12 w-12 object-contain"
                      />
                    )}
                    <div className="flex-1 text-center">
                      {tagCabecalho && (
                        <span className="text-[10px] uppercase tracking-widest font-bold text-cyan-800 block">
                          {tagCabecalho}
                        </span>
                      )}
                      {nomeCabecalho && (
                        <h1 className="text-lg font-bold text-slate-950 uppercase">
                          {nomeCabecalho}
                        </h1>
                      )}
                      {subtituloCabecalho && (
                        <p className="text-xs font-semibold text-slate-700 uppercase tracking-wide">
                          {subtituloCabecalho}
                        </p>
                      )}
                    </div>
                    <div className="text-right text-[11px] font-mono text-slate-600">
                      <span>Emissão:</span>
                      <br />
                      <strong>{new Date().toLocaleDateString('pt-BR')}</strong>
                    </div>
                  </div>
                </header>

                {/* Título */}
                <div className="text-center my-6 p-2 bg-slate-50 border border-slate-200 rounded font-sans">
                  <h2 className="text-sm font-bold uppercase tracking-wide text-slate-950">
                    {tituloAta || 'ATA DA ASSEMBLEIA GERAL'}
                  </h2>
                  {subtituloDocumento && (
                    <p className="mt-1 text-[11px] font-medium text-slate-700">
                      {subtituloDocumento}
                    </p>
                  )}
                </div>

                {/* Corpo da ata (sem narrativa por sessão e sem bloco de encerramento) */}
                <div className="text-justify text-xs space-y-3 font-serif leading-relaxed">
                  <SafeHtml
                    content={
                      partesCorpoPreview.corpo || '<p>Ata em elaboração pela mesa diretora.</p>'
                    }
                  />
                </div>

                {/* Narrativa por sessão (art. 1.353) — ANTES do quadro criptográfico e do local/data */}
                {partesCorpoPreview.narrativa && (
                  <div className="text-justify text-xs space-y-3 font-serif leading-relaxed">
                    <SafeHtml content={partesCorpoPreview.narrativa} />
                  </div>
                )}

                {/* Caixa Criptográfica Padronizada Koinon */}
                <div className="mt-8 p-4 bg-gradient-to-br from-[#F3F7FC] to-white border border-[#0066FF] rounded-lg text-slate-800 space-y-2.5 font-sans shadow-sm">
                  <div className="flex items-center justify-between border-b border-blue-100 pb-2">
                    <p className="font-bold text-xs uppercase tracking-wider text-[#002B5E] flex items-center gap-1.5">
                      <ShieldCheck className="h-4 w-4 text-[#0066FF]" />
                      Certificação e Integridade Criptográfica (SHA-256)
                    </p>
                    <span className="text-[10px] font-bold text-[#0066FF] font-mono tracking-wider">
                      KOINON
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                    <div className="bg-white/80 border border-slate-200 rounded p-2">
                      <span className="block text-[10px] font-bold uppercase text-slate-500">
                        Hash Raiz da Urna
                      </span>
                      <span className="font-mono text-[11px] text-[#002B5E] break-all">
                        {hashRaizUrna ||
                          deliberacaoAtiva.hash_raiz ||
                          'Em consolidação no encerramento'}
                      </span>
                    </div>

                    <div className="bg-white/80 border border-slate-200 rounded p-2">
                      <span className="block text-[10px] font-bold uppercase text-slate-500">
                        Status da Homologação
                      </span>
                      <span className="font-sans text-[11px] font-medium text-[#002B5E]">
                        {hashAta
                          ? 'Ata assinada e selada pela Mesa Diretora'
                          : 'Minuta aguardando assinatura da Mesa'}
                      </span>
                    </div>
                  </div>

                  {hashAta && (
                    <div className="bg-white border border-slate-300 rounded p-2.5 space-y-1">
                      <div className="flex items-center justify-between text-[10px] font-bold uppercase text-[#002B5E]">
                        <span>Carimbo SHA-256 da Ata Homologada</span>
                        <span className="font-mono text-slate-500 text-[9px]">256-bit Digest</span>
                      </div>
                      <div className="font-mono text-[11px] text-[#002B5E] break-all bg-slate-50 p-2 rounded border border-slate-200 font-semibold tracking-wide">
                        {hashAta}
                      </div>
                    </div>
                  )}

                  <p className="text-[10px] text-slate-500 leading-relaxed">
                    Esta ata foi lavrada sob a responsabilidade da Mesa Diretora eleita, com
                    validade jurídica e integridade garantida por assinatura eletrônica e trilha de
                    auditoria digital encadeada.
                  </p>
                </div>

                {/* Encerramento registral: LOCAL E DATA imediatamente antes das
                    assinaturas — nenhum elemento entre eles (v0.0.402) */}
                {partesCorpoPreview.encerramento && (
                  <div className="mt-10 text-justify text-xs space-y-3 font-serif leading-relaxed">
                    <SafeHtml content={partesCorpoPreview.encerramento} />
                  </div>
                )}

                {/* Bloco de Assinaturas da Mesa */}
                <footer className="mt-10 font-sans">
                  <div className="grid grid-cols-2 gap-8 text-center pt-4">
                    <BlocoAssinaturaCompacto
                      nome={presidenteNome || 'Presidente da Mesa'}
                      cpf={presidenteCpf}
                      cargo="Presidente da Assembleia"
                      formato={presidenteFormato}
                      assinaturaVisual={presidenteAssinaturaVisual}
                      assinaturaTexto={presidenteAssinaturaTexto}
                      larguraLinha="w-60"
                    />

                    <BlocoAssinaturaCompacto
                      nome={secretarioNome || 'Secretário(a) da Mesa'}
                      cpf={secretarioCpf}
                      cargo="Secretário(a) da Assembleia"
                      formato={secretarioFormato}
                      assinaturaVisual={secretarioAssinaturaVisual}
                      assinaturaTexto={secretarioAssinaturaTexto}
                      larguraLinha="w-60"
                    />
                  </div>
                </footer>
              </article>
            </TabsContent>
          </Tabs>
        </div>
      ) : (
        <Card className="p-8 text-center border-slate-200">
          <p className="text-xs text-slate-500">Nenhuma assembleia ativa ou cadastrada.</p>
        </Card>
      )}

      {/* MODAL DE ASSINATURA ELETRÔNICA REUTILIZADO */}
      <ModalAssinaturaEletronica
        aberto={modalAssinaturaMesa !== null}
        onOpenChange={(aberto) => !aberto && setModalAssinaturaMesa(null)}
        tituloDocumento={tituloAta || 'Ata da Assembleia Geral'}
        subtitulo={
          modalAssinaturaMesa === 'presidente'
            ? 'Assinatura Oficial do(a) Presidente da Mesa Diretora'
            : 'Assinatura Oficial do(a) Secretário(a) da Mesa Diretora'
        }
        nomeInicial={
          modalAssinaturaMesa === 'presidente'
            ? presidenteNome || deliberacaoAtiva?.mesa_presidente_nome || ''
            : secretarioNome || deliberacaoAtiva?.mesa_secretario_nome || ''
        }
        cpfInicial={
          modalAssinaturaMesa === 'presidente'
            ? formatarCpf(presidenteCpf || deliberacaoAtiva?.mesa_presidente_cpf || '')
            : formatarCpf(secretarioCpf || deliberacaoAtiva?.mesa_secretario_cpf || '')
        }
        cargoInicial={
          modalAssinaturaMesa === 'presidente' ? 'Presidente da Mesa' : 'Secretário(a) da Mesa'
        }
        formatoInicial={
          modalAssinaturaMesa === 'presidente' ? presidenteFormato : secretarioFormato
        }
        assinaturaVisualInicial={
          modalAssinaturaMesa === 'presidente'
            ? presidenteAssinaturaVisual
            : secretarioAssinaturaVisual
        }
        assinaturaTextoInicial={
          modalAssinaturaMesa === 'presidente'
            ? presidenteAssinaturaTexto
            : secretarioAssinaturaTexto
        }
        onConfirmar={handleConfirmarAssinaturaMesa}
        salvando={salvandoAssinatura}
        permitirEditarIdentificacao={true}
        permitirDataHoraHistorica={true}
        dataHoraInicial={
          modalAssinaturaMesa === 'presidente'
            ? presidenteAssinadoEm || undefined
            : secretarioAssinadoEm || undefined
        }
      />

      {/* MODAL CONFIRMAÇÃO PARA CANCELAR E DESCARTAR GRAVAÇÃO DE ÁUDIO */}
      <Dialog
        open={modalConfirmarCancelarGravacao}
        onOpenChange={(open) => {
          // Se fechar o diálogo pelo backdrop ou ESC, apenas mantém gravando normalmente
          setModalConfirmarCancelarGravacao(open)
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
              Descartar gravação em andamento?
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-600 pt-1 leading-relaxed">
              Deseja descartar a gravação de {formatarTempo(tempoGravacaoSegundos)}? O áudio
              capturado será permanentemente eliminado e não poderá ser recuperado para transcrição.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setModalConfirmarCancelarGravacao(false)}
              className="text-xs min-h-[40px] px-3.5"
            >
              Continuar gravando
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              onClick={handleConfirmarDescarteGravacao}
              className="bg-red-600 hover:bg-red-700 text-white text-xs min-h-[40px] px-3.5 font-medium"
            >
              Descartar áudio
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* MODAL CONFIRMAÇÃO PARA REGENERAR ATA POR IA */}
      <Dialog open={modalConfirmarRegeneracao} onOpenChange={setModalConfirmarRegeneracao}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-600" /> Confirmar Regeneração por IA
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-600 pt-1">
              Já existe um texto editado na ata. Uma nova rodada da IA substituirá o texto atual e
              invalidará as assinaturas prévias da mesa. Deseja prosseguir?
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 pt-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setModalConfirmarRegeneracao(false)}
              className="text-xs"
            >
              Cancelar
            </Button>
            <Button
              size="sm"
              onClick={handleGerarAtaIa}
              className="bg-cyan-700 hover:bg-cyan-800 text-white text-xs"
            >
              Sim, Gerar Nova Versão com IA
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* MODAL CONFIRMAÇÃO DE PUBLICAÇÃO AOS MORADORES */}
      <Dialog open={modalPublicarAberto} onOpenChange={setModalPublicarAberto}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Send className="h-4 w-4 text-emerald-700" /> Publicar Ata aos Condôminos
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-600 pt-1">
              Ao publicar, a ata torna-se imediatamente disponível para leitura de todos os
              condôminos na área do morador.
            </DialogDescription>
          </DialogHeader>

          <div className="py-2 space-y-3 text-xs">
            <div className="flex items-center gap-2">
              <input
                type="checkbox"
                id="enviarEmailNotif"
                checked={enviarEmailPublicacao}
                onChange={(e) => setEnviarEmailPublicacao(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-cyan-600 focus:ring-cyan-500"
              />
              <Label
                htmlFor="enviarEmailNotif"
                className="text-xs text-slate-700 font-medium cursor-pointer"
              >
                Disparar comunicado por e-mail a todos os condôminos credenciados
              </Label>
            </div>

            {(!presidenteHash || !secretarioHash) && (
              <div className="p-2.5 bg-amber-50 border border-amber-200 rounded text-[11px] text-amber-800">
                Aviso: A ata ainda não possui ambas as assinaturas da mesa (Presidente e
                Secretário). Recomendamos apor as assinaturas antes de publicar.
              </div>
            )}
          </div>

          <DialogFooter className="gap-2 pt-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setModalPublicarAberto(false)}
              disabled={publicandoAta}
              className="text-xs"
            >
              Voltar
            </Button>
            <Button
              size="sm"
              onClick={handlePublicarAta}
              disabled={publicandoAta}
              className="bg-emerald-700 hover:bg-emerald-800 text-white text-xs gap-1.5"
            >
              {publicandoAta ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" /> Publicando...
                </>
              ) : (
                <>
                  <Send className="h-3.5 w-3.5" /> Confirmar e Publicar
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* MODAL DE SUCESSO ZAPSIGN COM LINKS */}
      <Dialog open={modalZapsignAberto} onOpenChange={setModalZapsignAberto}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <FileSignature className="h-4 w-4 text-[#0066FF]" /> Documento Criado na ZapSign
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-600 pt-1">
              A ata foi submetida para assinatura eletrônica. Compartilhe os links individuais
              abaixo com cada membro da mesa diretora.
            </DialogDescription>
          </DialogHeader>

          <div className="py-2 space-y-3">
            {(!zapsignSignatarios || zapsignSignatarios.length === 0) && (
              <div className="p-3 rounded-lg border border-amber-300 bg-amber-50 text-xs text-amber-900 flex items-start gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
                <div className="space-y-1">
                  <p className="font-bold">Nenhum link de assinatura retornado pela ZapSign</p>
                  <p className="leading-relaxed">
                    O documento foi criado, mas a ZapSign não devolveu os links individuais nesta
                    resposta. Feche este aviso e clique em{' '}
                    <strong>Reenviar / Atualizar ZapSign</strong> para buscar os links novamente, ou
                    distribua os convites diretamente pelo painel da ZapSign.
                  </p>
                </div>
              </div>
            )}

            {zapsignDocToken && (
              <div className="p-2.5 rounded bg-slate-50 border border-slate-200 text-xs">
                <span className="text-[10px] uppercase font-bold text-slate-500 block">
                  Token ZapSign
                </span>
                <span className="font-mono text-[11px] text-[#002B5E] break-all">
                  {zapsignDocToken}
                </span>
              </div>
            )}

            <div className="space-y-2 max-h-60 overflow-y-auto">
              {zapsignSignatarios?.map((sig, idx) => (
                <div
                  key={idx}
                  className="p-3 border border-slate-200 rounded-lg bg-white space-y-2 text-xs"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-900">{sig.nome}</span>
                    <Badge variant="outline" className="text-[10px]">
                      {sig.signed || sig.status === 'signed' ? '✓ Assinado' : 'Pendente'}
                    </Badge>
                  </div>
                  {sig.sign_url && (
                    <div className="flex flex-col sm:flex-row sm:items-center gap-2 pt-1">
                      <input
                        type="text"
                        readOnly
                        value={sig.sign_url}
                        className="w-full min-w-0 flex-1 text-[11px] font-mono bg-slate-50 border border-slate-200 rounded px-2 py-1 select-all break-all"
                      />
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          navigator.clipboard.writeText(sig.sign_url || '')
                          toast({
                            title: 'Copiado!',
                            description: `Link de ${sig.nome} copiado.`,
                          })
                        }}
                        className="text-xs h-7 px-2"
                      >
                        <Copy className="h-3 w-3" />
                      </Button>
                      <a
                        href={sig.sign_url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] bg-[#0066FF] hover:bg-[#0052cc] text-white rounded px-2.5 py-1 font-medium h-7 shrink-0"
                      >
                        <ExternalLink className="h-3 w-3" /> Abrir
                      </a>
                    </div>
                  )}
                </div>
              ))}
            </div>

            <p className="text-[11px] text-slate-500">
              Assim que todos assinarem, o webhook da ZapSign atualizará a ata automaticamente com o
              carimbo de data/hora e o hash SHA-256 do PDF final.
            </p>
          </div>

          <DialogFooter className="pt-2">
            <Button
              type="button"
              size="sm"
              onClick={() => setModalZapsignAberto(false)}
              className="bg-[#002B5E] text-white text-xs"
            >
              Entendido
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* PAINEL: NOTIFICAR MORADORES POR WHATSAPP (envio manual, sem integração) */}
      <Dialog open={painelWhatsAberto} onOpenChange={setPainelWhatsAberto}>
        <DialogContent className="sm:max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <MessageCircle className="h-4 w-4 text-emerald-600" /> Notificar moradores por
              WhatsApp
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-600 pt-1">
              Envio manual: para cada morador, o botão abre o WhatsApp com a mensagem já preenchida
              (wa.me) — nenhum sistema dispara a mensagem. Edite o modelo abaixo antes de disparar.
            </DialogDescription>
          </DialogHeader>

          <div className="py-2 space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="mensagem-ata-whats" className="text-xs font-semibold text-slate-700">
                Mensagem (editável)
              </Label>
              <Textarea
                id="mensagem-ata-whats"
                value={mensagemWhatsAta}
                onChange={(e) => setMensagemWhatsAta(e.target.value)}
                rows={4}
                className="text-xs"
              />
            </div>

            {carregandoWhats ? (
              <div className="flex items-center gap-2 p-3 rounded-lg border border-slate-200 bg-slate-50 text-xs text-slate-600">
                <Loader2 className="h-4 w-4 animate-spin text-[#0066FF]" /> Carregando moradores com
                cadastro aprovado e celular…
              </div>
            ) : moradoresWhats.length === 0 ? (
              <div className="p-3 rounded-lg border border-amber-200 bg-amber-50 text-xs text-amber-800">
                Nenhum morador com cadastro aprovado e celular cadastrado foi encontrado.
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-slate-700">
                    {moradoresWhats.length} contato{moradoresWhats.length > 1 ? 's' : ''} — cadastro
                    aprovado com celular
                  </p>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={copiarListaWhats}
                    className="text-xs h-8 gap-1.5"
                  >
                    <Copy className="h-3.5 w-3.5" /> Copiar lista completa
                  </Button>
                </div>

                <div className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">
                  {moradoresWhats.map((m) => {
                    const num = normalizarNumeroWhatsapp(m.telefone)
                    const unid = m.expand?.unidade
                    const unidTxt = unid
                      ? formatarUnidadeComBloco(
                          {
                            identificador: unid.identificador,
                            bloco: unid.bloco,
                            tipo_unidade: unid.tipo_unidade,
                          },
                          'Unidade',
                        )
                      : m.unidade
                    return (
                      <div
                        key={m.id}
                        className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-3 py-2.5"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-slate-900 truncate">{m.nome}</p>
                          <p className="text-[11px] text-slate-500 flex items-center gap-1.5 flex-wrap">
                            <span>Unidade {unidTxt}</span>
                            <span aria-hidden>·</span>
                            <span className="inline-flex items-center gap-1">
                              <Phone className="h-3 w-3 text-slate-400" aria-hidden />{' '}
                              {num.formatado}
                            </span>
                            {m.expand?.unidade?.bloco && (
                              <span>Bloco {m.expand.unidade.bloco}</span>
                            )}
                          </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <Button
                            type="button"
                            size="sm"
                            onClick={() =>
                              window.open(
                                montarLinkWhatsapp(num.internacional, mensagemWhatsAta),
                                '_blank',
                                'noopener,noreferrer',
                              )
                            }
                            className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs h-8 gap-1.5"
                          >
                            <MessageCircle className="h-3.5 w-3.5" /> WhatsApp
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={async () => {
                              const ok = await copiarTexto(mensagemWhatsAta)
                              toast({
                                title: ok
                                  ? `Mensagem copiada — ${m.nome}`
                                  : 'Não foi possível copiar',
                                description: ok
                                  ? 'Cole no WhatsApp do contato e envie.'
                                  : 'Copie o texto manualmente da caixa acima.',
                                variant: ok ? 'default' : 'destructive',
                              })
                            }}
                            className="text-xs h-8 gap-1.5"
                          >
                            <Copy className="h-3.5 w-3.5" /> Copiar
                          </Button>
                        </div>
                      </div>
                    )
                  })}
                </div>
              </>
            )}
          </div>

          <DialogFooter className="pt-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setPainelWhatsAberto(false)}
              className="text-xs"
            >
              Fechar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

export default AtaAssembleiaPage
