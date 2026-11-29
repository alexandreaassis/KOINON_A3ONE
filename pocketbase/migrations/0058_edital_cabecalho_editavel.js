/// <reference path="../pb_data/types.d.ts" />

/**
 * Cabeçalho editável do edital de convocação (tela, impressão limpa, Baixar PDF e
 * via ZapSign). Três campos em editais_deliberacao, no mesmo padrão do cabeçalho
 * da ata (migração 0044):
 *  - cabecalho_tag: linha superior do cabeçalho (default 'Edital Oficial de Convocação')
 *  - cabecalho_condominio: nome do condomínio no cabeçalho (vazio = nome cadastrado)
 *  - cabecalho_subtitulo: linha inferior (default 'Assembleia Geral de Condôminos')
 * Campo vazio/ausente = texto padrão atual — nenhum edital existente muda de aparência.
 */
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('editais_deliberacao')
    if (col) {
      if (!col.fields.getByName('cabecalho_tag')) {
        col.fields.add(new TextField({ name: 'cabecalho_tag', max: 200 }))
      }
      if (!col.fields.getByName('cabecalho_condominio')) {
        col.fields.add(new TextField({ name: 'cabecalho_condominio', max: 200 }))
      }
      if (!col.fields.getByName('cabecalho_subtitulo')) {
        col.fields.add(new TextField({ name: 'cabecalho_subtitulo', max: 200 }))
      }
      app.save(col)
    }
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('editais_deliberacao')
      if (col) {
        col.fields.removeByName('cabecalho_tag')
        col.fields.removeByName('cabecalho_condominio')
        col.fields.removeByName('cabecalho_subtitulo')
        app.save(col)
      }
    } catch (err) {
      console.log('Erro no rollback da migração 0058 (cabeçalho editável do edital):', err)
    }
  },
)
