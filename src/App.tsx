/* Main App Component - Sistema de Votação Eletrônica Residencial Lago Azul */
import { lazy, Suspense } from 'react'
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { Toaster } from '@/components/ui/toaster'
import { Toaster as Sonner } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import { AuthProvider, useAuth } from '@/context/AuthContext'
import { CondoConfigProvider } from '@/context/CondoConfigContext'
import { ProtectedRoute } from '@/components/ProtectedRoute'
import { PageErrorBoundary } from '@/components/PageErrorBoundary'
import { AppLayout } from '@/components/layout/AppLayout'

// Documentos Oficiais de Impressão (Sem sidebar/layout geral)
import BoletimUrnaDocumentoPage from '@/pages/mesa/BoletimUrnaDocumento'
import InformativoDeliberacoesPage from '@/pages/mesa/InformativoDeliberacoes'
import DossieCartorioPage from '@/pages/mesa/DossieCartorio'
import EditalDocumentoPage from '@/pages/mesa/EditalDocumento'
import RelatoriosMesaPage from '@/pages/mesa/RelatoriosMesa'

// Páginas de Autenticação
import LoginPage from '@/pages/auth/Login'
import EsqueciSenhaPage from '@/pages/auth/EsqueciSenha'
import RedefinirSenhaPage from '@/pages/auth/RedefinirSenha'
import VerificarEmailPage from '@/pages/auth/VerificarEmail'
import TrocarSenhaObrigatoriaPage from '@/pages/auth/TrocarSenhaObrigatoria'

// Páginas do Módulo do Morador
import MinhaSituacaoPage from '@/pages/morador/MinhaSituacao'
import CredenciamentoPage from '@/pages/morador/Credenciamento'
import VotacaoPage from '@/pages/morador/Votacao'
import ReciboPage from '@/pages/morador/Recibo'
import DocumentosAssembleiaMoradorPage from '@/pages/morador/DocumentosAssembleia'
import AtaMoradorPage from '@/pages/morador/AtaMorador'
import ManualMoradorPage from '@/pages/morador/ManualMorador'
import ManualMesaPage from '@/pages/mesa/ManualMesa'

// Páginas do Módulo da Mesa Diretora
import PainelMesaPage from '@/pages/mesa/PainelMesa'
import DocumentosEditalPage from '@/pages/mesa/DocumentosEdital'
import ListaPresencaPage from '@/pages/mesa/ListaPresenca'
import ManualPresencaPage from '@/pages/mesa/ManualPresenca'
import CredenciaisPendentesPage from '@/pages/mesa/CredenciaisPendentes'
import DeliberacoesPage from '@/pages/mesa/Deliberacoes'
import AuditoriaPage from '@/pages/mesa/Auditoria'

// Páginas do Módulo de Administração
import ConfiguracoesPage from '@/pages/admin/Configuracoes'
import GestaoUsuariosPage from '@/pages/admin/Usuarios'
import HistoricoAlteracoesPage from '@/pages/admin/HistoricoAlteracoes'
import ParametrosConvencaoPage from '@/pages/admin/ParametrosConvencao'
import CadastrosUnidadesPage from '@/pages/admin/CadastrosUnidades'
import ManualCadastroLinkPage from '@/pages/admin/ManualCadastroLink'
import CadastroMoradorPublicoPage from '@/pages/public/CadastroMoradorPublico'
import AssinaturaMobilePublicaPage from '@/pages/public/AssinaturaMobilePublica'
import ApresentacaoVideoCadastroPage from '@/pages/video/ApresentacaoVideoCadastro'

// Estação de Voto Presencial (tablet do salão) — rota pública com login próprio da mesa
const EstacaoPresencialPage = lazy(() =>
  import('@/pages/mesa/EstacaoPresencial').then((m) => ({ default: m.EstacaoPresencialPage })),
)

// Vídeos explicativos: gestão (mesa) e player público sem layout
const VideosMesaPage = lazy(() =>
  import('@/pages/mesa/Videos').then((m) => ({ default: m.VideosPage })),
)
const VideoPublicoPage = lazy(() =>
  import('@/pages/public/VideoPublico').then((m) => ({ default: m.VideoPublicoPage })),
)

// Painel de Apuração ao Vivo (contagem em tempo real por pauta)
const ApuracaoAoVivoPage = lazy(() =>
  import('@/pages/mesa/ApuracaoAoVivo').then((m) => ({ default: m.ApuracaoAoVivoPage })),
)

