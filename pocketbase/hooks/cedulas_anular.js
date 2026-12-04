/// <reference path="../pb_data/types.d.ts" />
/**
 * Anulação de cédula pela mesa — POST /backend/v1/cedulas/anular
 *
 * Corrige voto em branco legado (ex.: recibo ZJAJUZN9, opcao="" por defeito de
 * interface já corrigido): a mesa ANULA a cédula identificada pelo código de
 * recibo. A opção e os hashes NUNCA são alterados (a cédula é elo da corrente
 * SHA-256 da urna) — a anulação é uma MARCA de auditoria:
 *   anulada=true, anulada_justificativa (obrigatória), anulada_por,
 *   anulada_por_id, anulada_em.
 * A apuração (apuracao_boletim.js) ignora cédulas anuladas nas opções e exibe
 * "Cédulas anuladas"; o voto correto entra via lançamento físico da mesa.
 *
 * IMPORTANTE: o save da cédula usa saveNoValidate. Cédulas legadas gravadas
 * antes da migration 0061 têm opcao="" e o campo virou required — qualquer
 * update com save() normal falha na validação herdada do registro ("Cannot
 * be blank"), mesmo sem tocar em opcao. O saveNoValidate grava só as flags
 * anulada_* e não altera nenhum outro campo do registro.
 *
 * Regras:
 * - Só mesa/admin (via auth).
 * - Justificativa obrigatória (mín. 10 caracteres).
 * - Irreversível pela interface: cédula já anulada não pode ser "desanulada";
 *   anular de novo atualiza a justificativa preservando autor/data originais
 *   (somente anexa um complemento) — nunca apaga a trilha.
 * - Registra evento 'cedula_anulada' na auditoria (hash encadeado, valor da 0064).
 */

routerAdd('POST', '/backend/v1/cedulas/anular', (e) => {
  // ---- auxiliares inline (JSVM: nada em top-level) ----
  function registrarAuditoriaAnul(app, dados) {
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
      console.log('Erro ao registrar auditoria de anulação:', err)
    }
  }

  const auth = e.auth
  if (!auth || !['mesa', 'admin'].includes(auth.getString('role'))) {
    return e.json(403, { success: false, message: 'Acesso restrito à mesa/admin.' })
  }

  const body = e.requestInfo().body || {}
  const reciboCodigo = (body.reciboCodigo || '').trim().toUpperCase()
  const justificativa = (body.justificativa || '').trim()

  if (!reciboCodigo) {
    return e.json(400, { success: false, message: 'reciboCodigo é obrigatório.' })
  }
  if (justificativa.length < 10) {
    return e.json(400, {
      success: false,
      message: 'Justificativa obrigatória (mínimo 10 caracteres).',
    })
  }

  // Cédula pelo código de recibo (o recibo cobre TODAS as cédulas do lote de
  // voto da unidade — anula o lote inteiro, como manda a conferência da urna).
  let cedulasAlvo = []
  try {
    cedulasAlvo = e.app.findRecordsByFilter(
      'cedulas',
      'recibo_codigo = {:rec}',
      'created',
      100,
      0,
      { rec: reciboCodigo },
    )
  } catch (err) {
    return e.json(500, {
      success: false,
      message: 'Erro ao buscar cédulas do recibo: ' + (err?.message || ''),
    })
  }
  if (!cedulasAlvo || cedulasAlvo.length === 0) {
    return e.json(404, {
      success: false,
      message: 'Nenhuma cédula encontrada para este código de recibo.',
    })
  }

  const deliberacaoId = cedulasAlvo[0].getString('deliberacao')
  const unidadeHash = cedulasAlvo[0].getString('unidade_hash')
  const autorNome = auth.getString('name') || auth.email() || auth.id
  const dataHoraAgora = new Date().toISOString().replace('T', ' ').substring(0, 19)
  let jaAnulada = false

  e.app.runInTransaction((txApp) => {
    for (let c of cedulasAlvo) {
      if (c.getBool('anulada')) {
        jaAnulada = true
        // Irreversível: só COMPLEMENTA a justificativa; autor/data originais
        // ficam intactos (nunca apagar a trilha).
        const anterior = c.getString('anulada_justificativa') || ''
        if (justificativa !== anterior) {
          c.set(
            'anulada_justificativa',
            anterior + ' — Complemento (' + dataHoraAgora + '): ' + justificativa,
          )
          txApp.saveNoValidate(c)
        }
      } else {
        c.set('anulada', true)
        c.set('anulada_justificativa', justificativa)
        c.set('anulada_por', autorNome)
        c.set('anulada_por_id', auth.id)
        c.set('anulada_em', dataHoraAgora)
        // saveNoValidate: cédulas legadas com opcao="" violam o required
        // herdado da 0061 e o save() normal falharia ("Cannot be blank") —
        // só as flags anulada_* são gravadas; nada mais muda no registro.
        txApp.saveNoValidate(c)
      }
      // opcao e hash_* NUNCA são tocados — corrente de hashes intacta.
    }

    registrarAuditoriaAnul(txApp, {
      evento: 'cedula_anulada',
      unidade: '',
      fator:
        'Anulação de cédula pela mesa — recibo ' +
        reciboCodigo +
        (jaAnulada ? ' (complemento de justificativa)' : '') +
        ' — ' +
        justificativa,
      dispositivo: 'painel-mesa',
    })
  })

  return e.json(200, {
    success: true,
    reciboCodigo: reciboCodigo,
    cedulasAnuladas: cedulasAlvo.length,
    jaAnulada: jaAnulada,
    message: jaAnulada
      ? 'Recibo já estava anulado: justificativa complementada (trilha preservada).'
      : 'Cédula(s) anulada(s) com trilha de auditoria. Opção e hashes preservados.',
  })
})

