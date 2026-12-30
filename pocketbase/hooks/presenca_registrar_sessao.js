/**
 * Hook POST /backend/v1/presencas/registrar-sessao — lançamento de presença POR SESSÃO
 * (art. 1.353 §§ 1º-3º CC — sessões permanentes).
 * =============================================================================
 * Fluxo OFICIAL da UI (/mesa/presenca, botão "Registrar presença em sessão") para
 * registrar presença presencial numa sessão, INCLUSIVE retroativa (sessão já
 * encerrada), com checkbox de lançamento retroativo + justificativa obrigatória.
 *
 * Casos tratados:
 *  - Sem presença anterior da unidade: CREATE com sessao vinculada.
 *  - Já tem presença na MESMA sessão: erro amigável (nada muda).
 *  - Já tem presença em OUTRA sessão (ou legada sem sessão): CREATE de um NOVO
 *    registro com a sessão alvo — permitido pelo índice novo
 *    idx_presencas_delib_unidade_sessao (migration 0087). O registro antigo NUNCA
 *    é alterado nem deletado (regra permanente: dados gravados não são alterados).
 *
 * Auditoria: evento encadeado 'presenca_vinculada_sessao' (valor já presente no
 * select desde a migration 0082) — append-only, hash sequencial no FIM da cadeia,
 * com justificativa do operador no campo fator.
 *
 * Regras permanentes respeitadas: lançamento retroativo SÓ por este fluxo oficial
 * (UI + justificativa + auditoria); nenhum script one-off; nada é deletado.
 */

