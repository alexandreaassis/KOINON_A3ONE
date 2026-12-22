/**
 * Hook POST /backend/v1/votos/registrar
 * Valida e consome ATOMICAMENTE o token de voto de uso único.
 * Verifica unicidade deliberação + unidade.
 * Grava cédulas + comparecimentos.
 * Item informativo (0063) não recebe cédula. Item de eleição: UMA escolha por
 * cargo, gravada como UMA CÉDULA POR CARGO com opção `candidato:ELEICAO_<cargoSlug>-<índice>`
 * (compatível com cédulas antigas `candidato:<índice>`).
 * Encadeia o hash de cada cédula ao hash anterior (SHA-256).
 * Cria comprovante com código de conferência de 8 caracteres.
 * Registra evento cedula_registrada na auditoria.
 * Bloqueia se houver presença física registrada (reconciliação).
 *
 * v0.0.376 — SESSÕES PERMANENTES (art. 1.353 §§ 1º-3º CC), rodada 2:
 * cada cédula é classificada pela janela da assembleia_sessoes da deliberação
 * (abertura_em–encerramento_em):
 *  - dentro da janela de uma sessão (status 'aberta' ou 'encerrada')
 *      → origem='sessao', cedula.sessao=<id>, e CRIA presença remota vinculada
 *        à sessão (tipo 'remoto', sessao e entrada_em preenchidos) — se a
 *        unidade ainda não tiver presença;
 *  - fora de TODA janela
 *      → origem='intervalo', cedula.intervalo_entre='entre a sessão de X e a
 *        sessão de Y' (sessões anterior/seguinte àquele instante) e NENHUMA
 *        presença é criada.
 * Data/hora, hash, recibo e opção NUNCA são alterados; nenhum voto é apagado.
 * Sem sessões semeadas para a deliberação, mantém o comportamento anterior
 * (presença remota incondicional, cédula sem origem).
 */

