import { useState } from 'react'
import { useToast } from '@/hooks/use-toast'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { CalendarClock, Edit3, Plus, Trash2 } from 'lucide-react'
import pb from '@/lib/pocketbase/client'
import { api, type DeliberacaoStatus, type SessaoAssembleiaRecord } from '@/lib/api'

const ROTULO_STATUS: Record<string, string> = {
  agendada: 'Agendada',
  aberta: 'Aberta',
  encerrada: 'Encerrada',
}

interface FormularioSessao {
  numero: string
  titulo: string
  abertura_em: string
  encerramento_em: string
  status: 'agendada' | 'aberta' | 'encerrada'
  observacao: string
}

function formularioVazio(): FormularioSessao {
  return {
    numero: '',
    titulo: '',
    abertura_em: '',
    encerramento_em: '',
    status: 'agendada',
    observacao: '',
  }
}

/** Converte ISO ('2026-10-16T22:30:00.000Z') para valor de <input type="datetime-local"> */
function isoParaInput(iso?: string): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (isNaN(d.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** Formata ISO em data/hora de Brasília (pt-BR) */
export function formatarJanelaSessao(inicio?: string, fim?: string): string {
  if (!inicio && !fim) return '—'
  const fmt = (iso: string) =>
    new Date(iso).toLocaleString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })
  const partes: string[] = []
  if (inicio) partes.push(fmt(inicio))
  if (fim) partes.push(`até ${fmt(fim)}`)
  return partes.join(' ')
}

interface Props {
  deliberacaoId: string
  deliberacaoStatus: DeliberacaoStatus
  sessoes: SessaoAssembleiaRecord[]
  recarregar: () => Promise<void> | void
}

