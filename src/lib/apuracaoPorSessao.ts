/**
 * Recálculo da apuração POR SESSÃO no cliente — espelha o hook
 * apuracao_boletim.js (dedupe por unidade_hash, escrutínio por opção,
 * lançamentos físicos modo totais/individual/legado), mas restrito às
 * cédulas/lançamentos do escopo da sessão selecionada no boletim
 * (helper escopoSessaoVotos.ts, v0.0.445).
 *
 * Regras espelhadas do hook (v0.0.376):
 * - DEDUPE (art. 1.353): a última cédula NÃO ANULADA de cada unidade_hash
 *   vige; se a última da unidade for anulada, ela vigia (existe na urna) e
 *   conta só como anulada. Cédulas legadas sem unidade_hash NÃO participam
 *   do dedupe e NÃO entram no escrutínio (mesmo comportamento do hook).
 * - ESCRUTÍNIO: cédula anulada → item.anuladas++; opção válida → votos[opcao]
 *   (opcao é TEXT: 'favoravel'|'contrario'|'abstencao'|'nulo'|'' |
 *   'candidato:<índice>' | 'candidato:eleicao_<cargo>-<índice>'); opção vazia
 *   → votos em branco (tipo_eleicao === 'eleicao' NÃO é em branco). Item
 *   informativo (0063) fica FORA da apuração.
 * - FÍSICO: modo 'individual' (0065) soma 1 voto na opção/candidato; modo
 *   'totais' e LEGADO (modo='') com valores somam os agregados — só em item
 *   regular (sem candidatos de eleição); votos_por_candidato soma ao
 *   porCandidato em ambos os modos.
 */
import type {
  ApuracaoItemResult,
  ApuracaoResponse,
  CedulaRecord,
  DeliberacaoRecord,
  LancamentoFisicoRecord,
  SessaoAssembleiaRecord,
} from '@/lib/api'
import { normalizarVotosPorCandidato } from '@/lib/api'
import { cedulasDaSessao, lancamentosDaSessao } from '@/lib/escopoSessaoVotos'

const opcaoEhEleicaoCargo = (opcao: string): boolean => opcao.indexOf('candidato:') === 0

/** Extrai o índice do candidato de 'candidato:<índice>' ou de
 *  'candidato:eleicao_<cargoSlug>-<índice>' (cédula por cargo, 0063). */
export function indiceCandidatoDaOpcao(opcao: string): number | null {
  if (!opcaoEhEleicaoCargo(opcao)) return null
  let idxTexto = opcao.substring('candidato:'.length)
  if (idxTexto.indexOf('eleicao_') === 0) {
    idxTexto = idxTexto.substring(idxTexto.lastIndexOf('-') + 1)
  }
  const idx = parseInt(idxTexto, 10)
  return Number.isNaN(idx) ? null : idx
}

/**
 * Recalcula a apuração por item para o escopo da sessão selecionada.
 * Devolve os MESMOS itens da apuração do hook (mesma ordem, informativos
 * fora), com votos/porCandidato/cedulasAnuladas recalculados localmente.
 * Quando sessaoSelecionada = null, devolve APURACAO IDENTICA (identidade) —
 * o consumidor pode simplesmente ignorar o resultado.
 */