routerAdd('POST', '/backend/v1/votos/registrar', (e) => {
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

  // Normaliza um nome de cargo para o slug do formato candidato:ELEICAO_<slug>-<índice>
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
  const tokenVoto = (body.tokenVoto || '').trim()
  const deliberacaoId = body.deliberacaoId
  const votos = body.votos || [] // array de { itemId, opcao, declaracaoRepresentanteLegal }
  const dispositivoId = body.dispositivoId || e.requestInfo().headers['user-agent'] || 'web-browser'
  const declaracaoGlobal = !!body.declaracaoRepresentanteLegal

  if (!tokenVoto || !deliberacaoId || !Array.isArray(votos) || votos.length === 0) {
    return e.json(400, {
      success: false,
      message: 'tokenVoto, deliberacaoId e lista de votos são obrigatórios',
    })
  }

  // 1. Validar deliberação
  let delib
  try {
    delib = e.app.findRecordById('deliberacoes', deliberacaoId)
  } catch (_) {
    return e.json(404, { success: false, message: 'Deliberação não encontrada' })
  }

  if (delib.getString('status') !== 'EM_VOTACAO') {
    return e.json(400, {
      success: false,
      message: 'Esta deliberação não está aberta para votação.',
    })
  }

  // 2. Validar token de voto na sessão
  let sessao
  try {
    const sessoes = e.app.findRecordsByFilter(
      'sessoes',
      "token_voto = {:token} && deliberacao = {:delib} && status = 'ativa'",
      '-created',
      1,
      0,
      { token: tokenVoto, delib: deliberacaoId },
    )
    if (!sessoes || sessoes.length === 0) {
      return e.json(400, {
        success: false,
        message: 'Token de voto inválido, expirado ou já consumido.',
      })
    }
    sessao = sessoes[0]
  } catch (err) {
    return e.json(400, {
      success: false,
      message: 'Erro ao verificar token de voto: ' + (err?.message || ''),
    })
  }

  const unidadeId = sessao.getString('unidade')

  // 3. Reconciliação: verificar se a unidade possui presença física registrada
  try {
    const presencasFisicas = e.app.findRecordsByFilter(
      'presencas',
      "deliberacao = {:delib} && unidade = {:unidade} && tipo = 'presencial'",
      '',
      1,
      0,
      { delib: deliberacaoId, unidade: unidadeId },
    )
    if (presencasFisicas && presencasFisicas.length > 0) {
      return e.json(400, {
        success: false,
        message:
          'A unidade possui presença presencial registrada. O voto eletrônico está bloqueado.',
      })
    }
  } catch (err) {
    if (err && err.message && err.message.includes('presencial registrada')) {
      return e.json(400, { success: false, message: err.message })
    }
  }

  // 4. Verificar se a unidade já compareceu nesta deliberação
  try {
    const compJaExiste = e.app.findRecordsByFilter(
      'comparecimentos',
      'deliberacao = {:delib} && unidade = {:unidade}',
      '',
      1,
      0,
      { delib: deliberacaoId, unidade: unidadeId },
    )
    if (compJaExiste && compJaExiste.length > 0) {
      return e.json(400, {
        success: false,
        message: 'Voto já computado para esta unidade nesta deliberação.',
      })
    }
  } catch (err) {
    if (err && err.message && err.message.includes('já computado')) {
      return e.json(400, { success: false, message: err.message })
    }
  }

  // Determinar o vínculo da pessoa que está votando a partir do credenciamento aprovado ou cadastro
  let vinculoVotante = 'proprietario' // default seguro
  try {
    const creds = e.app.findRecordsByFilter(
      'credenciamentos',
      "unidade = {:unidade} && status = 'aprovado'",
      '-created',
      10,
      0,
      { unidade: unidadeId },
    )
    // Tentar localizar credenciamento pelo usuário autenticado ou pelo CPF associado
    const userCpf = (authRecord.getString('cpf') || '').replace(/[.\-\s]/g, '')
    let credMatch = null
    for (let c of creds) {
      const cCpf = (c.getString('cpf') || '').replace(/[.\-\s]/g, '')
      if (userCpf && cCpf === userCpf) {
        credMatch = c
        break
      }
    }
    if (!credMatch && creds.length > 0) {
      credMatch = creds[0]
    }
    if (credMatch) {
      const tv = credMatch.getString('tipo_vinculo')
      if (tv === 'locatario') vinculoVotante = 'locatario'
      else if (tv === 'condomino') vinculoVotante = 'condomino'
      else vinculoVotante = 'proprietario'
    } else {
      // Buscar nos cadastros_unidade
      const cads = e.app.findRecordsByFilter(
        'cadastros_unidade',
        'unidade = {:unidade} && ativo = true',
        '-created',
        5,
        0,
        { unidade: unidadeId },
      )
      for (let cad of cads) {
        const cadCpf = (cad.getString('cpf') || '').replace(/[.\-\s]/g, '')
        if (userCpf && cadCpf === userCpf) {
          const cv = cad.getString('vinculo')
          if (cv === 'locatario') vinculoVotante = 'locatario'
          else if (cv === 'condomino') vinculoVotante = 'condomino'
          else vinculoVotante = 'proprietario'
          break
        }
      }
    }
  } catch (err) {
    console.log('Aviso ao determinar vínculo do votante:', err)
  }

  const isMorador = vinculoVotante === 'condomino' || vinculoVotante === 'locatario'

  // Validar regra_locatario para cada item de pauta antes da gravação
  const delibDefaultLocatario = delib.getBool('locatario_pode_votar')
  const defaultRegraDelib = delibDefaultLocatario ? 'morador_vota_sempre' : 'somente_proprietario'

  // 4.b Proteção dupla contra cédula com opção vazia (primeira barreira, fora da
  // transação): recusa o lote inteiro antes de consumir o token de voto.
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

  for (let v of votos) {
    let itemRec
    try {
      itemRec = e.app.findRecordById('itens_pauta', v.itemId)
    } catch (_) {
      return e.json(400, { success: false, message: 'Item de pauta não encontrado: ' + v.itemId })
    }

    // 0063: item informativo (não deliberativo) não recebe voto
    if (itemRec.getBool('informativo')) {
      return e.json(400, {
        success: false,
        message:
          'O item "' +
          itemRec.getString('titulo') +
          '" é informativo (não deliberativo) e não recebe voto.',
      })
    }

    // Item de eleição (0063): a escolha é POR CARGO. O lote do item pode vir
    // com N votos (um por cargo). Cada cargo deve ter NO MÁXIMO UMA opção.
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

    const regraItem = itemRec.getString('regra_locatario') || defaultRegraDelib

    if (vinculoVotante === 'locatario') {
      if (regraItem === 'somente_proprietario') {
        return e.json(400, {
          success: false,
          message: `O item "${itemRec.getString('titulo')}" permite apenas o voto de proprietários. Voto de locatário não admitido para esta matéria.`,
        })
      }

      if (regraItem === 'morador_substitui_ausente') {
        // Verificar se o proprietário daquela unidade credenciou e está presente/votou
        // 1. Verificar se há credenciamento de proprietário aprovado
        const credsProp = e.app.findRecordsByFilter(
          'credenciamentos',
          "unidade = {:unidade} && status = 'aprovado' && (tipo_vinculo = 'proprietario' || tipo_vinculo = 'promitente' || tipo_vinculo = 'usufrutuario')",
          '',
          5,
          0,
          { unidade: unidadeId },
        )
        // Se houver presença registrada ou credenciamento com sessão do proprietário, morador não substitui
        if (credsProp && credsProp.length > 0) {
          // Checar se o proprietário participou de alguma forma
          const sessoesProp = e.app.findRecordsByFilter(
            'sessoes',
            "unidade = {:unidade} && deliberacao = {:delib} && status = 'consumida'",
            '',
            1,
            0,
            { unidade: unidadeId, delib: deliberacaoId },
          )
          if (sessoesProp && sessoesProp.length > 0) {
            return e.json(400, {
              success: false,
              message: `O proprietário desta unidade já participou desta assembleia. Na regra "morador substitui ausente", o locatário não pode votar caso o proprietário tenha participado.`,
            })
          }
        }
      }
    }
  }

  // Obter hash anônimo da unidade (salteado com a deliberação para sigilo de voto em cédula secreta)
  const isNominal = delib.getString('tipo_cedula') === 'nominal'
  const unidadeHash = isNominal
    ? 'UNIDADE_' + unidadeId
    : $security.sha256('SIGILO:' + deliberacaoId + ':' + unidadeId)

  // ── v0.0.376 (rodada 2): classificação pela janela de SESSÃO (art. 1.353) ──
  // Helper inline (JSVM/goja): janelas das sessões da deliberação, ordenadas.
  // Só sessões 'aberta'/'encerrada' participam; 'agendada' não define janela de voto.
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
        numero: s.getInt('numero') || 0,
        abertura: (s.getString('abertura_em') || '').replace('T', ' ').substring(0, 19),
        encerramento: (s.getString('encerramento_em') || '').replace('T', ' ').substring(0, 19),
      })
    }
  } catch (err) {
    console.log('Aviso ao carregar sessões da deliberação:', err)
  }
  // Ordena por abertura (a classificação do intervalo depende da ordem).
  sessoesDaDelib.sort(function (a, b) {
    return a.abertura < b.abertura ? -1 : a.abertura > b.abertura ? 1 : 0
  })

  // Classifica o instante "agora" contra as janelas (datas em UTC; Brasília −3h,
  // convenção 0072/0073). Devolve { dentro: bool, sessaoId, intervalo_entre }.
  function classificarJanelaAgora(agoraStr) {
    if (sessoesDaDelib.length === 0) {
      return { dentro: true, sessaoId: '', intervalo_entre: '' }
    }
    for (let s of sessoesDaDelib) {
      if (s.abertura && s.encerramento && agoraStr >= s.abertura && agoraStr <= s.encerramento) {
        return { dentro: true, sessaoId: s.id, intervalo_entre: '' }
      }
    }
    // Fora de toda janela: intervalo entre a sessão ANTERIOR e a SEGUINTE àquele instante.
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
      // stamp 'YYYY-MM-DD HH:MM:SS' em UTC → data de Brasília (−3h)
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

  const agoraStr = new Date().toISOString().replace('T', ' ').substring(0, 19) // 'YYYY-MM-DD HH:MM:SS' (UTC)
  const classificacao = classificarJanelaAgora(agoraStr)

  // Executar transação atômica
  let reciboCodigo = ''
  let comprovanteId = ''
  let dataHoraAgora = new Date().toISOString().replace('T', ' ').substring(0, 19)
  let hashAbreviado = ''

  e.app.runInTransaction((txApp) => {
    // A) Consumir atomicamente o token
    sessao.set('status', 'consumida')
    sessao.set('token_voto', '')
    txApp.save(sessao)

    // B) Gerar código de conferência do recibo
    reciboCodigo = gerarCodigoConferencia()

    // C) Registrar comparecimento (quem votou)
    const compCol = txApp.findCollectionByNameOrId('comparecimentos')
    const compRec = new Record(compCol)
    compRec.set('deliberacao', deliberacaoId)
    compRec.set('unidade', unidadeId)
    compRec.set('data_hora', dataHoraAgora)
    compRec.set('fator_usado', '2FA (Conhecimento + OTP)')
    compRec.set('dispositivo_id', dispositivoId)
    txApp.save(compRec)

    // v0.0.376 (rodada 2): presença remota SÓ quando o voto cai DENTRO da
    // janela de uma sessão — vinculada à sessão e com entrada_em registrada.
    // Fora de toda janela (origem 'intervalo') NENHUMA presença é criada
    // (art. 1.353: o intervalo não compõe o quórum da sessão).
    if (classificacao.dentro && classificacao.sessaoId) {
      let jaTemPresenca = false
      try {
        const presExistentes = txApp.findRecordsByFilter(
          'presencas',
          'deliberacao = {:delib} && unidade = {:unidade} && tipo = "remoto" && sessao = {:sessao}',
          '',
          1,
          0,
          { delib: deliberacaoId, unidade: unidadeId, sessao: classificacao.sessaoId },
        )
        jaTemPresenca = !!(presExistentes && presExistentes.length > 0)
      } catch (_) {
        jaTemPresenca = false
      }
      if (!jaTemPresenca) {
        try {
          const presCol = txApp.findCollectionByNameOrId('presencas')
          const presRec = new Record(presCol)
          presRec.set('deliberacao', deliberacaoId)
          presRec.set('unidade', unidadeId)
          presRec.set('tipo', 'remoto')
          presRec.set('data_hora', dataHoraAgora)
          presRec.set('sessao', classificacao.sessaoId)
          presRec.set('entrada_em', new DateTime(dataHoraAgora))
          txApp.save(presRec)
        } catch (errPresenca) {
          // não bloquear o voto por falha na presença (ex.: já criada em corrida)
          console.log('Aviso: presença remota não criada:', errPresenca)
        }
      }
    }

    // D) Gravar cada cédula encadeada
    const cedulasCol = txApp.findCollectionByNameOrId('cedulas')

    // Buscar o último hash de cédula nesta deliberação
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

    // Helper inline: valida voto em item do modo eleição (migrations 0054 e 0063).
    // Retorna o índice do candidato (0-based) ou null se não for voto em candidato.
    function validarOpcaoEleicao(app, itemId, opcao) {
      if (opcao.indexOf('candidato:') !== 0) return null

      let cargoSlug = ''
      let idxStr = ''
      if (opcao.indexOf('candidato:eleicao_') === 0) {
        // Formato novo (0063): candidato:eleicao_<cargoSlug>-<índice> — cédula por cargo
        const separador = opcao.lastIndexOf('-')
        cargoSlug = opcao.substring('candidato:eleicao_'.length, separador)
        idxStr = opcao.substring(separador + 1)
      } else {
        // Formato legado: candidato:<índice> (compatibilidade retroativa, 0054)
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

      // No formato novo, o cargo gravado na opção deve conferir com o cargo do
      // candidato na posição indicada (impede cédula misturando cargos).
      if (cargoSlug) {
        const cand = candidatos[idx] || {}
        const cargoCand = slugCargo(String(cand.cargo || '').trim() || 'Sem cargo definido')
        if (cargoCand !== cargoSlug) {
          throw new BadRequestError('Cargo do voto não confere com o cargo do candidato: ' + opcao)
        }
      }
      return idx
    }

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

      // Captura o hash ANTERIOR de verdade ANTES de sobrescrever o ponteiro:
      // hash_anterior[n] deve ser igual a hash_cedula[n-1] (a trilha fecha).
      const hashAnteriorCedula = ultimoHashCedula
      const hashCedula = calcularSha256(hashAnteriorCedula + ':' + cedulaPayload)
      ultimoHashCedula = hashCedula
      hashesCedulas.push(hashCedula)

      // Obter regra do item para auditoria da cédula
      let regraAplicadaItem = defaultRegraDelib
      try {
        const itemRecord = txApp.findRecordById('itens_pauta', v.itemId)
        regraAplicadaItem = itemRecord.getString('regra_locatario') || defaultRegraDelib
      } catch (_) {}

      const cedRec = new Record(cedulasCol)
      cedRec.set('deliberacao', deliberacaoId)
      cedRec.set('item', v.itemId)
      cedRec.set('unidade_hash', unidadeHash)
      cedRec.set('opcao', opcao) // 'candidato:...' permitido em item do modo eleição (0054/0063)
      cedRec.set('timestamp', dataHoraAgora)
      cedRec.set('hash_anterior', hashAnteriorCedula)
      cedRec.set('hash_cedula', hashCedula)
      cedRec.set('recibo_codigo', reciboCodigo)
      cedRec.set('vinculo_votante', vinculoVotante)
      cedRec.set('regra_aplicada', regraAplicadaItem)
      // v0.0.376 (rodada 2): origem pela janela de sessão (art. 1.353)
      if (classificacao.dentro) {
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

    // E) Gravar comprovante
    const comprovantesCol = txApp.findCollectionByNameOrId('comprovantes')
    const comprovanteRec = new Record(comprovantesCol)
    comprovanteRec.set('deliberacao', deliberacaoId)
    comprovanteRec.set('unidade', unidadeId)
    comprovanteRec.set('codigo_conferencia', reciboCodigo)
    comprovanteRec.set('hash_abreviado', hashAbreviado)
    comprovanteRec.set('data_hora', dataHoraAgora)
    txApp.save(comprovanteRec)
    comprovanteId = comprovanteRec.id

    // F) Auditoria: cedula_registrada
    registrarAuditoria(txApp, {
      evento: 'cedula_registrada',
      unidade: unidadeId,
      fator: 'Urna Criptográfica SHA-256',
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
    message: 'Voto registrado com sucesso com prova de integridade e recibo gerado.',
  })
})
