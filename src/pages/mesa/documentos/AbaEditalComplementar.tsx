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

/**
 * Minuta VERBATIM do edital de continuação (migration 0077): documento de 5
 * seções numeradas — híbrido, ordem do dia, instruções de acesso, validade/
 * quórum/prazo e documentos anexos. Os valores (datas, horários, links, CNPJ,
 * nº de unidades, quórum) vêm pré-preenchidos e são editáveis na aba antes de
 * salvar (campos curtos + blocos de texto rico, um por seção).
 */
export const MINUTA_ENCERRAMENTO = {
  titulo: 'EDITAL DE CONVOCAÇÃO — SESSÃO DE ENCERRAMENTO DE VOTAÇÃO',
  subtitulo: 'Condomínio Lago Azul',
  endereco: 'Rua Ernâni Lacerda de Athayde, 210 | Londrina-PR',
  textoAbertura:
    '<p>Ficam os condôminos do CONDOMÍNIO RESIDENCIAL LAGO AZUL, CNPJ 02.364.823/0001-21, convocados para a CONTINUAÇÃO da Assembleia Geral Extraordinária, em regime de sessão permanente, iniciada em 16/10/2026, a realizar-se no dia 15/12/2026, às 19h00, em segunda convocação, no Salão de Festas do condomínio e pela plataforma eletrônica de votação Koinon, nos termos do art. 1.353, §§ 1º e 2º, e do art. 1.354-A do Código Civil (Lei nº 14.309/2022).</p>',
  dataAssembleia: '15/12/2026',
  /** Horário de INÍCIO da assembleia (quadro de informações do PDF) — 2ª convocação */
  horarioAssembleia: '19h00',
  /** Encerramento da coleta de votos eletrônica (linha própria no quadro) */
  prazoFimVotacaoEletronica: '15/12/2026 às 20h',
  localTexto: 'Salão de Festas do condomínio e pela plataforma eletrônica de votação Koinon',
  secaoHibrido:
    '<p>A assembleia será realizada de forma híbrida, ou seja, presencialmente no Salão de Festas do condomínio e, simultaneamente, por meio eletrônico, com participação, discussão e votação pela plataforma Koinon (koinon.a3one.com.br), nos termos do art. 1.354-A, § 1º, do Código Civil, assegurando-se a todos os condôminos o direito de participar e de votar, inclusive daqueles que não puderem comparecer pessoalmente.</p>',
  secaoOrdemTitulo: '2. ORDEM DO DIA',
  ordemDiaCustom:
    '<p>Item único: Revisão e Modernização do Texto da Convenção Condominial — apresentação e votação da nova minuta da convenção, que atualiza o texto original de 2009.</p>',
  secaoInstrucoes:
    '<p>• Link da videochamada: https://meet.google.com/jvr-awqv-pyi<br />• Link de acesso à plataforma Koinon: https://koinon.a3one.com.br/<br />• Link de acesso ao vídeo tutorial: https://koinon.a3one.com.br/video/v2FFpvMMRyfCvN8YSZbD<br />• Credenciais de acesso individuais: e-mail e senha;<br />• Prazo de votação eletrônica (término da coleta de votos): 15/12/2026 às 20h;<br />• Procedimento para manifestação e coleta de votos: Para os participantes online a manifestação poderá ocorrer por voz com vídeo no aplicativo Meet, para acesso basta clicar no link da videochamada ou digitar/copiar/colar o endereço no navegador. Para o registro do voto, basta acessar o vídeo tutorial no endereço acima clicando no link do vídeo tutorial ou digitar/copiar/colar o endereço no navegador do seu aparelho.</p><p>A apuração dos votos observará o disposto no art. 1.354-A, §§ 3º e seguintes, do Código Civil, com a somatória de todos os votos registrados e a divulgação do resultado aos condôminos.</p>',
  secaoValidade:
    '<p>Os votos já registrados nas sessões de 16/10/2026 e de 16/11/2026 permanecem válidos e computados, sendo dispensada nova manifestação dos condôminos que já votaram.</p><p>Os condôminos presentes poderão alterar o seu voto até o desfecho da votação, na forma do art. 1.353, § 2º, do Código Civil.</p><p>O quórum necessário para a aprovação da matéria é de 2/3 (dois terços) das 52 (cinquenta e duas) unidades autônomas, ou seja, de 35 (trinta e cinco) votos favoráveis, no mínimo, conforme o art. 1.351 do Código Civil (redação da Lei nº 14.405/2022).</p><p>A sessão permanente poderá ser prorrogada no limite de 14/01/2027, observado o prazo total de 90 (noventa) dias contados da abertura inicial de 16/10/2026, nos termos do art. 1.353, § 3º, do Código Civil.</p>',
  secaoDocumentos:
    '<p>Integram o presente aviso, para ciência de todos os condôminos, os seguintes documentos:</p><p>• Ata parcial da Assembleia Geral Extraordinária de 16/10/2026;<br />• Ata da continuação da Assembleia Geral Extraordinária (sessão permanente) de 16/11/2026;<br />• Minuta da nova Convenção Condominial, objeto da deliberação.</p>',
  localDataConvocacao: 'Londrina-PR, [data de emissão].',
  sindicoNome: 'Alexandre Aurélio Assis',
  sindicoCpf: '810.226.207-97',
  cargoConvocante: 'Síndico',
}

