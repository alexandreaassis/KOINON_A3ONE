/**
 * Teste da dedupe/pauta unificada e das contagens por sessão da narrativa da ata
 * (src/lib/narrativaAtaSessoes.ts) — fixture com os DADOS REAIS do caso
 * orvq60ibgkilkbq (continuação da AGE, pauta parcial):
 *
 * - continuação orvq60ibgkilkbq: item 8mh0jqprkq5i9ds, ordem 1, título
 *   "Revisão e Modernização do Texto da Convenção Condominial;", quórum
 *   "2/3 dos proprietários", SEM contagem;
 * - abertura xdsbv7ge3f97wc8 (deliberacao_origem): 1xvdm1r281v2eho (ordem 1,
 *   "Item 1 - Aprovação nova Convenção do Condomínio", 2/3) e k16ps8p31gqj8s0
 *   (ordem 2, "Item 2 - Manutenção emergencial", maioria simples);
 * - lancamentos_fisicos da ABERTURA, modo='totais', 17 favoráveis, SEM campo
 *   sessao e SEM created que caia em janela — ld307i579tt3zop → 1xvdm1r281v2eho;
 *   78lfb1o06x1xxwm → k16ps8p31gqj8s0 (justificativa da mesa: cédulas de papel
 *   da reunião de 16/10/2026);
 * - sessões jmjtkpn6kwpyqyb (S1, 16/10) e kjoxfu5dw1q4otl (S2, 16/11).
 *
 * Reprova o cenário do bug: linha "Revisão e Modernização…" presente, ou os
 * 17 favoráveis ausentes na Sessão 1, fazem o teste falhar.
 *
 * Execução local (a plataforma não roda a suíte):
 *   npx tsx scripts/run-test.ts src/lib/__tests__/narrativaAtaSessoes.dedupe.test.ts
 */
import { api } from '@/lib/api'
import { montarNarrativaSessoes } from '../narrativaAtaSessoes'
import type {
  ItemPautaNarravel,
  LancamentoFisicoNarravel,
  DadosNarrativaSessoes,
} from '../narrativaAtaSessoes'
import type { PresencaRecord, SessaoAssembleiaRecord } from '@/lib/api'

// ── Dados reais (fixture) ────────────────────────────────────────────────────

const SESSAO_1 = 'jmjtkpn6kwpyqyb' // 16/10/2026 — abertura
const SESSAO_2 = 'kjoxfu5dw1q4otl' // 16/11/2026 — continuação da continuação

const ITEM_CONTINUACAO: ItemPautaNarravel = {
  id: '8mh0jqprkq5i9ds',
  titulo: 'Revisão e Modernização do Texto da Convenção Condominial;',
  ordem: 1,
  quorum_aplicavel: '2/3 dos proprietários',
}

const ITEM_ORIGEM_1: ItemPautaNarravel = {
  id: '1xvdm1r281v2eho',
  titulo: 'Item 1 - Aprovação nova Convenção do Condomínio',
  ordem: 1,
  quorum_aplicavel: '2/3 dos proprietários',
}

const ITEM_ORIGEM_2: ItemPautaNarravel = {
  id: 'k16ps8p31gqj8s0',
  titulo: 'Item 2 - Manutenção emergencial',
  ordem: 2,
  quorum_aplicavel: 'Maioria simples dos presentes',
}

// 17 favoráveis cada — ids reais dos registros da base; SEM campo sessao e SEM
// created em janela (a alocação cai no fallback da primeira sessão).
const lancamentoOrigem = (id: string, item: string): LancamentoFisicoNarravel => ({
  id,
  item,
  favoraveis: '17',
  contrarios: '0',
  abstencoes: '0',
  created: '2026-10-17T02:00:00.000Z', // após o encerramento da Sessão 1 (fora de janela)
})

// Sessões (16/10 e 16/11/2026) — collectionId/collectionName do schema real
// (assembleias_sessoes) para satisfazer o RecordModel do PocketBase.
const sessoes: SessaoAssembleiaRecord[] = [
  {
    id: SESSAO_1,
    collectionId: 'assembleias_sessoes',
    collectionName: 'assembleias_sessoes',
    deliberacao: 'orvq60ibgkilkbq',
    numero: 1,
    titulo: 'Sessão 1 — abertura',
    abertura_em: '2026-10-16T19:30:00.000Z',
    encerramento_em: '2026-10-16T21:30:00.000Z',
    status: 'encerrada',
  },
  {
    id: SESSAO_2,
    collectionId: 'assembleias_sessoes',
    collectionName: 'assembleias_sessoes',
    deliberacao: 'orvq60ibgkilkbq',
    numero: 2,
    titulo: 'Sessão 2 — continuação',
    abertura_em: '2026-11-16T19:30:00.000Z',
    encerramento_em: '2026-11-16T20:00:00.000Z',
    status: 'encerrada',
  },
]

// Presenças: Sessão 1 (15 presencial + 2 por procuração) e Sessão 2 (10 presencial)
const presenca = (
  id: string,
  sessao: string,
  tipo: PresencaRecord['tipo'],
  data_hora: string,
): PresencaRecord => ({
  id,
  collectionId: 'presencas',
  collectionName: 'presencas',
  deliberacao: 'orvq60ibgkilkbq',
  unidade: `unid-${id}`,
  sessao,
  tipo,
  data_hora,
})

// Id da SESSÃO DE ENCERRAMENTO nos fixtures (Sessão 3 — 15/12/2026). Declarado
// antes do uso (presencasSessao3 referencia-o na construção do array).
const SESSAO_3_ENCERRAMENTO = 'enc-sessao3'

