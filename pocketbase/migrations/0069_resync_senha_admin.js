/// <reference path="../pb_data/types.d.ts" />
/**
 * 0069 — Re-sincroniza a senha do admin com o valor atual do ambiente.
 *
 * Motivação: os lançamentos retroativos da assembleia xdsbv7ge3f97wc8 precisam
 * ser gravados pela mesa (via hook lancamento_fisico.js, que exige sessão de
 * admin autenticada). A senha do admin alexandre@a3one.com.br é controlada pela
 * variável KOINON_ADMIN_SEED_PASSWORD — esta migração re-aplica o valor atual
 * do ambiente caso ele tenha mudado desde a 0048. Em cópias sem a variável,
 * gera uma senha aleatória forte (mesma política da 0048). Nunca loga o valor.
 */
migrate(
  (app) => {
    const NOVA_SENHA = $os.getenv('KOINON_ADMIN_SEED_PASSWORD') || $security.randomString(24)
    let admin
    try {
      admin = app.findAuthRecordByEmail('_pb_users_auth_', 'alexandre@a3one.com.br')
    } catch (_) {
      admin = null
    }
    if (admin) {
      admin.setPassword(NOVA_SENHA)
      app.save(admin)
    }
  },
  (app) => {
    // rollback: sem operação — não há como reverter uma troca de senha
  },
)
