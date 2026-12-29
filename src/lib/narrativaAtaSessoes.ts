import type { CedulaRecord, PresencaRecord, SessaoAssembleiaRecord, UnidadeRecord } from '@/lib/api'
import { api } from '@/lib/api'
import { FUSO_BRASILIA } from '@/lib/dataHoraBrasilia'
import { AnulacaoIntervalo, montarFechamentoRegistralEncerramento } from '@/lib/encerramentoAta'
import { montarApuracaoFinalConsolidada } from '@/lib/apuracaoFinalEncerramento'
import type { ApuracaoFinalItemEntrada } from '@/lib/apuracaoFinalEncerramento'

/**
 * Narrativa da ata por sessão (assembleia em sessão permanente — art. 1.353 CC).
 * Rodada 3: narra separadamente (a) os votos de cada sessão, (b) os votos
 * colhidos no intervalo entre sessões (rótulo intervalo_entre) e (c) a presença
 * de cada sessão. Somente leitura: nunca altera cédulas, presenças ou sessões.
 *
 * Regras de apuração herdadas das rodadas anteriores:
 * - cédulas anuladas ficam fora;
 * - cédulas com origem vazia são atribuídas pela janela da sessão
 *   (abertura_em..encerramento_em) — caso real orvq60ibgkilkbq;
 * - votos entre o encerramento de uma sessão e a abertura da seguinte são do
 *   intervalo (rótulo "entre a sessão de X e a sessão de Y");
 * - lançamentos físicos da mesa somam por item, atribuídos pela janela;
 * - com sessoesIncluidas definido, votos/presenças na janela de uma sessão
 *   excluída (ou após ateDataIso) NÃO entram nesta ata;
 * - itens informativos (não deliberativos) ficam fora da narrativa;
 * - itens homônimos entre a deliberação atual e a de origem (MESMO ASSUNTO na
 *   mesma assembleia — a continuação redige o título com outras palavras) são
 *   deduplados: um só item, o da deliberação atual, com a contagem da origem
 *   remapeada para ele; quando o item mantido NÃO tem contagem no bucket, a
 *   contagem do item descartado VIRA a dele;
 * - a pauta PARCIAL da continuação NÃO derruba o item extra da origem: a
 *   colisão de dedupe é pela ORDEM (a continuação é pauta parcial da MESMA
 *   assembleia — mesma ordem = mesmo item lógico, mesmo com redação diversa),
 *   então "Item 2 - Manutenção emergencial" da origem (17 favoráveis na
 *   Sessão 1) tem linha própria na narrativa mesmo que a continuação também
 *   tenha um item de ordem 2 com título diverso;
 * - item com contagem e quórum de MAIORIA SIMPLES recebe a declaração registral
 *   "Item N aprovado nesta sessão por maioria simples." (SÓ na narrativa da
 *   ata — nunca na apuração, boletim ou relatório; quórum qualificado não
 *   recebe declaração automática).
 * - MODO ENCERRAMENTO (fatia 2b, caso orvq60ibgkilkbq): a Sessão 3 do edital de
 *   encerramento (15/12/2026) NÃO teve votação presencial — serviu só para
 *   ENCERRAR a coleta eletrônica às 20h e HOMOLOGAR o resultado. É narrada como
 *   SESSÃO DE ENCERRAMENTO (depois do bloco do intervalo), SEM frase de
 *   continuidade nos itens (não existe próxima sessão — é a última ata) e com
 *   o FECHAMENTO REGISTRAL (encerramentoAta.ts) antes do local/data e das
 *   assinaturas. Os 19 votos do período da coleta (18 cédulas eletrônicas
 *   válidas + 1 lançamento físico da mesa) são TODOS válidos — nunca narrar
 *   validação/anulação.
 * - PRESENÇAS NUNCA nos quadros de votação (v0.0.440): o tópico "Presença por
 *   sessão" é a ÚNICA seção que trata de presenças — nem o bloco do intervalo
 *   nem o da sessão de encerramento as repetem. A linha do tópico usa o rótulo
 *   de JANELA (janelaSessaoTexto, ex. "Sessão 3 — encerramento (15/12/2026, das
 *   20h00 às 20h30)"), nunca o do quadro ("Sessão de encerramento — …").
 */

export interface ItemPautaNarravel {
  id: string
  titulo?: string
  ordem?: number
  informativo?: boolean
  /**
   * Quórum de aprovação do item (campo quorum_aplicavel de itens_pauta, ex.
   * "2/3 dos proprietários", "Maioria simples dos presentes"). Alimenta a
   * declaração registral de aprovação na narrativa da ata (item com contagem
   * e quórum de maioria simples) — SÓ na narrativa da ata, nunca na apuração,
   * boletim ou relatório.
   */
  quorum_aplicavel?: string
}

/** Normaliza texto para comparação: sem acentos, minúsculo, espaços simples. */
const normalizarTexto = (s?: string | null): string =>
  (s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()

/**
 * Prefixo "Item N" já digitado pela mesa no título do item ("Item 1 - Aprovação
 * nova Convenção do Condomínio"). Mesma família do PREFIXO_ITEM_RE (abaixo),
 * extraído aqui porque a chave de dedupe compara o título SEM esse prefixo.
 */
const PREFIXO_ITEM_RE = /^item\s*\d+\s*(?:º|ª|o|°)?\s*(?:·|[-–—:./])\s*/i

/**
 * Chave de dedupe do item: a ORDEM (a colisão só nasce do merge da pauta atual
 * com a da ORIGEM — deliberacao_origem, migration 0092; dentro de UMA
 * deliberação a pauta não repete ordem).
 * Caso real orvq60ibgkilkbq: para o MESMO item lógico (Item 1, Convenção) a
 * continuação grava "Revisão e Modernização do Texto da Convenção Condominial"
 * e a origem grava "Item 1 - Aprovação nova Convenção do Condomínio" — ORDEM
 * IGUAL, TÍTULO COMPLETAMENTE DIVERGENTE. O dedupe anterior casava por
 * ordem+TÍTULO normalizado, falhava nesse par e a ata exibia DUAS linhas de
 * Item 1 ("Revisão e Modernização…" + "Aprovação nova Convenção…"). A
 * continuação é pauta parcial da MESMA assembleia: mesma ordem = mesmo item
 * lógico, INDEPENDENTE do título. Itens de ordem que só existem em UMA das
 * pautas (ex. "Item 2 - Manutenção emergencial", ordem 2, quórum maioria
 * simples, 17 favoráveis na Sessão 1) entram normalmente — a pauta parcial da
 * continuação não derruba o item extra da origem. Item SEM ordem dedupa pelo
 * título SEM o prefixo "Item N".
 */
const chaveDedupeItem = (it: ItemPautaNarravel): string => {
  if (it.ordem !== undefined) return `o:${it.ordem}`
  const tituloSemPrefixo = normalizarTexto(it.titulo).replace(PREFIXO_ITEM_RE, '')
  return `t:${tituloSemPrefixo}`
}

/** true quando o quórum do item é maioria simples (sem acento/case). */
const ehQuorumMaioriaSimples = (quorum?: string | null): boolean =>
  normalizarTexto(quorum).includes('maioria simples')

export interface LancamentoFisicoNarravel {
  /** Id do registro na base (opcional — documentação/rastreabilidade da fixture). */
  id?: string
  item?: string
  favoraveis?: string | number
  contrarios?: string | number
  abstencoes?: string | number
  created?: string
}

export interface DadosNarrativaSessoes {
  sessoes: SessaoAssembleiaRecord[]
  cedulas: CedulaRecord[]
  presencas: PresencaRecord[]
  itens: ItemPautaNarravel[]
  lancamentos?: LancamentoFisicoNarravel[]
  /**
   * Escopo desta ata (continuação x encerramento): ids das sessões que ESTA
   * ata narra. Quando definido, as demais sessões existem no banco mas ficam
   * FORA do documento — votos/presenças dentro da janela delas são descartados
   * (pertencem à outra ata da mesma assembleia), não vão para "fora do período".
   * TODAS as sessões continuam chegando aqui: as fora do escopo servem de
   * referência de continuidade ("a assembleia prosseguirá na sessão de …").
   */
  sessoesIncluidas?: string[]
  /**
   * Limite temporal do escopo: instantes DEPOIS deste ISO são descartados
   * (votos/presenças após o ato de encerramento pertencem à ata seguinte).
   */
  ateDataIso?: string
  /**
   * Votos presenciais lançados na deliberação de ORIGEM (abertura) da
   * continuação. Atribuídos explicitamente à sessão `sessaoId` (a primeira
   * sessão da assembleia), sem janela de tempo: são lançamentos retroativos
   * (registrados depois da sessão). Só na narrativa — nunca na apuração.
   */
  lancamentosOrigem?: { sessaoId: string; lancamentos: LancamentoFisicoNarravel[] }
  /**
   * Prazo de encerramento da coleta eletrônica (campo prazo_fim_votacao_eletronica
   * do edital da deliberação). Alimenta a frase de continuidade do item sem votos
   * na sessão ("a coleta eletrônica prosseguirá no intervalo até …").
   */
  prazoFimVotacaoEletronica?: string
  /**
   * Fatia 2a — MODO ENCERRAMENTO da ata (registro atas_assembleia com
   * tipo='encerramento'). Quando true, o gerador acrescenta o bloco
   * "Do intervalo e da coleta eletrônica" ANTES das sessões e SUPRIME os
   * buckets de intervalo/fora (o bloco dedicado narra o período inteiro).
   * O modo padrão (continuação, tipo='padrao') NÃO muda em nada.
   */
  modoEncerramento?: boolean
  /**
   * Fatia 2b — SESSÃO DE ENCERRAMENTO da assembleia (Sessão 3 de 15/12/2026 no
   * caso real): reuniu a mesa apenas para ENCERRAR a coleta eletrônica no
   * prazo do edital e HOMOLOGAR o resultado — sem votação presencial. O id vem
   * das sessões agendadas da deliberação (assembleias_sessoes). Opcional:
   * quando ausente, o bloco da sessão de encerramento não é gerado.
   */
  sessaoEncerramentoId?: string
  /**
   * Fatia 2b — FECHAMENTO REGISTRAL do modo encerramento: data-hora ISO em que
   * a assembleia foi ENCERRADA (encerramento_em da sessão de encerramento —
   * 15/12/2026 20h no caso real). Alimenta o parágrafo de encerramento
   * registral (cláusula final) da ata, renderizado antes do local/data e das
   * assinaturas. Opcional: sem ele a fórmula sai sem a data por extenso.
   */
  encerramentoAssembleiaIso?: string
  /**
   * Início do intervalo narrado no modo encerramento — instante de suspensão
   * da última sessão do escopo (caso real: fim da Sessão 2, 16/11/2026).
   * Cédulas e presenças DEPOIS deste instante (e até prazoFimVotacaoEletronica)
   * entram no bloco do intervalo. Opcional: sem ele o bloco não é gerado.
   */
  intervaloInicioIso?: string
  /**
   * Fatia 3 — hash de INTEGRIDADE da urna (hash raiz / última cédula, o mesmo
   * exibido pelo boletim e pelo quadro criptográfico da ata). Alimenta o
   * parágrafo final do bloco "Da apuração final consolidada do resultado"
   * (só no modo encerramento). Opcional: sem ele o parágrafo de integridade sai.
   */
  hashUrna?: string
}

/**
 * Prefixo "Sessão N" já digitado pela mesa no título da sessão (caso real
 * orvq60ibgkilkbq: título "Sessão 1 — ..." gravado no cadastro). Mesma técnica
 * do PREFIXO_ITEM_RE: aceita variações de caixa e os separadores "·", "-",
 * "–", "—", ":", "." e "/", sem exigir espaço após o separador.
 */
const PREFIXO_SESSAO_RE = /^sess[aã]o\s*\d+\s*(?:·|[-–—:./])\s*/i

/** Pontuação final órfã do título digitado pela mesa ("...Convenção;") — removida antes do rótulo. */
const PONTUACAO_FINAL_RE = /[;:.,\s]+$/

const escapeHtml = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const paraData = (iso?: string | null): Date | null => {
  if (!iso) return null
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? null : d
}

const fmtData = (iso?: string | null): string => {
  const d = paraData(iso)
  return d ? d.toLocaleDateString('pt-BR') : ''
}

/** Data por extenso pt-BR: "16 de novembro de 2026" */
const fmtDataExtenso = (d: Date): string =>
  d.toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', year: 'numeric' })

/**
 * Data a partir do texto do prazo de coleta do edital (migration 0079), gravado
 * em formato pt-BR — ex. "15/12/2026 às 20h00", "30/11/2026", "15/12/2026 20h".
 * ISO também é aceito. null quando não reconhece data.
 */
const paraDataPrazo = (texto?: string | null): Date | null => {
  if (!texto) return null
  const iso = paraData(texto)
  if (iso) return iso
  const m = texto.match(/(\d{1,2})\/(\d{1,2})\/(\d{2,4})(?:\s*(?:às|,)?\s*(\d{1,2})h(\d{2})?)?/i)
  if (!m) return null
  const dia = parseInt(m[1], 10)
  const mes = parseInt(m[2], 10) - 1
  let ano = parseInt(m[3], 10)
  if (ano < 100) ano += 2000
  const hora = m[4] !== undefined ? parseInt(m[4], 10) : 23
  const min = m[5] !== undefined ? parseInt(m[5], 10) : 59
  const d = new Date(ano, mes, dia, hora, min)
  return Number.isNaN(d.getTime()) ? null : d
}

const fmtHora = (iso?: string | null): string => {
  const d = paraData(iso)
  if (!d) return ''
  return d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }).replace(':', 'h')
}

