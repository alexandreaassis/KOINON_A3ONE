/// <reference path="../pb_data/types.d.ts" />
/**
 * 0070 — Backfill idempotente dos eventos de auditoria de lançamento retroativo.
 *
 * Contexto: os 2 lançamentos retroativos da assembleia xdsbv7ge3f97wc8 foram
 * gravados (hook lancamento_fisico.js) ANTES da migration 0068 ampliar o enum
 * `evento` de auditoria_events com `lancamento_fisico_registrado_retroativo`.
 * O hook engole o erro no try/catch (registrarAuditoriaLanc), então os eventos
 * não foram gravados e nunca mais seriam recriados (upsert do lançamento
 * não reabre a trilha — relançar exigiria nova justificativa pela UI).
 *
 * Regra deste backfill: para cada lancamentos_fisicos com retroativo=true,
 * verifica se já existe evento `lancamento_fisico_registrado_retroativo`
 * apontando para o item (via fator contendo `"título do item"`). Só cria o
 * evento quando NÃO existe — rodar de novo é no-op. A cadeia de hash é
 * estendida a partir do último evento existente (nenhum hash antigo é tocado).
 */
migrate(
  (app) => {
    const retro = 'lancamento_fisico_registrado_retroativo'

    // Helper inline (JSVM/goja): último evento da corrente
    function ultimoEvento(txApp) {
      const ultimos = txApp.findRecordsByFilter('auditoria_events', '', '-sequencial', 1, 0)
      if (ultimos && ultimos.length > 0) {
        return {
          hash:
            ultimos[0].getString('hash_evento') ||
            '0000000000000000000000000000000000000000000000000000000000000000',
          seq: ultimos[0].getInt('sequencial') || 0,
        }
      }
      return { hash: '0000000000000000000000000000000000000000000000000000000000000000', seq: 0 }
    }

    function eventoExiste(txApp, tituloItem) {
      const achados = txApp.findRecordsByFilter(
        'auditoria_events',
        'evento = {:ev} && fator ~ {:t}',
        'sequencial',
        1,
        0,
        { ev: retro, t: '"' + tituloItem + '"' },
      )
      return achados && achados.length > 0
    }

    const lancamentos = app.findRecordsByFilter(
      'lancamentos_fisicos',
      'retroativo = true',
      'created',
      500,
      0,
    )
    let criados = 0

    for (const lanc of lancamentos) {
      let itemRec
      try {
        itemRec = app.findRecordById('itens_pauta', lanc.getString('item'))
      } catch (_) {
        console.log('[0070] item não encontrado para lançamento ' + lanc.id + ' — pulando')
        continue
      }
      const titulo = itemRec.getString('titulo')

      app.runInTransaction((txApp) => {
        if (eventoExiste(txApp, titulo)) return

        const fav = lanc.getInt('favoraveis')
        const con = lanc.getInt('contrarios')
        const abs = lanc.getInt('abstencoes')
        const just = lanc.getString('retroativo_justificativa') || ''
        const fator =
          'LANÇAMENTO RETROATIVO (assembleia PUBLICADA) — item "' +
          titulo +
          '" (F:' +
          fav +
          ' C:' +
          con +
          ' A:' +
          abs +
          ')' +
          (just ? ' — justificativa: ' + just : '') +
          ' — backfill migration 0070 (evento original perdido: enum 0068 aplicado após o lançamento)'

        const anterior = ultimoEvento(txApp)
        const dataHora = (lanc.getString('updated') || lanc.getString('created') || '')
          .replace('T', ' ')
          .substring(0, 19)
        const proximoSeq = anterior.seq + 1

        const payload = JSON.stringify({
          evento: retro,
          data_hora: dataHora,
          unidade: '',
          fator: fator,
          dispositivo: 'backfill-0070',
          sequencial: proximoSeq,
          hash_anterior: anterior.hash,
        })
        const hashEvento = $security.sha256(anterior.hash + ':' + payload)

        const audCol = txApp.findCollectionByNameOrId('auditoria_events')
        const rec = new Record(audCol)
        rec.set('evento', retro)
        rec.set('data_hora', dataHora)
        rec.set('fator', fator)
        rec.set('dispositivo', 'backfill-0070')
        rec.set('sequencial', proximoSeq)
        rec.set('hash_evento', hashEvento)
        rec.set('hash_anterior', anterior.hash)
        txApp.save(rec)
        criados++
        console.log(
          '[0070] evento retroativo criado para item "' + titulo + '" (seq ' + proximoSeq + ')',
        )
      })
    }

    console.log('[0070] backfill concluído — eventos criados: ' + criados)
  },
  (app) => {
    // Down: remove apenas eventos gerados por este backfill
    try {
      const gerados = app.findRecordsByFilter(
        'auditoria_events',
        'evento = {:ev} && dispositivo = {:d}',
        'sequencial',
        500,
        0,
        { ev: 'lancamento_fisico_registrado_retroativo', d: 'backfill-0070' },
      )
      for (const rec of gerados) app.delete(rec)
    } catch (_) {}
  },
)
