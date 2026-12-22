/// <reference path="../pb_data/types.d.ts" />
/**
 * Migration 0085 — vínculo de presenças à sessão (art. 1.353 §§ 1º-3º CC) — RODADA 2
 * ================================================================================
 * Somente para a assembleia orvq60ibgkilkbq. Idempotente.
 *
 * A migration 0084 re-vinculou à Sessão 2 (16/11/2026, 19h30–20h00 local) as
 * presenças presenciais lançadas em 26–27/11, mas a janela usada na condição
 * ("2026-11-26 03:00:00" a "2026-11-28 03:00:00" UTC) deixou FORA as 5 presenças
 * presenciais lançadas em 25–26/11 ~23h50 de Brasília (02:51–02:55 UTC de 26/11,
 * criadas 2026-11-26 02:51:52 a 02:55:33Z), que ficaram com o campo `sessao`
 * vazio. Esta rodada 2 as vincula à Sessão 2:
 *   - `sessao` ← Sessão 2 (kjoxfu5dw1q4otl na instância de origem);
 *   - `data_hora` ← abertura da Sessão 2 (16/11/2026 22:30Z = 19h30 Brasília),
 *     como já feito na rodada 1;
 *   - data ORIGINAL preservada em `entrada_em` (nunca sobrescrito se já preenchido);
 *   - evento NOVO em auditoria_events por presença vinculada ('presenca_presencial_revinculada'),
 *     no final da cadeia — nenhum evento antigo é reescrito.
 * Nunca toca cédulas, comprovantes, hashes ou recibos.
 *
 * CONVENÇÃO DE FUSO do projeto (0072/0073): datas em UTC = horário de Brasília −3h.
 */
migrate(
  (app) => {
    const ASM = 'orvq60ibgkilkbq'
    const MOTIVO = 'Vinculação sessão permanente art. 1.353 — rodada 2'

    try {
      app.findRecordById('deliberacoes', ASM)
    } catch (err) {
      console.log('[0085] assembleia ' + ASM + ' não existe nesta instância — no-op')
      return
    }

    // Sessão 2 (16/11/2026, abertura 22:30Z = 19h30 Brasília)
    let s2 = []
    try {
      s2 = app.findRecordsByFilter(
        'assembleias_sessoes',
        'deliberacao = {:d} && numero = {:n}',
        '',
        1,
        0,
        { d: ASM, n: 2 },
      )
    } catch (err) {
      s2 = []
    }
    if (!s2 || s2.length === 0) {
      console.log('[0085] sessões ainda não semeadas (0083 não aplicada?) — no-op')
      return
    }
    const S2_ID = s2[0].id

    // ---------- helpers inline (JSVM/goja) ----------
    function ultimoEvento() {
      try {
        const u = app.findRecordsByFilter('auditoria_events', '', '-sequencial', 1, 0)
        if (u && u.length > 0) {
          return {
            hash:
              u[0].getString('hash_evento') ||
              '0000000000000000000000000000000000000000000000000000000000000000',
            seq: u[0].getInt('sequencial') || 0,
          }
        }
      } catch (_) {}
      return { hash: '0000000000000000000000000000000000000000000000000000000000000000', seq: 0 }
    }
    let cadencia = ultimoEvento()
    function auditar(dados) {
      cadencia.seq += 1
      const dataHora = new Date().toISOString().replace('T', ' ').substring(0, 19)
      const payload = JSON.stringify({
        evento: dados.evento,
        data_hora: dataHora,
        unidade: dados.unidade || '',
        fator: dados.fator || '',
        dispositivo: 'migration-0085',
        sequencial: cadencia.seq,
        hash_anterior: cadencia.hash,
      })
      const hashEvento = $security.sha256(cadencia.hash + ':' + payload)
      const col = app.findCollectionByNameOrId('auditoria_events')
      const rec = new Record(col)
      rec.set('evento', dados.evento)
      rec.set('data_hora', dataHora)
      if (dados.unidade) rec.set('unidade', dados.unidade)
      rec.set('fator', dados.fator || MOTIVO)
      rec.set('dispositivo', 'migration-0085')
      rec.set('sequencial', cadencia.seq)
      rec.set('hash_evento', hashEvento)
      rec.set('hash_anterior', cadencia.hash)
      app.save(rec)
      cadencia.hash = hashEvento
    }

    // ---------- alvo: presenciais SEM sessão, lançadas 25–26/11 (~02:51–02:55 UTC de 26/11) ----------
    let vinculadas = 0
    const presencas = app.findRecordsByFilter(
      'presencas',
      'deliberacao = {:d}',
      'created',
      1000,
      0,
      { d: ASM },
    )
    for (const p of presencas) {
      if (p.getString('tipo') !== 'presencial') continue
      if (p.getString('sessao') === S2_ID) continue // idempotente
      const created = (p.getString('created') || '').replace('T', ' ').substring(0, 19)
      // Janela de lançamento 25–26/11 (UTC): cobre 02:51–02:55Z de 26/11 que a
      // rodada 1 (condição ≥ 03:00Z) deixou de fora.
      if (created < '2026-11-25 03:00:00' || created > '2026-11-26 03:00:00') continue

      if (!p.getString('entrada_em')) p.set('entrada_em', p.getDateTime('data_hora'))
      p.set('data_hora', new DateTime('2026-11-16 22:30:00.000Z'))
      p.set('sessao', S2_ID)
      app.save(p)
      vinculadas++
      auditar({
        evento: 'presenca_presencial_revinculada',
        unidade: p.getString('unidade'),
        fator:
          MOTIVO +
          ' — presencial lançada em ' +
          created +
          'Z vinculada à sessão 16/11 (data original preservada em entrada_em)',
      })
    }

    console.log('[0085] ===== Vinculação rodada 2 — resumo =====')
    console.log('[0085] presenciais 25–26/11 vinculadas à sessão 16/11: ' + vinculadas)
    console.log('[0085] data/hora original preservada em entrada_em; cédulas e hashes intocados')
  },
  (app) => {
    // Down: no-op — a reversão real (se exigida) vem do backup em backups_migracao (0082).
  },
)
