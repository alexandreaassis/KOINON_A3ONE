/**
 * Hook POST /backend/v1/presencas/corrigir — correção/COMPLEMENTO de presença existente
 * =============================================================================
 * Fluxo OFICIAL da UI (/mesa/presenca, botão "Corrigir presença" na linha da
 * unidade): corrige uma presença JÁ REGISTRADA da unidade numa deliberação/sessão
 * — forma do comparecimento (presencial/procuração) e dados do(a) procurador(a)
 * (nome/CPF). Regras permanentes respeitadas:
 *  - UPDATE in place do registro apontado (nunca delete, nunca duplicado);
 *  - dados originais preservados: o valor ANTERIOR de cada campo sobrescrito
 *    fica registrado no evento de auditoria encadeado;
 *  - justificativa do operador OBRIGATÓRIA (mínimo 5 caracteres), gravada na
 *    auditoria junto com o id da presença, valores anteriores e novos.
 *
 * Auditoria: evento encadeado 'presenca_corrigida' (valor adicionado ao select
 * pelo migration 0089) — append-only, hash sequencial NO FIM da cadeia.
 *
 * Cuidado JSVM: auxiliares inline em cada callback routerAdd; nenhum rawText.
 */

routerAdd('POST', '/backend/v1/presencas/corrigir', (e) => {
  // ---------- helpers inline (JSVM/goja) ----------
  function registrarAuditoria(app, dados) {
    try {
      const audCol = app.findCollectionByNameOrId('auditoria_events')
      let ultimoHash = '0000000000000000000000000000000000000000000000000000000000000000'
      let proximoSeq = 1
      try {
        const ultimos = app.findRecordsByFilter('auditoria_events', '', '-sequencial', 1, 0)
        if (ultimos && ultimos.length > 0) {
          const u = ultimos[0]
          ultimoHash = u.getString('hash_evento') || ultimoHash
          proximoSeq = (u.getInt('sequencial') || 0) + 1
        }
      } catch (_) {}

      const dataHora = new Date().toISOString().replace('T', ' ').substring(0, 19)
      const payload = JSON.stringify({
        evento: dados.evento,
        data_hora: dataHora,
        unidade: dados.unidade || '',
        fator: dados.fator || '',
        dispositivo: dados.dispositivo || '',
        sequencial: proximoSeq,
        hash_anterior: ultimoHash,
      })
      const hashEvento = $security.sha256(ultimoHash + ':' + payload)

      const rec = new Record(audCol)
      rec.set('evento', dados.evento)
      rec.set('data_hora', dataHora)
      if (dados.unidade) rec.set('unidade', dados.unidade)
      rec.set('fator', dados.fator || 'sistema')
      rec.set('dispositivo', dados.dispositivo || 'painel-mesa')
      rec.set('sequencial', proximoSeq)
      rec.set('hash_evento', hashEvento)
      rec.set('hash_anterior', ultimoHash)
      app.save(rec)
      return rec
    } catch (err) {
      console.log('Erro ao registrar auditoria em presenca_corrigir:', err)
      return null
    }
  }

  function descricaoUnidade(unid) {
    if (!unid) return 'unidade desconhecida'
    const idf = unid.getString('identificador') || ''
    const bloco = unid.getString('bloco') || ''
    const resp = unid.getString('responsavel_nome') || ''
    let s = 'Unidade ' + idf
    if (bloco) s += '/' + bloco
    if (resp) s += ' (' + resp + ')'
    return s
  }

  // ---------- auth: só mesa/admin ----------
  const operador = e.auth
  if (!operador) {
    return e.json(403, { success: false, message: 'Acesso não autenticado.' })
  }
  const operadorRole = operador.getString('role')
  if (operadorRole !== 'mesa' && operadorRole !== 'admin') {
    return e.json(403, {
      success: false,
      message: 'Acesso restrito aos perfis de Mesa e Administrador.',
    })
  }

  const body = e.requestInfo().body || {}
  const presencaId = (body.presencaId || '').trim()
  const formaBruta = (body.forma || '') + ''
  const forma = formaBruta === 'procuracao' || formaBruta === 'remoto' ? formaBruta : 'presencial'
  const nomeProcurador = ((body.nomeProcurador || '') + '').trim().substring(0, 200)
  const cpfProcurador = ((body.cpfProcurador || '') + '').replace(/\D/g, '').substring(0, 11)
  const justificativa = ((body.justificativa || '') + '').trim().substring(0, 1000)

  // ---------- validações ----------
  if (!presencaId) {
    return e.json(400, { success: false, message: 'presencaId é obrigatório.' })
  }
  if (justificativa.length < 5) {
    return e.json(400, {
      success: false,
      message: 'Correção de presença exige justificativa (mínimo 5 caracteres).',
      codigo: 'JUSTIFICATIVA_OBRIGATORIA',
    })
  }
  if (forma === 'procuracao') {
    if (nomeProcurador.length < 3) {
      return e.json(400, {
        success: false,
        message: 'Nome do(a) procurador(a) é obrigatório (mínimo 3 caracteres).',
        codigo: 'NOME_PROCURADOR_OBRIGATORIO',
      })
    }
    if (cpfProcurador.length !== 11) {
      return e.json(400, {
        success: false,
        message: 'CPF do(a) procurador(a) inválido ou incompleto.',
        codigo: 'CPF_PROCURADOR_INVALIDO',
      })
    }
  }

  // ---------- presença alvo ----------
  let presenca
  try {
    presenca = e.app.findRecordById('presencas', presencaId)
  } catch (_) {
    return e.json(404, { success: false, message: 'Presença não encontrada.' })
  }

  const deliberacaoId = presenca.getString('deliberacao')
  const unidadeId = presenca.getString('unidade')

  let delib = null
  try {
    delib = e.app.findRecordById('deliberacoes', deliberacaoId)
  } catch (_) {}
  let unidadeRec = null
  try {
    unidadeRec = e.app.findRecordById('unidades', unidadeId)
  } catch (_) {}

  // ---------- valores ANTERIORES (preservados na auditoria, nunca apagados) ----------
  const tipoAnterior = presenca.getString('tipo')
  const nomeProcAnterior = presenca.getString('procurador_nome') || ''
  const cpfProcAnterior = presenca.getString('procurador_documento') || ''

  let mudouForma = false
  let mudouProcurador = false

  // ---------- UPDATE in place ----------
  // v0.0.454: a forma 'remoto' entra como terceira opção — a presença de uma
  // unidade que participou pelo canal digital (não no plenário) pode ser
  // corrigida de presencial para remoto (caso: unidade 701, Sessão 1), e
  // vice-versa. O quadro 2 do boletim de urna (BoletimUrnaDocumento.tsx)
  // classifica tipo='remoto' como "Remoto Eletrônico".
  if (forma === 'procuracao') {
    if (tipoAnterior !== 'procuracao') mudouForma = true
    if (nomeProcurador !== nomeProcAnterior || cpfProcurador !== cpfProcAnterior)
      mudouProcurador = true
    if (!mudouForma && !mudouProcurador) {
      return e.json(409, {
        success: false,
        message:
          'A presença desta unidade já está registrada como por procuração com o mesmo procurador — nada foi alterado.',
        codigo: 'NADA_A_CORRIGIR',
      })
    }
    presenca.set('tipo', 'procuracao')
    presenca.set('procurador_nome', nomeProcurador)
    presenca.set('procurador_documento', cpfProcurador)
  } else if (forma === 'remoto') {
    if (tipoAnterior === 'remoto' && !nomeProcAnterior && !cpfProcAnterior) {
      return e.json(409, {
        success: false,
        message:
          'A presença desta unidade já está registrada como remota, sem procurador — nada foi alterado.',
        codigo: 'NADA_A_CORRIGIR',
      })
    }
    mudouForma = tipoAnterior !== 'remoto'
    mudouProcurador = !!(nomeProcAnterior || cpfProcAnterior)
    // forma remota: os dados do procurador deixam de valer no registro
    presenca.set('tipo', 'remoto')
    presenca.set('procurador_nome', '')
    presenca.set('procurador_documento', '')
  } else {
    if (tipoAnterior === 'presencial' && !nomeProcAnterior && !cpfProcAnterior) {
      return e.json(409, {
        success: false,
        message:
          'A presença desta unidade já está registrada como presencial, sem procurador — nada foi alterado.',
        codigo: 'NADA_A_CORRIGIR',
      })
    }
    mudouForma = tipoAnterior !== 'presencial'
    mudouProcurador = !!(nomeProcAnterior || cpfProcAnterior)
    // forma presencial: os dados do procurador deixam de valer no registro
    presenca.set('tipo', 'presencial')
    presenca.set('procurador_nome', '')
    presenca.set('procurador_documento', '')
  }

  try {
    e.app.save(presenca)
  } catch (err) {
    return e.json(500, {
      success: false,
      message: 'Não foi possível corrigir a presença: ' + ((err && err.message) || 'erro interno'),
    })
  }

  // ---------- auditoria encadeada (novo evento NO FIM da cadeia) ----------
  const operadorNome = operador.getString('name') || operador.getString('email') || 'Mesa'
  const sessaoTxt = presenca.getString('sessao')
    ? ' (sessão ' + presenca.getString('sessao') + ')'
    : ' (legado/sem sessão)'
  const antesTxt =
    'ANTES: forma=' +
    (tipoAnterior || '?') +
    (nomeProcAnterior || cpfProcAnterior
      ? ', procurador=' + (nomeProcAnterior || '—') + ' (CPF ' + (cpfProcAnterior || '—') + ')'
      : ', sem procurador')
  const depoisTxt =
    'DEPOIS: forma=' +
    forma + // já normalizada (presencial | remoto | procuracao)
    (forma === 'procuracao'
      ? ', procurador=' + nomeProcurador + ' (CPF ' + cpfProcurador + ')'
      : ', sem procurador')

  registrarAuditoria(e.app, {
    evento: 'presenca_corrigida',
    unidade: unidadeId,
    fator:
      'CORREÇÃO DE PRESENÇA — registro ' +
      presenca.id +
      sessaoTxt +
      ' da assembleia "' +
      (delib ? delib.getString('titulo') : deliberacaoId) +
      '" — ' +
      descricaoUnidade(unidadeRec) +
      ' — ' +
      antesTxt +
      ' — ' +
      depoisTxt +
      ' — dados anteriores preservados nesta trilha, nunca apagados' +
      ' — justificativa: ' +
      justificativa +
      ' — operador: ' +
      operadorNome,
    dispositivo: 'painel-mesa/presenca',
  })

  return e.json(200, {
    success: true,
    presencaId: presenca.id,
    forma: forma,
    message: 'Presença corrigida — alteração registrada na trilha de auditoria com justificativa.',
  })
})
