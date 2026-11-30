/**
 * 0059: adiciona o valor 'otp_codigo' ao select `tipo` da collection `notificacoes`.
 *
 * Causa raiz do bug "OTP não chega por e-mail": a v0.0.258 passou a enfileirar a
 * entrega do código como notificação (canal email, tipo otp_codigo), mas nenhum
 * migration acrescentou o valor ao campo select — todo `e.app.save(notif)` falhava
 * com "tipo: Invalid value otp_codigo", o catch do hook engolia o erro e a cabine
 * mostrava o e-mail mascarado como se tivesse enviado.
 */
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('notificacoes')
    const field = col.fields.getByName('tipo')
    const valores = field.values || []
    if (valores.indexOf('otp_codigo') === -1) {
      field.values = valores.concat(['otp_codigo'])
    }
    app.save(col)
  },
  (app) => {
    const col = app.findCollectionByNameOrId('notificacoes')
    const field = col.fields.getByName('tipo')
    field.values = (field.values || []).filter((v) => v !== 'otp_codigo')
    app.save(col)
  },
)
