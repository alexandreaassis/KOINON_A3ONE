import { useMemo } from 'react'
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  CardFooter,
} from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { RichTextEditor } from '@/components/editor/RichTextEditor'
import { SafeHtml } from '@/components/editor/SafeHtml'
import {
  FilePlus2,
  FileText,
  Pencil,
  Download,
  Save,
  Trash2,
  Loader2,
  FileSignature,
  AlertTriangle,
} from 'lucide-react'
import { formatarCpf } from '@/lib/cpf'
import type { EditalDeliberacaoRecord } from '@/lib/api'

export const MINUTA_ENCERRAMENTO = {
  titulo: 'EDITAL DE CONVOCAÇÃO — SESSÃO DE ENCERRAMENTO DE VOTAÇÃO',
  subtitulo: 'Condomínio Lago Azul — Rua Ernâni Lacerda de Athayde, 210 | Londrina-PR',
  textoAbertura:
    '<p><strong>O Síndico do Condomínio Lago Azul</strong> vem, por meio deste EDITAL COMPLEMENTAR, convocar todos os condôminos para a <strong>SESSÃO DE ENCERRAMENTO DA VOTAÇÃO</strong> da Reabertura da Assembleia Geral Extraordinária realizada em 16/10/2026, com o encerramento do período de votação eletrônica e presencial em <strong>15 de dezembro de 2026, às 23h59</strong>, data em que a urna eletrônica da Plataforma Koinon será encerrada e a apuração final será realizada.</p><p>A votação permanece aberta até a data acima, na modalidade presencial ou pela Plataforma Koinon (mediante credenciamento com verificação em duas etapas), observando-se a disciplina do edital de convocação principal e da Convenção do Condomínio.</p>',
  dataAssembleia:
    '15 de dezembro de 2026 — encerramento do período de votação às 23h59 (horário de Brasília)',
  primeiraConvocacao: 'Período contínuo de votação até 15/12/2026 às 23h59',
  segundaConvocacao: 'Não há 2ª convocação — sessão única de encerramento',
  localTexto: 'Plataforma Virtual Koinon (votação eletrônica) e votação presencial na sede',
  ordemDiaCustom:
    '<p><strong>Item único deliberativo:</strong> Aprovação da nova Convenção do Condomínio (atualização da versão de 2009).</p>',
  disposicoesGerais:
    '<p><strong>Aprovada a matéria,</strong> a nova Convenção do Condomínio será registrada na forma da lei (art. 1.333 e seguintes do Código Civil), lavrando-se a ata correspondente e procedendo-se ao registro competente.</p><p><strong>Não alcançado o quórum exigido,</strong> a Mesa Diretora encerrará os trabalhos, permanecendo válida a convocação original para nova deliberação, na forma da Convenção e da lei.</p>',
  regrasParticipacao:
    '<p>Participam da votação os proprietários (ou seus procuradores legalmente constituídos) das 52 (cinquenta e duas) unidades do Condomínio, admitindo-se <strong>1 (um) voto por unidade</strong>.</p><p>A votação pode ser exercida <strong>presencialmente</strong> ou pela <strong>Plataforma Koinon</strong> (credenciamento prévio, autenticação em duas etapas e cabine individual de votação), conforme disciplinado no edital de convocação principal.</p><p><strong>Quórum de aprovação: 2/3 (dois terços) de todas as unidades — 35 (trinta e cinco) favoráveis de 52 unidades.</strong></p>',
  localDataConvocacao: 'Londrina-PR, [data de emissão].',
  sindicoNome: 'Alexandre Aurélio Assis',
  sindicoCpf: '810.226.207-97',
  cargoConvocante: 'Síndico',
  situacaoAtual:
    'Até a data deste edital, registram-se <strong>16 (dezesseis) votos favoráveis</strong> à matéria em votação, entre as 52 unidades do Condomínio.',
}

export interface DadosMinutaComplementar {
  titulo: string
  subtitulo: string
  textoAbertura: string
  dataAssembleia: string
  primeiraConvocacao: string
  segundaConvocacao: string
  localTexto: string
  ordemDiaCustom: string
  disposicoesGerais: string
  regrasParticipacao: string
  localDataConvocacao: string
  sindicoNome: string
  sindicoCpf: string
  cargoConvocante: string
  situacaoAtual: string
}

export const MINUTA_COMPLEMENTAR_DEFAULT: DadosMinutaComplementar = { ...MINUTA_ENCERRAMENTO }