export function GestorSessoes({ deliberacaoId, deliberacaoStatus, sessoes, recarregar }: Props) {
  const { toast } = useToast()
  const [modalAberto, setModalAberto] = useState(false)
  const [editId, setEditId] = useState<string | null>(null)
  const [form, setForm] = useState<FormularioSessao>(formularioVazio())
  const [salvando, setSalvando] = useState(false)
  const [excluindo, setExcluindo] = useState<string | null>(null)

  const assembleiaAberta = deliberacaoStatus === 'ABERTA' || deliberacaoStatus === 'EM_VOTACAO'

  const abrirNova = () => {
    setEditId(null)
    setForm({ ...formularioVazio(), numero: String(sessoes.length + 1) })
    setModalAberto(true)
  }

  const abrirEditar = (s: SessaoAssembleiaRecord) => {
    setEditId(s.id)
    setForm({
      numero: String(s.numero ?? ''),
      titulo: s.titulo || '',
      abertura_em: isoParaInput(s.abertura_em),
      encerramento_em: isoParaInput(s.encerramento_em),
      status: s.status || 'agendada',
      observacao: s.observacao || '',
    })
    setModalAberto(true)
  }

  const salvar = async () => {
    if (!form.numero || !form.abertura_em || !form.encerramento_em) {
      toast({
        title: 'Campos obrigatórios',
        description: 'Informe número, abertura e encerramento da sessão.',
        variant: 'destructive',
      })
      return
    }
    if (form.encerramento_em <= form.abertura_em) {
      toast({
        title: 'Janela inválida',
        description: 'O encerramento deve ser depois da abertura.',
        variant: 'destructive',
      })
      return
    }
    setSalvando(true)
    try {
      const dados = {
        deliberacao: deliberacaoId,
        numero: Number(form.numero),
        titulo: form.titulo.trim(),
        abertura_em: new Date(form.abertura_em).toISOString(),
        encerramento_em: new Date(form.encerramento_em).toISOString(),
        status: form.status,
        observacao: form.observacao.trim(),
      }
      if (editId) {
        await api.atualizarSessao(editId, dados)
      } else {
        await api.criarSessao(dados)
      }
      toast({ title: editId ? 'Sessão atualizada' : 'Sessão criada' })
      setModalAberto(false)
      await recarregar()
    } catch (err: any) {
      toast({
        title: 'Erro ao salvar sessão',
        description: err?.message || 'Tente novamente.',
        variant: 'destructive',
      })
    } finally {
      setSalvando(false)
    }
  }

  const mudarStatus = async (
    s: SessaoAssembleiaRecord,
    novoStatus: 'aberta' | 'encerrada' | 'agendada',
  ) => {
    try {
      await api.atualizarSessao(s.id, { status: novoStatus })
      toast({
        title:
          novoStatus === 'aberta'
            ? `Sessão ${s.numero} aberta`
            : novoStatus === 'encerrada'
              ? `Sessão ${s.numero} encerrada`
              : `Sessão ${s.numero} devolvida para agendada`,
      })
      await recarregar()
    } catch (err: any) {
      toast({
        title: 'Erro ao alterar status',
        description: err?.message || 'Tente novamente.',
        variant: 'destructive',
      })
    }
  }

  const excluir = async (s: SessaoAssembleiaRecord) => {
    if (
      !confirm(
        `Excluir a Sessão ${s.numero}? Sessões com presenças ou votos vinculados não podem ser removidas.`,
      )
    )
      return
    setExcluindo(s.id)
    try {
      await pb.collection('assembleias_sessoes').delete(s.id)
      toast({ title: `Sessão ${s.numero} excluída` })
      await recarregar()
    } catch (err: any) {
      toast({
        title: 'Não foi possível excluir',
        description:
          err?.message ||
          'A sessão pode ter presenças ou votos vinculados — nestes casos ela permanece no histórico.',
        variant: 'destructive',
      })
    } finally {
      setExcluindo(null)
    }
  }

  return (
    <Card className="border-slate-200 shadow-xs">
      <CardHeader className="pb-3 flex flex-row items-start justify-between">
        <div>
          <CardTitle className="text-sm font-bold text-slate-800 flex items-center gap-2">
            <CalendarClock className="h-4 w-4 text-cyan-700" />
            Sessões da Assembleia (art. 1.353 CC)
          </CardTitle>
          <CardDescription className="text-xs text-slate-500">
            Janelas de deliberação da assembleia permanente. Cada sessão define o período em que os
            votos são colhidos como &ldquo;da sessão&rdquo;; fora delas, como &ldquo;do
            intervalo&rdquo;.
          </CardDescription>
        </div>
        <Button size="sm" variant="outline" onClick={abrirNova} className="text-xs h-8 shrink-0">
          <Plus className="mr-1 h-3.5 w-3.5" /> Nova Sessão
        </Button>
      </CardHeader>

      <CardContent className="space-y-2 pt-0">
        {sessoes.length === 0 ? (
          <div className="text-center py-5 text-xs text-slate-400 border border-dashed rounded-lg">
            Nenhuma sessão cadastrada. Crie a primeira janela com &ldquo;Nova Sessão&rdquo;.
          </div>
        ) : (
          sessoes.map((s) => (
            <div
              key={s.id}
              className="p-3 rounded-lg border border-slate-200 bg-slate-50/50 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
            >
              <div className="space-y-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-bold text-cyan-800 bg-cyan-100 px-2 py-0.5 rounded text-[11px]">
                    Sessão {s.numero}
                  </span>
                  <span className="font-semibold text-slate-900">
                    {s.titulo || `Sessão ${s.numero}`}
                  </span>
                  <Badge
                    variant="outline"
                    className={
                      s.status === 'aberta'
                        ? 'text-[10px] text-emerald-700 border-emerald-300 bg-emerald-50'
                        : s.status === 'encerrada'
                          ? 'text-[10px] text-slate-600 border-slate-300 bg-slate-100'
                          : 'text-[10px] text-amber-700 border-amber-300 bg-amber-50'
                    }
                  >
                    {ROTULO_STATUS[s.status] || s.status}
                  </Badge>
                </div>
                <p className="text-[11px] text-slate-500">
                  {formatarJanelaSessao(s.abertura_em, s.encerramento_em)}
                </p>
                {s.observacao && (
                  <p className="text-[11px] text-slate-500 italic">{s.observacao}</p>
                )}
              </div>

              <div className="flex items-center gap-1 shrink-0">
                {s.status !== 'aberta' && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={!assembleiaAberta}
                    title={
                      assembleiaAberta
                        ? 'Abrir a janela de votação desta sessão'
                        : 'A assembleia precisa estar aberta para abrir a sessão'
                    }
                    onClick={() => mudarStatus(s, 'aberta')}
                    className="text-[11px] h-7 text-emerald-700 border-emerald-300 hover:bg-emerald-50"
                  >
                    Abrir
                  </Button>
                )}
                {s.status === 'aberta' && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => mudarStatus(s, 'encerrada')}
                    className="text-[11px] h-7 text-slate-700"
                  >
                    Encerrar
                  </Button>
                )}
                {s.status === 'encerrada' && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => mudarStatus(s, 'agendada')}
                    className="text-[11px] h-7 text-slate-500"
                  >
                    Reabrir edição
                  </Button>
                )}
                <Button
                  size="icon"
                  variant="ghost"
                  onClick={() => abrirEditar(s)}
                  className="text-slate-400 hover:text-cyan-700 hover:bg-cyan-50 h-7 w-7"
                  title="Editar sessão"
                >
                  <Edit3 className="h-3.5 w-3.5" />
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  disabled={excluindo === s.id}
                  onClick={() => excluir(s)}
                  className="text-slate-400 hover:text-red-600 hover:bg-red-50 h-7 w-7"
                  title="Excluir sessão"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          ))
        )}
      </CardContent>

      {/* Modal Criar/Editar Sessão */}
      <Dialog open={modalAberto} onOpenChange={setModalAberto}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-slate-900">
              {editId ? `Editar Sessão ${form.numero}` : 'Nova Sessão'}
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-600">
              A janela de abertura/encerramento classifica os votos como da sessão (dentro dela) ou
              do intervalo (fora dela).
            </DialogDescription>
          </DialogHeader>

          <form
            onSubmit={(e) => {
              e.preventDefault()
              salvar()
            }}
            className="space-y-3 py-2 text-xs"
          >
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor="sessao-numero" className="text-xs font-semibold">
                  Número
                </Label>
                <Input
                  id="sessao-numero"
                  type="number"
                  min={1}
                  required
                  value={form.numero}
                  onChange={(e) => setForm({ ...form, numero: e.target.value })}
                  className="text-xs h-9"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="sessao-status" className="text-xs font-semibold">
                  Status
                </Label>
                <Select
                  value={form.status}
                  onValueChange={(v) =>
                    setForm({ ...form, status: v as FormularioSessao['status'] })
                  }
                >
                  <SelectTrigger id="sessao-status" className="text-xs h-9">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="agendada">Agendada</SelectItem>
                    <SelectItem value="aberta">Aberta</SelectItem>
                    <SelectItem value="encerrada">Encerrada</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-1">
              <Label htmlFor="sessao-titulo" className="text-xs font-semibold">
                Título (opcional)
              </Label>
              <Input
                id="sessao-titulo"
                value={form.titulo}
                onChange={(e) => setForm({ ...form, titulo: e.target.value })}
                placeholder="Ex: Sessão de instalação e primeira votação"
                className="text-xs h-9"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor="sessao-abertura" className="text-xs font-semibold">
                  Abertura
                </Label>
                <Input
                  id="sessao-abertura"
                  type="datetime-local"
                  required
                  value={form.abertura_em}
                  onChange={(e) => setForm({ ...form, abertura_em: e.target.value })}
                  className="text-xs h-9"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="sessao-encerramento" className="text-xs font-semibold">
                  Encerramento
                </Label>
                <Input
                  id="sessao-encerramento"
                  type="datetime-local"
                  required
                  value={form.encerramento_em}
                  onChange={(e) => setForm({ ...form, encerramento_em: e.target.value })}
                  className="text-xs h-9"
                />
              </div>
            </div>

            <div className="space-y-1">
              <Label htmlFor="sessao-observacao" className="text-xs font-semibold">
                Observação (opcional)
              </Label>
              <Textarea
                id="sessao-observacao"
                rows={2}
                value={form.observacao}
                onChange={(e) => setForm({ ...form, observacao: e.target.value })}
                placeholder="Ex: pauta suspensa e retomada em nova data"
                className="text-xs"
              />
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setModalAberto(false)}
                className="text-xs"
              >
                Cancelar
              </Button>
              <Button type="submit" size="sm" disabled={salvando} className="text-xs">
                {salvando ? 'Salvando…' : 'Salvar'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </Card>
  )
}
