/// <reference path="../pb_data/types.d.ts" />
/**
 * Migration 0083 — SEED das 3 sessões da assembleia permanente do Lago Azul (rodada 1)
 * =====================================================================================
 * Sessão 1: 16/10/2026 — abertura conforme edital 19h30 (22:30Z), encerramento 21h30 (00:30Z de 17/10)
 * Sessão 2: 16/11/2026 — abertura conforme edital 19h30 (22:30Z), encerramento 20h00 (23:00Z)
 * Sessão 3: 15/12/2026 — abertura 19h00 (22:00Z), encerramento 20h00 (23:00Z)
 *
 * Convenção de fuso do projeto (migrations 0072/0073): datas gravadas em UTC com o
 * horário de Brasília −3h.
 *
 * Idempotente: busca por deliberacao+numero antes de criar. No-op em instância sem
 * a assembleia orvq60ibgkilkbq.
 */
migrate(
  (app) => {
    const ASM = 'orvq60ibgkilkbq'
    try {
      app.findRecordById('deliberacoes', ASM)
    } catch (err) {
      console.log('[0083] assembleia ' + ASM + ' não existe nesta instância — seed no-op')
      return
    }

    const SESSOES = [
      {
        numero: 1,
        titulo: 'Sessão 1 — 16/10/2026 (abertura conforme edital, encerramento 21h30)',
        abertura: '2026-10-16 22:30:00.000Z', // 19h30 Brasília
        encerramento: '2026-10-17 00:30:00.000Z', // 21h30 Brasília
        status: 'encerrada',
        obs: 'Abertura conforme edital (19h30). Reabertura da AGE suspensa; encerramento às 21h30.',
      },
      {
        numero: 2,
        titulo: 'Sessão 2 — 16/11/2026 (abertura conforme edital, encerramento 20h00)',
        abertura: '2026-11-16 22:30:00.000Z', // 19h30 Brasília
        encerramento: '2026-11-16 23:00:00.000Z', // 20h00 Brasília
        status: 'encerrada',
        obs: 'Abertura conforme edital (19h30). Sessão suspensa; encerramento às 20h00.',
      },
      {
        numero: 3,
        titulo: 'Sessão 3 — 15/12/2026 (19h00 às 20h00)',
        abertura: '2026-12-15 22:00:00.000Z', // 19h00 Brasília
        encerramento: '2026-12-15 23:00:00.000Z', // 20h00 Brasília
        status: 'encerrada',
        obs: 'Reabertura para coleta eletrônica final; encerramento às 20h00.',
      },
    ]

    for (const s of SESSOES) {
      const achadas = app.findRecordsByFilter(
        'assembleias_sessoes',
        'deliberacao = {:d} && numero = {:n}',
        '',
        1,
        0,
        { d: ASM, n: s.numero },
      )
      if (achadas && achadas.length > 0) {
        console.log('[0083] sessão ' + s.numero + ' já existe — mantida')
        continue
      }
      const col = app.findCollectionByNameOrId('assembleias_sessoes')
      const rec = new Record(col)
      rec.set('deliberacao', ASM)
      rec.set('numero', s.numero)
      rec.set('titulo', s.titulo)
      rec.set('abertura_em', new DateTime(s.abertura))
      rec.set('encerramento_em', new DateTime(s.encerramento))
      rec.set('status', s.status)
      rec.set('observacao', s.obs)
      app.save(rec)
      console.log(
        '[0083] sessão ' + s.numero + ' criada (' + s.abertura + ' → ' + s.encerramento + ')',
      )
    }
  },
  (app) => {
    // Down: remove apenas as 3 sessões seeded da assembleia Lago Azul.
    try {
      const sess = app.findRecordsByFilter(
        'assembleias_sessoes',
        'deliberacao = {:d}',
        'numero',
        10,
        0,
        { d: 'orvq60ibgkilkbq' },
      )
      for (const s of sess) app.delete(s)
    } catch (err) {
      console.log('[0083] rollback: ' + err)
    }
  },
)
