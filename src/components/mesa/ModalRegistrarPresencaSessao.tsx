import React, { useMemo } from 'react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Checkbox } from '@/components/ui/checkbox'
import { Textarea } from '@/components/ui/textarea'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { AlertTriangle, Loader2 } from 'lucide-react'
import { formatarUnidadeComBloco } from '@/lib/formatadorUnidade'
import { janelaSessaoTextoCurto, tituloCurtoSessao } from '@/lib/listaPresencaSessoes'
import { formatarCpf, limparCpf, validarCpf, MSG_CPF_INVALIDO } from '@/lib/cpf'

export interface SessaoDialogo {
  id: string
  numero?: number
  titulo?: string
  status: string
  abertura_em?: string
  encerramento_em?: string
}

export type FormaPresencaSessao = 'presencial' | 'remoto' | 'procuracao'

export interface ModalRegistrarPresencaSessaoProps {
  aberto: boolean
  onOpenChange: (aberto: boolean) => void
  sessoes: SessaoDialogo[]
  sessaoId: string
  onSessaoChange: (id: string) => void
  unidades: {
    id: string
    identificador?: string | null
    bloco?: string | null
    tipo_unidade?: string | null
  }[]
  unidadeId: string
  onUnidadeChange: (id: string) => void
  retroativo: boolean
  onRetroativoChange: (v: boolean) => void
  justificativa: string
  onJustificativaChange: (v: string) => void
  dataHora: string
  onDataHoraChange: (v: string) => void
  /** Forma do comparecimento: presencial (padrão) ou por procuração */
  forma: FormaPresencaSessao
  onFormaChange: (v: FormaPresencaSessao) => void
  /** Por procuração: nome e CPF de quem representa a unidade */
  nomeProcurador: string
  onNomeProcuradorChange: (v: string) => void
  cpfProcurador: string
  onCpfProcuradorChange: (v: string) => void
  salvando: boolean
  onConfirmar: () => void
  /**
   * v0.0.392: modo EDIÇÃO (correção de presença) — texto do título/botão
   * muda e o botão de confirmação exige a justificativa preenchida.
   */
  modoEdicao?: boolean
}

/** Texto do botão de confirmação, conforme o modo do modal */
export const rotuloBotaoConfirmarPresencaSessao = (modoEdicao?: boolean): string =>
  modoEdicao ? 'Salvar correção' : 'Registrar presença'

/**
 * Modal "Registrar presença em sessão" (art. 1.353 CC — sessões permanentes).
 * Fluxo OFICIAL de lançamento de presença por sessão, inclusive RETROATIVO
 * (sessão encerrada): checkbox + justificativa obrigatória + data/hora opcional
 * do comparecimento. Auditoria encadeada 'presenca_vinculada_sessao' no hook.
 *
 * Forma do comparecimento: "Presencial" (padrão, como sempre) ou "Por
 * procuração" — quando a unidade compareceu representada, os campos
 * Nome/CPF do(a) procurador(a) tornam-se obrigatórios e vão para o registro
 * de presenças e para o evento de auditoria encadeado.
 */
