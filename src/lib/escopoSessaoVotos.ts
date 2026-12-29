/**
 * Filtro de votos por SESSÃO para o boletim de urna (v0.0.444) — escopo da
 * sessão selecionada no seletor (v0.0.443) aplicado AOS VOTOS, sem tocar no
 * quadro 2 de quórum (presenças).
 *
 * Regra de atribuição de um voto a uma sessão, por ordem de precedência:
 *  1. Cédula com campo `sessao` preenchido (relation → assembleias_sessoes):
 *     o vínculo EXPLÍCITO decide sozinho.
 *  2. Cédula com origem='intervalo' (votada ENTRE duas sessões, sem vínculo):
 *     o intervalo entre S_N e S_{N+1} é apurado NA SESSÃO SEGUINTE S_{N+1} —
 *     é ela que valida os votos coletados desde a sessão anterior
 *     (Sessão 2 = cédulas do intervalo 16/10 → 16/11; Sessão 3 = as do
 *     intervalo 16/11 → 15/12). Voto de intervalo sem timestamp cai no
 *     fallback (3).
 *  3. Demais votos SEM origem (lançamentos físicos da mesa e cédulas legadas):
 *     JANELA DA REUNIÃO — da abertura_em da sessão N até a abertura_em da
 *     sessão N+1 (a última sessão vai até o fim da coleta,
 *     deliberacao.prazo_fim_votacao_eletronica ou data_fim). Assim os 17
 *     lançamentos físicos da Sessão 1 (criados na reunião de 16/10) ficam na
 *     Sessão 1 e o lançamento físico da reunião de 15/12 fica na Sessão 3.
 *  4. Fallback da narrativa da ata: voto sem nenhum momento classificável fica
 *     na PRIMEIRA sessão do escopo.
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

const FIM_DO_TEMPO = new Date('9999-12-31T23:59:59Z')

const parseData = (iso?: string | null): Date | null => {
  if (!iso) return null
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? null : d
}

const ordenarSessoes = (sessoes: SessaoAssembleiaRecord[]) =>
  [...sessoes].sort(
    (a, b) =>
      (parseData(a.abertura_em)?.getTime() ?? Number.MAX_SAFE_INTEGER) -
      (parseData(b.abertura_em)?.getTime() ?? Number.MAX_SAFE_INTEGER),
  )

/**
 * Atribui um voto (momento timestamp + vínculo explícito opcional) a uma
 * sessão do escopo. Sem sessões carregadas, devolve null (não filtrável).
 */
export function sessaoDoVoto(
  opts: {
    timestamp?: string | null
    sessao?: string | null
    origem?: string | null
  },
  sessoes: SessaoAssembleiaRecord[],
  deliberacao?: DeliberacaoRecord | null,
): SessaoAssembleiaRecord | null {
  if (!sessoes || sessoes.length === 0) return null
  const ordenadas = ordenarSessoes(sessoes)
  // 1. Vínculo explícito (cédula com campo sessao) decide sozinho.
  if (opts.sessao) {
    const vinc = sessoes.find((s) => s.id === opts.sessao)
    if (vinc) return vinc
  }
  const t = parseData(opts.timestamp)
  if (!t) {
    // 4. Fallback: primeira sessão do escopo (mesma regra da narrativa da ata).
    return ordenadas[0] || null
  }
  // 2. Voto de INTERVALO: apurado na sessão seguinte àquele intervalo.
  if (opts.origem === 'intervalo') {
    const seguinte = ordenadas.find((s) => {
      const a = parseData(s.abertura_em)
      return a !== null && a.getTime() > t.getTime()
    })
    return seguinte || ordenadas[ordenadas.length - 1] || null
  }
  // 3. Janela da reunião: [abertura N, abertura N+1); a última vai até o fim
  //    da coleta. t exatamente no fim da coleta (ou depois, legado) cai na
  //    última sessão pelo retorno abaixo.
  for (let i = 0; i < ordenadas.length; i++) {
    const inicio = parseData(ordenadas[i].abertura_em) ?? new Date(0)
    const fimProxima =
      i + 1 < ordenadas.length
        ? parseData(ordenadas[i + 1].abertura_em)
        : parseData(deliberacao?.prazo_fim_votacao_eletronica || deliberacao?.data_fim)
    const fim = fimProxima || FIM_DO_TEMPO
    if (t >= inicio && t < fim) return ordenadas[i]
  }
  // Depois do fim da coleta (legado): última sessão.
  return ordenadas[ordenadas.length - 1] || null
}

/** Cédulas do escopo da sessão (null = todas — identidade). */
export function cedulasDaSessao(
  cedulas: CedulaRecord[],
  sessao: SessaoAssembleiaRecord | null,
  sessoes: SessaoAssembleiaRecord[],
  deliberacao?: DeliberacaoRecord | null,
): CedulaRecord[] {
  if (!sessao) return cedulas
  return cedulas.filter(
    (c) =>
      sessaoDoVoto(
        { timestamp: c.timestamp, sessao: c.sessao ?? null, origem: c.origem ?? null },
        sessoes,
        deliberacao,
      )?.id === sessao.id,
  )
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
      sessaoDoVoto(
        { timestamp: l.created ?? null, sessao: null, origem: null },
        sessoes,
        deliberacao,
      )?.id === sessao.id,
  )
}
