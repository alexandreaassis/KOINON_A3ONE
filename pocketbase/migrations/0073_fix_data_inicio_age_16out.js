/// <reference path="../pb_data/types.d.ts" />
/**
 * Migration 0073 — corrige data_inicio da Assembleia Extraordinária 16/out/2026
 * (id xdsbv7ge3f97wc8).
 *
 * Sintoma: o carimbo "Abertura" do Boletim de Urna mostrava 15/10/2026, 21:00.
 * Causa: data_inicio gravada como meia-noite UTC de 16/10 (2026-10-16 00:00:00Z);
 * formatada em America/Sao_Paulo (UTC-3) vira 15/10 às 21:00 do dia anterior.
 *
 * Correção: a abertura real foi 16/10/2026 às 19:30 de Brasília, que em UTC é
 * 2026-10-16 22:30:00.000Z. A formatação pt-BR do navegador (fuso de Brasília)
 * então exibe exatamente 16/10/2026, 19:30.
 *
 * Idempotente: só grava quando o valor atual difere do alvo; em instância sem a
 * assembleia, é no-op (nada a corrigir). Nunca executa fora de migration.
 */
migrate(
  (app) => {
    let rec
    try {
      rec = app.findRecordById('deliberacoes', 'xdsbv7ge3f97wc8')
    } catch (err) {
      // Assembleia não existe nesta instância (ex.: cópia limpa) — nada a fazer.
      return
    }
    const alvo = '2026-10-16 22:30:00.000Z'
    let atual = ''
    try {
      atual = rec.getDateTime('data_inicio').string()
    } catch (err) {
      atual = ''
    }
    if (atual === alvo) return // já aplicada — idempotente
    rec.set('data_inicio', new DateTime(alvo))
    app.save(rec)
  },
  (app) => {
    // Down: restaura o valor gravado antes da correção (meia-noite UTC de 16/10,
    // definido pela 0072), preservando o histórico da correção.
    try {
      const rec = app.findRecordById('deliberacoes', 'xdsbv7ge3f97wc8')
      rec.set('data_inicio', new DateTime('2026-10-16 00:00:00.000Z'))
      app.save(rec)
    } catch (err) {}
  },
)