export const ModalRegistrarPresencaSessao: React.FC<ModalRegistrarPresencaSessaoProps> = ({
  aberto,
  onOpenChange,
  sessoes,
  sessaoId,
  onSessaoChange,
  unidades,
  unidadeId,
  onUnidadeChange,
  retroativo,
  onRetroativoChange,
  justificativa,
  onJustificativaChange,
  dataHora,
  onDataHoraChange,
  forma,
  onFormaChange,
  nomeProcurador,
  onNomeProcuradorChange,
  cpfProcurador,
  onCpfProcuradorChange,
  salvando,
  onConfirmar,
  modoEdicao,
}) => {
  const sessao = useMemo(() => sessoes.find((s) => s.id === sessaoId) || null, [sessoes, sessaoId])
  const sessaoEncerrada = !!sessao && (sessao.status === 'encerrada' || !!sessao.encerramento_em)
  const porProcuracao = forma === 'procuracao'

  const cpfProcDigits = limparCpf(cpfProcurador)
  const cpfProcValido = !porProcuracao || validarCpf(cpfProcurador)
  const nomeProcValido = !porProcuracao || nomeProcurador.trim().length >= 3

  const podeSalvar =
    !!sessaoId &&
    !!unidadeId &&
    (!retroativo || justificativa.trim().length >= 5) &&
    nomeProcValido &&
    cpfProcValido &&
    (!modoEdicao || justificativa.trim().length >= 5) &&
    !salvando

  return (
    <Dialog open={aberto} onOpenChange={(o) => !salvando && onOpenChange(o)}>
      <DialogContent className="max-w-lg bg-white text-[#12314F]">
        <DialogHeader>
          <DialogTitle>
            {modoEdicao ? 'Corrigir presença' : 'Registrar presença em sessão'}
          </DialogTitle>
          <DialogDescription>
            {modoEdicao
              ? 'Corrige a presença JÁ REGISTRADA da unidade (forma e dados do procurador) — update no registro original, valores anteriores preservados na auditoria encadeada com a justificativa.'
              : 'Lança a presença de uma unidade numa sessão da assembleia — inclusive depois do encerramento (lançamento retroativo, sempre com justificativa auditada).'}
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-4 py-2">
          <div className="grid gap-1.5">
            <Label htmlFor="pr-sessao">Sessão</Label>
            <Select value={sessaoId} onValueChange={onSessaoChange} disabled={modoEdicao}>
              <SelectTrigger id="pr-sessao" aria-label="Selecionar sessão">
                <SelectValue placeholder="Selecione a sessão" />
              </SelectTrigger>
              <SelectContent>
                {sessoes.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {tituloCurtoSessao(s as never)}
                    {janelaSessaoTextoCurto(s as never)
                      ? ` — ${janelaSessaoTextoCurto(s as never)}`
                      : ''}
                    {s.status === 'encerrada' ? ' (encerrada)' : ''}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="pr-unidade">Unidade</Label>
            <Select value={unidadeId} onValueChange={onUnidadeChange} disabled={modoEdicao}>
              <SelectTrigger id="pr-unidade" aria-label="Selecionar unidade">
                <SelectValue placeholder="Selecione a unidade" />
              </SelectTrigger>
              <SelectContent className="max-h-72">
                {unidades.map((u) => (
                  <SelectItem key={u.id} value={u.id}>
                    {formatarUnidadeComBloco(u)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="pr-forma">Forma do comparecimento</Label>
            <Select value={forma} onValueChange={(v) => onFormaChange(v as FormaPresencaSessao)}>
              <SelectTrigger id="pr-forma" aria-label="Selecionar forma do comparecimento">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="presencial">Presencial (no salão)</SelectItem>
                <SelectItem value="remoto">Remoto (canal digital)</SelectItem>
                <SelectItem value="procuracao">Por procuração</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {porProcuracao && (
            <div className="rounded-[10px] border border-[#D5DCE5] bg-[#F8FAFC] p-3 grid gap-2.5">
              <p className="text-xs text-[#5C6B7A]">
                A presença fica em nome do(a) procurador(a) que representa a unidade em nome do
                titular. Os dados vão para a Lista de Presença (coluna Procurador(a)) e para a
                auditoria.
              </p>
              <div className="grid gap-1.5">
                <Label htmlFor="pr-proc-nome">
                  Nome do procurador(a) <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="pr-proc-nome"
                  type="text"
                  autoComplete="off"
                  value={nomeProcurador}
                  onChange={(e) => onNomeProcuradorChange(e.target.value)}
                  maxLength={200}
                  placeholder="Ex.: Maria Silva"
                  className="text-[13px]"
                  aria-invalid={!!nomeProcurador && !nomeProcValido}
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="pr-proc-cpf">
                  CPF do procurador(a) <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="pr-proc-cpf"
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  value={cpfProcurador}
                  onChange={(e) => onCpfProcuradorChange(formatarCpf(e.target.value))}
                  maxLength={14}
                  placeholder="000.000.000-00"
                  className="text-[13px] font-mono"
                  aria-invalid={!!cpfProcurador && !cpfProcValido}
                />
                {cpfProcurador && !cpfProcValido && (
                  <p className="text-[11px] text-destructive">{MSG_CPF_INVALIDO}</p>
                )}
              </div>
            </div>
          )}

          <div className="rounded-[10px] border border-[#D5DCE5] bg-[#F8FAFC] p-3 grid gap-2.5">
            {!modoEdicao && (
              <div className="flex items-start gap-2.5">
                <Checkbox
                  id="pr-retroativo"
                  checked={retroativo}
                  onCheckedChange={(v) => onRetroativoChange(v === true)}
                  className="mt-0.5"
                />
                <div className="grid gap-0.5">
                  <Label
                    htmlFor="pr-retroativo"
                    className="text-[13px] font-semibold cursor-pointer"
                  >
                    Lançamento retroativo
                  </Label>
                  <p className="text-xs text-[#5C6B7A]">
                    Marque quando a sessão já estiver encerrada. O lançamento fica registrado na
                    trilha de auditoria com a justificativa informada.
                  </p>
                </div>
              </div>
            )}

            {(retroativo || modoEdicao) && (
              <div className="grid gap-1.5">
                <Label htmlFor="pr-justificativa">
                  Justificativa <span className="text-destructive">*</span>
                </Label>
                <Textarea
                  id="pr-justificativa"
                  value={justificativa}
                  onChange={(e) => onJustificativaChange(e.target.value)}
                  rows={3}
                  maxLength={1000}
                  placeholder={
                    modoEdicao
                      ? 'Ex.: procuradora informada pelo titular; registro lançado sem os dados dela.'
                      : 'Ex.: condômino compareceu presencialmente e o registro não foi lançado no momento.'
                  }
                  className="text-[13px]"
                />
                <p className="text-[11px] text-[#5C6B7A]">
                  Mínimo de 5 caracteres. A justificativa vai para o evento de auditoria encadeado.
                </p>
              </div>
            )}

            {retroativo && !modoEdicao && (
              <div className="grid gap-1.5">
                <Label htmlFor="pr-datahora">Data/hora do comparecimento (opcional)</Label>
                <Input
                  id="pr-datahora"
                  type="datetime-local"
                  value={dataHora}
                  onChange={(e) => onDataHoraChange(e.target.value)}
                  className="text-[13px]"
                />
                <p className="text-[11px] text-[#5C6B7A]">
                  Se vazio, grava o momento do lançamento. Use o horário real de Brasília.
                </p>
              </div>
            )}

            {!retroativo && !modoEdicao && sessaoEncerrada && (
              <p className="text-xs text-amber-700 flex items-start gap-1.5">
                <AlertTriangle className="h-3.5 w-3.5 mt-0.5 shrink-0" />
                Esta sessão já está encerrada — para lançar nesta sessão, marque &quot;lançamento
                retroativo&quot; e informe a justificativa.
              </p>
            )}
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={salvando}>
            Cancelar
          </Button>
          <Button onClick={onConfirmar} disabled={!podeSalvar}>
            {salvando ? (
              <>
                <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />{' '}
                {modoEdicao ? 'Salvando…' : 'Registrando…'}
              </>
            ) : (
              rotuloBotaoConfirmarPresencaSessao(modoEdicao)
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
