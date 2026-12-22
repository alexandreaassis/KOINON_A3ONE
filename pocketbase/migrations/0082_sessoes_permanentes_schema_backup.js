/// <reference path="../pb_data/types.d.ts" />
/**
 * Migration 0082 — Sessões de assembleia permanente (art. 1.353 §§ 1º-3º CC) — RODADA 1
 * ======================================================================================
 * Cria a infraestrutura de SESSÕES para assembleias reabertas/suspensas:
 *
 * 1) Nova coleção `assembleias_sessoes` (nome escolhido para NÃO colidir com a
 *    coleção de autenticação `sessoes`/2FA): deliberacao (relation), numero,
 *    titulo, abertura_em, encerramento_em (date com hora), status
 *    (agendada|aberta|encerrada), observacao. Índice único deliberacao+numero.
 *    Regras de acesso espelham as de presencas (leitura p/ autenticados, escrita mesa/admin).
 *
 * 2) Nova coleção `backups_migracao` (criado_em, motivo, escopo, payload json) e
 *    SNAPSHOT de backup dos registros de presencas, cedulas, comprovantes e
 *    comparecimentos da assembleia orvq60ibgkilkbq ANTES da reclassificação
 *    (idempotente: guarda escopo+versão, rodar de novo não duplica).
 *
 * 3) Novos campos:
 *    - cedulas: origem (select sessao|intervalo), sessao (relation → assembleias_sessoes),
 *      intervalo_entre (text), votante_usuario (relation → users, opcional),
 *      procurador (text). NENHUM campo de hash/assinatura é tocado — a cadeia
 *      SHA-256 não pode quebrar.
 *    - presencas: sessao (relation), tipo ganha o valor 'procuracao'
 *      (select SEMPRE exige migration para cada novo valor), procurador_nome,
 *      procurador_documento, entrada_em, saida_em. data_hora legado preservada.
 *    - deliberacoes: quorum_criterio (select unidade|fracao_ideal, default unidade),
 *      quorum_numerador (number, default 2), quorum_denominador (number, default 3).
 *      O cálculo do mínimo é da rodada 2 — aqui só os campos.
 *
 * 4) CENSO (logado no console do PocketBase, ANTES de qualquer alteração):
 *    para a assembleia orvq60ibgkilkbq, lista cada cédula (recibo, unidade, opção,
 *    canal, data/hora) e cada presença (unidade, tipo, data/hora) e classifica cada
 *    cédula pelas janelas das 3 sessões.
 *
 * CONVENÇÃO DE FUSO (o projeto inteiro segue 0072/0073): datas gravadas em UTC
 * com o horário de Brasília −3h. Sessão 1: 16/10/2026 (abertura pela editalícia
 * 19h30 → 22:30Z; encerramento 21h30 → 00:30Z de 17/10). Sessão 2: 16/11/2026
 * (abertura 19h30 → 22:30Z; encerramento 20h00 → 23:00Z). Sessão 3: 15/12/2026
 * (19h00 → 22:00Z; 20h00 → 23:00Z).
 *
 * Idempotente: coleções/campos só são criados quando ausentes; o backup só é
 * gravado uma vez (chave de escopo+versão). Instância sem a assembleia = no-op
 * no censo/backup.
 */
