/// <reference path="../pb_data/types.d.ts" />

/**
 * Staging das PARTES de upload de vídeos explicativos (hook videos_upload.js).
 *
 * Motivação: o proxy da plataforma rejeita o corpo de ~50 MB do POST multipart
 * direto (a requisição nem chega ao PocketBase). O front envia o vídeo em partes
 * de ~1 MB em base64 (JSON) e este hook grava cada parte aqui; ao concluir, o
 * hook videos_upload.js monta o MP4, cria o registro em videos_explicativos e
 * apaga as partes.
 *
 * Regras: escrita pública-negada (somente hooks/pb_hooks, que usam superuser);
 * a coleção nunca deve guardar dados definitivos — cada parte é apagada ao
 * concluir/cancelar o upload.
 */

migrate(
  (app) => {
    const collection = new Collection({
      name: 'videos_upload_partes',
      type: 'base',
      listRule: null,
      viewRule: null,
      createRule: null,
      updateRule: null,
      deleteRule: null,
      fields: [
        { name: 'upload_id', type: 'text', required: true, min: 20, max: 20 },
        { name: 'indice', type: 'number', required: false, min: 0, max: 63 },
        // Parte de ~1 MB em base64 (~1.37 MB de texto); 4 MB cobre com folga.
        { name: 'dados', type: 'text', required: true, max: 4194304 },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
      ],
      indexes: [
        'CREATE UNIQUE INDEX idx_videos_partes ON videos_upload_partes (upload_id, indice)',
      ],
    })

    app.save(collection)
  },
  (app) => {
    try {
      const collection = app.findCollectionByNameOrId('videos_upload_partes')
      app.delete(collection)
    } catch (_) {}
  },
)