const presencas: PresencaRecord[] = [
  ...Array.from({ length: 15 }, (_, i) =>
    presenca(`pres-s1-${i}`, SESSAO_1, 'presencial', '2026-10-16T19:40:00.000Z'),
  ),
  ...Array.from({ length: 2 }, (_, i) =>
    presenca(`pres-s1-proc-${i}`, SESSAO_1, 'procuracao', '2026-10-16T19:40:00.000Z'),
  ),
  ...Array.from({ length: 10 }, (_, i) =>
    presenca(`pres-s2-${i}`, SESSAO_2, 'presencial', '2026-11-16T19:40:00.000Z'),
  ),
]

// Presenças da SESSÃO DE ENCERRAMENTO (Sessão 3 — caso real: 2 presenciais +
// 1 por procuração, credenciamento para a Sessão 3 de 15/12/2026). Usadas nos
// casos 5/7 (modo encerramento): devem aparecer SOMENTE no tópico "Presença
// por sessão" — nunca dentro do quadro de votação da Sessão 3.
const presencasSessao3: PresencaRecord[] = [
  presenca('pres-s3-a', SESSAO_3_ENCERRAMENTO, 'presencial', '2026-12-15T22:10:00.000Z'),
  presenca('pres-s3-b', SESSAO_3_ENCERRAMENTO, 'presencial', '2026-12-15T22:12:00.000Z'),
  presenca('pres-s3-c', SESSAO_3_ENCERRAMENTO, 'procuracao', '2026-12-15T22:14:00.000Z'),
]

const base: DadosNarrativaSessoes = {
  sessoes,
  presencas,
  cedulas: [],
  // A página (AtaAssembleia.tsx) passa itens atuais + itens de origem E, com os
  // dados reais, DUPLICA os itens de origem (setItensPauta([...itens, ...origem])
  // + itensOrigemNarrativa no memo) — a lib tem de ser imune a id repetido.
  itens: [ITEM_CONTINUACAO, ITEM_ORIGEM_1, ITEM_ORIGEM_2, ITEM_ORIGEM_1, ITEM_ORIGEM_2],
  lancamentos: [],
  sessoesIncluidas: [SESSAO_1, SESSAO_2],
  ateDataIso: '2026-11-16T23:59:59Z',
  prazoFimVotacaoEletronica: '15/12/2026 às 20h00',
}

// ── Testes ───────────────────────────────────────────────────────────────────

let falhas = 0
const verificar = (nome: string, cond: boolean, detalhe?: string) => {
  if (cond) {
    console.log(`  ✓ ${nome}`)
  } else {
    falhas++
    console.error(`  ✗ ${nome}${detalhe ? ` — ${detalhe}` : ''}`)
  }
}

// Stub do api.getUnidade: o modo encerramento resolve o rótulo real da unidade
// (campo identificador da collection unidades, ex. "301"/"1103") via rede. Em
// teste, sem rede, o stub devolve pelo mapa de fixtures — e '' para id
// desconhecido (o guard do fechamento registral OMITE o rótulo; nunca
// "unidade 0" nem o id interno UNIDADE_*).
;(api as any).getUnidade = async (id: string) => {
  const mapa: Record<string, string> = {
    // ids reais da base (Lago Azul): 35uvwf7iuwx9zo0 = apto 301;
    // r5nt5c3n7abi3cw = apto 1103 (collection unidades, campo identificador).
    UNIDADE_35uvwf7iuwx9zo0: '301',
    '35uvwf7iuwx9zo0': '301',
    UNIDADE_r5nt5c3n7abi3cw: '1103',
    r5nt5c3n7abi3cw: '1103',
  }
  const numero = mapa[id]
  return numero ? { id, identificador: numero } : null
}

console.log('\nnarrativaAtaSessoes — dedupe por ORDEM + contagens da Sessão 1 (orvq60ibgkilkbq)')

