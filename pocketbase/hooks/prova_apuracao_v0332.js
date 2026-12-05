/**
 * TEMPORÁRIO (prova de validação v0.0.332) — REMOVER após a prova.
 * Job agendado (1 min) que chama a rota REAL /backend/v1/deliberacoes/apuracao
 * de dentro do backend com PB_SUPERUSER_TOKEN para as 3 deliberações-alvo e
 * loga o resultado consolidado por item (fav/con/abst/total e porCandidato).
 * Sem rota HTTP pública: apenas cron + console.log (nenhum dado exposto).
 * Se a resposta não trouxer apuracao, loga chaves e corpo bruto (diagnóstico).
 */

function provaApuracaoV0332() {
  const base = ($os.getenv('PB_INSTANCE_URL') || '').replace(/\/$/, '')
  const token = $os.getenv('PB_SUPERUSER_TOKEN') || ''
  if (!base || !token) {
    console.log('[prova v0.0.332] PB_INSTANCE_URL/PB_SUPERUSER_TOKEN ausentes')
    return
  }
  const ids = ['mt6dwxfs1t4zj64', 'xdsbv7ge3f97wc8', 'orvq60ibgkilkbq']
  for (let i = 0; i < ids.length; i++) {
    const url = base + '/api/backend/v1/deliberacoes/apuracao?deliberacaoId=' + ids[i]
    try {
      const resp = $http.send({
        url: url,
        method: 'GET',
        headers: { Authorization: token },
      })
      let body = null
      try {
        body = resp.json
      } catch (_) {
        try {
          body = JSON.parse(resp.body)
        } catch (_2) {
          body = null
        }
      }
      if (!body || !body.apuracao) {
        let chaves = ''
        try {
          if (body && typeof body === 'object') {
            for (const k in body) chaves += (chaves ? ',' : '') + k
          } else {
            chaves = 'body=' + JSON.stringify(body)
          }
        } catch (_3) {
          chaves = 'body ilustrável'
        }
        let bruto = ''
        try {
          bruto =
            typeof resp.body === 'string'
              ? resp.body.slice(0, 300)
              : JSON.stringify(resp.body || '').slice(0, 300)
        } catch (_4) {
          bruto = 'body bruto ilustrável'
        }
        console.log(
          '[prova v0.0.332] ' + ids[i] + ' SEM apuracao | chaves=' + chaves + ' | bruto=' + bruto,
        )
        continue
      }
      const itens = body.apuracao.itens || []
      for (let j = 0; j < itens.length; j++) {
        const it = itens[j]
        let porCandTxt = ''
        const pc = it.porCandidato || []
        for (let k = 0; k < pc.length; k++) {
          porCandTxt += (porCandTxt ? ',' : '') + pc[k].total
        }
        console.log(
          '[prova v0.0.332] delib=' +
            ids[i] +
            ' item=' +
            it.id +
            ' ordem=' +
            it.ordem +
            ' tipo=[' +
            it.tipo_eleicao +
            '] fav=' +
            it.votos.favoravel +
            ' con=' +
            it.votos.contrario +
            ' abst=' +
            it.votos.abstencao +
            ' total=' +
            it.votos.total +
            ' porCandidato=[' +
            porCandTxt +
            ']',
        )
      }
    } catch (err) {
      console.log('[prova v0.0.332] delib=' + ids[i] + ' ERRO: ' + err)
    }
  }
}

cronAdd('prova_apuracao_v0332', '* * * * *', provaApuracaoV0332)
