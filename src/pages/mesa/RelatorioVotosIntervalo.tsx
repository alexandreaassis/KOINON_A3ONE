import { useCallback, useEffect, useMemo, useState } from 'react'
import { Hourglass } from 'lucide-react'
import { api, CedulaRecord, ComprovanteRecord, DeliberacaoRecord } from '@/lib/api'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useToast } from '@/hooks/use-toast'
import { cn } from '@/lib/utils'
import { dataHoraPtBr } from '@/components/mesa/relatoriosSessoes'

/**
 * Relatório (b) — Votos do Intervalo (rodada 3, art. 1.353 CC)
 * Lista cada cédula com origem='intervalo': unidade real (comprovante, ligado
 * por recibo_codigo), votante, opção, canal e data/hora — filtrável pelo
 * intervalo entre duas sessões. Leitura-only: nunca altera cédulas.
 */

const ROTULO_OPCAO: Record<string, string> = {
  favoravel: 'Favorável',
  contrario: 'Contrário',
  abstencao: 'Abstenção',
}

const rotuloOpcao = (op: string) => ROTULO_OPCAO[op] || op

const rotuloIntervalo = (c: CedulaRecord): string => c.intervalo_entre || 'Intervalo'

export const RelatorioVotosIntervaloPage: React.FC = () => {
  const { toast } = useToast()
  const [deliberacoes, setDeliberacoes] = useState<DeliberacaoRecord[]>([])
  const [deliberacaoAtiva, setDeliberacaoAtiva] = useState<DeliberacaoRecord | null>(null)
  const [cedulas, setCedulas] = useState<CedulaRecord[]>([])
  const [comprovantes, setComprovantes] = useState<ComprovanteRecord[]>([])
  const [intervaloSelecionado, setIntervaloSelecionado] = useState<string>('todos')
  const [carregando, setCarregando] = useState(true)

  const carregar = useCallback(
    async (delibId?: string) => {
      setCarregando(true)
      try {
        const delibs = await api.getDeliberacoes()
        setDeliberacoes(delibs)
        const delib = delibId
          ? delibs.find((d) => d.id === delibId) || delibs[0]
          : delibs.find((d) => d.status !== 'PUBLICADA' && d.status !== 'ENCERRADA') || delibs[0]
        setDeliberacaoAtiva(delib || null)
        if (delib) {
          const [ceds, comps] = await Promise.all([
            api.getCedulas(delib.id),
            api.getComprovantesPorDeliberacao(delib.id).catch(() => []),
          ])
          setCedulas(ceds)
          setComprovantes(comps)
        } else {
          setCedulas([])
          setComprovantes([])
        }
      } catch (err: unknown) {
        toast({
          title: 'Erro ao carregar o relatório',
          description: err instanceof Error ? err.message : 'Tente novamente.',
          variant: 'destructive',
        })
      } finally {
        setCarregando(false)
      }
    },
    [toast],
  )

  useEffect(() => {
    carregar()
  }, [carregar])

  /** recibo_codigo (cédula) → comprovante (unidade real + momento do voto) */
  const comprovantePorRecibo = useMemo(() => {
    const mapa = new Map<string, ComprovanteRecord>()
    comprovantes.forEach((c: ComprovanteRecord & { codigo_recibo?: string }) => {
      if (c.codigo_conferencia) mapa.set(c.codigo_conferencia.toUpperCase(), c)
      const recibo = (c as { codigo_recibo?: string }).codigo_recibo
      if (recibo) mapa.set(recibo.toUpperCase(), c)
    })
    return mapa
  }, [comprovantes])

  const votosIntervalo = useMemo(
    () =>
      cedulas
        .filter((c) => c.origem === 'intervalo' && !c.anulada)
        .sort((a, b) =>
          (a.timestamp || a.created || '').localeCompare(b.timestamp || b.created || ''),
        ),
    [cedulas],
  )

  const intervalosDisponiveis = useMemo(() => {
    const conjunto = new Set<string>()
    votosIntervalo.forEach((c) => conjunto.add(rotuloIntervalo(c)))
    return Array.from(conjunto).sort()
  }, [votosIntervalo])

  const votosFiltrados = useMemo(
    () =>
      intervaloSelecionado === 'todos'
        ? votosIntervalo
        : votosIntervalo.filter((c) => rotuloIntervalo(c) === intervaloSelecionado),
    [votosIntervalo, intervaloSelecionado],
  )

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-slate-900 flex items-center gap-2">
            <Hourglass className="h-5 w-5 text-amber-600" /> Votos do Intervalo
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            Votos colhidos entre as sessões da assembleia permanente (art. 1.353 do Código Civil) —
            com origem, canal e data/hora de cada cédula.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {deliberacoes.length > 0 && (
            <Select value={deliberacaoAtiva?.id || ''} onValueChange={(val) => carregar(val)}>
              <SelectTrigger className="w-[220px]">
                <SelectValue placeholder="Assembleia" />
              </SelectTrigger>
              <SelectContent>
                {deliberacoes.map((d) => (
                  <SelectItem key={d.id} value={d.id}>
                    {d.titulo || 'Assembleia'}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          <Select value={intervaloSelecionado} onValueChange={setIntervaloSelecionado}>
            <SelectTrigger className="w-[260px]" aria-label="Filtrar por intervalo">
              <SelectValue placeholder="Intervalo" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="todos">Todos os intervalos</SelectItem>
              {intervalosDisponiveis.map((iv) => (
                <SelectItem key={iv} value={iv}>
                  {iv}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button variant="outline" onClick={() => carregar(deliberacaoAtiva?.id)}>
            Atualizar
          </Button>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            {deliberacaoAtiva?.titulo || 'Assembleia'} — {votosFiltrados.length} voto
            {votosFiltrados.length === 1 ? '' : 's'} no intervalo
          </CardTitle>
        </CardHeader>
        <CardContent>
          {carregando ? (
            <p className="text-sm text-slate-500 py-6 text-center">Carregando…</p>
          ) : votosFiltrados.length === 0 ? (
            <p className="text-sm text-slate-500 py-6 text-center">
              Nenhum voto com origem “intervalo” para os filtros selecionados.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm border-collapse">
                <thead>
                  <tr className="bg-slate-100 text-left text-[11px] uppercase tracking-wider text-slate-600">
                    <th className="px-3 py-2 border border-slate-200">Unidade</th>
                    <th className="px-3 py-2 border border-slate-200">Votante</th>
                    <th className="px-3 py-2 border border-slate-200">Opção</th>
                    <th className="px-3 py-2 border border-slate-200">Canal</th>
                    <th className="px-3 py-2 border border-slate-200">Intervalo</th>
                    <th className="px-3 py-2 border border-slate-200">Data e hora</th>
                    <th className="px-3 py-2 border border-slate-200">Recibo</th>
                  </tr>
                </thead>
                <tbody>
                  {votosFiltrados.map((c) => {
                    const comp = comprovantePorRecibo.get((c.recibo_codigo || '').toUpperCase())
                    return (
                      <tr key={c.id} className="odd:bg-white even:bg-slate-50">
                        <td className="px-3 py-2 border border-slate-200 font-medium">
                          {comp?.unidade || '—'}
                        </td>
                        <td className="px-3 py-2 border border-slate-200">
                          {c.vinculo_votante || '—'}
                        </td>
                        <td className="px-3 py-2 border border-slate-200">
                          <span
                            className={cn(
                              'px-2 py-0.5 rounded text-xs font-medium',
                              c.opcao === 'favoravel' && 'bg-emerald-100 text-emerald-800',
                              c.opcao === 'contrario' && 'bg-red-100 text-red-800',
                              c.opcao === 'abstencao' && 'bg-slate-200 text-slate-700',
                            )}
                          >
                            {rotuloOpcao(String(c.opcao))}
                          </span>
                        </td>
                        <td className="px-3 py-2 border border-slate-200">
                          {comp ? 'Remoto (urna eletrônica)' : 'Lançamento manual'}
                        </td>
                        <td className="px-3 py-2 border border-slate-200">{rotuloIntervalo(c)}</td>
                        <td className="px-3 py-2 border border-slate-200">
                          {dataHoraPtBr(c.timestamp)}
                        </td>
                        <td className="px-3 py-2 border border-slate-200 font-mono text-xs">
                          {c.recibo_codigo || '—'}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}

export default RelatorioVotosIntervaloPage
