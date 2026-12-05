/// <reference path="../pb_data/types.d.ts" />
/**
 * Hook de lançamento manual pela mesa
 *
 * - GET  /backend/v1/votos/lancamento-fisico/:deliberacaoId → lista lançamentos
 * - POST /backend/v1/votos/lancamento-fisico               → cria/atualiza lançamento
 * - POST /backend/v1/votos/lancamento-individual           → voto individual por unidade (0065)
 *
 * Regras:
 * - Só mesa/admin (via auth).
 * - Deliberação deve estar EM_VOTACAO ou APURADA (permitido corrigir até publicar).
 * - Trilha de auditoria: guarda valores anteriores em valores_anteriores (JSON)
 *   e registra evento lancamento_fisico na auditoria_events (com hash encadeado).
 * - A consolidação digital + físico é feita na leitura (boletim): soma das cédulas
 *   da urna + lancamentos_fisicos do item.
 * - Migration 0055 (modo eleição 0054): item de eleição lança contagem por
 *   candidato em votos_por_candidato (array de números, índice = candidato).
 * - Migration 0065: voto individual por unidade — lancamentos_fisicos com
 *   modo='individual', unidade + unidade_presenca (presença da assembleia) +
 *   opcao (favoravel/contrario/abstencao) ou candidato_indice. Cada unidade vota
 *   UMA vez por item (segundo lançamento da mesma unidade+item é recusado).
 * - Migration 0067: lançamento RETROATIVO com status PUBLICADA — só quando
 *   retroativo=true E justificativa >= 10 caracteres (campos retroativo e
 *   retroativo_justificativa em lancamentos_fisicos; trilha em auditoria_events
 *   com evento lancamento_fisico_registrado/alterado_retroativo).
 */

// NOTA (JSVM/goja): todas as auxiliares vivem DENTRO de cada callback
// routerAdd — nada em top-level do pb_hooks (gera ReferenceError).

routerAdd('GET', '/backend/v1/votos/lancamento-fisico/{deliberacaoId}', (e) => {
  const auth = e.auth
  if (!auth || !['mesa', 'admin'].includes(auth.getString('role'))) {
    return e.json(403, { success: false, message: 'Acesso restrito à mesa/admin.' })
  }
  const deliberacaoId = e.request.pathValue('deliberacaoId')
  let lancamentos
  try {
    lancamentos = e.app.findRecordsByFilter(
      'lancamentos_fisicos',
      'deliberacao = {:delib}',
      '-created',
      500,
      0,
      { delib: deliberacaoId },
    )
  } catch (err) {
    return e.json(500, {
      success: false,
      message: 'Erro ao buscar lançamentos: ' + (err?.message || ''),
    })
  }
  // Helper inline: lê votos_por_candidato (JSON array de números, 0055)
  function lerPorCandidato(l) {
    try {
      const arr = JSON.parse(l.getString('votos_por_candidato') || '[]')
      return Array.isArray(arr) ? arr : []
    } catch (_) {
      return []
    }
  }
  const lista = lancamentos.map((l) => ({
    id: l.id,
    deliberacao: l.getString('deliberacao'),
    item: l.getString('item'),
    modo: l.getString('modo') || 'totais',
    unidade: l.getString('unidade') || '',
    unidade_presenca: l.getString('unidade_presenca') || '',
    opcao: l.getString('opcao') || '',
    candidato_indice: l.getInt('candidato_indice') || 0,
    favoraveis: l.getInt('favoraveis'),
    contrarios: l.getInt('contrarios'),
    abstencoes: l.getInt('abstencoes'),
    votos_por_candidato: lerPorCandidato(l),
    lancado_por: l.getString('lancado_por'),
    lancado_por_id: l.getString('lancado_por_id') || '',
    valores_anteriores: l.getString('valores_anteriores') || '',
    observacao: l.getString('observacao') || '',
    retroativo: l.getBool('retroativo'),
    retroativo_justificativa: l.getString('retroativo_justificativa') || '',
    created: l.getString('created'),
    updated: l.getString('updated'),
  }))
  return e.json(200, { success: true, lancamentos: lista })
})