// Caso 1: lançamentos de origem atribuídos à Sessão 1 (lancamentosOrigem)
{
  const html = await montarNarrativaSessoes({
    ...base,
    lancamentosOrigem: {
      sessaoId: SESSAO_1,
      lancamentos: [
        lancamentoOrigem('ld307i579tt3zop', ITEM_ORIGEM_1.id),
        lancamentoOrigem('78lfb1o06x1xxwm', ITEM_ORIGEM_2.id),
      ],
    },
  })

  console.log('\nCaso 1 — com lancamentosOrigem (Sessão 1 recebe os votos da abertura)')

  verificar(
    'linha "Revisão e Modernização" NÃO aparece em lugar nenhum',
    !html.includes('Revisão e Modernização'),
    'a linha extra do bug voltou',
  )
  verificar(
    '"Item 1 - Aprovação nova Convenção do Condomínio" aparece (uma única vez por sessão)',
    (html.match(/Aprovação nova Convenção do Condomínio/g) || []).length === 2,
    `ocorrências: ${(html.match(/Aprovação nova Convenção do Condomínio/g) || []).length}`,
  )
  verificar(
    '"Item 2 - Manutenção emergencial" aparece (uma única vez por sessão)',
    (html.match(/Manutenção emergencial/g) || []).length === 2,
    `ocorrências: ${(html.match(/Manutenção emergencial/g) || []).length}`,
  )
  verificar(
    'nenhum rótulo espúrio "Item 1º"/"Item 2º"',
    !html.includes('Item 1º') && !html.includes('Item 2º'),
  )

  // Sessão 1: 17 favoráveis em AMBOS os itens
  const blocoS1 = html.slice(0, html.indexOf('Sessão 2'))
  verificar(
    'Sessão 1 — "Item 1" com 17 favoráveis',
    /Item 1 - Aprovação nova Convenção do Condomínio:.*?17 favorável\(is\)/s.test(blocoS1),
    blocoS1.slice(0, 400),
  )
  verificar(
    'Sessão 1 — "Item 2" com 17 favoráveis',
    /Item 2 - Manutenção emergencial:.*?17 favorável\(is\)/s.test(blocoS1),
  )
  verificar(
    'Sessão 1 — Item 2 traz declaração de maioria simples',
    blocoS1.includes('Item 2 aprovado nesta sessão por maioria simples.'),
  )
  verificar(
    'Sessão 1 — Item 1 (2/3) NÃO traz declaração automática',
    !blocoS1.includes('Item 1 aprovado nesta sessão'),
  )

  // Sessão 2: Item 1 (2/3 — não maioria simples) mantém a frase de continuidade;
  // Item 2 (maioria simples, com 17 favoráveis na Sessão 1) recebe a linha
  // DINÂMICA de aprovação em sessão anterior.
  const blocoS2 = html.slice(html.indexOf('Sessão 2'), html.indexOf('Presença por sessão'))
  verificar(
    'Sessão 2 — Item 1 (2/3) com frase de continuidade (sessão de 15/12 + coleta)',
    blocoS2.includes(
      'não houve votos registrados nesta sessão; a assembleia foi suspensa e prosseguirá na sessão de 15 de dezembro de 2026, com coleta eletrônica até 15 de dezembro de 2026.',
    ),
    blocoS2.slice(0, 400),
  )
  verificar(
    'Sessão 2 — Item 2 mostra "Aprovado na sessão anterior por maioria simples."',
    blocoS2.includes('Aprovado na sessão anterior por maioria simples.'),
    blocoS2.slice(0, 400),
  )
  verificar(
    'Sessão 2 — Item 2 NÃO traz a frase "não houve votos"',
    !/Manutenção emergencial:[^<]*não houve votos/.test(blocoS2),
  )

  verificar('nenhum bloco de intervalo', !html.includes('Votos colhidos no intervalo'))
  verificar(
    'rodapé de presenças fora das sessões (N=0) omitido',
    !html.includes('Registros de presença fora das sessões'),
  )
}

// Caso 2: sem lancamentosOrigem — os 17 favoráveis NÃO existem; pauta unificada
// continua correta (dedupe independe da contagem quando ninguém tem votos).
{
  const html = await montarNarrativaSessoes({ ...base })

  console.log('\nCaso 2 — sem lancamentosOrigem (nenhum item com contagem)')

  verificar(
    'linha "Revisão e Modernização" NÃO aparece mesmo sem contagem',
    !html.includes('Revisão e Modernização'),
  )
  verificar(
    'pauta unificada: "Item 1 - Aprovação nova Convenção" e "Item 2 - Manutenção emergencial" nas duas sessões',
    (html.match(/Aprovação nova Convenção do Condomínio/g) || []).length === 2 &&
      (html.match(/Manutenção emergencial/g) || []).length === 2,
  )
  verificar(
    'frases de continuidade nas 4 linhas (2 itens × 2 sessões)',
    (html.match(/não houve votos registrados nesta sessão; a assembleia foi suspensa/g) || [])
      .length === 4,
  )
}

// Caso 2b: item aprovado em SESSÃO ANTERIOR → a sessão seguinte mostra a linha
// "Aprovado na sessão anterior por maioria simples." (regra dinâmica); item SEM
// aprovação anterior (quórum 2/3) continua com a frase de continuidade.
{
  const html = await montarNarrativaSessoes({
    ...base,
    lancamentosOrigem: {
      sessaoId: SESSAO_1,
      lancamentos: [
        lancamentoOrigem('ld307i579tt3zop', ITEM_ORIGEM_1.id),
        lancamentoOrigem('78lfb1o06x1xxwm', ITEM_ORIGEM_2.id),
      ],
    },
  })

  console.log('\nCaso 2b — aprovação em sessão anterior (dinâmica)')

  const blocoS2 = html.slice(html.indexOf('Sessão 2'), html.indexOf('Presença por sessão'))
  verificar(
    'aprovado antes: Sessão 2 — Item 2 mostra "Aprovado na sessão anterior por maioria simples."',
    blocoS2.includes(
      'Item 2 - Manutenção emergencial:</strong> <strong>Aprovado na sessão anterior por maioria simples.</strong>',
    ),
    blocoS2.slice(0, 500),
  )
  verificar(
    'não aprovado antes (2/3): Sessão 2 — Item 1 mantém frase de continuidade',
    /Aprovação nova Convenção do Condomínio:[^<]*não houve votos registrados nesta sessão; a assembleia foi suspensa/.test(
      blocoS2,
    ),
  )
  verificar(
    'Sessão 1 permanece com "Item 2 aprovado nesta sessão por maioria simples."',
    html
      .slice(0, html.indexOf('Sessão 2'))
      .includes('Item 2 aprovado nesta sessão por maioria simples.'),
  )
}

