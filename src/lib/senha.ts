/**
 * Regra única de senha definida pelo usuário (morador/mesa/admin).
 *
 * Padrão vigente (v0.0.260): mínimo de 8 caracteres, com pelo menos uma LETRA,
 * um NÚMERO e um SÍMBOLO — o mesmo padrão do gerador de senha temporária dos
 * hooks (provisionamento_acesso.js / usuarios_gestao.js), que produz exatamente
 * 8 caracteres com letra + número + símbolo garantidos e exclui l/I/O/0/1/| para
 * facilitar a leitura. As duas telas onde o usuário DEFINE a nova senha —
 * troca obrigatória no primeiro acesso (TrocarSenhaObrigatoria) e redefinição
 * por link de e-mail (RedefinirSenha) — usam o texto e a validação daqui.
 * Este módulo NÃO toca no gerador de senha temporária (backend).
 */

export const MSG_REQUISITOS_SENHA =
  'Mínimo de 8 caracteres, com pelo menos uma letra, um número e um símbolo (ex.: ! @ # % & * ? -).'

/** Verifica se a senha atende ao padrão: ≥8 chars, letra + número + símbolo. */
export function senhaAtendePadrao(senha: string): boolean {
  return (
    !!senha &&
    senha.length >= 8 &&
    /[a-zA-Z]/.test(senha) &&
    /\d/.test(senha) &&
    /[^a-zA-Z0-9]/.test(senha)
  )
}

/** Mensagem de erro quando a senha NÃO atende ao padrão. */
export function msgErroPadraoSenha(): string {
  return 'A nova senha deve ter no mínimo 8 caracteres, com pelo menos uma letra, um número e um símbolo.'
}
