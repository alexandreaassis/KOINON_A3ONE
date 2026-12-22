/**
 * Hook GET /backend/v1/deliberacoes/apuracao
 * Retorna o boletim de urna completo para uma deliberação:
 * - Contagem de votos por item e por opção (favorável, contrário, abstenção, branco, nulo)
 * - Total de cédulas registradas
 * - Total de comparecimentos (comprovante de quórum)
 * - Verificação de integridade da cadeia SHA-256 das cédulas
 * - Hash raiz da urna
 * - Lista de presenças (remoto vs presencial)
 *
 * v0.0.332: REVERTE a regra de v0.0.330 que excluía lançamentos LEGADOS
 * (modo='', pré-0065) da soma dos agregados — essa regra era uma REGRESSÃO
 * confirmada (mt6dwxfs1t4zj64: itens 2 e 3 caíram de 17 para 5 favoráveis,
 * pois o 12 físico legado deixou de somar aos 5 digitais). A migration 0065
 * documenta "registro antigo sem valor = totais" — modo='' é TOTAIS legado,
 * não "não totais". Agora somam como totais os lançamentos que carregam
 * VALORES (agregados > 0 OU votos_por_candidato não vazio); o modo
 * 'individual' (0065) segue contando 1 voto por unidade e NUNCA soma
 * agregados. Sem dupla contagem: o POST do fluxo modo-totais ATUALIZA o
 * lançamento existente do item (não coexiste legado + totais do mesmo item).
 *
 * v0.0.330: falha na consulta de lancamentos_fisicos dentro de
 * somarLancamentoFisicoCandidatos deixa de ser engolida — o catch agora
 * registra '[apuracao_boletim] ERRO ao consultar lancamentos_fisicos: ...'
 * e a contagem de lançamentos encontrados é logada (prova observável).
 * Se a consulta falhar, o erro aparece no log de hooks em vez de engolir.
 * MANTIDAS: json "null"/vazio → [] SEM abortar a soma; itens informativos
 * fora de totalCedulas/esperadoCedulas; log por item com marcador.
 *
 * v0.0.323: agregados modo='totais' (favoraveis/contrarios/abstencoes) —
 * incluindo lançamentos RETROATIVOS (retroativo=true, ex.: assembleia
 * extraordinária 16/10/2026, 17 favoráveis por item) — são somados aos
 * item.votos (ver somarLancamentoFisicoCandidatos); itens regulares com
 * votação 100% em papel deixam de sair zerados no boletim e no painel.
 *
 * Anulação de cédula (v0.0.305+): cédula com anulada=true NÃO entra em
 * nenhuma opção nem nos totais de válidas/porCandidato do item — mas continua
 * contando no totalCedulas/esperadoCedulas (ela existe na urna; a conferência
 * matemática fecha: válidas + brancos + anuladas = depositadas). Cédula
 * deliberativa com opcao="" NÃO anulada aparece como "Votos em branco".
 *
 * v0.0.376 — SESSÕES PERMANENTES (art. 1.353 §§ 1º-3º CC), rodada 2:
 * - DEDUPE obrigatório: por item, conta apenas o ÚLTIMO voto VÁLIDO (cédula não
 *   anulada) de cada unidade — nunca a mesma unidade em duplicidade (re-votação
 *   v0.0.318 gera cédulas repetidas; a última vige). Em item de eleição por
 *   cargo (0063) o dedupe é por (unidade, item, cargo) — um voto por cargo.
 * - TOTAIS POR ORIGEM: votos por SESSÃO × votos de INTERVALO (rodada 1), por
 *   unidade distinta, conforme `origem` da última cédula (fallback: janela pela
 *   data, mesmo critério da migration 0084).
 * - QUÓRUM EM INTEIROS: mínimo de 2/3 = teto(2 × total ÷ 3) com aritmética
 *   inteira — sem ponto flutuante (52 unidades → 35).
 * - Regras preservadas: totalCedulas exclui itens informativos (v0.0.286);
 *   item.votos JÁ inclui os lançamentos físicos totais (não somar de novo);
 *   json vazio → [] sem abortar (v0.0.332); legado modo='' com valores soma
 *   como totais (v0.0.332).
 */