// Caso 2c: item de maioria simples SEM favoráveis em sessão anterior (votos só
// contrários/abstenções, ou nenhuma contagem) → frase de continuidade, NUNCA a
// linha de aprovação anterior.
{
  const html = await montarNarrativaSessoes({
    ...base,
    lancamentosOrigem: {
      sessaoId: SESSAO_1,
      // 17 CONTRÁRIOS: contagem existe, mas sem favoráveis → não aprovado.
      lancamentos: [
        {
          ...lancamentoOrigem('78lfb1o06x1xxwm', ITEM_ORIGEM_2.id),
          favoraveis: '0',
          contrarios: '17',
        },
      ],
    },
  })

  console.log('\nCaso 2c — sem favoráveis antes → continuidade (nunca aprovação retroativa)')

  const blocoS2 = html.slice(html.indexOf('Sessão 2'), html.indexOf('Presença por sessão'))
  verificar(
    'sem favoráveis antes: Sessão 2 — Item 2 mantém frase de continuidade',
    /Manutenção emergencial:[^<]*não houve votos registrados nesta sessão; a assembleia foi suspensa/.test(
      blocoS2,
    ),
    blocoS2.slice(0, 500),
  )
  verificar(
    'sem favoráveis antes: NENHUMA linha "Aprovado na sessão anterior"',
    !blocoS2.includes('Aprovado na sessão anterior'),
  )
}

// Caso 3: self-remap dobrando contagem — o item da origem passado 2x (a página
// faz isso) não pode receber a contagem duas vezes.
{
  const html1 = await montarNarrativaSessoes({
    ...base,
    lancamentosOrigem: {
      sessaoId: SESSAO_1,
      lancamentos: [lancamentoOrigem('ld307i579tt3zop', ITEM_ORIGEM_1.id)],
    },
  })

  console.log('\nCaso 3 — imunidade a id duplicado (contagem não dobra)')

  verificar(
    '"17 favorável(is)" aparece exatamente 1 vez na Sessão 1',
    (html1.match(/17 favorável\(is\)/g) || []).length === 1,
    `ocorrências: ${(html1.match(/17 favorável\(is\)/g) || []).length}`,
  )
}

// Caso 4: lançamentos SEM sessao e fora de janela (sem lancamentosOrigem) —
// o fallback da lib aloca na PRIMEIRA sessão do escopo (nunca descartar voto).
{
  const html = await montarNarrativaSessoes({
    ...base,
    lancamentos: [
      lancamentoOrigem('ld307i579tt3zop', ITEM_ORIGEM_1.id),
      lancamentoOrigem('78lfb1o06x1xxwm', ITEM_ORIGEM_2.id),
    ],
  })

  console.log('\nCaso 4 — lançamento sem sessao/fora de janela → primeira sessão do escopo')

  const blocoS1 = html.slice(0, html.indexOf('Sessão 2'))
  verificar(
    'fallback: Sessão 1 — "Item 1" com 17 favoráveis',
    /Item 1 - Aprovação nova Convenção do Condomínio:.*?17 favorável\(is\)/s.test(blocoS1),
    blocoS1.slice(0, 400),
  )
  verificar(
    'fallback: Sessão 1 — "Item 2" com 17 favoráveis',
    /Item 2 - Manutenção emergencial:.*?17 favorável\(is\)/s.test(blocoS1),
  )
  verificar(
    'fallback: nenhum bloco de intervalo criado',
    !html.includes('Votos colhidos no intervalo'),
  )
  verificar(
    'fallback: nada no bucket "fora do período"',
    !html.includes('fora do período das sessões'),
  )
}

