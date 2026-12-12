import { useState, useRef } from 'react'
import { useVideosExplicativos, copiarLinkVideo } from '@/hooks/useVideosExplicativos'
import {
  detectarOrientacao,
  nomeSemExtensao,
  LIMITE_TAMANHO_VIDEO_MB,
  type VideoExplicativoRecord,
  type OrientacaoVideo,
} from '@/services/videos'
import { videosApi } from '@/services/videos'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Badge } from '@/components/ui/badge'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { toast } from '@/hooks/use-toast'
import {
  Upload,
  Copy,
  Trash2,
  Power,
  RefreshCw,
  Film,
  Smartphone,
  Monitor,
  Loader2,
  ExternalLink,
} from 'lucide-react'

const RotuloOrientacao: Record<OrientacaoVideo, string> = {
  '9:16': 'Vertical (9:16)',
  '16:9': 'Horizontal (16:9)',
}

/** Painel /mesa/videos — gestão de vídeos explicativos (restrito a mesa). */
export function VideosPage() {
  const {
    videos,
    carregando,
    enviando,
    recarregar,
    enviar,
    salvarOrientacao,
    alterarTitulo,
    alternarAtivo,
    excluir,
  } = useVideosExplicativos()

  const [arquivo, setArquivo] = useState<File | null>(null)
  const [titulo, setTitulo] = useState('')
  const [orientacao, setOrientacao] = useState<'auto' | OrientacaoVideo>('auto')
  const [orientacaoDetectada, setOrientacaoDetectada] = useState<OrientacaoVideo | null>(null)
  const [previaUrl, setPreviaUrl] = useState<string | null>(null)
  const [pendenteExcluir, setPendenteExcluir] = useState<VideoExplicativoRecord | null>(null)
  const inputArquivo = useRef<HTMLInputElement>(null)

  const aoEscolherArquivo = async (file: File | null) => {
    setArquivo(file)
    setOrientacaoDetectada(null)
    setPreviaUrl(null)
    if (!file) return
    if (titulo.trim() === '') setTitulo(nomeSemExtensao(file.name))
    const deteccao = await detectarOrientacao(file)
    setOrientacaoDetectada(deteccao)
    setPreviaUrl(URL.createObjectURL(file))
  }

  const enviarAgora = async () => {
    if (!arquivo) {
      toast({ title: 'Selecione um arquivo MP4', variant: 'destructive' })
      return
    }
    const ok = await enviar(arquivo, titulo, orientacao)
    if (ok) {
      setArquivo(null)
      setTitulo('')
      setOrientacao('auto')
      setOrientacaoDetectada(null)
      setPreviaUrl(null)
      if (inputArquivo.current) inputArquivo.current.value = ''
    }
  }

  const copiarLink = async (video: VideoExplicativoRecord) => {
    await copiarLinkVideo(video.codigo)
  }

  const abrir = (video: VideoExplicativoRecord) => {
    window.open(`/video/${encodeURIComponent(video.codigo)}`, '_blank', 'noopener')
  }

  const confirmarExcluir = async () => {
    if (!pendenteExcluir) return
    await excluir(pendenteExcluir)
    setPendenteExcluir(null)
  }

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 p-4 md:p-8">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-bold text-slate-900">Vídeos Explicativos</h1>
        <p className="text-sm text-slate-600">
          Upload de vídeos curtos (MP4, até {LIMITE_TAMANHO_VIDEO_MB} MB) compartilhados por link
          público com pessoas externas ao app. Cada vídeo recebe um código aleatório — o link
          funciona mesmo sem login.
        </p>
      </header>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Upload className="h-4 w-4" /> Enviar novo vídeo
          </CardTitle>
          <CardDescription>
            A orientação é detectada automaticamente pelas dimensões do arquivo e pode ser corrigida
            manualmente.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="grid gap-4 md:grid-cols-2">
            <div className="flex flex-col gap-2">
              <Label htmlFor="video-arquivo">Arquivo MP4</Label>
              <Input
                id="video-arquivo"
                ref={inputArquivo}
                type="file"
                accept="video/mp4"
                onChange={(e) => aoEscolherArquivo(e.target.files?.[0] ?? null)}
              />
              {arquivo && (
                <p className="text-xs text-slate-500">
                  {arquivo.name} · {(arquivo.size / (1024 * 1024)).toFixed(1)} MB
                </p>
              )}
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="video-titulo">Título</Label>
              <Input
                id="video-titulo"
                value={titulo}
                onChange={(e) => setTitulo(e.target.value)}
                placeholder="Ex.: Como credenciar um locatário"
                maxLength={200}
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="video-orientacao">Orientação do vídeo</Label>
              <Select
                value={orientacao}
                onValueChange={(v) => setOrientacao(v as 'auto' | OrientacaoVideo)}
              >
                <SelectTrigger id="video-orientacao">
                  <SelectValue placeholder="Detectar automaticamente" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="auto">
                    {orientacaoDetectada
                      ? `Detectar automaticamente (${RotuloOrientacao[orientacaoDetectada]})`
                      : 'Detectar automaticamente'}
                  </SelectItem>
                  <SelectItem value="16:9">Horizontal (16:9)</SelectItem>
                  <SelectItem value="9:16">Vertical (9:16)</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-end">
              <Button
                onClick={enviarAgora}
                disabled={!arquivo || enviando}
                className="w-full md:w-auto"
              >
                {enviando ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Enviando…
                  </>
                ) : (
                  <>
                    <Upload className="mr-2 h-4 w-4" /> Enviar vídeo
                  </>
                )}
              </Button>
            </div>
          </div>

          {previaUrl && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <p className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-500">
                Pré-visualização
              </p>
              <video
                src={previaUrl}
                controls
                playsInline
                className={`mx-auto max-h-64 rounded bg-black ${
                  orientacaoDetectada === '9:16' ? 'aspect-[9/16]' : 'aspect-video'
                }`}
              />
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0">
          <div>
            <CardTitle className="text-base">Vídeos publicados</CardTitle>
            <CardDescription>
              Copie o link público e compartilhe. Desativar pausa o link sem apagar o vídeo.
            </CardDescription>
          </div>
          <Button variant="outline" size="sm" onClick={recarregar} aria-label="Recarregar lista">
            <RefreshCw className="h-4 w-4" />
          </Button>
        </CardHeader>
        <CardContent>
          {carregando ? (
            <div className="flex items-center justify-center py-10 text-sm text-slate-500">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Carregando…
            </div>
          ) : videos.length === 0 ? (
            <p className="py-8 text-center text-sm text-slate-500">
              Nenhum vídeo enviado ainda. Use o formulário acima para publicar o primeiro.
            </p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {videos.map((video) => (
                <li key={video.id} className="flex flex-col gap-3 py-4 md:flex-row md:items-center">
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Film className="h-4 w-4 shrink-0 text-slate-400" />
                      <span className="truncate font-medium text-slate-900">{video.titulo}</span>
                      {video.orientacao === '9:16' ? (
                        <Badge variant="secondary" className="gap-1">
                          <Smartphone className="h-3 w-3" /> 9:16
                        </Badge>
                      ) : (
                        <Badge variant="secondary" className="gap-1">
                          <Monitor className="h-3 w-3" /> 16:9
                        </Badge>
                      )}
                      {!video.ativo && (
                        <Badge variant="outline" className="border-amber-300 text-amber-700">
                          Inativo
                        </Badge>
                      )}
                    </div>
                    <p className="truncate text-xs text-slate-500">
                      {videosApi.urlPublica(video.codigo)} ·{' '}
                      {new Date(video.created).toLocaleDateString('pt-BR')}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <Button size="sm" variant="outline" onClick={() => copiarLink(video)}>
                      <Copy className="mr-1.5 h-3.5 w-3.5" /> Copiar link
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => abrir(video)}
                      aria-label={`Abrir ${video.titulo}`}
                    >
                      <ExternalLink className="h-4 w-4" />
                    </Button>
                    <Select
                      value={video.orientacao}
                      onValueChange={(v) => salvarOrientacao(video.id, v as OrientacaoVideo)}
                    >
                      <SelectTrigger className="h-9 w-[150px]" aria-label="Alterar orientação">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="16:9">Horizontal (16:9)</SelectItem>
                        <SelectItem value="9:16">Vertical (9:16)</SelectItem>
                      </SelectContent>
                    </Select>
                    <Button
                      size="sm"
                      variant={video.ativo ? 'secondary' : 'default'}
                      onClick={() => alternarAtivo(video.id, !video.ativo)}
                      aria-label={
                        video.ativo ? `Desativar ${video.titulo}` : `Ativar ${video.titulo}`
                      }
                    >
                      <Power className="h-4 w-4" />
                    </Button>
                    <Button
                      size="sm"
                      variant="destructive"
                      onClick={() => setPendenteExcluir(video)}
                      aria-label={`Excluir ${video.titulo}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Dialog open={!!pendenteExcluir} onOpenChange={(open) => !open && setPendenteExcluir(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Excluir vídeo definitivamente?</DialogTitle>
            <DialogDescription>
              “{pendenteExcluir?.titulo}” será removido junto com o arquivo do armazenamento — o
              link público deixará de funcionar e não há como recuperar.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPendenteExcluir(null)}>
              Cancelar
            </Button>
            <Button variant="destructive" onClick={confirmarExcluir}>
              <Trash2 className="mr-1.5 h-4 w-4" /> Excluir
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
