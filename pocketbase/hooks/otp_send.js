/**
 * Hook POST /backend/v1/otp/send
 * Valida vínculo aprovado do CPF + unidade, gera OTP de 6 dígitos (validade 5 min),
 * guarda hash do OTP na sessão, registra evento otp_enviado.
 * Entrega do código: notificação transacional (canal email, tipo otp_codigo) para o
 * contato da unidade — contato_email com fallback ao users — mesmo padrão dos blocos
 * deliberacao_publicada/deliberacao_aberta. Só se NÃO houver e-mail algum o hook
 * devolve devOtpCode para o banner de demonstração da mesa (fallback).
 * O código OTP nunca é logado nem devolvido em texto puro quando entregue por e-mail.
 */

routerAdd('POST', '/backend/v1/otp/send', (e) => {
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

  const authRecord = e.auth
  if (!authRecord) {
    return e.json(403, { success: false, message: 'Usuário não autenticado' })
  }

  const body = e.requestInfo().body || {}
  const unidadeId = body.unidadeId || body.unidade
  const cpf = (body.cpf || '').trim().replace(/[.\-\s]/g, '')
  const deliberacaoId = body.deliberacaoId || body.deliberacao

  if (!unidadeId || !cpf || !deliberacaoId) {
    return e.json(400, {
      success: false,
      message: 'unidadeId, cpf e deliberacaoId são obrigatórios',
    })
  }

  // 1. Validar unidade
  let unidadeRec
  try {
    unidadeRec = e.app.findRecordById('unidades', unidadeId)
  } catch (_) {
    return e.json(404, { success: false, message: 'Unidade não encontrada' })
  }

  // 2. Validar deliberação
  let delibRec
  try {
    delibRec = e.app.findRecordById('deliberacoes', deliberacaoId)
  } catch (_) {
    return e.json(404, { success: false, message: 'Deliberação não encontrada' })
  }

  if (delibRec.getString('status') !== 'EM_VOTACAO') {
    return e.json(400, {
      success: false,
      message: 'Esta deliberação não está com votação em andamento.',
    })
  }

  // 3. Verificar se já votou (comparecimentos) — bloqueio do voto DUPLICADO.
  // Exceção (re-votação, hook votos_alterar.js): a cabine pede o OTP com
  // alterarVoto=true (sessão koinon:alterar_voto) E a unidade tem sessão
  // consumida nesta deliberação (prova do voto anterior). Nesse caso o
  // comparecimento existente não bloqueia o 2FA — o novo lote será gravado
  // por /backend/v1/votos/alterar, que anula as cédulas antigas. Sem a flag,
  // o bloqueio abaixo continua valendo (voto normal de quem já votou).
  const pediuAlteracao = !!body.alterarVoto
  let temSessaoConsumida = false
  let temSessaoConsumidaOutroUsuario = false
  if (pediuAlteracao) {
    try {
      const consumidas = e.app.findRecordsByFilter(
        'sessoes',
        "user = {:u} && deliberacao = {:d} && status = 'consumida'",
        '-created',
        1,
        0,
        { u: authRecord.id, d: deliberacaoId },
      )
      temSessaoConsumida = !!(consumidas && consumidas.length > 0)
    } catch (_) {}
    if (!temSessaoConsumida) {
      // A unidade votou por outro usuário autenticado (ex.: outro titular):
      // a alteração continua bloqueada (mesma invariante do votos_alterar.js,
      // que só aceita a sessão consumida do próprio user), mas com uma
      // mensagem honesta — não a de "voto duplicado".
      try {
        const compsUnidade = e.app.findRecordsByFilter(
          'comparecimentos',
          'deliberacao = {:delib} && unidade = {:unidade}',
          '',
          1,
          0,
          { delib: deliberacaoId, unidade: unidadeId },
        )
        temSessaoConsumidaOutroUsuario = !!(compsUnidade && compsUnidade.length > 0)
      } catch (_) {}
    }
  }
  const ehRevotacao =
    pediuAlteracao && temSessaoConsumida && delibRec.getString('status') === 'EM_VOTACAO'
  if (pediuAlteracao) {
    // Observabilidade da re-votação (bug "voto já registrado" em alteração):
    // prova nos logs por que o pedido foi isentado (ou não) do bloqueio.
    console.log(
      '[otp_send v0.0.334] alterarVoto=' +
        pediuAlteracao +
        ' sessaoConsumidaProprioUser=' +
        temSessaoConsumida +
        ' votoOutroUsuario=' +
        temSessaoConsumidaOutroUsuario +
        ' status=' +
        delibRec.getString('status') +
        ' => ehRevotacao=' +
        ehRevotacao,
    )
  }
  if (!ehRevotacao) {
    try {
      const comps = e.app.findRecordsByFilter(
        'comparecimentos',
        'deliberacao = {:delib} && unidade = {:unidade}',
        '',
        1,
        0,
        { delib: deliberacaoId, unidade: unidadeId },
      )
      if (comps && comps.length > 0) {
        if (pediuAlteracao && temSessaoConsumidaOutroUsuario) {
          // Veio de "Alterar meu voto" mas o voto anterior foi por outro
          // usuário autenticado: a urna não localiza a sessão consumida do
          // próprio user — orientar a procurar a mesa, não acusar duplicidade.
          return e.json(400, {
            success: false,
            message:
              'Não foi possível confirmar a alteração: o voto anterior desta unidade foi registrado por outro acesso. Procure a mesa diretora.',
          })
        }
        return e.json(400, {
          success: false,
          message: 'O voto desta unidade já foi registrado nesta deliberação.',
        })
      }
    } catch (err) {
      if (err && err.message && err.message.includes('já foi registrado')) {
        return e.json(400, { success: false, message: err.message })
      }
    }
  }

  // 4. Verificar se possui presença física registrada (reconciliação presencial/remoto).
  // Na re-votação (ehRevotacao) esse bloqueio é isentado: o comparecimento já
  // existe e o novo lote vem por /backend/v1/votos/alterar, não por registrar —
  // a unidade presencial que votou online pode refazer a escolha pela cabine.
  if (!ehRevotacao) {
    try {
      const presencas = e.app.findRecordsByFilter(
        'presencas',
        "deliberacao = {:delib} && unidade = {:unidade} && tipo = 'presencial'",
        '',
        1,
        0,
        { delib: deliberacaoId, unidade: unidadeId },
      )
      if (presencas && presencas.length > 0) {
        return e.json(400, {
          success: false,
          message:
            'Esta unidade foi registrada presencialmente na assembleia. O canal online está bloqueado.',
        })
      }
    } catch (err) {
      if (err && err.message && err.message.includes('bloqueado')) {
        return e.json(400, { success: false, message: err.message })
      }
    }
  }

  // 5. Validar credenciamento aprovado com o CPF
  let credAprovado = null
  const creds = e.app.findRecordsByFilter(
    'credenciamentos',
    "unidade = {:unidade} && status = 'aprovado'",
    '-created',
    10,
    0,
    { unidade: unidadeId },
  )

  for (let c of creds) {
    const cleanCpfCred = (c.getString('cpf') || '').replace(/[.\-\s]/g, '')
    if (cleanCpfCred === cpf) {
      credAprovado = c
      break
    }
  }

  if (!credAprovado) {
    return e.json(400, {
      success: false,
      message: 'Credenciamento não encontrado ou não aprovado para este CPF nesta unidade.',
    })
  }

  // 6. Gerar OTP de 6 dígitos aleatório
  const otpCode = Math.floor(100000 + Math.random() * 900000).toString()
  const otpHash = $security.sha256(otpCode)
  const now = new Date()
  const expiraOtp = new Date(now.getTime() + 5 * 60 * 1000) // 5 min
  const expiraSessao = new Date(now.getTime() + 30 * 60 * 1000) // 30 min

  // 7. Revogar qualquer sessão ativa anterior da mesma unidade e deliberação
  try {
    const sessoesAntigas = e.app.findRecordsByFilter(
      'sessoes',
      "unidade = {:unidade} && deliberacao = {:delib} && status = 'ativa'",
      '',
      50,
      0,
      { unidade: unidadeId, delib: deliberacaoId },
    )
    for (let s of sessoesAntigas) {
      s.set('status', 'revogada')
      e.app.save(s)
    }
  } catch (_) {}

  // 8. Criar nova sessão
  const sessoesCol = e.app.findCollectionByNameOrId('sessoes')
  const sessaoRec = new Record(sessoesCol)
  sessaoRec.set('user', authRecord.id)
  sessaoRec.set('unidade', unidadeId)
  sessaoRec.set('deliberacao', deliberacaoId)
  sessaoRec.set('otp_codigo_hash', otpHash)
  sessaoRec.set('otp_expira_em', expiraOtp.toISOString().replace('T', ' ').substring(0, 19))
  sessaoRec.set('expira_em', expiraSessao.toISOString().replace('T', ' ').substring(0, 19))
  sessaoRec.set('tentativas_falhas', 0)
  sessaoRec.set('status', 'ativa')
  e.app.save(sessaoRec)

  // 9. Resolver e-mail de destino da unidade (contato_email, fallback ao users)
  let emailDestino = ''
  try {
    emailDestino = (unidadeRec.getString('contato_email') || '').trim()
  } catch (_) {}

  if (!emailDestino) {
    try {
      const usersUnidade = e.app.findRecordsByFilter(
        'users',
        'unidade = {:u} || unidades ?= {:u}',
        '',
        1,
        0,
        { u: unidadeId },
      )
      if (usersUnidade && usersUnidade.length > 0) {
        emailDestino = (usersUnidade[0].getString('email') || '').trim()
      }
    } catch (_) {}
  }

  const temEmailValido = Boolean(emailDestino && emailDestino.includes('@'))

  // 10. Entrega do código: notificação transacional por e-mail (fila notificacoes).
  // O hook da fila (notificacoes_email.js) dispara no onRecordCreate e envia DE FORMA
  // SÍNCRONA: quando `e.app.save(notif)` retorna, o registro já tem status final.
  // Se o envio falhar, a cabine precisa saber — a resposta volta com sucesso=false.
  let emailMascara = ''
  let emailEnviado = false
  if (temEmailValido) {
    const partesEmail = emailDestino.split('@')
    const localEmail = partesEmail[0] || ''
    const dominioEmail = partesEmail[1] || ''
    emailMascara = localEmail.substring(0, 2) + '•••' + '@' + (dominioEmail || '…')

    let notifRec = null
    try {
      const notifCol = e.app.findCollectionByNameOrId('notificacoes')
      const notif = new Record(notifCol)
      notif.set('destinatario', emailDestino)
      notif.set('canal', 'email')
      notif.set('tipo', 'otp_codigo')
      notif.set('titulo', 'Seu código Koinon')
      notif.set(
        'corpo',
        `Prezado(a) Condômino(a),\n\n` +
          `Use o código abaixo para confirmar sua identidade e liberar a cabine de votação eletrônica:\n\n` +
          `Código de verificação: ${otpCode}\n\n` +
          `Este código é de uso único, pessoal e intransferível. Ele expira em 5 minutos.\n` +
          `Se você não solicitou este código, ignore esta mensagem e procure a mesa diretora.`,
      )
      notif.set('deliberacao', deliberacaoId)
      notif.set('status', 'pendente')
      e.app.save(notif)
      notifRec = notif
    } catch (err) {
      console.log('Erro ao enfileirar e-mail do código OTP:', err)
    }

    if (notifRec) {
      const statusFila = notifRec.getString('status')
      if (statusFila === 'enviada') {
        emailEnviado = true
      } else {
        const erroEnvio = notifRec.getString('mensagem_erro') || ''
        console.log(
          'Envio do e-mail OTP falhou — status da fila: ' +
            statusFila +
            (erroEnvio ? ' — ' + erroEnvio : ''),
        )
      }
    }
  }

  // 11. Registrar evento na auditoria (sem o código em texto puro)
  try {
    registrarAuditoria(e.app, {
      evento: 'otp_enviado',
      unidade: unidadeId,
      fator: temEmailValido
        ? emailEnviado
          ? 'OTP gerado e entregue por e-mail'
          : 'OTP gerado — FALHA na entrega por e-mail'
        : 'OTP gerado (fallback demonstração mesa)',
      dispositivo: e.requestInfo().headers['user-agent'] || 'navegador',
    })
  } catch (err) {
    console.log('Erro ao registrar auditoria otp_enviado:', err)
  }

  const celular = unidadeRec.getString('contato_celular') || ''
  const celularMascara = '•••• •••• ' + (celular.slice(-4) || '0000')

  // Unidade COM e-mail mas entrega falhou: nunca deixar a cabine esperando um
  // e-mail que não vai chegar. A sessão criada fica ativa mas a resposta é 502.
  if (temEmailValido && !emailEnviado) {
    return e.json(502, {
      success: false,
      message:
        'Não foi possível enviar o e-mail com o código de verificação. Tente novamente em instantes ou procure a mesa diretora.',
    })
  }

  return e.json(200, {
    success: true,
    sessaoId: sessaoRec.id,
    celularMascara: celularMascara,
    emailMascara: emailMascara,
    expiraEmSegundos: 300,
    // Fallback: unidade sem e-mail algum — código volta para o banner da mesa
    // para não travar o fluxo de votação. Com e-mail, nunca sai daqui.
    devOtpCode: temEmailValido ? '' : otpCode,
    message: temEmailValido
      ? 'Enviamos um código de verificação para o e-mail cadastrado da unidade. Ele expira em 5 minutos.'
      : 'Código de verificação gerado. A unidade não possui e-mail cadastrado — exibido no painel da mesa para homologação.',
  })
})
