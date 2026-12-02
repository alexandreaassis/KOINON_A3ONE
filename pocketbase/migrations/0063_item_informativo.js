/// <reference path="../pb_data/types.d.ts" />
/**
 * Migration 0063 — Item de pauta "informativo (não deliberativo)"
 *
 * 1) informativo: bool em itens_pauta. Item informativo NÃO recebe voto na
 *    cabine e sai da apuração/boletim/ata/relatório (exibido só como
 *    esclarecimentos).
 * 2) Marca o item 4 (Prisma) da deliberação de teste mt6dwxfs1t4zj64 como
 *    informativo — idempotente (no-op se já marcado / item não existe).
 */
migrate(
  (app) => {
    const itens = app.findCollectionByNameOrId('itens_pauta')
    if (!itens.fields.getByName('informativo')) {
      itens.fields.add(new Field({ type: 'bool', name: 'informativo', required: false }))
      app.save(itens)
    }

    // Backfill idempotente: item 4 Prisma da deliberação de teste.
    try {
      const alvo = app.findRecordsByFilter(
        'itens_pauta',
        "deliberacao = 'mt6dwxfs1t4zj64' && ordem = 4",
        '',
        10,
        0,
      )
      for (const it of alvo) {
        if (!it.getBool('informativo')) {
          it.set('informativo', true)
          app.save(it)
        }
      }
    } catch (err) {
      console.log('0063 backfill item informativo:', err)
    }
  },
  (app) => {
    try {
      const itens = app.findCollectionByNameOrId('itens_pauta')
      if (itens.fields.getByName('informativo')) {
        itens.fields.removeByName('informativo')
        app.save(itens)
      }
    } catch (_) {}
  },
)