routerAdd('POST', '/backend/v1/votos/lancamento-fisico', (e) => {
  // Helper inline: trilha de auditoria com hash encadeado (mesma mecânica dos
  // demais hooks — registrarAuditoriaLanc é redefinida em cada callback).
  function registrarAuditoriaLanc(app, dados) {
    try {
      const audCol = app.findCollectionByNameOrId('auditoria_events')
      let ultimoHash = '0000000000000000000000000000000000000000000000000000000000000000'
      let proximoSeq = 1
      try {
        const ultimos = app.findRecordsByFilter('auditoria_events', '', '-sequencial', 1, 0)
        if (ultimos && ultimos.length > 0) {
          const u = ultimos[0]
          ultimoHash = u.getString('hash_evento') || ultimoHash
          proximoSeq = (u.getInt('sequencial') || 0) + 1
        }
      } catch (_) {}
      const payload = JSON.stringify({
        evento: dados.evento,
        data_hora: dados.data_hora || new Date().toISOString(),
        unidade: dados.unidade || '',
        fator: dados.fator || '',
        dispositivo: dados.dispositivo || '',
        sequencial: proximoSeq,
        hash_anterior: ultimoHash,
      })
      const hashEvento = $security.sha256(ultimoHash + ':' + payload)
      const rec = new Record(audCol)
      rec.set('evento', dados.evento)
      rec.set(
        'data_hora',
        dados.data_hora || new Date().toISOString().replace('T', ' ').substring(0, 19),
      )
      if (dados.unidade) rec.set('unidade', dados.unidade)
      rec.set('fator', dados.fator || 'sistema')
      rec.set('dispositivo', dados.dispositivo || 'servidor')
      rec.set('sequencial', proximoSeq)
      rec.set('hash_evento', hashEvento)
      rec.set('hash_anterior', ultimoHash)
      app.save(rec)
    } catch (err) {
      console.log('Erro ao registrar auditoria interna:', err)
    }
  }

  const auth = e.auth
  if (!auth || !['mesa', 'admin'].includes(auth.getString('role'))) {
    return e.json(403, { success: false, message: 'Acesso restrito à mesa/admin.' })
  }

  const body = e.requestInfo().body || {}
  const deliberacaoId = (body.deliberacaoId || '').trim()
  const itemId = (body.itemId || '').trim()
  const favoraveis = Number(body.favoraveis || 0)
  const contrarios = Number(body.contrarios || 0)
  const abstencoes = Number(body.abstencoes || 0)
  const observacao = (body.observacao || '').trim()

  // Migration 0055: contagem por candidato (item do modo eleição, 0054)
  let votosPorCandidato = []
  if (body.votosPorCandidato !== undefined && body.votosPorCandidato !== null) {
    if (!Array.isArray(body.votosPorCandidato)) {
      return e.json(400, {
        success: false,
        message: 'votosPorCandidato deve ser um array de números inteiros não negativos.',
      })
    }
    votosPorCandidato = body.votosPorCandidato
    for (let vc of votosPorCandidato) {
      const n = Number(vc || 0)
      if (!Number.isInteger(n) || n < 0) {
        return e.json(400, {
          success: false,
          message: 'votosPorCandidato deve conter apenas inteiros não negativos.',
        })
      }
    }
    votosPorCandidato = votosPorCandidato.map((vc) => Number(vc || 0))
  }

  if (!deliberacaoId || !itemId) {
    return e.json(400, { success: false, message: 'deliberacaoId e itemId são obrigatórios.' })
  }
  if (
    !Number.isInteger(favoraveis) ||
    !Number.isInteger(contrarios) ||
    !Number.isInteger(abstencoes) ||
    favoraveis < 0 ||
    contrarios < 0 ||
    abstencoes < 0
  ) {
    return e.json(400, { success: false, message: 'Totais devem ser inteiros não negativos.' })
  }

  let delib
  try {
    delib = e.app.findRecordById('deliberacoes', deliberacaoId)
  } catch (_) {
    return e.json(404, { success: false, message: 'Deliberação não encontrada.' })
  }
  const status = delib.getString('status')

  // Migration 0067 — lançamento RETROATIVO em assembleia já PUBLICADA:
  // exige explicitamente retroativo=true E justificativa de no mínimo 10
  // caracteres. Sem isso, o bloqueio de PUBLICADA segue valendo.
  const retroativo = body.retroativo === true || body.retroativo === 'true'
  const justificativaRetro = (body.retroativoJustificativa || '').trim()
  if (retroativo && justificativaRetro.length < 10) {
    return e.json(400, {
      success: false,
      message: 'Justificativa obrigatória no lançamento retroativo (mínimo 10 caracteres).',
      codigo: 'JUSTIFICATIVA_CURTA',
    })
  }
  if (status === 'PUBLICADA' && !retroativo) {
    return e.json(400, {
      success: false,
      message:
        'Assembleia PUBLICADA: lance como "Lançamento retroativo" informando a justificativa obrigatória.',
      codigo: 'RETROATIVO_OBRIGATORIO',
    })
  }
  if (!['EM_VOTACAO', 'APURADA', 'ABERTA', 'PUBLICADA'].includes(status)) {
    return e.json(400, {
      success: false,
      message:
        'Lançamento só é permitido com deliberação aberta, em votação, apurada (antes de publicar) ou publicada (modo retroativo).',
    })
  }

  let itemRec
  try {
    itemRec = e.app.findRecordById('itens_pauta', itemId)
  } catch (_) {
    return e.json(404, { success: false, message: 'Item de pauta não encontrado.' })
  }
  if (itemRec.getString('deliberacao') !== deliberacaoId) {
    return e.json(400, { success: false, message: 'Item não pertence a esta deliberação.' })
  }
  if (status === 'PUBLICADA' && itemRec.getBool('informativo')) {
    return e.json(400, {
      success: false,
      message: 'Item informativo (não deliberativo) não recebe voto — nem retroativo.',
      codigo: 'ITEM_INFORMATIVO',
    })
  }

  // Validação eleição: array deve ter um valor por candidato
  let candidatosItem = []
  if (itemRec.getString('tipo_eleicao') === 'eleicao') {
    try {
      candidatosItem = JSON.parse(itemRec.getString('candidatos_eleicao') || '[]') || []
    } catch (_) {
      candidatosItem = []
    }
    if (!Array.isArray(candidatosItem)) candidatosItem = []
    if (votosPorCandidato.length > 0 && votosPorCandidato.length !== candidatosItem.length) {
      return e.json(400, {
        success: false,
        message:
          'votosPorCandidato deve ter exatamente ' +
          candidatosItem.length +
          ' valores (um por candidato).',
      })
    }
  } else if (votosPorCandidato.length > 0) {
    return e.json(400, {
      success: false,
      message: 'votosPorCandidato só é permitido em item do modo eleição.',
    })
  }

  let lancExistente = null
  try {
    const existentes = e.app.findRecordsByFilter(
      'lancamentos_fisicos',
      'deliberacao = {:delib} && item = {:item}',
      '-created',
      1,
      0,
      { delib: deliberacaoId, item: itemId },
    )
    if (existentes && existentes.length > 0) lancExistente = existentes[0]
  } catch (_) {}

  // Helper inline: lê votos_por_candidato anteriores (auditoria, 0055)
  function lerPorCandidatoAnterior(lanc) {
    try {
      const arr = JSON.parse(lanc.getString('votos_por_candidato') || '[]')
      return Array.isArray(arr) ? arr : []
    } catch (_) {
      return []
    }
  }

  const valoresAnteriores = lancExistente
    ? JSON.stringify({
        favoraveis: lancExistente.getInt('favoraveis'),
        contrarios: lancExistente.getInt('contrarios'),
        abstencoes: lancExistente.getInt('abstencoes'),
        votos_por_candidato: lerPorCandidatoAnterior(lancExistente),
        lancado_por: lancExistente.getString('lancado_por'),
        atualizado_em: new Date().toISOString(),
      })
    : ''

  // Helper inline: rótulo do fator de auditoria
  function rotuloFator() {
    const prefixo = retroativo
      ? 'LANÇAMENTO RETROATIVO (assembleia PUBLICADA) — '
      : 'Lançamento manual pela mesa — '
    if (itemRec.getString('tipo_eleicao') === 'eleicao' && votosPorCandidato.length > 0) {
      let det = ''
      for (let i = 0; i < votosPorCandidato.length; i++) {
        const nomeCand =
          candidatosItem[i] && typeof candidatosItem[i] === 'object'
            ? candidatosItem[i].nome || '?'
            : '?'
        det += (det ? '; ' : '') + nomeCand + '=' + votosPorCandidato[i]
      }
      return (
        prefixo +
        'item "' +
        itemRec.getString('titulo') +
        '" (por candidato: ' +
        det +
        ')' +
        (retroativo ? ' — justificativa: ' + justificativaRetro : '')
      )
    }
    return (
      prefixo +
      'item "' +
      itemRec.getString('titulo') +
      '" (F:' +
      favoraveis +
      ' C:' +
      contrarios +
      ' A:' +
      abstencoes +
      ')' +
      (retroativo ? ' — justificativa: ' + justificativaRetro : '')
    )
  }

  e.app.runInTransaction((txApp) => {
    let rec
    if (lancExistente) {
      rec = lancExistente
    } else {
      rec = new Record(txApp.findCollectionByNameOrId('lancamentos_fisicos'))
      rec.set('deliberacao', deliberacaoId)
      rec.set('item', itemId)
    }
    rec.set('modo', 'totais')
    rec.set('favoraveis', favoraveis)
    rec.set('contrarios', contrarios)
    rec.set('abstencoes', abstencoes)
    if (itemRec.getString('tipo_eleicao') === 'eleicao' && votosPorCandidato.length > 0) {
      rec.set('votos_por_candidato', JSON.stringify(votosPorCandidato))
    }
    rec.set('lancado_por', auth.getString('name') || auth.email() || auth.id)
    rec.set('lancado_por_id', auth.id)
    rec.set('valores_anteriores', valoresAnteriores)
    rec.set('observacao', observacao)
    rec.set('retroativo', retroativo)
    rec.set('retroativo_justificativa', retroativo ? justificativaRetro : '')
    rec.set('atualizado_em', new Date().toISOString())
    txApp.save(rec)

    registrarAuditoriaLanc(txApp, {
      evento: lancExistente
        ? retroativo
          ? 'lancamento_fisico_alterado_retroativo'
          : 'lancamento_fisico_alterado'
        : retroativo
          ? 'lancamento_fisico_registrado_retroativo'
          : 'lancamento_fisico_registrado',
      unidade: '',
      fator: rotuloFator(),
      dispositivo: 'painel-mesa',
    })
  })

  return e.json(200, {
    success: true,
    message: lancExistente
      ? 'Lançamento atualizado (valores anteriores preservados na auditoria).'
      : retroativo
        ? 'Lançamento retroativo registrado com trilha de auditoria.'
        : 'Lançamento registrado.',
  })
})

