/**
 * ErrorBoundary em nível de página/rota.
 *
 * Sem ele, qualquer throw durante a renderização de uma página derruba toda a
 * árvore React e o usuário vê apenas uma tela branca (ex.: o bug da
 * /morador/credenciamento com tipo_vinculo vindo como array). Aqui o erro fica
 * contido na área da rota ativa, com mensagem clara e ação de recuperação.
 *
 * O cartão é renderizado via createPortal(document.body): um erro dentro de um
 * layout que usa position:fixed/overflow:hidden (AppLayout, modais) não esconde
 * o cartão atrás de um contêiner que o esvaziou — ele sempre aparece por cima
 * (z-index máximo), nunca tela branca com o erro "renderizado mas invisível".
 */
import React from 'react'
import { createPortal } from 'react-dom'
import { AlertTriangle } from 'lucide-react'

interface ErrorBoundaryProps {
  children: React.ReactNode
}

interface ErrorBoundaryState {
  erro: Error | null
}

/** Mensagem legível mesmo quando o erro lançado não é um Error (string, objeto, undefined). */
const mensagemLegivel = (erro: unknown): string => {
  if (erro instanceof Error && erro.message) return erro.message
  if (typeof erro === 'string' && erro.trim()) return erro
  if (erro && typeof erro === 'object') {
    const msg = (erro as { message?: unknown }).message
    if (typeof msg === 'string' && msg.trim()) return msg
  }
  return 'Erro de renderização desconhecido (sem mensagem).'
}

export class PageErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { erro: null }

  static getDerivedStateFromError(erro: unknown): ErrorBoundaryState {
    const embalado = erro instanceof Error ? erro : new Error(mensagemLegivel(erro))
    return { erro: embalado }
  }

  componentDidCatch(erro: Error, info: React.ErrorInfo) {
    console.error(
      '[Koinon] Erro de renderização contido pelo PageErrorBoundary:',
      erro,
      info.componentStack,
    )
  }

  private recarregar = () => {
    window.location.reload()
  }

  private voltarInicio = () => {
    window.location.href = '/'
  }

  render() {
    if (this.state.erro) {
      const cartao = (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 2147483647,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            background: '#F3F7FC',
            padding: '16px',
            color: '#002B5E',
            fontFamily: 'Poppins, system-ui, sans-serif',
          }}
        >
          <div
            style={{
              maxWidth: '28rem',
              width: '100%',
              borderRadius: '14px',
              border: '1px solid rgba(90,107,130,.25)',
              background: '#fff',
              padding: '24px',
              boxShadow: '0 4px 24px rgba(0,43,94,0.06)',
              textAlign: 'center',
            }}
          >
            <div
              style={{
                margin: '0 auto 12px',
                width: 56,
                height: 56,
                borderRadius: 9999,
                background: '#fee2e2',
                color: '#dc2626',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <AlertTriangle style={{ width: 28, height: 28 }} aria-hidden="true" />
            </div>
            <h1 style={{ fontSize: 18, fontWeight: 700, color: '#0f172a', margin: 0 }}>
              Algo deu errado nesta tela
            </h1>
            <p style={{ margin: '8px 0 0', fontSize: 14, color: '#475569' }}>
              Ocorreu um erro inesperado ao exibir esta página. Os demais módulos continuam
              disponíveis — tente recarregar.
            </p>
            <p
              style={{
                margin: '12px 0 0',
                padding: 8,
                borderRadius: 6,
                background: '#f8fafc',
                border: '1px solid #e2e8f0',
                fontFamily: 'monospace',
                fontSize: 11,
                color: '#64748b',
                wordBreak: 'break-word',
              }}
            >
              {mensagemLegivel(this.state.erro)}
            </p>
            <button
              onClick={this.recarregar}
              style={{
                marginTop: 20,
                width: '100%',
                padding: '8px 16px',
                borderRadius: 8,
                border: 0,
                background: '#0066FF',
                color: '#fff',
                fontWeight: 500,
                cursor: 'pointer',
              }}
            >
              Recarregar página
            </button>
            <button
              onClick={this.voltarInicio}
              style={{
                marginTop: 8,
                width: '100%',
                padding: '8px 16px',
                borderRadius: 8,
                border: '1px solid rgba(90,107,130,.25)',
                background: '#fff',
                color: '#002B5E',
                fontWeight: 500,
                cursor: 'pointer',
              }}
            >
              Voltar para o início
            </button>
          </div>
        </div>
      )
      // Portal no document.body: o cartão sobrevive mesmo se um ancestral do
      // ponto do erro remover/vaziar o contêiner onde o boundary foi montado.
      return createPortal(cartao, document.body)
    }
    return this.props.children
  }
}

export default PageErrorBoundary
