/**
 * Formatação de data/hora para EXIBIÇÃO no fuso de Brasília.
 *
 * PocketBase grava os timestamps em UTC (cedulas.timestamp, comprovantes.data_hora,
 * criados via toISOString no hook estacao_presencial.js). A correção de fuso é
 * APENAS de exibição: nenhum dado gravado é alterado, nenhuma comparação de data
 * usada em lógica (prazos, janelas, escopo) passa por aqui.
 */

export const FUSO_BRASILIA = 'America/Sao_Paulo'

/**
 * Interpreta o valor gravado como instante UTC.
 * Formato legado sem zona ("2026-12-15 20:56:56.717", com espaço) era lido pelo
 * `new Date` como horário LOCAL — aqui é tratado explicitamente como UTC.
 */
const interpretarComoUtc = (valor: string): Date => {
  const legado = valor.match(/^(\d{4}-\d{2}-\d{2})[ ](\d{2}:\d{2}(:\d{2})?(\.\d+)?)$/)
  if (legado) return new Date(`${legado[1]}T${legado[2]}Z`)
  return new Date(valor)
}

/** ISO/legado UTC → "dd/mm/aaaa hh:mm:ss" no fuso de Brasília (Intl explícito). */
export const formatarDataHoraBrasilia = (iso?: string | null): string => {
  if (!iso) return '—'
  const d = interpretarComoUtc(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleString('pt-BR', { timeZone: FUSO_BRASILIA })
}
