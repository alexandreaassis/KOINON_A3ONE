/**
 * Migration 0086 — novo evento de auditoria 'presenca_presencial_reativada'.
 * Usado pelo hook presenca_reativar.js (POST /backend/v1/presencas/reativar-presencial):
 * a Mesa reativa/atualiza uma presença já existente (ex.: remota do intervalo marcada
 * 'remota_intervalo_removida', remoção LÓGICA) como presencial — o create direto falha
 * com HTTP 400 validation_not_unique pelo índice único (deliberacao, unidade).
 * O registro de presença NUNCA é deletado nem duplicado; a trilha é append-only
 * com hash encadeado (novo evento no FIM da cadeia).
 *
 * Idempotente: só grava quando o valor ainda não existe no select.
 */
migrate(
  (app) => {
    const audCol = app.findCollectionByNameOrId('auditoria_events')
    const evField = audCol.fields.getByName('evento')
    if (evField && evField.values) {
      if (evField.values.indexOf('presenca_presencial_reativada') === -1) {
        evField.values.push('presenca_presencial_reativada')
        app.save(audCol)
        console.log('[0086] evento presenca_presencial_reativada adicionado')
      } else {
        console.log('[0086] evento presenca_presencial_reativada já existe — mantido')
      }
    } else {
      console.log('[0086] campo evento de auditoria_events não encontrado — nada alterado')
    }
  },
  (app) => {
    // Down: remove o valor do select (a reversão dos eventos já gravados não é possível
    // nem desejada — auditoria é append-only; se algum registro usar o valor, o Down
    // só o remove se nenhuma linha o referenciar).
    const audCol = app.findCollectionByNameOrId('auditoria_events')
    const evField = audCol.fields.getByName('evento')
    if (evField && evField.values) {
      const idx = evField.values.indexOf('presenca_presencial_reativada')
      if (idx !== -1) {
        try {
          const usando = app.findRecordsByFilter(
            'auditoria_events',
            "evento = 'presenca_presencial_reativada'",
            '',
            1,
            0,
          )
          if (!usando || usando.length === 0) {
            evField.values.splice(idx, 1)
            app.save(audCol)
          }
        } catch (_) {
          // não mexe: melhor deixar o valor do que quebrar registros existentes
        }
      }
    }
  },
)