// Caso 5 — MODO ENCERRAMENTO (fatia 2b): Sessão 3 de 15/12/2026 SEM votação
// presencial, fechamento registral com a hora no fuso de Brasília e NENHUMA
// frase de continuidade ("prosseguirá" não pode aparecer — é a última ata).
{
  const SESSAO_3 = SESSAO_3_ENCERRAMENTO
  const sessoesEnc: SessaoAssembleiaRecord[] = [
    ...sessoes,
    {
      id: SESSAO_3, // Sessão 3 — encerramento (constante única em todo o arquivo)
      collectionId: 'assembleias_sessoes',
      collectionName: 'assembleias_sessoes',
      deliberacao: 'orvq60ibgkilkbq',
      numero: 3,
      titulo: 'Sessão 3 — encerramento',
      abertura_em: '2026-12-15T22:00:00.000Z', // 20h de Brasília
      encerramento_em: '2026-12-15T22:30:00.000Z',
      status: 'encerrada',
    },
  ]
  // 18 cédulas da urna no intervalo (início da coleta 16/10 → 15/12, 20h BRT),
  // todas válidas. Presenças da Sessão 1 (base) têm data_hora 16/10/2026 —
  // dentro do novo período; a narrativa as conta nas SESSÕES (não no intervalo),
  // então os totais do caso permanecem os mesmos.
  const cedulasIntervalo: DadosNarrativaSessoes['cedulas'] = Array.from({ length: 18 }, (_, i) => ({
    id: `ced-iv-${i}`,
    collectionId: 'cedulas',
    collectionName: 'cedulas',
    deliberacao: 'orvq60ibgkilkbq',
    item: ITEM_ORIGEM_1.id,
    unidade_hash: `unh-${i}`,
    opcao: 'favoravel',
    timestamp: `2026-11-25T${String(10 + (i % 9)).padStart(2, '0')}:${String(i % 60).padStart(2, '0')}:00.000Z`,
    hash_anterior: '',
    hash_cedula: '',
    recibo_codigo: `rc-${i}`,
  }))
  const html = await montarNarrativaSessoes({
    ...base,
    presencas: [...presencas, ...presencasSessao3],
    sessoes: sessoesEnc,
    cedulas: cedulasIntervalo,
    lancamentosOrigem: {
      sessaoId: SESSAO_1,
      lancamentos: [
        lancamentoOrigem('ld307i579tt3zop', ITEM_ORIGEM_1.id),
        lancamentoOrigem('78lfb1o06x1xxwm', ITEM_ORIGEM_2.id),
      ],
    },
    modoEncerramento: true,
    sessaoEncerramentoId: SESSAO_3,
    encerramentoAssembleiaIso: '2026-12-15T22:00:00Z', // = 15/12/2026 20h00 BRT
    intervaloInicioIso: '2026-10-16T22:30:00Z',
  })

  console.log('\nCaso 5 — modo ENCERRAMENTO: fechamento registral + sem continuidade')

  verificar(
    'fechamento registral presente (h4 "Do encerramento da assembleia")',
    html.includes('Do encerramento da assembleia e da homologação do resultado'),
  )
  verificar(
    'coleta encerrada às 20h00, horário de Brasília (fuso America/Sao_Paulo)',
    html.includes('às 20h00, horário de Brasília') && html.includes('15 de dezembro de 2026'),
    html.match(/A coleta eletrônica[^<]*/)?.[0],
  )
  verificar(
    'sessão de encerramento sem votação presencial',
    html.includes('não teve votação presencial'),
  )
  verificar(
    'votos do intervalo todos válidos, sem anulação',
    /todos válidos, dentro do prazo, sem qualquer anulação/.test(html),
  )
  verificar(
    'bloco de intervalo presente no modo encerramento (18 votos)',
    html.includes('Do intervalo e da coleta eletrônica') && html.includes('18 voto(s)'),
  )
  verificar('bloco "Sessão de encerramento" presente', html.includes('Sessão de encerramento'))
  verificar(
    'fechamento vem DEPOIS do rodapé de presenças',
    html.indexOf('Do encerramento da assembleia') > html.indexOf('Presença por sessão'),
  )
  verificar(
    'quadro do intervalo SEM linha de presenças ("Registram-se ainda")',
    !html.includes('Registram-se ainda'),
  )
  verificar(
    'quadro da Sessão de encerramento SEM linha de presenças ("Registram-se nesta sessão")',
    !html.includes('Registram-se nesta sessão'),
  )
  verificar(
    'presenças só no tópico "Presença por sessão" (Sessão 3 com 3 presenças lá)',
    /Sessão 3 — encerramento \([^)]*\)<\/strong>: 3 presença\(s\), sendo 2 presencial\(is\) e 1 por procuração/.test(
      html,
    ),
    html.slice(html.indexOf('Presença por sessão'), html.indexOf('Presença por sessão') + 600),
  )
  verificar(
    'nenhuma linha de presença fora do tópico "Presença por sessão" (nenhuma antes dele, exceto o tópico)',
    (() => {
      const presencaPorSessao = html.indexOf('Presença por sessão')
      const antes = html.slice(0, presencaPorSessao)
      return !/presença\(s\), sendo/.test(antes)
    })(),
    html.match(/[^<]*presença\(s\), sendo[^<]*/)?.[0],
  )
  verificar(
    'cabeçalho do intervalo — período começa na INSTALAÇÃO (16 de outubro de 2026)',
    html.includes(
      'Do intervalo e da coleta eletrônica (16 de outubro de 2026 a 15 de dezembro de 2026)',
    ),
  )
  verificar(
    'cabeçalho do intervalo — NÃO citam mais a data da Sessão 2 (16 de novembro)',
    !html.includes('Do intervalo e da coleta eletrônica (16 de novembro'),
  )
  verificar(
    'fechamento vem ANTES do local/data (nada entre eles e as assinaturas)',
    html.indexOf('Do encerramento da assembleia') < html.lastIndexOf('Nada mais havendo'),
  )
}

// Caso 6 — MODO CONTINUAÇÃO (padrão) NÃO muda: sem fechamento registral e sem
// bloco de intervalo; Sessões 1 e 2 exatamente como estavam.
{
  const html = await montarNarrativaSessoes({
    ...base,
    lancamentosOrigem: {
      sessaoId: SESSAO_1,
      lancamentos: [
        lancamentoOrigem('ld307i579tt3zop', ITEM_ORIGEM_1.id),
        lancamentoOrigem('78lfb1o06x1xxwm', ITEM_ORIGEM_2.id),
      ],
    },
  })

  console.log('\nCaso 6 — modo CONTINUAÇÃO intacto (sem fechamento, sem intervalo)')

  verificar(
    'sem fechamento registral (h4 ausente)',
    !html.includes('Do encerramento da assembleia e da homologação do resultado'),
  )
  verificar('sem bloco de intervalo', !html.includes('Do intervalo e da coleta eletrônica'))
  verificar(
    'frase de continuidade PRESERVADA na Sessão 2 (Item 1, 2/3)',
    html.includes('a assembleia foi suspensa e prosseguirá na sessão de 15 de dezembro de 2026'),
  )
  verificar(
    'Sessões 1 e 2 presentes',
    html.includes('Sessão 1') && html.includes('Sessão 2') && !html.includes('Sessão 3'),
  )
}

