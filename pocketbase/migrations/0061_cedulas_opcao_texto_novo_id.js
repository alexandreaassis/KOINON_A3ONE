/// <reference path="../pb_data/types.d.ts" />
/**
 * Migration 0061 — cedulas.opcao: select fechado → texto (conclusão da 0060).
 *
 * Causa raiz do bug "não consigo votar em candidato": o campo `opcao` é um
 * select com valores fixos (favoravel/contrario/abstencao/nulo/branco), mas o
 * voto em candidato grava `opcao = 'candidato:<índice>'` (0054) — o save da
 * cédula falhava na validação do select e o voto nunca era registrado.
 *
 * A 0060 rodou, mas o campo segue select na base ao vivo (verificado via
 * describe). Aqui o campo antigo é removido e recriado como TextField com id
 * NOVO — re-registrar o campo sob o mesmo id faz o PocketBase reaproveitar as
 * opções antigas do select na validação do save da collection.
 *
 * Nota JSVM (goja): `field.type` NÃO é uma propriedade string — o acesso
 * devolve o valor do método Go ("reflect.methodValueCall"), e `instanceof`
 * não atravessa o proxy. O tipo só é legível CHAMANDO field.type() (ou via
 * JSON do campo) — ver tipoCampoDe().
 *
 * Os valores já gravados ('favoravel', etc.) continuam válidos como texto;
 * nada é descartado. Resolve os dois fluxos que gravam na collection (voto
 * remoto em voto_registrar.js e estação presencial em estacao_presencial.js).
 * Hash/recibo e demais campos intocados.
 */
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('cedulas')
    const campoAntigo = col.fields.getByName('opcao')
    if (!campoAntigo) {
      throw new Error('cedulas.opcao não encontrado — verifique o schema antes de aplicar')
    }
    // Já convertido (re-execução defensiva): nada a fazer.
    if (tipoCampoDe(campoAntigo) === 'text') {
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
    // Confirma o estado efetivo salvo — falha alto se o select vencer.
    const campoSalvo = app.findCollectionByNameOrId('cedulas').fields.getByName('opcao')
    const tipoSalvo = tipoCampoDe(campoSalvo)
    if (tipoSalvo !== 'text') {
      throw new Error('cedulas.opcao deveria ser text, veio: ' + tipoSalvo)
    }
  },
  (app) => {
    // Down: restaura o select fechado. Só seguro se nenhuma cédula com
    // 'candidato:<índice>' foi gravada — caso contrário falha de validação.
    const col = app.findCollectionByNameOrId('cedulas')
    const campo = col.fields.getByName('opcao')
    if (campo && tipoCampoDe(campo) !== 'select') {
      col.fields.removeByName('opcao')
      col.fields.add(
        new SelectField({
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

/**
 * Lê o tipo efetivo de um Field no JSVM. `field.type` é o método Go — acessar
 * como propriedade devolve uma função; CHAMAR devolve a string do tipo. Fallback:
 * JSON.stringify do próprio campo (cada Field serializa com "type" como string).
 */
function tipoCampoDe(field) {
  if (!field) {
    return ''
  }
  try {
    if (typeof field.type === 'function') {
      const t = field.type()
      if (t && typeof t !== 'function') {
        return String(t)
      }
    }
  } catch (_) {}
  try {
    const j = JSON.parse(JSON.stringify(field))
    if (j && typeof j.type === 'string') {
      return j.type
    }
  } catch (_) {}
  return ''
}
