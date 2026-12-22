import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, BarChart3, CalendarClock, CheckCircle2, Layers, XCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { api, type DeliberacaoRecord } from '@/lib/api'
import { useToast } from '@/hooks/use-toast'
import { cn } from '@/lib/utils'
import { rotularItemPauta } from '@/lib/tituloItemPauta'
import { mapaVotanteComprovante } from '@/components/mesa/relatoriosSessoes'

/** Rótulo pt-BR da opção de voto (padrão da apuração) */
export const rotuloOpcao = (opcao?: string): string => {
  switch (opcao) {
    case 'favoravel':
      return 'Favorável'
    case 'contrario':
      return 'Contrário'
    case 'abstencao':
      return 'Abstenção'
    default:
      return opcao ? `Opção ${opcao}` : '—'
  }
}

/** Cor do texto por opção */
export const corOpcao = (opcao?: string): string => {
  switch (opcao) {
    case 'favoravel':
      return 'text-emerald-700'
    case 'contrario':
      return 'text-red-700'
    case 'abstencao':
      return 'text-amber-700'
    default:
      return 'text-slate-700'
  }
}

const dataHoraPtBr = (iso?: string): string => {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleString('pt-BR')
}

/** Relatório (c) — Mapa consolidado por unidade (sessões art. 1.353 CC) */
export const RelatorioMapaConsolidadoPage: React.FC = () => {
  const { toast } = useToast()
  const [deliberacoes, setDeliberacoes] = useState<DeliberacaoRecord[]>([])
  const [deliberacaoId, setDeliberacaoId] = useState('')
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState<string | null>(null)

  const [linhas, setLinhas] = useState<
    import('@/components/mesa/relatoriosSessoes').LinhaMapaConsolidado[]
  >([])
  const [totais, setTotais] = useState<
    import('@/components/mesa/relatoriosSessoes').TotaisMapaConsolidado | null
  >(null)

  const carregar = useCallback(async () => {
    setCarregando(true)
    setErro(null)
    try {
      const delibs = await api.getDeliberacoes()
      setDeliberacoes(delibs)
      const alvo = deliberacaoId
        ? delibs.find((d) => d.id === deliberacaoId)
        : delibs.find((d) => d.status !== 'PUBLICADA' && d.status !== 'ENCERRADA') || delibs[0]
      const idAlvo = alvo?.id || ''
      if (deliberacaoId !== idAlvo) setDeliberacaoId(idAlvo)

      if (!idAlvo) {
        setLinhas([])
        setTotais(null)
        return
      }

      const [unidades, cedulas, comprovantes] = await Promise.all([
        api.getUnidades(),
        api.getCedulas(idAlvo).catch(() => []),
        api.getComprovantesPorDeliberacao(idAlvo).catch(() => []),
      ])

      const mapaVotante = mapaVotanteComprovante(comprovantes)
      const resultado = await montarMapaConsolidado(idAlvo, unidades, cedulas, mapaVotante)
      setLinhas(resultado.linhas)
      setTotais(resultado.totais)
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Falha ao carregar o mapa consolidado.'
      setErro(msg)
      toast({ title: 'Erro ao carregar dados', description: msg, variant: 'destructive' })
    } finally {
      setCarregando(false)
    }
  }, [deliberacaoId, toast])

  useEffect(() => {
    carregar()
  }, [carregar])

  const deliberacaoSelecionada = deliberacoes.find((d) => d.id === deliberacaoId) || null

  return (
    <div className="space-y-6">
      {/* Cabeçalho */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-slate-900 flex items-center gap-2">
            <BarChart3 className="h-5 w-5 text-cyan-700" /> Mapa Consolidado por Unidade
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            Uma linha por unidade — voto final (último voto válido), canal, data/hora e origem
            (sessão ou intervalo), com totais, quórum e resultado da matéria.
          </p>
        </div>
        <Button asChild variant="outline" size="sm">
          <Link to="/mesa/relatorios">
            <ArrowLeft className="mr-1 h-4 w-4" /> Relatórios da Mesa
          </Link>
        </Button>
      </div>

      {/* Seletor de deliberação */}
      <Card>
        <CardContent className="pt-6">
          <div className="space-y-2 max-w-md">
            <Label htmlFor="sel-delib-consolidado">Assembleia</Label>
            <Select
              value={deliberacaoId}
              onValueChange={(v) => {
                setDeliberacaoId(v)
              }}
            >
              <SelectTrigger id="sel-delib-consolidado">
                <SelectValue placeholder="Selecione a assembleia" />
              </SelectTrigger>
              <SelectContent>
                {deliberacoes.map((d) => (
                  <SelectItem key={d.id} value={d.id}>
                    {d.titulo || d.id}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>

      {carregando ? (
        <div className="space-y-2">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-10 w-full" />
          ))}
        </div>
      ) : erro ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-red-700">{erro}</CardContent>
        </Card>
      ) : (
        <>
          {/* Quadro de totais / quórum / resultado */}
          {totais && (
            <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-xs font-medium text-slate-500 flex items-center gap-1">
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" /> Favoráveis
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <p className="text-2xl font-bold text-emerald-700">{totais.favoraveis}</p>
                  <p className="text-[11px] text-slate-500">
                    {totais.percentualFavoraveisUnidades}% das unidades ·{' '}
                    {totais.percentualFavoraveisFracoes}% das frações
                  </p>
                </CardContent>
              </Card>
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-xs font-medium text-slate-500 flex items-center gap-1">
                    <XCircle className="h-3.5 w-3.5 text-red-600" /> Contrários
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <p className="text-2xl font-bold text-red-700">{totais.contrarios}</p>
                  <p className="text-[11px] text-slate-500">
                    {totais.percentualContrariosUnidades}% das unidades ·{' '}
                    {totais.percentualContrariosFracoes}% das frações
                  </p>
                </CardContent>
              </Card>
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-xs font-medium text-slate-500">Abstenções</CardTitle>
                </CardHeader>
                <CardContent>
                  <p className="text-2xl font-bold text-amber-700">{totais.abstencoes}</p>
                  <p className="text-[11px] text-slate-500">
                    {totais.percentualAbstencoesUnidades}% das unidades
                  </p>
                </CardContent>
              </Card>
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-xs font-medium text-slate-500">Não votantes</CardTitle>
                </CardHeader>
                <CardContent>
                  <p className="text-2xl font-bold text-slate-600">{totais.naoVotantes}</p>
                  <p className="text-[11px] text-slate-500">de {totais.totalUnidades} unidades</p>
                </CardContent>
              </Card>
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-xs font-medium text-slate-500 flex items-center gap-1">
                    <CalendarClock className="h-3.5 w-3.5 text-cyan-700" /> Quórum exigido
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <p className="text-2xl font-bold text-cyan-800">{totais.quorumExigido}</p>
                  <p className="text-[11px] text-slate-500">
                    2/3 de {totais.totalUnidades} unidades (cálculo do backend)
                  </p>
                </CardContent>
              </Card>
              <Card
                className={cn(
                  totais.resultadoAtingido
                    ? 'border-emerald-300 bg-emerald-50/40'
                    : 'border-amber-300 bg-amber-50/40',
                )}
              >
                <CardHeader className="pb-2">
                  <CardTitle className="text-xs font-medium text-slate-500">Resultado</CardTitle>
                </CardHeader>
                <CardContent>
                  <p
                    className={cn(
                      'text-lg font-bold',
                      totais.resultadoAtingido ? 'text-emerald-700' : 'text-amber-700',
                    )}
                  >
                    {totais.resultadoAtingido ? 'ATINGIDO' : 'NÃO ATINGIDO'}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {totais.percentualFavoraveisUnidades}% de votos favoráveis
                  </p>
                </CardContent>
              </Card>
            </div>
          )}

          {/* Tabela por unidade */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm font-semibold text-slate-800 flex items-center gap-2">
                <Layers className="h-4 w-4 text-cyan-700" />
                Unidades ({linhas.length})
                {deliberacaoSelecionada
                  ? ` — ${deliberacaoSelecionada.titulo || deliberacaoSelecionada.id}`
                  : ''}
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-slate-50">
                      <TableHead className="text-center">Unidade</TableHead>
                      <TableHead className="text-right">Fração ideal</TableHead>
                      <TableHead>Voto final</TableHead>
                      <TableHead>Canal</TableHead>
                      <TableHead>Data e hora</TableHead>
                      <TableHead>Origem</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {linhas.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={6} className="py-10 text-center text-sm text-slate-500">
                          Nenhuma unidade encontrada para esta assembleia.
                        </TableCell>
                      </TableRow>
                    ) : (
                      linhas.map((l) => (
                        <TableRow key={l.unidadeId}>
                          <TableCell className="text-center font-semibold text-slate-800">
                            {l.rotuloUnidade}
                          </TableCell>
                          <TableCell className="text-right text-slate-600">
                            {l.fracaoIdeal != null
                              ? l.fracaoIdeal.toLocaleString('pt-BR', {
                                  minimumFractionDigits: 4,
                                  maximumFractionDigits: 6,
                                })
                              : '—'}
                          </TableCell>
                          <TableCell className={cn('font-medium', corOpcao(l.opcao))}>
                            {rotuloOpcao(l.opcao)}
                          </TableCell>
                          <TableCell className="text-slate-700">{l.canal}</TableCell>
                          <TableCell className="text-slate-600 whitespace-nowrap">
                            {dataHoraPtBr(l.dataHora)}
                          </TableCell>
                          <TableCell>
                            {l.origem ? (
                              <span
                                className={cn(
                                  'inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold',
                                  l.origem === 'sessao'
                                    ? 'bg-cyan-100 text-cyan-800'
                                    : 'bg-violet-100 text-violet-800',
                                )}
                              >
                                {l.origem === 'sessao'
                                  ? `Sessão — ${l.sessaoTitulo || l.sessaoId}`
                                  : `Intervalo — ${l.intervaloEntre || 'n/d'}`}
                              </span>
                            ) : (
                              <span className="text-slate-400 text-xs">—</span>
                            )}
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  )
}

/** Monta o mapa consolidado chamando o endpoint dedicado do backend */
async function montarMapaConsolidado(
  deliberacaoId: string,
  unidades: Awaited<ReturnType<typeof api.getUnidades>>,
  _cedulas: Awaited<ReturnType<typeof api.getCedulas>>,
  _mapaVotante: Map<string, { nome: string; dataHora: string }>,
): Promise<{
  linhas: import('@/components/mesa/relatoriosSessoes').LinhaMapaConsolidado[]
  totais: import('@/components/mesa/relatoriosSessoes').TotaisMapaConsolidado | null
}> {
  const resposta = await api.getMapaConsolidado(deliberacaoId)
  const rotuloDe = (id: string): string => {
    const u = unidades.find((x) => x.id === id)
    if (!u) return id
    return [u.identificador, u.bloco ? `Bl. ${u.bloco}` : ''].filter(Boolean).join(' · ')
  }
  const rotuloItem = await rotularItemPauta
  const linhas = resposta.linhas.map((l) => ({
    ...l,
    rotuloUnidade: rotuloDe(l.unidadeId),
    rotuloItem: typeof l.item === 'string' ? rotuloItem(l.item) : '',
  }))
  return { linhas, totais: resposta.totais }
}
