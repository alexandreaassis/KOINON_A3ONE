///
/// Multi-unidade na Gestão de Usuários (parte 1 de 3): converte o campo
/// `unidades` da collection users de relação ÚNICA (maxSelect <= 1 — criado
/// assim na migration 1768400000000, o que fazia o PocketBase descartar todo
/// id menos um ao salvar) para relação MÚLTIPLA (maxSelect 99), preservando o
/// id já gravado (snapshot do valor escalar ANTES da alteração de tipo,
/// regravado como array de 1 elemento depois — nada é perdido nem expandido).
///
/// Idempotente: em banco sem o campo é no-op; em campo já múltiplo apenas
/// normaliza valores escalares remanescentes para array. NÃO faz backfill do
/// campo legado `unidade` (regra do projeto: dados gravados não são alterados
/// além do necessário — o fallback ao legado fica no front/hook).
///

migrate(
  (app) => {
    let users
    try {
      users = app.findCollectionByNameOrId('_pb_users_auth_')
    } catch (_) {
      return // banco vazio / sem users: no-op
    }

    let field
    try {
      field = users.fields.getByName('unidades')
    } catch (_) {
      field = null
    }
    if (!field) {
      return // sem o campo (banco novo): no-op
    }

    // 1. Snapshot dos valores escalares ANTES da alteração de tipo (a leitura
    // depois da troca dependeria da interpretação da nova coluna JSON).
    const escalares = {}
    try {
      const todos = app.findRecordsByFilter('users', '', '-created', 10000, 0)
      for (let i = 0; i < todos.length; i++) {
        const rec = todos[i]
        let v = null
        try {
          v = rec.get('unidades')
        } catch (_) {}
        if (typeof v === 'string' && v.trim() && v.trim() !== 'none') {
          escalares[rec.id] = v.trim()
        }
      }
    } catch (err) {
      console.log('Aviso no snapshot de users.unidades (migration 1769000000000):', err)
    }

    // 2. Recria o campo como relação MÚLTIPLA (mesma collectionId/cascade,
    // obrigatório para o PocketBase tratar o valor como array de ids).
    try {
      users.fields.removeByName('unidades')
      users.fields.add(
        new RelationField({
          name: 'unidades',
          required: false,
          system: false,
          collectionId: app.findCollectionByNameOrId('unidades').id,
          cascadeDelete: false,
          maxSelect: 99,
        }),
      )
      app.save(users)
    } catch (err) {
      console.log('Erro ao converter users.unidades para relação múltipla:', err)
      throw err
    }

    // 3. Regrava cada valor escalar preservado como array de 1 elemento.
    for (const userId in escalares) {
      try {
        const rec = app.findRecordById('users', userId)
        if (!rec) continue
        const v = rec.get('unidades')
        if (Array.isArray(v) && v.length > 0) continue // já migrado neste registro
        rec.set('unidades', [escalares[userId]])
        app.save(rec)
      } catch (err) {
        console.log('Aviso ao normalizar unidades do usuário ' + userId + ':', err)
      }
    }
  },
  (app) => {
    // Down: volta a relação para única mantendo o PRIMEIRO id de cada usuário
    // (o campo legado `unidade` permanece intacto — nenhum vínculo se perde de
    // fato enquanto o legado existir).
    try {
      const users = app.findCollectionByNameOrId('_pb_users_auth_')
      const field = users.fields.getByName('unidades')
      if (!field) return
      try {
        const todos = app.findRecordsByFilter('users', '', '-created', 10000, 0)
        for (let i = 0; i < todos.length; i++) {
          const rec = todos[i]
          let v = null
          try {
            v = rec.get('unidades')
          } catch (_) {}
          if (Array.isArray(v)) {
            rec.set('unidades', v.length > 0 ? String(v[0]) : '')
            app.save(rec)
          }
        }
      } catch (_) {}
      users.fields.removeByName('unidades')
      users.fields.add(
        new RelationField({
          name: 'unidades',
          required: false,
          system: false,
          collectionId: app.findCollectionByNameOrId('unidades').id,
          cascadeDelete: false,
          maxSelect: 0,
        }),
      )
      app.save(users)
    } catch (err) {
      console.log('Erro no down da migration 1769000000000:', err)
    }
  },
)
