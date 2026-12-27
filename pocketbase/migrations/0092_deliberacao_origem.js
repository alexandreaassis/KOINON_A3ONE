/// <reference path="../pb_data/types.d.ts" />
/**
 * Migration 0092 — Vínculo entre deliberações da mesma assembleia
 * ===========================================================================
 * Cria o campo 'deliberacao_origem' (relation → deliberacoes, opcional) e
 * aponta a continuação da AGE (orvq60ibgkilkbq) para a deliberação de
 * ABERTURA (xdsbv7ge3f97wc8), onde estão os votos presenciais retroativos
 * de 16/10/2026. A narrativa da ata usa o vínculo para exibir esses votos na
 * Sessão 1; apuração e boletim NÃO leem este campo.
 *
 * Idempotente: campo criado só se ausente; vínculo gravado só se o campo
 * estiver vazio e as duas deliberações existirem. Nenhum outro dado é alterado.
 */
migrate(
  (app) => {
    const delib = app.findCollectionByNameOrId('deliberacoes')
    if (!delib.fields.getByName('deliberacao_origem')) {
      delib.fields.add(
        new Field({
          type: 'relation',
          name: 'deliberacao_origem',
          collectionId: delib.id,
          maxSelect: 1,
          minSelect: 0,
          required: false,
          cascadeDelete: false,
        }),
      )
      app.save(delib)
    }

    const ORIGEM = 'xdsbv7ge3f97wc8'
    const CONTINUACAO = 'orvq60ibgkilkbq'
    try {
      const origem = app.findRecordById('deliberacoes', ORIGEM)
      const continuacao = app.findRecordById('deliberacoes', CONTINUACAO)
      if (!continuacao.getString('deliberacao_origem') && origem) {
        continuacao.set('deliberacao_origem', ORIGEM)
        app.save(continuacao)
        console.log('[0092] deliberacao_origem gravado na continuação')
      }
    } catch (err) {
      console.log('[0092] vínculo de origem não gravado (registro ausente): ' + err)
    }
  },
  (app) => {
    const delib = app.findCollectionByNameOrId('deliberacoes')
    if (delib.fields.getByName('deliberacao_origem')) {
      delib.fields.removeByName('deliberacao_origem')
      app.save(delib)
    }
  },
)