/**
 * Hora de EXIBIÇÃO do prazo de coleta ("15/12/2026 às 20h00" → "20h00").
 * O texto pt-BR do edital (migration 0079) já está no horário local de
 * Brasília, então a hora sai do próprio texto; ISO em UTC é formatado no fuso
 * America/Sao_Paulo (FUSO_BRASILIA — correção de fuso é só de exibição).
 */
const extrairHoraFimPrazo = (texto?: string | null): string => {
  if (!texto) return ''
  const m = String(texto).match(/(\d{1,2})\s*h\s*(\d{2})?/i)
  if (m) return `${parseInt(m[1], 10)}h${(m[2] || '00').padStart(2, '0')}`
  const d = paraData(texto)
  if (!d || Number.isNaN(d.getTime())) return ''
  return d
    .toLocaleTimeString('pt-BR', { timeZone: FUSO_BRASILIA, hour: '2-digit', minute: '2-digit' })
    .replace(':', 'h')
}

const tsCedula = (c: CedulaRecord): string => c.timestamp || c.created || ''

/**
 * Base do rótulo da sessão, sem duplicação "Sessão 1 — Sessão 1": quando o
 * título cadastrado JÁ começa com "Sessão N" (variações de caixa/separador),
 * ele é usado como está; senão o prefixo "Sessão N —" é anteposto.
 */
const rotuloSessaoBase = (s: SessaoAssembleiaRecord): string => {
  const titulo = (s.titulo || '').trim()
  if (titulo && PREFIXO_SESSAO_RE.test(titulo)) return titulo
  return `Sessão ${s.numero}${titulo ? ` — ${titulo}` : ''}`
}

/** Rótulo da janela: "Sessão 1 (16/10/2026, das 19h30 às 21h30)" */
export const janelaSessaoTexto = (s: SessaoAssembleiaRecord): string => {
  const base = rotuloSessaoBase(s)
  const dia = fmtData(s.abertura_em)
  if (!dia) return base
  const ini = fmtHora(s.abertura_em)
  const fim = fmtHora(s.encerramento_em)
  if (fim) return `${base} (${dia}, das ${ini} às ${fim})`
  if (s.status === 'aberta') return `${base} (${dia}, aberta às ${ini})`
  return `${base} (${dia}, às ${ini})`
}

interface ContagemItem {
  cedulas: number
  favoraveis: number
  contrarios: number
  abstencoes: number
  nulos: number
  brancos: number
  candidatos: number
  fisicoFav: number
  fisicoCont: number
  fisicoAbs: number
}

const contagemVazia = (): ContagemItem => ({
  cedulas: 0,
  favoraveis: 0,
  contrarios: 0,
  abstencoes: 0,
  nulos: 0,
  brancos: 0,
  candidatos: 0,
  fisicoFav: 0,
  fisicoCont: 0,
  fisicoAbs: 0,
})

interface Bucket {
  tipo: 'sessao' | 'intervalo' | 'fora'
  chave: string
  rotulo: string
  ordem: number
  contagens: Map<string, ContagemItem>
  presencial: number
  remoto: number
  procuracao: number
}

const inteiro = (v: string | number | undefined | null): number => {
  const n = parseInt(String(v ?? ''), 10)
  return Number.isNaN(n) ? 0 : n
}

/**
 * Monta o HTML da narrativa por sessão/intervalo/presença (com anexos de modo).
 * Retorna '' quando a assembleia não tem sessões nem votos fora de sessão
 * (atas antigas continuam como estão).
 */
export const montarNarrativaSessoes = async (dados: DadosNarrativaSessoes): Promise<string> => {
  // Blindagem de boot: qualquer exceção aqui (dado inesperado da base, campo
  // ausente, sessão órfã) NUNCA pode derrubar a árvore React — era isso que
  // produzia tela branca no app inteiro (a página de ata é importada
  // estaticamente pelo App.tsx, então um throw em render/init mata "/" e
  // /login junto). Degrada para narrativa ausente e registra o erro no console.
  // v0.0.441: ASSÍNCRONA — o fechamento registral do modo encerramento resolve
  // o rótulo real da unidade das cédulas anuladas (collection unidades, campo
  // identificador) por rede (api.getUnidade), com cache e degradação graciosa.
  try {
    return await montarNarrativaSessoesInterna(dados)
  } catch (erro) {
    console.error('[Koinon] narrativa da ata por sessão falhou — narrativa omitida:', erro)
    return ''
  }
}

