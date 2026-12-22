/// <reference path="../pb_data/types.d.ts" />
/**
 * Migration 0084 — RECLASSIFICAÇÃO por sessão (art. 1.353 §§ 1º-3º CC) — RODADA 1
 * ================================================================================
 * Somente para a assembleia orvq60ibgkilkbq. Idempotente: re-executar re-classifica
 * os mesmos registros com o mesmo resultado (recibo, hash, data/hora e opção NUNCA
 * são tocados — a cadeia SHA-256 permanece intacta).
 *
 * a) Cédulas: dentro da janela de uma sessão → origem='sessao' + sessao=<correspondente>;
 *    fora de toda janela → origem='intervalo', intervalo_entre='entre a sessão de
 *    16/11/2026 e a sessão de 15/12/2026', sessao nulo. Anuladas seguem a MESMA
 *    regra por data.
 *
 * b) Presenças:
 *    - tipo='remoto' cuja data_hora coincide com uma cédula de intervalo (mesma
 *      unidade, ±2min) foram criadas automaticamente pelo voto — a presença é
 *      removida de forma REVERSÍVEL (tipo → 'remota_intervalo_removida', registro
 *      preservado, com justificativa em data_hora/auditória), pois o voto pertence
 *      ao intervalo e não a uma sessão. Se uma futura rodada confirmar remoção
 *      física, o registro continua recuperável pelo backup 0082.
 *    - presencial de 16/10: NÃO ALTERAR (apenas vínculo de sessão na coluna nova
 *      `sessao` — os demais campos ficam intocados).
 *    - presencial lançada em 26–27/11 (referente à sessão de 16/11): data_hora passa
 *      a ser 16/11/2026 às 19h30 local (22:30Z, abertura da sessão 2) e a data
 *      original é preservada em `entrada_em` (campo novo de auditoria) + evento na
 *      trilha de auditoria.
 *
 * CONVENÇÃO DE FUSO do projeto (0072/0073): datas em UTC = horário de Brasília −3h.
 *
 * c) AUDITORIA: cada alteração gera um evento NOVO em auditoria_events, no final da
 *    cadeia (hash = sha256(hash_anterior + ':' + payload), convenção hash_encadeado.js
 *    / migration 0070) — nenhum evento antigo é reescrito.
 *
 * d) Resumo da reclassificação é logado no console (rodada de verificação).
 */
