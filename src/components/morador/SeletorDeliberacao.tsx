import React from 'react'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import type { DeliberacaoRecord } from '@/lib/api'
import { Vote } from 'lucide-react'

interface SeletorDeliberacaoProps {
  delibs: DeliberacaoRecord[]
  selecionadaId: string | null
  onSelecionar: (id: string) => void
  /** Rótulo do campo de acesso, ajustado por tela */
  label?: string
  className?: string
}

/**
 * Seletor de assembleia em votação (EM_VOTACAO). Renderiza apenas quando há
 * mais de uma deliberação aberta simultaneamente — com uma só, o fluxo atual
 * permanece sem dropdown.
 */
export const SeletorDeliberacao: React.FC<SeletorDeliberacaoProps> = ({
  delibs,
  selecionadaId,
  onSelecionar,
  label = 'Assembleia em votação',
  className = '',
}) => {
  if (delibs.length < 2) return null

  return (
    <div className={`flex flex-col gap-1.5 ${className}`}>
      <span className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
        <Vote className="h-3.5 w-3.5 text-cyan-700" />
        {label}
      </span>
      <Select value={selecionadaId ?? delibs[0]?.id ?? ''} onValueChange={onSelecionar}>
        <SelectTrigger className="h-10 text-xs bg-white" aria-label={label}>
          <SelectValue placeholder="Escolha a assembleia" />
        </SelectTrigger>
        <SelectContent>
          {delibs.map((d) => (
            <SelectItem key={d.id} value={d.id} className="text-xs">
              {d.titulo}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}
