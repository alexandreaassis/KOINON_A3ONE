/// <reference path="../pb_data/types.d.ts" />
/**
 * 0071 — DESATIVA PERMANENTEMENTE a ressincronização automática de senha do admin.
 *
 * Contexto: a migration 0069 (re-sincronização da senha do admin com o valor
 * de KOINON_ADMIN_SEED_PASSWORD) quebrou o login do usuário real da mesa,
 * porque toda cópia/recópia do banco re-aplica migrations e troca a senha
 * novamente. O usuário pediu que NENHUM deploy ou boot do backend volte a
 * sobrescrever a senha da conta admin — a senha passa a ser trocada APENAS
 * pelos fluxos oficiais do app (troca obrigatória no painel, esqueci minha
 * senha com e-mail, ou gerência de usuários da mesa).
 *
 * Esta migration NÃO toca na senha atual (nenhum setPassword, nenhum save no
 * registro admin) e é idempotente: é apenas o registro canônico de que o
 * mecanismo da 0069 está aposentado. Em cópias futuras do banco ela roda como
 * no-op — nenhuma migration posterior volta a ler KOINON_ADMIN_SEED_PASSWORD
 * para gravar senha.
 *
 * A 0069 permanece no histórico (já aplicada, não é reexecutada), mas está
 * anulada por esta migration.
 */
migrate(
  (app) => {
    // Neutro por decisão: a ressincronização automática de senha está
    // desativada em definitivo — nada aqui grava na collection users.
    console.log('[0071] ressincronização automática de senha do admin DESATIVADA (0069 anulada)')
  },
  (app) => {
    // rollback: sem operação — nada foi gravado
  },
)
