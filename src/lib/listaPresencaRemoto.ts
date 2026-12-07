/**
 * Assinatura do participante REMOTO na Lista de Presença (v0.0.346).
 *
 * O Koinon não captura imagem/texto de assinatura no voto remoto — a
 * collection `comprovantes` só registra data/hora. A assinatura do remoto é,
 * portanto, o REGISTRO legível do voto: "Voto às HH:MM" (e a data quando não
 * for hoje), renderizado no campo Assinatura em fonte manuscrita sobre a
 * linha pontilhada — o mesmo slot visual das assinaturas da mesa e o mesmo
 * registro da tela, da impressão limpa e do PDF ZapSign.
 */
export const rotuloVotoRemoto = (iso?: string): string => {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const hora = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
  const hoje = new Date()
  const mesmoDia =
    d.getDate() === hoje.getDate() &&
    d.getMonth() === hoje.getMonth() &&
    d.getFullYear() === hoje.getFullYear()
  return mesmoDia ? `Voto às ${hora}` : `Voto em ${d.toLocaleDateString('pt-BR')} às ${hora}`
}
