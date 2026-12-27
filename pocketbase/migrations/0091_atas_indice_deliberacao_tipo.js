/// <reference path="../pb_data/types.d.ts" />
/**
 * Migration 0091 — Corretivo do índice da ata: deliberacao → deliberacao+tipo
 * ===========================================================================
 * O índice ORIGINAL idx_atas_deliberacao UNIQUE(deliberacao) (0014) bloqueia a
 * 2ª ata (encerramento) da mesma deliberação. Recria o índice como único
 * deliberacao+COALESCE(tipo,'padrao'), preservando todos os campos, regras e
 * registros. Somente estrutura: nenhum registro é criado ou alterado aqui —
 * o tipo vazio segue lido como 'padrao' pelo app.
 *
 * Padrão JSVM (aprendido na 0082): a mutação de col.indexes via JSON não leva;
 * o caminho que funciona é col.addIndex + app.save(col). Para TROCAR um índice
 * (não apenas criar), remove-se o antigo antes do addIndex.
 */
migrate((app) => {
  const col = app.findCollectionByNameOrId('atas_assembleia')
  if (!col.fields.getByName('tipo')) {
    throw new Error('0091: campo tipo ausente — rode a 0090 antes')
  }
  try {
    col.removeIndex('idx_atas_deliberacao')
    console.log('[0091] índice idx_atas_deliberacao removido')
  } catch (err) {
    console.log('[0091] idx_atas_deliberacao já ausente: ' + err)
  }
  try {
    col.addIndex('idx_atas_deliberacao_tipo', true, "deliberacao, COALESCE(tipo, 'padrao')", '')
    app.save(col)
    console.log("[0091] índice único deliberacao+COALESCE(tipo,'padrao') criado")
  } catch (err) {
    console.log('[0091] aviso ao criar índice composto: ' + err)
  }
})
