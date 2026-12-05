/**
 * 0072 — Correção de METADADO de identificação (não é voto): a assembleia
 * "Assembleia Extraordinária 16/out/2026" (id xdsbv7ge3f97wc8, condomínio
 * Lago Azul) foi cadastrada em 10/11/2026 com data_inicio VAZIA — o Boletim
 * de Urna caía no fallback `created` e imprimia "Abertura: 10/11/2026, 00:00"
 * (data de CADASTRO, não da reunião).
 *
 * Define data_inicio = 16/10/2026 (data da reunião, título oficial da
 * assembleia). Idempotente: só grava se data_inicio estiver vazia e o id
 * existir; em qualquer outra base é no-op. Nunca altera votos, cédulas ou
 * lançamentos físicos.
 */
migrate(
  (app) => {
    const alvo = 'xdsbv7ge3f97wc8'
    let rec = null
    try {
      rec = app.findRecordById('deliberacoes', alvo)
    } catch {
      console.log('0072: assembleia alvo não existe nesta base — no-op')
      return
    }
    const inicioAtual = rec.get('data_inicio')
    if (inicioAtual && String(inicioAtual).trim() !== '') {
      console.log('0072: data_inicio já preenchida — no-op')
      return
    }
    rec.set('data_inicio', '2026-10-16 00:00:00.000Z')
    app.save(rec)
    console.log('0072: data_inicio da assembleia ' + alvo + ' definida como 16/10/2026')
  },
  (app) => {
    // Down: volta a data_inicio para vazio apenas no registro alvo.
    try {
      const rec = app.findRecordById('deliberacoes', 'xdsbv7ge3f97wc8')
      if (String(rec.get('data_inicio') || '') === '2026-10-16 00:00:00.000Z') {
        rec.set('data_inicio', '')
        app.save(rec)
      }
    } catch (e) {
      console.log('0072 down: ' + e)
    }
  },
)