export interface DadosMinutaComplementar {
  titulo: string
  /** Linha 1 do headline do PDF: nome do condomínio */
  subtitulo: string
  /** Linha 2 do headline do PDF: endereço (gravado junto ao subtitulo, separado por " — ") */
  endereco: string
  textoAbertura: string
  /** Data da assembleia (sem horário) — o horário de início vai em horarioAssembleia */
  dataAssembleia: string
  /** Horário de INÍCIO da assembleia, ex. "19h00" (migration 0079) */
  horarioAssembleia: string
  /** Encerramento da coleta de votos eletrônica, ex. "15/12/2026 às 20h" (migration 0079) */
  prazoFimVotacaoEletronica: string
  localTexto: string
  /** Seção 1 — formato híbrido (migration 0077: secao_hibrido) */
  secaoHibrido: string
  /** Título da Seção 2 (migration 0077: secao_ordem_titulo) */
  secaoOrdemTitulo: string
  /** Conteúdo da Seção 2 (ordem do dia; grava também em secao_ordem_texto) */
  ordemDiaCustom: string
  /** Seção 3 — instruções de acesso e votação (links, prazo; secao_instrucoes) */
  secaoInstrucoes: string
  /** Seção 4 — validade dos votos, quórum e prazo legal (secao_validade) */
  secaoValidade: string
  /** Seção 5 — documentos anexos (secao_documentos) */
  secaoDocumentos: string
  localDataConvocacao: string
  sindicoNome: string
  sindicoCpf: string
  cargoConvocante: string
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
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div className="space-y-1">
                <Label htmlFor="comp-subtitulo">Subtítulo (nome do condomínio)</Label>
                <Input
                  id="comp-subtitulo"
                  type="text"
                  value={form.subtitulo}
                  onChange={(e) => set('subtitulo', e.target.value)}
                  className="text-xs h-8"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="comp-endereco">Endereço (linha própria no PDF)</Label>
                <Input
                  id="comp-endereco"
                  type="text"
                  value={form.endereco}
                  onChange={(e) => set('endereco', e.target.value)}
                  className="text-xs h-8"
                />
              </div>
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
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <div className="space-y-1">
                <Label htmlFor="comp-data">Data da assembleia</Label>
                <Input
                  id="comp-data"
                  type="text"
                  value={form.dataAssembleia}
                  onChange={(e) => set('dataAssembleia', e.target.value)}
                  className="text-xs h-8"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="comp-horario-inicio">Horário de início (2ª convocação)</Label>
                <Input
                  id="comp-horario-inicio"
                  type="text"
                  value={form.horarioAssembleia}
                  onChange={(e) => set('horarioAssembleia', e.target.value)}
                  className="text-xs h-8"
                  placeholder="19h00"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="comp-horario-fim">Encerramento da votação eletrônica</Label>
                <Input
                  id="comp-horario-fim"
                  type="text"
                  value={form.prazoFimVotacaoEletronica}
                  onChange={(e) => set('prazoFimVotacaoEletronica', e.target.value)}
                  className="text-xs h-8"
                  placeholder="15/12/2026 às 20h"
                />
              </div>
              <div className="space-y-1 sm:col-span-3">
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
            <div className="space-y-1">
              <Label>Seção 1 — Da realização em formato híbrido (meio eletrônico)</Label>
              <RichTextEditor
                value={form.secaoHibrido}
                onChange={(html) => set('secaoHibrido', html)}
                placeholder="A assembleia será realizada de forma híbrida..."
                minHeight="80px"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="comp-ordem-titulo">Título da Seção 2 (Ordem do Dia)</Label>
              <Input
                id="comp-ordem-titulo"
                type="text"
                value={form.secaoOrdemTitulo}
                onChange={(e) => set('secaoOrdemTitulo', e.target.value)}
                className="text-xs h-8"
              />
              <div className="pt-1">
                <Label>Conteúdo da Seção 2 — Ordem do Dia</Label>
                <RichTextEditor
                  value={form.ordemDiaCustom}
                  onChange={(html) => set('ordemDiaCustom', html)}
                  placeholder="Item único deliberativo..."
                  minHeight="80px"
                />
              </div>
            </div>
            <div className="space-y-1">
              <Label>Seção 3 — Instruções de acesso e de votação eletrônica</Label>
              <RichTextEditor
                value={form.secaoInstrucoes}
                onChange={(html) => set('secaoInstrucoes', html)}
                placeholder="• Link da videochamada: ..."
                minHeight="110px"
              />
            </div>
            <div className="space-y-1">
              <Label>Seção 4 — Da validade dos votos, do quórum e do prazo legal</Label>
              <RichTextEditor
                value={form.secaoValidade}
                onChange={(html) => set('secaoValidade', html)}
                placeholder="Os votos já registrados permanecem válidos..."
                minHeight="100px"
              />
            </div>
            <div className="space-y-1">
              <Label>Seção 5 — Dos documentos anexos</Label>
              <RichTextEditor
                value={form.secaoDocumentos}
                onChange={(html) => set('secaoDocumentos', html)}
                placeholder="Integram o presente aviso..."
                minHeight="90px"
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
                          Snapshot (hash)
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
                  {(rec.horario_assembleia || rec.prazo_fim_votacao_eletronica) && (
                    <div className="p-2 rounded-md bg-slate-50 border border-slate-200 text-[11px] text-slate-700 space-y-0.5">
                      <div>
                        <strong>Data da Assembleia:</strong>{' '}
                        {rec.data_assembleia || 'Conforme cronograma'}
                        {rec.horario_assembleia ? ` - ${rec.horario_assembleia}` : ''}
                      </div>
                      {rec.prazo_fim_votacao_eletronica && (
                        <div>
                          <strong>Encerramento da votação eletrônica:</strong>{' '}
                          {rec.prazo_fim_votacao_eletronica}
                        </div>
                      )}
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
