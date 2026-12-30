/**
 * Filtro por sessão permanente (art. 1.353 CC) — Lista de Presença (rodada 3).
 *
 * presencas_assinatura NÃO tem campo sessao (é única por unidade/assembleia):
 * o vínculo por sessão vive só em `presencas` (sessao/entrada_em/saida_em).
 * Sem vínculo explícito, a presença é classificada pela janela
 * (abertura_em–encerramento_em) da sessão. Presença remota vale quando a
 * conexão (entrada→saída, ou o momento do voto) sobrepõe a janela.
 *
 * 'remota_intervalo_removida' (presença indevida removida na reclassificação
 * da mesa) NUNCA aparece como presente — nem em "Todas as sessões".
 */
import type { PresencaAssinaturaRecord, PresencaRecord, SessaoAssembleiaRecord } from '@/lib/api'

export type PresencaQualquer = PresencaAssinaturaRecord | PresencaRecord

/**
 * Contagem de presenças por sessão (boletim de urna v0.0.442): mesmos critérios
 * do "Presença por sessão" da ata (presencaNaSessao) — a fonte correta do quadro
 * 2 do boletim, que nunca deve exibir credenciados gerais (comparecimentos).
 */
export interface PresencasPorSessao {
  presencial: number
  remoto: number
  total: number
}

export function contarPresencasSessao(
  presencas: PresencaQualquer[],
  sessao?: SessaoAssembleiaRecord | null,
): PresencasPorSessao {
  let presencial = 0
  let remoto = 0
  for (const p of presencas) {
    if (!presencaNaSessao(p, sessao)) continue
    const tipo = 'forma' in p ? p.forma : p.tipo
    if (tipo === 'presencial' || tipo === 'procuracao') presencial++
    else remoto++
  }
  return { presencial, remoto, total: presencial + remoto }
}

/** Valor do seletor para "Todas as sessões" (Radix Select não aceita value="") */
export const SESSAO_FILTRO_TODAS = '__todas__'

export interface JanelaSessao {
  abertura: Date | null
  encerramento: Date | null
}

const FIM_DO_TEMPO = new Date('9999-12-31T23:59:59')

const parseData = (iso?: string | null): Date | null => {
  if (!iso) return null
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? null : d
}

export function janelaDaSessao(s?: SessaoAssembleiaRecord | null): JanelaSessao {
  return { abertura: parseData(s?.abertura_em), encerramento: parseData(s?.encerramento_em) }
}

/** Texto curto da janela: "16/10/2026 19:30 – 21:30" (pt-BR) */
export function janelaSessaoTextoCurto(s?: SessaoAssembleiaRecord | null): string {
  const { abertura, encerramento } = janelaDaSessao(s)
  if (!abertura) return ''
  const data = abertura.toLocaleDateString('pt-BR')
  const ini = abertura.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
  if (!encerramento) return `${data} ${ini}`
  const fim = encerramento.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
  return `${data} ${ini} – ${fim}`
}

/**
 * Rótulo curto da sessão para cabeçalho de PDF: "Sessão 2 — Título".
 * v0.0.456: quando o próprio título da sessão JÁ começa com "Sessão N"
 * (ex.: "Sessão 1 — 16/10/2026 (...)"), o título é usado como está —
 * sem antepor outro "Sessão N —" (evita "Sessão: Sessão 1 — Sessão 1 — ...").
 */
export function tituloCurtoSessao(s?: SessaoAssembleiaRecord | null): string {
  if (!s) return ''
  const titulo = (s.titulo || '').trim()
  if (/^Sessão\s+\d+/i.test(titulo)) return titulo
  return `Sessão ${s.numero}${titulo ? ` — ${titulo}` : ''}`
}

/**
 * Cabeçalho da Lista de Presença por sessão (v0.0.457): formato EXATO definido
 * pelo usuário — "Sessão 1 - 16/10/2026 - 19:30 - 21:30" — apenas o nome curto
 * ("Sessão N", extraído do título quando ele já começa com o prefixo; o campo
 * `numero` cobre títulos fora do padrão) e a janela da sessão
 * (abertura_em–encerramento_em). O restante do título descritivo do banco NÃO
 * entra no cabeçalho. Campos ausentes saem da linha (retrocompatível).
 */
export function rotuloSessaoCabecalho(s?: SessaoAssembleiaRecord | null): string {
  if (!s) return ''
  const prefixo = (s.titulo || '').trim().match(/^Sessão\s+\d+/i)
  const nome = prefixo ? prefixo[0] : `Sessão ${s.numero}`
  const { abertura, encerramento } = janelaDaSessao(s)
  const data = abertura ? abertura.toLocaleDateString('pt-BR') : ''
  const ini = abertura
    ? abertura.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
    : ''
  const fim = encerramento
    ? encerramento.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
    : ''
  return [nome, data, ini, fim].filter(Boolean).join(' - ')
}

const momentoPresenca = (p: PresencaQualquer): string =>
  ('data_hora_assinatura' in p ? p.data_hora_assinatura : '') ||
  ('data_hora' in p ? p.data_hora : '') ||
  ''

/** true quando [inicio, fim] sobrepõe a janela (instante quando inicio === fim) */
const sobrepoeJanela = (inicio: Date | null, fim: Date | null, j: JanelaSessao): boolean => {
  if (!inicio) return false
  const fimEfetivo = fim || inicio
  const limiteSuperior = j.encerramento || FIM_DO_TEMPO
  return inicio <= limiteSuperior && fimEfetivo >= (j.abertura as Date)
}

/**
 * A presença pertence à sessão?
 * - sessao nula (= "Todas as sessões"): true, exceto remota_intervalo_removida.
 * - vínculo explícito (presencas.sessao) decide sozinho — sessão diferente,
 *   a presença fica fora desta sessão.
 * - remoto: sobreposição da conexão (entrada→saída, com fallback ao momento do
 *   voto/registro) com a janela; sem nenhum momento, não é classificável e só
 *   aparece em "Todas as sessões".
 * - presencial/procuração: momento do registro dentro da janela.
 */
export function presencaNaSessao(
  p: PresencaQualquer,
  sessao?: SessaoAssembleiaRecord | null,
  momentoVoto?: string,
): boolean {
  const tipo = 'forma' in p ? p.forma : p.tipo
  if (tipo === 'remota_intervalo_removida') return false
  if (!sessao) return true
  const j = janelaDaSessao(sessao)
  if (!j.abertura) return true
  const vinculada = (p as PresencaRecord).sessao
  if (vinculada) return vinculada === sessao.id
  if (tipo === 'remoto') {
    const inicio =
      parseData((p as PresencaRecord).entrada_em) ||
      parseData(momentoVoto) ||
      parseData(momentoPresenca(p))
    const fim = parseData((p as PresencaRecord).saida_em) || inicio
    return sobrepoeJanela(inicio, fim, j)
  }
  const momento = parseData(momentoVoto) || parseData(momentoPresenca(p))
  if (!momento) return false
  return momento >= j.abertura && momento <= (j.encerramento || FIM_DO_TEMPO)
}
