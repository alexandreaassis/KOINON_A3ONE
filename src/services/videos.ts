import pb from '@/lib/pocketbase/client'
import { getErrorMessage } from '@/lib/pocketbase/errors'

/**
 * Vídeos explicativos — collection videos_explicativos (migration 0075).
 * Upload/gestão restritos a mesa/admin; a leitura é pública (somente ativos).
 */

export type OrientacaoVideo = '9:16' | '16:9'

export interface VideoExplicativoRecord {
  id: string
  titulo: string
  arquivo: string
  orientacao: OrientacaoVideo
  codigo: string
  ativo: boolean
  created: string
  updated: string
  collectionId?: string
  collectionName?: string
  expand?: Record<string, unknown>
}

const COLLECTION = 'videos_explicativos'
const MAX_UPLOAD_BYTES = 60 * 1024 * 1024 // 60 MB — cobre o exemplo de ~50 MB

export const LIMITE_TAMANHO_VIDEO_MB = 60

/** Detecta a orientação lendo os metadados do arquivo (largura × altura). */
export function detectarOrientacao(file: File): Promise<OrientacaoVideo> {
  return new Promise((resolve) => {
    try {
      const url = URL.createObjectURL(file)
      const video = document.createElement('video')
      video.preload = 'metadata'
      video.muted = true
      const finalizar = (orientacao: OrientacaoVideo) => {
        URL.revokeObjectURL(url)
        video.removeAttribute('src')
        video.load()
        resolve(orientacao)
      }
      video.onloadedmetadata = () => {
        const { videoWidth, videoHeight } = video
        if (!videoWidth || !videoHeight) return finalizar('16:9')
        finalizar(videoWidth >= videoHeight ? '16:9' : '9:16')
      }
      video.onerror = () => finalizar('16:9')
      video.src = url
    } catch {
      resolve('16:9')
    }
  })
}

/** Nome amigável para exibição (ex.: "meu video 720p.mp4" → "meu video 720p"). */
export function nomeSemExtensao(nome: string): string {
  return nome.replace(/\.[^./\\]+$/, '').trim()
}

export interface VideosAdminApi {
  listar(): Promise<VideoExplicativoRecord[]>
  /** Busca pública de UM vídeo ativo pelo código (para a página /video/{código}). */
  listarPublico(codigo: string): Promise<VideoExplicativoRecord | null>
  /** Validação barata do formato do código antes de ir à rede. */
  codigoValido(codigo: string): boolean
  enviar(dados: {
    file: File
    titulo: string
    orientacao: OrientacaoVideo
  }): Promise<VideoExplicativoRecord>
  salvarOrientacao(id: string, orientacao: OrientacaoVideo): Promise<VideoExplicativoRecord>
  alterarTitulo(id: string, titulo: string): Promise<VideoExplicativoRecord>
  alternarAtivo(id: string, ativo: boolean): Promise<VideoExplicativoRecord>
  excluir(id: string): Promise<void>
  urlPublica(codigo: string): string
  urlArquivo(
    record: Pick<VideoExplicativoRecord, 'id' | 'arquivo' | 'collectionId' | 'collectionName'>,
  ): string
  urlStreaming(codigo: string): string
}

