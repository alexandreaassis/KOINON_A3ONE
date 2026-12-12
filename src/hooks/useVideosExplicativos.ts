import { useState, useEffect, useCallback } from 'react'
import { toast } from '@/hooks/use-toast'
import {
  videosApi,
  detectarOrientacao,
  nomeSemExtensao,
  LIMITE_TAMANHO_VIDEO_MB,
  type VideoExplicativoRecord,
  type OrientacaoVideo,
} from '@/services/videos'

/**
 * Hook do painel /mesa/videos: lista, envio, edição de título/orientação,
 * ativar/desativar e exclusão definitiva (registro + arquivo no storage via hook).
 */
export function useVideosExplicativos() {
  const [videos, setVideos] = useState<VideoExplicativoRecord[]>([])
  const [carregando, setCarregando] = useState(true)
  const [enviando, setEnviando] = useState(false)

  const recarregar = useCallback(async () => {
    setCarregando(true)
    try {
      const lista = await videosApi.listar()
      setVideos(lista)
    } catch (err) {
      console.error('Erro ao carregar vídeos explicativos:', err)
      toast({
        title: 'Erro ao carregar vídeos',
        description: 'Não foi possível listar os vídeos. Tente novamente.',
        variant: 'destructive',
      })
    } finally {
      setCarregando(false)
    }
  }, [])

  useEffect(() => {
    recarregar()
  }, [recarregar])

  const enviar = useCallback(
    async (file: File, titulo: string, orientacao: OrientacaoVideo | 'auto') => {
      setEnviando(true)
      try {
        const final =
          orientacao === 'auto' ? await detectarOrientacao(file) : (orientacao as OrientacaoVideo)
        const tituloFinal = titulo.trim() || nomeSemExtensao(file.name)
        await videosApi.enviar({ file, titulo: tituloFinal, orientacao: final })
        toast({
          title: 'Vídeo enviado',
          description: `"${tituloFinal}" já está disponível no link público.`,
        })
        await recarregar()
        return true
      } catch (err) {
        toast({
          title: 'Falha no envio',
          description:
            err instanceof Error
              ? err.message
              : 'Não foi possível enviar o vídeo. Verifique o formato e o tamanho (máx. ' +
                LIMITE_TAMANHO_VIDEO_MB +
                ' MB).',
          variant: 'destructive',
        })
        return false
      } finally {
        setEnviando(false)
      }
    },
    [recarregar],
  )

  const salvarOrientacao = useCallback(async (id: string, orientacao: OrientacaoVideo) => {
    try {
      await videosApi.salvarOrientacao(id, orientacao)
      setVideos((prev) => prev.map((v) => (v.id === id ? { ...v, orientacao } : v)))
      toast({ title: 'Orientação atualizada' })
    } catch (err) {
      toast({
        title: 'Erro ao salvar orientação',
        description: err instanceof Error ? err.message : undefined,
        variant: 'destructive',
      })
    }
  }, [])

  const alterarTitulo = useCallback(async (id: string, titulo: string) => {
    try {
      await videosApi.alterarTitulo(id, titulo)
      setVideos((prev) => prev.map((v) => (v.id === id ? { ...v, titulo } : v)))
      toast({ title: 'Título atualizado' })
    } catch (err) {
      toast({
        title: 'Erro ao salvar título',
        description: err instanceof Error ? err.message : undefined,
        variant: 'destructive',
      })
    }
  }, [])

  const alternarAtivo = useCallback(async (id: string, ativo: boolean) => {
    try {
      await videosApi.alternarAtivo(id, ativo)
      setVideos((prev) => prev.map((v) => (v.id === id ? { ...v, ativo } : v)))
      toast({
        title: ativo ? 'Vídeo ativado' : 'Vídeo desativado',
        description: ativo
          ? 'O link público voltou a funcionar.'
          : 'O link público parou de funcionar até nova ativação.',
      })
    } catch (err) {
      toast({
        title: 'Erro ao alterar status',
        description: err instanceof Error ? err.message : undefined,
        variant: 'destructive',
      })
    }
  }, [])

  const excluir = useCallback(async (video: VideoExplicativoRecord) => {
    try {
      await videosApi.excluir(video.id)
      // O hook onRecordDelete remove o arquivo do storage — a listagem some.
      setVideos((prev) => prev.filter((v) => v.id !== video.id))
      toast({
        title: 'Vídeo excluído definitivamente',
        description: 'O arquivo foi removido do armazenamento.',
      })
    } catch (err) {
      toast({
        title: 'Erro ao excluir',
        description: err instanceof Error ? err.message : 'Não foi possível excluir o vídeo.',
        variant: 'destructive',
      })
    }
  }, [])

  return {
    videos,
    carregando,
    enviando,
    recarregar,
    enviar,
    salvarOrientacao,
    alterarTitulo,
    alternarAtivo,
    excluir,
  }
}

/** Copia o link público de um vídeo para a área de transferência. */
export async function copiarLinkVideo(codigo: string): Promise<boolean> {
  const url = videosApi.urlPublica(codigo)
  try {
    await navigator.clipboard.writeText(url)
    toast({ title: 'Link copiado', description: url })
    return true
  } catch {
    toast({
      title: 'Não foi possível copiar',
      description: 'Copie manualmente: ' + url,
      variant: 'destructive',
    })
    return false
  }
}