// Ata de Assembleia (mesa): carregada sob DEMANDA (import dinâmico). A cadeia de
// imports da ata é a maior do app (narrativa por sessão, PDF, ZapSign,
// html2canvas/jspdf) — um erro em QUALQUER módulo dela, avaliado estaticamente,
// derrubava o bundle inteiro no boot e deixava "/", /login e todas as rotas
// brancas (caso v0.0.403/404). Com lazy, a falha fica contida na própria rota
// /mesa/ata, onde o PageErrorBoundary local exibe o cartão de erro.
// O .catch nunca rejeita: promete o componente nulo e o console registra —
// senão um chunk quebrado (deploy antigo em cache, por ex.) viraria
// "A dynamic import callback was invoked" sem boundary nenhum pegar.
const AtaAssembleiaPage = lazy(async () => {
  try {
    const m = await import('@/pages/mesa/AtaAssembleia')
    return { default: m.AtaAssembleiaPage }
  } catch (erro) {
    console.error('[Koinon] falha ao carregar o módulo da ata (mesa):', erro)
    return { default: () => null }
  }
})
const AtaImprimirPage = lazy(async () => {
  try {
    const m = await import('@/pages/mesa/AtaImprimir')
    return { default: m.AtaImprimirPage }
  } catch (erro) {
    console.error('[Koinon] falha ao carregar o módulo de impressão da ata:', erro)
    return { default: () => null }
  }
})

/** Fallback padrão do Suspense para as rotas da ata (spinner de marca). */
const FallbackAta = (
  <div className="flex min-h-dvh items-center justify-center">
    <div className="h-8 w-8 animate-spin rounded-full border-4 border-[#0066FF] border-t-transparent" />
  </div>
)

// Relatórios das sessões permanentes (art. 1.353 CC) — rodada 3
const RelatorioVotosIntervaloPage = lazy(() =>
  import('@/pages/mesa/RelatorioVotosIntervalo').then((m) => ({
    default: m.RelatorioVotosIntervaloPage,
  })),
)
const RelatorioMapaConsolidadoPage = lazy(() =>
  import('@/pages/mesa/RelatorioMapaConsolidado').then((m) => ({
    default: m.RelatorioMapaConsolidadoPage,
  })),
)

import NotFound from '@/pages/NotFound'

// Rota raiz inteligente: redireciona para a home de acordo com o perfil
const RootRoute = () => {
  const { user, role, isLoading } = useAuth()

  if (isLoading) {
    return (
      <div className="flex h-screen w-full items-center justify-center bg-slate-50">
        <div className="flex flex-col items-center gap-3">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-cyan-600 border-t-transparent" />
          <p className="text-sm font-medium text-slate-600">Carregando sistema...</p>
        </div>
      </div>
    )
  }

  if (!user) {
    return <Navigate to="/login" replace />
  }

  if (role === 'admin') {
    return <Navigate to="/admin/configuracoes" replace />
  }

  if (role === 'mesa') {
    return <Navigate to="/mesa" replace />
  }

  return (
    <ProtectedRoute>
      <AppLayout>
        <MinhaSituacaoPage />
      </AppLayout>
    </ProtectedRoute>
  )
}

