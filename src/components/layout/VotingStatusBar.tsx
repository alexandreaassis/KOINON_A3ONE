import { AlertTriangle, Vote } from 'lucide-react'
import type { DeliberacaoRecord } from '@/lib/api'
import { SeletorDeliberacao } from '@/components/morador/SeletorDeliberacao'

interface VotingStatusBarProps {
  deliberacao: DeliberacaoRecord | null
  delibsAbertas?: DeliberacaoRecord[]
  jaVotou?: boolean
  isPresencial?: boolean
  /** Troca a assembleia priorizada no banner (quando há mais de uma em votação). */
  onSelecionar?: (id: string) => void
}

/**
 * Banner persistente de status da votação.
 * Com mais de uma assembleia EM_VOTACAO simultânea, embute o seletor para que
 * o morador escolha qual acompanhar (e qual votar) em qualquer página.
 * No mobile fica compacto (ícone + estado abreviado, sem frase longa), para não
 * competir com o conteúdo principal — em /votacao a cédula domina a tela.
 */
export function VotingStatusBar({
  deliberacao,
  delibsAbertas,
  jaVotou,
  isPresencial,
  onSelecionar,
}: VotingStatusBarProps) {
  if (!deliberacao) return null

  const status = deliberacao.status
  const rotulo =
    status === 'EM_VOTACAO' ? 'Assembleia em Andamento' : `Assembleia ${status.toLowerCase()}`
  const rotuloCurto = status === 'EM_VOTACAO' ? 'Em votação' : status.toLowerCase()

  return (
    <div
      role="status"
      className="mb-4 sm:mb-6 py-2.5 px-3 sm:p-4 rounded-xl border border-[#0066FF]/30 bg-[#0066FF]/5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="flex items-center gap-2.5 sm:items-start sm:gap-3">
        <Vote className="h-5 w-5 text-[#0066FF] shrink-0 sm:mt-0.5" aria-hidden="true" />
        <div className="text-sm min-w-0">
          <p className="hidden sm:block font-semibold text-[#002B5E] text-base">{rotulo}</p>
          <p className="sm:hidden font-semibold text-[#002B5E] text-sm">{rotuloCurto}</p>
          <p className="text-[#5A6B82] text-xs mt-0.5 hidden sm:block">
            {deliberacao.titulo}
            {jaVotou && ' — seu voto já foi computado nesta assembleia.'}
            {isPresencial &&
              ' — sua unidade está marcada como presencial; voto pela urna digital indisponível.'}
          </p>
          {(jaVotou || isPresencial) && (
            <p className="text-[#5A6B82] text-[11px] sm:hidden">
              {jaVotou && 'Voto já computado'}
              {jaVotou && isPresencial && ' • '}
              {isPresencial && 'Presencial: urna digital indisponível'}
            </p>
          )}
        </div>
      </div>
      {status === 'EM_VOTACAO' && !jaVotou && !isPresencial && (
        <a
          href="/votacao"
          className="shrink-0 inline-flex items-center justify-center gap-2 text-xs font-semibold text-white bg-[#0066FF] hover:bg-[#0052cc] rounded-lg px-4 py-2.5 sm:py-2 transition-colors"
        >
          <Vote className="h-4 w-4" aria-hidden="true" /> Iniciar Votação
        </a>
      )}
      {delibsAbertas && delibsAbertas.length > 1 && onSelecionar && (
        <div className="shrink-0 sm:w-72">
          <SeletorDeliberacao
            delibs={delibsAbertas}
            selecionadaId={deliberacao.id}
            onSelecionar={onSelecionar}
            label="Trocar de assembleia"
          />
        </div>
      )}
    </div>
  )
}
