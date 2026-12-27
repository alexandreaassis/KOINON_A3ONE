/**
 * Testes do dedupe de itens e da narrativa por sessão da ata (v0.0.412+),
 * executados via `npx tsx scripts/run-test.ts <arquivo>` (sem Vitest no
 * template), mesmo padrão de src/lib/pdf/__tests__/quadroAssinaturaEdital.test.ts.
 *
 * Caso real orvq60ibgkilkbq (continuação da AGE do Lago Azul): a página junta a
 * pauta da deliberação atual com a da origem (xdsbv7ge3f97wc8) — a ORIGEM traz
 * "Item 1 - Aprovação nova Convenção do Condomínio" e a atual traz "Revisão e
 * Modernização do Texto da Convenção Condominial" para o MESMO item lógico. O
 * dedupe antigo casava por ordem+título CRU e mantinha os dois itens (o extra
 * aparecia com rótulo "Item 1º —").
 *
 * Bug corrigido nesta rodada (v0.0.416): o item "Item 2 - Manutenção emergencial"
 * (k16ps8p31gqj8s0) só existe na ORIGEM (ordem 2, quórum maioria simples) e a
 * continuação tem um item de ordem 2 com título diverso — o dedupe por ordem
 * descartava o item da origem JUNTO com sua contagem (17 favoráveis da Sessão 1,
 * lançamentos físicos ld307i579tt3zop e 78lfb1o06x1xxwm), e a linha do Item 2 na
 * Sessão 1 aparecia SEM votos.
 */
import {
  montarNarrativaSessoes,
  type DadosNarrativaSessoes,
  type LancamentoFisicoNarravel,
} from '@/lib/narrativaAtaSessoes'
import type { CedulaRecord } from '@/lib/api'

let falhas = 0
function verificar(nome: string, condicao: boolean, detalhe?: unknown) {
  if (condicao) {
    console.log(`  ✓ ${nome}`)
  } else {
    falhas++
    console.error(`  ✗ ${nome}`, detalhe !== undefined ? detalhe : '')
  }
}

const SESSAO1 = 'se1'
const SESSAO2 = 'se2'
const SESSAO3 = 'se3'

const ITEM_ATUAL_1 = '8mh0jqprkq5i9ds' // continuação: "Revisão e Modernização..."
const ITEM_ORIGEM_1 = '1xvdm1r281v2eho' // origem: "Item 1 - Aprovação nova Convenção..."
const ITEM_ORIGEM_2 = 'k16ps8p31gqj8s0' // origem: "Item 2 - Manutenção emergencial"
const ITEM_ATUAL_2 = 'item2continuacao' // continuação: item de ordem 2 (pauta parcial)

const ITENS = [
  {
    id: ITEM_ORIGEM_1,
    ordem: 1,
    titulo: 'Item 1 - Aprovação nova Convenção do Condomínio',
    informativo: false,
    quorum_aplicavel: '2/3 dos proprietários',
  },
  {
    id: ITEM_ATUAL_1,
    ordem: 1,
    titulo: 'Revisão e Modernização do Texto da Convenção Condominial;',
    informativo: false,
    quorum_aplicavel: '2/3 dos proprietários',
  },
  {
    id: ITEM_ORIGEM_2,
    ordem: 2,
    titulo: 'Item 2 - Manutenção emergencial',
    informativo: false,
    quorum_aplicavel: 'Maioria simples dos presentes',
  },
  // Pauta PARCIAL da continuação: item de ordem 2 com título diverso — é o caso
  // real (nenhuma cédula/lançamento da continuação aponta para ele).
  {
    id: ITEM_ATUAL_2,
    ordem: 2,
    titulo: 'Substituição de elevadores',
    informativo: false,
    quorum_aplicavel: '2/3 dos proprietários',
  },
]

const SESSOES = [
  {
    id: SESSAO1,
    numero: 1,
    titulo: 'Sessão 1',
    abertura_em: '2026-10-16T22:00:00.000Z',
    status: 'encerrada',
  },
  {
    id: SESSAO2,
    numero: 2,
    titulo: 'Sessão 2',
    abertura_em: '2026-11-16T22:00:00.000Z',
    status: 'encerrada',
  },
  {
    id: SESSAO3,
    numero: 3,
    titulo: 'Sessão 3',
    abertura_em: '2026-12-15T22:00:00.000Z',
    status: 'aberta',
  },
]