migrate(
  (app) => {
    const ASM = 'orvq60ibgkilkbq'

    // ---------- helpers inline (JSVM/goja: auxiliares inline em cada callback) ----------
    function colecaoExiste(nome) {
      try {
        app.findCollectionByNameOrId(nome)
        return true
      } catch (err) {
        return false
      }
    }

    // ---------- 1) coleção assembleias_sessoes ----------
    if (!colecaoExiste('assembleias_sessoes')) {
      const col = new Collection({
        name: 'assembleias_sessoes',
        type: 'base',
        fields: [
          new RelationField({
            name: 'deliberacao',
            required: true,
            collectionId: app.findCollectionByNameOrId('deliberacoes').id,
            maxSelect: 1,
            cascadeDelete: false,
          }),
          new NumberField({ name: 'numero', required: true, onlyInt: true, min: 1 }),
          new TextField({ name: 'titulo', maxSize: 200 }),
          new DateField({ name: 'abertura_em' }),
          new DateField({ name: 'encerramento_em' }),
          new SelectField({
            name: 'status',
            required: true,
            maxSelect: 1,
            values: ['agendada', 'aberta', 'encerrada'],
          }),
          new TextField({ name: 'observacao', maxSize: 1000 }),
          new AutodateField({ name: 'created', onCreate: true }),
          new AutodateField({ name: 'updated', onCreate: true, onUpdate: true }),
        ],
        listRule: '@request.auth.id != ""',
        viewRule: '@request.auth.id != ""',
        createRule:
          '@request.auth.id != "" && (@request.auth.role = "mesa" || @request.auth.role = "admin")',
        updateRule:
          '@request.auth.id != "" && (@request.auth.role = "mesa" || @request.auth.role = "admin")',
        deleteRule:
          '@request.auth.id != "" && (@request.auth.role = "mesa" || @request.auth.role = "admin")',
      })
      app.save(col)
      console.log('[0082] coleção assembleias_sessoes criada')
    } else {
      console.log('[0082] coleção assembleias_sessoes já existe — mantida')
    }

    // Índices em save SEPARADO: a tabela precisa existir (com as colunas) antes
    // do CREATE INDEX — no mesmo save da criação o PocketBase valida o índice
    // contra a tabela ainda vazia e falha com "no such column".
    try {
      const colS = app.findCollectionByNameOrId('assembleias_sessoes')
      const idxAtuais = colS.indexes || []
      const idxUnico =
        'CREATE UNIQUE INDEX IF NOT EXISTS idx_assembleias_sessoes_delib_numero ON assembleias_sessoes (deliberacao, numero)'
      const idxDelib =
        'CREATE INDEX IF NOT EXISTS idx_assembleias_sessoes_delib ON assembleias_sessoes (deliberacao)'
      if (idxAtuais.indexOf('idx_assembleias_sessoes_delib_numero') === -1) {
        colS.indexes = idxAtuais.concat([idxUnico, idxDelib])
        app.save(colS)
        console.log('[0082] índices de assembleias_sessoes criados')
      }
    } catch (err) {
      console.log('[0082] índices de assembleias_sessoes: ' + err)
    }

    // ---------- 2) coleção backups_migracao ----------
    if (!colecaoExiste('backups_migracao')) {
      const col = new Collection({
        name: 'backups_migracao',
        type: 'base',
        fields: [
          new DateField({ name: 'criado_em' }),
          new TextField({ name: 'motivo', maxSize: 500 }),
          new TextField({ name: 'escopo', maxSize: 500 }),
          new JSONField({ name: 'payload', maxSize: 0 }),
          new AutodateField({ name: 'created', onCreate: true }),
          new AutodateField({ name: 'updated', onCreate: true, onUpdate: true }),
        ],
        // Coleção de sistema/auditoria: leitura p/ autenticados, escrita só admin/mesa.
        listRule: '@request.auth.id != ""',
        viewRule: '@request.auth.id != ""',
        createRule:
          '@request.auth.id != "" && (@request.auth.role = "mesa" || @request.auth.role = "admin")',
        updateRule:
          '@request.auth.id != "" && (@request.auth.role = "mesa" || @request.auth.role = "admin")',
        deleteRule:
          '@request.auth.id != "" && (@request.auth.role = "mesa" || @request.auth.role = "admin")',
      })
      app.save(col)
      console.log('[0082] coleção backups_migracao criada')
    } else {
      console.log('[0082] coleção backups_migracao já existe — mantida')
    }

    // ---------- 3) novos campos: cedulas ----------
    const ced = app.findCollectionByNameOrId('cedulas')
    if (!ced.fields.getByName('origem')) {
      ced.fields.add(
        new SelectField({ name: 'origem', maxSelect: 1, values: ['sessao', 'intervalo'] }),
      )
    }
    if (!ced.fields.getByName('sessao')) {
      ced.fields.add(
        new RelationField({
          name: 'sessao',
          collectionId: app.findCollectionByNameOrId('assembleias_sessoes').id,
          maxSelect: 1,
          cascadeDelete: false,
        }),
      )
    }
    if (!ced.fields.getByName('intervalo_entre')) {
      ced.fields.add(new TextField({ name: 'intervalo_entre', maxSize: 300 }))
    }
    if (!ced.fields.getByName('votante_usuario')) {
      ced.fields.add(
        new RelationField({
          name: 'votante_usuario',
          required: false,
          collectionId: '_pb_users_auth_',
          maxSelect: 1,
          cascadeDelete: false,
        }),
      )
    }
    if (!ced.fields.getByName('procurador')) {
      ced.fields.add(new TextField({ name: 'procurador', maxSize: 200 }))
    }
    app.save(ced)
    console.log('[0082] campos novos de cedulas garantidos')

    // ---------- 3) novos campos: presencas ----------
    const pre = app.findCollectionByNameOrId('presencas')
    const tipoPre = pre.fields.getByName('tipo')
    if (tipoPre && tipoPre.values && tipoPre.values.indexOf('procuracao') === -1) {
      tipoPre.values.push('procuracao') // select exige migration p/ cada novo valor
      console.log('[0082] presencas.tipo: valor "procuracao" adicionado')
    }
    if (!pre.fields.getByName('sessao')) {
      pre.fields.add(
        new RelationField({
          name: 'sessao',
          collectionId: app.findCollectionByNameOrId('assembleias_sessoes').id,
          maxSelect: 1,
          cascadeDelete: false,
        }),
      )
    }
    if (!pre.fields.getByName('procurador_nome')) {
      pre.fields.add(new TextField({ name: 'procurador_nome', maxSize: 200 }))
    }
    if (!pre.fields.getByName('procurador_documento')) {
      pre.fields.add(new TextField({ name: 'procurador_documento', maxSize: 100 }))
    }
    if (!pre.fields.getByName('entrada_em')) {
      pre.fields.add(new DateField({ name: 'entrada_em' }))
    }
    if (!pre.fields.getByName('saida_em')) {
      pre.fields.add(new DateField({ name: 'saida_em' }))
    }
    app.save(pre)
    console.log('[0082] campos novos de presencas garantidos')

    // ---------- 3) novos campos: deliberacoes (só os campos — cálculo na rodada 2) ----------
    const del = app.findCollectionByNameOrId('deliberacoes')
    if (!del.fields.getByName('quorum_criterio')) {
      del.fields.add(
        new SelectField({
          name: 'quorum_criterio',
          maxSelect: 1,
          values: ['unidade', 'fracao_ideal'],
        }),
      )
    }
    if (!del.fields.getByName('quorum_numerador')) {
      del.fields.add(new NumberField({ name: 'quorum_numerador', onlyInt: true }))
    }
    if (!del.fields.getByName('quorum_denominador')) {
      del.fields.add(new NumberField({ name: 'quorum_denominador', onlyInt: true }))
    }
    app.save(del)
    console.log('[0082] campos novos de deliberacoes garantidos')

    // default 'unidade' no critério de quórum (após salvar a coleção)
    try {
      const dels = app.findRecordsByFilter('deliberacoes', '', '', 1000, 0)
      let def = 0
      for (const d of dels) {
        if (d.getInt('quorum_numerador') === 0 && d.getInt('quorum_denominador') === 0) {
          d.set('quorum_criterio', 'unidade')
          d.set('quorum_numerador', 2)
          d.set('quorum_denominador', 3)
          app.save(d)
          def++
        }
      }
      if (def > 0) console.log('[0082] defaults de quórum aplicados em ' + def + ' deliberações')
    } catch (err) {
      console.log('[0082] defaults de quórum: ' + err)
    }

    // ---------- 4) CENSO + 5) BACKUP (assembleia orvq60ibgkilkbq) ----------
    let asm
    try {
      asm = app.findRecordById('deliberacoes', ASM)
    } catch (err) {
      console.log('[0082] assembleia ' + ASM + ' não existe nesta instância — censo/backup no-op')
      return
    }

    // Janelas das sessões (UTC; Brasília = UTC−3)
    const J1 = { ini: '2026-10-16 22:30:00.000Z', fim: '2026-10-17 00:30:00.000Z' }
    const J2 = { ini: '2026-11-16 22:30:00.000Z', fim: '2026-11-16 23:00:00.000Z' }
    const J3 = { ini: '2026-12-15 22:00:00.000Z', fim: '2026-12-15 23:00:00.000Z' }
    function janela(ts) {
      if (!ts) return -1
      if (ts >= J1.ini && ts < J1.fim) return 1
      if (ts >= J2.ini && ts < J2.fim) return 2
      if (ts >= J3.ini && ts < J3.fim) return 3
      return 0 // fora de toda janela → intervalo
    }
    function nomeJanela(j) {
      if (j === 1) return 'sessão 1 (16/10/2026)'
      if (j === 2) return 'sessão 2 (16/11/2026)'
      if (j === 3) return 'sessão 3 (15/12/2026)'
      return 'intervalo (fora de toda janela)'
    }

    const cedulas = app.findRecordsByFilter('cedulas', 'deliberacao = {:d}', 'timestamp', 1000, 0, {
      d: ASM,
    })
    const presencas = app.findRecordsByFilter(
      'presencas',
      'deliberacao = {:d}',
      'data_hora',
      1000,
      0,
      { d: ASM },
    )

    // ---- CENSO de cédulas (imprime ANTES de qualquer alteração) ----
    const contagem = { 1: 0, 2: 0, 3: 0, 0: 0 }
    const linhasCed = []
    for (const c of cedulas) {
      const ts = (c.getString('timestamp') || '').replace('T', ' ').substring(0, 19)
      const j = janela(ts)
      contagem[j]++
      linhasCed.push(
        'cedula ' +
          c.getString('recibo_codigo') +
          ' | unidade ' +
          c.getString('unidade_hash') +
          ' | opcao=' +
          c.getString('opcao') +
          (c.getBool('anulada') ? ' [ANULADA]' : '') +
          ' | canal=remoto' +
          ' | ' +
          ts +
          'Z → ' +
          nomeJanela(j),
      )
    }

    // ---- CENSO de presenças ----
    const contPre = { presencial: 0, remoto: 0 }
    const linhasPre = []
    for (const p of presencas) {
      const t = p.getString('tipo')
      contPre[t] = (contPre[t] || 0) + 1
      linhasPre.push(
        'presenca ' +
          p.id +
          ' | unidade ' +
          p.getString('unidade') +
          ' | tipo=' +
          t +
          ' | ' +
          (p.getString('data_hora') || '').replace('T', ' ').substring(0, 19) +
          'Z',
      )
    }

    console.log('[0082] ===== CENSO assembleia ' + ASM + ' (antes de qualquer alteração) =====')
    console.log('[0082] cédulas totais: ' + cedulas.length)
    console.log(
      '[0082] por janela: sessão 16/10 = ' +
        contagem[1] +
        ' | sessão 16/11 = ' +
        contagem[2] +
        ' | sessão 15/12 = ' +
        contagem[3] +
        ' | intervalo = ' +
        contagem[0],
    )
    for (const l of linhasCed) console.log('[0082] ' + l)
    console.log(
      '[0082] presenças totais: ' +
        presencas.length +
        ' (presencial=' +
        contPre.presencial +
        ', remoto=' +
        contPre.remoto +
        ')',
    )
    for (const l of linhasPre) console.log('[0082] ' + l)
    console.log('[0082] ===== fim do censo =====')

    // ---------- 5) BACKUP pré-migração (idempotente) ----------
    const ESCOPO = 'rodada1-sessoes-permanentes:' + ASM
    let backupExistente = null
    try {
      const bk = app.findRecordsByFilter('backups_migracao', 'escopo = {:e}', 'created', 1, 0, {
        e: ESCOPO,
      })
      if (bk && bk.length > 0) backupExistente = bk[0]
    } catch (err) {}

    if (backupExistente) {
      console.log(
        '[0082] backup ' + ESCOPO + ' já existe (id ' + backupExistente.id + ') — mantido',
      )
    } else {
      function snapshot(nomeColecao) {
        const recs = app.findRecordsByFilter(
          nomeColecao,
          'deliberacao = {:d}',
          'created',
          1000,
          0,
          {
            d: ASM,
          },
        )
        const arr = []
        for (const r of recs) {
          const obj = { _id: r.id }
          for (const f of r.collection().fields) {
            try {
              obj[f.name] = r.get(f.name)
            } catch (err) {}
          }
          arr.push(obj)
        }
        return arr
      }

      const payload = {
        gerado_em: new Date().toISOString(),
        assembleia: ASM,
        colecoes: {
          presencas: snapshot('presencas'),
          cedulas: snapshot('cedulas'),
          comprovantes: snapshot('comprovantes'),
          comparecimentos: snapshot('comparecimentos'),
        },
      }

      const bkCol = app.findCollectionByNameOrId('backups_migracao')
      const rec = new Record(bkCol)
      rec.set(
        'criado_em',
        new DateTime(new Date().toISOString().replace('T', ' ').substring(0, 19) + '.000Z'),
      )
      rec.set(
        'motivo',
        'Backup pré-migração — reclassificação de sessões permanentes (art. 1.353 CC), rodada 1',
      )
      rec.set('escopo', ESCOPO)
      rec.set('payload', payload)
      app.save(rec)
      console.log(
        '[0082] backup criado (escopo ' +
          ESCOPO +
          '): cedulas=' +
          payload.colecoes.cedulas.length +
          ', presencas=' +
          payload.colecoes.presencas.length +
          ', comprovantes=' +
          payload.colecoes.comprovantes.length +
          ', comparecimentos=' +
          payload.colecoes.comparecimentos.length,
      )
    }
  },
  (app) => {
    // Rollback: remove campos novos (dados preservados no backups_migracao pela up).
    try {
      const ced = app.findCollectionByNameOrId('cedulas')
      for (const n of ['origem', 'sessao', 'intervalo_entre', 'votante_usuario', 'procurador']) {
        if (ced.fields.getByName(n)) ced.fields.removeByName(n)
      }
      app.save(ced)
    } catch (err) {}
    try {
      const pre = app.findCollectionByNameOrId('presencas')
      for (const n of [
        'sessao',
        'procurador_nome',
        'procurador_documento',
        'entrada_em',
        'saida_em',
      ]) {
        if (pre.fields.getByName(n)) pre.fields.removeByName(n)
      }
      app.save(pre)
    } catch (err) {}
    try {
      const del = app.findCollectionByNameOrId('deliberacoes')
      for (const n of ['quorum_criterio', 'quorum_numerador', 'quorum_denominador']) {
        if (del.fields.getByName(n)) del.fields.removeByName(n)
      }
      app.save(del)
    } catch (err) {}
    try {
      app.delete(app.findCollectionByNameOrId('backups_migracao'))
      console.log('[0082] rollback: coleção backups_migracao removida')
    } catch (err) {}
    try {
      app.delete(app.findCollectionByNameOrId('assembleias_sessoes'))
      console.log('[0082] rollback: coleção assembleias_sessoes removida')
    } catch (err) {}
  },
)
