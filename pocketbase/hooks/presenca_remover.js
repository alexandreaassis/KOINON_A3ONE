/**
 * Hook POST /backend/v1/presencas/remover
 * Remove uma presença INDEVIDA (caso real: credenciamento cancelado pela mesa
 * após voto de teste, presença remota permaneceu na lista) de uma deliberação
 * em votação. Ação da Mesa — quem removeu, quando, qual presença/unidade ficam
 * gravados na trilha de auditoria (evento 'presenca_removida', migration 0062).
 *
 * Comportamento de limpeza associado (documentado):
 * - Remove APENAS o registro de presença informado (collection `presencas`).
 * - NÃO apaga cédulas, comparecimentos nem comprovantes: integridade da urna
 *   (cadeia SHA-256) não permite exclusão de cédula. Se a unidade já votou, a
 *   presença volta a ser recriada automaticamente pelo voto_registrar.js quando
 *   for o caso — a remoção serve para corrigir presença órfã de teste/cancelamento.
 */

routerAdd('POST', '/backend/v1/presencas/remover', (e) => {
  // Helper inline (JSVM: nada em top-level fora do routerAdd)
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
      return rec
    } catch (err) {
      console.log('Erro ao registrar auditoria em presenca_remover:', err)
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
  const presencaId = (body.presencaId || '').trim()
  const motivo = (body.motivo || '').trim()

  if (!presencaId) {
    return e.json(400, { success: false, message: 'presencaId é obrigatório.' })
  }

  let presenca
  try {
    presenca = e.app.findRecordById('presencas', presencaId)
  } catch (_) {
    return e.json(404, { success: false, message: 'Presença não encontrada.' })
  }

  const deliberacaoId = presenca.getString('deliberacao')
  const unidadeId = presenca.getString('unidade')
  const tipoPresenca = presenca.getString('tipo')

  let delib
  try {
    delib = e.app.findRecordById('deliberacoes', deliberacaoId)
  } catch (_) {
    return e.json(404, { success: false, message: 'Deliberação da presença não encontrada.' })
  }

  // Permitir remoção enquanto a assembleia ainda está em votação (ou aberta):
  // após APURADA/PUBLICADA a trilha eleitoral não pode mais ser alterada.
  const status = delib.getString('status')
  if (status !== 'EM_VOTACAO' && status !== 'ABERTA') {
    return e.json(400, {
      success: false,
      message:
        'A presença só pode ser removida enquanto a assembleia está ABERTA ou EM_VOTACAO (status atual: ' +
        status +
        ').',
    })
  }

  let unidadeRec = null
  try {
    unidadeRec = e.app.findRecordById('unidades', unidadeId)
  } catch (_) {}

  const descricaoUnidadeTexto = descricaoUnidade(unidadeRec)
  const operadorNome = operador.getString('name') || operador.getString('email') || 'Mesa'

  try {
    e.app.delete(presenca)
  } catch (err) {
    return e.json(500, {
      success: false,
      message: 'Não foi possível remover a presença: ' + ((err && err.message) || 'erro interno'),
    })
  }

  registrarAuditoria(e.app, {
    evento: 'presenca_removida',
    unidade: unidadeId,
    fator:
      'Remoção de presença indevida (' +
      tipoPresenca +
      ') da ' +
      descricaoUnidadeTexto +
      ' na deliberação "' +
      delib.getString('titulo') +
      '" — operador: ' +
      operadorNome +
      (motivo ? ' — motivo: ' + motivo : ''),
    dispositivo: 'painel-mesa',
  })

  return e.json(200, {
    success: true,
    message:
      'Presença removida com registro na auditoria: ' +
      descricaoUnidadeTexto +
      ' (tipo ' +
      tipoPresenca +
      ').',
  })
})
