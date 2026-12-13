/**
 * Edital Complementar — índice de unicidade parcial (v0.0.376)
 * ------------------------------------------------------------
 * O índice UNIQUE idx_editais_deliberacao (deliberacao) da migration 0011
 * impedia a criação do 2º edital (complementar) da mesma assembleia com
 * HTTP 400 validation_not_unique. Substituído por um índice ÚNICO PARCIAL:
 * a unicidade por assembleia passa a valer SOMENTE entre editais PRINCIPAIS
 * (complementar = false ou NULL — todos os legados), permitindo N
 * complementares por deliberação.
 *
 * Nenhum dado é alterado; o edital principal 4qdan2u4ls9jbmm (assinado) e os
 * demais permanecem intactos. Idempotente: compara o NOME exato de cada índice
 * (o nome novo contém o antigo como prefixo, então includes() não serve).
 */
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('editais_deliberacao')

    const IDX_ANTIGO = 'idx_editais_deliberacao'
    const IDX_NOVO = 'idx_editais_deliberacao_principal'
    const SQL_NOVO =
      'CREATE UNIQUE INDEX idx_editais_deliberacao_principal ON editais_deliberacao (deliberacao) WHERE (complementar IS NULL OR complementar = 0)'

    const nomeDe = (idx) => {
      const m = String(idx).match(/INDEX\s+`?(\w+)`?/i)
      return m ? m[1] : ''
    }

    const temAntigo = col.indexes.some((idx) => nomeDe(idx) === IDX_ANTIGO)
    const temNovo = col.indexes.some((idx) => nomeDe(idx) === IDX_NOVO)

    if (!temAntigo && !temNovo) {
      // Estado esperado nunca aplicado: garante o índice parcial
      col.indexes = [...col.indexes, SQL_NOVO]
      app.save(col)
      return
    }

    let alterado = false
    if (temAntigo) {
      col.indexes = col.indexes.filter((idx) => nomeDe(idx) !== IDX_ANTIGO)
      alterado = true
    }
    if (!temNovo) {
      col.indexes = [...col.indexes, SQL_NOVO]
      alterado = true
    }
    if (alterado) app.save(col)
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('editais_deliberacao')
      if (!col) return
      const IDX_NOVO = 'idx_editais_deliberacao_principal'
      const nomeDe = (idx) => {
        const m = String(idx).match(/INDEX\s+`?(\w+)`?/i)
        return m ? m[1] : ''
      }
      if (col.indexes.some((idx) => nomeDe(idx) === IDX_NOVO)) {
        col.indexes = col.indexes.filter((idx) => nomeDe(idx) !== IDX_NOVO)
        col.indexes = [
          ...col.indexes,
          'CREATE UNIQUE INDEX idx_editais_deliberacao ON editais_deliberacao (deliberacao)',
        ]
        app.save(col)
      }
    } catch (err) {
      console.log('Erro no rollback da migração 0078 (índice parcial editais):', err)
    }
  },
)