// Cédulas do item 1 (17 por sessão na S1; na S2 a votação não ocorreu — os votos
// do intervalo 15/12 ficam fora do escopo da ata padrão). Os votos chegam
// divididos entre o id do item da deliberação ATUAL e o id do item da ORIGEM —
// o remapeamento precisa unificar ambos no item mantido.
const cedulas: CedulaRecord[] = []
for (const itemId of [ITEM_ATUAL_1, ITEM_ORIGEM_1]) {
  for (const sessao of [SESSAO1, SESSAO2]) {
    for (let i = 0; i < 8; i++) {
      cedulas.push({
        id: `c-${itemId}-${sessao}-${i}`,
        deliberacao: 'orvq60ibgkilkbq',
        item: itemId,
        unidade_hash: `u-${itemId}-${sessao}-${i}`,
        sessao,
        opcao: 'favoravel',
        origem: 'sessao',
        anulada: false,
        timestamp: sessao === SESSAO1 ? '2026-10-16T22:30:00.000Z' : '2026-11-16T22:30:00.000Z',
        hash_anterior: '',
        hash_cedula: '',
        recibo_codigo: '',
      } as CedulaRecord)
    }
  }
}
// a 17ª cédula de cada id de item na S1; na S2, votos do intervalo 15/12 (fora do escopo).
for (const itemId of [ITEM_ATUAL_1, ITEM_ORIGEM_1]) {
  cedulas.push({
    id: `c-s1-17-${itemId}`,
    deliberacao: 'orvq60ibgkilkbq',
    item: itemId,
    unidade_hash: `u-s1-17-${itemId}`,
    sessao: SESSAO1,
    opcao: 'favoravel',
    origem: 'sessao',
    anulada: false,
    timestamp: '2026-10-16T22:40:00.000Z',
    hash_anterior: '',
    hash_cedula: '',
    recibo_codigo: '',
  } as CedulaRecord)
  cedulas.push({
    id: `c-iv-${itemId}`,
    deliberacao: 'orvq60ibgkilkbq',
    item: itemId,
    unidade_hash: `u-iv-${itemId}`,
    sessao: '',
    opcao: 'favoravel',
    origem: 'intervalo',
    intervalo_entre: 'entre a sessão de 16/11/2026 e a sessão de 15/12/2026',
    anulada: false,
    timestamp: '2026-12-01T20:00:00.000Z',
    hash_anterior: '',
    hash_cedula: '',
    recibo_codigo: '',
  } as CedulaRecord)
}

const dados: DadosNarrativaSessoes = {
  sessoes: SESSOES as DadosNarrativaSessoes['sessoes'],
  cedulas,
  presencas: [],
  itens: ITENS as DadosNarrativaSessoes['itens'],
  lancamentos: [],
  // Lançamentos físicos da ORIGEM (caso real: 17 favoráveis do item de ordem 1
  // e 17 favoráveis do item de ordem 2 — "Manutenção emergencial", item k16ps8p31gqj8s0
  // que só existe na origem). Passam pela página via lancamentosOrigem.
  lancamentosOrigem: {
    sessaoId: SESSAO1,
    lancamentos: [
      {
        item: ITEM_ORIGEM_1,
        favoraveis: 17,
        contrarios: 0,
        abstencoes: 0,
        created: '2026-12-05T02:36:26.700Z',
      },
      {
        item: ITEM_ORIGEM_2,
        favoraveis: 17,
        contrarios: 0,
        abstencoes: 0,
        created: '2026-12-05T02:36:26.704Z',
      },
    ] as LancamentoFisicoNarravel[],
  },
  prazoFimVotacaoEletronica: '15/12/2026 às 20h00',
  // Ata padrão (continuação): Sessões 1 e 2, até 16/11/2026.
  sessoesIncluidas: [SESSAO1, SESSAO2],
  ateDataIso: '2026-11-16T23:59:59Z',
}

const html = montarNarrativaSessoes(dados)

