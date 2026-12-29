/**
 * Filtro de votos por SESSÃO para o boletim de urna (v0.0.444) — escopo da
 * sessão selecionada no seletor (v0.0.443) aplicado AOS VOTOS, sem tocar no
 * quadro 2 de quórum (presenças).
 *
 * Regra de atribuição de um voto a uma sessão, por ordem de precedência:
 *  1. Cédula com origem='sessao' e campo `sessao` preenchido (relation →
 *     assembleias_sessoes): o vínculo EXPLÍCITO decide sozinho.
 *  2. Demais votos (origem='intervalo', sem vínculo): JANELA DE TEMPO —
 *     da abertura_em da sessão N até a abertura_em da sessão N+1 (a última
 *     sessão vai até o fim da coleta, deliberacao.prazo_fim_votacao_eletronica
 *     ou data_fim).
 *  3. Fallback da narrativa da ata: voto sem nenhum momento classificável fica
 *     na PRIMEIRA sessão do escopo (lançamentos físicos da Sessão 1 não têm
 *     campo sessao — a janela já os aloca lá).
 *
 * Com 'Todas as sessões' (sessaoSelecionada = null) NADA muda: o consumo é
 * identidade e os números permanecem exatamente os de hoje (regressão zero).
 */
import type {
  CedulaRecord,
  DeliberacaoRecord,
  LancamentoFisicoRecord,
  SessaoAssembleiaRecord,
} from '@/lib/api'
import { normalizarVotosPorCandidato } from '@/lib/api'

const FIM_DO_TEMPO = new Date('9999-12-31T23:59:59')

const parseData = (iso?: string | null): Date | null => {
  if (!iso) return null
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? null : d
}

/** Janela de votação [inicio, fim) da sessão N: abertura N → abertura N+1. */
function janelasDasSessoes(
  sessoes: SessaoAssembleiaRecord[],
  deliberacao?: DeliberacaoRecord | null,
): { sessao: SessaoAssembleiaRecord; inicio: Date; fim: Date }[] {
  const ordenadas = [...sessoes].sort((a, b) => {
    const da = parseData(a.abertura_em)?.getTime() ?? Number.MAX_SAFE_INTEGER
    const db = parseData(b.abertura_em)?.getTime() ?? Number.MAX_SAFE_INTEGER
    return da - db
  })
  return ordenadas.map((sessao, i) => {
    const inicio = parseData(sessao.abertura_em) ?? new Date(0)
    const fimProxima = i + 1 < ordenadas.length ? parseData(ordenadas[i + 1].abertura_em) : null
    const fimColeta = parseData(deliberacao?.prazo_fim_votacao_eletronica || deliberacao?.data_fim)
    const fim = fimProxima || fimColeta || FIM_DO_TEMPO
    return { sessao, inicio, fim }
  })
}

/**
 * Atribui um voto (momento timestamp + vínculo explícito opcional) a uma
 * sessão do escopo. Sem sessões carregadas, devolve null (não filtrável).
 */
export function sessaoDoVoto(
  opts: {
    timestamp?: string | null
    sessao?: string | null
  },
  sessoes: SessaoAssembleiaRecord[],
  deliberacao?: DeliberacaoRecord | null,
): SessaoAssembleiaRecord | null {
  if (!sessoes || sessoes.length === 0) return null
  // 1. Vínculo explícito (cédula origem='sessao') decide sozinho.
  if (opts.sessao) {
    const vinc = sessoes.find((s) => s.id === opts.sessao)
    if (vinc) return vinc
  }
  // 2. Janela de tempo.
  const t = parseData(opts.timestamp)
  if (!t) {
    // 3. Fallback: primeira sessão do escopo (mesma regra da narrativa da ata).
    const ordenadas = [...sessoes].sort(
      (a, b) =>
        (parseData(a.abertura_em)?.getTime() ?? Number.MAX_SAFE_INTEGER) -
        (parseData(b.abertura_em)?.getTime() ?? Number.MAX_SAFE_INTEGER),
    )
    return ordenadas[0] || null
  }
  for (const j of janelasDasSessoes(sessoes, deliberacao)) {
    if (t >= j.inicio && t < j.fim) return j.sessao
    // t exatamente no fim da última janela (fim da coleta) entra na última.
    if (t.getTime() === j.fim.getTime() && !j.fimProximaFalso) break
  }
  // Depois do fim da coleta (legado): última sessão.
  const ordenadas = [...sessoes].sort(
    (a, b) =>
      (parseData(a.abertura_em)?.getTime() ?? Number.MAX_SAFE_INTEGER) -
      (parseData(b.abertura_em)?.getTime() ?? Number.MAX_SAFE_INTEGER),
  )
  return ordenadas[ordenadas.length - 1] || null
}

// helper interno usado acima (não exportado no tipo público)
declare module './escopoSessaoVotos' {}

interface JanelaInterna {
  sessao: SessaoAssembleiaRecord
  inicio: Date
  fim: Date
  fimProximaFalso?: boolean
}

/** Cédulas do escopo da sessão (null = todas — identidade). */
export function cedulasDaSessao(
  cedulas: CedulaRecord[],
  sessao: SessaoAssembleiaRecord | null,
  sessoes: SessaoAssembleiaRecord[],
  deliberacao?: DeliberacaoRecord | null,
): CedulaRecord[] {
  if (!sessao) return cedulas
  return cedulas.filter((c) => sessaoDoVoto(c, sessoes, deliberacao)?.id === sessao.id)
}

/** Lançamentos físicos do escopo da sessão (null = todas — identidade). */
export function lancamentosDaSessao(
  lancamentos: LancamentoFisicoRecord[],
  sessao: SessaoAssembleiaRecord | null,
  sessoes: SessaoAssembleiaRecord[],
  deliberacao?: DeliberacaoRecord | null,
): LancamentoFisicoRecord[] {
  if (!sessao) return lancamentos
  return lancamentos.filter(
    (l) =>
      sessaoDoVoto({ timestamp: l.created, sessao: null }, sessoes, deliberacao)?.id === sessao.id,
  )
}
