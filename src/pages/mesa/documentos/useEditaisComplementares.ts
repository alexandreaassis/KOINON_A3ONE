import { useState, useEffect, useRef, useCallback } from 'react'
import { api, type DeliberacaoRecord, type EditalDeliberacaoRecord } from '@/lib/api'
import { formatarCpf } from '@/lib/cpf'
import { MINUTA_COMPLEMENTAR_DEFAULT, type DadosMinutaComplementar } from './AbaEditalComplementar'
import { gerarPdfEditalComHash, type ProvaEditalPdf } from '@/lib/pdf/gerarPdfEditalBytes'
import { imprimirHtmlDocumentoLimpo } from '@/lib/impressaoLimpa'
import { toast } from '@/hooks/use-toast'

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
  const [excluindoComplementarId, setExcluindoComplementarId] = useState(false)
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

  // ---- Ações ----
  const handleNovoComplementar = useCallback(() => {
    setFormComplementar({ ...MINUTA_COMPLEMENTAR_DEFAULT })
    setEditandoComplementarId(null)
    setExibindoEdicaoComplementar(true)
  }, [])

  const handleEditarComplementar = useCallback((rec: EditalDeliberacaoRecord) => {
    setFormComplementar({
      titulo: rec.titulo || '',
      subtitulo: rec.subtitulo || '',
      textoAbertura: rec.texto_abertura || '',
      dataAssembleia: rec.data_assembleia || '',
      primeiraConvocacao: rec.primeira_convocacao || '',
      segundaConvocacao: rec.segunda_convocacao || '',
      localTexto: rec.local_texto || '',
      ordemDiaCustom: rec.ordem_dia_custom || '',
      disposicoesGerais: rec.disposicoes_gerais || '',
      regrasParticipacao: rec.regras_participacao || '',
      localDataConvocacao: rec.local_data_convocacao || '',
      situacaoAtual: '',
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
      // Snapshot de conteúdo no MESMO formato do edital principal, para o PDF
      const snapshot = {
        titulo: form.titulo.trim(),
        subtitulo: form.subtitulo.trim(),
        texto_abertura: form.textoAbertura,
        data_assembleia: form.dataAssembleia,
        primeira_convocacao: form.primeiraConvocacao,
        segunda_convocacao: form.segundaConvocacao,
        local_texto: form.localTexto,
        ordem_dia_custom: form.ordemDiaCustom,
        disposicoes_gerais: form.disposicoesGerais,
        regras_participacao: form.regrasParticipacao,
        local_data_convocacao: form.localDataConvocacao,
        situacao_atual: form.situacaoAtual,
        sindico_nome: form.sindicoNome,
        sindico_cpf: form.sindicoCpf,
        cargo_convocante: form.cargoConvocante,
        complementar: true,
      }
      // Complementar: SEM idExistente SEMPRE cria novo registro (api.ts);
      // com idExistente atualiza somente aquele registro complementar.
      const salvo = await api.salvarEditalComplementar(
        deliberacao.id,
        {
          ...snapshot,
          edital_principal: editalPrincipalId || undefined,
          status: 'rascunho',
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
      it
    } finally {
      setSalvandoComplementar(false)
    }
  }, [editalPrincipalId, editandoComplementarId, recarregarComplementares])
}

export default useEditaisComplementares
