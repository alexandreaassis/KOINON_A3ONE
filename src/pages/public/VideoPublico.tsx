import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { videosApi, type VideoExplicativoRecord } from '@/services/videos'
import { Loader2, TriangleAlert } from 'lucide-react'

/**
 * Página pública /video/{codigo}: SOMENTE o player, sem menu, sem AppLayout,
 * sem navegação nem links para o app. Código inválido ou vídeo desativado →
 * mensagem neutra (não revela nada do app).
 *
 * Melhor esforço anti-download: sem menu de contexto, sem download nativo
 * (controlsList nodownload), stream via endpoint que redireciona a URL real
 * com token de curta duração. Bloqueio de gravação de tela é tecnicamente
 * impossível no navegador — limitação reportada ao usuário.
 */
export function VideoPublicoPage() {
  const { codigo } = useParams<{ codigo: string }>()
  const [video, setVideo] = useState<VideoExplicativoRecord | null>(null)
  const [estado, setEstado] = useState<'carregando' | 'erro' | 'pronto'>('carregando')
  const [urlStream, setUrlStream] = useState<string | null>(null)

  useEffect(() => {
    let ativo = true
    const limpar = () => {
      ativo = false
    }
    document.documentElement.classList.add('video-publico')
    document.title = 'Koinon'

    if (!codigo || !videosApi.codigoValido(codigo)) {
      setEstado('erro')
      document.documentElement.classList.remove('video-publico')
      return limpar
    }

    // Consulta pública à collection (regra listRule já filtra ativos). O arquivo
    // em si NUNCA é exposto: o player usa o endpoint de streaming do backend.
    videosApi
      .listarPublico(codigo)
      .then((registro) => {
        if (!ativo) return
        if (!registro) {
          setEstado('erro')
          return
        }
        setVideo(registro)
        setUrlStream(videosApi.urlStreaming(codigo))
        setEstado('pronto')
      })
      .catch(() => {
        if (ativo) setEstado('erro')
      })

    return limpar
  }, [codigo])

  useEffect(() => {
    return () => {
      document.documentElement.classList.remove('video-publico')
      document.title = 'Koinon'
    }
  }, [])

  // Bloqueia menu de contexto (clicar com botão direito sobre o vídeo).
  useEffect(() => {
    const bloquear = (e: Event) => e.preventDefault()
    document.addEventListener('contextmenu', bloquear)
    return () => document.removeEventListener('contextmenu', bloquear)
  }, [])

  return (
    <div className="flex min-h-dvh items-center justify-center bg-black">
      {estado === 'carregando' && (
        <div role="status" aria-live="polite" className="text-slate-400">
          <Loader2 className="h-8 w-8 animate-spin" aria-hidden="true" />
        </div>
      )}

      {estado === 'erro' && (
        <div className="flex flex-col items-center gap-3 px-6 text-center">
          <TriangleAlert className="h-8 w-8 text-slate-500" aria-hidden="true" />
          <p className="text-sm text-slate-400">
            Não foi possível carregar este vídeo. Confirme o link recebido.
          </p>
        </div>
      )}

      {estado === 'pronto' && video && urlStream && (
        <video
          key={video.id}
          src={urlStream}
          title={video.titulo}
          className={
            video.orientacao === '9:16'
              ? 'h-dvh w-auto max-w-full bg-black object-contain'
              : 'w-full bg-black object-contain'
          }
          controls
          playsInline
          controlsList="nodownload"
          disablePictureInPicture
          onContextMenu={(e) => e.preventDefault()}
        />
      )}
    </div>
  )
}

export default VideoPublicoPage
