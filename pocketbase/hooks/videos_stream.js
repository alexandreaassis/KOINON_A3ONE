/// <reference path="../pb_data/types.d.ts" />

/**
 * Streaming público de vídeos explicativos (collection videos_explicativos, migration 0075).
 *
 * GET /backend/v1/videos-stream/{codigo} → redireciona (302) para a URL REAL do
 * arquivo no PocketBase. O link direto do storage nunca aparece no HTML do
 * player: a página pública /video/{codigo} usa SEMPRE este endpoint (melhor
 * esforço anti-download; gravação de tela é tecnicamente impossível de bloquear).
 *
 * A URL redirecionada é RELATIVA ("/api/files/{colId}/{recId}/{arquivo}"):
 * quem resolve é o próprio PocketBase, que atende tanto /api/files quanto este
 * hook — o domínio público do visitante é preservado (nunca expõe host interno
 * .internal.goskip.dev, que só resolve dentro da rede da plataforma).
 *
 * SEM TOKEN de arquivo: fileToken/newFileToken só existe para collections AUTH
 * (Record.NewFileToken retorna ErrNotAuthRecord em collection base — foi a
 * segunda quebra deste hook, após .url() que também não existe no Record da
 * JSVM). O campo 'arquivo' NÃO é protected, então /api/files/... atende o
 * arquivo direto; o nome gravado no storage leva sufixo aleatório do PocketBase,
 * o que continua sendo o melhor esforço anti-download possível aqui.
 *
 * Range: o /api/files do PocketBase responde Range/206 e Content-Type correto —
 * o <video> do player público faz seek normalmente após o 302.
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

  // URL RELATIVA de arquivo (sem token — o campo não é protected): quem resolve o
  // host é o visitante, sempre pelo domínio público pelo qual chegou ao hook.
  // baseFilesPath() = "{collectionId}/{recordId}" (API documentada do JSVM).
  const url = '/api/files/' + record.baseFilesPath() + '/' + encodeURIComponent(nomeArquivo)
  return e.redirect(302, url)
})
