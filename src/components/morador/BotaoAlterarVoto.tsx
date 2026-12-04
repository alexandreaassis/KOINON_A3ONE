import React, { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { RotateCcw } from 'lucide-react'
import { Button, type ButtonProps } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'

/**
 * Re-votação pelo votante (migration 0066 / hook votos_alterar.js):
 * botão "Alterar meu voto" + diálogo de confirmação. Ao confirmar, grava a
 * intenção na sessão e reabre a cabine /votacao — que registra o novo lote
 * via api.alterarVoto (o hook anula as cédulas anteriores só com flags
 * anulada_*, recicla o token da sessão consumida e emite recibo novo).
 */

export const CHAVE_SESSAO_ALTERAR_VOTO = 'koinon:alterar_voto'

export function gravarSessaoAlterarVoto(deliberacaoId: string) {
  try {
    sessionStorage.setItem(CHAVE_SESSAO_ALTERAR_VOTO, deliberacaoId)
  } catch {
    /* sessionStorage indisponível — a cabine segue o fluxo normal */
  }
}

export function lerSessaoAlterarVoto(): string | null {
  try {
    return sessionStorage.getItem(CHAVE_SESSAO_ALTERAR_VOTO)
  } catch {
    return null
  }
}

export function limparSessaoAlterarVoto() {
  try {
    sessionStorage.removeItem(CHAVE_SESSAO_ALTERAR_VOTO)
  } catch {
    /* ignore */
  }
}

interface BotaoAlterarVotoProps {
  deliberacaoId: string
  rotulo?: string
  variant?: ButtonProps['variant']
  size?: ButtonProps['size']
  className?: string
}

export const BotaoAlterarVoto: React.FC<BotaoAlterarVotoProps> = ({
  deliberacaoId,
  rotulo = 'Alterar meu voto',
  variant = 'outline',
  size = 'sm',
  className,
}) => {
  const navigate = useNavigate()
  const [aberto, setAberto] = useState(false)

  const confirmar = () => {
    gravarSessaoAlterarVoto(deliberacaoId)
    setAberto(false)
    navigate('/votacao')
  }

  return (
    <>
      <Button
        variant={variant}
        size={size}
        className={className}
        onClick={() => setAberto(true)}
        aria-label={rotulo}
      >
        <RotateCcw className="mr-1.5 h-4 w-4" /> {rotulo}
      </Button>

      <Dialog open={aberto} onOpenChange={setAberto}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-slate-900">
              Alterar meu voto
            </DialogTitle>
            <DialogDescription asChild>
              <div className="space-y-2 text-xs text-slate-600">
                <p>
                  Ao confirmar, o voto <strong>anterior da sua unidade será ANULADO</strong> pela
                  urna (com trilha de auditoria e carimbo ANULADA no recibo antigo) e você voltará à
                  cabine para registrar um <strong>novo voto</strong>.
                </p>
                <p>
                  O novo recibo será emitido normalmente ao final. A operação só é possível enquanto
                  a assembleia estiver <strong>EM_VOTACAO</strong> — depois do encerramento, o voto
                  fica definitivo.
                </p>
              </div>
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" size="sm" onClick={() => setAberto(false)}>
              Manter meu voto
            </Button>
            <Button
              size="sm"
              onClick={confirmar}
              className="bg-amber-600 hover:bg-amber-700 text-white font-semibold"
            >
              <RotateCcw className="mr-1.5 h-4 w-4" /> Confirmar e voltar à cabine
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
