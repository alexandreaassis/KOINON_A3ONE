/// <reference path="../pb_data/types.d.ts" />
/**
 * 0068 — Complemento da 0067: adiciona o evento de auditoria
 * `lancamento_fisico_registrado_retroativo` ao enum `evento` de
 * `auditoria_events`, que ficou de fora por bug na 0067 (a concatenação
 * `evento.values = valores.concat([v])` era feita sobre a variável local
 * `valores` sem reatribuição, então só o último valor do loop persistia —
 * `lancamento_fisico_alterado_retroativo`).
 *
 * Com esse valor no enum, o hook lancamento_fisico.js volta a gravar o
 * evento `lancamento_fisico_registrado_retroativo` na trilha de auditoria
 * (hoje o save falha dentro do try/catch e o evento não aparece na tela
 * Auditoria).
 */
migrate(
  (app) => {
    const aud = app.findCollectionByNameOrId('auditoria_events')
    const evento = aud.fields.getByName('evento')
    const atual = evento.values || []
    const NOVO = 'lancamento_fisico_registrado_retroativo'
    if (atual.indexOf(NOVO) === -1) {
      evento.values = atual.concat([NOVO])
    }
    app.save(aud)
  },
  (app) => {
    try {
      const aud = app.findCollectionByNameOrId('auditoria_events')
      const evento = aud.fields.getByName('evento')
      evento.values = (evento.values || []).filter(
        (v) => v !== 'lancamento_fisico_registrado_retroativo',
      )
      app.save(aud)
    } catch (_) {}
  },
)