/**
 * Consulta de cédulas por recibo — GET /backend/v1/cedulas/por-recibo
 * Retorna os dados públicos de auditoria das cédulas do recibo (sem hash
 * completo: só abreviado), incluindo o status de anulação. Usada pela tela
 * /mesa/auditoria para exibir válida / em branco / ANULADA com justificativa.
 */
routerAdd('GET', '/backend/v1/cedulas/por-recibo/{reciboCodigo}', (e) => {
  const auth = e.auth
  if (!auth || !['mesa', 'admin'].includes(auth.getString('role'))) {
    return e.json(403, { success: false, message: 'Acesso restrito à mesa/admin.' })
  }
  const reciboCodigo = e.request.pathValue('reciboCodigo').trim().toUpperCase()

  let cedulas = []
  try {
    cedulas = e.app.findRecordsByFilter('cedulas', 'recibo_codigo = {:rec}', 'created', 100, 0, {
      rec: reciboCodigo,
    })
  } catch (err) {
    return e.json(500, {
      success: false,
      message: 'Erro ao buscar cédulas do recibo: ' + (err?.message || ''),
    })
  }
  if (!cedulas || cedulas.length === 0) {
    return e.json(404, { success: false, message: 'Recibo não encontrado na urna.' })
  }

  function rotuloItem(it) {
    try {
      const itemRec = e.app.findRecordById('itens_pauta', it)
      return itemRec.getString('titulo') || it
    } catch (_) {
      return it
    }
  }

  const lista = cedulas.map((c) => ({
    id: c.id,
    deliberacao: c.getString('deliberacao'),
    item: c.getString('item'),
    item_titulo: rotuloItem(c.getString('item')),
    opcao: c.getString('opcao') || '',
    recibo_codigo: c.getString('recibo_codigo'),
    timestamp: c.getString('timestamp'),
    hash_abreviado: (c.getString('hash_cedula') || '').substring(0, 12),
    hash_anterior_abreviado: (c.getString('hash_anterior') || '').substring(0, 12),
    anulada: c.getBool('anulada'),
    anulada_justificativa: c.getString('anulada_justificativa') || '',
    anulada_por: c.getString('anulada_por') || '',
    anulada_em: c.getString('anulada_em') || '',
  }))

  return e.json(200, {
    success: true,
    recibo_codigo: reciboCodigo,
    deliberacao: deliberacaoId_(),
    cedulas: lista,
  })

  function deliberacaoId_() {
    return cedulas.length > 0 ? cedulas[0].getString('deliberacao') : ''
  }
})
