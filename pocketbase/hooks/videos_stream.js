/// <reference path="../pb_data/types.d.ts" />

/**
 * Streaming público de vídeos explicativos (collection videos_explicativos, migration 0075).
 *
 * GET /backend/v1/videos-stream/{codigo} → redireciona (302) para a URL REAL do
 * arquivo no PocketBase. O link direto do storage nunca aparece no HTML do
 * player: a página pública /video/{codigo} usa SEMPRE este endpoint. Como a URL
 * redirecionada tem token de expiração curta, o endereço que o visitante vê na
 * rede muda a cada abertura da página (melhor esforço anti-download; gravação
 * de tela continua tecnicamente impossível de bloquear no navegador).
 *
 * Regra JSVM: TODAS as auxiliares são inline no callback routerAdd — nada em
 * top-level (ReferenceError em goja fora de hooks).
 */

routerAdd('GET', '/backend/v1/videos-stream/{codigo}', (e) => {
  const codigo = String(e.request.pathValue('codigo') || '').replace(/[^A-Za-z0-9]/g, '')
  const responder404 = () => e.json(404, { success: false, message: 'Vídeo não encontrado.' })

  if (!codigo || codigo.length < 8) {
    return responder404()
  }

  const eapp = e.app

  const buscar = () => {
    try {
      return eapp.findFirstRecordByFilter(
        'videos_explicativos',
        "codigo = '" + codigo + "' && ativo = true",
      )
    } catch (_) {
      return null
    }
  }

  const record = buscar()
  if (!record) {
    // Resposta neutra: não revela existência/estrutura do app.
    return responder404()
  }

  const nomeArquivo = record.getString('arquivo')
  if (!nomeArquivo) {
    return responder404()
  }

  try {
    // Token de expiração curta (15 min): mesmo que alguém capture a URL
    // redirecionada, ela deixa de servir depois de expirar.
    const url =
      record.url() + '/' + encodeURIComponent(nomeArquivo) + '?token=' + record.fileToken(900)
    return e.redirect(302, url)
  } catch (err) {
    console.log('videos_stream: falha ao montar URL do arquivo', err)
    return responder404()
  }
})
