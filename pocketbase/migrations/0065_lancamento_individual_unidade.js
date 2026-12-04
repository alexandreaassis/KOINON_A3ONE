/// <reference path="../pb_data/types.d.ts" />
/**
 * 0065 — Lançamento físico INDIVIDUAL por unidade (voto corretivo).
 *
 * Motivação: caso Apto 301 (recibo ZJAJUZN9 anulado por voto em branco) —
 * a mesa precisa lançar o voto corretivo de UMA unidade, vinculado à presença
 * da assembleia, aparecendo na consolidação como voto daquela unidade. O modo
 * por totais continua existindo e é o padrão (registros antigos = totais).
 *
 * Campos novos em `lancamentos_fisicos`:
 *  - modo (select: totais|individual — registro antigo sem valor = totais)
 *  - unidade (relation → unidades; só no modo individual)
 *  - unidade_presenca (text — id do registro de presencas da assembleia)
 *  - opcao (select: favoravel|contrario|abstencao|candidato)
 *  - candidato_indice (number — índice em candidatos_eleicao quando opcao=candidato)
 *  - lancado_por_id (text — id do usuário da mesa)
 *  - atualizado_em (date — última edição do lançamento)
 *
 * Também adiciona 'lancamento_fisico_individual' ao select `evento` de
 * `auditoria_events` para a trilha do lançamento individual.
 */
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('lancamentos_fisicos')
    if (!col.fields.getByName('modo')) {
      col.fields.add(
        new Field({
          type: 'select',
          name: 'modo',
          required: false,
          maxSelect: 1,
          values: ['totais', 'individual'],
        }),
      )
    }
    if (!col.fields.getByName('unidade')) {
      col.fields.add(
        new Field({
          type: 'relation',
          name: 'unidade',
          required: false,
          collectionId: app.findCollectionByNameOrId('unidades').id,
          maxSelect: 1,
          cascadeDelete: false,
        }),
      )
    }
    if (!col.fields.getByName('unidade_presenca')) {
      col.fields.add(
        new Field({
          type: 'text',
          name: 'unidade_presenca',
          required: false,
          maxSize: 255,
        }),
      )
    }
    if (!col.fields.getByName('opcao')) {
      col.fields.add(
        new Field({
          type: 'select',
          name: 'opcao',
          required: false,
          maxSelect: 1,
          values: ['favoravel', 'contrario', 'abstencao', 'candidato'],
        }),
      )
    }
    if (!col.fields.getByName('candidato_indice')) {
      col.fields.add(
        new Field({
          type: 'number',
          name: 'candidato_indice',
          required: false,
          onlyInts: true,
          min: 0,
        }),
      )
    }
    if (!col.fields.getByName('lancado_por_id')) {
      col.fields.add(
        new Field({
          type: 'text',
          name: 'lancado_por_id',
          required: false,
          maxSize: 255,
        }),
      )
    }
    if (!col.fields.getByName('atualizado_em')) {
      col.fields.add(
        new Field({
          type: 'date',
          name: 'atualizado_em',
        }),
      )
    }
    app.save(col)

    const aud = app.findCollectionByNameOrId('auditoria_events')
    const evento = aud.fields.getByName('evento')
    const valores = evento.values || []
    if (valores.indexOf('lancamento_fisico_individual') === -1) {
      evento.values = valores.concat(['lancamento_fisico_individual'])
    }
    app.save(aud)
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('lancamentos_fisicos')
      for (const nome of [
        'modo',
        'unidade',
        'unidade_presenca',
        'opcao',
        'candidato_indice',
        'lancado_por_id',
        'atualizado_em',
      ]) {
        if (col.fields.getByName(nome)) col.fields.removeByName(nome)
      }
      app.save(col)
    } catch (_) {}
    try {
      const aud = app.findCollectionByNameOrId('auditoria_events')
      const evento = aud.fields.getByName('evento')
      evento.values = (evento.values || []).filter((v) => v !== 'lancamento_fisico_individual')
      app.save(aud)
    } catch (_) {}
  },
)
