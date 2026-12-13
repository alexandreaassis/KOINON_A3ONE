/**
 * Edital Complementar — separar horário de INÍCIO da assembleia do horário de
 * ENCERRAMENTO da coleta de votos (v0.0.380+)
 * ---------------------------------------------------------------------------
 * O quadro de informações do PDF do complementar ("Data da Assembleia: ...") era
 * alimentado pelo campo único data_assembleia — e a minuta gravava nele o
 * horário de ENCERRAMENTO da coleta de votos ("15/12/2026 - 20h00"), não o de
 * INÍCIO da assembleia (19h00). O campo novo guarda o prazo de fim da votação
 * eletrônica em linha PRÓPRIA e rotulada no quadro ("Encerramento da votação
 * eletrônica: 15/12/2026 às 20h"), e data_assembleia volta a ser o horário de
 * início.
 *
 * Campos novos em editais_deliberacao (text, opcional):
 *  - prazo_fim_votacao_eletronica → "15/12/2026 às 20h" (término da coleta)
 *
 * Idempotente: só adiciona o campo quando ausente; rollback remove. Não toca em
 * registros existentes — o quadro corrige registros legados na geração do PDF
 * (fallback em useEditaisComplementares/pdfEdital).
 */
migrate(
  (app) => {
    let col = app.findCollectionByNameOrId('editais_deliberacao')
    if (!col.fields.getByName('prazo_fim_votacao_eletronica')) {
      col.fields.add(new TextField({ name: 'prazo_fim_votacao_eletronica', maxSize: 200 }))
      app.save(col)
    }
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('editais_deliberacao')
      if (!col) return
      if (col.fields.getByName('prazo_fim_votacao_eletronica')) {
        col.fields.removeByName('prazo_fim_votacao_eletronica')
        app.save(col)
      }
    } catch (err) {
      console.log('Erro no rollback da migração 0079 (prazo fim votação):', err)
    }
  },
)