// Caso 7 — FATIA 3 (APURAÇÃO FINAL CONSOLIDADA, modo encerramento): mesmo
// cenário do Caso 5 (17 favoráveis físicos na Sessão 1 + 18 votos da urna no
// intervalo, todos no Item 1) + hash da urna. Regras:
//   - Item 1: 17 (físico S1) + 18 (intervalo) = 35 votos no total, com o
//     quórum 2/3 narrado e SEM declaração automática de aprovação;
//   - Item 2: nenhum voto em nenhuma fonte — a narrativa por sessão já o
//     declara aprovado na S1 (maioria simples); na consolidação ele NÃO recebe
//     declaração (favoráveis = 0), mantendo os totais honestos;
//   - hash da urna presente no bloco;
//   - fechamento registral citando explicitamente os 18 votos.
{
  const SESSAO_3 = 'enc-sessao3'
  const sessoesEnc: SessaoAssembleiaRecord[] = [
    ...sessoes,
    {
      id: SESSAO_3,
      collectionId: 'assembleias_sessoes',
      collectionName: 'assembleias_sessoes',
      deliberacao: 'orvq60ibgkilkbq',
      numero: 3,
      titulo: 'Sessão 3 — encerramento',
      abertura_em: '2026-12-15T22:00:00.000Z',
      encerramento_em: '2026-12-15T22:30:00.000Z',
      status: 'encerrada',
    },
  ]
  const cedulasIntervalo: DadosNarrativaSessoes['cedulas'] = Array.from({ length: 18 }, (_, i) => ({
    id: `ced-iv-${i}`,
    collectionId: 'cedulas',
    collectionName: 'cedulas',
    deliberacao: 'orvq60ibgkilkbq',
    item: ITEM_ORIGEM_1.id,
    unidade_hash: `unh-${i}`,
    opcao: 'favoravel',
    timestamp: `2026-11-25T${String(10 + (i % 9)).padStart(2, '0')}:${String(i % 60).padStart(2, '0')}:00.000Z`,
    hash_anterior: '',
    hash_cedula: '',
    recibo_codigo: `rc-${i}`,
  }))
  const html = await montarNarrativaSessoes({
    ...base,
    presencas: [...presencas, ...presencasSessao3],
    sessoes: sessoesEnc,
    cedulas: cedulasIntervalo,
    lancamentosOrigem: {
      sessaoId: SESSAO_1,
      lancamentos: [
        lancamentoOrigem('ld307i579tt3zop', ITEM_ORIGEM_1.id),
        lancamentoOrigem('78lfb1o06x1xxwm', ITEM_ORIGEM_2.id),
      ],
    },
    modoEncerramento: true,
    sessaoEncerramentoId: SESSAO_3,
    encerramentoAssembleiaIso: '2026-12-15T22:00:00Z',
    intervaloInicioIso: '2026-10-16T22:30:00Z',
    hashUrna: 'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90',
  })

  console.log('\nCaso 7 — Fatia 3: apuração final consolidada (17+18=35) + hash da urna')

  verificar(
    'bloco "Da apuração final consolidada do resultado" presente',
    html.includes('Da apuração final consolidada do resultado'),
    html.slice(html.indexOf('Presença por sessão'), html.indexOf('Presença por sessão') + 600),
  )
  verificar(
    'apuração vem DEPOIS do bloco de intervalo e ANTES do fechamento registral',
    html.indexOf('Da apuração final consolidada') >
      html.indexOf('Do intervalo e da coleta eletrônica') &&
      html.indexOf('Da apuração final consolidada') < html.indexOf('Do encerramento da assembleia'),
  )
  verificar(
    'Item 1 — 35 voto(s) no total (17 físico + 18 intervalo)',
    /Aprovação nova Convenção do Condomínio<\/strong>: 35 voto\(s\) no total/.test(html),
    html.match(/Aprovação nova Convenção do Condomínio<\/strong>:[^<]*/)?.[0],
  )
  verificar(
    'Item 1 — desglose "17 voto(s) presencial(is)... (17 favorável(is))"',
    /17 voto\(s\) presencial\(is\) lançado\(s\) pela mesa diretora nas sessões deliberativas \(17 favorável\(is\)\)/.test(
      html,
    ),
  )
  verificar(
    'Item 1 — desglose "18 voto(s) pela urna eletrônica no intervalo"',
    /18 voto\(s\) pela urna eletrônica no intervalo da coleta eletrônica \(18 favorável\(is\)\)/.test(
      html,
    ),
  )
  verificar(
    'Item 1 — quórum 2/3 narrado',
    /Aprovação nova Convenção do Condomínio<\/strong>:[^<]*35 voto\(s\) no total[^<]*\. Quórum de aprovação: 2\/3 dos proprietários\./.test(
      html,
    ),
  )
  verificar(
    'Item 1 — SEM declaração automática de aprovação (quórum qualificado)',
    !/Aprovação nova Convenção[^<]*Aprovado por maioria simples/.test(html),
  )
  verificar(
    'Item 2 — 17 voto(s) no total (físico da Sessão 1), aprovado por maioria simples na Sessão 1',
    /Manutenção emergencial<\/strong>: 17 voto\(s\) no total[^<]*17 favorável\(is\)[^<]*\. Quórum de aprovação: Maioria simples dos presentes\. <strong>Aprovado por maioria simples na Sessão 1\.<\/strong>/.test(
      html,
    ),
    html.match(/Manutenção emergencial<\/strong>:[^<]*/)?.[0],
  )
  verificar(
    'Item 2 — consolidação NÃO cita aprovação em sessão anterior ("Aprovado na sessão anterior" é da narrativa por sessão)',
    !/Manutenção emergencial<\/strong>:[^<]*Aprovado na sessão anterior/.test(html),
  )
  verificar(
    'hash da urna presente no bloco (integridade SHA-256)',
    html.includes('hash de integridade (SHA-256)') && html.includes('a1b2c3d4e5f60718293a'),
  )
  verificar(
    'fechamento registral cita explicitamente os 18 votos do intervalo',
    html.includes('Os 18 votos colhidos pela urna eletrônica no intervalo'),
  )
  verificar(
    'local/data permanece após o fechamento (ordem de vias preservada)',
    html.indexOf('Os 18 votos colhidos pela urna') < html.lastIndexOf('Nada mais havendo'),
  )
}

