/// <reference path="../pb_data/types.d.ts" />
/**
 * Migration 0089 — novo tipo de evento de auditoria 'presenca_corrigida'.
 * =============================================================================
 * Usado pelo hook oficial presenca_corrigir.js (POST /backend/v1/presencas/corrigir),
 * chamado pela UI /mesa/presenca ("Corrigir presença"): corrige/COMPLETA uma
 * presença já existente (forma do comparecimento, nome/CPF do procurador) com
 * justificativa obrigatória, preservando os valores anteriores — que ficam
 * registrados no evento de auditoria encadeado.
 *
 * Campos select de novos valores exigem migration própria (nunca re-registrar
 * migrations antigas). Down mantém o valor (removê-lo exigiria limpar eventos).
 */
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('auditoria_events')
    const field = col.fields.getByName('evento')
    const valores = field.values || []
    if (valores.indexOf('presenca_corrigida') === -1) {
      valores.push('presenca_corrigida')
      field.values = valores
      app.save(col)
      console.log('[0089] evento presenca_corrigida adicionado ao select auditoria_events')
    }
  },
  (app) => {
    // Down: mantém o valor (eventos existentes dependem dele); no-op documentado.
    console.log('[0089 down] valor presenca_corrigida mantido (eventos existentes dependem dele)')
  },
)
