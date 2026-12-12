/// <reference path="../pb_data/types.d.ts" />

/**
 * Vídeos explicativos — endpoints públicos de consulta (collection videos_explicativos,
 * migration 0075). As API rules da collection são restritas a mesa/admin, então a
 * página pública /video/{codigo} NÃO consulta a collection: usa estes endpoints.
 *
 * GET /backend/v1/videos/{codigo}  → metadados públicos do vídeo ativo
 *   (id, titulo, orientacao). Nunca devolve o nome do arquivo nem a URL do storage —
 *   o player usa SEMPRE /backend/v1/videos-stream/{codigo} (videos_stream.js).
 * Código inválido/desativado → 404 neutro, sem revelar nada do app.
 *
 * Regra JSVM: TODAS as auxiliares são inline no callback routerAdd — nada em
 * top-level (ReferenceError em goja fora de hooks).
 */

routerAdd('GET', '/backend/v1/videos/{codigo}', (e) => {
  const codigo = String(e.request.pathValue('codigo') || '').replace(/[^A-Za-z0-9]/g, '')
  const responder404 = () => e.json(404, { success: false, message: 'Vídeo não encontrado.' })

  if (!codigo || codigo.length < 8) {
    return responder404()
  }

  let record = null
  try {
    record = e.app.findFirstRecordByFilter(
      'videos_explicativos',
      "codigo = '" + codigo + "' && ativo = true",
    )
  } catch (_) {
    record = null
  }

  if (!record) {
    return responder404()
  }

  // Metadados mínimos para o player. O campo 'arquivo' NÃO sai daqui.
  return e.json(200, {
    success: true,
    data: {
      id: record.id,
      titulo: record.getString('titulo'),
      orientacao: record.getString('orientacao'),
    },
  })
})
