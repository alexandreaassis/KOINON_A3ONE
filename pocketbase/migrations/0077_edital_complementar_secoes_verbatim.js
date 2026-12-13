/**
 * Edital Complementar — seções verbatim do edital de continuação (v0.0.376+)
 * ---------------------------------------------------------------------------
 * A minuta do edital complementar passa a nascer pré-preenchida com o layout
 * enviado pelo usuário (documento "CONTINUAÇÃO DA ASSEMBLEIA GERAL
 * EXTRAORDINÁRIA EM SESSÃO PERMANENTE"), que tem 5 seções numeradas. A
 * collection só tinha ordem_dia_custom / disposicoes_gerais /
 * regras_participacao — o texto das seções 1, 2 (título), 4 e 5 e o cabeçalho
 * institucional precisam de campos próprios para renderizar VERBATIM no PDF,
 * cada um editável antes de salvar.
 *
 * Campos novos em editais_deliberacao (todos text, opcionais):
 *  - secao_hibrido       → seção 1 (formato híbrido)
 *  - secao_ordem_titulo  → título da seção 2 ("2. ORDEM DO DIA")
 *  - secao_ordem_texto   → conteúdo da seção 2 (item único)
 *  - secao_instrucoes    → seção 3 (instruções de acesso, com bullets)
 *  - secao_validade      → seção 4 (validade dos votos/quórum/prazo)
 *  - secao_documentos    → seção 5 (documentos anexos)
 *
 * Idempotente: só adiciona o campo quando ausente; rollback remove.
 * Não toca em registros existentes — minutas já salvas ficam intactas.
 */
migrate(
  (app) => {
    const campos = [
      { name: 'secao_hibrido', type: 'text' },
      { name: 'secao_ordem_titulo', type: 'text' },
      { name: 'secao_ordem_texto', type: 'text' },
      { name: 'secao_instrucoes', type: 'text' },
      { name: 'secao_validade', type: 'text' },
      { name: 'secao_documentos', type: 'text' },
    ]

    let col = app.findCollectionByNameOrId('editais_deliberacao')
    let alterado = false
    for (const c of campos) {
      if (!col.fields.getByName(c.name)) {
        col.fields.add(new TextField({ name: c.name, maxSize: 60000 }))
        alterado = true
      }
    }
    if (alterado) app.save(col)
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('editais_deliberacao')
      if (!col) return
      let alterado = false
      for (const nome of [
        'secao_hibrido',
        'secao_ordem_titulo',
        'secao_ordem_texto',
        'secao_instrucoes',
        'secao_validade',
        'secao_documentos',
      ]) {
        if (col.fields.getByName(nome)) {
          col.fields.removeByName(nome)
          alterado = true
        }
      }
      if (alterado) app.save(col)
    } catch (err) {
      console.log('Erro no rollback da migração 0077 (seções verbatim):', err)
    }
  },
)