export function apurarItensPorSessao(
  itens: ApuracaoItemResult[],
  cedulas: CedulaRecord[],
  lancamentos: LancamentoFisicoRecord[],
  sessao: SessaoAssembleiaRecord | null,
  sessoes: SessaoAssembleiaRecord[],
  deliberacao?: DeliberacaoRecord | null,
): ApuracaoItemResult[] {
  if (!sessao) return itens // identidade — números de hoje, intactos

  const cedEscopo = cedulasDaSessao(cedulas, sessao, sessoes, deliberacao)
  const lancEscopo = lancamentosDaSessao(lancamentos, sessao, sessoes, deliberacao)

  // Mapa de itens deliberativos (informativo FORA da apuração — mesmo critério
  // do hook v0.0.286 e da página, itemEhInformativo).
  const itensDeliberativos = itens.filter((i) => !i.informativo)

  const mapa = new Map<string, ApuracaoItemResult>()
  for (const item of itensDeliberativos) {
    mapa.set(item.id, {
      ...item,
      porCandidato: (Array.isArray(item.candidatos_eleicao) ? item.candidatos_eleicao : []).map(
        () => ({ total: 0 }),
      ),
      votos: { favoravel: 0, contrario: 0, abstencao: 0, nulo: 0, branco: 0, total: 0 },
      cedulasAnuladas: 0,
    })
  }

  // ── FÍSICO primeiro (o hook também soma lançamentos por cima dos votos) ──
  // Espelho de somarLancamentoFisicoCandidatos + escrutínio do hook.
  for (const l of lancEscopo) {
    const alvo = mapa.get(l.item)
    if (!alvo) continue // informativo ou item inexistente — fora
    const modo = (l.modo || 'totais').trim()
    if (modo === 'individual') {
      const opcao = (l.opcao || '').toLowerCase()
      if (opcao === 'candidato') {
        const idx = Math.max(0, Math.round(Number(l.candidato_indice ?? 0)))
        const pc = alvo.porCandidato || []
        while (pc.length <= idx) pc.push({ total: 0 })
        pc[idx].total += 1
        alvo.votos.total += 1
      } else if (
        alvo.tipo_eleicao !== 'eleicao' &&
        (alvo.votos as unknown as Record<string, number>)[opcao] !== undefined
      ) {
        ;(alvo.votos as unknown as Record<string, number>)[opcao] += 1
        alvo.votos.total += 1
      }
      continue
    }
    // Modo 'totais' ou legado (modo='') — legado só soma quando tem valores
    // (migration 0065: "registro antigo sem valor = totais"; legado todo-
    // zerado não soma — mesma regra do hook v0.0.332).
    const fav = Math.max(0, Math.round(l.favoraveis || 0))
    const con = Math.max(0, Math.round(l.contrarios || 0))
    const abs = Math.max(0, Math.round(l.abstencoes || 0))
    const porCand = normalizarVotosPorCandidato(l.votos_por_candidato)
    const temValores = porCand.length > 0 || fav > 0 || con > 0 || abs > 0
    if (modo !== 'totais' && !temValores) continue
    const pc = alvo.porCandidato || []
    for (let i = 0; i < porCand.length; i++) {
      while (pc.length <= i) pc.push({ total: 0 })
      pc[i].total += Math.max(0, Math.round(porCand[i]))
    }
    const temCandidatosEleicao =
      Array.isArray(alvo.candidatos_eleicao) && alvo.candidatos_eleicao.length > 0
    if (!temCandidatosEleicao) {
      alvo.votos.favoravel += fav
      alvo.votos.contrario += con
      alvo.votos.abstencao += abs
      alvo.votos.total += fav + con + abs
    }
  }

  // ── DEDUPE por unidade_hash (mesma regra do hook v0.0.376) ──
  // cedEscopo chega em ordem de created (api.getCedulas sort 'created'),
  // igual à consulta do hook. Cédula sem unidade_hash não participa do
  // dedupe nem do escrutínio (mesmo comportamento do hook apuracao_boletim).
  const porUnidade = new Map<string, CedulaRecord[]>()
  for (const c of cedEscopo) {
    const uHash = (c.unidade_hash || '').trim()
    if (!uHash) continue
    const fila = porUnidade.get(uHash) || []
    fila.push(c)
    porUnidade.set(uHash, fila)
  }
  // Última cédula NÃO ANULADA de cada unidade vige; se a última da fila for
  // anulada, ela vigia (existe na urna — conta só como anulada).
  const vigem = new Set<string>()
  for (const fila of porUnidade.values()) {
    for (let i = fila.length - 1; i >= 0; i--) {
      if (!fila[i].anulada) {
        vigem.add(fila[i].id)
        break
      }
    }
    const ultima = fila[fila.length - 1]
    if (ultima.anulada) vigem.add(ultima.id)
  }

  // ── ESCRUTÍNIO: cédulas vigentes do escopo ──
  for (const c of cedEscopo) {
    if (!vigem.has(c.id)) continue
    const alvo = mapa.get(c.item)
    if (!alvo) continue // informativo — fora da apuração
    const opcao = (c.opcao || '').toLowerCase()
    if (c.anulada) {
      alvo.cedulasAnuladas += 1
      continue
    }
    const registro = alvo.votos as unknown as Record<string, number>
    if (registro[opcao] !== undefined) {
      registro[opcao] += 1
      alvo.votos.total += 1
      continue
    }
    if (opcao === '' && alvo.tipo_eleicao !== 'eleicao') {
      // Cédula deliberativa legada com opção vazia = voto em branco (hook)
      alvo.votos.branco += 1
      alvo.votos.total += 1
      continue
    }
    // Voto em candidato — 'candidato:<índice>' (0054) ou por cargo (0063)
    const idxCand = indiceCandidatoDaOpcao(opcao)
    if (idxCand !== null) {
      const pc = alvo.porCandidato || []
      while (pc.length <= idxCand) pc.push({ total: 0 })
      pc[idxCand].total += 1
      alvo.votos.total += 1
    }
  }

  // Mesma ordem do hook (ordem do item) — mantém o layout do boletim.
  return itensDeliberativos.sort((a, b) => a.ordem - b.ordem)
}

/**
 * Apuração efetivamente exibida: quando sessaoSelecionada = null devolve a
 * apuração do hook intacta; senão devolve a recalculada para a sessão.
 */
export function apuracaoExibidaBoletim(
  boletim: ApuracaoResponse,
  cedulas: CedulaRecord[],
  lancamentos: LancamentoFisicoRecord[],
  sessao: SessaoAssembleiaRecord | null,
  sessoes: SessaoAssembleiaRecord[],
  deliberacao?: DeliberacaoRecord | null,
): ApuracaoResponse {
  if (!sessao) return boletim
  const itens = apurarItensPorSessao(
    boletim.apuracao.itens,
    cedulas,
    lancamentos,
    sessao,
    sessoes,
    deliberacao,
  )
  return { ...boletim, apuracao: { ...boletim.apuracao, itens } }
}
