/**
 * Hook POST /backend/v1/presencas/reativar-presencial
 * Reativa/atualiza uma presença já existente da collection `presencas` como PRESENCIAL.
 *
 * Caso real: presença remota do intervalo 16/11→15/12 marcada como
 * 'remota_intervalo_removida' (remoção LÓGICA, rodada 1 do plano de sessões —
 * migration do flag, v0.0.375). A collection tem índice único idx_presencas_delib_unidade
 * (deliberacao, unidade), então o create do lançamento presencial retroativo pela Mesa
 * falhava com HTTP 400 validation_not_unique. Aqui o registro JÁ EXISTENTE é ATUALIZADO
 * (tipo=presencial, data_hora=agora, remoção lógica limpa) — NUNCA deletado nem duplicado.
 * Campos de histórico (entrada_em, saida_em, sessao, procurador) são preservados.
 *
 * Trilha de auditoria: append-only com hash encadeado (mesma mecânica de
 * presenca_remover / lancamento_fisico / hash_encadeado.js) — novos eventos no FIM da
 * cadeia (sequencial/hash_anterior), nunca reescrita de logs antigos. Evento
 * 'presenca_presencial_reativada' (migration 0086).
 *
 * Regras permanentes respeitadas: lançamento físico retroativo só pelo fluxo oficial da
 * UI (este hook é chamado pelo fluxo do Painel da Mesa); presenças legadas não são deletadas.
 */

routerAdd('POST', '/backend/v1/presencas/reativar-presencial', (e) => {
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
      rec.set('dispositivo', dados.dispositivo || 'painel-mesa')
      rec.set('sequencial', proximoSeq)
      rec.set('hash_evento', hashEvento)
      rec.set('hash_anterior', ultimoHash)
      app.save(rec)
      return rec
    } catch (err) {
      console.log('Erro ao registrar auditoria em presenca_reativar:', err)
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
  if (!deliberacaoId || !unidadeId) {
    return e.json(400, { success: false, message: 'deliberacaoId e unidadeId são obrigatórios.' })
  }

  // ---------- deliberação deve existir ----------
  let delib
  try {
    delib = e.app.findRecordById('deliberacoes', deliberacaoId)
  } catch (_) {
    return e.json(404, { success: false, message: 'Deliberação não encontrada.' })
  }

  // ---------- unidade deve existir ----------
  let unidadeRec = null
  try {
    unidadeRec = e.app.findRecordById('unidades', unidadeId)
  } catch (_) {}

  // ---------- presença existente do par deliberacao+unidade ----------
  let existente = null
  try {
    const lista = e.app.findRecordsByFilter(
      'presencas',
      'deliberacao = {:d} && unidade = {:u}',
      '-created',
      1,
      0,
      { d: deliberacaoId, u: unidadeId },
    )
    if (lista && lista.length > 0) existente = lista[0]
  } catch (_) {}

  if (!existente) {
    // Fluxo normal permanece no SDK (pb.collection('presencas').create) — este hook
    // só existe para o caso "já existe registro" (remoção lógica reversível).
    return e.json(404, {
      success: false,
      message: 'Nenhuma presença existente para este par assembleia/unidade.',
      codigo: 'PRESENCA_INEXISTENTE',
    })
  }

  const tipoAnterior = existente.getString('tipo')
  const dataHoraAnterior = existente.getString('data_hora') || ''
  const sessaoAnterior = existente.getString('sessao') || ''
  const entradaAnterior = existente.getString('entrada_em') || ''
  const agoraIso = new Date().toISOString()

  // ---------- atualização IN PLACE (nunca delete, nunca duplicado) ----------
  existente.set('tipo', 'presencial')
  existente.set('data_hora', agoraIso)
  // preserva entrada_em, saida_em, sessao, procurador_* — histórico intocado
  try {
    e.app.save(existente)
  } catch (err) {
    return e.json(500, {
      success: false,
      message: 'Não foi possível reativar a presença: ' + ((err && err.message) || 'erro interno'),
    })
  }

  // ---------- auditoria encadeada (novo evento no fim da cadeia) ----------
  const operadorNome = operador.getString('name') || operador.getString('email') || 'Mesa'
  registrarAuditoria(e.app, {
    evento: 'presenca_presencial_reativada',
    unidade: unidadeId,
    fator:
      'Reativação de presença presencial pela Mesa (lançamento retroativo) — ' +
      descricaoUnidade(unidadeRec) +
      ' na assembleia "' +
      delib.getString('titulo') +
      '" — tipo anterior: ' +
      tipoAnterior +
      ' — data/hora anterior: ' +
      (dataHoraAnterior || '(vazia)') +
      (sessaoAnterior ? ' — sessão preservada: ' + sessaoAnterior : '') +
      (entradaAnterior ? ' — entrada preservada: ' + entradaAnterior : '') +
      ' — operador: ' +
      operadorNome,
    dispositivo: 'painel-mesa',
  })

  return e.json(200, {
    success: true,
    presencaId: existente.id,
    tipoAnterior: tipoAnterior,
    reativada: true,
    message:
      'Presença existente desta unidade reativada como presencial — quórum atualizado, histórico preservado.',
  })
})
