/**
 * Hooks dos relatórios das SESSÕES PERMANENTES (art. 1.353 §§ 1º-3º CC) — rodada 3.
 *
 * DOIS endpoints de LEITURA (nenhuma escrita, nenhuma alteração de cédulas):
 * - GET /backend/v1/relatorios/votos-intervalo   — relatório (b): cédulas
 *   colhidas no intervalo entre sessões (origem='intervalo', com fallback pela
 *   janela), com unidade real resolvida por comprovantes.codigo_conferencia
 *   (cedulas.recibo_codigo ↔ comprovantes.codigo_conferencia — comprovantes
 *   NÃO tem recibo_codigo; vínculo validado nos dados reais da orvq60ibgkilkbq).
 * - GET /backend/v1/relatorios/mapa-consolidado  — relatório (c): uma linha por
 *   unidade com o voto final (última cédula não anulada vigora — mesmo dedupe
 *   do apuracao_boletim), canal, data/hora, origem, sessão, intervalo; totais
 *   com percentuais pt-BR (2 decimais) e quórum inteiro teto(2×total÷3).
 *
 * Convenções JSVM respeitadas: auxiliares INLINE em cada callback, e.requestInfo()
 * para query, e.json(...) para resposta, $security.sha256 para refazer o hash de
 * sigilo da unidade em cédula secreta. Nada é escrito nem reclassificado aqui.
 */