const montarNarrativaSessoesInterna = async (dados: DadosNarrativaSessoes): Promise<string> => {
  const { sessoes = [], cedulas = [], presencas = [], itens = [], lancamentos = [] } = dados || {}

  const itensPorId = new Map<string, ItemPautaNarravel>()
  itens.forEach((it) => itensPorId.set(it.id, it))
  const itensInformativos = new Set(itens.filter((it) => it.informativo).map((it) => it.id))

  // Itens deliberativos da pauta, pela ordem — a linha de cada um é renderizada
  // em TODO bucket de sessão (mesmo sem contagem nele; ver frase de continuidade).
  // A página passa itens da deliberação atual E da de origem (para rotular os
  // votos de origem); quando duas pautas trazem itens da MESMA ORDEM é o mesmo
  // item lógico da assembleia — mantém UM só (ver chaveDedupeItem), e os votos
  // lançados contra o id do item descartado são remapeados para o mantido;
  // itens SEM ordem dedupam pelo título sem prefixo. O item MANTIDO é o que
  // TEM contagem em algum bucket (caso real: o da origem, com os 17 favoráveis
  // da Sessão 1); quando nenhum tem contagem, fica o da deliberação atual.
  // Ids duplicados no merge NÃO são colisão (mesmo registro passado 2x — a
  // página concatena itens atuais + origem e o memo soma itensOrigem de novo).
  const ordenadosBrutos = itens
    .filter((it) => !it.informativo)
    .slice()
    .sort((a, b) => (a.ordem ?? 0) - (b.ordem ?? 0))
  const itensFinais: ItemPautaNarravel[] = []
  // remapContagens: id do item DESCARTADO → id do item MANTIDO (mesmo item lógico).
  const remapContagens = new Map<string, string>()
  // Fase 1 do dedupe: agrupa colisões pela chave (mesma ordem = mesmo item
  // lógico). A escolha do item MANTIDO depende de quem TEM contagem nos
  // buckets — que só existem após a fase de contagem —, então a resolução
  // acontece em resolverDedupeComContagem() (fase 2, mais abaixo).
  const gruposColisao = new Map<string, ItemPautaNarravel[]>()
  // Ids repetidos no merge (a página concatena itens atuais + itens de origem;
  // um id repetido NÃO é colisão de dedupe — é o MESMO registro passado 2x):
  // a 2ª ocorrência é ignorada para o remap nunca dobrar contagem no alvo.
  const idsVistos = new Set<string>()
  for (const it of ordenadosBrutos) {
    if (idsVistos.has(it.id)) continue
    idsVistos.add(it.id)
    const chave = chaveDedupeItem(it)
    const grupo = gruposColisao.get(chave)
    if (!grupo) {
      gruposColisao.set(chave, [it])
      itensFinais.push(it)
    } else {
      grupo.push(it)
    }
  }
  /**
   * Contagens de votos de um item: cédulas de urna + lançamentos físicos.
   * Usada pelo dedupe (fase 2) para escolher o item MANTIDO de cada colisão.
   */
  const totalVotosDe = (c?: ContagemItem): number =>
    c ? c.cedulas + c.fisicoFav + c.fisicoCont + c.fisicoAbs : 0
  const itensDeliberativosFinais = itensFinais
  const aplicarRemapContagens = () => {
    if (!remapContagens.size) return
    buckets.forEach((b) => {
      b.contagens.forEach((c, itemId) => {
        const destino = remapContagens.get(itemId)
        if (!destino) return
        const alvo = b.contagens.get(destino)
        if (alvo) {
          alvo.cedulas += c.cedulas
          alvo.favoraveis += c.favoraveis
          alvo.contrarios += c.contrarios
          alvo.abstencoes += c.abstencoes
          alvo.nulos += c.nulos
          alvo.brancos += c.brancos
          alvo.candidatos += c.candidatos
          alvo.fisicoFav += c.fisicoFav
          alvo.fisicoCont += c.fisicoCont
          alvo.fisicoAbs += c.fisicoAbs
        } else {
          b.contagens.set(destino, c)
        }
        b.contagens.delete(itemId)
      })
    })
    // Item mantido SEM contagem no bucket, com contagem DISPONÍVEL no item
    // descartado (mesma ordem) → a contagem do descartado VIRA a dele.
    // Caso real orvq60ibgkilkbq: "Item 2 - Manutenção emergencial" (k16ps8p31gqj8s0)
    // só existe na origem — os 17 favoráveis da Sessão 1 chegavam como contagem
    // do item da origem, colidiam por ordem com um item de ordem 2 da continuação
    // (pauta parcial) e eram descartados aqui, deixando a linha da Sessão 1 sem
    // votos. A continuação não repetiu a votação deste item (nenhuma cédula nem
    // lançamento da continuação aponta para o item de ordem 2 dela), então a
    // contagem da origem é a única fonte e a herdamos.
    buckets.forEach((b) => {
      remapContagens.forEach((destino, origemId) => {
        const contOrigem = b.contagens.get(origemId)
        if (!contOrigem) return
        const alvo = b.contagens.get(destino)
        if (!alvo) {
          b.contagens.set(destino, contOrigem)
          b.contagens.delete(origemId)
        }
      })
    })
  }

  const todasOrdenadas = [...sessoes].sort((a, b) => {
    const da = paraData(a.abertura_em)?.getTime() ?? 0
    const db = paraData(b.abertura_em)?.getTime() ?? 0
    if (da !== db) return da - db
    return (a.numero || 0) - (b.numero || 0)
  })

  // Escopo da ata (continuação x encerramento): ver DadosNarrativaSessoes.
  const permitidas = dados?.sessoesIncluidas?.length ? new Set(dados.sessoesIncluidas) : null
  const ateFim = dados?.ateDataIso ? (paraData(dados.ateDataIso)?.getTime() ?? null) : null
  const ordenadas = permitidas ? todasOrdenadas.filter((s) => permitidas.has(s.id)) : todasOrdenadas
  // Fatia 2b — no modo encerramento, a SESSÃO DE ENCERRAMENTO (Sessão 3) fica
  // FORA dos buckets de sessão: ela não teve votação presencial e é narrada no
  // bloco dedicado (blocoSessaoEncerramento, adiante). Presenças com vínculo
  // direto a ela são contadas aqui dos registros crus (nunca inventadas).
  const modoEncerramento = !!dados?.modoEncerramento
  const idSessaoEnc = dados?.sessaoEncerramentoId || ''
  const sessaoEncerramento = idSessaoEnc
    ? todasOrdenadas.find((s) => s.id === idSessaoEnc) || null
    : null

  const buckets = new Map<string, Bucket>()
  const bucketsOrdenados: Bucket[] = []

  ordenadas.forEach((s, i) => {
    const b: Bucket = {
      tipo: 'sessao',
      chave: `sessao:${s.id}`,
      rotulo: janelaSessaoTexto(s),
      ordem: i * 2,
      contagens: new Map(),
      presencial: 0,
      remoto: 0,
      procuracao: 0,
    }
    buckets.set(b.chave, b)
    bucketsOrdenados.push(b)
  })

  // MODO ENCERRAMENTO: bucket da SESSÃO DE ENCERRAMENTO criado FORA do escopo
  // impresso (não entra em bucketsOrdenados → não vira seção de votos, nem é
  // alcançado por bucketPorJanela) apenas para receber, por VÍNCULO DIRETO
  // (p.sessao = sessão de encerramento), as presenças do credenciamento dela —
  // caso real: 2 presenciais + 1 por procuração na Sessão 3 de 15/12/2026,
  // antes exibidas como acessos remotos do bloco do intervalo.
  if (modoEncerramento && idSessaoEnc && !buckets.has(`sessao:${idSessaoEnc}`)) {
    const sEncB = todasOrdenadas.find((s) => s.id === idSessaoEnc)
    if (sEncB) {
      buckets.set(`sessao:${idSessaoEnc}`, {
        tipo: 'sessao',
        chave: `sessao:${idSessaoEnc}`,
        rotulo: janelaSessaoTexto(sEncB),
        ordem: Number.MAX_SAFE_INTEGER,
        contagens: new Map(),
        presencial: 0,
        remoto: 0,
        procuracao: 0,
      })
    }
  }

  // Primeiro bucket de sessão no escopo — destino dos lançamentos físicos SEM
  // sessao e fora de toda janela (nunca descartar voto; ver loop abaixo).
  const primeiroBucketSessao: Bucket | null = ordenadas.length
    ? buckets.get(`sessao:${ordenadas[0].id}`) || null
    : null

  const intervaloEntreSessoes = (
    prev: SessaoAssembleiaRecord,
    next: SessaoAssembleiaRecord,
  ): string =>
    `entre a sessão de ${fmtData(prev.abertura_em) || 'data não registrada'} e a sessão de ${
      fmtData(next.abertura_em) || 'data não registrada'
    }`

  // Chave do intervalo normalizada pelo PRÓPRIO RÓTULO: a ata exibia DOIS
  // blocos idênticos ("Votos colhidos no intervalo entre a sessão de X e a
  // sessão de Y") porque o par de sessões gerava um bucket (chave
  // ivpair:sessaoA:sessaoB) e as cédulas com origem='intervalo' geravam outro
  // (chave iv:<rótulo gravado>) — mesmo rótulo, buckets distintos. Unificar
  // somando as contagens no MESMO bucket (caso orvq60ibgkilkbq: 18 votos de
  // urna + 1 lançamento físico da mesa, um único bloco).
  const chaveIntervalo = (rotulo: string): string =>
    `iv:${rotulo.replace(/\s+/g, ' ').trim().toLowerCase()}`

  const bucketIntervalo = (chave: string, rotulo: string, ordem: number): Bucket => {
    const normalizada = chaveIntervalo(rotulo)
    const existente = buckets.get(normalizada) || buckets.get(chave)
    if (existente) {
      // Mantém o intervalo na posição certa entre as sessões (a cédula com
      // origem='intervalo' chega com ordem provisória 9998).
      if (ordem < existente.ordem) existente.ordem = ordem
      return existente
    }
    const b: Bucket = {
      tipo: 'intervalo',
      chave: normalizada,
      rotulo,
      ordem,
      contagens: new Map(),
      presencial: 0,
      remoto: 0,
      procuracao: 0,
    }
    buckets.set(normalizada, b)
    bucketsOrdenados.push(b)
    return b
  }

  let bucketFora: Bucket | null = null
  const garantirFora = (): Bucket => {
    if (!bucketFora) {
      bucketFora = {
        tipo: 'fora',
        chave: 'fora',
        rotulo:
          'Votos colhidos por meio eletrônico fora do período das sessões e intervalos registrados — apurados e declarados pela mesa diretora',
        ordem: 9999,
        contagens: new Map(),
        presencial: 0,
        remoto: 0,
        procuracao: 0,
      }
      bucketsOrdenados.push(bucketFora)
    }
    return bucketFora
  }

  /** Atribui um instante às janelas: sessão → intervalo → fora */
  const bucketPorJanela = (iso?: string | null): Bucket | null => {
    const ts = paraData(iso)?.getTime()
    if (ts === undefined || ts === null) return null
    // Escopo da ata: instantes depois de ateDataIso não pertencem a ESTA ata.
    if (ateFim !== null && ts > ateFim) return null
    for (let i = 0; i < ordenadas.length; i++) {
      const s = ordenadas[i]
      const ini = paraData(s.abertura_em)?.getTime()
      const fim = paraData(s.encerramento_em)?.getTime()
      if (ini !== undefined && fim !== undefined && ts >= ini && ts <= fim) {
        return buckets.get(`sessao:${s.id}`) || null
      }
      const proxima = ordenadas[i + 1]
      const proxIni = proxima ? paraData(proxima.abertura_em)?.getTime() : undefined
      if (fim !== undefined && proxIni !== undefined && ts > fim && ts < proxIni) {
        return bucketIntervalo(
          `ivpair:${s.id}:${proxima.id}`,
          intervaloEntreSessoes(s, proxima),
          i * 2 + 1,
        )
      }
    }
    return null
  }

  // ── Cédulas: dedupe por unidade/item (vale o último voto válido) ──
  // Escopo: cédulas marcadas com a sessão EXCLUÍDA (pertencem à outra ata da
  // mesma assembleia) e cédulas em instante após ateDataIso ficam fora.
  const cedulasNoEscopo = cedulas.filter((c) => {
    if (c.sessao && permitidas && !permitidas.has(c.sessao)) return false
    if (ateFim !== null) {
      const ts = paraData(tsCedula(c))?.getTime()
      if (ts !== undefined && ts > ateFim) return false
    }
    return true
  })
  const validas = cedulasNoEscopo
    .filter((c) => !c.anulada && !!c.opcao && !itensInformativos.has(c.item))
    .slice()
    .sort((a, b) => tsCedula(a).localeCompare(tsCedula(b)))

  const ultimaPorUnidade = new Map<string, CedulaRecord>()
  for (const c of validas) {
    const unidadeKey = c.expand?.unidade?.id || c.unidade_hash || c.recibo_codigo || c.id
    ultimaPorUnidade.set(`${c.item}::${unidadeKey}`, c)
  }

  const contarOpcao = (b: Bucket, itemId: string, opcao: string) => {
    let cont = b.contagens.get(itemId)
    if (!cont) {
      cont = contagemVazia()
      b.contagens.set(itemId, cont)
    }
    cont.cedulas += 1
    if (opcao === 'favoravel') cont.favoraveis += 1
    else if (opcao === 'contrario') cont.contrarios += 1
    else if (opcao === 'abstencao') cont.abstencoes += 1
    else if (opcao === 'nulo') cont.nulos += 1
    else if (opcao === 'branco') cont.brancos += 1
    else if (opcao.indexOf('candidato:') === 0) cont.candidatos += 1
  }

  for (const c of ultimaPorUnidade.values()) {
    let b: Bucket | null = null
    if (c.origem === 'sessao' && c.sessao) {
      b = buckets.get(`sessao:${c.sessao}`) || bucketPorJanela(tsCedula(c))
    } else if (c.origem === 'intervalo') {
      const rotulo = (c.intervalo_entre || '').trim()
      if (rotulo) {
        b = bucketIntervalo(`iv:${rotulo}`, rotulo, 9998)
      } else {
        b = bucketPorJanela(tsCedula(c))
      }
    } else {
      b = bucketPorJanela(tsCedula(c))
    }
    if (!b) b = garantirFora()
    contarOpcao(b, c.item, String(c.opcao))
  }

  // ── Lançamentos físicos da mesa (atribuídos pela janela) ──
  for (const l of lancamentos || []) {
    if (!l.item || itensInformativos.has(l.item)) continue
    const fav = inteiro(l.favoraveis)
    const cont = inteiro(l.contrarios)
    const abs = inteiro(l.abstencoes)
    if (fav + cont + abs === 0) continue
    // Escopo: lançamento após ateDataIso pertence à outra ata.
    if (ateFim !== null) {
      const ts = paraData(l.created)?.getTime()
      if (ts !== undefined && ts > ateFim) continue
    }
    // Caso real orvq60ibgkilkbq (17 favoráveis da Sessão 1): os lançamentos
    // físicos da abertura gravam só deliberacao+item — SEM campo sessao — e o
    // registro não cai em nenhuma janela. NUNCA descartar o voto: aloca no
    // bucket da PRIMEIRA sessão no escopo (a Sessão 1 da assembleia);
    // garantirFora() só quando a ata não tem sessão nenhuma.
    let b = bucketPorJanela(l.created)
    if (!b) b = primeiroBucketSessao
    if (!b) b = garantirFora()
    let c = b.contagens.get(l.item)
    if (!c) {
      c = contagemVazia()
      b.contagens.set(l.item, c)
    }
    c.fisicoFav += fav
    c.fisicoCont += cont
    c.fisicoAbs += abs
  }

  // ── Votos presenciais da deliberação de origem (abertura) ──
  // Vão direto para a sessão indicada (vínculo explícito, sem janela de tempo).
  // O caminho principal (loop acima) já aloca lançamento sem sessao pela janela/
  // primeira sessão; este é o vínculo EXPLÍCITO passado pela página (sessaoId =
  // primeira sessão da assembleia) — os dois caminhos não se sobrepõem: a
  // página busca lançamentos da deliberação ATUAL em `lancamentos` e os da
  // deliberação de ORIGEM em lancamentosOrigem.
  const origemLanc = dados?.lancamentosOrigem
  const bucketOrigem = origemLanc ? buckets.get(`sessao:${origemLanc.sessaoId}`) : undefined
  if (origemLanc && bucketOrigem) {
    for (const l of origemLanc.lancamentos) {
      if (!l.item || itensInformativos.has(l.item)) continue
      const fav = inteiro(l.favoraveis)
      const cont = inteiro(l.contrarios)
      const abs = inteiro(l.abstencoes)
      if (fav + cont + abs === 0) continue
      let c = bucketOrigem.contagens.get(l.item)
      if (!c) {
        c = contagemVazia()
        bucketOrigem.contagens.set(l.item, c)
      }
      c.fisicoFav += fav
      c.fisicoCont += cont
      c.fisicoAbs += abs
    }
  }

  // Fase 2 do dedupe: resolve o vencedor de cada colisão — o item MANTIDO é o
  // que TEM contagem em algum bucket (caso real orvq60ibgkilkbq: "Item 1 -
  // Aprovação nova Convenção", da origem, com os 17 favoráveis da Sessão 1
  // vence o "Revisão e Modernização…" da continuação, que não tem votos).
  // Quando nenhum tem contagem, fica o 1º (o da deliberação atual).
  if (gruposColisao.size) {
    const temContagem = (id: string): boolean =>
      [...buckets.values()].some((b) => totalVotosDe(b.contagens.get(id)) > 0)
    gruposColisao.forEach((grupo, _chave) => {
      const primeiro = grupo[0]
      const vencedor = grupo.find((g) => temContagem(g.id)) || primeiro
      if (vencedor.id !== primeiro.id) {
        // Substitui o 1º (sem contagem) pelo vencedor na lista final e remapeia
        // as contagens do descartado para o vencedor.
        const pos = itensFinais.indexOf(primeiro)
        if (pos >= 0) itensFinais[pos] = vencedor
        remapContagens.set(primeiro.id, vencedor.id)
      }
      for (const g of grupo) {
        if (g.id !== vencedor.id) remapContagens.set(g.id, vencedor.id)
      }
    })
  }
  // Contagens apuradas: votos lançados contra o item descartado da origem (mesma
  // ordem) remapeiam para o item mantido — um só rótulo, uma só linha por item.
  aplicarRemapContagens()

  // ── Presenças por sessão ──
  // Escopo: presença marcada com a sessão EXCLUÍDA pertence à outra ata.
  // (presencasSemVinculo = presença sem sessão E fora de toda janela — hoje
  // é o voto eletrônico reconhecido pela mesa, ver rodapé.)
  // Presença com vínculo direto a uma sessão incluída conta por esse vínculo,
  // ignorando data_hora (caso real: data editada para fora da sessão); só a
  // presença SEM sessão é atribuída pela janela de tempo.
  let presencasSemVinculo = 0
  for (const p of presencas) {
    if (p.tipo === 'remota_intervalo_removida') continue
    // Presença da SESSÃO DE ENCERRAMENTO (fora de sessoesIncluidas) entra por
    // vínculo direto — é credenciamento da sessão de encerramento, não acesso
    // do intervalo (pedido do usuário: as 3 presenças na Sessão 3).
    if (
      p.sessao &&
      permitidas &&
      !permitidas.has(p.sessao) &&
      !(modoEncerramento && p.sessao === idSessaoEnc)
    )
      continue
    const vinculoDireto = !!p.sessao && buckets.has(`sessao:${p.sessao}`)
    if (!vinculoDireto && ateFim !== null) {
      const ts = paraData(p.data_hora || p.entrada_em || p.created)?.getTime()
      if (ts !== undefined && ts > ateFim) continue
    }
    let b: Bucket | null = null
    if (vinculoDireto) b = buckets.get(`sessao:${p.sessao}`) || null
    if (!b) b = bucketPorJanela(p.data_hora || p.entrada_em)
    if (!b) {
      // BUG (Sessão 2 do caso orvq60ibgkilkbq): presenças com sessao apontando
      // para registro inexistente/renomeado (sessão excluída ou id divergente)
      // caiam aqui e eram DESCARTADAS — a ata exibia "nenhuma presença
      // registrada" para a sessão. Como a presença existe na base e o usuário
      // confirmou os dados, a presença fica na SESSÃO CUJA JANELA COBRE a
      // data/hora dela (mesma regra de atribuição das cédulas com origem
      // vazia); só entra no rodapé "não vinculadas" quando nem janela cobre.
      if (b === null) b = bucketPorJanela(p.sessao === undefined ? undefined : p.data_hora)
      if (!b) {
        presencasSemVinculo += 1
        continue
      }
    }
    if (p.tipo === 'presencial') b.presencial += 1
    else if (p.tipo === 'procuracao') b.procuracao += 1
    else b.remoto += 1
  }

  // ── Frase de continuidade para item de sessão SEM contagem nesta ata ──
  // Derivada dos dados, nunca fixa, nesta ordem de prioridade:
  // (1) existe sessão posterior cadastrada na MESMA deliberação (fora do
  //     escopo desta ata) → "a assembleia foi suspensa e prosseguirá na
  //     sessão de {data por extenso}.";
  // (2) há prazo de coleta eletrônica posterior à data da sessão → "a coleta
  //     eletrônica prosseguirá no intervalo até {data por extenso}.";
  // (3) ambos → combinação das duas frases;
  // (4) nenhum → apenas "não houve votos registrados nesta sessão."
  const fraseContinuidade = (
    sessao: SessaoAssembleiaRecord,
    prazoFimVotacaoEletronica?: string,
  ): string => {
    const dSessao = paraData(sessao.abertura_em)
    const dataSessao = dSessao?.getTime()

    const proxima = todasOrdenadas.find((s) => {
      const d = paraData(s.abertura_em)?.getTime()
      return (
        dataSessao !== undefined &&
        d !== undefined &&
        d > dataSessao &&
        (!permitidas || !permitidas.has(s.id))
      )
    })

    const dPrazo = paraDataPrazo(prazoFimVotacaoEletronica)
    const prazoTs = dPrazo?.getTime()
    const coletaValida = prazoTs !== undefined && (dataSessao === undefined || prazoTs > dataSessao)
    if (modoEncerramento) return 'não houve votos registrados nesta sessão.'
    if (proxima && coletaValida) {
      return `não houve votos registrados nesta sessão; a assembleia foi suspensa e prosseguirá na sessão de ${fmtDataExtenso(
        paraData(proxima.abertura_em) as Date,
      )}, com coleta eletrônica até ${fmtDataExtenso(dPrazo as Date)}.`
    }
    if (proxima) {
      return `não houve votos registrados nesta sessão; a assembleia foi suspensa e prosseguirá na sessão de ${fmtDataExtenso(
        paraData(proxima.abertura_em) as Date,
      )}.`
    }
    if (coletaValida) {
      return `não houve votos registrados nesta sessão; a coleta eletrônica prosseguirá no intervalo até ${fmtDataExtenso(
        dPrazo as Date,
      )}.`
    }
    return 'não houve votos registrados nesta sessão.'
  }

  /**
   * Linha DINÂMICA do item de sessão sem contagem: o item lógico foi APROVADO
   * em sessão anterior desta assembleia? Verdadeiro quando existe bucket
   * tipo='sessao' ANTERIOR à sessão atual (pela ordem do escopo) cuja contagem
   * do item — direta ou vinda de id de ORIGEM do remapContagens (mesmo item
   * lógico dedupado) — tem votos favoráveis > 0 (c.fisicoFav + favoráveis de
   * cédulas) E o quórum do item é maioria simples. Derivado dos dados dos
   * buckets, nunca lista estática de itens.
   */
  const aprovadoEmSessaoAnterior = (
    item: ItemPautaNarravel,
    sessaoAtual: SessaoAssembleiaRecord,
  ): boolean => {
    if (!ehQuorumMaioriaSimples(item.quorum_aplicavel)) return false
    const bAtual = buckets.get(`sessao:${sessaoAtual.id}`)
    if (!bAtual) return false
    const favDe = (c?: ContagemItem): number => (c ? c.favoraveis + c.fisicoFav : 0)
    const origens = [...remapContagens.entries()]
      .filter(([, destino]) => destino === item.id)
      .map(([origem]) => origem)
    for (const b of bucketsOrdenados) {
      if (b.tipo !== 'sessao' || b.ordem >= bAtual.ordem) continue
      const favoraveis =
        favDe(b.contagens.get(item.id)) +
        origens.reduce((soma, o) => soma + favDe(b.contagens.get(o)), 0)
      if (favoraveis > 0) return true
    }
    return false
  }

  // ── HTML ──
  const temConteudo =
    ordenadas.length > 0 ||
    [...buckets.values()].some((b) => b.tipo !== 'sessao' && b.contagens.size > 0) ||
    presencas.length > 0
  if (!temConteudo) return ''

  const listaOpcoes = (c: ContagemItem): string => {
    const partes: string[] = []
    if (c.favoraveis) partes.push(`${c.favoraveis} favorável(is)`)
    if (c.contrarios) partes.push(`${c.contrarios} contrário(s)`)
    if (c.abstencoes) partes.push(`${c.abstencoes} abstenção(ões)`)
    if (c.nulos) partes.push(`${c.nulos} nulo(s)`)
    if (c.brancos) partes.push(`${c.brancos} branco(s)`)
    if (c.candidatos) partes.push(`${c.candidatos} voto(s) em candidato`)
    if (!partes.length) return 'sem votos válidos'
    return partes.join(', ')
  }

  const liItem = (itemId: string, c: ContagemItem, sessao?: SessaoAssembleiaRecord): string => {
    const it = itensPorId.get(itemId)
    // Rótulo sem ordinal: "Item 1 — ..." (nunca "Item 1º —" — pedido do usuário;
    // o "º" só aparece quando o PRÓPRIO título da mesa o traz, ex. "Item 1º - ...").
    const ordem = it?.ordem !== undefined ? `${it.ordem}` : ''
    // Pontuação final órfã do título digitado pela mesa ("...Convenção;:")
    // é removida antes de montar o rótulo.
    const titulo = (it?.titulo || '').trim().replace(PONTUACAO_FINAL_RE, '')
    // Remoção da duplicação registral (pedido do usuário): o título digitado
    // pela mesa pode JÁ começar com "Item N" (Item 1 ·, ITEM 2 -, item 3.).
    // Nesse caso o rótulo ordinal é absovido pelo próprio título; só quando o
    // título não traz o prefixo é que ele é anteposto — e sem aspas (a ata
    // transcreve o título, não cita).
    let rotulo: string
    if (titulo && PREFIXO_ITEM_RE.test(titulo)) {
      rotulo = titulo
    } else {
      rotulo = `Item ${ordem}${titulo ? ` — ${escapeHtml(titulo)}` : ''}`.trim()
    }
    const totalCedulas = c.cedulas
    const totalFisico = c.fisicoFav + c.fisicoCont + c.fisicoAbs

    const trechos: string[] = []
    if (totalCedulas > 0) {
      trechos.push(`${totalCedulas} voto(s) pela urna eletrônica — ${escapeHtml(listaOpcoes(c))}`)
    }
    if (totalFisico > 0) {
      trechos.push(
        `${totalFisico} voto(s) presencial(is) lançado(s) pela mesa diretora — ` +
          `${c.fisicoFav} favorável(is), ${c.fisicoCont} contrário(s), ${c.fisicoAbs} abstenção(ões)`,
      )
    }
    // Declaração registral de aprovação (pedido do usuário): quórum de MAIORIA
    // SIMPLES + votos favoráveis > 0 neste bucket + sessão informada → a linha
    // do item fecha com "Item N aprovado nesta sessão por maioria simples."
    // (ordinal pelo número de ordem do item). Quórum qualificado (ex. "2/3")
    // NÃO recebe declaração automática. SÓ na narrativa da ata.
    const declaracaoAprovacao =
      sessao && totalFisico + totalCedulas > 0 && ehQuorumMaioriaSimples(it?.quorum_aplicavel)
        ? ` <strong>Item ${it?.ordem ?? ordem} aprovado nesta sessão por maioria simples.</strong>`
        : ''
    const corpo = trechos.length ? trechos.join('; ') : 'sem votos registrados'
    return `<li><strong>${escapeHtml(rotulo)}:</strong> ${corpo}.${declaracaoAprovacao}</li>`
  }

  const secaoVotos = (b: Bucket): string => {
    const titulo =
      b.tipo === 'sessao'
        ? escapeHtml(b.rotulo)
        : b.tipo === 'intervalo'
          ? `Votos colhidos no intervalo ${escapeHtml(b.rotulo)}`
          : escapeHtml(b.rotulo)

    if (b.tipo === 'sessao') {
      const s = todasOrdenadas.find((x) => `sessao:${x.id}` === b.chave)
      if (!s) return `<h4>${titulo}</h4>`
      // Itera TODOS os itens deliberativos da pauta (pela ordem): quando o
      // item não tem contagem naquele bucket, o corpo da linha é a frase de
      // continuidade derivada dos dados (próxima sessão / prazo de coleta).
      // Defensivo: item COM contagem que ficou fora da lista deduplada (item
      // renomeado etc.) entra no fim, para nunca perder votos da narrativa.
      const naLista = new Set(itensDeliberativosFinais.map((it) => it.id))
      const extrasContados: string[] = []
      const linhas = itensDeliberativosFinais.map((it) => {
        const c = b.contagens.get(it.id)
        if (c) return liItem(it.id, c, s)
        // Defensivo: contagem sob id REMAPEADO (descartado → mantido) que a
        // aplicarRemapContagens não moveu (impossível no fluxo atual) NUNCA
        // vira frase de continuidade — mostraria "não houve votos" sobre uma
        // votação que existiu. Totaliza a contagem do próprio item mantido.
        const cRemap = [...remapContagens.entries()]
          .filter(([, destino]) => destino === it.id)
          .map(([origem]) => b.contagens.get(origem))
          .find((cc) => cc && totalVotosDe(cc) > 0)
        if (cRemap) return liItem(it.id, cRemap, s)
        // Item aprovado em SESSÃO ANTERIOR (dinâmico — contagem favorável em
        // bucket de sessão anterior + quórum de maioria simples): a linha não
        // repete a votação nem diz "não houve votos" — registra a continuidade
        // da aprovação. Mesmo destaque <strong> da declaração de aprovação.
        if (aprovadoEmSessaoAnterior(it, s)) {
          return `<li><strong>${escapeHtml(rotuloItem(it))}:</strong> <strong>Aprovado na sessão anterior por maioria simples.</strong></li>`
        }
        const frase = fraseContinuidade(s, dados?.prazoFimVotacaoEletronica)
        return `<li><strong>${escapeHtml(rotuloItem(it))}:</strong> ${frase}</li>`
      })
      b.contagens.forEach((_c, itemId) => {
        if (!naLista.has(itemId))
          extrasContados.push(liItem(itemId, b.contagens.get(itemId) as ContagemItem, s))
      })
      return `<h4>${titulo}</h4><ul>${[...linhas, ...extrasContados].join('')}</ul>`
    }

    // Intervalos/fora: buckets de votos — só entram quando têm contagem
    // (o filtro de saída já descarta os vazios; nunca geram frase negativa).
    // Buckets de INTERVALO/fora não são sessão: sem declaração de aprovação
    // ("nesta sessão" não se aplica — aprovação só se declara na sessão).
    const linhas = [...b.contagens.keys()].map((id) =>
      liItem(id, b.contagens.get(id) as ContagemItem),
    )
    const corpo = linhas.length ? `<ul>${linhas.join('')}</ul>` : ''
    return `<h4>${titulo}</h4>${corpo}`
  }

  /**
   * Linha do tópico "Presença por sessão" para uma sessão (mesma fórmula das
   * demais sessões — rótulo de janela + desglose por tipo). Extraída para a
   * chamada dupla (linhas das sessões deliberativas + linha da sessão de
   * encerramento injetada adiante, no modo encerramento).
   */
  const montarLinhaPresencaSessao = (b: Bucket | null, s: SessaoAssembleiaRecord): string => {
    const total = b ? b.presencial + b.remoto + b.procuracao : 0
    if (!b || total === 0) {
      return `<li><strong>${escapeHtml(janelaSessaoTexto(s))}:</strong> nenhuma presença registrada.</li>`
    }
    const partes: string[] = []
    if (b.presencial) partes.push(`${b.presencial} presencial(is)`)
    if (b.remoto) partes.push(`${b.remoto} remota(s)`)
    if (b.procuracao) partes.push(`${b.procuracao} por procuração`)
    return `<li><strong>${escapeHtml(janelaSessaoTexto(s))}:</strong> ${total} presença(s), sendo ${partes.join(', ')}.</li>`
  }

  // MODO ENCERRAMENTO: o bucket da sessão de encerramento (criado acima para o
  // vínculo direto das presenças) NÃO vira seção de votos — a Sessão 3 não teve
  // votação presencial e é narrada no bloco dedicado (blocoSessaoEncerramento).
  // A remoção acontece ANTES de derivar ordenadosParaSaida: o array derivado é
  // filter/sort sobre bucketsOrdenados, e retirar o bucket depois não o tira
  // da saída — a Sessão 3 renderizava uma seção de votos duplicada com o bloco
  // dedicado (correção v0.0.435, splice antes da derivação).
  const idxEnc = idSessaoEnc
    ? bucketsOrdenados.findIndex((b) => b.chave === `sessao:${idSessaoEnc}`)
    : -1
  if (idxEnc >= 0) bucketsOrdenados.splice(idxEnc, 1)

  const ordenadosParaSaida = bucketsOrdenados
    // Intervalo só entra quando tem votos (sem o aviso negativo, um cabeçalho
    // de intervalo vazio seria ruído no documento). Buckets de SESSÃO sempre
    // entram: agora todo bucket de sessão tem conteúdo — a linha de cada item
    // da pauta (com contagem ou com a frase de continuidade).
    // MODO ENCERRAMENTO (fatia 2a): intervalo/fora NÃO entram como buckets —
    // o bloco dedicado "Do intervalo e da coleta eletrônica" narra o período
    // inteiro (votos por item + presenças remotas) antes das sessões; deixar
    // os buckets também sairia em duplicidade.
    .filter((b) =>
      b.tipo === 'sessao' ? true : dados?.modoEncerramento ? false : b.contagens.size > 0,
    )
    .sort((a, b) => a.ordem - b.ordem)

  const secoesVotos = ordenadosParaSaida
    .filter((b) => b.tipo !== 'fora' || b.contagens.size > 0)
    .map(secaoVotos)
    .join('')

  // Presença por sessão (só as sessões no escopo desta ata)
  const linhasPresenca = ordenadas.map((s) =>
    montarLinhaPresencaSessao(buckets.get(`sessao:${s.id}`) || null, s),
  )
  // MODO ENCERRAMENTO: a sessão de encerramento entra no tópico "Presença por
  // sessão" com as presenças dela (caso real: as 3 presenças que estavam no
  // bloco do intervalo — 2 presenciais + 1 por procuração, credenciamento para
  // a Sessão 3 de 15/12/2026).
  const linhaPresencaEncerramento =
    modoEncerramento && sessaoEncerramento
      ? montarLinhaPresencaSessao(
          idSessaoEnc ? buckets.get(`sessao:${idSessaoEnc}`) || null : null,
          sessaoEncerramento,
        )
      : ''

  // Redação registral (pedido do usuário, rodada atual): o contador cobre
  // presenças SEM vínculo de sessão (fora de toda janela) — o voto eletrônico
  // reconhecido pela mesa. "Registros de presença fora das sessões registradas
  // (votação eletrônica reconhecida pela mesa): N registro(s)." — singular
  // "1 registro." quando N = 1; linha inteira OMITIDA quando N = 0.
  const rodapePresenca =
    presencasSemVinculo > 0
      ? `<p>Registros de presença fora das sessões registradas (votação eletrônica reconhecida pela mesa): ${presencasSemVinculo} ${
          presencasSemVinculo === 1 ? 'registro' : 'registros'
        }.</p>`
      : ''

  // ── Fatia 2a (MODO ENCERRAMENTO): bloco "Do intervalo e da coleta eletrônica" ──
  // Narra o período ENTRE a suspensão na última sessão do escopo (caso real:
  // Sessão 2 de 16/11/2026) e o encerramento da coleta eletrônica (prazo do
  // edital, migration 0079 — 15/12/2026 às 20h00): presenças remotas
  // registradas no intervalo e cédulas da urna do período, com total POR ITEM
  // derivado dos dados (nunca número fixado no código). Cédulas anuladas ficam
  // fora da apuração (citadas quando existem); dedupe por unidade/item vale o
  // ÚLTIMO voto — mesma regra das sessões. Em padrão (continuação) o bloco é
  // '' e nada muda.
  let blocoIntervalo = ''
  // Fatia 3: total de votos da urna no intervalo — alimenta o fechamento
  // registral ("os 18 votos…") e a apuração final consolidada, sempre derivado
  // dos dados (nunca fixo). A contagem POR ITEM do intervalo também fica
  // exposta aqui para a consolidação (apuracaoFinalEncerramento.ts).
  let totalVotosIntervalo = 0
  let contagensIntervaloEnc: Map<string, ContagemItem> | null = null
  if (dados?.modoEncerramento) {
    const dIni = paraData(dados.intervaloInicioIso)
    if (dIni) {
      const iniTs = dIni.getTime()
      const dFim = paraDataPrazo(dados.prazoFimVotacaoEletronica)
      const fimTs = dFim?.getTime()
      const noPeriodo = (ts?: number | null): boolean =>
        ts !== undefined && ts !== null && ts > iniTs && (fimTs === undefined || ts <= fimTs)

      // Presenças NÃO são narradas neste quadro (pedido do usuário, v0.0.440):
      // os quadros de votação (intervalo e sessões) falam apenas de VOTOS —
      // presenças constam SOMENTE no tópico "Presença por sessão" (adiante).
      // Antes da remoção, o quadro do intervalo repetia presenças da Sessão 2
      // ("Registram-se ainda 10 presença(s)…") atribuídas indevidamente ao
      // período. Nem cédulas nem totais mudam com esta remoção.

      // Cédulas da urna no período: todas, para citar anuladas; as válidas
      // dedupam por unidade/item (vale o ÚLTIMO voto — regra das sessões).
      const cedulasPeriodo = cedulas.filter((c) => noPeriodo(paraData(tsCedula(c))?.getTime()))
      const anuladasPeriodo = cedulasPeriodo.filter((c) => c.anulada).length
      // Físico do período (categorias fisico* preenchidas abaixo): alimenta a
      // frase do bloco ("X pela urna eletrônica e Y lançado(s) pela mesa").
      let totalFisicoPeriodo = 0
      const validasPeriodo = cedulasPeriodo
        .filter((c) => !c.anulada && !!c.opcao && !itensInformativos.has(c.item))
        .slice()
        .sort((a, b) => tsCedula(a).localeCompare(tsCedula(b)))
      // Item DUPLICADO por ordem (mesmo item lógico, títulos divergentes): o
      // período conta para o item MANTIDO pelo dedupe (remapContagens).
      const destinoIntervalo = (id: string): string => remapContagens.get(id) ?? id
      const ultimaPorUnidadeIntervalo = new Map<string, CedulaRecord>()
      for (const c of validasPeriodo) {
        const unidadeKey = c.expand?.unidade?.id || c.unidade_hash || c.recibo_codigo || c.id
        ultimaPorUnidadeIntervalo.set(`${destinoIntervalo(c.item)}::${unidadeKey}`, c)
      }
      const contagensIntervalo = new Map<string, ContagemItem>()
      for (const c of ultimaPorUnidadeIntervalo.values()) {
        const chaveItem = destinoIntervalo(c.item)
        let cont = contagensIntervalo.get(chaveItem)
        if (!cont) {
          cont = contagemVazia()
          contagensIntervalo.set(chaveItem, cont)
        }
        cont.cedulas += 1
        if (c.opcao === 'favoravel') cont.favoraveis += 1
        else if (c.opcao === 'contrario') cont.contrarios += 1
        else if (c.opcao === 'abstencao') cont.abstencoes += 1
        else if (c.opcao === 'nulo') cont.nulos += 1
        else if (c.opcao === 'branco') cont.brancos += 1
        else if (String(c.opcao).indexOf('candidato:') === 0) cont.candidatos += 1
      }

      // FATIA CORRENTE — LANÇAMENTOS FÍSICOS do período entram nas MESMAS
      // contagens (categoria separada no ContagemItem — fisico*): o período da
      // coleta tem 19 votos válidos no caso real = 18 cédulas eletrônicas + 1
      // lançamento físico da mesa (recomposição do voto da unidade 301, registro
      // ycdl23udmmbka0c da deliberação de ORIGEM). Os lançamentos elegíveis são
      // os MESMOS da apuração por sessão — os de lancamentosOrigem (a chamada já
      // passa os da deliberação de origem) e os do array `lancamentos` —
      // filtrados pelo MESMO noPeriodo da coleta, SEM dedupe por unidade (o
      // lançamento é um ato da mesa; a cédula anulado dele já está fora de
      // ultimaPorUnidadeIntervalo). O total NUNCA é "cédulas brutas menos
      // anuladas": é a soma das categorias (cédulas válidas + físico).
      // Só os lançamentos da deliberação de encerramento (dados.lancamentos):
      // os de lancamentosOrigem são da Sessão 1/2 (retroativos, já atribuídos
      // à sessão) e NÃO entram na conta do período do intervalo.
      for (const lo of dados.lancamentos || []) {
        if (!lo.item || itensInformativos.has(lo.item)) continue
        const fav = inteiro(lo.favoraveis)
        const cont = inteiro(lo.contrarios)
        const abs = inteiro(lo.abstencoes)
        if (fav + cont + abs === 0) continue
        if (!noPeriodo(paraData(lo.created)?.getTime())) continue
        const chaveItem = destinoIntervalo(lo.item)
        let contF = contagensIntervalo.get(chaveItem)
        if (!contF) {
          contF = contagemVazia()
          contagensIntervalo.set(chaveItem, contF)
        }
        contF.fisicoFav += fav
        contF.fisicoCont += cont
        contF.fisicoAbs += abs
      }
      totalFisicoPeriodo = [...contagensIntervalo.values()].reduce(
        (s, c) => s + c.fisicoFav + c.fisicoCont + c.fisicoAbs,
        0,
      )
      const totalVotos = [...contagensIntervalo.values()].reduce(
        (s, c) => s + c.cedulas + c.fisicoFav + c.fisicoCont + c.fisicoAbs,
        0,
      )
      totalVotosIntervalo = totalVotos
      contagensIntervaloEnc = contagensIntervalo

      // Sessão da suspensão: a ÚLTIMA do escopo desta ata.
      const ultima = ordenadas.length ? ordenadas[ordenadas.length - 1] : null
      const periodo =
        dFim && fimTs !== undefined && fimTs > iniTs
          ? `${fmtDataExtenso(dIni)} a ${fmtDataExtenso(dFim)}`
          : `após ${fmtDataExtenso(dIni)}`
      const horaFim = extrairHoraFimPrazo(dados.prazoFimVotacaoEletronica)
      const atePrazo = dFim
        ? `até ${fmtDataExtenso(dFim)}${horaFim ? `, às ${horaFim}` : ''}`
        : 'até o encerramento da coleta eletrônica'

      const pSuspensao = ultima
        ? `A assembleia foi suspensa na ${escapeHtml(rotuloSessaoBase(ultima))} (${fmtData(ultima.abertura_em)}) e os trabalhos ficaram em intervalo.`
        : 'A assembleia foi suspensa e os trabalhos ficaram em intervalo.'
      const pColeta = `A coleta eletrônica de votos prosseguiu no intervalo ${atePrazo}, com o sistema de votação remota permanecendo aberto aos condôminos.`

      const notaVotos =
        totalVotos > 0
          ? `No período do intervalo foram colhidos ${totalVotos} voto(s)${
              totalFisicoPeriodo > 0
                ? ` — ${totalVotos - totalFisicoPeriodo} pela urna eletrônica e ${totalFisicoPeriodo} lançado(s) pela mesa diretora${
                    anuladasPeriodo > 0
                      ? `, dos quais ${anuladasPeriodo} cédula(s) anulada(s) pela mesa diretora e excluída(s) da apuração`
                      : ', todos válidos'
                  }`
                : anuladasPeriodo > 0
                  ? ` pela urna eletrônica, dos quais ${anuladasPeriodo} anulada(s) pela mesa diretora e excluído(s) da apuração`
                  : ' pela urna eletrônica, todos válidos'
            }:`
          : 'No período do intervalo não foram colhidos votos pela urna eletrônica.'
      const linhasItens = [...contagensIntervalo.entries()]
        .sort(
          (a, b) => (itensPorId.get(a[0])?.ordem ?? 9999) - (itensPorId.get(b[0])?.ordem ?? 9999),
        )
        .map(([itemId, cont]) => {
          const totalFisicoItem = cont.fisicoFav + cont.fisicoCont + cont.fisicoAbs
          const desglose: string[] = []
          if (cont.cedulas > 0)
            desglose.push(`${cont.cedulas} pela urna eletrônica — ${escapeHtml(listaOpcoes(cont))}`)
          if (totalFisicoItem > 0)
            desglose.push(
              `${totalFisicoItem} lançado(s) pela mesa diretora — ${cont.fisicoFav} favorável(is), ${cont.fisicoCont} contrário(s), ${cont.fisicoAbs} abstenção(ões)`,
            )
          return `<li><strong>${escapeHtml(rotuloItem(itensPorId.get(itemId) || { id: itemId }))}:</strong> ${cont.cedulas + totalFisicoItem} voto(s) no período${desglose.length ? ` (${desglose.join('; ')})` : ''}.</li>`
        })
      blocoIntervalo =
        `<h4>Do intervalo e da coleta eletrônica (${escapeHtml(periodo)})</h4>` +
        `<p>${pSuspensao} ${pColeta}</p>` +
        `<p>${notaVotos}</p>` +
        (linhasItens.length ? `<ul>${linhasItens.join('')}</ul>` : '')
    }
  }

  // ── Fatia 2b (MODO ENCERRAMENTO): SESSÃO DE ENCERRAMENTO da assembleia ──
  // Caso real orvq60ibgkilkbq: a Sessão 3 de 15/12/2026 NÃO teve votação
  // presencial — reuniu a mesa apenas para encerrar a coleta eletrônica no
  // prazo do edital (20h) e homologar o resultado. Nada é inventado: votos
  // presenciais/presenças só entram quando a base tem registros VINCULADOS a
  // essa sessão (vínculo direto no bucket dela — o mesmo critério das sessões).
  // NUNCA narra validação/anulação: os 19 votos do período da coleta (18
  // cédulas da urna + 1 lançamento físico da mesa) são todos válidos (o bloco
  // do intervalo já os conta com essa regra).
  let blocoSessaoEncerramento = ''
  if (dados?.modoEncerramento && dados?.sessaoEncerramentoId) {
    const sEnc = todasOrdenadas.find((s) => s.id === dados.sessaoEncerramentoId)
    if (sEnc) {
      const bEnc = buckets.get(`sessao:${sEnc.id}`)
      // Presenças desta sessão NÃO são repetidas aqui (v0.0.440): o tópico
      // "Presença por sessão" é a única seção que trata de presenças.
      const itensVinculados: string[] = []
      bEnc?.contagens.forEach((c, itemId) => {
        if (totalVotosDe(c) > 0) itensVinculados.push(liItem(itemId, c, sEnc))
      })
      const horaEncColeta = extrairHoraFimPrazo(dados.prazoFimVotacaoEletronica)
      const dAberturaEnc = paraData(sEnc.abertura_em)
      const fraseEncerramento = horaEncColeta
        ? `Em ${dAberturaEnc ? fmtDataExtenso(dAberturaEnc) : 'data não registrada'}, reuniu-se a mesa para encerramento da coleta eletrônica de votos, encerrada às ${horaEncColeta} (horário de Brasília), e homologação do resultado da votação. Não houve votação presencial nesta sessão.`
        : `Em ${dAberturaEnc ? fmtDataExtenso(dAberturaEnc) : 'data não registrada'}, reuniu-se a mesa para encerramento da coleta eletrônica de votos e homologação do resultado da votação. Não houve votação presencial nesta sessão.`
      const partesSessao: string[] = [`<p>${fraseEncerramento}</p>`]
      if (itensVinculados.length) {
        partesSessao.push(
          `<p>Votos presenciais lançados nesta sessão pela mesa diretora:</p><ul>${itensVinculados.join('')}</ul>`,
        )
      }
      blocoSessaoEncerramento =
        `<h4>Sessão de encerramento — ${escapeHtml(rotuloSessaoBase(sEnc))}</h4>` +
        partesSessao.filter(Boolean).join('')
    }
  }

  // v0.0.440 — VERIFICAÇÃO DE INTEGRIDADE: os quadros de votação (intervalo e
  // sessões) falam apenas de VOTOS; o tópico "Presença por sessão" é a única
  // seção de presenças. Guarda contra regressão das linhas "Registram-se
  // ainda…"/"Registram-se nesta sessão…" (v0.0.439 e antes). Silenciosa quando
  // tudo certo — o teste de dedupe cobre os casos 5/7/9.
  if (blocoIntervalo.includes('presença(s)') || blocoSessaoEncerramento.includes('presença(s)')) {
    console.error(
      '[Koinon] narrativaAtaSessoes: linha de presença dentro de quadro de votação — regra v0.0.440 violada',
    )
  }

  // ── Fatia 2b (MODO ENCERRAMENTO): FECHAMENTO REGISTRAL ──
  // Cláusula final de encerramento da assembleia (encerramentoAta.ts) — entra
  // DEPOIS da narrativa de votos e presenças e ANTES do local/data e das
  // assinaturas (que continuam imediatamente antes das assinaturas). O modo
  // padrão (continuação) NÃO gera fechamento registral aqui.
  //
  // Total de votos VÁLIDOS do período = cédulas eletrônicas VÁLIDAS do
  // intervalo (dedupe por unidade, regra das sessões) + lançamentos físicos da
  // mesa registrados DENTRO do período da coleta (caso real: +1 recomposição
  // da unidade 301 → 18 + 1 = 19). Cédulas/anulações NARRADAS vêm da mesma
  // lista de cédulas do período, mapeadas por unidade.
  let totalVotosValidosPeriodo = totalVotosIntervalo
  let anulacoesPeriodo: AnulacaoIntervalo[] = []
  if (dados?.modoEncerramento) {
    // v0.0.441 — RÓTULO REAL DA UNIDADE nas anulações narradas: unidade_hash
    // guarda o id interno da collection unidades (UNIDADE_<id14>), nunca o
    // número do apartamento. Resolvedor por id/hash → campo `identificador`
    // de unidades (fonte única: a MESMA tabela que a mesa usa), com cache em
    // módulo (um fetch por sessão de página, idempotente). Falha de rede,
    // 404 ou id sem cadastro → rótulo vazio (o fechamento registral OMITE o
    // rótulo — nunca imprime "unidade 0" nem o id interno).
    const resolverRotuloUnidade = async (
      unidadeHash: string,
      cache: Map<string, string>,
    ): Promise<string> => {
      const chave = (unidadeHash || '').trim()
      if (!chave) return ''
      if (cache.has(chave)) return cache.get(chave) as string
      // Aceita o id cru E o prefixo "UNIDADE_<id>" (formato gravado na urna).
      const idCandidato = chave.replace(/^UNIDADE_/i, '')
      let rotulo = ''
      try {
        const u: UnidadeRecord | null = await api.getUnidade(idCandidato)
        rotulo = (u?.identificador || '').trim()
      } catch {
        rotulo = ''
      }
      cache.set(chave, rotulo)
      return rotulo
    }

    // Fatia corrente: o total de votos VÁLIDOS do período JÁ é a soma das
    // categorias certas (cédulas eletrônicas válidas dedupadas + lançamentos
    // físicos do período), derivada acima em totalVotosIntervalo. Não há mais
    // segunda passada sobre os lançamentos: a antiga adição "+1" (sem saber de
    // qual item) dobrava risco de divergência com o bloco do intervalo e com a
    // apuração consolidada — a única fonte do total do período é a contagem
    // do bloco, a MESMA que alimenta a apuração final consolidada.
    const dIniEnc = paraData(dados.intervaloInicioIso)
    const iniTs = dIniEnc?.getTime()
    const dFim = paraDataPrazo(dados.prazoFimVotacaoEletronica)
    const fimTs = dFim?.getTime()
    const noPeriodoFech =
      iniTs !== undefined
        ? (ts?: number | null): boolean =>
            ts !== undefined && ts !== null && ts > iniTs && (fimTs === undefined || ts <= fimTs)
        : undefined

    // Anulações narradas: cédulas do período com anulada=true, no formato
    // derivado dos dados (RÓTULO REAL da unidade via collection unidades —
    // campo identificador, ex. "301"/"1103"; recibo, data e justificativa).
    // Montagem assíncrona só quando há cédulas anuladas no período (a
    // continuação, modo padrão, não entra aqui).
    const cedulasAnuladasPeriodo = noPeriodoFech
      ? cedulas.filter((c) => c.anulada && noPeriodoFech(paraData(tsCedula(c))?.getTime()))
      : []
    if (cedulasAnuladasPeriodo.length === 0) {
      anulacoesPeriodo = []
    } else {
      const cacheUnidades = new Map<string, string>()
      anulacoesPeriodo = await Promise.all(
        cedulasAnuladasPeriodo.map(async (c) => {
          const unidadeRotulo = await resolverRotuloUnidade(c.unidade_hash || '', cacheUnidades)
          const dAnul = paraData(c.anulada_em || c.updated || tsCedula(c))
          const just = (c.anulada_justificativa || '').trim()
          const alteracaoVoto =
            /^voto alterado/i.test(just) || (c.anulada_por || '').startsWith('Votante:')
          return {
            unidade: unidadeRotulo,
            recibo: c.recibo_codigo || undefined,
            dataExtenso: dAnul ? fmtDataExtenso(dAnul) : undefined,
            descricao: alteracaoVoto
              ? 'anulada por alteração de voto pelo próprio condômino, com nova cédula válida registrada em seguida'
              : just
                ? `cédula anulada pela mesa diretora — ${just}`
                : 'cédula anulada pela mesa diretora',
          }
        }),
      )
    }
  }

  const fechamentoRegistral = dados?.modoEncerramento
    ? montarFechamentoRegistralEncerramento(
        dados.encerramentoAssembleiaIso,
        totalVotosValidosPeriodo,
        anulacoesPeriodo,
      )
    : ''

  // ── Fatia 3 (MODO ENCERRAMENTO): APURAÇÃO FINAL CONSOLIDADA ──
  // Para cada item deliberativo da pauta, o total SOMANDO TODAS as fontes —
  // votos presenciais das sessões (físico da mesa + cédulas da urna nas
  // janelas de sessão) + votos da urna no intervalo da coleta. Reusa os
  // MESMOS buckets/contagens da narrativa (nada recalculado por fora) e a
  // MESMA remapContagens do dedupe (caso real: os 17 favoráveis da Sessão 1
  // chegam no id do item da ORIGEM — k16ps8p31gqj8s0 — e remapeiam para o
  // item mantido pela ordem). O HASH DA URNA fecha o bloco (dados.hashUrna).
  // ── MODO ENCERRAMENTO — POSIÇÃO DO BLOCO DO INTERVALO ──
  // Ordem cronológica no documento: Sessões deliberativas (S1 → S2) → bloco
  // "Do intervalo e da coleta eletrônica" → Sessão de encerramento (S3). O
  // bloco sai do TOPO da narrativa (onde era renderizado até v0.0.432) e passa
  // a ficar ENTRE as sessões deliberativas e a sessão de encerramento: a Sessão
  // 2 (16/11) suspendeu os trabalhos e o intervalo narrado começa ali; a
  // Sessão 3 (15/12) encerrou a coleta. A posição é fixada na concatenação
  // final (secoesVotos → blocoIntervalo → blocoSessaoEncerramento).

  const apuracaoFinal = dados?.modoEncerramento
    ? montarApuracaoFinalConsolidada({
        hashUrna: dados.hashUrna,
        itens: itensDeliberativosFinais
          .slice()
          .sort((a, b) => (a.ordem ?? 0) - (b.ordem ?? 0))
          .map((it) => {
            type CampoContagem =
              | 'cedulas'
              | 'favoraveis'
              | 'contrarios'
              | 'abstencoes'
              | 'nulos'
              | 'brancos'
              | 'fisicoFav'
              | 'fisicoCont'
              | 'fisicoAbs'
            const somaRemap = (itemId: string, campo: CampoContagem): number => {
              let soma = 0
              buckets.forEach((b) => {
                if (b.tipo !== 'sessao') return
                const c = b.contagens.get(itemId)
                soma += c ? c[campo] : 0
                remapContagens.forEach((destino, origem) => {
                  if (destino !== itemId) return
                  const cO = b.contagens.get(origem)
                  // Contagem do descartado: quando não remapeada para o
                  // mantido no bucket, soma aqui (uma única vez).
                  if (cO && !b.contagens.get(destino)) soma += cO[campo]
                })
              })
              return soma
            }
            const origensItem = [...remapContagens.entries()]
              .filter(([, destino]) => destino === it.id)
              .map(([origem]) => origem)
            const contDo = (
              b: Bucket,
              campo: 'favoraveis' | 'contrarios' | 'abstencoes' | 'fisicoFav',
            ): number => {
              const atual = b.contagens.get(it.id)
              let soma = atual ? atual[campo] : 0
              for (const o of origensItem) {
                const cO = b.contagens.get(o)
                if (cO && !atual) soma += cO[campo]
              }
              return soma
            }
            // Urna nas SESSÕES deliberativas: soma dos buckets de sessão
            // (bucket de intervalo/fora não conta — o intervalo tem entrada
            // própria; 'fora' é raro e citado pela narrativa por sessão).
            const urnaSessao = {
              favoraveis: somaRemap(it.id, 'favoraveis'),
              contrarios: somaRemap(it.id, 'contrarios'),
              abstencoes: somaRemap(it.id, 'abstencoes'),
              nulos: somaRemap(it.id, 'nulos'),
              brancos: somaRemap(it.id, 'brancos'),
            }
            // Físico por sessão: mesma contagem, campos fisico*.
            const fisico = {
              favoraveis: somaRemap(it.id, 'fisicoFav'),
              contrarios: somaRemap(it.id, 'fisicoCont'),
              abstencoes: somaRemap(it.id, 'fisicoAbs'),
            }
            // Sessões deliberativas com favoráveis > 0 (números para a
            // declaração de aprovação por maioria simples) — URNA + FÍSICO
            // (a aprovação do Item 2 do caso real foi lançamento físico da S1).
            const sessoesComFavoraveis: number[] = []
            bucketsOrdenados.forEach((b) => {
              if (b.tipo !== 'sessao') return
              if (contDo(b, 'favoraveis') > 0 || contDo(b, 'fisicoFav') > 0) {
                const s = todasOrdenadas.find((x) => `sessao:${x.id}` === b.chave)
                if (s?.numero !== undefined) sessoesComFavoraveis.push(s.numero)
              }
            })
            // Intervalo: contagem POR ITEM do bloco dedicado do encerramento
            // (mesma dedupe/validação de fatia 2a) — null quando não há. Os
            // lançamentos físicos do PERÍODO já estão DENTRO dessa contagem
            // (categoria fisico* adicionada em fatia corrente): o desglose do
            // item consolida os 19 do caso real (18 urna + 1 físico).
            const contIntervaloMap = contagensIntervaloEnc
            const cInt = contIntervaloMap
              ? contIntervaloMap.get(it.id) || contIntervaloMap.get(origensItem[0] || '')
              : undefined
            const intervalo = {
              favoraveis: (cInt?.favoraveis || 0) + (cInt?.fisicoFav || 0),
              contrarios: (cInt?.contrarios || 0) + (cInt?.fisicoCont || 0),
              abstencoes: (cInt?.abstencoes || 0) + (cInt?.fisicoAbs || 0),
              nulos: cInt?.nulos || 0,
              brancos: cInt?.brancos || 0,
            }
            return {
              id: it.id,
              ordem: it.ordem,
              titulo: it.titulo,
              quorum: it.quorum_aplicavel,
              urnaSessao,
              fisico,
              intervalo,
              sessoesComFavoraveis,
            }
          }),
      })
    : ''

  return (
    `<h3>Votações e presenças por sessão — assembleia em sessão permanente (art. 1.353 do Código Civil)</h3>` +
    secoesVotos +
    blocoIntervalo +
    blocoSessaoEncerramento +
    `<h4>Presença por sessão</h4><ul>${[...linhasPresenca, linhaPresencaEncerramento].filter(Boolean).join('')}</ul>` +
    rodapePresenca +
    apuracaoFinal +
    fechamentoRegistral
  )
}

/** Rótulo do item de pauta, sem antepor "Item N" quando o título já traz. */
const rotuloItem = (it: ItemPautaNarravel): string => {
  const ordem = it?.ordem !== undefined ? `${it.ordem}` : ''
  const titulo = (it?.titulo || '').trim().replace(PONTUACAO_FINAL_RE, '')
  if (titulo && PREFIXO_ITEM_RE.test(titulo)) return titulo
  return `Item ${ordem}${titulo ? ` — ${titulo}` : ''}`.trim()
}
