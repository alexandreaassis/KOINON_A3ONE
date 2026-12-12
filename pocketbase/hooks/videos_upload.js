/// <reference path="../pb_data/types.d.ts" />

/**
 * Upload em PARTES de vídeos explicativos (collection videos_explicativos, migration 0075).
 *
 * Motivação: o proxy da plataforma rejeita o corpo de ~50 MB do POST multipart direto
 * (a requisição nem chega ao PocketBase — "Failed to fetch", sem entrada no log de
 * requests). O front então envia o vídeo em partes de ~1 MB em base64 (JSON), que
 * passam pelo proxy, e este hook acumula as partes em videos_upload_partes
 * (migration 0076) e monta o arquivo no servidor ao concluir.
 *
 * Rotas:
 *  POST   /backend/v1/videos-upload/iniciar                    → gera uploadId
 *  POST   /backend/v1/videos-upload/{uploadId}/parte/{indice}  → grava uma parte (base64)
 *  POST   /backend/v1/videos-upload/{uploadId}/concluir        → decodifica, monta o MP4,
 *          cria o registro em videos_explicativos (com código aleatório) e apaga as partes
 *  DELETE /backend/v1/videos-upload/{uploadId}                 → cancela e limpa as partes
 *
 * Segurança: todas as rotas exigem sessão com role mesa/admin (mesmas regras da
 * collection); uploadId é aleatório de 20 caracteres; limite de 60 MB e 64 partes.
 *
 * Regra JSVM: TODAS as auxiliares são inline em cada callback routerAdd — nada em
 * top-level (ReferenceError em goja fora de hooks).
 */

routerAdd('POST', '/backend/v1/videos-upload/iniciar', (e) => {
  const negar = (status, mensagem) => e.json(status, { success: false, message: mensagem })

  const auth = e.auth
  if (!auth || !auth.id) return negar(401, 'Sessão expirada — entre novamente.')
  const papel = String(auth.get('role') || '')
  if (papel !== 'mesa' && papel !== 'admin') return negar(403, 'Sem permissão para enviar vídeos.')

  const body = e.requestInfo().body || {}
  const titulo = String(body.titulo || '').trim()
  const orientacao = String(body.orientacao || '')
  const nomeArquivo = String(body.nomeArquivo || '')
  const totalBytes = parseInt(body.totalBytes || '0', 10) || 0
  const totalPartes = parseInt(body.totalPartes || '0', 10) || 0

  if (!titulo || titulo.length > 200) return negar(400, 'Informe o título (até 200 caracteres).')
  if (orientacao !== '9:16' && orientacao !== '16:9') return negar(400, 'Orientação inválida.')
  if (totalBytes <= 0 || totalBytes > 62914560) {
    return negar(413, 'O vídeo deve ter até 60 MB.')
  }
  if (totalPartes <= 0 || totalPartes > 64) return negar(400, 'Número de partes inválido.')

  return e.json(200, {
    success: true,
    uploadId: 'u' + $security.randomString(19),
  })
})

routerAdd('POST', '/backend/v1/videos-upload/{uploadId}/parte/{indice}', (e) => {
  const negar = (status, mensagem) => e.json(status, { success: false, message: mensagem })

  const auth = e.auth
  if (!auth || !auth.id) return negar(401, 'Sessão expirada — entre novamente.')
  const papel = String(auth.get('role') || '')
  if (papel !== 'mesa' && papel !== 'admin') return negar(403, 'Sem permissão para enviar vídeos.')

  const uploadId = String(e.request.pathValue('uploadId') || '')
  const indice = parseInt(e.request.pathValue('indice') || '', 10)
  if (!/^u[A-Za-z0-9]{19}$/.test(uploadId)) return negar(400, 'Envio inválido.')
  if (isNaN(indice) || indice < 0 || indice > 63) return negar(400, 'Parte inválida.')

  const body = e.requestInfo().body || {}
  const dados = String(body.dados || '')
  if (!dados) return negar(400, 'Parte sem conteúdo.')
  if (dados.length > 3145728) return negar(413, 'Parte muito grande (máx. ~2 MB de vídeo).')

  // Parte existente (retry do cliente) é substituída — (upload_id, indice) é único.
  let existente = null
  try {
    existente = e.app.findFirstRecordByFilter(
      'videos_upload_partes',
      "upload_id = '" + uploadId + "' && indice = " + indice,
    )
  } catch (_) {
    existente = null
  }

  if (existente) {
    existente.set('dados', dados)
    e.app.save(existente)
  } else {
    const col = e.app.findCollectionByNameOrId('videos_upload_partes')
    const rec = new Record(col)
    rec.set('upload_id', uploadId)
    rec.set('indice', indice)
    rec.set('dados', dados)
    e.app.save(rec)
  }

  return e.json(200, { success: true })
})