// PageErrorBoundary em nível de app: qualquer crash na inicialização (provider,
// rota ou dado do edital) fica contido aqui — o usuário vê o cartão de erro com
// ação de recuperação em vez da tela inteiramente branca.
const App = () => (
  <PageErrorBoundary>
    <BrowserRouter>
      <AuthProvider>
        <CondoConfigProvider>
          <TooltipProvider>
            <Toaster />
            <Sonner />
            <Routes>
              {/* Rota Raiz Inteligente */}
              <Route path="/" element={<RootRoute />} />

              {/* Estação de Voto Presencial — FORA do ProtectedRoute: tem login próprio da mesa
                para desbloquear o tablet antes de autenticar o morador */}
              <Route
                path="/estacao"
                element={
                  <Suspense
                    fallback={
                      <div className="flex min-h-dvh items-center justify-center bg-slate-50">
                        <div className="h-8 w-8 animate-spin rounded-full border-4 border-[#0066FF] border-t-transparent" />
                      </div>
                    }
                  >
                    <EstacaoPresencialPage />
                  </Suspense>
                }
              />

              {/* Rotas Públicas de Autenticação */}
              <Route path="/login" element={<LoginPage />} />
              <Route path="/esqueci-senha" element={<EsqueciSenhaPage />} />
              <Route path="/forgot-password" element={<EsqueciSenhaPage />} />

              {/* Rotas de Redefinição de Senha (com query param ou path param do token) */}
              <Route path="/redefinir-senha" element={<RedefinirSenhaPage />} />
              <Route path="/redefinir-senha/:token" element={<RedefinirSenhaPage />} />
              <Route path="/reset-password" element={<RedefinirSenhaPage />} />
              <Route path="/reset-password/:token" element={<RedefinirSenhaPage />} />
              <Route path="/confirm-password-reset" element={<RedefinirSenhaPage />} />
              <Route path="/confirm-password-reset/:token" element={<RedefinirSenhaPage />} />
              <Route path="/auth/confirm-password-reset" element={<RedefinirSenhaPage />} />
              <Route path="/auth/confirm-password-reset/:token" element={<RedefinirSenhaPage />} />
              <Route
                path="/_/#/auth/confirm-password-reset/:token"
                element={<RedefinirSenhaPage />}
              />

              {/* Troca obrigatória de senha (conta provisionada, users.deve_trocar_senha) */}
              <Route path="/trocar-senha" element={<TrocarSenhaObrigatoriaPage />} />

              {/* Confirmação e Verificação de E-mail */}
              <Route path="/verificar-email" element={<VerificarEmailPage />} />
              <Route path="/verificar-email/:token" element={<VerificarEmailPage />} />
              <Route path="/verify-email" element={<VerificarEmailPage />} />
              <Route path="/verify-email/:token" element={<VerificarEmailPage />} />
              <Route path="/confirm-verification" element={<VerificarEmailPage />} />
              <Route path="/confirm-verification/:token" element={<VerificarEmailPage />} />

              {/* Rota Pública de Cadastro de Moradores por Unidade */}
              <Route path="/cadastro/:token" element={<CadastroMoradorPublicoPage />} />
              <Route path="/assinar/:token" element={<AssinaturaMobilePublicaPage />} />
              <Route path="/auth/confirm-verification" element={<VerificarEmailPage />} />
              <Route path="/auth/confirm-verification/:token" element={<VerificarEmailPage />} />

              {/* Apresentação HTML Animada e Roteiro de Vídeo Institucional (Fora do menu lateral) */}
              <Route path="/video/cadastro" element={<ApresentacaoVideoCadastroPage />} />
              <Route path="/video" element={<ApresentacaoVideoCadastroPage />} />

              {/* Vídeos explicativos: player público limpo (sem menu, sem navegação) */}
              <Route
                path="/video/:codigo"
                element={
                  <Suspense
                    fallback={
                      <div className="flex min-h-dvh items-center justify-center bg-black">
                        <div className="h-8 w-8 animate-spin rounded-full border-4 border-white/70 border-t-transparent" />
                      </div>
                    }
                  >
                    <VideoPublicoPage />
                  </Suspense>
                }
              />

              {/* Rotas Protegidas - Módulo do Morador */}
              <Route
                path="/situacao"
                element={
                  <ProtectedRoute>
                    <AppLayout>
                      <MinhaSituacaoPage />
                    </AppLayout>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/credenciamento"
                element={<Navigate to="/morador/credenciamento" replace />}
              />
              {/* Credenciamento no Módulo do Morador: mesma tela usada pela Mesa, unidade explícita */}
              <Route
                path="/morador/credenciamento"
                element={
                  <ProtectedRoute>
                    <AppLayout>
                      <CredenciamentoPage />
                    </AppLayout>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/mesa/credenciamento"
                element={<Navigate to="/morador/credenciamento" replace />}
              />
              <Route
                path="/votacao"
                element={
                  <ProtectedRoute>
                    <AppLayout>
                      <VotacaoPage />
                    </AppLayout>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/recibo"
                element={
                  <ProtectedRoute>
                    <AppLayout>
                      <ReciboPage />
                    </AppLayout>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/documentos-assembleia"
                element={
                  <ProtectedRoute>
                    <AppLayout>
                      <DocumentosAssembleiaMoradorPage />
                    </AppLayout>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/ata-assembleia"
                element={
                  <ProtectedRoute>
                    <AppLayout>
                      <AtaMoradorPage />
                    </AppLayout>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/ata-assembleia/:id"
                element={
                  <ProtectedRoute>
                    <AppLayout>
                      <AtaMoradorPage />
                    </AppLayout>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/morador/manual"
                element={
                  <ProtectedRoute>
                    <AppLayout>
                      <ManualMoradorPage />
                    </AppLayout>
                  </ProtectedRoute>
                }
              />

              {/* Manual do Módulo da Mesa Diretora */}
              <Route
                path="/mesa/manual"
                element={
                  <ProtectedRoute requireMesa>
                    <AppLayout>
                      <ManualMesaPage />
                    </AppLayout>
                  </ProtectedRoute>
                }
              />

              {/* Rotas Protegidas - Módulo da Mesa Diretora */}
              <Route
                path="/mesa"
                element={
                  <ProtectedRoute requireMesa>
                    <AppLayout>
                      <PainelMesaPage />
                    </AppLayout>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/mesa/ata"
                element={
                  <ProtectedRoute requireMesa>
                    <AppLayout>
                      <PageErrorBoundary>
                        <Suspense fallback={FallbackAta}>
                          <AtaAssembleiaPage />
                        </Suspense>
                      </PageErrorBoundary>
                    </AppLayout>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/mesa/ata/:id"
                element={
                  <ProtectedRoute requireMesa>
                    <AppLayout>
                      <PageErrorBoundary>
                        <Suspense fallback={FallbackAta}>
                          <AtaAssembleiaPage />
                        </Suspense>
                      </PageErrorBoundary>
                    </AppLayout>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/mesa/documentos"
                element={
                  <ProtectedRoute requireMesa>
                    <AppLayout>
                      <DocumentosEditalPage />
                    </AppLayout>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/mesa/presenca"
                element={
                  <ProtectedRoute requireMesa>
                    <AppLayout>
                      <ListaPresencaPage />
                    </AppLayout>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/mesa/credenciamentos"
                element={
                  <ProtectedRoute requireMesa>
                    <AppLayout>
                      <CredenciaisPendentesPage />
                    </AppLayout>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/mesa/deliberacoes"
                element={
                  <ProtectedRoute requireMesa>
                    <AppLayout>
                      <DeliberacoesPage />
                    </AppLayout>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/mesa/auditoria"
                element={
                  <ProtectedRoute requireMesa>
                    <AppLayout>
                      <AuditoriaPage />
                    </AppLayout>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/mesa/relatorios"
                element={
                  <ProtectedRoute requireMesa>
                    <AppLayout>
                      <RelatoriosMesaPage />
                    </AppLayout>
                  </ProtectedRoute>
                }
              />
              {/* Vídeos explicativos: gestão restrita à mesa diretora */}
              <Route
                path="/mesa/videos"
                element={
                  <ProtectedRoute requireMesa>
                    <AppLayout>
                      <Suspense
                        fallback={
                          <div className="flex min-h-dvh items-center justify-center">
                            <div className="h-8 w-8 animate-spin rounded-full border-4 border-[#0066FF] border-t-transparent" />
                          </div>
                        }
                      >
                        <VideosMesaPage />
                      </Suspense>
                    </AppLayout>
                  </ProtectedRoute>
                }
              />
              {/* Painel de Apuração ao Vivo — contagem em tempo real por pauta */}
              <Route
                path="/mesa/apuracao"
                element={
                  <ProtectedRoute requireMesa>
                    <AppLayout>
                      <Suspense
                        fallback={
                          <div className="flex min-h-dvh items-center justify-center">
                            <div className="h-8 w-8 animate-spin rounded-full border-4 border-[#0066FF] border-t-transparent" />
                          </div>
                        }
                      >
                        <ApuracaoAoVivoPage />
                      </Suspense>
                    </AppLayout>
                  </ProtectedRoute>
                }
              />
              {/* Relatórios das sessões permanentes (art. 1.353 CC) — rodada 3 */}
              <Route
                path="/mesa/relatorios/votos-intervalo"
                element={
                  <ProtectedRoute requireMesa>
                    <AppLayout>
                      <Suspense
                        fallback={
                          <div className="flex min-h-dvh items-center justify-center">
                            <div className="h-8 w-8 animate-spin rounded-full border-4 border-[#0066FF] border-t-transparent" />
                          </div>
                        }
                      >
                        <RelatorioVotosIntervaloPage />
                      </Suspense>
                    </AppLayout>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/mesa/relatorios/mapa-consolidado"
                element={
                  <ProtectedRoute requireMesa>
                    <AppLayout>
                      <Suspense
                        fallback={
                          <div className="flex min-h-dvh items-center justify-center">
                            <div className="h-8 w-8 animate-spin rounded-full border-4 border-[#0066FF] border-t-transparent" />
                          </div>
                        }
                      >
                        <RelatorioMapaConsolidadoPage />
                      </Suspense>
                    </AppLayout>
                  </ProtectedRoute>
                }
              />
              {/* Visão de Impressão Dedicada do Boletim de Urna (layout limpo, sem sidebar) */}
              <Route
                path="/mesa/auditoria/boletim/:deliberacaoId"
                element={
                  <ProtectedRoute requireMesa>
                    <BoletimUrnaDocumentoPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/mesa/auditoria/boletim"
                element={
                  <ProtectedRoute requireMesa>
                    <BoletimUrnaDocumentoPage />
                  </ProtectedRoute>
                }
              />
              {/* Visão de Impressão Dedicada do Manual de Uso da Lista de Presença A4 */}
              <Route
                path="/mesa/presenca/manual"
                element={
                  <ProtectedRoute requireMesa>
                    <ManualPresencaPage />
                  </ProtectedRoute>
                }
              />
              {/* Visão de Impressão Dedicada da Ata de Assembleia A4 */}
              <Route
                path="/mesa/ata/imprimir/:id"
                element={
                  <ProtectedRoute requireMesa>
                    <PageErrorBoundary>
                      <Suspense fallback={FallbackAta}>
                        <AtaImprimirPage />
                      </Suspense>
                    </PageErrorBoundary>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/mesa/ata/imprimir"
                element={
                  <ProtectedRoute requireMesa>
                    <PageErrorBoundary>
                      <Suspense fallback={FallbackAta}>
                        <AtaImprimirPage />
                      </Suspense>
                    </PageErrorBoundary>
                  </ProtectedRoute>
                }
              />
              {/* Visões de Impressão Dedicadas: Edital Oficial A4, Informativo de Deliberações e Dossiê Completo Cartório */}
              <Route
                path="/mesa/documentos/edital/:deliberacaoId"
                element={
                  <ProtectedRoute requireMesa>
                    <EditalDocumentoPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/mesa/documentos/edital"
                element={
                  <ProtectedRoute requireMesa>
                    <EditalDocumentoPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/mesa/documentos/informativo/:deliberacaoId"
                element={
                  <ProtectedRoute requireMesa>
                    <InformativoDeliberacoesPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/mesa/documentos/informativo"
                element={
                  <ProtectedRoute requireMesa>
                    <InformativoDeliberacoesPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/mesa/auditoria/dossie/:deliberacaoId"
                element={
                  <ProtectedRoute requireMesa>
                    <DossieCartorioPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/mesa/auditoria/dossie"
                element={
                  <ProtectedRoute requireMesa>
                    <DossieCartorioPage />
                  </ProtectedRoute>
                }
              />

              {/* Visão de Impressão Dedicada do Manual de Cadastro por Link da Unidade A4 */}
              <Route
                path="/admin/cadastros/manual"
                element={
                  <ProtectedRoute requireMesa>
                    <ManualCadastroLinkPage />
                  </ProtectedRoute>
                }
              />

              {/* Rotas Protegidas - Módulo de Administração */}
              <Route
                path="/admin/configuracoes"
                element={
                  <ProtectedRoute requireAdmin>
                    <AppLayout>
                      <ConfiguracoesPage />
                    </AppLayout>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/cadastros"
                element={
                  <ProtectedRoute requireMesa>
                    <AppLayout>
                      <CadastrosUnidadesPage />
                    </AppLayout>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/usuarios"
                element={
                  <ProtectedRoute requireAdmin>
                    <AppLayout>
                      <GestaoUsuariosPage />
                    </AppLayout>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/historico"
                element={
                  <ProtectedRoute requireAdmin>
                    <AppLayout>
                      <HistoricoAlteracoesPage />
                    </AppLayout>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/parametros"
                element={
                  <ProtectedRoute requireAdmin>
                    <AppLayout>
                      <ParametrosConvencaoPage />
                    </AppLayout>
                  </ProtectedRoute>
                }
              />

              {/* 404 Não Encontrado */}
              <Route path="*" element={<NotFound />} />
            </Routes>
          </TooltipProvider>
        </CondoConfigProvider>
      </AuthProvider>
    </BrowserRouter>
  </PageErrorBoundary>
)

export default App