/**
 * 0065 — POST /backend/v1/votos/lancamento-individual
 * Voto físico INDIVIDUAL de uma unidade (voto corretivo, presença em papel).
 * Grava um lancamentos_fisicos com modo='individual', unidade + presença e a
 * opção votada. Uma unidade vota UMA vez por item (duplicidade recusada).
 */
routerAdd('POST', '/backend/v1/votos/lancamento-individual', (e) => {
  // Helper inline: trilha de auditoria com hash encadeado
  function registrarAuditoriaLanc(app, dados) {
    try {
      const audCol = app.findCollectionByNameOrId('auditoria_events')
      let ultimoHash = '0000000000000000000000000000000000000000000000000000000000000000'
      let proximoSeq = 1
      try {
        const ultimos = app.findRecordsByFilter('auditoria_events', '', '-sequencial', 1, 0)
        if (ultimos && ultimos.length > 0) {
          const u = ultimos[0]
          ultimoHash = u.getString('hash_evento') || ultimoHash
          proximoSeq = (u.getInt('sequencial') || 0) + 1
        }
      } catch (_) {}
      const payload = JSON.stringify({
        evento: dados.evento,
        data_hora: dados.data_hora || new Date().toISOString(),
        unidade: dados.unidade || '',
        fator: dados.fator || '',
        dispositivo: dados.dispositivo || '',
        sequencial: proximoSeq,
        hash_anterior: ultimoHash,
      })
      const hashEvento = $security.sha256(ultimoHash + ':' + payload)
      const rec = new Record(audCol)
      rec.set('evento', dados.evento)
      rec.set(
        'data_hora',
        dados.data_hora || new Date().toISOString().replace('T', ' ').substring(0, 19),
      )
      if (dados.unidade) rec.set('unidade', dados.unidade)
      rec.set('fator', dados.fator || 'sistema')
      rec.set('dispositivo', dados.dispositivo || 'servidor')
      rec.set('sequencial', proximoSeq)
      rec.set('hash_evento', hashEvento)
      rec.set('hash_anterior', ultimoHash)
      app.save(rec)
    } catch (err) {
      console.log('Erro ao registrar auditoria interna:', err)
    }
  }

  const auth = e.auth
  if (!auth || !['mesa', 'admin'].includes(auth.getString('role'))) {
    return e.json(403, { success: false, message: 'Acesso restrito à mesa/admin.' })
  }

  const body = e.requestInfo().body || {}
  const deliberacaoId = (body.deliberacaoId || '').trim()
  const itemId = (body.itemId || '').trim()
  const unidadeId = (body.unidadeId || '').trim()
  const presenciaId = (body.presencaId || '').trim()
  const opcao = (body.opcao || '').trim().toLowerCase()
  const candidatoIndice = Number(body.candidatoIndice !== undefined ? body.candidatoIndice : -1)
  const observacao = (body.observacao || '').trim()

  if (!deliberacaoId || !itemId || !unidadeId || !presenciaId) {
    return e.json(400, {
      success: false,
      message: 'deliberacaoId, itemId, unidadeId e presenciaId são obrigatórios.',
    })
  }
  if (!['favoravel', 'contrario', 'abstencao', 'candidato'].includes(opcao)) {
    return e.json(400, {
      success: false,
      message: 'opcao deve ser favoravel, contrario, abstencao ou candidato.',
    })
  }

  let delib
  try {
    delib = e.app.findRecordById('deliberacoes', deliberacaoId)
  } catch (_) {
    return e.json(404, { success: false, message: 'Deliberação não encontrada.' })
  }
  const status = delib.getString('status')

  // Migration 0067: lançamento retroativo em assembleia PUBLICADA
  const retroativoInd = body.retroativo === true || body.retroativo === 'true'
  const justRetroInd = (body.retroativoJustificativa || '').trim()
  if (retroativoInd && justRetroInd.length < 10) {
    return e.json(400, {
      success: false,
      message: 'Justificativa obrigatória no lançamento retroativo (mínimo 10 caracteres).',
      codigo: 'JUSTIFICATIVA_CURTA',
    })
  }
  if (status === 'PUBLICADA' && !retroativoInd) {
    return e.json(400, {
      success: false,
      message:
        'Assembleia PUBLICADA: lance como "Lançamento retroativo" informando a justificativa obrigatória.',
      codigo: 'RETROATIVO_OBRIGATORIO',
    })
  }
  if (!['EM_VOTACAO', 'APURADA', 'ABERTA', 'PUBLICADA'].includes(status)) {
    return e.json(400, {
      success: false,
      message:
        'Lançamento individual só é permitido com deliberação aberta, em votação, apurada (antes de publicar) ou publicada (modo retroativo).',
    })
  }

  let itemRec
  try {
    itemRec = e.app.findRecordById('itens_pauta', itemId)
  } catch (_) {
    return e.json(404, { success: false, message: 'Item de pauta não encontrado.' })
  }
  if (itemRec.getString('deliberacao') !== deliberacaoId) {
    return e.json(400, { success: false, message: 'Item não pertence a esta deliberação.' })
  }
  // Item informativo (0063) não recebe voto — nem individual
  if (itemRec.getBool('informativo')) {
    return e.json(400, {
      success: false,
      message: 'Item informativo (não deliberativo) não recebe voto.',
    })
  }

  // Candidato: índice válido obrigatório
  let candidatosItem = []
  const ehEleicao = itemRec.getString('tipo_eleicao') === 'eleicao'
  if (ehEleicao) {
    try {
      candidatosItem = JSON.parse(itemRec.getString('candidatos_eleicao') || '[]') || []
    } catch (_) {
      candidatosItem = []
    }
    if (!Array.isArray(candidatosItem)) candidatosItem = []
    if (opcao === 'candidato') {
      if (!Number.isInteger(candidatoIndice) || candidatoIndice < 0) {
        return e.json(400, { success: false, message: 'candidatoIndice inválido.' })
      }
      if (candidatoIndice >= candidatosItem.length) {
        return e.json(400, { success: false, message: 'Candidato inexistente neste item.' })
      }
    }
  } else if (opcao === 'candidato') {
    return e.json(400, {
      success: false,
      message: 'Voto por candidato só em item do modo eleição.',
    })
  }

  // Unidade e presença: a presença deve pertencer à assembleia E à unidade
  let unidadeRec
  try {
    unidadeRec = e.app.findRecordById('unidades', unidadeId)
  } catch (_) {
    return e.json(404, { success: false, message: 'Unidade não encontrada.' })
  }
  let presenzaRec
  try {
    presenzaRec = e.app.findRecordById('presencas', presenciaId)
  } catch (_) {
    return e.json(404, { success: false, message: 'Presença não encontrada.' })
  }
  if (presenzaRec.getString('deliberacao') !== deliberacaoId) {
    return e.json(400, { success: false, message: 'Presença não pertence a esta deliberação.' })
  }
  if (presenzaRec.getString('unidade') !== unidadeId) {
    return e.json(400, { success: false, message: 'Presença não pertence a esta unidade.' })
  }

  // Uma unidade vota UMA vez por item — duplicidade recusada (voto duplo)
  let existente = null
  try {
    const dup = e.app.findRecordsByFilter(
      'lancamentos_fisicos',
      "deliberacao = {:delib} && item = {:item} && modo = 'individual' && unidade = {:unid}",
      '-created',
      1,
      0,
      { delib: deliberacaoId, item: itemId, unid: unidadeId },
    )
    if (dup && dup.length > 0) existente = dup[0]
  } catch (_) {}

  if (existente) {
    const opcaoAnterior = existente.getString('opcao') || ''
    return e.json(409, {
      success: false,
      message:
        'Esta unidade já tem voto individual lançado neste item (' +
        opcaoAnterior +
        '). Cada unidade vota uma única vez por item.',
      codigo: 'VOTO_DUPLICADO',
      lancamentoId: existente.id,
    })
  }

  e.app.runInTransaction((txApp) => {
    const col = txApp.findCollectionByNameOrId('lancamentos_fisicos')
    const rec = new Record(col)
    rec.set('deliberacao', deliberacaoId)
    rec.set('item', itemId)
    rec.set('modo', 'individual')
    rec.set('unidade', unidadeId)
    rec.set('unidade_presenca', presenciaId)
    rec.set('opcao', opcao)
    if (opcao === 'candidato') rec.set('candidato_indice', candidatoIndice)
    rec.set('favoraveis', 0)
    rec.set('contrarios', 0)
    rec.set('abstencoes', 0)
    rec.set('lancado_por', auth.getString('name') || auth.email() || auth.id)
    rec.set('lancado_por_id', auth.id)
    rec.set('observacao', observacao)
    rec.set('retroativo', retroativoInd)
    rec.set('retroativo_justificativa', retroativoInd ? justRetroInd : '')
    rec.set('atualizado_em', new Date().toISOString())
    txApp.save(rec)

    // Rótulo da auditoria: quem, quando, unidade, item, opção, observação
    let rotuloOpcao = opcao
    if (opcao === 'candidato' && candidatosItem[candidatoIndice]) {
      rotuloOpcao =
        'candidato: ' +
        (typeof candidatosItem[candidatoIndice] === 'object'
          ? candidatosItem[candidatoIndice].nome || '?'
          : '?')
    }
    registrarAuditoriaLanc(txApp, {
      evento: retroativoInd
        ? 'lancamento_fisico_registrado_retroativo'
        : 'lancamento_individual_registrado',
      unidade: unidadeId,
      fator:
        (retroativoInd ? 'LANÇAMENTO RETROATIVO (assembleia PUBLICADA) — ' : '') +
        'Lançamento individual pela mesa — item "' +
        itemRec.getString('titulo') +
        '" — unidade ' +
        (unidadeRec.getString('identificador') || unidadeId) +
        ' — opção: ' +
        rotuloOpcao +
        (observacao ? ' — obs.: ' + observacao : '') +
        (retroativoInd ? ' — justificativa: ' + justRetroInd : ''),
      dispositivo: 'painel-mesa',
    })
  })

  return e.json(200, {
    success: true,
    message: 'Voto individual registrado para a unidade e somado à apuração.',
  })
})
