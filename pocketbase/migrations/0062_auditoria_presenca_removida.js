/**
 * 0062: adiciona o valor 'presenca_removida' ao select `evento` da collection
 * `auditoria_events`.
 *
 * Motivação: credenciamento cancelado pela mesa APÓS o voto de teste deixava a
 * presença remota na lista de presença (e a cédula na urna), e a mesa precisava
 * apagar o registro direto no painel do banco. A partir desta correção a mesa
 * remove a presença indevida pela interface (hook presenca_remover.js) e a ação
 * fica registrada na trilha de auditoria com este tipo de evento.
 */
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('auditoria_events')
    const field = col.fields.getByName('evento')
    const valores = field.values || []
    if (valores.indexOf('presenca_removida') === -1) {
      field.values = valores.concat(['presenca_removida'])
    }
    app.save(col)
  },
  (app) => {
    const col = app.findCollectionByNameOrId('auditoria_events')
    const field = col.fields.getByName('evento')
    field.values = (field.values || []).filter((v) => v !== 'presenca_removida')
    app.save(col)
  },
)
