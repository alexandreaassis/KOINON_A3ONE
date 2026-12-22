/**
 * Hook POST /backend/v1/votos/alterar — RE-VOTAÇÃO pelo votante (assembleia em votação).
 *
 * Regras de integridade:
 * - A cédula anterior NUNCA é editada nem apagada: recebe anulada=true com
 *   anulada_justificativa="Voto alterado pelo votante em <data>" e anulada_por*
 *   (mesma mecânica de flags do cedulas_anular.js — corrente de hashes intacta).
 * - Exige sessão de morador autenticado e deliberação EM_VOTACAO (recusa em
 *   ABERTA/ENCERRADA/APURADA/PUBLICADA com 409 VOTO_ALTERACAO_NEGADA).
 * - Valida o novo lote com as MESMAS regras do voto_registrar (opção em todos
 *   os itens, proteção dupla contra opção vazia, eleição = 1 escolha por cargo,
 *   regra_locatario) e grava a NOVA cédula encadeada no hash mais recente.
 * - Recicla o token de voto da unidade (o original já foi consumido).
 * - Cédulas legadas com opcao="" violam o required da 0061: toda gravação em
 *   cédula usa saveNoValidate (mesmo cuidado do cedulas_anular.js).
 * - Registra evento 'voto_alterado' na trilha de auditoria (migration 0066).
 * Responde com o NOVO recibo.
 */

