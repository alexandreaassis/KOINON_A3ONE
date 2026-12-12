/**
 * Edital Complementar (v0.0.375)
 * ------------------------------
 * Permite MÚLTIPLOS editais COMPLEMENTARES por assembleia enquanto o edital
 * principal permanece único (índice único idx_editais_deliberacao preservado:
 * um registro por (deliberacao, edital_principal) entre complementares).
 *
 * Campos novos em editais_deliberacao:
 *  - complementar (bool, default false): true = edital complementar;
 *    false/ausente = edital principal (legado, intocado).
 *  - edital_principal (relation → editais_deliberacao): vínculo do complementar
 *    ao edital principal da mesma assembleia.
 *
 * Idempotente: só adiciona o campo quando ausente; rollback remove.
 */
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('editais_deliberacao')

    if (col && !col.fields.getByName('complementar')) {
      col.fields.add(
        new BoolField({
          name: 'complementar',
          // undefined/ausente no legado vira false via default
        }),
      )
      app.save(col)
    }

    const col2 = app.findCollectionByNameOrId('editais_deliberacao')
    if (col2 && !col2.fields.getByName('edital_principal')) {
      col2.fields.add(
        new RelationField({
          name: 'edital_principal',
          collectionId: col2.id,
          maxSelect: 1,
        }),
      )
      app.save(col2)
    }

    const col3 = app.findCollectionByNameOrId('editais_deliberacao')
    if (col3 && !col3.indexes.some((idx) => String(idx).includes('idx_editais_complementar'))) {
      col3.indexes = [
        ...col3.indexes,
        'CREATE INDEX idx_editais_complementar ON editais_deliberacao (edital_principal, complementar)',
      ]
      app.save(col3)
    }
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('editais_deliberacao')
      if (!col) return
      let alterado = false
      if (col.indexes.some((idx) => String(idx).includes('idx_editais_complementar'))) {
        col.indexes = col.indexes.filter((idx) => !String(idx).includes('idx_editais_complementar'))
        alterado = true
      }
      if (col.fields.getByName('edital_principal')) {
        col.fields.removeByName('edital_principal')
        alterado = true
      }
      if (col.fields.getByName('complementar')) {
        col.fields.removeByName('complementar')
        alterado = true
      }
      if (alterado) app.save(col)
    } catch (err) {
      console.log('Erro no rollback da migração 0074 (edital complementar):', err)
    }
  },
)
