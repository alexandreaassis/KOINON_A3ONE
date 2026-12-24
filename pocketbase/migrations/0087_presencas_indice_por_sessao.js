/// <reference path="../pb_data/types.d.ts" />
/**
 * Migration 0087 — índice único de presencas passa a incluir a SESSÃO
 * (art. 1.353 §§ 1º-3º CC — presença por sessão permanente).
 * =============================================================================
 * Antes: UNIQUE (deliberacao, unidade) — a mesma unidade não podia ter presença
 * em 2 sessões da mesma assembleia (bloqueava o lançamento retroativo da
 * Sessão 3 p/ unidades já presentes na Sessão 2).
 * Agora: UNIQUE (deliberacao, unidade, sessao) — um registro POR SESSÃO.
 *
 * Registros legados (sessao vazia = '') continuam íntegros: '' é um valor
 * normal no índice, então o caso antigo (1 registro por deliberação+unidade
 * sem sessão) continua bloqueado contra duplicados exatamente como antes.
 *
 * Idempotente: dropIndex/addIndex protegidos; se já existissem duplicados
 * (não deve — o índice antigo era mais restritivo), o CREATE INDEX falha e é
 * logado sem interromper a migração.
 */
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('presencas')

    // 1) remove o índice antigo (deliberacao, unidade)
    try {
      col.dropIndex('idx_presencas_delib_unidade')
      console.log('[0087] índice antigo idx_presencas_delib_unidade removido')
    } catch (err) {
      console.log('[0087] índice antigo ausente ou já removido: ' + err)
    }

    // 2) cria o índice novo por sessão
    try {
      col.addIndex('idx_presencas_delib_unidade_sessao', true, 'deliberacao, unidade, sessao', '')
      app.save(col)
      console.log('[0087] índice único idx_presencas_delib_unidade_sessao criado')
    } catch (err) {
      console.log('[0087] ERRO ao criar índice por sessão: ' + err)
    }
  },
  (app) => {
    // Down: volta ao índice antigo. Só é possível se nenhuma unidade tiver
    // presença em mais de uma sessão — caso existam, o down mantém o índice novo
    // (dados reais não são alterados para caber no esquema antigo).
    const col = app.findCollectionByNameOrId('presencas')
    try {
      col.dropIndex('idx_presencas_delib_unidade_sessao')
      col.addIndex('idx_presencas_delib_unidade', true, 'deliberacao, unidade', '')
      app.save(col)
      console.log('[0087 down] índice antigo (deliberacao, unidade) restaurado')
    } catch (err) {
      console.log(
        '[0087 down] rollback do índice não aplicado (existem presenças por sessão?): ' + err,
      )
    }
  },
)
