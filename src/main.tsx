/* Main entry point for the application - renders the root React component */
import '@/lib/htmlToImage'
import { createRoot } from 'react-dom/client'
import App from './App.tsx'
import './main.css'

declare global {
  interface Window {
    // Marcado pelo index.html e vira true após a montagem bem-sucedida.
    __koinonMontado?: boolean
  }
}

// @skip-protected: Do not remove. Required for React rendering.
// Montagem protegida: se algo lançar aqui (antes do primeiro render, fora do
// alcance do PageErrorBoundary), o index.html injeta o cartão de erro no DOM —
// nunca tela 100% branca.
try {
  const raiz = document.getElementById('root')
  if (!raiz) {
    throw new Error('Elemento #root não encontrado no documento.')
  }
  createRoot(raiz).render(<App />)
  window.__koinonMontado = true
} catch (erro) {
  window.__koinonMontado = false
  console.error('[Koinon] Falha na montagem do React:', erro)
  const detalhe = erro instanceof Error ? erro.message : String(erro)
  const cartao = document.createElement('div')
  cartao.innerHTML =
    '<div style="display:flex;min-height:100dvh;align-items:center;justify-content:center;background:#F3F7FC;padding:16px;font-family:Poppins,system-ui,sans-serif">' +
    '<div style="max-width:28rem;width:100%;border-radius:14px;border:1px solid rgba(90,107,130,.25);background:#fff;padding:24px;box-shadow:0 4px 24px rgba(0,43,94,.06);text-align:center;color:#002B5E">' +
    '<h1 style="font-size:18px;font-weight:700;color:#0f172a;margin:0">O Koinon não conseguiu iniciar</h1>' +
    '<p style="margin:8px 0 0;font-size:14px;color:#475569">Ocorreu um erro inesperado durante o carregamento do sistema.</p>' +
    '<p style="margin:12px 0 0;padding:8px;border-radius:6px;background:#f8fafc;border:1px solid #e2e8f0;font-family:monospace;font-size:11px;color:#64748b;word-break:break-word">' +
    detalhe.replace(/&/g, '&amp;').replace(/</g, '&lt;') +
    '</p>' +
    '<button onclick="window.location.reload()" style="margin-top:20px;width:100%;padding:8px 16px;border-radius:8px;border:0;background:#0066FF;color:#fff;font-weight:500;cursor:pointer">Recarregar página</button>' +
    '</div></div>'
  document.body.replaceChildren(cartao)
}
