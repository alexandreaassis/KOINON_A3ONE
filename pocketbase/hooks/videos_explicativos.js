/// <reference path="../pb_data/types.d.ts" />

/**
 * Vídeos explicativos (collection videos_explicativos, migration 0075).
 *
 * 1. onRecordCreateRequest: gera o código aleatório de 20 caracteres no
 *    SERVIDOR — o front nunca envia (o campo fica bloqueado nas regras da
 *    collection). Códigos não-sequenciais, com prefixo "v" + alfabeto do
 *    $security.randomString (~93 bits de entropia).
 * 2. onRecordDelete: apaga o ARQUIVO do storage ANTES do registro ser removido
 *    (exclusão definitiva; deleteRule da collection é null, então a exclusão
 *    só acontece pelo runtime PocketBase — que já remove o arquivo padrão).
 *    Aqui garantimos a limpeza mesmo se o delete padrão falhar em orphan file.
 */

onRecordCreateRequest((e) => {
  const record = e.record
  const gerarCodigo = () => 'v' + $security.randomString(19)

  if (!record.getString('codigo')) {
    record.set('codigo', gerarCodigo())
  }

  // Colisão (improvável): tenta de novo com novo código aleatório.
  let tentativas = 0
  while (tentativas < 5) {
    try {
      e.app.findFirstRecordByFilter(
        'videos_explicativos',
        "codigo = '" + record.getString('codigo') + "'",
      )
      // Já existe registro com este código: gera outro.
      record.set('codigo', gerarCodigo())
      tentativas++
    } catch (_) {
      break // não existe — código livre
    }
  }

  e.next()
}, 'videos_explicativos')

onRecordDelete((e) => {
  // Exclusão DEFINITIVA: remove o arquivo do storage antes do registro sumir.
  try {
    const nome = e.record.getString('arquivo')
    if (nome) {
      const col = e.app.findCollectionByNameOrId('videos_explicativos')
      const caminho =
        ($os.getenv('PB_DATA_DIR') || 'pb_data') +
        '/storage/' +
        col.id +
        '/' +
        e.record.id +
        '/' +
        nome
      const fs = $filesystem.fileFromPath(caminho)
      try {
        fs.delete()
      } catch (errArquivo) {
        // Arquivo ausente (já removido manualmente, por exemplo): segue a exclusão.
        console.log('videos_exclusao: arquivo não encontrado para apagar', errArquivo)
      }
    }
  } catch (err) {
    console.log('videos_exclusao: falha ao apagar arquivo', err)
  }
  e.next()
}, 'videos_explicativos')
