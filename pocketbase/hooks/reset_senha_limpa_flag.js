/**
 * Hook reset_senha_limpa_flag.js
 *
 * Corrige o loop de troca de senha: contas provisionadas pela mesa vêm com
 * users.deve_trocar_senha = true; quando o usuário redefine a senha pelo link
 * "Esqueci minha senha" (fluxo nativo do PocketBase: requestPasswordReset ->
 * confirm-password-reset), a senha era trocada mas o flag permanecia true e o
 * ProtectedRoute mandava o usuário de volta para /trocar-senha após o login.
 *
 * onRecordConfirmPasswordResetRequest dispara quando o usuário CONFIRMA a nova
 * senha pelo link do e-mail. No PocketBase v0.36 o handler nativo salva o
 * registro DEPOIS de disparar este hook (SetPassword -> Save), então limpar o
 * flag aqui ANTES de e.next() grava a senha nova e deve_trocar_senha = false
 * na MESMA gravação. Quem usou o "esqueci minha senha" comprovou a posse do
 * e-mail e não precisa mais da troca obrigatória.
 *
 * Contas provisionadas que NÃO usam esse fluxo continuam caindo em
 * /trocar-senha normalmente (ProtectedRoute e tela de troca intocados): o
 * provisionamento (provisionamento_acesso.js) segue criando a conta com o
 * flag true e nada mais o limpa.
 *
 * Convenção JSVM do projeto: TODAS as funções auxiliares ficam INLINE dentro
 * do callback (pool de JSVM não compartilha top-level entre callbacks).
 */
onRecordConfirmPasswordResetRequest((e) => {
  try {
    const user = e.record
    if (user && user.id && user.getBool('deve_trocar_senha')) {
      user.set('deve_trocar_senha', false)
      console.log('deve_trocar_senha limpo na confirmação de redefinição de senha:', user.id)
    }
  } catch (err) {
    console.log('Aviso ao limpar deve_trocar_senha na redefinição de senha:', err)
  }
  e.next()
}, 'users')