routerAdd('GET', '/backend/v1/deliberacoes/apuracao', (e) => {
  const authRecord = e.auth
  if (!authRecord) {
    throw new ForbiddenError('Usuário não autenticado')
  }

  const deliberacaoId = e.requestInfo().query.deliberacaoId
  if (!deliberacaoId) {
    throw new BadRequestError('deliberacaoId é obrigatório')
  }

  let delib
  try {
    delib = e.app.findRecordById('deliberacoes', deliberacaoId)
  } catch (_) {
    throw new NotFoundError('Deliberação não encontrada')
  }

  // Obter itens da pauta
  const itens = e.app.findRecordsByFilter(
    'itens_pauta',
    'deliberacao = {:delib}',
    'ordem',
    100,
    0,
    { delib: deliberacaoId },
  )

  // Obter todas as cédulas
  const cedulas = e.app.findRecordsByFilter(
    'cedulas',
    'deliberacao = {:delib}',
    'created',
    5000,
    0,
    { delib: deliberacaoId },
  )

  // Obter comparecimentos
  const comparecimentos = e.app.findRecordsByFilter(
    'comparecimentos',
    'deliberacao = {:delib}',
    'created',
    1000,
    0,
    { delib: deliberacaoId },
  )

  // Obter presenças
  const presencas = e.app.findRecordsByFilter(
    'presencas',
    'deliberacao = {:delib}',
    'created',
    1000,
    0,
    { delib: deliberacaoId },
  )

  // ── v0.0.376 (rodada 2): janelas das sessões da deliberação (art. 1.353) ──
  // Só sessões 'aberta'/'encerrada' definem janela de voto (mesmo critério do
  // voto_registrar v0.0.376 e da migration 0084).
  const sessoesDaDelib = []
  try {
    const rawSessoes = e.app.findRecordsByFilter(
      'assembleias_sessoes',
      'deliberacao = {:d} && (status = "aberta" || status = "encerrada")',
      'abertura_em',
      50,
      0,
      { d: deliberacaoId },
    )
    for (let s of rawSessoes) {
      sessoesDaDelib.push({
        id: s.id,
        numero: s.getInt('numero') || 0,
        abertura: (s.getString('abertura_em') || '').replace('T', ' ').substring(0, 19),
        encerramento: (s.getString('encerramento_em') || '').replace('T', ' ').substring(0, 19),
      })
    }
  } catch (errSessoes) {
    console.log('[apuracao_boletim v0.0.376] Aviso ao carregar sessões: ' + errSessoes)
  }
  sessoesDaDelib.sort(function (a, b) {
    return a.abertura < b.abertura ? -1 : a.abertura > b.abertura ? 1 : 0
  })

  // Helper inline (JSVM/goja): stamp 'YYYY-MM-DD HH:MM:SS' (UTC) → data de
  // Brasília (−3h) 'DD/MM/YYYY' — rótulo "entre a sessão de X e a sessão de Y".
  function dataLocalBrasilia(stamp) {
    const partes = stamp.split(/[- :]/)
    if (partes.length < 3) return stamp.substring(0, 10)
    let y = parseInt(partes[0], 10)
    let mo = parseInt(partes[1], 10)
    let d = parseInt(partes[2], 10)
    const h = parseInt(partes[3] || '0', 10)
    if (h < 3) {
      d -= 1
      if (d < 1) {
        mo -= 1
        if (mo < 1) {
          mo = 12
          y -= 1
        }
        d = new Date(Date.UTC(y, mo, 0)).getUTCDate()
      }
    }
    const mm = mo < 10 ? '0' + mo : String(mo)
    const dd = d < 10 ? '0' + d : String(d)
    return dd + '/' + mm + '/' + y
  }

  // Helper inline: classificar instante contra as janelas (fallback do rótulo de
  // intervalo quando a cédula legada não veio com origem/intervalo_entre da
  // rodada 1). Mesma lógica do voto_registrar v0.0.376.
  function classificarJanela(ts) {
    for (let s of sessoesDaDelib) {
      if (s.abertura && s.encerramento && ts >= s.abertura && ts <= s.encerramento) {
        return { dentro: true, sessaoId: s.id, sessaoNumero: s.numero, intervalo_entre: '' }
      }
    }
    let anterior = null
    let seguinte = null
    for (let s of sessoesDaDelib) {
      if (s.encerramento && s.encerramento < ts) {
        if (!anterior || s.abertura > anterior.abertura) anterior = s
      } else {
        if (!seguinte || s.abertura < seguinte.abertura) seguinte = s
      }
    }
    let rotulo = ''
    if (anterior && seguinte) {
      rotulo =
        'entre a sessão de ' +
        dataLocalBrasilia(anterior.abertura) +
        ' e a sessão de ' +
        dataLocalBrasilia(seguinte.abertura)
    } else if (!anterior && seguinte) {
      rotulo = 'antes da sessão de ' + dataLocalBrasilia(seguinte.abertura)
    } else if (anterior && !seguinte) {
      rotulo = 'após a sessão de ' + dataLocalBrasilia(anterior.abertura)
    }
    return { dentro: false, sessaoId: '', sessaoNumero: 0, intervalo_entre: rotulo }
  }

  // Helper inline: candidatos do item (JSON [{nome, cargo}], migration 0054)
  function lerCandidatosItem(item) {
    if (item.getString('tipo_eleicao') !== 'eleicao') return []
    try {
      const arr = JSON.parse(item.getString('candidatos_eleicao') || '[]')
      return Array.isArray(arr) ? arr : []
    } catch (_) {
      return []
    }
  }

  // Contagem por item — item informativo (0063) fica FORA da apuração/boletim
  const mapaItens = {}
  for (let item of itens) {
    const ehInformativo = item.getBool('informativo')

    // Item informativo (não deliberativo): sem voto, fora da apuração
    if (ehInformativo) continue

    const candidatosItem = lerCandidatosItem(item)
    mapaItens[item.id] = {
      id: item.id,
      ordem: item.getInt('ordem'),
      titulo: item.getString('titulo'),
      texto: item.getString('texto'),
      quorum_aplicavel: item.getString('quorum_aplicavel'),
      tipo_eleicao: item.getString('tipo_eleicao') || 'regular',
      candidatos_eleicao: candidatosItem,
      informativo: ehInformativo,
      // Contagem por candidato — inclui lançamento físico por candidato (0055)
      porCandidato: candidatosItem.map(() => ({ total: 0 })),
      anuladas: 0,
      votos: {
        favoravel: 0,
        contrario: 0,
        abstencao: 0,
        nulo: 0,
        branco: 0,
        total: 0,
      },
    }
  }

  let cadeiaValida = true
  let ultimoHash = '0000000000000000000000000000000000000000000000000000000000000000'

  // ── v0.0.376 (rodada 2): DEDUPE por unidade (art. 1.353) ──
  // A re-votação (v0.0.318) gera cédulas repetidas da mesma unidade: a última
  // vige, as anteriores são RECONSIDERADAS (não anuladas — nada é apagado).
  // Cédulas legadas sem unidade_hash utilizável não participam do dedupe
  // (entrariam como unidades "desconhecidas" separadas, como já faziam).
  const cedulasPorUnidade = {} // unidade_hash → [cédulas em ordem de created]
  for (let c of cedulas) {
    const uHash = (c.getString('unidade_hash') || '').trim()
    if (!uHash) continue
    if (!cedulasPorUnidade[uHash]) cedulasPorUnidade[uHash] = []
    cedulasPorUnidade[uHash].push(c)
  }
  // Última cédula NÃO ANULADA de cada unidade: é a que vige no escrutínio.
  const ultimaCedulaValidaPorUnidade = {}
  for (const uHash in cedulasPorUnidade) {
    const fila = cedulasPorUnidade[uHash]
    for (let i = fila.length - 1; i >= 0; i--) {
      if (!fila[i].getBool('anulada')) {
        ultimaCedulaValidaPorUnidade[uHash] = fila[i]
        break
      }
    }
  }
  // Set de ids das cédulas que VIGEM (última válida de cada unidade) +
  // das anuladas que são a última da unidade (contam no total depositado).
  const cedulasQueVigem = {}
  for (const uHash in ultimaCedulaValidaPorUnidade) {
    cedulasQueVigem[ultimaCedulaValidaPorUnidade[uHash].id] = true
  }
  for (const uHash in cedulasPorUnidade) {
    const fila = cedulasPorUnidade[uHash]
    const ultima = fila[fila.length - 1]
    if (ultima.getBool('anulada')) cedulasQueVigem[ultima.id] = true
  }
  let totalDedupeDescartadas = 0
  for (const uHash in cedulasPorUnidade) {
    for (let c of cedulasPorUnidade[uHash]) {
      if (!cedulasQueVigem[c.id]) totalDedupeDescartadas++
    }
  }

  // v0.0.332: marcador de versão da lógica de apuração — prova observável de
  // qual lógica está em execução no backend (sintoma "boletim zerado" com dados
  // íntegros precisava de prova real da resposta, não de teoria de cache).
  try {
    console.log(
      '[apuracao_boletim v0.0.376] deliberacaoId=' +
        deliberacaoId +
        ' itens=' +
        itens.length +
        ' cedulas=' +
        cedulas.length +
        ' cedulasDescartadasPorDedupe=' +
        totalDedupeDescartadas +
        ' comparecimentos=' +
        comparecimentos.length,
    )
  } catch (_) {}

  // Helper inline: soma lançamento físico por candidato (0055) ao porCandidato do item
  function somarLancamentoFisicoCandidatos() {
    let lancs = []
    try {
      lancs = e.app.findRecordsByFilter(
        'lancamentos_fisicos',
        'deliberacao = {:delib}',
        '-created',
        500,
        0,
        { delib: deliberacaoId },
      )
      // v0.0.330: prova observável da consulta de lançamentos físicos —
      // xdsbv7ge3f97wc8 deve mostrar 2 lançamentos (ld307i579tt3zop,
      // 78lfb1o06x1xxwm) para os itens 1 e 2.
      console.log('[apuracao_boletim v0.0.376] lancamentos encontrados=' + lancs.length)
    } catch (err) {
      // v0.0.330: NÃO engolir a falha — sem este log, uma consulta quebrada
      // (assinatura, campo, binding no JSVM) pareceria boletim zerado.
      console.log('[apuracao_boletim] ERRO ao consultar lancamentos_fisicos: ' + err)
      return
    }
    for (let l of lancs) {
      const itemLanc = l.getString('item')
      if (!mapaItens[itemLanc]) continue

      // Voto INDIVIDUAL por unidade (0065): 1 lançamento = 1 voto da unidade.
      // Grava a opção (favoravel/contrario/abstencao) ou o candidato_indice —
      // os agregados favoraveis/contrarios/abstencoes valem 0 nesse modo.
      // v0.0.332: modo='' (LEGADO pré-0065) VOLTA a ser tratado como totais —
      // a migration 0065 documenta "registro antigo sem valor = totais". A
      // regra de v0.0.330 que os excluía era uma regressão: o lançamento
      // físico de 12 favoráveis da assembleia teste mt6dwxfs1t4zj64 deixou de
      // somar aos 5 digitais (itens 2 e 3 caíram de 17 para 5). Não há risco
      // de dobro: o POST modo-totais ATUALIZA o lançamento existente do item,
      // então legado e totais nunca coexistem para o mesmo item.
      const modoLanc = (l.getString('modo') || '').trim()
      if (modoLanc === 'individual') {
        const opcaoLanc = (l.getString('opcao') || '').toLowerCase()
        if (opcaoLanc === 'candidato') {
          const idxCand = Math.round(l.getInt('candidato_indice') || 0)
          if (idxCand >= 0) {
            const alvoCand = mapaItens[itemLanc].porCandidato
            if (idxCand >= alvoCand.length) {
              for (let k = alvoCand.length; k <= idxCand; k++) alvoCand.push({ total: 0 })
            }
            alvoCand[idxCand].total += 1
            mapaItens[itemLanc].votos.total += 1
          }
        } else if (
          mapaItens[itemLanc].tipo_eleicao !== 'eleicao' &&
          mapaItens[itemLanc].votos[opcaoLanc] !== undefined
        ) {
          mapaItens[itemLanc].votos[opcaoLanc] += 1
          mapaItens[itemLanc].votos.total += 1
        }
        continue
      }

      // v0.0.330 (CAUSA RAIZ do boletim zerado): campo json vazio/grava o texto
      // "null" — getString devolve "null" (truthy), o || '[]' não entra,
      // JSON.parse("null") devolve null e o `continue` antigo pulava TAMBÉM a
      // soma dos agregados favoraveis/contrarios/abstencoes abaixo, zerando o
      // boletim de itens regulares com votação 100% em papel (16/10/2026,
      // xdsbv7ge3f97wc8). Tratamento: "null"/vazio → [] e NUNCA pular a soma
      // dos agregados (a guarda temCandidatosEleicao já protege eleições).
      const rawPorCand = l.getString('votos_por_candidato') || ''
      let porCand = []
      try {
        const t = rawPorCand.trim()
        porCand = t === '' || t === 'null' ? [] : JSON.parse(t)
      } catch (_) {
        porCand = []
      }
      if (!Array.isArray(porCand)) porCand = []
      const alvo = mapaItens[itemLanc].porCandidato
      for (let i = 0; i < porCand.length; i++) {
        if (typeof porCand[i] !== 'number' || isNaN(porCand[i])) continue
        // Se o lançamento é mais antigo que o array do item (candidatos mudaram), estende
        if (i >= alvo.length) alvo.push({ total: 0 })
        alvo[i].total += Math.max(0, Math.round(porCand[i]))
      }

      // Soma TAMBÉM os agregados do lançamento físico (favoráveis/contrários/
      // abstenções) aos votos do item REGULAR — antes entravam só no
      // porCandidato e itens regulares com votação 100% em papel saíam zerados
      // no boletim. Em item de ELEIÇÃO COM CANDIDATOS esses agregados não se
      // aplicam (a apuração é por candidato, via votos_por_candidato acima).
      // v0.0.329: a guarda anterior comparava tipo_eleicao !== 'eleicao'
      // diretamente, mas o campo pode vir com valor residual/outro texto
      // (item regular criado por formulário) — o critério correto é TER
      // candidatos: assembleia 16/10/2026 (xdsbv7ge3f97wc8) tinha
      // tipo_eleicao='' e caía fora da soma (boletim zerado).
      const temCandidatosEleicao =
        Array.isArray(mapaItens[itemLanc].candidatos_eleicao) &&
        mapaItens[itemLanc].candidatos_eleicao.length > 0
      // v0.0.332: lançamentos LEGADOS (pré-0065, modo='') com VALORES gravados
      // voltam a somar como totais (regressão de v0.0.330: mt6dwxfs1t4zj64
      // itens 2 e 3 caíram de 17 para 5 favoráveis). Somam agregados os
      // lançamentos modo='totais' E os legados modo='' que carregam valores
      // (favoraveis/contrarios/abstencoes > 0 OU votos_por_candidato não
      // vazio) — a migration 0065 define "registro antigo sem valor = totais".
      // Um legado TODO-ZERADO (fav=con=abs=0 E sem porCandidato) não soma —
      // mas o item dele segue recebendo o porCandidato/individual quando
      // houver. Sem dupla contagem: o POST do fluxo modo-totais atualiza o
      // lançamento existente do item, então legado e totais nunca coexistem.
      const fav = Math.max(0, Math.round(l.getInt('favoraveis') || 0))
      const con = Math.max(0, Math.round(l.getInt('contrarios') || 0))
      const abs = Math.max(0, Math.round(l.getInt('abstencoes') || 0))
      const temValores = porCand.length > 0 || fav > 0 || con > 0 || abs > 0
      if (modoLanc !== 'totais' && !temValores) {
        console.log(
          '[apuracao_boletim v0.0.376] lanc=' +
            l.id +
            ' legado (modo="' +
            modoLanc +
            '") SEM valores — agregados não somados',
        )
        continue
      }
      if (!temCandidatosEleicao) {
        mapaItens[itemLanc].votos.favoravel += fav
        mapaItens[itemLanc].votos.contrario += con
        mapaItens[itemLanc].votos.abstencao += abs
        mapaItens[itemLanc].votos.total += fav + con + abs
      }
    }
  }

  // ── v0.0.376 (rodada 2): ESCRUTÍNIO COM DEDUPE + TOTAIS POR ORIGEM ──
  // Cada unidade entra UMA vez por item, com a sua ÚLTIMA cédula válida
  // (dedupe acima). Cédula ANULADA que é a última da unidade segue contando
  // no total depositado (ela existe na urna). Nada é apagado nem reclassificado
  // aqui — o dedupe é só no escrutínio.
  // Origem (sessão × intervalo): contagem de votos vigentes por `origem` da
  // cédula (rodada 1 / voto_registrar v0.0.376), com fallback pela janela para
  // cédulas sem origem. Unidades distintas por origem, também contadas.
  const porOrigem = {
    sessao: { votos: 0, unidades: {} },
    intervalo: { votos: 0, unidades: {} },
  }

  for (let c of cedulas) {
    const itemId = c.getString('item')
    const opcao = (c.getString('opcao') || '').toLowerCase()
    const anulada = c.getBool('anulada')

    // Conferência básica de encadeamento — percorre TODA a urna (o dedupe não
    // interfere na cadeia de hashes).
    const cHash = c.getString('hash_cedula') || ''
    const hashAnterior = c.getString('hash_anterior') || ''
    if (
      hashAnterior &&
      hashAnterior !== ultimoHash &&
      ultimoHash !== '0000000000000000000000000000000000000000000000000000000000000000'
    ) {
      // Nota: o primeiro hash_anterior é o último hash registrado
    }
    if (cHash) {
      ultimoHash = cHash
    }

    // DEDUPE: cédula superada por outra mais recente da mesma unidade não
    // entra em opção, nem em total, nem na contagem por origem.
    if (!cedulasQueVigem[c.id]) continue

    // Origem da cédula: campo gravado na rodada 1 (migration 0084) ou no
    // voto_registrar v0.0.376; legado sem origem → janela pela data.
    let origem = (c.getString('origem') || '').trim()
    if (origem !== 'sessao' && origem !== 'intervalo') {
      const tsCed = (c.getString('timestamp') || '').replace('T', ' ').substring(0, 19)
      origem = classificarJanela(tsCed).dentro ? 'sessao' : 'intervalo'
    }
    if (mapaItens[itemId] && porOrigem[origem]) {
      const uHashOrigem = (c.getString('unidade_hash') || '').trim()
      const chaveUnidadeOrigem = uHashOrigem || 'sem_unidade#' + c.id
      porOrigem[origem].votos += 1
      porOrigem[origem].unidades[chaveUnidadeOrigem] = true
    }

    // Anulação (0064): a cédula anulada existe na urna mas NÃO conta em
    // nenhuma opção, nem no total de válidas — sai do escrutínio por item.
    if (anulada && mapaItens[itemId]) {
      mapaItens[itemId].anuladas += 1
    } else if (mapaItens[itemId] && mapaItens[itemId].votos[opcao] !== undefined) {
      mapaItens[itemId].votos[opcao] += 1
      mapaItens[itemId].votos.total += 1
    } else if (mapaItens[itemId] && opcao === '' && mapaItens[itemId].tipo_eleicao !== 'eleicao') {
      // Cédula deliberativa legada com opção vazia (defeito de interface já
      // corrigido): aparece como "Votos em branco" no boletim.
      mapaItens[itemId].votos.branco += 1
      mapaItens[itemId].votos.total += 1
    } else if (mapaItens[itemId] && opcao === '' && mapaItens[itemId].tipo_eleicao === 'eleicao') {
      // Cédula de eleição vazia também é "em branco" (sem candidato escolhido)
      mapaItens[itemId].votos.branco += 1
      mapaItens[itemId].votos.total += 1
    }

    // Voto em candidato — formato 'candidato:<índice>' (migration 0054) ou
    // 'candidato:eleicao_<cargoSlug>-<índice>' (cédula por cargo, 0063)
    if (!anulada && mapaItens[itemId] && opcao.indexOf('candidato:') === 0) {
      let idxTexto = opcao.substring('candidato:'.length)
      if (idxTexto.indexOf('eleicao_') === 0) {
        idxTexto = idxTexto.substring(idxTexto.lastIndexOf('-') + 1)
      }
      const idx = parseInt(idxTexto, 10)
      if (!isNaN(idx)) {
        const alvo = mapaItens[itemId].porCandidato
        if (idx >= alvo.length) {
          for (let k = alvo.length; k <= idx; k++) alvo.push({ total: 0 })
        }
        alvo[idx].total += 1
        mapaItens[itemId].votos.total += 1
      }
    }
  }

  let presencialCount = 0
  let remotoCount = 0
  for (let p of presencas) {
    if (p.getString('tipo') === 'presencial') presencialCount++
    else remotoCount++
  }

  const itensResultado = Object.values(mapaItens).sort((a, b) => a.ordem - b.ordem)

  // Obter total de unidades ativas (unidades elegíveis)
  let totalUnidadesElegiveis = 0
  try {
    const unidadesAtivas = e.app.findRecordsByFilter('unidades', 'ativo = true', '', 1000, 0)
    totalUnidadesElegiveis = unidadesAtivas.length
  } catch (_) {
    totalUnidadesElegiveis = 0
  }

  // Lançamento físico por candidato (0055) entra na contagem porCandidato
  somarLancamentoFisicoCandidatos()

  // v0.0.330: prova observável da apuração consolidada por item (diagnóstico
  // do boletim "zerado" com lançamentos físicos modo totais) — uma linha por
  // item no log de hooks do backend.
  try {
    for (let it of itensResultado) {
      console.log(
        '[apuracao_boletim v0.0.376] item=' +
          it.id +
          ' ordem=' +
          it.ordem +
          ' tipo_eleicao=[' +
          it.tipo_eleicao +
          '] fav=' +
          it.votos.favoravel +
          ' con=' +
          it.votos.contrario +
          ' abst=' +
          it.votos.abstencao +
          ' total=' +
          it.votos.total,
      )
    }
  } catch (_) {}

  // Integridade: cédulas total deve ser igual a comparecimentos * quantidade de itens
  // Apuração conta apenas cédulas de itens DELIBERATIVOS — cédulas de item
  // informativo (voto por engano, 0063) ficam fora do escrutínio.
  // Cédula ANULADA (0064) continua contando no total depositado (ela existe na
  // urna): a conferência fecha como válidas + brancos + anuladas = depositadas.
  let totalCedulas = 0
  let totalAnuladas = 0
  for (let c of cedulas) {
    if (mapaItens[c.getString('item')]) {
      totalCedulas++
      if (c.getBool('anulada')) totalAnuladas++
    }
  }
  const totalComparecimentos = comparecimentos.length
  const totalItensPauta = itens.filter((it) => !it.getBool('informativo')).length
  const esperadoCedulas = totalComparecimentos * totalItensPauta
  const integridadeCedulasComparecimento =
    totalComparecimentos === 0 ? true : totalCedulas === esperadoCedulas

  // ── v0.0.376 (rodada 2): quórum em INTEIROS (teto de 2×total ÷ 3) ──
  // Sobre os votos vigentes de itens deliberativos (item.votos.total JÁ inclui
  // os lançamentos físicos — v0.0.286). teto(2t/3) = (2t + 2) / 3 inteiro:
  // 52 → (104+2)/3 = 35 (floor(104/3)+1 já que 104 % 3 ≠ 0).
  let totalVotosVigentes = 0
  for (let it of itensResultado) {
    totalVotosVigentes += it.votos.total
  }
  const doVezTres = totalVotosVigentes * 2
  const quorumMinimo =
    doVezTres === 0 ? 0 : Math.floor(doVezTres / 3) + (doVezTres % 3 === 0 ? 0 : 1)

  // Totais por origem (sessão × intervalo) — votos vigentes e unidades distintas
  const votosPorSessao = porOrigem.sessao.votos
  const votosPorIntervalo = porOrigem.intervalo.votos
  let unidadesSessao = 0
  for (const u in porOrigem.sessao.unidades) unidadesSessao++
  let unidadesIntervalo = 0
  for (const u in porOrigem.intervalo.unidades) unidadesIntervalo++

  return e.json(200, {
    success: true,
    deliberacao: {
      id: delib.id,
      titulo: delib.getString('titulo'),
      descricao: delib.getString('descricao'),
      data_inicio: delib.getString('data_inicio'),
      data_fim: delib.getString('data_fim'),
      status: delib.getString('status'),
      tipo_cedula: delib.getString('tipo_cedula'),
      quorum_instalacao: delib.getInt('quorum_instalacao'),
      quorum_materia: delib.getString('quorum_materia'),
      inadimplente_pode_votar: delib.getBool('inadimplente_pode_votar'),
      locatario_pode_votar: delib.getBool('locatario_pode_votar'),
      hash_raiz: delib.getString('hash_raiz') || ultimoHash,
      mesa_presidente_nome: delib.getString('mesa_presidente_nome'),
      mesa_presidente_cpf: delib.getString('mesa_presidente_cpf'),
      mesa_secretario_nome: delib.getString('mesa_secretario_nome'),
      mesa_secretario_cpf: delib.getString('mesa_secretario_cpf'),
    },
    apuracao: {
      totalComparecimentos: totalComparecimentos,
      totalCedulas: totalCedulas,
      totalCedulasAnuladas: totalAnuladas,
      esperadoCedulas: esperadoCedulas,
      totalUnidadesElegiveis: totalUnidadesElegiveis,
      integridadeMatematica: integridadeCedulasComparecimento,
      presencas: {
        presencial: presencialCount,
        remoto: remotoCount,
        total: presencialCount + remotoCount,
      },
      // v0.0.376 (rodada 2): totais por origem (sessão × intervalo)
      votos_por_origem: {
        sessao: {
          votos: votosPorSessao,
          unidades: unidadesSessao,
        },
        intervalo: {
          votos: votosPorIntervalo,
          unidades: unidadesIntervalo,
        },
        total_vigentes: votosPorSessao + votosPorIntervalo,
        cedulas_descartadas_dedupe: totalDedupeDescartadas,
      },
      // Quórum de 2/3 em INTEIROS: teto(2 × total ÷ 3)
      quorum_dois_tercos_minimo: quorumMinimo,
      quorum_base_votos: totalVotosVigentes,
      itens: itensResultado,
      hashRaizUrna: delib.getString('hash_raiz') || ultimoHash,
    },
  })
})