routerAdd('GET', '/backend/v1/relatorios/votos-intervalo', (e) => {
  if (!e.auth) {
    throw new ForbiddenError('Usuário não autenticado')
  }

  const deliberacaoId = (e.requestInfo().query.deliberacaoId || '').trim()
  if (!deliberacaoId) {
    throw new BadRequestError('deliberacaoId é obrigatório')
  }

  let delib
  try {
    delib = e.app.findRecordById('deliberacoes', deliberacaoId)
  } catch (_) {
    throw new NotFoundError('Deliberação não encontrada')
  }

  const isNominal = delib.getString('tipo_cedula') === 'nominal'

  // Sessões da deliberação (art. 1.353) — janelas para classificar cédulas
  // legadas sem origem gravada (mesmo critério do voto_registrar v0.0.376).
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
        titulo: s.getString('titulo') || '',
        abertura: (s.getString('abertura_em') || '').replace('T', ' ').substring(0, 19),
        encerramento: (s.getString('encerramento_em') || '').replace('T', ' ').substring(0, 19),
      })
    }
  } catch (errSessoes) {
    console.log('[relatorios_sessoes] Aviso ao carregar sessões: ' + errSessoes)
  }
  sessoesDaDelib.sort(function (a, b) {
    return a.abertura < b.abertura ? -1 : a.abertura > b.abertura ? 1 : 0
  })

  // ── Helpers INLINE (não compartilhar entre callbacks) ──

  // stamp 'YYYY-MM-DD HH:MM:SS' (UTC) → data de Brasília (−3h) 'DD/MM/YYYY'
  // (convenção 0072/0073, idêntica ao dataLocal do voto_registrar).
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

  function classificarJanela(ts) {
    for (let s of sessoesDaDelib) {
      if (s.abertura && s.encerramento && ts >= s.abertura && ts <= s.encerramento) {
        return { dentro: true, sessaoId: s.id, intervalo_entre: '' }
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
    return { dentro: false, sessaoId: '', intervalo_entre: rotulo }
  }

  // Título legível do item de pauta
  function tituloItem(itemId) {
    if (!itemId) return ''
    try {
      const it = e.app.findRecordById('itens_pauta', itemId)
      const t = (it.getString('titulo') || '').trim()
      const ordem = it.getInt('ordem') || 0
      if (t) return t
      return ordem > 0 ? 'Item ' + ordem : itemId
    } catch (_) {
      return ''
    }
  }

  // Cédulas da deliberação
  const cedulas = e.app.findRecordsByFilter(
    'cedulas',
    'deliberacao = {:delib}',
    'created',
    5000,
    0,
    { delib: deliberacaoId },
  )

  // Comprovantes → unidade real (cedulas.recibo_codigo ↔ codigo_conferencia)
  const comprovantes = e.app.findRecordsByFilter(
    'comprovantes',
    'deliberacao = {:delib}',
    'created',
    5000,
    0,
    { delib: deliberacaoId },
  )
  const unidadePorRecibo = {}
  for (let cp of comprovantes) {
    const cod = (cp.getString('codigo_conferencia') || '').trim().toUpperCase()
    if (cod) unidadePorRecibo[cod] = cp.getString('unidade') || ''
  }

  // Cache de rótulos de unidade (nominal) — evita re-consulta por cédula
  const rotuloUnidadeCache = {}
  function rotuloUnidade(unidadeId) {
    if (!unidadeId) return ''
    if (rotuloUnidadeCache[unidadeId] !== undefined) return rotuloUnidadeCache[unidadeId]
    try {
      const u = e.app.findRecordById('unidades', unidadeId)
      const ident = u.getString('identificador') || ''
      const bloco = u.getString('bloco') || ''
      const rotulo = bloco ? ident + ' · Bl. ' + bloco : ident
      rotuloUnidadeCache[unidadeId] = rotulo
      return rotulo
    } catch (_) {
      rotuloUnidadeCache[unidadeId] = ''
      return ''
    }
  }

  // Nome do votante (nominal): cadastros_unidade aprovado/ativo da unidade
  const cadastrosPorUnidade = {}
  function votanteNomeDe(unidadeId) {
    if (!isNominal || !unidadeId) return ''
    if (cadastrosPorUnidade[unidadeId] !== undefined) return cadastrosPorUnidade[unidadeId]
    let nome = ''
    try {
      const cads = e.app.findRecordsByFilter(
        'cadastros_unidade',
        'unidade = {:u} && status_aprovacao = "aprovado" && ativo = true',
        '-updated',
        1,
        0,
        { u: unidadeId },
      )
      if (cads.length > 0) nome = cads[0].getString('nome') || ''
    } catch (_) {}
    cadastrosPorUnidade[unidadeId] = nome
    return nome
  }

  // ── Escrutínio: cédulas de INTERVALO (última válida por unidade/item vigora) ──
  // Dedupe por (unidade_hash + item): a cédula mais RECENTE não anulada vige.
  const ultimaPorChave = {} // 'unidadeHash|itemId' → cédula
  for (let c of cedulas) {
    if (c.getBool('anulada')) continue
    const uHash = (c.getString('unidade_hash') || '').trim()
    const itemId = c.getString('item') || ''
    if (!uHash || !itemId) continue
    const chave = uHash + '|' + itemId
    const atual = ultimaPorChave[chave]
    if (!atual) {
      ultimaPorChave[chave] = c
      continue
    }
    const tsC = c.getString('timestamp') || ''
    const tsA = atual.getString('timestamp') || ''
    if (tsC > tsA || (tsC === tsA && c.id > atual.id)) ultimaPorChave[chave] = c
  }

  const linhas = []
  for (const chave in ultimaPorChave) {
    const c = ultimaPorChave[chave]
    // Origem: campo gravado (rodada 1 / voto_registrar v0.0.376) com fallback
    // pela janela — mesmo critério do apuracao_boletim v0.0.376.
    let origem = (c.getString('origem') || '').trim()
    let intervaloEntre = (c.getString('intervalo_entre') || '').trim()
    if (origem !== 'sessao' && origem !== 'intervalo') {
      const tsCed = (c.getString('timestamp') || '').replace('T', ' ').substring(0, 19)
      const cls = classificarJanela(tsCed)
      origem = cls.dentro ? 'sessao' : 'intervalo'
      if (!intervaloEntre) intervaloEntre = cls.intervalo_entre
    }
    if (origem !== 'intervalo') continue

    const recibo = (c.getString('recibo_codigo') || '').trim().toUpperCase()
    const unidadeId = unidadePorRecibo[recibo] || ''
    // unidade_hash 'UNIDADE_xxx' → id real; em cédula secreta o id não é exposto
    let unidadeIdDeHash = ''
    if (!unidadeId && c.getString('unidade_hash').indexOf('UNIDADE_') === 0) {
      unidadeIdDeHash = c.getString('unidade_hash').substring('UNIDADE_'.length)
    }
    const unidadeFinal = unidadeId || unidadeIdDeHash

    const sessaoIdDaCedula = c.getString('sessao') || ''
    let sessaoTitulo = ''
    if (sessaoIdDaCedula) {
      for (let s of sessoesDaDelib) {
        if (s.id === sessaoIdDaCedula) sessaoTitulo = s.titulo || ''
      }
    }

    linhas.push({
      cedulaId: c.id,
      reciboCodigo: c.getString('recibo_codigo') || '',
      itemId: c.getString('item') || '',
      itemTitulo: tituloItem(c.getString('item') || ''),
      opcao: (c.getString('opcao') || '').toLowerCase(),
      unidadeId: unidadeFinal,
      unidadeIdentificador: rotuloUnidade(unidadeFinal),
      unidadeBloco: '',
      votanteNome: votanteNomeDe(unidadeFinal),
      canal: unidadeId ? 'Remoto (urna eletrônica)' : 'Lançamento manual',
      timestamp: c.getString('timestamp') || '',
      intervaloEntre: intervaloEntre,
      hashAbreviado: (c.getString('hash_cedula') || '').substring(0, 12),
    })
  }

  // Ordena por data/hora (antigo → novo)
  linhas.sort(function (a, b) {
    return (a.timestamp || '').localeCompare(b.timestamp || '')
  })

  console.log(
    '[relatorios_sessoes v0.0.380] votos-intervalo delib=' +
      deliberacaoId +
      ' cedulas=' +
      cedulas.length +
      ' linhasIntervalo=' +
      linhas.length,
  )

  return e.json(200, {
    success: true,
    deliberacaoId: deliberacaoId,
    votos: linhas,
    total: linhas.length,
  })
})