export const videosApi: VideosAdminApi = {
  async listar() {
    return pb.collection(COLLECTION).getFullList<VideoExplicativoRecord>({ sort: '-created' })
  },

  async listarPublico(codigo) {
    if (!videosApi.codigoValido(codigo)) return null
    try {
      // Endpoint público do pb_hooks: a collection é restrita a mesa/admin.
      const resposta = await pb.send<{ success: boolean; data: MetaPublica | null }>(
        `/backend/v1/videos/${encodeURIComponent(codigo)}`,
        { method: 'GET' },
      )
      if (!resposta?.success || !resposta.data) return null
      return {
        id: resposta.data.id,
        titulo: resposta.data.titulo,
        orientacao: resposta.data.orientacao,
        // Campos de arquivo não são usados pela página pública.
        arquivo: '',
        codigo,
        ativo: true,
        created: '',
        updated: '',
      }
    } catch {
      return null
    }
  },

  codigoValido(codigo) {
    // "v" + 19 caracteres do alfabeto do $security.randomString (20 no total).
    return /^v[0-9a-zA-Z]{19}$/.test(codigo)
  },

  async enviar({ file, titulo, orientacao }) {
    if (file.size > MAX_UPLOAD_BYTES) {
      throw new Error(
        `O arquivo tem ${(file.size / (1024 * 1024)).toFixed(1)} MB — o limite é ${LIMITE_TAMANHO_VIDEO_MB} MB.`,
      )
    }
    if (file.type && file.type !== 'video/mp4') {
      throw new Error('Envie um vídeo no formato MP4.')
    }

    // O proxy da plataforma rejeita o corpo de ~50 MB do POST multipart direto
    // (HTTP N/A / "Failed to fetch", sem log no backend). O upload então vai em
    // PARTES de ~1 MB (base64, JSON) para /backend/v1/videos-upload (hook
    // videos_upload.js), que monta o arquivo no servidor e cria o registro.
    const TAMANHO_PARTE = 1024 * 1024 // 1 MB de vídeo por parte
    const totalPartes = Math.ceil(file.size / TAMANHO_PARTE)
    const totalBytes = file.size
    const nomeArquivo = file.name || 'video.mp4'

    const respostaInicio = await pb.send<{ success: boolean; uploadId: string }>(
      '/backend/v1/videos-upload/iniciar',
      {
        method: 'POST',
        body: { titulo: titulo.trim(), orientacao, nomeArquivo, totalBytes, totalPartes },
      },
    )
    if (!respostaInicio?.success || !respostaInicio.uploadId) {
      throw new Error('Servidor não aceitou o início do envio.')
    }
    const uploadId = respostaInicio.uploadId

    const enviarParte = async (indice: number) => {
      const comeco = indice * TAMANHO_PARTE
      const blob = file.slice(comeco, Math.min(comeco + TAMANHO_PARTE, totalBytes))
      const buffer = new Uint8Array(await blob.arrayBuffer())
      // base64 em blocos para não estourar a pilha de String.fromCharCode.
      let binario = ''
      const BLOCO = 0x8000
      for (let i = 0; i < buffer.length; i += BLOCO) {
        binario += String.fromCharCode.apply(
          null,
          buffer.subarray(i, Math.min(i + BLOCO, buffer.length)) as unknown as number[],
        )
      }
      const dados = btoa(binario)
      await pb.send(`/backend/v1/videos-upload/${encodeURIComponent(uploadId)}/parte/${indice}`, {
        method: 'POST',
        body: { dados },
      })
    }

    try {
      // Sequencial: evita sobrecarregar a rede do usuário e simplifica retry.
      for (let i = 0; i < totalPartes; i++) {
        try {
          await enviarParte(i)
        } catch {
          // Uma retentativa única por parte resolve falhas transitórias de rede.
          await enviarParte(i)
        }
      }
    } catch (err) {
      // Libera as partes já gravadas no servidor.
      try {
        await pb.send(`/backend/v1/videos-upload/${encodeURIComponent(uploadId)}`, {
          method: 'DELETE',
        })
      } catch {
        /* o hook também expira partes antigas; nada a fazer aqui */
      }
      throw new Error('Falha de rede durante o envio do vídeo. Tente novamente.')
    }

    try {
      const respostaFim = await pb.send<{
        success: boolean
        data: VideoExplicativoRecord
      }>(`/backend/v1/videos-upload/${encodeURIComponent(uploadId)}/concluir`, {
        method: 'POST',
        body: { titulo: titulo.trim(), orientacao, totalPartes },
      })
      if (!respostaFim?.success || !respostaFim.data) {
        throw new Error('Servidor não confirmou a conclusão do envio.')
      }
      return respostaFim.data
    } catch (err) {
      try {
        await pb.send(`/backend/v1/videos-upload/${encodeURIComponent(uploadId)}`, {
          method: 'DELETE',
        })
      } catch {
        /* idem */
      }
      throw err instanceof Error ? err : new Error('Falha ao concluir o envio do vídeo.')
    }
  },

  async salvarOrientacao(id, orientacao) {
    return pb.collection(COLLECTION).update<VideoExplicativoRecord>(id, { orientacao })
  },

  async alterarTitulo(id, titulo) {
    return pb.collection(COLLECTION).update<VideoExplicativoRecord>(id, { titulo: titulo.trim() })
  },

  async alternarAtivo(id, ativo) {
    return pb.collection(COLLECTION).update<VideoExplicativoRecord>(id, { ativo })
  },

  async excluir(id) {
    try {
      await pb.collection(COLLECTION).delete(id)
    } catch (err) {
      throw new Error(getErrorMessage(err, 'Não foi possível excluir o vídeo.'))
    }
  },

  urlPublica(codigo) {
    return `${window.location.origin}/video/${encodeURIComponent(codigo)}`
  },

  urlArquivo(record) {
    if (!record.arquivo) return ''
    return pb.files.getURL(record as unknown as RecordModelLike, record.arquivo, {
      download: false,
    })
  },
  // (nenhum outro método público usa urlArquivo; mantido para a pré-visualização
  // local do painel — que usa blob URL — e para uso administrativo futuro)

  urlStreaming(codigo) {
    // Endpoint do hook pb_hooks (mesma origem do backend), nunca a origem da SPA.
    const base = (import.meta.env.VITE_POCKETBASE_URL || '').replace(/\/+$/, '')
    return `${base}/backend/v1/videos-stream/${encodeURIComponent(codigo)}`
  },
}

type RecordModelLike = { id: string; collectionId?: string; collectionName?: string }

interface MetaPublica {
  id: string
  titulo: string
  orientacao: OrientacaoVideo
}
