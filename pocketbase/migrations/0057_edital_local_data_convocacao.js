/// <reference path="../pb_data/types.d.ts" />

/**
 * Campo "Local e Data da Convocação" do edital (linha de fecho clássica do
 * edital, ex.: "São Paulo, 15 de janeiro de 2026."), distinta da data da
 * assembleia e do local dos trabalhos. Gravado em editais_deliberacao e
 * renderizado no corpo do edital (tela, impressão limpa e PDF ZapSign).
 */
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('editais_deliberacao')
    if (col && !col.fields.getByName('local_data_convocacao')) {
      col.fields.add(new TextField({ name: 'local_data_convocacao', max: 300 }))
      app.save(col)
    }
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('editais_deliberacao')
      if (col) {
        col.fields.removeByName('local_data_convocacao')
        app.save(col)
      }
    } catch (err) {
      console.log('Erro no rollback da migração 0057 (local_data_convocacao):', err)
    }
  },
)
