/// <reference path="../pb_data/types.d.ts" />
/**
 * 0064 — Anulação de cédula pela mesa (voto em branco legado, recibo ZJAJUZN9).
 *
 * Motivação: cédula gravada com opcao="" por defeito de interface já corrigido.
 * O voto NUNCA é editado (a cédula é o primeiro elo da corrente de hashes da
 * urna): a mesa ANULA a cédula pela interface e lança o voto corretivo pelo
 * fluxo de lançamento físico. A anulação registra flag + justificativa +
 * autor + data/hora SEM tocar em opcao/hash — a corrente permanece intacta.
 *
 * Campos novos em `cedulas`:
 *  - anulada (bool)
 *  - anulada_justificativa (text)
 *  - anulada_por (text — nome do usuário da mesa)
 *  - anulada_por_id (text — id do usuário da mesa)
 *  - anulada_em (date)
 *
 * Também adiciona o valor 'cedula_anulada' ao select `evento` de
 * `auditoria_events` (mesma mecânica da 0062) para a trilha da anulação.
 */
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('cedulas')
    if (!col.fields.getByName('anulada')) {
      col.fields.add(
        new Field({
          type: 'bool',
          name: 'anulada',
        }),
      )
    }
    if (!col.fields.getByName('anulada_justificativa')) {
      col.fields.add(
        new Field({
          type: 'text',
          name: 'anulada_justificativa',
          required: false,
          maxSize: 2000,
        }),
      )
    }
    if (!col.fields.getByName('anulada_por')) {
      col.fields.add(
        new Field({
          type: 'text',
          name: 'anulada_por',
          required: false,
          maxSize: 255,
        }),
      )
    }
    if (!col.fields.getByName('anulada_por_id')) {
      col.fields.add(
        new Field({
          type: 'text',
          name: 'anulada_por_id',
          required: false,
          maxSize: 255,
        }),
      )
    }
    if (!col.fields.getByName('anulada_em')) {
      col.fields.add(
        new Field({
          type: 'date',
          name: 'anulada_em',
        }),
      )
    }
    app.save(col)

    const aud = app.findCollectionByNameOrId('auditoria_events')
    const evento = aud.fields.getByName('evento')
    const valores = evento.values || []
    if (valores.indexOf('cedula_anulada') === -1) {
      evento.values = valores.concat(['cedula_anulada'])
    }
    app.save(aud)
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('cedulas')
      for (const nome of [
        'anulada',
        'anulada_justificativa',
        'anulada_por',
        'anulada_por_id',
        'anulada_em',
      ]) {
        if (col.fields.getByName(nome)) col.fields.removeByName(nome)
      }
      app.save(col)
    } catch (_) {}
    try {
      const aud = app.findCollectionByNameOrId('auditoria_events')
      const evento = aud.fields.getByName('evento')
      evento.values = (evento.values || []).filter((v) => v !== 'cedula_anulada')
      app.save(aud)
    } catch (_) {}
  },
)