// 1. Dedupe: o item 1 aparece UMA vez por sessão, com o rótulo da deliberação ATUAL.
const ocorrenciasItem1 = (html.match(/Item 1 — Revisão e Modernização/g) || []).length
verificar(
  'Item 1 renderizado UMA vez por sessão (dedupe por ordem; sem o extra da origem)',
  ocorrenciasItem1 === 2, // S1 e S2
  { ocorrenciasItem1, html },
)
verificar('Sem rótulo espúrio "Item 1º —" (ordinal removido)', !html.includes('Item 1º'))
verificar(
  'Sem o título duplicado da origem "Aprovação nova Convenção"',
  !html.includes('Aprovação nova Convenção'),
)
verificar('Sem o título da origem com prefixo cru', !html.includes('Item 1 - Aprovação nova'))

// 2. Sessão 1: 17 favoráveis em CADA item — o remapeamento herdando a contagem do
// item descartado (mesma ordem) quando o item mantido não tem contagem.
const s1 = html.slice(html.indexOf('Sessão 1'), html.indexOf('Sessão 2'))
const m1 = s1.match(/Item 1 — Revisão[^<]*<\/strong>[^<]*<[^>]*>[^0-9]*(\d+) favorável/)
verificar('Sessão 1: Item 1 com 17 favoráveis (votos de origem remapeados)', m1?.[1] === '17', {
  m1: m1?.[0],
})
const m2 = s1.match(/Item 2 — Manutenção[^<]*<\/strong>[^<]*<[^>]*>[^0-9]*(\d+) favorável/)
verificar(
  'Sessão 1: Item 2 com 17 favoráveis (contagem herdada do item da origem)',
  m2?.[1] === '17',
  { m2: m2?.[0] },
)
verificar(
  'Sessão 1: Item 2 com a declaração de maioria simples',
  s1.includes('Item 2 aprovado nesta sessão por maioria simples.'),
)
verificar(
  'Sessão 1: votos do Item 2 narrados como lançamento físico da mesa',
  s1.includes('17 voto(s) presencial(is) lançado(s) pela mesa diretora'),
)
verificar(
  'Sessão 1: sem duplicação do Item 2 (um só rótulo por item)',
  (s1.match(/Item 2 — Manutenção/g) || []).length === 1,
)

// 3. Sessão 2: os DOIS itens aparecem com a frase de continuidade (os votos da
// janela da S2 não existem; os do intervalo 15/12 estão fora do escopo desta ata).
const s2 = html.slice(html.indexOf('Sessão 2'))
verificar(
  'Sessão 2: Item 1 presente com frase de continuidade',
  s2.includes('Item 1 — Revisão') && s2.includes('não houve votos registrados nesta sessão'),
  { s2: s2.slice(0, 1500) },
)
verificar(
  'Sessão 2: Item 2 presente com frase de continuidade (15/12 + coleta eletrônica)',
  s2.includes('Item 2 — Manutenção') &&
    s2.includes('não houve votos registrados nesta sessão') &&
    s2.includes('coleta eletrônica'),
)
verificar(
  'Sessão 2: frase de continuidade menciona a próxima sessão/coleta (15/12)',
  /15\/12\/2026/.test(s2),
)
// A continuação não repetiu a votação do item de ordem 2 (nenhuma cédula/lançamento
// dela aponta para ITEM_ATUAL_2): a contagem da ORIGEM é a única fonte deste item —
// e ela NÃO deve vazar para a linha do item da continuação de mesma ordem.
verificar(
  'Sem o título do item de ordem 2 da continuação (pauta parcial — dedupe por ordem)',
  !s1.includes('Substituição de elevadores') && !s2.includes('Substituição de elevadores'),
)

// 4. Sem bloco de intervalo (escopo da ata padrão termina em 16/11).
verificar('Sem bloco de intervalo entre sessões', !html.includes('Votos colhidos no intervalo'))

// 5. Sessão 3 fora do escopo (ateDataIso 16/11): nem o rótulo dela entra.
verificar('Sessão 3 fora do escopo da ata padrão', !html.includes('Sessão 3'))

if (falhas > 0) {
  console.error(`\n${falhas} verificação(ões) falharam.`)
  throw new Error(`${falhas} verificação(ões) da narrativa de sessões da ata falharam.`)
} else {
  console.log('\nTodos os testes da narrativa de sessões da ata passaram.')
}
