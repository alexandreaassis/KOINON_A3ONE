/// <reference path="../pb_data/types.d.ts" />
/**
 * Migration 0088 — completa o que a 0087 deixou pendente: remover o índice
 * antigo idx_presencas_delib_unidade ON (deliberacao, unidade).
 * =============================================================================
 * A 0087 usou col.dropIndex(...), que NÃO é um método da Collection no JSVM —
 * a chamada lançou erro, o try/catch engoliu e o app.save(col) seguinte só
 * persistiu o addIndex do índice novo. Resultado: os DOIS índices únicos
 * ficaram ativos, e qualquer segunda presença da mesma unidade na mesma
 * deliberação (outra sessão) é bloqueada pelo índice antigo — causa do
 * HTTP 500 "deliberacao: Value must be unique" no fluxo
 * "Registrar presença em sessão" (hook presenca_registrar_sessao.js).
 *
 * Aqui usamos col.removeIndex(...) (API correta) + app.save, e depois um
 * DROP INDEX IF EXISTS em SQL bruto como garantia (se a metadata da collection
 * já não listar o índice, o DROP é no-op; se sobrou só no SQLite, ele limpa).
 *
 * Proteção dos registros legados (sessao vazio = ''):
 * o índice novo idx_presencas_delib_unidade_sessao ON (deliberacao, unidade,
 * sessao) trata '' como valor normal, portanto o par (deliberacao, unidade)
 * com sessao = '' continua único — a mesma proteção que o índice antigo dava
 * aos legados. Nenhum índice parcial adicional é necessário.
 *
 * Idempotente: removeIndex/DROP protegidos; se o índice já não existir, não falha.
 */
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('presencas')

    // 1) remove o índice antigo da METADATA da collection (método correto)
    let removeu = false
    try {
      col.removeIndex('idx_presencas_delib_unidade')
      app.save(col)
      removeu = true
      console.log('[0088] idx_presencas_delib_unidade removido da collection presencas')
    } catch (err) {
      console.log('[0088] remoção via collection falhou (segue tentativa em SQL): ' + err)
    }

    // 2) garantia: se sobrou o índice no SQLite (metadata já sem ele), derruba
    try {
      app.db().newQuery('DROP INDEX IF EXISTS idx_presencas_delib_unidade').execute()
      console.log('[0088] DROP INDEX IF EXISTS idx_presencas_delib_unidade executado')
    } catch (err) {
      console.log('[0088] DROP INDEX em SQL falhou: ' + err)
      if (!removeu) {
        throw err
      }
    }
  },
  (app) => {
    // Down: recria o índice antigo (reverte a correção). Só é possível se
    // nenhuma unidade tiver presença em mais de uma sessão — caso existam,
    // o down mantém o estado atual (dados reais não são alterados para caber
    // no esquema antigo).
    const col = app.findCollectionByNameOrId('presencas')
    try {
      col.addIndex('idx_presencas_delib_unidade', true, 'deliberacao, unidade', '')
      app.save(col)
      console.log('[0088 down] índice antigo idx_presencas_delib_unidade recriado')
    } catch (err) {
      console.log('[0088 down] rollback não aplicado (existem presenças por sessão?): ' + err)
    }
  },
)