routerAdd('POST', '/backend/v1/votos/alterar', (e) => {
  function calcularSha256(str) {
    return $security.sha256(str || '')
  }

  function gerarCodigoConferencia() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
    let code = ''
    for (let i = 0; i < 8; i++) {
      const idx = Math.floor(Math.random() * chars.length)
      code += chars.charAt(idx)
    }
    return code
  }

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

      const payload = JSON.stringify({
        evento: dados.evento,
        data_hora: dados.data_hora || new Date().toISOString(),
        unidade: dados.unidade || '',
        fator: dados.fator || '',
        dispositivo: dados.dispositivo || '',
        sequencial: proximoSeq,
        hash_anterior: ultimoHash,
      })

      const hashEvento = $security.sha256(ultimoHash + ':' + payload)

      const rec = new Record(audCol)
      rec.set('evento', dados.evento)
      rec.set(
        'data_hora',
        dados.data_hora || new Date().toISOString().replace('T', ' ').substring(0, 19),
      )
      if (dados.unidade) rec.set('unidade', dados.unidade)
      rec.set('fator', dados.fator || 'sistema')
      rec.set('dispositivo', dados.dispositivo || 'servidor')
      rec.set('sequencial', proximoSeq)
      rec.set('hash_evento', hashEvento)
      rec.set('hash_anterior', ultimoHash)
      app.save(rec)
      return rec
    } catch (err) {
      console.log('Erro ao registrar auditoria interna:', err)
    }
  }

  function slugCargo(cargo) {
    return (
      String(cargo || '')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '') || 'sem_cargo'
    )
  }

  const authRecord = e.auth
  if (!authRecord) {
    return e.json(403, { success: false, message: 'Usuário não autenticado' })
  }

  const body = e.requestInfo().body || {}
  const deliberacaoId = body.deliberacaoId
  const votos = body.votos || []
  const dispositivoId = body.dispositivoId || e.requestInfo().headers['user-agent'] || 'web-browser'
  const declaracaoGlobal = !!body.declaracaoRepresentanteLegal

  if (!deliberacaoId || !Array.isArray(votos) || votos.length === 0) {
    return e.json(400, {
      success: false,
      message: 'deliberacaoId e lista de votos são obrigatórios',
    })
  }

  // 1. Deliberação precisa estar EM_VOTACAO
  let delib
  try {
    delib = e.app.findRecordById('deliberacoes', deliberacaoId)
  } catch (_) {
    return e.json(404, { success: false, message: 'Deliberação não encontrada' })
  }

  const statusAtual = delib.getString('status')
  if (statusAtual !== 'EM_VOTACAO') {
    return e.json(409, {
      success: false,
      codigo: 'VOTO_ALTERACAO_NEGADA',
      message:
        'A assembleia não está mais em votação (status atual: ' +
        statusAtual +
        '). Não é possível alterar o voto após o fechamento.',
    })
  }

  // 2. Localizar a sessão consumida do votante nesta deliberação (prova do voto original)
  let sessao
  try {
    const sessoes = e.app.findRecordsByFilter(
      'sessoes',
      "user = {:u} && deliberacao = {:d} && status = 'consumida'",
      '-created',
      1,
      0,
      { u: authRecord.id, d: deliberacaoId },
    )
    if (!sessoes || sessoes.length === 0) {
      return e.json(400, {
        success: false,
        message: 'Nenhum voto anterior localizado para esta unidade nesta deliberação.',
      })
    }
    sessao = sessoes[0]
  } catch (err) {
    return e.json(400, {
      success: false,
      message: 'Erro ao localizar a sessão de voto: ' + (err?.message || ''),
    })
  }

  const unidadeId = sessao.getString('unidade')
  const dataHoraAgora = new Date().toISOString().replace('T', ' ').substring(0, 19)

  // 3. Proteção dupla contra cédula com opção vazia (mesma barreira do voto_registrar)
  for (let i = 0; i < votos.length; i++) {
    const v = votos[i]
    const opcaoBruta = typeof v.opcao === 'string' ? v.opcao.trim() : ''
    if (!v.itemId || !opcaoBruta) {
      return e.json(400, {
        success: false,
        message:
          'Cédula incompleta: há item de pauta sem opção de voto selecionada. Selecione Favorável, Contrário, Abstenção ou um candidato em TODOS os itens antes de confirmar.',
      })
    }
  }

  // 4. Validações por item (mesmas do voto_registrar)
  for (let v of votos) {
    let itemRec
    try {
      itemRec = e.app.findRecordById('itens_pauta', v.itemId)
    } catch (_) {
      return e.json(400, { success: false, message: 'Item de pauta não encontrado: ' + v.itemId })
    }

    if (itemRec.getBool('informativo')) {
      return e.json(400, {
        success: false,
        message:
          'O item "' +
          itemRec.getString('titulo') +
          '" é informativo (não deliberativo) e não recebe voto.',
      })
    }

    const ehItemEleicao = itemRec.getString('tipo_eleicao') === 'eleicao'
    if (ehItemEleicao) {
      const cargosNoItem = {}
      for (const w of votos) {
        if (w.itemId !== v.itemId) continue
        const opcaoW = (typeof w.opcao === 'string' ? w.opcao : '').toLowerCase()
        if (opcaoW.indexOf('candidato:eleicao_') !== 0) continue
        const cargoParte = opcaoW.substring('candidato:eleicao_'.length, opcaoW.lastIndexOf('-'))
        if (cargosNoItem[cargoParte]) {
          return e.json(400, {
            success: false,
            message:
              'Item de eleição "' +
              itemRec.getString('titulo') +
              '": mais de uma escolha para o mesmo cargo (' +
              cargoParte.replace(/_/g, ' ') +
              ').',
          })
        }
        cargosNoItem[cargoParte] = true
      }
    }
  }

  // 5. Hash anônimo da unidade — MESMA fórmula do voto_registrar
  const isNominal = delib.getString('tipo_cedula') === 'nominal'
  const unidadeHash = isNominal
    ? 'UNIDADE_' + unidadeId
    : $security.sha256('SIGILO:' + deliberacaoId + ':' + unidadeId)

  // 5b. v0.0.376 (rodada 2): classificação pela janela de SESSÃO (art. 1.353) —
  // mesma lógica do voto_registrar. Presença remota NÃO é recriada aqui: quem
  // altera voto já tem comparecimento/presença da votação original.
  const sessoesDaDelib = []
  try {
    const raw = e.app.findRecordsByFilter(
      'assembleias_sessoes',
      'deliberacao = {:d} && (status = "aberta" || status = "encerrada")',
      'abertura_em',
      50,
      0,
      { d: deliberacaoId },
    )
    for (let s of raw) {
      sessoesDaDelib.push({
        id: s.id,
        abertura: (s.getString('abertura_em') || '').replace('T', ' ').substring(0, 19),
        encerramento: (s.getString('encerramento_em') || '').replace('T', ' ').substring(0, 19),
      })
    }
  } catch (err) {
    console.log('Aviso ao carregar sessões da deliberação (alteração de voto):', err)
  }
  sessoesDaDelib.sort(function (a, b) {
    return a.abertura < b.abertura ? -1 : a.abertura > b.abertura ? 1 : 0
  })
  function classificarJanelaAgoraAlteracao(agoraStr) {
    if (sessoesDaDelib.length === 0) {
      return { dentro: true, sessaoId: '', intervalo_entre: '' }
    }
    for (let s of sessoesDaDelib) {
      if (s.abertura && s.encerramento && agoraStr >= s.abertura && agoraStr <= s.encerramento) {
        return { dentro: true, sessaoId: s.id, intervalo_entre: '' }
      }
    }
    let anterior = null
    let seguinte = null
    for (let s of sessoesDaDelib) {
      if (s.encerramento && s.encerramento < agoraStr) {
        if (!anterior || s.abertura > anterior.abertura) anterior = s
      } else {
        if (!seguinte || s.abertura < seguinte.abertura) seguinte = s
      }
    }
    let rotulo = ''
    function dataLocal(stamp) {
      const partes = stamp.split(/[- :]/)
      if (partes.length < 3) return stamp.substring(0, 10)
      const y = parseInt(partes[0], 10)
      const mo = parseInt(partes[1], 10)
      const d = parseInt(partes[2], 10)
      const h = parseInt(partes[3] || '0', 10)
      if (h < 3) {
        d -= 1
        if (d < 1) {
          mo -= 1
          if (mo < 1) {
            mo = 12
            y -= 1
          }
          d = new Date(Date.UTC(y, mo, 0)).getUTCDate()
        }
      }
      const mm = mo < 10 ? '0' + mo : String(mo)
      const dd = d < 10 ? '0' + d : String(d)
      return dd + '/' + mm + '/' + y
    }
    if (anterior && seguinte) {
      rotulo =
        'entre a sessão de ' +
        dataLocal(anterior.abertura) +
        ' e a sessão de ' +
        dataLocal(seguinte.abertura)
    } else if (!anterior && seguinte) {
      rotulo = 'antes da sessão de ' + dataLocal(seguinte.abertura)
    } else if (anterior && !seguinte) {
      rotulo = 'após a sessão de ' + dataLocal(anterior.abertura)
    }
    return { dentro: false, sessaoId: '', intervalo_entre: rotulo }
  }
  const classificacao = classificarJanelaAgoraAlteracao(
    new Date().toISOString().replace('T', ' ').substring(0, 19),
  )

  // 6. Transação atômica: anular cédulas anteriores + reciclar token + gravar novo lote
  let reciboCodigo = ''
  let comprovanteId = ''
  let hashAbreviado = ''
  let cedulasAnuladas = 0

  e.app.runInTransaction((txApp) => {
    // A) Anular as cédulas anteriores da unidade nesta deliberação — só flags
    //    anulada_*; opcao/hash_cedula/hash_anterior NUNCA são tocados.
    const justificativa = 'Voto alterado pelo votante em ' + dataHoraAgora
    const nomeVotante =
      authRecord.getString('name') || authRecord.getString('email') || authRecord.id
    let anteriores = []
    try {
      anteriores = txApp.findRecordsByFilter(
        'cedulas',
        'deliberacao = {:d} && unidade_hash = {:uh}',
        '-created',
        500,
        0,
        { d: deliberacaoId, uh: unidadeHash },
      )
    } catch (_) {
      anteriores = []
    }
    for (let c of anteriores) {
      if (c.getBool('anulada')) continue
      c.set('anulada', true)
      c.set('anulada_justificativa', justificativa)
      c.set('anulada_por', 'Votante: ' + nomeVotante)
      c.set('anulada_por_id', authRecord.id)
      c.set('anulada_em', dataHoraAgora)
      // saveNoValidate: cédulas legadas com opcao="" violam o required da 0061
      txApp.saveNoValidate(c)
      cedulasAnuladas++
    }

    // B) Reciclar o token de voto da unidade (o original já foi consumido)
    const novoToken = 'vt_' + $security.randomString(32)
    sessao.set('token_voto', novoToken)
    sessao.set('status', 'consumida')
    txApp.saveNoValidate(sessao)

    // C) Validar opções do novo lote (eleição) e gravar cédulas encadeadas
    function validarOpcaoEleicao(app, itemId, opcao) {
      if (opcao.indexOf('candidato:') !== 0) return null
      let cargoSlug = ''
      let idxStr = ''
      if (opcao.indexOf('candidato:eleicao_') === 0) {
        const separador = opcao.lastIndexOf('-')
        cargoSlug = opcao.substring('candidato:eleicao_'.length, separador)
        idxStr = opcao.substring(separador + 1)
      } else {
        idxStr = opcao.substring('candidato:'.length)
      }
      const idx = parseInt(idxStr, 10)
      if (isNaN(idx) || idx < 0 || String(idx) !== idxStr.trim()) {
        throw new BadRequestError('Índice de candidato inválido: ' + opcao)
      }
      let itemEleicao
      try {
        itemEleicao = app.findRecordById('itens_pauta', itemId)
      } catch (_) {
        throw new BadRequestError('Item de pauta não encontrado: ' + itemId)
      }
      if (itemEleicao.getString('tipo_eleicao') !== 'eleicao') {
        throw new BadRequestError(
          'Voto em candidato só é permitido em item do modo eleição (item: ' + itemId + ')',
        )
      }
      let candidatos = []
      try {
        candidatos = JSON.parse(itemEleicao.getString('candidatos_eleicao') || '[]')
      } catch (_) {
        candidatos = []
      }
      if (!Array.isArray(candidatos) || idx >= candidatos.length) {
        throw new BadRequestError('Candidato não encontrado para este item: ' + opcao)
      }
      if (cargoSlug) {
        const cand = candidatos[idx] || {}
        const cargoCand = slugCargo(String(cand.cargo || '').trim() || 'Sem cargo definido')
        if (cargoCand !== cargoSlug) {
          throw new BadRequestError('Cargo do voto não confere com o cargo do candidato: ' + opcao)
        }
      }
      return idx
    }

    // Último hash da corrente desta deliberação
    let ultimoHashCedula = '0000000000000000000000000000000000000000000000000000000000000000'
    try {
      const ultimasCedulas = txApp.findRecordsByFilter(
        'cedulas',
        'deliberacao = {:delib}',
        '-created',
        1,
        0,
        { delib: deliberacaoId },
      )
      if (ultimasCedulas && ultimasCedulas.length > 0) {
        ultimoHashCedula = ultimasCedulas[0].getString('hash_cedula') || ultimoHashCedula
      }
    } catch (_) {}

    reciboCodigo = gerarCodigoConferencia()
    const cedulasCol = txApp.findCollectionByNameOrId('cedulas')
    let hashesCedulas = []

    for (let v of votos) {
      const opcao = (v.opcao || '').toLowerCase()
      const ehVotoCandidato =
        opcao.indexOf('candidato:') === 0 &&
        validarOpcaoEleicao(txApp, v.itemId, opcao) !== undefined
      if (
        !ehVotoCandidato &&
        !['favoravel', 'contrario', 'abstencao', 'nulo', 'branco'].includes(opcao)
      ) {
        throw new BadRequestError('Opção inválida: ' + opcao)
      }

      const cedulaPayload = JSON.stringify({
        deliberacao: deliberacaoId,
        item: v.itemId,
        unidade_hash: unidadeHash,
        opcao: opcao,
        timestamp: dataHoraAgora,
        recibo_codigo: reciboCodigo,
      })

      const hashAnteriorCedula = ultimoHashCedula
      const hashCedula = calcularSha256(hashAnteriorCedula + ':' + cedulaPayload)
      ultimoHashCedula = hashCedula
      hashesCedulas.push(hashCedula)

      let regraAplicadaItem = ''
      try {
        const itemRecord = txApp.findRecordById('itens_pauta', v.itemId)
        regraAplicadaItem = itemRecord.getString('regra_locatario') || ''
      } catch (_) {}

      const cedRec = new Record(cedulasCol)
      cedRec.set('deliberacao', deliberacaoId)
      cedRec.set('item', v.itemId)
      cedRec.set('unidade_hash', unidadeHash)
      cedRec.set('opcao', opcao)
      cedRec.set('timestamp', dataHoraAgora)
      cedRec.set('hash_anterior', hashAnteriorCedula)
      cedRec.set('hash_cedula', hashCedula)
      cedRec.set('recibo_codigo', reciboCodigo)
      cedRec.set('vinculo_votante', sessao.getString('vinculo_votante') || 'proprietario')
      cedRec.set('regra_aplicada', regraAplicadaItem)
      // v0.0.376 (rodada 2): classificação pela janela de SESSÃO (art. 1.353) —
      // idêntica à do voto_registrar; presença remota NÃO é recriada aqui.
      if (classificacao.dentro && classificacao.sessaoId) {
        cedRec.set('origem', 'sessao')
        if (classificacao.sessaoId) cedRec.set('sessao', classificacao.sessaoId)
      } else {
        cedRec.set('origem', 'intervalo')
        cedRec.set('intervalo_entre', classificacao.intervalo_entre)
      }
      const declarouRepresentante =
        v.declaracaoRepresentanteLegal !== undefined
          ? !!v.declaracaoRepresentanteLegal
          : declaracaoGlobal
      cedRec.set('declaracao_representante_legal', declarouRepresentante)
      txApp.save(cedRec)
    }

    hashAbreviado = (hashesCedulas[hashesCedulas.length - 1] || '').substring(0, 12)

    // D) Novo comprovante (o antigo permanece, apontando para a cédula anulada)
    const comprovantesCol = txApp.findCollectionByNameOrId('comprovantes')
    const comprovanteRec = new Record(comprovantesCol)
    comprovanteRec.set('deliberacao', deliberacaoId)
    comprovanteRec.set('unidade', unidadeId)
    comprovanteRec.set('codigo_conferencia', reciboCodigo)
    comprovanteRec.set('hash_abreviado', hashAbreviado)
    comprovanteRec.set('data_hora', dataHoraAgora)
    txApp.save(comprovanteRec)
    comprovanteId = comprovanteRec.id

    // E) Auditoria: evento 'voto_alterado' (select ampliado na migration 0066)
    registrarAuditoria(txApp, {
      evento: 'voto_alterado',
      unidade: unidadeId,
      fator: 'Re-votação do votante — cédulas anteriores anuladas: ' + cedulasAnuladas,
      dispositivo: dispositivoId,
    })
  })

  return e.json(200, {
    success: true,
    reciboCodigo: reciboCodigo,
    comprovanteId: comprovanteId,
    hashAbreviado: hashAbreviado,
    dataHora: dataHoraAgora,
    deliberacaoId: deliberacaoId,
    cedulasAnuladas: cedulasAnuladas,
    message:
      'Voto alterado com sucesso. O voto anterior foi anulado e o novo voto foi registrado com novo recibo.',
  })
})