routerAdd('POST', '/backend/v1/presencas/registrar-sessao', (e) => {
  // ---------- helpers inline (JSVM/goja: auxiliares inline em cada callback) ----------
  function registrarAuditoria(app, dados) {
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

      const dataHora = new Date().toISOString().replace('T', ' ').substring(0, 19)
      const payload = JSON.stringify({
        evento: dados.evento,
        data_hora: dataHora,
        unidade: dados.unidade || '',
        fator: dados.fator || '',
        dispositivo: dados.dispositivo || '',
        sequencial: proximoSeq,
        hash_anterior: ultimoHash,
      })
      const hashEvento = $security.sha256(ultimoHash + ':' + payload)

      const rec = new Record(audCol)
      rec.set('evento', dados.evento)
      rec.set('data_hora', dataHora)
      if (dados.unidade) rec.set('unidade', dados.unidade)
      rec.set('fator', dados.fator || 'sistema')
      rec.set('dispositivo', dados.dispositivo || 'painel-mesa')
      rec.set('sequencial', proximoSeq)
      rec.set('hash_evento', hashEvento)
      rec.set('hash_anterior', ultimoHash)
      app.save(rec)
      return rec
    } catch (err) {
      console.log('Erro ao registrar auditoria em presenca_registrar_sessao:', err)
      return null
    }
  }

  function descricaoUnidade(unid) {
    if (!unid) return 'unidade desconhecida'
    const idf = unid.getString('identificador') || ''
    const bloco = unid.getString('bloco') || ''
    const resp = unid.getString('responsavel_nome') || ''
    let s = 'Unidade ' + idf
    if (bloco) s += '/' + bloco
    if (resp) s += ' (' + resp + ')'
    return s
  }

  // ---------- auth: só mesa/admin ----------
  const operador = e.auth
  if (!operador) {
    return e.json(403, { success: false, message: 'Acesso não autenticado.' })
  }
  const operadorRole = operador.getString('role')
  if (operadorRole !== 'mesa' && operadorRole !== 'admin') {
    return e.json(403, {
      success: false,
      message: 'Acesso restrito aos perfis de Mesa e Administrador.',
    })
  }

  const body = e.requestInfo().body || {}
  const deliberacaoId = (body.deliberacaoId || '').trim()
  const unidadeId = (body.unidadeId || '').trim()
  const sessaoId = (body.sessaoId || '').trim()
  const retroativo = !!body.retroativo
  const justificativa = ((body.justificativa || '') + '').trim()
  const dataHoraComparecimento = (body.dataHoraComparecimento || '').trim()
  // v0.0.454: forma pode ser presencial | remoto | procuracao (a opção 'remoto'
  // registra a presença já como participação pelo canal digital).
  const formaBruta = (body.forma || 'presencial') + ''
  const forma = formaBruta === 'procuracao' || formaBruta === 'remoto' ? formaBruta : 'presencial'
  const nomeProcurador = ((body.nomeProcurador || '') + '').trim().substring(0, 200)
  const cpfProcurador = ((body.cpfProcurador || '') + '').replace(/\D/g, '').substring(0, 11)

  // ---------- validações ----------
  if (!deliberacaoId || !unidadeId || !sessaoId) {
    return e.json(400, {
      success: false,
      message: 'deliberacaoId, unidadeId e sessaoId são obrigatórios.',
    })
  }
  if (retroativo && !justificativa) {
    return e.json(400, {
      success: false,
      message: 'Lançamento retroativo exige justificativa.',
      codigo: 'JUSTIFICATIVA_OBRIGATORIA',
    })
  }
  if (!retroativo && justificativa) {
    // coerência: justificativa só vem com o checkbox marcado
    return e.json(400, {
      success: false,
      message: 'Justificativa só é aceita em lançamento retroativo (marque o checkbox).',
    })
  }

  // ---------- deliberação, sessão e unidade devem existir ----------
  let delib
  try {
    delib = e.app.findRecordById('deliberacoes', deliberacaoId)
  } catch (_) {
    return e.json(404, { success: false, message: 'Deliberação não encontrada.' })
  }

  let sessao
  try {
    sessao = e.app.findRecordById('assembleias_sessoes', sessaoId)
  } catch (_) {
    return e.json(404, { success: false, message: 'Sessão não encontrada.' })
  }
  if (sessao.getString('deliberacao') !== deliberacaoId) {
    return e.json(400, {
      success: false,
      message: 'A sessão informada não pertence a esta assembleia.',
    })
  }

  let unidadeRec = null
  try {
    unidadeRec = e.app.findRecordById('unidades', unidadeId)
  } catch (_) {}

  const agora = new Date().toISOString()
  const statusSessao = sessao.getString('status')
  const sessaoEncerrada = statusSessao === 'encerrada' || !!sessao.getString('encerramento_em')
  if (sessaoEncerrada && !retroativo) {
    return e.json(400, {
      success: false,
      message:
        'A sessão já está encerrada — marque "lançamento retroativo" e informe a justificativa.',
      codigo: 'SESSAO_ENCERRADA',
    })
  }

  // ---------- presença já existente da unidade nesta SESSÃO ----------
  let existenteNaSessao = null
  try {
    const lista = e.app.findRecordsByFilter(
      'presencas',
      'deliberacao = {:d} && unidade = {:u} && sessao = {:s}',
      '-created',
      1,
      0,
      { d: deliberacaoId, u: unidadeId, s: sessaoId },
    )
    if (lista && lista.length > 0) existenteNaSessao = lista[0]
  } catch (_) {}

  if (existenteNaSessao) {
    return e.json(409, {
      success: false,
      message: 'Esta unidade já tem presença registrada nesta sessão — nada foi alterado.',
      codigo: 'PRESENCA_JA_EXISTENTE',
      presencaId: existenteNaSessao.id,
    })
  }

  // ---------- contexto p/ auditoria (presença legada ou em outra sessão) ----------
  let presencaAnterior = null
  try {
    const lista2 = e.app.findRecordsByFilter(
      'presencas',
      'deliberacao = {:d} && unidade = {:u}',
      '-created',
      1,
      0,
      { d: deliberacaoId, u: unidadeId },
    )
    if (lista2 && lista2.length > 0) presencaAnterior = lista2[0]
  } catch (_) {}

  // ---------- CREATE do registro da sessão ----------
  const presCol = e.app.findCollectionByNameOrId('presencas')
  const novo = new Record(presCol)
  novo.set('deliberacao', deliberacaoId)
  novo.set('unidade', unidadeId)
  // v0.0.454: 'remoto' grava tipo='remoto' (presença pelo canal digital —
  // quadro 2 do boletim classifica como "Remoto Eletrônico").
  novo.set('tipo', forma)
  novo.set('sessao', sessaoId)
  if (forma === 'procuracao') {
    if (nomeProcurador.length < 3) {
      return e.json(400, {
        success: false,
        message: 'Nome do(a) procurador(a) é obrigatório (mínimo 3 caracteres).',
        codigo: 'NOME_PROCURADOR_OBRIGATORIO',
      })
    }
    if (cpfProcurador.length !== 11) {
      return e.json(400, {
        success: false,
        message: 'CPF do(a) procurador(a) inválido ou incompleto.',
        codigo: 'CPF_PROCURADOR_INVALIDO',
      })
    }
    novo.set('procurador_nome', nomeProcurador)
    novo.set('procurador_documento', cpfProcurador)
  }
  novo.set('data_hora', dataHoraComparecimento || agora)
  if (dataHoraComparecimento) {
    novo.set('entrada_em', dataHoraComparecimento)
  }
  try {
    e.app.save(novo)
  } catch (err) {
    return e.json(500, {
      success: false,
      message: 'Não foi possível registrar a presença: ' + ((err && err.message) || 'erro interno'),
    })
  }

  // ---------- auditoria encadeada (novo evento NO FIM da cadeia) ----------
  const operadorNome = operador.getString('name') || operador.getString('email') || 'Mesa'
  const numeroSessao = sessao.getInt('numero') || 0
  const tituloSessao = sessao.getString('titulo') || ''
  const janelaSessao =
    (sessao.getString('abertura_em') || '').replace('T', ' ').substring(0, 16) +
    ' → ' +
    (sessao.getString('encerramento_em') || '').replace('T', ' ').substring(0, 16)
  registrarAuditoria(e.app, {
    evento: 'presenca_vinculada_sessao',
    unidade: unidadeId,
    fator:
      'Presença ' +
      (forma === 'procuracao' ? 'por procuração' : forma) +
      ' registrada na sessão ' +
      numeroSessao +
      (tituloSessao ? ' — ' + tituloSessao : '') +
      ' (' +
      janelaSessao +
      'Z)' +
      ' da assembleia "' +
      delib.getString('titulo') +
      '" — ' +
      descricaoUnidade(unidadeRec) +
      (retroativo
        ? ' — LANÇAMENTO RETROATIVO (sessão encerrada) — justificativa: ' + justificativa
        : '') +
      (dataHoraComparecimento
        ? ' — comparecimento informado: ' + dataHoraComparecimento
        : ' — comparecimento: ' + agora) +
      (forma === 'procuracao'
        ? ' — REPRESENTADA POR PROCURADOR: ' + nomeProcurador + ' (CPF ' + cpfProcurador + ')'
        : '') +
      (presencaAnterior
        ? ' — presença anterior desta unidade mantida intacta (id ' +
          presencaAnterior.id +
          ', sessão ' +
          (presencaAnterior.getString('sessao') || 'legado/sem sessão') +
          ')'
        : '') +
      ' — operador: ' +
      operadorNome,
    dispositivo: 'painel-mesa/presenca',
  })

  return e.json(200, {
    success: true,
    presencaId: novo.id,
    sessaoId: sessaoId,
    retroativo: retroativo,
    criada: true,
    message:
      'Presença registrada na Sessão ' +
      numeroSessao +
      ' — quórum da sessão atualizado.' +
      (retroativo ? ' Lançamento retroativo auditado com justificativa.' : ''),
  })
})
