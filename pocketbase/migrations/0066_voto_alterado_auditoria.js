/// <reference path="../pb_data/types.d.ts" />
/**
 * 0066 — Re-votação do votante ("Alterar meu voto" antes do fechamento).
 *
 * Motivação: pedido do usuário — o morador que já votou precisa poder alterar
 * o voto enquanto a deliberação está EM_VOTACAO, sem violar a corrente de
 * hashes. A cédula anterior nunca é editada/apagada: recebe as flags anulada_*
 * (mesma mecânica da migration 0064) e uma NOVA cédula é encadeada na urna
 * pelo hook votos_alterar.js.
 *
 * Acrescenta 'voto_alterado' ao select `evento` de `auditoria_events`.
 * Idempotente; rollback remove o valor do select.
 */
migrate(
  (app) => {
    const aud = app.findCollectionByNameOrId('auditoria_events')
    const evento = aud.fields.getByName('evento')
    const valores = evento.values || []
    if (valores.indexOf('voto_alterado') === -1) {
      evento.values = valores.concat(['voto_alterado'])
    }
    app.save(aud)
  },
  (app) => {
    try {
      const aud = app.findCollectionByNameOrId('auditoria_events')
      const evento = aud.fields.getByName('evento')
      evento.values = (evento.values || []).filter((v) => v !== 'voto_alterado')
      app.save(aud)
    } catch (_) {}
  },
)