routerAdd('GET', '/backend/v1/relatorios/mapa-consolidado', (e) => {
  if (!e.auth) {
    throw new ForbiddenError('Usuário não autenticado')
  }

  const deliberacaoId = (e.requestInfo().query.deliberacaoId || '').trim()
  if (!deliberacaoId) {
    throw new BadRequestError('deliberacaoId é obrigatório')
  }

  let delib
  try {
    delib = e.app.findRecordById('deliberacoes', deliberacaoId)
  } catch (_) {
    throw new NotFoundError('Deliberação não encontrada')
  }

  const isNominal = delib.getString('tipo_cedula') === 'nominal'

  // ── Helpers INLINE ──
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

  // ── Unidades ativas (elegíveis) ──
  const unidadesAtivas = e.app.findRecordsByFilter('unidades', 'ativo = true', 'created', 1000, 0)

  // ── Sessões (art. 1.353) ──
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
        titulo: s.getString('titulo') || '',
        abertura: (s.getString('abertura_em') || '').replace('T', ' ').substring(0, 19),
        encerramento: (s.getString('encerramento_em') || '').replace('T', ' ').substring(0, 19),
      })
    }
  } catch (errSessoes) {
    console.log('[relatorios_sessoes] Aviso ao carregar sessões: ' + errSessoes)
  }
  sessoesDaDelib.sort(function (a, b) {
    return a.abertura < b.abertura ? -1 : a.abertura > b.abertura ? 1 : 0
  })

  function classificarJanela(ts) {
    for (let s of sessoesDaDelib) {
      if (s.abertura && s.encerramento && ts >= s.abertura && ts <= s.encerramento) {
        return { dentro: true, sessaoId: s.id, intervalo_entre: '' }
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
    return { dentro: false, sessaoId: '', intervalo_entre: rotulo }
  }

  // ── Itens deliberativos (informativo fica FORA da apuração — v0.0.286) ──
  const itens = e.app.findRecordsByFilter(
    'itens_pauta',
    'deliberacao = {:delib}',
    'ordem',
    100,
    0,
    { delib: deliberacaoId },
  )
  const itensDeliberativos = {}
  const tituloItemCache = {}
  for (let it of itens) {
    if (it.getBool('informativo')) continue
    itensDeliberativos[it.id] = true
    tituloItemCache[it.id] = it.getString('titulo') || ''
  }

  // ── Cédulas + comprovantes ──
  const cedulas = e.app.findRecordsByFilter(
    'cedulas',
    'deliberacao = {:delib}',
    'created',
    5000,
    0,
    { delib: deliberacaoId },
  )
  const comprovantes = e.app.findRecordsByFilter(
    'comprovantes',
    'deliberacao = {:delib}',
    'created',
    5000,
    0,
    { delib: deliberacaoId },
  )
  const unidadePorRecibo = {}
  for (let cp of comprovantes) {
    const cod = (cp.getString('codigo_conferencia') || '').trim().toUpperCase()
    if (cod) unidadePorRecibo[cod] = cp.getString('unidade') || ''
  }

  // ── Dedupe (l.248-287 do apuracao_boletim): só cédulas com unidade_hash ──
  // e de itens deliberativos participam; a última NÃO anulada de cada unidade
  // vige (independente do item — o voto final da unidade é o mais recente).
  const cedulasPorUnidade = {}
  for (let c of cedulas) {
    if (!itensDeliberativos[c.getString('item')]) continue
    const uHash = (c.getString('unidade_hash') || '').trim()
    if (!uHash) continue
    if (!cedulasPorUnidade[uHash]) cedulasPorUnidade[uHash] = []
    cedulasPorUnidade[uHash].push(c)
  }
  const ultimaValidaPorUnidade = {}
  for (const uHash in cedulasPorUnidade) {
    const fila = cedulasPorUnidade[uHash]
    for (let i = fila.length - 1; i >= 0; i--) {
      if (!fila[i].getBool('anulada')) {
        ultimaValidaPorUnidade[uHash] = fila[i]
        break
      }
    }
  }

  // ── Rótulos de unidade ──
  const rotuloUnidadeCache = {}
  function rotuloUnidade(unidadeId) {
    if (!unidadeId) return ''
    if (rotuloUnidadeCache[unidadeId] !== undefined) return rotuloUnidadeCache[unidadeId]
    try {
      const u = e.app.findRecordById('unidades', unidadeId)
      const ident = u.getString('identificador') || ''
      const bloco = u.getString('bloco') || ''
      const rotulo = bloco ? ident + ' · Bl. ' + bloco : ident
      rotuloUnidadeCache[unidadeId] = rotulo
      return rotulo
    } catch (_) {
      rotuloUnidadeCache[unidadeId] = ''
      return ''
    }
  }

  // ── Montagem das linhas por unidade ──
  const totalUnidades = unidadesAtivas.length
  const linhas = []
  let totalFracoes = 0
  let favoraveis = 0
  let contrarios = 0
  let abstencoes = 0

  for (let u of unidadesAtivas) {
    const unidadeId = u.id
    const pesoVoto = u.getInt('peso_voto') || 1
    totalFracoes += pesoVoto

    // unidade_hash desta unidade: nominal → 'UNIDADE_'+id; secreta → sha256
    // saltado com a deliberação (MESMO cálculo do voto_registrar l.370-374)
    const unidadeHash = isNominal
      ? 'UNIDADE_' + unidadeId
      : $security.sha256('SIGILO:' + deliberacaoId + ':' + unidadeId)

    const cedula = ultimaValidaPorUnidade[unidadeHash] || null

    let votoFinal = ''
    let canal = '—'
    let dataHora = ''
    let origem = ''
    let sessaoId = ''
    let sessaoTitulo = ''
    let intervaloEntre = ''

    if (cedula) {
      votoFinal = (cedula.getString('opcao') || '').toLowerCase()
      const recibo = (cedula.getString('recibo_codigo') || '').trim().toUpperCase()
      canal = unidadePorRecibo[recibo] ? 'Remoto (urna eletrônica)' : 'Lançamento manual'
      dataHora = cedula.getString('timestamp') || ''

      let origemCed = (cedula.getString('origem') || '').trim()
      intervaloEntre = (cedula.getString('intervalo_entre') || '').trim()
      if (origemCed !== 'sessao' && origemCed !== 'intervalo') {
        const tsCed = (dataHora || '').replace('T', ' ').substring(0, 19)
        const cls = classificarJanela(tsCed)
        origemCed = cls.dentro ? 'sessao' : 'intervalo'
        if (!intervaloEntre) intervaloEntre = cls.intervalo_entre
      }
      origem = origemCed
      sessaoId = cedula.getString('sessao') || ''
      if (sessaoId) {
        for (let s of sessoesDaDelib) {
          if (s.id === sessaoId) sessaoTitulo = s.titulo || ''
        }
      }
    }

    if (votoFinal === 'favoravel') favoraveis += 1
    else if (votoFinal === 'contrario') contrarios += 1
    else if (votoFinal === 'abstencao') abstencoes += 1

    linhas.push({
      unidadeId: unidadeId,
      rotuloUnidade: rotuloUnidade(unidadeId),
      fracaoIdeal: pesoVoto,
      votoFinal: votoFinal,
      canal: canal,
      dataHora: dataHora,
      origem: origem,
      sessaoId: sessaoId,
      sessaoTitulo: sessaoTitulo,
      intervaloEntre: intervaloEntre,
      item: cedula ? cedula.getString('item') || '' : '',
      rotuloItem: cedula ? tituloItemCache[cedula.getString('item')] || '' : '',
    })
  }

  // ── Lançamentos físicos (apuracao_boletim v0.0.332/0065): agregados dos
  // itens deliberativos entram nos TOTAIS (não há unidade associada) ──
  let fisicoFavoraveis = 0
  let fisicoContrarios = 0
  let fisicoAbstencoes = 0
  try {
    const lancs = e.app.findRecordsByFilter(
      'lancamentos_fisicos',
      'deliberacao = {:delib}',
      '-created',
      500,
      0,
      { delib: deliberacaoId },
    )
    for (let l of lancs) {
      if (!itensDeliberativos[l.getString('item')]) continue
      const modoLanc = (l.getString('modo') || '').trim()
      // modo 'individual': 1 lançamento = 1 voto da unidade naquela opção (0065)
      if (modoLanc === 'individual') {
        const opcaoLanc = (l.getString('opcao') || '').toLowerCase()
        if (opcaoLanc === 'favoravel') fisicoFavoraveis += 1
        else if (opcaoLanc === 'contrario') fisicoContrarios += 1
        else if (opcaoLanc === 'abstencao') fisicoAbstencoes += 1
        continue
      }
      // modo 'totais' E legado modo='' COM valores (regra v0.0.332)
      const fav = Math.max(0, Math.round(l.getInt('favoraveis') || 0))
      const con = Math.max(0, Math.round(l.getInt('contrarios') || 0))
      const abs = Math.max(0, Math.round(l.getInt('abstencoes') || 0))
      if (fav > 0 || con > 0 || abs > 0) {
        fisicoFavoraveis += fav
        fisicoContrarios += con
        fisicoAbstencoes += abs
      }
    }
  } catch (errLanc) {
    console.log('[relatorios_sessoes] Aviso ao carregar lancamentos_fisicos: ' + errLanc)
  }

  const naoVotantes = Math.max(
    0,
    totalUnidades -
      (favoraveis +
        contrarios +
        abstencoes +
        fisicoFavoraveis +
        fisicoContrarios +
        fisicoAbstencoes),
  )

  function percentual(part, total) {
    if (!total) return '0,00'
    const centesimos = Math.round((part * 100 * 100) / total)
    const inteira = Math.floor(centesimos / 100)
    const dec = centesimos % 100
    return inteira + ',' + (dec < 10 ? '0' + dec : String(dec))
  }

  // Quórum de 2/3 em INTEIROS (teto(2×total÷3) — sem ponto flutuante):
  // 52 → 104 → floor(104/3)=34, 104%3≠0 → 35. Mesma aritmética do
  // apuracao_boletim v0.0.376 (l.596-598).
  const doVezTres = totalUnidades * 2
  const quorumExigido =
    doVezTres === 0 ? 0 : Math.floor(doVezTres / 3) + (doVezTres % 3 === 0 ? 0 : 1)
  const resultadoAtingido = quorumExigido > 0 && favoraveis >= quorumExigido

  // Presenças por sessão (leitura) — prova observável do quórum de cada sessão
  const presencasPorSessao = {}
  try {
    const pres = e.app.findRecordsByFilter(
      'presencas',
      'deliberacao = {:delib}',
      'created',
      1000,
      0,
      {
        delib: deliberacaoId,
      },
    )
    for (let p of pres) {
      const sid = p.getString('sessao') || ''
      if (!sid) continue
      if (!presencasPorSessao[sid]) {
        presencasPorSessao[sid] = { presencial: 0, remoto: 0, total: 0 }
      }
      const ehPresencial = p.getString('tipo') === 'presencial'
      if (ehPresencial) presencasPorSessao[sid].presencial += 1
      else presencasPorSessao[sid].remoto += 1
      presencasPorSessao[sid].total += 1
    }
  } catch (errPres) {
    console.log('[relatorios_sessoes] Aviso ao carregar presencas: ' + errPres)
  }

  console.log(
    '[relatorios_sessoes v0.0.380] mapa-consolidado delib=' +
      deliberacaoId +
      ' unidades=' +
      totalUnidades +
      ' fav=' +
      favoraveis +
      ' con=' +
      contrarios +
      ' abs=' +
      abstencoes +
      ' fisico(fav/con/abs)=' +
      fisicoFavoraveis +
      '/' +
      fisicoContrarios +
      '/' +
      fisicoAbstencoes +
      ' naoVot=' +
      naoVotantes +
      ' quorum=' +
      quorumExigido +
      ' atingido=' +
      resultadoAtingido,
  )

  return e.json(200, {
    success: true,
    deliberacaoId: deliberacaoId,
    linhas: linhas,
    totais: {
      totalUnidades: totalUnidades,
      totalFracoes: totalFracoes,
      favoraveis: favoraveis,
      contrarios: contrarios,
      abstencoes: abstencoes,
      fisicoFavoraveis: fisicoFavoraveis,
      fisicoContrarios: fisicoContrarios,
      fisicoAbstencoes: fisicoAbstencoes,
      naoVotantes: naoVotantes,
      percentualFavoraveisUnidades: percentual(favoraveis, totalUnidades),
      percentualContrariosUnidades: percentual(contrarios, totalUnidades),
      percentualAbstencoesUnidades: percentual(abstencoes, totalUnidades),
      percentualFavoraveisFracoes: percentual(favoraveis, totalFracoes),
      percentualContrariosFracoes: percentual(contrarios, totalFracoes),
      percentualAbstencoesFracoes: percentual(abstencoes, totalFracoes),
      quorumExigido: quorumExigido,
      resultadoAtingido: resultadoAtingido,
    },
    presencasPorSessao: presencasPorSessao,
  })
})