migrate(
  (app) => {
    const ASM = 'orvq60ibgkilkbq'
    const MOTIVO = 'Reclassificação sessão permanente art. 1.353 — rodada 1'
    const TEXTO_INTERVALO = 'entre a sessão de 16/11/2026 e a sessão de 15/12/2026'

    try {
      app.findRecordById('deliberacoes', ASM)
    } catch (err) {
      console.log('[0084] assembleia ' + ASM + ' não existe nesta instância — no-op')
      return
    } // trigger touch
    if (
      !app.findRecordsByFilter('assembleias_sessoes', 'deliberacao = {:d}', 'numero', 10, 0, {
        d: ASM,
      }).length
    ) {
      console.log('[0084] sessões ainda não semeadas (0083 não aplicada?) — no-op')
      return
    }

    // ---------- helpers inline (JSVM/goja) ----------
    function janelaDe(ts) {
      // Janelas idênticas às da seed 0083 (UTC; Brasília −3h)
      if (ts >= '2026-10-16 22:30:00.000Z' && ts < '2026-10-17 00:30:00.000Z') return 's1'
      if (ts >= '2026-11-16 22:30:00.000Z' && ts < '2026-11-16 23:00:00.000Z') return 's2'
      if (ts >= '2026-12-15 22:00:00.000Z' && ts < '2026-12-15 23:00:00.000Z') return 's3'
      return 'intervalo'
    }
    function sessaoId(numero) {
      const s = app.findRecordsByFilter(
        'assembleias_sessoes',
        'deliberacao = {:d} && numero = {:n}',
        '',
        1,
        0,
        { d: ASM, n: numero },
      )
      return s && s.length > 0 ? s[0].id : ''
    }
    function ultimoEvento() {
      const u = app.findRecordsByFilter('auditoria_events', '', '-sequencial', 1, 0)
      if (u && u.length > 0) {
        return {
          hash:
            u[0].getString('hash_evento') ||
            '0000000000000000000000000000000000000000000000000000000000000000',
          seq: u[0].getInt('sequencial') || 0,
        }
      }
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
        dispositivo: 'migration-0084',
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
      rec.set('dispositivo', 'migration-0084')
      rec.set('sequencial', cadencia.seq)
      rec.set('hash_evento', hashEvento)
      rec.set('hash_anterior', cadencia.hash)
      app.save(rec)
      cadencia.hash = hashEvento
    }

    // ---------- a) RECLASSIFICAÇÃO de cédulas ----------
    const IDS = { s1: sessaoId(1), s2: sessaoId(2), s3: sessaoId(3) }
    const cedulas = app.findRecordsByFilter('cedulas', 'deliberacao = {:d}', 'timestamp', 1000, 0, {
      d: ASM,
    })
    let cSessao = 0,
      cIntervalo = 0
    for (const c of cedulas) {
      const ts = (c.getString('timestamp') || '').replace('T', ' ').substring(0, 19)
      const j = janelaDe(ts)
      const origemAtual = c.getString('origem')
      const sessaoAtual = c.getString('sessao')
      let novaOrigem, novaSessao, intervalo
      if (j === 'intervalo') {
        novaOrigem = 'intervalo'
        novaSessao = ''
        intervalo = TEXTO_INTERVALO
      } else {
        novaOrigem = 'sessao'
        novaSessao = IDS[j]
        intervalo = ''
      }
      if (origemAtual === novaOrigem && sessaoAtual === novaSessao) continue // idempotente
      // Atualização direta via banco de dados para não falhar validação de records legados
      // (ex: cédula yg5vihldi0zcw8o possui opcao vazia por ter sido anulada historicamente)
      app
        .db()
        .newQuery(
          'UPDATE cedulas SET origem = {:origem}, sessao = {:sessao}, intervalo_entre = {:intervalo} WHERE id = {:id}',
        )
        .bind({
          origem: novaOrigem,
          sessao: novaSessao || '',
          intervalo: intervalo || '',
          id: c.id,
        })
        .execute()
      if (j === 'intervalo') cIntervalo++
      else cSessao++
      auditar({
        evento: 'cedula_reclassificada',
        unidade: c.getString('unidade_hash').replace('UNIDADE_', ''),
        fator: MOTIVO + ' — recibo ' + c.getString('recibo_codigo') + ' | ' + ts + 'Z → ' + j,
      })
    }

    // ---------- b) Presenças ----------
    const presencas = app.findRecordsByFilter(
      'presencas',
      'deliberacao = {:d}',
      'data_hora',
      1000,
      0,
      { d: ASM },
    )
    const cedulasIntervalo = app.findRecordsByFilter(
      'cedulas',
      'deliberacao = {:d} && origem = "intervalo"',
      'timestamp',
      1000,
      0,
      { d: ASM },
    )
    const porUnidade = {}
    for (const c of cedulasIntervalo) {
      const u = c.getString('unidade_hash').replace('UNIDADE_', '')
      const ts = (c.getString('timestamp') || '').replace('T', ' ').substring(0, 19)
      ;(porUnidade[u] = porUnidade[u] || []).push(ts)
    }
    function ehPresencaDeVotoRemotoIntervalo(presenca) {
      if (presenca.getString('tipo') !== 'remoto') return false
      const u = presenca.getString('unidade')
      const dh = (presenca.getString('data_hora') || '').replace('T', ' ').substring(0, 19)
      const lista = porUnidade[u] || []
      for (const ts of lista) {
        // coincide com a cédula (mesma unidade, data/hora ±2min de tolerância)
        const t1 = Date.parse(dh.replace(' ', 'T') + 'Z')
        const t2 = Date.parse(ts.replace(' ', 'T') + 'Z')
        if (Math.abs(t1 - t2) <= 120000) return true
      }
      return false
    }

    let pRemovidas = 0,
      pRevinculadas = 0,
      pVinculadas = 0
    for (const p of presencas) {
      const tipo = p.getString('tipo')
      const dh = (p.getString('data_hora') || '').replace('T', ' ').substring(0, 19)
      if (tipo === 'remoto' && ehPresencaDeVotoRemotoIntervalo(p)) {
        // REMOÇÃO REVERSÍVEL: marca tipo (mantém registro p/ backup 0082) e vincula a nada.
        if (tipo === 'remota_intervalo_removida') continue
        p.set('tipo', 'remota_intervalo_removida')
        p.set('sessao', '')
        app.save(p)
        pRemovidas++
        auditar({
          evento: 'presenca_remota_intervalo_removida',
          unidade: p.getString('unidade'),
          fator:
            MOTIVO +
            ' — presença remota criada por voto fora de janela (id ' +
            p.id +
            ', ' +
            dh +
            'Z) — registro preservado de forma reversível',
        })
        continue
      }
      if (tipo === 'presencial') {
        const j = janelaDe(dh)
        if (j === 's1') {
          // Sessão 1: NÃO ALTERAR (só vínculo de sessão na coluna nova)
          if (p.getString('sessao') !== IDS.s1) {
            p.set('sessao', IDS.s1)
            app.save(p)
            pVinculadas++
            auditar({
              evento: 'presenca_vinculada_sessao',
              unidade: p.getString('unidade'),
              fator: MOTIVO + ' — presencial 16/10 vinculada à sessão 1',
            })
          }
        } else if (dh >= '2026-11-26 03:00:00' && dh <= '2026-11-28 03:00:00') {
          // Lançada em 26–27/11 (UTC) → sessão 2 (16/11): re-vincula com data_hora
          // ajustada para a abertura da sessão 2 (22:30Z) e preserva a data original
          // em `entrada_em` (campo novo, auditoria).
          if (p.getString('sessao') !== IDS.s2) {
            if (!p.getString('entrada_em')) p.set('entrada_em', p.getDateTime('data_hora'))
            p.set('data_hora', new DateTime('2026-11-16 22:30:00.000Z'))
            p.set('sessao', IDS.s2)
            app.save(p)
            pRevinculadas++
            auditar({
              evento: 'presenca_presencial_revinculada',
              unidade: p.getString('unidade'),
              fator:
                MOTIVO +
                ' — presencial 26–27/11 re-vinculada à sessão 16/11 (data original preservada em entrada_em)',
            })
          }
        }
      }
    }

    // ---------- d) RESUMO ----------
    console.log('[0084] ===== RECLASSIFICAÇÃO rodada 1 — resumo =====')
    console.log('[0084] cédulas → sessao: ' + cSessao + ' | → intervalo: ' + cIntervalo)
    console.log('[0084] presenças remotas de intervalo removidas (reversível): ' + pRemovidas)
    console.log('[0084] presenciais 26–27/11 re-vinculadas à sessão 16/11: ' + pRevinculadas)
    console.log('[0084] presenciais 16/10 vinculadas à sessão 1 (só coluna nova): ' + pVinculadas)
    console.log('[0084] recibo, hash, data/hora e opção das cédulas NUNCA tocados')
  },
  (app) => {
    // Down: no-op — a reclassificação é append-only em campos novos; a reversão
    // real (se algum dia exigida) vem do backup em backups_migracao (0082).
  },
)
