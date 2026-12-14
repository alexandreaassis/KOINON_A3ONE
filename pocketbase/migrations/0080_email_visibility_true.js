/**
 * Backfill idempotente: emailVisibility = true para todos os registros de
 * `users` (moradores e mesa). O PocketBase só retorna o campo `email` em
 * listagem quando emailVisibility está ativo no registro — sem isso a gestão
 * de usuários mostrava e-mail apenas do próprio usuário logado.
 *
 * Feito com UPDATE SQL direto (não via SDK/record.save) para NÃO disparar os
 * hooks onRecordCreate/onRecordUpdate da collection users em cascata.
 * Idempotente: só atualiza as linhas onde ainda está false/0.
 */
migrate(
  (app) => {
    if (!app.hasTable('users')) return

    const res = app
      .db()
      .newQuery(
        'UPDATE users SET emailVisibility = 1 WHERE emailVisibility IS NULL OR emailVisibility = 0',
      )
      .execute()

    console.log(
      '[0080_email_visibility_true] registros atualizados:',
      res && res.rowsAffected !== undefined ? res.rowsAffected : 'ok',
    )
  },
  (app) => {
    // down: volta ao estado anterior (todos sem visibilidade de e-mail)
    if (!app.hasTable('users')) return
    app.db().newQuery('UPDATE users SET emailVisibility = 0').execute()
  },
)