interface Props {
  deliberacaoAtivaId: string | null
  complementares: EditalDeliberacaoRecord[]
  carregando: boolean
  editandoId: string | null
  form: DadosMinutaComplementar
  salvando: boolean
  enviandoZapsignId: string | null
  baixandoPdfId: string | null
  exibindoEdicao: boolean
  hashDoComplementar: (rec: EditalDeliberacaoRecord) => string | null
  zapsignStatusDe: (rec: EditalDeliberacaoRecord) => string
  onNovoComplementar: () => void
  onEditar: (rec: EditalDeliberacaoRecord) => void
  onCancelarEdicao: () => void
  onFormChange: (form: DadosMinutaComplementar) => void
  onSalvar: () => void
  onExcluir: (rec: EditalDeliberacaoRecord) => void
  onBaixarPdf: (rec: EditalDeliberacaoRecord) => void
  onEnviarZapsign: (rec: EditalDeliberacaoRecord) => void
}

/**
 * Aba "Edital Complementar" (migration 0074) do módulo Documentos: lista os
 * editais complementares da assembleia e permite criar/editar um novo registro
 * com minuta pré-preenchida — sem nunca tocar no edital principal.
 */
export function AbaEditalComplementar(props: Props) {
  const {
    deliberacaoAtivaId,
    complementares,
    carregando,
    editandoId,
    form,
    salvando,
    enviandoZapsignId,
    baixandoPdfId,
    exibindoEdicao,
    hashDoComplementar,
    zapsignStatusDe,
    onNovoComplementar,
    onEditar,
    onCancelarEdicao,
    onFormChange,
    onSalvar,
    onExcluir,
    onBaixarPdf,
    onEnviarZapsign,
  } = props

  const set = <K extends keyof DadosMinutaComplementar>(k: K, v: DadosMinutaComplementar[K]) =>
    onFormChange({ ...form, [k]: v })

  const complementaresOrdenados = useMemo(
    () => [...complementares].sort((a, b) => (b.created || '').localeCompare(a.created || '')),
    [complementares],
  )

  if (!deliberacaoAtivaId) {
    return (
      <div className="pt-3">
        <p className="text-xs text-slate-500">
          Selecione uma assembleia para gerenciar os editais complementares.
        </p>
      </div>
    )
  }

  return (
    <div className="space-y-4 pt-3">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <FilePlus2 className="h-4 w-4 text-cyan-600" /> Editais Complementares
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Segundo edital da mesma assembleia (ex.: Sessão de Encerramento de Votação), em registro
            próprio — o edital principal permanece intacto.
          </p>
        </div>
        {!exibindoEdicao && (
          <Button
            size="sm"
            className="bg-cyan-600 hover:bg-cyan-700 text-white text-xs h-9 gap-1.5"
            onClick={onNovoComplementar}
          >
            <FilePlus2 className="h-3.5 w-3.5" /> Novo Edital Complementar
          </Button>
        )}
      </div>

      {exibindoEdicao && (
        <Card className="border-cyan-300 shadow-sm">
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between">
              <CardTitle className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <FileText className="h-4 w-4 text-cyan-600" />
                {editandoId ? 'Editar Edital Complementar' : 'Novo Edital Complementar'}
              </CardTitle>
              <Badge className="text-[10px] bg-cyan-600 hover:bg-cyan-700">Complementar</Badge>
            </div>
            <CardDescription className="text-xs">
              {editandoId
                ? 'Alterações gravam somente neste registro complementar, com snapshot/hash próprios.'
                : 'Minuta pré-preenchida (Sessão de Encerramento de Votação — 15/12/2026). Todos os campos são editáveis.'}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3.5 text-xs">
            <div className="space-y-1">
              <Label htmlFor="comp-titulo">Título do edital</Label>
              <Input
                id="comp-titulo"
                type="text"
                value={form.titulo}
                onChange={(e) => set('titulo', e.target.value)}
                className="text-xs h-8"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="comp-subtitulo">Subtítulo (condomínio / endereço)</Label>
              <Input
                id="comp-subtitulo"
                type="text"
                value={form.subtitulo}
                onChange={(e) => set('subtitulo', e.target.value)}
                className="text-xs h-8"
              />
            </div>
            <div className="space-y-1">
              <Label>Texto de abertura / convocação</Label>
              <RichTextEditor
                value={form.textoAbertura}
                onChange={(html) => set('textoAbertura', html)}
                placeholder="Convocação da sessão de encerramento..."
                minHeight="110px"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div className="space-y-1">
                <Label htmlFor="comp-data">Data / horário de encerramento</Label>
                <Input
                  id="comp-data"
                  type="text"
                  value={form.dataAssembleia}
                  onChange={(e) => set('dataAssembleia', e.target.value)}
                  className="text-xs h-8"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="comp-local">Local / plataforma</Label>
                <Input
                  id="comp-local"
                  type="text"
                  value={form.localTexto}
                  onChange={(e) => set('localTexto', e.target.value)}
                  className="text-xs h-8"
                />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div className="space-y-1">
                <Label htmlFor="comp-conv1">1ª convocação / período</Label>
                <Input
                  id="comp-conv1"
                  type="text"
                  value={form.primeiraConvocacao}
                  onChange={(e) => set('primeiraConvocacao', e.target.value)}
                  className="text-xs h-8"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="comp-conv2">2ª convocação</Label>
                <Input
                  id="comp-conv2"
                  type="text"
                  value={form.segundaConvocacao}
                  onChange={(e) => set('segundaConvocacao', e.target.value)}
                  className="text-xs h-8"
                />
              </div>
            </div>
            <div className="space-y-1">
              <Label>Ordem do dia</Label>
              <RichTextEditor
                value={form.ordemDiaCustom}
                onChange={(html) => set('ordemDiaCustom', html)}
                placeholder="Item único deliberativo..."
                minHeight="80px"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="comp-situacao">Situação atual da votação (editável)</Label>
              <RichTextEditor
                value={form.situacaoAtual}
                onChange={(html) => set('situacaoAtual', html)}
                placeholder="Até a data deste edital, registram-se X votos favoráveis..."
                minHeight="70px"
              />
              <p className="text-[10px] text-slate-400">
                Este texto é incorporado ao final das disposições gerais no PDF.
              </p>
            </div>
            <div className="space-y-1">
              <Label>Disposições finais</Label>
              <RichTextEditor
                value={form.disposicoesGerais}
                onChange={(html) => set('disposicoesGerais', html)}
                placeholder="Aprovada a matéria... Não alcançado o quórum..."
                minHeight="100px"
              />
            </div>
            <div className="space-y-1">
              <Label>Regras de participação / quórum</Label>
              <RichTextEditor
                value={form.regrasParticipacao}
                onChange={(html) => set('regrasParticipacao', html)}
                placeholder="1 voto por unidade; quórum de 2/3..."
                minHeight="100px"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="comp-local-data">Local e data da convocação (fecho)</Label>
              <Input
                id="comp-local-data"
                type="text"
                value={form.localDataConvocacao}
                onChange={(e) => set('localDataConvocacao', e.target.value)}
                className="text-xs h-8"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1 border-t border-slate-200">
              <div className="space-y-1">
                <Label htmlFor="comp-sindico">Convocante</Label>
                <Input
                  id="comp-sindico"
                  type="text"
                  value={form.sindicoNome}
                  onChange={(e) => set('sindicoNome', e.target.value)}
                  className="text-xs h-8"
                  autoComplete="off"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="comp-cpf">CPF do convocante</Label>
                <Input
                  id="comp-cpf"
                  type="text"
                  inputMode="numeric"
                  value={form.sindicoCpf}
                  onChange={(e) => set('sindicoCpf', e.target.value)}
                  className="text-xs h-8"
                  autoComplete="off"
                />
                {form.sindicoCpf && (
                  <p className="text-[10px] text-slate-400">
                    Formato: {formatarCpf(form.sindicoCpf)}
                  </p>
                )}
              </div>
              <div className="space-y-1">
                <Label htmlFor="comp-cargo">Cargo</Label>
                <Input
                  id="comp-cargo"
                  type="text"
                  value={form.cargoConvocante}
                  onChange={(e) => set('cargoConvocante', e.target.value)}
                  className="text-xs h-8"
                  autoComplete="off"
                />
              </div>
            </div>
          </CardContent>
          <CardFooter className="flex items-center justify-between gap-2 pt-2">
            <Button size="sm" variant="ghost" className="text-xs h-8" onClick={onCancelarEdicao}>
              Cancelar
            </Button>
            <Button
              size="sm"
              className="bg-cyan-600 hover:bg-cyan-700 text-white text-xs h-8 gap-1.5"
              onClick={onSalvar}
              disabled={salvando}
            >
              {salvando ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save />}
              {editandoId ? 'Salvar alterações' : 'Criar edital complementar'}
            </Button>
          </CardFooter>
        </Card>
      )}

      <div className="space-y-3">
        {carregando ? (
          <div className="flex items-center gap-2 text-xs text-slate-500 py-4">
            <Loader2 className="h-4 w-4 animate-spin" /> Carregando editais complementares…
          </div>
        ) : complementaresOrdenados.length === 0 ? (
          <div className="p-4 rounded-lg border border-dashed border-slate-300 bg-slate-50 text-xs text-slate-500 text-center">
            Nenhum edital complementar nesta assembleia. Use{' '}
            <strong>“Novo Edital Complementar”</strong> para criar a partir da minuta de
            encerramento.
          </div>
        ) : (
          complementaresOrdenados.map((rec) => {
            const hash = hashDoComplementar(rec)
            const zsStatus = zapsignStatusDe(rec)
            return (
              <Card key={rec.id} className="border-slate-200 shadow-xs">
                <CardHeader className="pb-2">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="min-w-0">
                      <CardTitle className="text-sm font-bold text-slate-900 flex items-center gap-2 flex-wrap">
                        <Badge className="text-[10px] bg-cyan-600 hover:bg-cyan-700 shrink-0">
                          Complementar
                        </Badge>
                        <span className="break-words">{rec.titulo || 'Edital Complementar'}</span>
                      </CardTitle>
                      <CardDescription className="text-xs break-words">
                        {rec.subtitulo || ''}
                      </CardDescription>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {zsStatus === 'signed' ? (
                        <Badge className="text-[10px] bg-emerald-600 hover:bg-emerald-700">
                          Assinado (ZapSign)
                        </Badge>
                      ) : zsStatus === 'pending' ? (
                        <Badge className="text-[10px] bg-amber-600 hover:bg-amber-700">
                          Aguardando assinatura
                        </Badge>
                      ) : hash ? (
                        <Badge className="text-[10px] bg-emerald-600 hover:bg-emerald-700">
                          Assinado
                        </Badge>
                      ) : (
                        <Badge variant="outline" className="text-[10px] border-slate-300">
                          Rascunho
                        </Badge>
                      )}
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="text-xs space-y-2">
                  {(rec.texto_abertura || rec.ordem_dia_custom) && (
                    <div className="text-slate-600 line-clamp-2 space-y-1">
                      {rec.texto_abertura && (
                        <SafeHtml content={rec.texto_abertura} className="prose-sm" />
                      )}
                      {rec.ordem_dia_custom && (
                        <SafeHtml content={rec.ordem_dia_custom} className="prose-sm" />
                      )}
                    </div>
                  )}
                  {hash && (
                    <div className="text-[10px] text-slate-500 font-mono break-all">
                      Hash: {hash}
                    </div>
                  )}
                  <p className="text-[10px] text-slate-400">
                    Criado em {rec.created ? new Date(rec.created).toLocaleString('pt-BR') : '—'}
                    {' • '}vinculado ao edital principal desta assembleia.
                  </p>
                </CardContent>
                <CardFooter className="flex flex-wrap items-center gap-1.5 pt-2">
                  <Button
                    size="sm"
                    variant="outline"
                    className="text-xs h-8 gap-1"
                    onClick={() => onEditar(rec)}
                  >
                    <Pencil className="h-3 w-3" /> Editar
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="text-xs h-8 gap-1"
                    onClick={() => onBaixarPdf(rec)}
                    disabled={baixandoPdfId === rec.id}
                  >
                    {baixandoPdfId === rec.id ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <Download className="h-3 w-3" />
                    )}
                    PDF
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="text-xs h-8 gap-1"
                    onClick={() => onEnviarZapsign(rec)}
                    disabled={enviandoZapsignId === rec.id || zsStatus === 'signed' || !hash}
                    title={
                      zsStatus === 'signed'
                        ? 'Já assinado via ZapSign'
                        : !hash
                          ? 'Salve o edital complementar (gera snapshot/hash) antes de enviar à ZapSign'
                          : 'Enviar PDF para assinatura eletrônica'
                    }
                  >
                    {enviandoZapsignId === rec.id ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <FileSignature className="h-3 w-3" />
                    )}
                    ZapSign
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="text-xs h-8 gap-1 text-red-600 hover:text-red-700 hover:bg-red-50"
                    onClick={() => onExcluir(rec)}
                  >
                    <Trash2 className="h-3 w-3" /> Excluir
                  </Button>
                </CardFooter>
              </Card>
            )
          })
        )}
      </div>

      <div className="p-2.5 rounded-md bg-slate-50 border border-slate-200 text-[11px] text-slate-600 flex items-start gap-2">
        <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
        <div>
          O edital complementar é um <strong>registro próprio</strong> (migration 0074), com cadeia
          de hash independente. O edital principal desta assembleia — inclusive o já assinado via
          ZapSign — não é alterado em nenhuma operação desta aba.
        </div>
      </div>
    </div>
  )
}