// Caso 8 — MODO CONTINUAÇÃO (regressão proibida): NENHUMA das novidades da
// fatia 3 pode vazar para o modo padrão — sem apuração final, sem hash, e o
// fechamento continua neutro quanto à quantidade (sem "Os 18 votos...").
{
  const html = await montarNarrativaSessoes({
    ...base,
    lancamentosOrigem: {
      sessaoId: SESSAO_1,
      lancamentos: [
        lancamentoOrigem('ld307i579tt3zop', ITEM_ORIGEM_1.id),
        lancamentoOrigem('78lfb1o06x1xxwm', ITEM_ORIGEM_2.id),
      ],
    },
  })

  console.log('\nCaso 8 — modo CONTINUAÇÃO: sem apuração final consolidada, sem hash')

  verificar(
    'sem bloco "Da apuração final consolidada do resultado"',
    !html.includes('Da apuração final consolidada do resultado'),
  )
  verificar('sem parágrafo de hash da urna', !html.includes('hash de integridade (SHA-256)'))
  verificar(
    'sem fechamento registral (modo padrão intocado)',
    !html.includes('Do encerramento da assembleia e da homologação do resultado'),
  )
}

// Caso 9 — fechamento registral NEUTRO quando o total do intervalo não chega
// (retrocompatível com o comportamento da fatia 2b).
{
  const SESSAO_3 = 'enc-sessao3'
  const sessoesEnc: SessaoAssembleiaRecord[] = [
    ...sessoes,
    {
      id: SESSAO_3,
      collectionId: 'assembleias_sessoes',
      collectionName: 'assembleias_sessoes',
      deliberacao: 'orvq60ibgkilkbq',
      numero: 3,
      titulo: 'Sessão 3 — encerramento',
      abertura_em: '2026-12-15T22:00:00.000Z',
      encerramento_em: '2026-12-15T22:30:00.000Z',
      status: 'encerrada',
    },
  ]
  const html = await montarNarrativaSessoes({
    ...base,
    presencas: [...presencas, ...presencasSessao3],
    sessoes: sessoesEnc,
    cedulas: [],
    lancamentosOrigem: {
      sessaoId: SESSAO_1,
      lancamentos: [
        lancamentoOrigem('ld307i579tt3zop', ITEM_ORIGEM_1.id),
        lancamentoOrigem('78lfb1o06x1xxwm', ITEM_ORIGEM_2.id),
      ],
    },
    modoEncerramento: true,
    sessaoEncerramentoId: SESSAO_3,
    encerramentoAssembleiaIso: '2026-12-15T22:00:00Z',
    intervaloInicioIso: '2026-10-16T22:30:00Z',
  })

  console.log('\nCaso 9 — fechamento registral neutro (sem votos no intervalo)')

  verificar(
    'sem "Os N votos" quando o intervalo não tem votos',
    !html.includes('Os 0 votos') && !/Os \d+ votos colhidos pela urna/.test(html),
    html.match(/Os votos colhidos pela urna[^<]*/)?.[0],
  )
  verificar(
    'apuração final consolidada presente mas sem linhas de voto para o Item 1 (nenhum voto registrado)',
    html.includes('Da apuração final consolidada do resultado') &&
      /Aprovação nova Convenção do Condomínio<\/strong>: 0 voto\(s\) no total, nenhum voto registrado/.test(
        html,
      ),
  )
  verificar(
    'Item 2 — declaração de aprovação por maioria simples na Sessão 1 (físico)',
    /Manutenção emergencial<\/strong>: 17 voto\(s\) no total[^<]*Aprovado por maioria simples na Sessão 1\./.test(
      html,
    ),
    html.match(/Manutenção emergencial<\/strong>:[^<]*/)?.[0],
  )
  verificar(
    'quadros de votação sem linhas de presença ("Registram-se ainda"/"Registram-se nesta sessão")',
    !html.includes('Registram-se ainda') && !html.includes('Registram-se nesta sessão'),
  )
  verificar(
    'presenças da Sessão 3 continuam no tópico "Presença por sessão" (3 lá)',
    /Sessão 3 — encerramento \([^)]*\)<\/strong>: 3 presença\(s\), sendo 2 presencial\(is\) e 1 por procuração/.test(
      html,
    ),
  )
}

