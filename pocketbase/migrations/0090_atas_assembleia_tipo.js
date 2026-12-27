// 0090 — Ata de encerramento (assembleia em sessão permanente, art. 1.353 CC).
// A assembleia do recorte real tem DUAS atas coexistindo para a mesma
// deliberação de continuação: a ata padrão (continuação — Sessões 1 e 2) e a
// ata de encerramento (Sessão 3 + encerramento da coleta + apuração final).
// Campo 'tipo' (select padrao|encerramento, default padrao) + índice único
// deliberacao+tipo: a ata única já criada continua funcionando como 'padrao'
// (o default cobre o registro existente). Nenhum dado é gravado aqui — só
// estrutura.

migrate(
  (app) => {
    const atas = app.findCollectionByNameOrId('atas_assembleia')

    if (!atas.fields.getByName('tipo')) {
      atas.fields.add(
        new Field({
          type: 'select',
          name: 'tipo',
          values: ['padrao', 'encerramento'],
          maxSelect: 1,
          required: false,
        }),
      )
      // Sem default no campo: registros existentes (inclusive a ata única já
      // criada) continuam com tipo vazio, lido como 'padrao' pelo app.
      app.save(atas)
    }

    // Índice único deliberacao+tipo — expressão COALESCE para que a ata única
    // de cada deliberação (tipo vazio) não bloqueie um 2º registro futuro:
    // o vazio conta como 'padrao', então 1º registro vazio + 2º 'encerramento'
    // coexistem; só um SEGUNDO 'padrao' é barrado (duplicata real).
    app
      .db()
      .newQuery(`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_atas_deliberacao_tipo
      ON atas_assembleia (deliberacao, COALESCE(tipo, 'padrao'))
    `)
      .execute()
  },
  (app) => {
    app.db().newQuery(`DROP INDEX IF EXISTS idx_atas_deliberacao_tipo`).execute()
    const atas = app.findCollectionByNameOrId('atas_assembleia')
    if (atas.fields.getByName('tipo')) {
      atas.fields.removeByName('tipo')
      app.save(atas)
    }
  },
)
