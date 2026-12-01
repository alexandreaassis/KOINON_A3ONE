/// <reference path="../pb_data/types.d.ts" />
/**
 * Migration 0060 — cedulas.opcao: select fechado → texto.
 *
 * Causa raiz do bug "não consigo votar em candidato": o campo `opcao` era um
 * select com valores fixos (favoravel/contrario/abstencao/nulo/branco), mas o
 * voto em candidato grava `opcao = 'candidato:<índice>'` (0054) — o save da
 * cédula falhava na validação do select e o voto nunca era registrado.
 *
 * Converte o campo para text. Os valores já gravados ('favoravel', etc.)
 * continuam válidos como texto; nada é descartado. Resolve os dois fluxos que
 * gravam na collection (voto remoto em voto_registrar.js e estação presencial
 * em estacao_presencial.js). Hash/recibo e demais campos intocados.
 */
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('cedulas')
    const campo = col.fields.getByName('opcao')
    if (!campo) {
      throw new Error('cedulas.opcao não encontrado — verifique o schema antes de aplicar')
    }
    // Já convertido (re-execução defensiva): nada a fazer.
    if (campo.type !== 'select') {
      return
    }
    const campoTexto = new Field({
      type: 'text',
      name: 'opcao',
      required: true,
    })
    col.fields.removeByName('opcao')
    col.fields.addAt(campoTexto, campo.id)
    app.save(col)
  },
  (app) => {
    // Down: restaura o select fechado. Só seguro se nenhuma cédula com
    // 'candidato:<índice>' foi gravada — caso contrário falha de validação.
    const col = app.findCollectionByNameOrId('cedulas')
    if (col.fields.getByName('opcao')) {
      col.fields.removeByName('opcao')
      col.fields.add(
        new Field({
          type: 'select',
          name: 'opcao',
          required: true,
          values: ['favoravel', 'contrario', 'abstencao', 'nulo', 'branco'],
          maxSelect: 1,
        }),
      )
      app.save(col)
    }
  },
)
