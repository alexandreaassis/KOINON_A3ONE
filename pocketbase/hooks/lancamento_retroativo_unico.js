/// <reference path="../pb_data/types.d.ts" />
/**
 * HOOK TEMPORÁRIO (ação única) — lançamento retroativo da assembleia
 * xdsbv7ge3f97wc8 (Assembleia Extraordinária 16/out/2026, PUBLICADA).
 *
 * Grava 1 lançamento por item (17 favoráveis cada) via a MESMA mecânica do
 * hook lancamento_fisico.js: campos retroativo/retroativo_justificativa
 * (migration 0067) + evento 'lancamento_fisico_registrado_retroativo' na
 * auditoria_events com hash encadeado.
 *
 * Proteções (para NÃO repetir em outras assembleias):
 * - ids da assembleia e dos itens FIXOS no código;
 * - exige query param ?t= igual ao token efêmero desta execução;
 * - idempotente: recusa se já existir lançamento retroativo para o item.
 *
 * Este arquivo é REMOVIDO imediatamente após a execução.
 */

routerAdd('GET', '/backend/v1/admin/lancamento-retroativo-unico', (e) => {
  const info = e.requestInfo()
  const token = (info.query && info.query.t) || ''
  const TOKEN_EXECUCAO = 'koinon-retroativo-16out2026-unica'
  if (token !== TOKEN_EXECUCAO) {
    return e.json(403, { success: false, message: 'Token de execução inválido.' })
  }

  const DELIB = 'xdsbv7ge3f97wc8'
  const ITENS = ['1xvdm1r281v2eho', 'k16ps8p31gqj8s0']
  const FAVORAVEIS = 17
  const JUSTIFICATIVA =
    'Cédulas de papel da reunião de 16/10/2026 não foram lançadas na ocasião; resultado unânime (17 favoráveis) verificado e confirmado pela mesa'
  // Conta admin/mesa existente que opera o Koinon (padrão dos lançamentos:
  // lancado_por = nome da conta que executa a operação da mesa)
  const AUTOR_NOME = 'Alexandre Assis (operação mesa Koinon)'
  const AUTOR_ID = '6wfyfbxd0lmkpvp'

  // Deliberação: confere status PUBLICADA (defesa extra)
  let delib
  try {
    delib = e.app.findRecordById('deliberacoes', DELIB)
  } catch (_) {
    return e.json(404, { success: false, message: 'Deliberação não encontrada.' })
  }
  if (delib.getString('status') !== 'PUBLICADA') {
    return e.json(400, { success: false, message: 'Deliberação não está PUBLICADA.' })
  }

  // Auxiliar inline (JSVM goja): nada em top-level
  function registrarAuditoriaRetro(app, dados) {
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
      console.log('Erro ao registrar auditoria (retroativo):', err)
    }
  }

  const resultados = []
  e.app.runInTransaction((txApp) => {
    for (const itemId of ITENS) {
      let itemRec
      try {
        itemRec = txApp.findRecordById('itens_pauta', itemId)
      } catch (_) {
        resultados.push({ item: itemId, erro: 'Item não encontrado.' })
        continue
      }
      if (itemRec.getString('deliberacao') !== DELIB) {
        resultados.push({ item: itemId, erro: 'Item não pertence à deliberação.' })
        continue
      }
      if (itemRec.getBool('informativo')) {
        resultados.push({ item: itemId, erro: 'Item informativo não recebe voto.' })
        continue
      }

      // Idempotência: já existe lançamento retroativo? Não repete.
      let existente = null
      try {
        const dup = txApp.findRecordsByFilter(
          'lancamentos_fisicos',
          'deliberacao = {:delib} && item = {:item} && retroativo = true',
          '-created',
          1,
          0,
          { delib: DELIB, item: itemId },
        )
        if (dup && dup.length > 0) existente = dup[0]
      } catch (_) {}

      if (existente) {
        resultados.push({ item: itemId, status: 'ja_existia', id: existente.id })
        continue
      }

      const col = txApp.findCollectionByNameOrId('lancamentos_fisicos')
      const rec = new Record(col)
      rec.set('deliberacao', DELIB)
      rec.set('item', itemId)
      rec.set('modo', 'totais')
      rec.set('favoraveis', FAVORAVEIS)
      rec.set('contrarios', 0)
      rec.set('abstencoes', 0)
      rec.set('lancado_por', AUTOR_NOME)
      rec.set('lancado_por_id', AUTOR_ID)
      rec.set('observacao', JUSTIFICATIVA)
      rec.set('retroativo', true)
      rec.set('retroativo_justificativa', JUSTIFICATIVA)
      rec.set('atualizado_em', new Date().toISOString())
      txApp.save(rec)

      registrarAuditoriaRetro(txApp, {
        evento: 'lancamento_fisico_registrado_retroativo',
        unidade: '',
        fator:
          'LANÇAMENTO RETROATIVO (assembleia PUBLICADA) — item "' +
          itemRec.getString('titulo') +
          '" (F:' +
          FAVORAVEIS +
          ' C:0 A:0) — autor: ' +
          AUTOR_NOME +
          ' — justificativa: ' +
          JUSTIFICATIVA,
        dispositivo: 'painel-mesa',
      })
      resultados.push({ item: itemId, status: 'gravado', id: rec.id })
    }
  })

  return e.json(200, { success: true, resultados: resultados })
})