// Caso 10 — RÓTULO REAL DA UNIDADE no parágrafo das anulações do fechamento
// registral (v0.0.441): cédulas anuladas no período com unidade_hash no formato
// gravado pela urna (UNIDADE_<id>) — o rótulo narrado é o campo identificador
// da collection unidades ("301"/"1103"), NUNCA "0" nem o id interno.
{
  const SESSAO_3 = 'enc-sessao3'
  const sessoesEnc: SessaoAssembleiaRecord[] = [
    ...sessoes,
    {
      id: SESSAO_3,
      collectionId: 'assembleias_sessoes',
      collectionName: 'assembleias_sessoes',
      deliberacao: 'orvq60ibgkilkbq',
      numero: 3,
      titulo: 'Sessão 3 — encerramento',
      abertura_em: '2026-12-15T22:00:00.000Z',
      encerramento_em: '2026-12-15T22:30:00.000Z',
      status: 'encerrada',
    },
  ]
  // 18 cédulas válidas do intervalo + 2 anuladas (dados reais do caso):
  // unidade 301 (recibo ZJAJUZN9, falha de interface) e 1103 (recibo EYLJ7CE2,
  // alteração de voto pelo próprio condômino).
  const cedulasComAnuladas: DadosNarrativaSessoes['cedulas'] = [
    ...Array.from({ length: 18 }, (_, i) => ({
      id: `ced-iv-${i}`,
      collectionId: 'cedulas',
      collectionName: 'cedulas',
      deliberacao: 'orvq60ibgkilkbq',
      item: ITEM_ORIGEM_1.id,
      unidade_hash: `unh-${i}`,
      opcao: 'favoravel',
      timestamp: `2026-11-25T${String(10 + (i % 9)).padStart(2, '0')}:${String(i % 60).padStart(2, '0')}:00.000Z`,
      hash_anterior: '',
      hash_cedula: '',
      recibo_codigo: `rc-${i}`,
    })),
    // Dados REAIS (base Lago Azul): yg5vihldi0zcw8o = apto 301 (ZJAJUZN9,
    // anulada pela mesa 04/12/2026); kjo6nxrz7d5mh2c = apto 1103 (EYLJ7CE2,
    // voto alterado pelo votante 07/12/2026).
    {
      id: 'yg5vihldi0zcw8o',
      collectionId: 'pbc_707567874',
      collectionName: 'cedulas',
      deliberacao: 'orvq60ibgkilkbq',
      item: ITEM_ORIGEM_1.id,
      unidade_hash: 'UNIDADE_35uvwf7iuwx9zo0',
      opcao: '',
      anulada: true,
      anulada_em: '2026-12-04T02:22:06.000Z',
      anulada_justificativa:
        'Cédula registrada sem opção por falha de interface em 30/11/2026; a unidade confirma voto Favorável.',
      anulada_por: 'Alexandre Assis',
      timestamp: '2026-11-30T22:27:55.000Z',
      hash_anterior: '',
      hash_cedula: '',
      recibo_codigo: 'ZJAJUZN9',
    },
    {
      id: 'kjo6nxrz7d5mh2c',
      collectionId: 'pbc_707567874',
      collectionName: 'cedulas',
      deliberacao: 'orvq60ibgkilkbq',
      item: ITEM_ORIGEM_1.id,
      unidade_hash: 'UNIDADE_r5nt5c3n7abi3cw',
      opcao: '',
      anulada: true,
      anulada_em: '2026-12-07T15:02:21.000Z',
      anulada_justificativa: 'Voto alterado pelo votante em 2026-12-07 15:02:21',
      anulada_por: 'Votante: Bruno Diehl Barbosa',
      timestamp: '2026-12-04T12:04:59.000Z',
      hash_anterior: '',
      hash_cedula: '',
      recibo_codigo: 'EYLJ7CE2',
    },
  ]
  const html = await montarNarrativaSessoes({
    ...base,
    presencas: [...presencas, ...presencasSessao3],
    sessoes: sessoesEnc,
    cedulas: cedulasComAnuladas,
    lancamentosOrigem: {
      sessaoId: SESSAO_1,
      lancamentos: [lancamentoOrigem('ld307i579tt3zop', ITEM_ORIGEM_1.id)],
    },
    modoEncerramento: true,
    sessaoEncerramentoId: SESSAO_3,
    encerramentoAssembleiaIso: '2026-12-15T22:00:00Z',
    intervaloInicioIso: '2026-10-16T22:30:00Z',
  })

  console.log('\nCaso 10 — rótulo real da unidade nas anulações (301/1103, nunca 0/id interno)')

  verificar(
    'parágrafo das anulações presente com 2 anulações',
    html.includes('Registrou-se, ainda, 2 (dois) anulação(ões) de cédula(s)'),
  )
  verificar(
    'unidade 301 narrada (recibo ZJAJUZN9, falha de interface)',
    /unidade 301 — [^<]*cédula anulada pela mesa diretora[^<]*ZJAJUZN9/.test(html),
    html.match(/Registrou-se, ainda[^<]*/)?.[0],
  )
  verificar(
    'unidade 1103 narrada (recibo EYLJ7CE2, alteração de voto)',
    /unidade 1103 — [^<]*anulada por alteração de voto[^<]*EYLJ7CE2/.test(html),
  )
  verificar(
    'NUNCA "unidade 0" no parágrafo das anulações (nem em lugar algum da narrativa)',
    !html.includes('unidade 0'),
  )
  verificar(
    'NUNCA id interno (UNIDADE_) no parágrafo das anulações',
    !/unidade\s*[^;<]*UNIDADE_/.test(html),
    html.match(/Registrou-se, ainda[^<]*/)?.[0],
  )
}

console.log(
  falhas === 0 ? '\nTODOS os testes passaram ✓\n' : `\n${falhas} verificação(ões) FALHARAM ✗\n`,
)
// process.exit: teste roda via npx tsx (fora do tsconfig.app.json) — o ambiente
// local tem @types/node; aqui o typecheck do app não pode depender dele.
declare const process: { exit(code: number): void }
if (falhas > 0) process.exit(1)
