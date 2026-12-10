import React from 'react'
import { ChevronDown } from 'lucide-react'

interface DetalhesMobileProps {
  /** Resumo clicável exibido no mobile (o bloco inteiro fica visível no desktop). */
  resumo: string
  children: React.ReactNode
  className?: string
}

/**
 * Bloco "recolhível no mobile, aberto no desktop": no desktop (>=640px) os
 * filhos aparecem exatamente como antes; no mobile (<640px) o conteúdo fica
 * sob um <details> tocável, sem remover a informação do fluxo.
 */
export const DetalhesMobile: React.FC<DetalhesMobileProps> = ({
  resumo,
  children,
  className = '',
}) => {
  return (
    <div className={className}>
      {/* Desktop: conteúdo direto, como era */}
      <div className="hidden sm:block">{children}</div>
      {/* Mobile: recolhido sob toque */}
      <details className="sm:hidden group">
        <summary className="flex items-center justify-between gap-2 cursor-pointer select-none rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 [&::-webkit-details-marker]:hidden focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#0066FF]">
          {resumo}
          <ChevronDown
            className="h-4 w-4 shrink-0 text-slate-500 transition-transform group-open:rotate-180"
            aria-hidden="true"
          />
        </summary>
        <div className="mt-2">{children}</div>
      </details>
    </div>
  )
}
