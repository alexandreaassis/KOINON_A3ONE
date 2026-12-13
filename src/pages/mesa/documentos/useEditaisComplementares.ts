import { useState, useEffect, useRef, useCallback } from 'react'
import { api, type DeliberacaoRecord, type EditalDeliberacaoRecord } from '@/lib/api'
import { formatarCpf } from '@/lib/cpf'
import { MINUTA_COMPLEMENTAR_DEFAULT, type DadosMinutaComplementar } from './AbaEditalComplementar'
import { gerarPdfEditalComHash, type ProvaEditalPdf } from '@/lib/pdf/gerarPdfEditalBytes'
import { imprimirOuBaixarPdfEdital, separarSubtituloEndereco } from '@/lib/pdfEdital'
import { toast } from '@/hooks/use-toast'

/** Hash SHA-256 no browser — MESMA lógica do edital principal (DocumentosEdital.tsx). */
async function calcularSha256Browser(texto: string): Promise<string> {
  const encoder = new TextEncoder()
  const data = encoder.encode(texto)
  const hashBuffer = await crypto.subtle.digest('SHA-256', data)
  const hashArray = Array.from(new Uint8Array(hashBuffer))
  return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** Resultado esperado da rota genérica de ZapSign do edital (reusada pelo complementar). */
interface ResultadoZapsignComplementar {
  success: boolean
  fallback?: boolean
  motivo?: string
  message?: string
  documento_token?: string
  status?: string
  zapsign_status?: string
  zapsign_urls?: EditalDeliberacaoRecord['zapsign_urls']
}

/** Dados do PDF do edital, no formato de DadosEditalPdf (pdfEdital.ts). */
export interface DadosPdfComplementar extends Record<string, unknown> {
  nomeCondominio: string
  logoUrl?: string
  titulo: string
  subtitulo?: string
  /** Endereço em linha própria abaixo do subtítulo (quebra do subtitulo combinado) */
  endereco?: string
  textoAbertura: string
  /** Horário de INÍCIO da assembleia, ex. "19h00" (migration 0079) */
  horarioAssembleia?: string
  /** Encerramento da coleta de votos, ex. "15/12/2026 às 20h" (migration 0079) */
  prazoFimVotacaoEletronica?: string
  dataAssembleia: string
  localTexto: string
  localDataConvocacao?: string
  itensPauta: Array<{ ordem: number; titulo: string; texto?: string }>
  ordemDiaCustom?: string
  /** Seções verbatim do edital complementar (migration 0077) */
  secaoHibrido?: string
  secaoOrdemTitulo?: string
  secaoInstrucoes?: string
  secaoValidade?: string
  secaoDocumentos?: string
  sindicoNome: string
  sindicoCpf?: string
  cargoConvocante?: string
  status?: string
  hashAssinatura?: string | null
  /** Assinatura concluída por plataforma externa (gov.br etc.) = hash_assinado gravado */
  assinadoExternamente?: boolean
  dataAssinaturaExterna?: string | null
  dataAssinatura?: string | null
  formatoAssinatura?: 'desenho' | 'texto' | 'em_branco'
  assinaturaVisual?: string
  assinaturaTexto?: string
  instrucoesAcesso?: unknown
  cabecalhoTag?: string
  cabecalhoCondominio?: string
  cabecalhoSubtitulo?: string
  viaZapsign?: boolean
  complementar?: boolean
}

/**
 * Estado e ações do edital complementar (migration 0074): listagem, criação via
 * minuta, edição, exclusão, PDF e ZapSign — tudo em registro PRÓPRIO
 * (complementar=true), sem nunca tocar no edital principal nem no seu hash.
 */
export function useEditaisComplementares(
  deliberacaoAtiva: DeliberacaoRecord | null,
  editalPrincipalId: string | null,
) {
  const [complementares, setComplementares] = useState<EditalDeliberacaoRecord[]>([])
  const [carregandoComplementares, setCarregandoComplementares] = useState(false)
  const [editandoComplementarId, setEditandoComplementarId] = useState<string | null>(null)
  const [exibindoEdicaoComplementar, setExibindoEdicaoComplementar] = useState(false)
  const [salvandoComplementar, setSalvandoComplementar] = useState(false)
  const [enviandoZapsignComplementarId, setEnviandoZapsignComplementarId] = useState<string | null>(
    null,
  )
  const [baixandoPdfComplementarId, setBaixandoPdfComplementarId] = useState<string | null>(null)
  const [formComplementar, setFormComplementar] = useState<DadosMinutaComplementar>(
    () => MINUTA_COMPLEMENTAR_DEFAULT,
  )

  const deliberacaoAtivaRef = useRef(deliberacaoAtiva)
  deliberacaoAtivaRef.current = deliberacaoAtiva
  const formComplementarRef = useRef(formComplementar)
  formComplementarRef.current = formComplementar

  const recarregarComplementares = useCallback((deliberacaoId: string) => {
    setCarregandoComplementares(true)
    return api
      .listarEditaisComplementares(deliberacaoId)
      .then((lista) => setComplementares(lista || []))
      .catch((err) => {
        setComplementares([])
        console.warn('Falha ao listar editais complementares:', err)
        toast({
          title: 'Não foi possível carregar os editais complementares',
          variant: 'destructive',
        })
      })
      .finally(() => setCarregandoComplementares(false))
  }, [])

  // ---- Carregamento: só a listagem (o form já começa na minuta padrão) ----
  useEffect(() => {
    if (!deliberacaoAtiva?.id || !editalPrincipalId) {
      setComplementares([])
      setCarregandoComplementares(false)
      return
    }
    let cancelado = false
    setCarregandoComplementares(true)
    api
      .listarEditaisComplementares(deliberacaoAtiva.id)
      .then((lista) => {
        if (!cancelado) setComplementares(lista || [])
      })
      .catch((err) => {
        if (!cancelado) {
          setComplementares([])
          console.warn('Falha ao listar editais complementares:', err)
        }
      })
      .finally(() => {
        if (!cancelado) setCarregandoComplementares(false)
      })
    return () => {
      cancelado = true
    }
  }, [deliberacaoAtiva?.id, editalPrincipalId])

  // ---- Auxiliares exibidos na lista ----

  // Cadeia de hash PRÓPRIA do complementar: documento_id edital_complementar_<id>
  // (nunca o hash do edital principal). Hash gravado no próprio registro.
  const hashDoComplementar = useCallback((rec: EditalDeliberacaoRecord): string | null => {
    return rec.hash_assinado || null
  }, [])

  const zapsignStatusDeComplementar = useCallback((rec: EditalDeliberacaoRecord): string => {
    return rec.zapsign_status || ''
  }, [])

  // ---- Ações ----
  const handleNovoComplementar = useCallback(() => {
    setFormComplementar({ ...MINUTA_COMPLEMENTAR_DEFAULT })
    setEditandoComplementarId(null)
    setExibindoEdicaoComplementar(true)
  }, [])

  const handleEditarComplementar = useCallback((rec: EditalDeliberacaoRecord) => {
    // Compatibilidade: registros antigos gravam "Condomínio — Endereço" numa
    // única string em `subtitulo` — quebra no separador "—" ou "|" para os
    // campos separados do formulário (o PDF quebra do mesmo jeito).
    const { condominio, endereco } = separarSubtituloEndereco(rec.subtitulo)
    // Trecho legado de data_assembleia ("15/12/2026 - 20h00")
    const dataLegada = (rec.data_assembleia || '').split(/[-–—|]/)[0].trim()
    const horarioLegado = (rec.data_assembleia || '').match(
      /[-–—|]\s*(\d{1,2}[h:]\d{0,2})\s*$/i,
    )?.[1]
    setFormComplementar({
      titulo: rec.titulo || '',
      subtitulo: condominio,
      endereco,
      textoAbertura: rec.texto_abertura || '',
      // Registro legado (minuta antiga): data_assembleia podia trazer "15/12/2026 - 20h00"
      // (encerramento gravado no lugar do início) — a UI mostra só a data; o
      // quadro do PDF separa início/fim na geração (pdfEdital.ts, migration 0079).
      dataAssembleia: (rec.data_assembleia || '').split(/[-–—|]/)[0].trim(),
      horarioAssembleia: rec.horario_assembleia || '',
      // Registro legado: horário gravado no data_assembleia era o ENCERRAMENTO —
      // pré-preenche a linha própria com ele (salvar de novo grava separado).
      prazoFimVotacaoEletronica:
        rec.prazo_fim_votacao_eletronica ||
        (dataLegada && horarioLegado ? `${dataLegada} às ${horarioLegado}` : ''),
      localTexto: rec.local_texto || '',
      secaoHibrido: rec.secao_hibrido || '',
      secaoOrdemTitulo: rec.secao_ordem_titulo || '',
      ordemDiaCustom: rec.secao_ordem_texto || rec.ordem_dia_custom || '',
      secaoInstrucoes: rec.secao_instrucoes || '',
      secaoValidade: rec.secao_validade || '',
      secaoDocumentos: rec.secao_documentos || '',
      localDataConvocacao: rec.local_data_convocacao || '',
      sindicoNome: rec.sindico_nome || '',
      sindicoCpf: formatarCpf(rec.sindico_cpf || ''),
      cargoConvocante: rec.cargo_convocante || 'Síndico',
    })
    setEditandoComplementarId(rec.id)
    setExibindoEdicaoComplementar(true)
  }, [])

  const handleCancelarEdicaoComplementar = useCallback(() => {
    setExibindoEdicaoComplementar(false)
    setEditandoComplementarId(null)
    setFormComplementar({ ...MINUTA_COMPLEMENTAR_DEFAULT })
  }, [])

  const handleSalvarComplementar = useCallback(async () => {
    const deliberacao = deliberacaoAtivaRef.current
    if (!deliberacao) return
    const form = formComplementarRef.current
    if (!form.titulo.trim() || !form.sindicoNome.trim()) {
      toast({
        title: 'Preencha ao menos título e nome do signatário',
        variant: 'destructive',
      })
      return
    }
    setSalvandoComplementar(true)
    try {
      // Snapshot de conteúdo no MESMO formato do edital principal, para o PDF.
      // subtitulo e endereco são campos separados no formulário, mas gravam em
      // UMA string no registro ("Condomínio — Endereço") — o gerador do PDF
      // quebra de volta em duas linhas (separarSubtituloEndereco).
      const subtituloCombinado = [form.subtitulo.trim(), form.endereco.trim()]
        .filter(Boolean)
        .join(' — ')
      const snapshot = {
        titulo: form.titulo.trim(),
        subtitulo: subtituloCombinado,
        texto_abertura: form.textoAbertura,
        data_assembleia: form.dataAssembleia,
        horario_assembleia: form.horarioAssembleia,
        prazo_fim_votacao_eletronica: form.prazoFimVotacaoEletronica,
        local_texto: form.localTexto,
        secao_hibrido: form.secaoHibrido,
        secao_ordem_titulo: form.secaoOrdemTitulo,
        secao_ordem_texto: form.ordemDiaCustom,
        ordem_dia_custom: form.ordemDiaCustom,
        secao_instrucoes: form.secaoInstrucoes,
        secao_validade: form.secaoValidade,
        secao_documentos: form.secaoDocumentos,
        local_data_convocacao: form.localDataConvocacao,
        sindico_nome: form.sindicoNome,
        sindico_cpf: form.sindicoCpf,
        cargo_convocante: form.cargoConvocante,
        complementar: true,
      }
      // Mesmo padrão do edital principal (handleConfirmarAssinaturaComModo em
      // DocumentosEdital.tsx): snapshot estrito carimbado + hash SHA-256 do
      // conteúdo, gravados NO SALVAR — é o que habilita o botão ZapSign do
      // complementar (o principal nasce do hash no modal de assinatura; o
      // complementar não tem esse fluxo, por isso a opção 1 do usuário).
      const dataAssinaturaIso = new Date().toISOString()
      const conteudoParaHash = JSON.stringify({
        ...snapshot,
        complementar: true,
        momentoAssinatura: dataAssinaturaIso,
      })
      const hash = await calcularSha256Browser(conteudoParaHash)
      const snapshotSerializado = conteudoParaHash
      // Complementar: SEM idExistente SEMPRE cria novo registro (api.ts);
      // com idExistente atualiza somente aquele registro complementar.
      const salvo = await api.salvarEditalComplementar(
        deliberacao.id,
        {
          ...snapshot,
          edital_principal: editalPrincipalId || undefined,
          status: 'assinado',
          hash_assinado: hash,
          data_assinatura: dataAssinaturaIso,
          conteudo_assinado_snapshot: snapshotSerializado,
        },
        editandoComplementarId || undefined,
      )
      toast({ title: 'Edital complementar salvo com sucesso' })
      setExibindoEdicaoComplementar(false)
      setEditandoComplementarId(null)
      await recarregarComplementares(deliberacao.id)
      return salvo
    } catch (err: unknown) {
      console.warn('Erro ao salvar edital complementar:', err)
      toast({
        title: 'Não foi possível salvar o edital complementar',
        description: err instanceof Error ? err.message : undefined,
        variant: 'destructive',
      })
      return null
    } finally {
      setSalvandoComplementar(false)
    }
  }, [editalPrincipalId, editandoComplementarId, recarregarComplementares])

  const handleExcluirComplementar = useCallback(
    async (rec: EditalDeliberacaoRecord) => {
      const deliberacao = deliberacaoAtivaRef.current
      if (!deliberacao) return
      if (
        !window.confirm(
          `Excluir o edital complementar "${rec.titulo || 'sem título'}"? O edital principal não é afetado.`,
        )
      ) {
        return
      }
      try {
        await api.excluirEditalComplementar(rec.id)
        toast({ title: 'Edital complementar excluído' })
      } catch (err: unknown) {
        console.warn('Erro ao excluir edital complementar:', err)
        toast({
          title: 'Não foi possível excluir o edital complementar',
          description: err instanceof Error ? err.message : undefined,
          variant: 'destructive',
        })
      } finally {
        await recarregarComplementares(deliberacao.id)
      }
    },
    [recarregarComplementares],
  )

  // Monta os dados do PDF do complementar no formato DadosEditalPdf, a partir do
  // registro salvo (complementar: true → título "SESSÃO DE ENCERRAMENTO..." +
  // rótulo "Complementar" no cabeçalho/chip).
  const montarDadosPdfComplementar = useCallback(
    (rec: EditalDeliberacaoRecord, viaZapsign: boolean) => {
      const deliberacao = deliberacaoAtivaRef.current
      // Registros antigos: subtitulo único ("Condomínio — Endereço | Cidade-UF")
      // quebrado nos separadores "—"/"|" para condomínio numa linha, endereço na
      // outra — sem exigir reedição do registro.
      const partes = separarSubtituloEndereco(rec.subtitulo)
      return {
        nomeCondominio: deliberacao?.condominio || partes.condominio || 'Condomínio',
        titulo: rec.titulo || 'Edital Complementar',
        subtitulo: partes.condominio,
        endereco: partes.endereco,
        textoAbertura: rec.texto_abertura || '',
        dataAssembleia: rec.data_assembleia || '',
        horarioAssembleia: rec.horario_assembleia || '',
        prazoFimVotacaoEletronica: rec.prazo_fim_votacao_eletronica || '',
        localTexto: rec.local_texto || '',
        localDataConvocacao: rec.local_data_convocacao || '',
        itensPauta: [],
        ordemDiaCustom: rec.secao_ordem_texto || rec.ordem_dia_custom || '',
        secaoHibrido: rec.secao_hibrido || '',
        secaoOrdemTitulo: rec.secao_ordem_titulo || '',
        secaoInstrucoes: rec.secao_instrucoes || '',
        secaoValidade: rec.secao_validade || '',
        secaoDocumentos: rec.secao_documentos || '',
        sindicoNome: rec.sindico_nome || '',
        sindicoCpf: rec.sindico_cpf || '',
        cargoConvocante: rec.cargo_convocante || 'Síndico',
        status: rec.hash_assinado ? 'assinado' : 'rascunho',
        hashAssinatura: rec.hash_assinado || null,
        dataAssinatura: rec.data_assinatura || null,
        // Assinatura externa (gov.br etc.): hash_assinado gravado no salvar = evidência
        // de assinatura concluída → o PDF NÃO pode exibir o quadro "Documento em fase
        // de elaboração / aguardando assinatura eletrônica oficial do convocante".
        // viaZapsign mantém prioridade (a via ZapSign ainda não foi assinada — nota própria).
        assinadoExternamente: !viaZapsign && !!rec.hash_assinado,
        dataAssinaturaExterna: rec.data_assinatura || null,
        formatoAssinatura: rec.formato_assinatura || ('em_branco' as const),
        assinaturaVisual: rec.assinatura_visual || undefined,
        assinaturaTexto: rec.assinatura_texto || undefined,
        viaZapsign,
        complementar: true,
      }
    },
    [],
  )

  const handleBaixarPdfComplementar = useCallback(
    async (rec: EditalDeliberacaoRecord) => {
      setBaixandoPdfComplementarId(rec.id)
      try {
        // Registrar auditoria (mesmo padrão do edital principal) — sem await antes
        // da abertura da janela: um await aqui perde a ativação do usuário e o
        // bloqueador de pop-ups mata a janela de impressão.
        const deliberacao = deliberacaoAtivaRef.current
        if (deliberacao) {
          api
            .registrarEventoAuditoria({
              evento: 'documento_upload',
              fator: `Mesa: geração e download de documento PDF do Edital Complementar (${rec.id})`,
              dispositivo: navigator.userAgent,
            })
            .catch(() => {})
        }

        // Mesmo mecanismo do edital principal (DocumentosEdital.handleBaixarPdf):
        // janela de impressão nativa com o HTML A4 — gerarPdfEditalComHash gera
        // apenas BYTES (via ZapSign) e NÃO abre janela, por isso o botão PDF
        // do complementar não imprimia nada. A janela é aberta DENTRO do gesto
        // do clique e preenchida em seguida.
        imprimirOuBaixarPdfEdital(montarDadosPdfComplementar(rec, false))
        toast({
          title: 'Gerando PDF do Edital Complementar',
          description: 'Na janela de impressão, selecione "Salvar como PDF" com formato A4.',
        })
      } catch (err: unknown) {
        console.warn('Erro ao gerar PDF do edital complementar:', err)
        toast({
          title: 'Não foi possível gerar o PDF do edital complementar',
          description: err instanceof Error ? err.message : undefined,
          variant: 'destructive',
        })
      } finally {
        setBaixandoPdfComplementarId(null)
      }
    },
    [montarDadosPdfComplementar],
  )

  const handleEnviarZapsignComplementar = useCallback(
    async (rec: EditalDeliberacaoRecord) => {
      const deliberacao = deliberacaoAtivaRef.current
      if (!deliberacao) return
      if (!rec.hash_assinado) {
        toast({
          title: 'Snapshot ausente',
          description: 'O edital complementar precisa de snapshot/hash próprio antes do ZapSign.',
          variant: 'destructive',
        })
        return
      }
      if (!rec.sindico_nome?.trim()) {
        toast({
          title: 'Informe o convocante',
          description: 'Preencha o nome do convocante antes de enviar à ZapSign.',
          variant: 'destructive',
        })
        return
      }

      setEnviandoZapsignComplementarId(rec.id)
      try {
        const prova: ProvaEditalPdf = await gerarPdfEditalComHash(
          montarDadosPdfComplementar(rec, true),
        )
        const resp: ResultadoZapsignComplementar = await api.enviarEditalZapsign(rec.id, {
          deliberacaoId: deliberacao.id,
          nomeDocumento: rec.titulo || 'Edital Complementar',
          pdfBase64: prova.pdfBase64,
          signatarios: [
            {
              nome: rec.sindico_nome.trim(),
              cpf: (rec.sindico_cpf || '').replace(/\D/g, ''),
              cargo: rec.cargo_convocante || 'Síndico',
            },
          ],
        })
        if (!resp.success) {
          toast({
            title: resp.fallback ? 'ZapSign indisponível — fallback manual' : 'Falha no envio',
            description: resp.motivo || resp.message,
            variant: 'destructive',
          })
        } else {
          toast({ title: 'Edital complementar enviado à ZapSign' })
        }
        await recarregarComplementares(deliberacao.id)
        return resp
      } catch (err: unknown) {
        console.warn('Erro ao enviar edital complementar à ZapSign:', err)
        toast({
          title: 'Não foi possível enviar à ZapSign',
          description: err instanceof Error ? err.message : undefined,
          variant: 'destructive',
        })
        return null
      } finally {
        setEnviandoZapsignComplementarId(null)
      }
    },
    [montarDadosPdfComplementar, recarregarComplementares],
  )

  return {
    // estados
    complementares,
    carregandoComplementares,
    editandoComplementarId,
    formComplementar,
    salvandoComplementar,
    enviandoZapsignComplementarId,
    baixandoPdfComplementarId,
    exibindoEdicaoComplementar,
    setFormComplementar,
    // auxiliares
    hashDoComplementar,
    zapsignStatusDeComplementar,
    // handlers
    handleNovoComplementar,
    handleEditarComplementar,
    handleCancelarEdicaoComplementar,
    handleSalvarComplementar,
    handleExcluirComplementar,
    handleBaixarPdfComplementar,
    handleEnviarZapsignComplementar,
  }
}

export default useEditaisComplementares