routerAdd('POST', '/backend/v1/videos-upload/{uploadId}/concluir', (e) => {
  const negar = (status, mensagem) => e.json(status, { success: false, message: mensagem })

  const auth = e.auth
  if (!auth || !auth.id) return negar(401, 'Sessão expirada — entre novamente.')
  const papel = String(auth.get('role') || '')
  if (papel !== 'mesa' && papel !== 'admin') return negar(403, 'Sem permissão para enviar vídeos.')

  const uploadId = String(e.request.pathValue('uploadId') || '')
  if (!/^u[A-Za-z0-9]{19}$/.test(uploadId)) return negar(400, 'Envio inválido.')

  const body = e.requestInfo().body || {}
  const titulo = String(body.titulo || '').trim()
  const orientacao = String(body.orientacao || '')
  const totalPartes = parseInt(body.totalPartes || '0', 10) || 0

  if (!titulo || titulo.length > 200) return negar(400, 'Informe o título (até 200 caracteres).')
  if (orientacao !== '9:16' && orientacao !== '16:9') return negar(400, 'Orientação inválida.')
  if (totalPartes <= 0 || totalPartes > 64) return negar(400, 'Número de partes inválido.')

  let partes = []
  try {
    partes = e.app.findRecordsByFilter(
      'videos_upload_partes',
      "upload_id = '" + uploadId + "'",
      'indice',
      0,
      0,
    )
  } catch (err) {
    console.log('videos_upload: falha ao buscar partes', err)
    partes = []
  }

  if (partes.length !== totalPartes) {
    return negar(400, 'Envio incompleto — algumas partes não chegaram. Reenvie o vídeo.')
  }
  for (let i = 0; i < partes.length; i++) {
    if (partes[i].getInt('indice') !== i) {
      return negar(400, 'Sequência de partes quebrada. Reenvie o vídeo.')
    }
  }

  // Decodificador base64 inline (o JSVM não expõe atob com segurança aqui).
  const ALFABETO = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
  const decodificar = (s) => {
    s = String(s).replace(/[^A-Za-z0-9+/=]/g, '')
    const len = s.length
    const saida = new Uint8Array(Math.floor((len * 3) / 4) + 3)
    let p = 0
    let buffer = 0
    let bits = 0
    for (let i = 0; i < len; i++) {
      const c = ALFABETO.indexOf(s.charAt(i))
      if (c < 0) continue
      buffer = (buffer << 6) | c
      bits += 6
      if (bits >= 8) {
        bits -= 8
        saida[p++] = (buffer >> bits) & 0xff
      }
    }
    return saida.subarray(0, p)
  }

  const LIMITE_BYTES = 62914560 // 60 MB — mesmo limite do campo arquivo (migration 0075)
  let total = 0
  const decodificadas = []
  for (let i = 0; i < partes.length; i++) {
    const bytes = decodificar(partes[i].getString('dados'))
    if (bytes.length === 0) return negar(400, 'Parte ilegível. Reenvie o vídeo.')
    total += bytes.length
    if (total > LIMITE_BYTES) return negar(413, 'O vídeo excede o limite de 60 MB.')
    decodificadas.push(bytes)
  }

  const tudo = new Uint8Array(total)
  let pos = 0
  for (let i = 0; i < decodificadas.length; i++) {
    tudo.set(decodificadas[i], pos)
    pos += decodificadas[i].length
  }

  try {
    const fs = $filesystem.fileFromBytes(tudo, 'video.mp4')

    const gerarCodigo = () => 'v' + $security.randomString(19)
    let codigo = gerarCodigo()
    for (let t = 0; t < 5; t++) {
      try {
        e.app.findFirstRecordByFilter('videos_explicativos', "codigo = '" + codigo + "'")
        codigo = gerarCodigo()
      } catch (_) {
        break // código livre
      }
    }

    const col = e.app.findCollectionByNameOrId('videos_explicativos')
    const rec = new Record(col)
    rec.set('titulo', titulo)
    rec.set('orientacao', orientacao)
    rec.set('ativo', true)
    rec.set('codigo', codigo)
    rec.set('arquivo', fs)
    e.app.save(rec)

    // Limpa as partes do upload concluído.
    for (let i = 0; i < partes.length; i++) {
      try {
        e.app.delete(partes[i])
      } catch (_) {}
    }

    return e.json(200, {
      success: true,
      data: {
        id: rec.id,
        codigo: rec.getString('codigo'),
        titulo: rec.getString('titulo'),
        orientacao: rec.getString('orientacao'),
        ativo: true,
      },
    })
  } catch (err) {
    console.log('videos_upload: falha ao montar o vídeo', err)
    return negar(500, 'Não foi possível montar o vídeo no servidor. Tente novamente.')
  }
})

routerAdd('DELETE', '/backend/v1/videos-upload/{uploadId}', (e) => {
  const negar = (status, mensagem) => e.json(status, { success: false, message: mensagem })

  const auth = e.auth
  if (!auth || !auth.id) return negar(401, 'Sessão expirada — entre novamente.')
  const papel = String(auth.get('role') || '')
  if (papel !== 'mesa' && papel !== 'admin') return negar(403, 'Sem permissão.')

  const uploadId = String(e.request.pathValue('uploadId') || '')
  if (!/^u[A-Za-z0-9]{19}$/.test(uploadId)) return negar(400, 'Envio inválido.')

  let partes = []
  try {
    partes = e.app.findRecordsByFilter(
      'videos_upload_partes',
      "upload_id = '" + uploadId + "'",
      '',
      0,
      0,
    )
  } catch (_) {
    partes = []
  }
  for (let i = 0; i < partes.length; i++) {
    try {
      e.app.delete(partes[i])
    } catch (_) {}
  }

  return e.json(200, { success: true })
})
