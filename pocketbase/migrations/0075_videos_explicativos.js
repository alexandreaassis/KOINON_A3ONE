/// <reference path="../pb_data/types.d.ts" />

/**
 * Collection videos_explicativos — vídeos curtos compartilhados por link público
 * (/video/{codigo}) com pessoas externas ao app (melhor esforço anti-download).
 *
 * - codigo: aleatório/não-sequencial, gerado no servidor ($security.randomString) —
 *   o front NUNCA envia o código (evita colisão/chute client-side).
 * - arquivo: MP4 até 60 MB (exemplo do usuário ~50 MB) sem thumbs (vídeo).
 * - leitura pública SOMENTE de registros ativos; escrita restrita a mesa/admin.
 * - deleteRule público-negado: exclusão acontece via hook onRecordDelete, que
 *   apaga o ARQUIVO do storage antes do registro (exclusão definitiva, sem
 *   ocupar espaço).
 */

migrate(
  (app) => {
    const collection = new Collection({
      name: 'videos_explicativos',
      type: 'base',
      listRule:
        '@request.auth.id != "" && (@request.auth.role = "mesa" || @request.auth.role = "admin")',
      viewRule:
        'ativo = true || (@request.auth.id != "" && (@request.auth.role = "mesa" || @request.auth.role = "admin"))',
      createRule:
        '@request.auth.id != "" && (@request.auth.role = "mesa" || @request.auth.role = "admin") && @request.body.codigo:isset = false',
      updateRule:
        '@request.auth.id != "" && (@request.auth.role = "mesa" || @request.auth.role = "admin") && @request.body.codigo:isset = false',
      deleteRule: null,
      fields: [
        { name: 'titulo', type: 'text', required: true, max: 200 },
        {
          name: 'arquivo',
          type: 'file',
          required: true,
          maxSelect: 1,
          maxSize: 62914560, // 60 MB — cobre o exemplo de ~50 MB com folga
          mimeTypes: ['video/mp4'],
        },
        {
          name: 'orientacao',
          type: 'select',
          required: true,
          values: ['9:16', '16:9'],
          maxSelect: 1,
        },
        {
          name: 'codigo',
          type: 'text',
          required: true,
          min: 20,
          max: 20,
          pattern: '^[A-Za-z0-9]{20}$',
        },
        { name: 'ativo', type: 'bool' },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: ['CREATE UNIQUE INDEX idx_videos_codigo ON videos_explicativos (codigo)'],
    })

    app.save(collection)
  },
  (app) => {
    try {
      const collection = app.findCollectionByNameOrId('videos_explicativos')
      app.delete(collection)
    } catch (_) {}
  },
)
