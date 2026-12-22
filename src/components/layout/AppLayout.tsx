import React, { useState, useEffect } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '@/context/AuthContext'
import { api, type DeliberacaoRecord } from '@/lib/api'
import { VotingStatusBar } from './VotingStatusBar'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu'
import { Sheet, SheetContent, SheetTrigger, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { KoinonLogo } from '@/components/brand/KoinonLogo'
import { KoinonSymbol } from '@/components/brand/KoinonSymbol'
import { EndossoA3One } from '@/components/brand/EndossoA3One'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import {
  Menu,
  LogOut,
  Home,
  Vote,
  Receipt,
  Users,
  ShieldCheck,
  FileSpreadsheet,
  History,
  UserCheck,
  ChevronRight,
  Settings,
  SlidersHorizontal,
  Contact,
  FileText,
  FolderArchive,
  BookOpen,
  BarChart3,
  Activity,
  Film,
  Hourglass,
  Layers3,
} from 'lucide-react'
import { useCondoConfig } from '@/context/CondoConfigContext'
import {
  formatarIdentificadorUnidade,
  formatarUnidadeComBloco,
  normalizarBloco,
  temBlocoReal,
} from '@/lib/formatadorUnidade'

interface AppLayoutProps {
  children: React.ReactNode
  title?: string
  subtitle?: string
}

// Chave e memória persistente para a rolagem do menu lateral
const SIDEBAR_SCROLL_STORAGE_KEY = 'koinon_sidebar_scroll_top'
let memoriaSidebarScrollTop = 0
try {
  const salvo = sessionStorage.getItem(SIDEBAR_SCROLL_STORAGE_KEY)
  if (salvo) memoriaSidebarScrollTop = Number(salvo) || 0
} catch {
  /* ignore */
}

export const AppLayout: React.FC<AppLayoutProps> = ({ children, title, subtitle }) => {
  const {
    user,
    role,
    isAdmin,
    unidadeSelecionada,
    unidadesDisponiveis,
    selecionarUnidade,
    logout,
    isOnline,
  } = useAuth()
  const { nomeCondominio, rotuloUnidade } = useCondoConfig()
  const location = useLocation()
  const navigate = useNavigate()

  const [deliberacaoAtiva, setDeliberacaoAtiva] = useState<DeliberacaoRecord | null>(null)
  const [deliberacoesAbertas, setDeliberacoesAbertas] = useState<DeliberacaoRecord[]>([])
  const [jaVotou, setJaVotou] = useState(false)
  const [isPresencial, setIsPresencial] = useState(false)
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)

  // Espelho da assembleia escolhida no banner — o polling de 15s lê a ref
  // (sem depender dela) para não sobrescrever a escolha manual do usuário.
  const deliberacaoAtivaRef = React.useRef<string | null>(null)
  React.useEffect(() => {
    deliberacaoAtivaRef.current = deliberacaoAtiva?.id ?? null
  }, [deliberacaoAtiva?.id])

  // Estado de sidebar colapsada persistido no localStorage
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('koinon_sidebar_collapsed') === 'true'
    } catch {
      return false
    }
  })

  // Ref e persistência de rolagem do menu lateral para evitar qualquer salto/auto-scroll
  const desktopNavRef = React.useRef<HTMLDivElement | null>(null)

  const handleSidebarScroll = (e: React.UIEvent<HTMLDivElement>) => {
    memoriaSidebarScrollTop = e.currentTarget.scrollTop
    try {
      sessionStorage.setItem(SIDEBAR_SCROLL_STORAGE_KEY, String(memoriaSidebarScrollTop))
    } catch {
      /* ignore */
    }
  }

  const setDesktopNavRef = React.useCallback((node: HTMLDivElement | null) => {
    if (node) {
      node.scrollTop = memoriaSidebarScrollTop
    }
    desktopNavRef.current = node
  }, [])

  // Preserva a posição de rolagem do menu lateral na troca de rotas sem qualquer animação ou salto
  React.useLayoutEffect(() => {
    if (desktopNavRef.current) {
      desktopNavRef.current.scrollTop = memoriaSidebarScrollTop
    }
  }, [location.pathname, collapsed])

  // Trocar a assembleia priorizada no banner: re-verifica comparecimento e
  // presença da deliberação escolhida (nada é compartilhado entre assembleias).
  const trocarDeliberacaoBanner = React.useCallback(
    (id: string) => {
      const alvo = deliberacoesAbertas.find((d) => d.id === id)
      if (!alvo || alvo.id === deliberacaoAtiva?.id) return
      setDeliberacaoAtiva(alvo)
      if (!unidadeSelecionada) {
        setJaVotou(false)
        setIsPresencial(false)
        return
      }
      // Sessão do banner é POR assembleia: recarrega comparecimento e presença
      // da deliberação escolhida (nada é compartilhado entre assembleias).
      api
        .getComparecimento(alvo.id, unidadeSelecionada.id)
        .then((comp) => setJaVotou(!!comp))
        .catch(() => setJaVotou(false))
      api
        .getPresencas(alvo.id)
        .then((presencas) =>
          setIsPresencial(
            Array.isArray(presencas) &&
              presencas.some((p) => p.unidade === unidadeSelecionada.id && p.tipo === 'presencial'),
          ),
        )
        .catch(() => setIsPresencial(false))
    },
    [deliberacoesAbertas, deliberacaoAtiva?.id, unidadeSelecionada],
  )

  const alternarCollapse = () => {
    setCollapsed((prev) => {
      const next = !prev
      try {
        localStorage.setItem('koinon_sidebar_collapsed', String(next))
      } catch {
        /* intentionally ignored */
      }
      return next
    })
  }

  // Carregar dados de status da votação com tolerância total a falhas de rede/reconexão
  useEffect(() => {
    let ativo = true
    const carregarStatus = async () => {
      try {
        // Todas as assembleias EM_VOTACAO — pode haver mais de uma simultânea.
        const delibs = await api.getDeliberacoesEmVotacao().catch((err) => {
          console.warn('AppLayout: falha tratada em getDeliberacoesEmVotacao:', err?.message || err)
          return [] as DeliberacaoRecord[]
        })
        if (!ativo) return
        setDeliberacoesAbertas(delibs)
        // O usuário pode ter trocado a assembleia no banner manualmente: nesse
        // caso o polling respeita a escolha e só atualiza o status da escolhida
        // (a escolha só é recalculada automaticamente quando a atual sair de
        // EM_VOTACAO — encerramento real da assembleia).
        const escolhida = deliberacoesAbertas.find((d) => d.id === deliberacaoAtivaRef.current)
        const alvo = escolhida && delibs.some((d) => d.id === escolhida.id) ? escolhida : null
        // Com mais de uma assembleia aberta, o banner prioriza a que a unidade
        // ainda NÃO votou (senão a primeira).
        let delib = alvo || delibs[0] || null
        let jaVotouNaDelib = false

        if (delibs.length > 1 && unidadeSelecionada && !alvo) {
          try {
            const comps = await Promise.all(
              delibs.map((d) =>
                api.getComparecimento(d.id, unidadeSelecionada.id).catch(() => null),
              ),
            )
            if (!ativo) return
            const idxNaoVotado = comps.findIndex((c) => !c)
            if (idxNaoVotado >= 0) delib = delibs[idxNaoVotado]
            jaVotouNaDelib = !!comps[delibs.indexOf(delib)]
          } catch (compErr) {
            console.warn('Erro ao verificar comparecimentos no AppLayout:', compErr)
          }
        }

        if (delib && unidadeSelecionada) {
          setDeliberacaoAtiva(delib)
          try {
            // Checar se já votou na assembleia exibida
            const comp = jaVotouNaDelib
              ? true
              : await api.getComparecimento(delib.id, unidadeSelecionada.id).catch(() => null)
            if (!ativo) return
            setJaVotou(!!comp)
          } catch (compErr) {
            console.warn('Erro ao verificar comparecimento da unidade:', compErr)
            if (!ativo) return
            setJaVotou(false)
          }

          try {
            // Checar reconciliação física presencial
            const presencas = await api.getPresencas(delib.id).catch(() => [])
            if (!ativo) return
            const temPresencial = Array.isArray(presencas)
              ? presencas.some(
                  (p) => p.unidade === unidadeSelecionada.id && p.tipo === 'presencial',
                )
              : false
            setIsPresencial(temPresencial)
          } catch (presErr) {
            console.warn('Erro ao verificar presenças da deliberação:', presErr)
            if (!ativo) return
            setIsPresencial(false)
          }
        } else if (!delib && ativo) {
          setJaVotou(false)
          setIsPresencial(false)
        }
      } catch (err) {
        // Degradação graciosa: falha na consulta nunca derruba a renderização da aplicação nem estoura erro de runtime
        console.warn('Erro ao verificar status da deliberação no AppLayout:', err)
        if (ativo) {
          setDeliberacaoAtiva(null)
          setJaVotou(false)
          setIsPresencial(false)
        }
      }
    }

    carregarStatus()
    const timer = setInterval(carregarStatus, 15000) // polling a cada 15s
    return () => {
      ativo = false
      clearInterval(timer)
    }
  }, [unidadeSelecionada])

  // Menus de navegação
  const navMorador = [
    { label: 'Minha Situação', path: '/situacao', icon: Home },
    { label: 'Credenciamento', path: '/morador/credenciamento', icon: UserCheck },
    { label: 'Ata da Assembleia', path: '/ata-assembleia', icon: FileText },
    { label: 'Documentos da Pauta', path: '/documentos-assembleia', icon: FolderArchive },
    { label: 'Cabine de Votação', path: '/votacao', icon: Vote },
    { label: 'Meus Recibos', path: '/recibo', icon: Receipt },
    { label: 'Manual do Morador', path: '/morador/manual', icon: BookOpen },
  ]

  const navMesa = [
    { label: 'Painel da Mesa', path: '/mesa', icon: ShieldCheck },
    // 'Credenciamento' (/morador/credenciamento) é página do morador — não duplicar no menu da Mesa
    { label: 'Ata da Assembleia (IA)', path: '/mesa/ata', icon: FileText },
    { label: 'Documentos & Edital', path: '/mesa/documentos', icon: FolderArchive },
    { label: 'Lista de Presença', path: '/mesa/presenca', icon: UserCheck },
    { label: 'Aprovação de Cadastros', path: '/mesa/credenciamentos', icon: Users },
    { label: 'Cadastros da Unidade', path: '/admin/cadastros', icon: Contact }, // exclusivo do Módulo da Mesa — não repetir em Administração
    { label: 'Deliberações e Pautas', path: '/mesa/deliberacoes', icon: FileSpreadsheet },
    { label: 'Apuração ao Vivo', path: '/mesa/apuracao', icon: Activity },
    { label: 'Auditoria e Urna', path: '/mesa/auditoria', icon: History },
    {
      label: 'Votos do Intervalo',
      path: '/mesa/relatorios/votos-intervalo',
      icon: Hourglass,
    },
    { label: 'Mapa Consolidado', path: '/mesa/relatorios/mapa-consolidado', icon: Layers3 },
    { label: 'Vídeos Explicativos', path: '/mesa/videos', icon: Film },
    { label: 'Manual da Mesa', path: '/mesa/manual', icon: BookOpen },
  ]

  const navAdmin = [
    { label: 'Configurações do Condomínio', path: '/admin/configuracoes', icon: Settings },
    // 'Cadastros da Unidade' fica somente no Módulo da Mesa (navMesa, /admin/cadastros)
    { label: 'Gestão de Usuários', path: '/admin/usuarios', icon: Users },
    { label: 'Histórico de Alterações', path: '/admin/historico', icon: History },
    { label: 'Parâmetros da Convenção', path: '/admin/parametros', icon: SlidersHorizontal },
  ]

  // Breadcrumb simples derivado da rota
  const getBreadcrumbs = () => {
    const p = location.pathname
    if (p === '/') return ['Início', 'Minha Situação']
    if (p === '/situacao') return ['Morador', 'Minha Situação']
    if (p === '/credenciamento' || p === '/mesa/credenciamento' || p === '/morador/credenciamento')
      return ['Morador', 'Credenciamento']
    if (p === '/votacao') return ['Morador', 'Cabine de Votação']
    if (p === '/recibo') return ['Morador', 'Comprovante']
    if (p === '/mesa') return ['Mesa Diretora', 'Painel Geral']
    if (p === '/ata-assembleia') return ['Morador', 'Ata da Assembleia']
    if (p === '/documentos-assembleia') return ['Morador', 'Documentos da Assembleia']
    if (p === '/morador/manual') return ['Morador', 'Manual do Morador']
    if (p === '/mesa/ata') return ['Mesa Diretora', 'Ata da Assembleia']
    if (p === '/mesa/documentos') return ['Mesa Diretora', 'Documentos & Edital']
    if (p === '/mesa/presenca') return ['Mesa Diretora', 'Lista de Presença']
    if (p === '/mesa/credenciamentos') return ['Mesa Diretora', 'Aprovação de Cadastros']
    if (p === '/mesa/deliberacoes') return ['Mesa Diretora', 'Deliberações']
    if (p === '/mesa/apuracao') return ['Mesa Diretora', 'Apuração ao Vivo']
    if (p === '/mesa/auditoria') return ['Mesa Diretora', 'Auditoria & Boletim']
    if (p === '/mesa/relatorios') return ['Mesa Diretora', 'Relatórios de Assembleia']
    if (p === '/mesa/relatorios/votos-intervalo') return ['Mesa Diretora', 'Votos do Intervalo']
    if (p === '/mesa/relatorios/mapa-consolidado') return ['Mesa Diretora', 'Mapa Consolidado']
    if (p === '/mesa/videos') return ['Mesa Diretora', 'Vídeos Explicativos']
    if (p === '/mesa/manual') return ['Mesa Diretora', 'Manual da Mesa']
    if (p === '/admin/configuracoes') return ['Administração', 'Configurações']
    if (p === '/admin/cadastros') return ['Mesa Diretora', 'Cadastros da Unidade']
    if (p === '/admin/usuarios') return ['Administração', 'Usuários']
    if (p === '/admin/historico') return ['Administração', 'Histórico de Alterações']
    if (p === '/admin/parametros') return ['Administração', 'Parâmetros Globais']
    return ['Sistema', nomeCondominio]
  }

  const breadcrumbs = getBreadcrumbs()

  const getIniciais = (nomeOuEmail?: string) => {
    if (!nomeOuEmail) return 'U'
    const partes = nomeOuEmail.trim().split(/\s+/)
    if (partes.length >= 2) {
      return (partes[0][0] + partes[1][0]).toUpperCase()
    }
    return nomeOuEmail.slice(0, 2).toUpperCase()
  }

  // Renderizador de item de menu com suporte a modo colapsado e tooltip
  const renderNavItem = (
    item: { label: string; path: string; icon: React.ComponentType<{ className?: string }> },
    isCollapsed: boolean,
    onNavigate?: () => void,
  ) => {
    const isActive = location.pathname === item.path
    const Icon = item.icon

    const linkContent = (
      <Link
        key={item.path}
        to={item.path}
        preventScrollReset={true}
        onClick={onNavigate}
        className={`relative flex items-center rounded-[10px] text-xs font-medium transition-colors ${
          isCollapsed ? 'justify-center p-2.5 mx-auto' : 'gap-3 px-3 py-2'
        } ${
          isActive
            ? `bg-white/12 text-[#FFFFFF] font-semibold border-l-[3px] border-l-[#0066FF] rounded-l-none shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]`
            : 'text-[#8EC0FF] hover:bg-white/8 hover:text-[#FFFFFF]'
        }`}
      >
        <Icon className={`h-4 w-4 shrink-0 ${isActive ? 'text-[#3D8BFF]' : 'text-[#8EC0FF]'}`} />
        {!isCollapsed && <span className="truncate">{item.label}</span>}
      </Link>
    )

    if (isCollapsed) {
      return (
        <Tooltip key={item.path} delayDuration={150}>
          <TooltipTrigger asChild>{linkContent}</TooltipTrigger>
          <TooltipContent
            side="right"
            className="bg-[#002B5E] text-[#FFFFFF] border-[#3D8BFF]/30 text-xs font-semibold px-2.5 py-1 rounded-[8px] shadow-[0_4px_24px_rgba(0,43,94,0.45)] z-50"
          >
            {item.label}
          </TooltipContent>
        </Tooltip>
      )
    }

    return linkContent
  }

  // Componente de Conteúdo da Sidebar (compartilhado entre desktop e mobile)
  const SidebarContent = ({
    isCollapsed = false,
    navRef,
    onScroll,
  }: {
    isCollapsed?: boolean
    navRef?: (node: HTMLDivElement | null) => void
    onScroll?: (e: React.UIEvent<HTMLDivElement>) => void
  }) => {
    // Regras de visibilidade por perfil:
    // - morador vê Módulo do Morador
    // - mesa vê Módulo da Mesa
    // - admin (administrador geral) vê Morador, Mesa e Administração
    const mostrarMorador = role === 'morador' || role === 'admin' || (!role && !isAdmin)
    const mostrarMesa = role === 'mesa' || role === 'admin'
    const mostrarAdmin = role === 'admin'

    return (
      <div className="flex h-full flex-col justify-between bg-[#002B5E] text-[#8EC0FF] select-none">
        {/* min-h-0 + flex-1: permite a lista ENCOLHER dentro do flex column (comportamento
            padrão min-height:auto de filho flex a impede) — assim ela rola e o rodapé
            fixo do usuário + Sair permanece sempre visível no fim da sidebar/drawer. */}
        <div
          ref={navRef}
          onScroll={onScroll}
          className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden"
        >
          {/* Brand Header com Logotipo Koinon no topo da Sidebar e Botão de Colapso */}
          <div
            className={`border-b border-white/10 flex items-center justify-between ${
              isCollapsed ? 'p-3 flex-col gap-2' : 'px-4 py-4'
            }`}
          >
            {isCollapsed ? (
              <Tooltip delayDuration={150}>
                <TooltipTrigger asChild>
                  <Link
                    to="/"
                    className="flex items-center justify-center p-1 rounded hover:opacity-90"
                  >
                    <KoinonSymbol size={48} variant="on-navy" />
                  </Link>
                </TooltipTrigger>
                <TooltipContent
                  side="right"
                  className="bg-[#002B5E] text-[#FFFFFF] border-white/15 text-xs font-semibold px-2.5 py-1 rounded-[8px]"
                >
                  Koinon — {nomeCondominio}
                </TooltipContent>
              </Tooltip>
            ) : (
              <div className="flex-1 min-w-0 pr-2">
                <KoinonLogo size={44} variant="on-navy" subtitle={nomeCondominio} />
              </div>
            )}

            {/* Botão de Alternar Colapso da Barra Lateral */}
            <Tooltip delayDuration={200}>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  onClick={alternarCollapse}
                  aria-label={isCollapsed ? 'Expandir barra lateral' : 'Recolher barra lateral'}
                  className="hidden lg:flex items-center justify-center h-7 w-7 rounded-[8px] text-[#8EC0FF] hover:text-[#FFFFFF] hover:bg-white/10 transition-colors shrink-0"
                >
                  <svg
                    width="16"
                    height="16"
                    viewBox="0 0 16 16"
                    fill="none"
                    xmlns="http://www.w3.org/2000/svg"
                    className="shrink-0"
                    aria-hidden="true"
                  >
                    <rect
                      x="1.5"
                      y="2"
                      width="13"
                      height="12"
                      rx="2.5"
                      stroke="currentColor"
                      strokeWidth="1.3"
                    />
                    <line
                      x1="5.5"
                      y1="2"
                      x2="5.5"
                      y2="14"
                      stroke="currentColor"
                      strokeWidth="1.3"
                    />
                    {isCollapsed ? (
                      <path
                        d="M8.5 6L10.5 8L8.5 10"
                        stroke="currentColor"
                        strokeWidth="1.3"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    ) : (
                      <path
                        d="M10.5 6L8.5 8L10.5 10"
                        stroke="currentColor"
                        strokeWidth="1.3"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    )}
                  </svg>
                </button>
              </TooltipTrigger>
              <TooltipContent
                side="right"
                className="bg-[#002B5E] text-[#FFFFFF] border-white/15 text-xs font-semibold px-2.5 py-1 rounded-[8px]"
              >
                {isCollapsed ? 'Expandir menu lateral' : 'Recolher para ícones'}
              </TooltipContent>
            </Tooltip>
          </div>

          {/* Seletor de Unidade Ativa: apenas para o perfil morador */}
          {role === 'morador' && unidadesDisponiveis.length > 0 && !isCollapsed && (
            <div className="p-3 border-b border-white/10 bg-black/15">
              <div className="text-[11px] uppercase tracking-[0.06em] font-medium text-[#8EC0FF] mb-1 px-1">
                Unidade Ativa
              </div>
              <Select
                value={unidadeSelecionada?.id || ''}
                onValueChange={(val) => {
                  const u = unidadesDisponiveis.find((item) => item.id === val)
                  if (u) selecionarUnidade(u)
                }}
              >
                <SelectTrigger className="w-full bg-[#002B5E] border-white/15 text-xs text-[#FFFFFF] h-9 rounded-[10px] focus:ring-[#0066FF]">
                  <SelectValue placeholder="Selecione sua unidade" />
                </SelectTrigger>
                <SelectContent className="max-h-64 bg-[#002B5E] text-[#FFFFFF] border-white/15">
                  {unidadesDisponiveis.map((u) => {
                    const idFormatado = formatarIdentificadorUnidade(
                      u.identificador,
                      u.tipo_unidade,
                      rotuloUnidade,
                    )
                    const blocoRotulo = temBlocoReal(u.bloco, u.tipo_unidade)
                      ? normalizarBloco(u.bloco, u.tipo_unidade)
                      : '—'
                    return (
                      <SelectItem
                        key={u.id}
                        value={u.id}
                        className="text-xs text-[#FFFFFF] focus:bg-white/15 focus:text-[#FFFFFF]"
                      >
                        {idFormatado} ({blocoRotulo})
                      </SelectItem>
                    )
                  })}
                </SelectContent>
              </Select>
            </div>
          )}

          {/* Links de navegação filtrados estritamente por perfil */}
          <div className={`py-4 ${isCollapsed ? 'px-1.5 space-y-4' : 'px-3 space-y-5'}`}>
            {/* Módulo do Morador: Apenas para moradores ou morador autenticado */}
            {mostrarMorador && (
              <div>
                {!isCollapsed && (
                  <div className="px-3 text-[11px] font-medium uppercase tracking-[0.06em] text-[#8EC0FF]/80 mb-2">
                    Módulo do Morador
                  </div>
                )}
                <nav className="space-y-1">
                  {navMorador.map((item) =>
                    renderNavItem(item, isCollapsed, () => setMobileMenuOpen(false)),
                  )}
                </nav>
              </div>
            )}

            {/* Módulo da Mesa: Apenas para membros da mesa e administradores */}
            {mostrarMesa && (
              <div>
                {!isCollapsed && (
                  <div className="px-3 flex items-center justify-between text-[11px] font-medium uppercase tracking-[0.06em] text-[#8EC0FF]/80 mb-2">
                    <span>Módulo da Mesa</span>
                    {role === 'mesa' && (
                      <span className="text-[9px] px-1.5 py-0.5 rounded-[8px] bg-[#0066FF]/25 text-[#8EC0FF] font-semibold border border-[#0066FF]/40">
                        Operador
                      </span>
                    )}
                  </div>
                )}
                <nav className="space-y-1">
                  {navMesa.map((item) =>
                    renderNavItem(item, isCollapsed, () => setMobileMenuOpen(false)),
                  )}
                </nav>
              </div>
            )}

            {/* Módulo de Administração: Rigorosamente restrito ao Perfil Admin */}
            {mostrarAdmin && (
              <div>
                {!isCollapsed && (
                  <div className="px-3 flex items-center justify-between text-[11px] font-medium uppercase tracking-[0.06em] text-[#8EC0FF]/80 mb-2">
                    <span>Administração</span>
                    <span className="text-[9px] px-1.5 py-0.5 rounded-[8px] bg-white/12 text-[#FFFFFF] border border-white/20 font-semibold">
                      Admin
                    </span>
                  </div>
                )}
                <nav className="space-y-1">
                  {navAdmin.map((item) =>
                    renderNavItem(item, isCollapsed, () => setMobileMenuOpen(false)),
                  )}
                </nav>
              </div>
            )}
          </div>
        </div>

        {/* Bloco do usuário no rodapé da Sidebar: avatar circular de iniciais, nome, cargo.
            shrink-0: nunca é espremido/empurrado para fora; env(safe-area-inset-bottom)
            respeita a barra de gestos do Android/iOS. */}
        <div className="shrink-0 p-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] border-t border-white/10 bg-black/15">
          {isCollapsed ? (
            <div className="flex flex-col items-center gap-2 py-1">
              <Tooltip delayDuration={150}>
                <TooltipTrigger asChild>
                  <div className="h-9 w-9 rounded-full bg-white/12 border border-white/20 flex items-center justify-center text-[#FFFFFF] font-semibold text-xs cursor-pointer shadow-sm">
                    {getIniciais(user?.name || user?.email)}
                  </div>
                </TooltipTrigger>
                <TooltipContent
                  side="right"
                  className="bg-[#002B5E] text-[#FFFFFF] border-white/15 text-xs p-2 rounded-[8px] shadow-[0_4px_24px_rgba(0,43,94,0.45)]"
                >
                  <p className="font-semibold text-xs text-[#FFFFFF]">
                    {user?.name || user?.email}
                  </p>
                  <p className="text-[10px] text-[#8EC0FF]">
                    {role === 'admin'
                      ? 'Administrador Geral'
                      : role === 'mesa'
                        ? 'Membro da Mesa'
                        : `Condômino ${
                            unidadeSelecionada
                              ? formatarIdentificadorUnidade(
                                  unidadeSelecionada.identificador,
                                  unidadeSelecionada.tipo_unidade,
                                  rotuloUnidade,
                                )
                              : '—'
                          }`}
                  </p>
                </TooltipContent>
              </Tooltip>

              <Tooltip delayDuration={150}>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    onClick={logout}
                    aria-label="Sair da plataforma"
                    className="text-[#8EC0FF] hover:text-[#FFFFFF] hover:bg-white/10 h-7 w-7 rounded-[8px] flex items-center justify-center transition-colors"
                  >
                    <svg
                      width="15"
                      height="15"
                      viewBox="0 0 16 16"
                      fill="none"
                      xmlns="http://www.w3.org/2000/svg"
                      className="shrink-0"
                      aria-hidden="true"
                    >
                      <path
                        d="M6 14H3.33333C2.97971 14 2.64057 13.8595 2.39052 13.6095C2.14048 13.3594 2 13.0203 2 12.6667V3.33333C2 2.97971 2.14048 2.64057 2.39052 2.39052C2.64057 2.14048 2.97971 2 3.33333 2H6"
                        stroke="currentColor"
                        strokeWidth="1.3"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                      <path
                        d="M10.6667 11.3333L14 8L10.6667 4.66667"
                        stroke="currentColor"
                        strokeWidth="1.3"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                      <path
                        d="M14 8H6"
                        stroke="currentColor"
                        strokeWidth="1.3"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  </button>
                </TooltipTrigger>
                <TooltipContent
                  side="right"
                  className="bg-[#002B5E] text-[#FFFFFF] border-white/15 text-xs font-semibold px-2 py-1 rounded-[8px]"
                >
                  Sair
                </TooltipContent>
              </Tooltip>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-2.5 px-2 py-1.5">
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                <div className="h-9 w-9 rounded-full bg-white/12 border border-white/20 flex items-center justify-center text-[#FFFFFF] font-semibold text-xs shrink-0 shadow-sm">
                  {getIniciais(user?.name || user?.email)}
                </div>
                <div className="truncate">
                  <p className="text-xs font-semibold text-[#FFFFFF] truncate leading-tight">
                    {user?.name || user?.email}
                  </p>
                  <p className="text-[10px] text-[#8EC0FF] truncate mt-0.5">
                    {role === 'admin'
                      ? 'Administrador Geral'
                      : role === 'mesa'
                        ? 'Membro da Mesa'
                        : `Condômino ${
                            unidadeSelecionada
                              ? formatarIdentificadorUnidade(
                                  unidadeSelecionada.identificador,
                                  unidadeSelecionada.tipo_unidade,
                                  rotuloUnidade,
                                )
                              : '—'
                          }`}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={logout}
                title="Sair da plataforma"
                aria-label="Sair da plataforma"
                className="text-[#8EC0FF] hover:text-[#FFFFFF] hover:bg-white/10 h-8 w-8 rounded-[10px] shrink-0 flex items-center justify-center transition-colors"
              >
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 16 16"
                  fill="none"
                  xmlns="http://www.w3.org/2000/svg"
                  className="shrink-0"
                  aria-hidden="true"
                >
                  <path
                    d="M6 14H3.33333C2.97971 14 2.64057 13.8595 2.39052 13.6095C2.14048 13.3594 2 13.0203 2 12.6667V3.33333C2 2.97971 2.14048 2.64057 2.39052 2.39052C2.64057 2.14048 2.97971 2 3.33333 2H6"
                    stroke="currentColor"
                    strokeWidth="1.3"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <path
                    d="M10.6667 11.3333L14 8L10.6667 4.66667"
                    stroke="currentColor"
                    strokeWidth="1.3"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <path
                    d="M14 8H6"
                    stroke="currentColor"
                    strokeWidth="1.3"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </button>
            </div>
          )}
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-dvh flex bg-[#F3F7FC] text-[#002B5E] overflow-x-clip">
      {/* Alerta de Conexão Koinon / Reconexão com o Servidor */}
      {!isOnline && (
        <div
          role="status"
          aria-live="polite"
          className="fixed top-0 left-0 right-0 z-50 bg-[#DC2626] text-[#FFFFFF] text-xs font-semibold py-2.5 px-4 text-center shadow-md flex items-center justify-center gap-2 transition-all animate-in fade-in slide-in-from-top-2 duration-200"
        >
          <div className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white border-t-transparent shrink-0" />
          <span>
            Reconectando ao servidor da assembleia... O sistema tentará reconectar automaticamente e
            suas ações estão preservadas.
          </span>
        </div>
      )}

      {/* Desktop Sidebar com largura dinâmica (w-64 expandida ou w-[68px] colapsada) */}
      <aside
        className={`hidden lg:block shrink-0 border-r border-[#002B5E] h-screen sticky top-0 shadow-[0_4px_24px_rgba(0,43,94,0.08)] transition-[width] duration-200 ease-in-out ${
          collapsed ? 'w-[68px]' : 'w-64'
        }`}
      >
        <SidebarContent
          isCollapsed={collapsed}
          navRef={setDesktopNavRef}
          onScroll={handleSidebarScroll}
        />
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Barra Superior Institucional */}
        <header className="sticky top-0 z-30 h-16 border-b border-[#5A6B82]/20 bg-white/95 backdrop-blur-md px-4 sm:px-6 flex items-center justify-between shadow-[0_4px_24px_rgba(0,43,94,0.04)]">
          {/* Mobile Drawer Trigger & Breadcrumb. gap reduzido no mobile (< 640px)
              para o cabeçalho caber em uma linha em telas de ~360px. */}
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <Sheet open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
              <SheetTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="lg:hidden text-[#002B5E] hover:bg-[#F3F7FC]"
                >
                  <Menu className="h-5 w-5" />
                </Button>
              </SheetTrigger>
              {/* h-dvh: ocupa a viewport dinâmica do celular (barra de endereço do Chrome
                  incluída no cálculo) — h-full do variant usava a viewport grande e
                  escondia o rodapé do drawer atrás da interface do navegador. */}
              <SheetContent
                side="left"
                className="p-0 w-72 h-dvh max-h-dvh bg-[#002B5E] border-r border-white/10"
              >
                <SheetHeader className="sr-only">
                  <SheetTitle>Menu de Navegação {nomeCondominio}</SheetTitle>
                </SheetHeader>
                <SidebarContent />
              </SheetContent>
            </Sheet>

            {/* Breadcrumb pequeno em Cinza de texto com último item em Marinho.
                Mobile (< 640px): só o destino (último segmento), para o cabeçalho
                caber em uma linha — desktop mostra o caminho completo. */}
            <div className="flex items-center text-xs text-[#5A6B82] gap-1.5 min-w-0">
              <span className="hidden sm:inline whitespace-nowrap">{breadcrumbs[0]}</span>
              <ChevronRight className="hidden sm:inline h-3 w-3 text-[#5A6B82] shrink-0" />
              <span className="font-semibold text-[#002B5E] truncate min-w-0 whitespace-nowrap">
                {breadcrumbs[1]}
              </span>
            </div>
          </div>

          {/* Indicadores & Usuário à direita. Mobile (< 640px): bolinha de conexão
              abre dica ao toque (Popover), selo de perfil oculto e avatar de
              iniciais no lugar do nome — o cabeçalho cabe em uma linha. Desktop
              (≥ 640px) inalterado. */}
          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            {/* Indicador de Conectividade. O texto Online/Reconectando fica em
                Popover ao toque no mobile (tooltip nativo não abre em toque);
                desktop segue com o title nativo. */}
            <Popover>
              <Tooltip>
                <TooltipTrigger asChild>
                  <PopoverTrigger asChild>
                    <button
                      type="button"
                      aria-label={
                        isOnline ? 'Conexão ativa com a plataforma' : 'Reconectando ao servidor...'
                      }
                      className={`flex items-center gap-1.5 px-2 sm:px-2.5 py-1 rounded-[8px] text-[11px] font-semibold border focus-visible:outline-2 focus-visible:outline-[#0066FF] ${
                        isOnline
                          ? 'bg-[#0066FF]/10 text-[#002B5E] border-[#0066FF]/25'
                          : 'bg-red-50 text-red-700 border-red-200'
                      }`}
                    >
                      {isOnline ? (
                        <>
                          <span className="h-2 w-2 rounded-full bg-[#0066FF]" />
                          <span className="hidden sm:inline">Online</span>
                        </>
                      ) : (
                        <>
                          <span className="h-2 w-2 rounded-full bg-red-600" />
                          <span className="hidden sm:inline">Reconectando...</span>
                        </>
                      )}
                    </button>
                  </PopoverTrigger>
                </TooltipTrigger>
                <TooltipContent className="sm:hidden">
                  {isOnline ? 'Conexão ativa com a plataforma' : 'Reconectando ao servidor...'}
                </TooltipContent>
              </Tooltip>
              <PopoverContent align="end" className="w-auto max-w-[220px] p-3 sm:hidden">
                <p className="text-xs font-semibold text-[#002B5E]">
                  {isOnline ? 'Online' : 'Reconectando...'}
                </p>
                <p className="text-[11px] text-[#5A6B82] mt-0.5">
                  {isOnline
                    ? 'Conexão ativa com a plataforma.'
                    : 'Reconectando ao servidor. Suas ações estão preservadas.'}
                </p>
              </PopoverContent>
            </Popover>

            {/* Selo de Perfil — oculto no mobile (o papel continua acessível no
                menu do usuário e no menu lateral) */}
            <Badge
              className={`hidden sm:inline-flex text-[11px] font-semibold px-2 py-0.5 uppercase tracking-wider shrink-0 text-center rounded-[8px] border ${
                role === 'admin'
                  ? 'bg-[#002B5E] text-[#FFFFFF] border-[#002B5E]'
                  : role === 'mesa'
                    ? 'bg-[#0066FF]/15 text-[#002B5E] border-[#0066FF]/30'
                    : 'bg-[#F3F7FC] text-[#002B5E] border-[#5A6B82]/25'
              }`}
            >
              {role === 'admin' ? 'ADMIN' : role === 'mesa' ? 'MESA' : 'MORADOR'}
            </Badge>

            {/* Menu do Usuário — mobile: avatar redondo de iniciais; desktop: botão
                com o nome. Ambos abrem o mesmo menu (nome, e-mail, unidade, Sair). */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="outline"
                  size="sm"
                  aria-label="Abrir menu do usuário"
                  className="gap-2 border-[#5A6B82]/25 bg-white text-[#002B5E] hover:bg-[#F3F7FC] rounded-[10px] sm:h-9 px-2 sm:px-3"
                >
                  <span className="sm:hidden h-8 w-8 rounded-full bg-[#F3F7FC] border border-[#5A6B82]/25 flex items-center justify-center text-[11px] font-bold text-[#002B5E] leading-none">
                    {getIniciais(user?.name || user?.email)}
                  </span>
                  <span className="hidden sm:inline max-w-[120px] truncate text-xs font-semibold">
                    {user?.name || user?.email}
                  </span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="end"
                className="w-56 bg-white border-[#5A6B82]/25 rounded-[14px] shadow-[0_4px_24px_rgba(0,43,94,0.08)] text-[#002B5E]"
              >
                <DropdownMenuLabel className="font-normal">
                  <div className="flex flex-col space-y-1">
                    <p className="text-xs font-semibold text-[#002B5E]">{user?.name}</p>
                    <p className="text-[11px] text-[#5A6B82]">{user?.email}</p>
                    <p className="text-[11px] font-medium text-[#0066FF] mt-1">
                      Unidade:{' '}
                      {unidadeSelecionada
                        ? formatarIdentificadorUnidade(
                            unidadeSelecionada.identificador,
                            unidadeSelecionada.tipo_unidade,
                            rotuloUnidade,
                          )
                        : 'Não selecionada'}
                    </p>
                  </div>
                </DropdownMenuLabel>
                <DropdownMenuSeparator className="bg-[#5A6B82]/20" />
                <DropdownMenuItem
                  onClick={() => navigate('/morador/credenciamento')}
                  className="text-xs text-[#002B5E] focus:bg-[#F3F7FC] focus:text-[#002B5E]"
                >
                  <UserCheck className="mr-2 h-4 w-4 text-[#5A6B82]" /> Situação Cadastral
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() => navigate('/recibo')}
                  className="text-xs text-[#002B5E] focus:bg-[#F3F7FC] focus:text-[#002B5E]"
                >
                  <Receipt className="mr-2 h-4 w-4 text-[#5A6B82]" /> Comprovantes de Voto
                </DropdownMenuItem>
                <DropdownMenuSeparator className="bg-[#5A6B82]/20" />
                <DropdownMenuItem
                  onClick={logout}
                  className="text-xs text-red-600 focus:bg-red-50 focus:text-red-700"
                >
                  <LogOut className="mr-2 h-4 w-4 text-red-600" /> Encerrar Sessão
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>

        {/* Corpo da Página (Fundo Gelo #F3F7FC com cartões em Branco) */}
        <main className="flex-1 min-w-0 p-4 sm:p-6 lg:p-8">
          <div className="mx-auto max-w-[1200px] min-w-0">
            {/* Banner contextual de status da votação persistente */}
            <VotingStatusBar
              deliberacao={deliberacaoAtiva}
              delibsAbertas={deliberacoesAbertas}
              jaVotou={jaVotou}
              isPresencial={isPresencial}
              onSelecionar={trocarDeliberacaoBanner}
            />

            {/* Cabeçalho da Página com Título e Subtítulo */}
            {(title || subtitle) && (
              <div className="mb-6">
                {title && (
                  <h1 className="text-2xl font-semibold tracking-[-0.02em] text-[#002B5E]">
                    {title}
                  </h1>
                )}
                {subtitle && <p className="text-sm text-[#5A6B82] mt-1">{subtitle}</p>}
              </div>
            )}

            {/* Conteúdo Injetado */}
            {children}
          </div>
        </main>

        {/* Rodapé Institucional Koinon com Selo de Endosso A3ONE (Manual da Marca v1.0, pág. 11) */}
        <footer className="border-t border-[#002B5E] bg-[#002B5E] py-4 px-6 text-center text-xs text-[#F3F7FC]">
          <div className="mx-auto max-w-[1200px] flex flex-col sm:flex-row items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <KoinonLogo size={24} variant="on-navy" />
              <p className="text-[#8EC0FF] text-[11px] text-left">
                Assembleia {nomeCondominio} — apuração conferida e auditada pela mesa diretora.
              </p>
            </div>
            <div className="flex items-center gap-4 flex-wrap justify-end">
              <p className="text-[#8EC0FF]/80 text-[11px]">
                Sigilo criptográfico SHA-256 • Conformidade com a LGPD.
              </p>
              <EndossoA3One variant="on-navy" layout="inline" />
            </div>
          </div>
        </footer>
      </div>
    </div>
  )
}
export default AppLayout
