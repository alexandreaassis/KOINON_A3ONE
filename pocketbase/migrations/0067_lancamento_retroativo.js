/// <reference path="../pb_data/types.d.ts" />
/**
 * 0067 — Lançamento FÍSICO RETROATIVO em assembleia já PUBLICADA.
 *
 * Motivação: caso "Assembleia Extraordinária 16/out/2026" (xdsbv7ge3f97wc8) —
 * cédulas de papel votadas em 16/10/2026 jamais foram lançadas; a assembleia já
 * foi publicada e o campo `modo`/0065 não permite registrar o resultado. A mesa
 * passa a poder lançar o físico com status PUBLICADA SOMENTE quando:
 *   - marcar explicitamente o lançamento como RETROATIVO (checkbox na UI); e
 *   - informar JUSTIFICATIVA obrigatória de no mínimo 10 caracteres.
 * Sem a marcação e a justificativa, o bloqueio atual de status PUBLICADA segue.
 *
 * Campos novos em `lancamentos_fisicos`:
 *  - retroativo (bool, opcional — false/ausente = lançamento normal)
 *  - retroativo_justificativa (text — motivo obrigatório quando retroativo,
 *    aparece na trilha de auditoria; também espelhado em `observacao`)
 *
 * E adiciona os eventos de auditoria com marca retroativa:
 *  - lancamento_fisico_registrado_retroativo
 *  - lancamento_fisico_alterado_retroativo
 */
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('lancamentos_fisicos')
    if (!col.fields.getByName('retroativo')) {
      col.fields.add(
        new Field({
          type: 'bool',
          name: 'retroativo',
          required: false,
        }),
      )
    }
    if (!col.fields.getByName('retroativo_justificativa')) {
      col.fields.add(
        new Field({
          type: 'text',
          name: 'retroativo_justificativa',
          required: false,
          maxSize: 1000,
        }),
      )
    }
    app.save(col)

    const aud = app.findCollectionByNameOrId('auditoria_events')
    const evento = aud.fields.getByName('evento')
    const valores = evento.values || []
    const novos = [
      'lancamento_fisico_registrado_retroativo',
      'lancamento_fisico_alterado_retroativo',
    ]
    for (const v of novos) {
      if (valores.indexOf(v) === -1) {
        evento.values = valores.concat([v])
      }
    }
    app.save(aud)
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('lancamentos_fisicos')
      for (const nome of ['retroativo', 'retroativo_justificativa']) {
        if (col.fields.getByName(nome)) col.fields.removeByName(nome)
      }
      app.save(col)
    } catch (_) {}
    try {
      const aud = app.findCollectionByNameOrId('auditoria_events')
      const evento = aud.fields.getByName('evento')
      evento.values = (evento.values || []).filter(
        (v) =>
          v !== 'lancamento_fisico_registrado_retroativo' &&
          v !== 'lancamento_fisico_alterado_retroativo',
      )
      app.save(aud)
    } catch (_) {}
  },
)
