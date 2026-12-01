/// <reference path="../pb_data/types.d.ts" />
/**
 * Migration 0061 — cedulas.opcao: select fechado → texto (correção 0060).
 *
 * A 0060 rodou, mas o campo continuou select: por baixo do Field() o PocketBase
 * mantém o id do campo e, na validação do save da collection, o tipo do campo
 * re-registrado sob o mesmo id voltou a ser validado como as opções antigas —
 * o campo ficou select de novo na leitura. A correção definitiva remove o
 * campo antigo e recria um campo text com id NOVO, preservando os registros
 * (cedulas.opcao ainda é select na base ao vivo — nenhum voto em candidato
 * chegou a ser gravado).
 *
 * Converte o campo para text. Os valores já gravados ('favoravel', etc.)
 * continuam válidos como texto; nada é descartado. Resolve os dois fluxos que
 * gravam na collection (voto remoto em voto_registrar.js e estação presencial
 * em estacao_presencial.js). Hash/recibo e demais campos intocados.
 */
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('cedulas')
    const campoAntigo = col.fields.getByName('opcao')
    if (!campoAntigo) {
      throw new Error('cedulas.opcao não encontrado — verifique o schema antes de aplicar')
    }
    // Já convertido (re-execução defensiva): nada a fazer.
    if (campoAntigo.type === 'text') {
      return
    }
    const campoTexto = new TextField({
      name: 'opcao',
      required: true,
      id: 'f' + $security.randomString(14),
    })
    // addAt não está disponível no JSVM — o campo é re-adicionado no fim da
    // lista (ordem dos campos é cosmética; o que importa é o tipo e o NOVO id).
    col.fields.removeByName('opcao')
    col.fields.add(campoTexto)
    app.save(col)
    // Confirma o tipo efetivo no estado salvo — falha alto se o select vencer.
    const colSalva = app.findCollectionByNameOrId('cedulas')
    const tipoSalvo = colSalva.fields.getByName('opcao').type
    if (tipoSalvo !== 'text') {
      throw new Error('cedulas.opcao deveria ser text, veio: ' + tipoSalvo)
    }
  },
  (app) => {
    // Down: restaura o select fechado. Só seguro se nenhuma cédula com
    // 'candidato:<índice>' foi gravada — caso contrário falha de validação.
    const col = app.findCollectionByNameOrId('cedulas')
    if (col.fields.getByName('opcao')) {
      col.fields.removeByName('opcao')
      col.fields.add(
        new Field({
          type: 'select',
          name: 'opcao',
          required: true,
          values: ['favoravel', 'contrario', 'abstencao', 'nulo', 'branco'],
          maxSelect: 1,
        }),
      )
      app.save(col)
    }
  },
)
