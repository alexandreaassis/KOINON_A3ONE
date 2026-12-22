import type { CedulaRecord, ComprovanteRecord } from '@/lib/api'

/**
 * Helpers e tipos compartilhados pelos relatórios das sessões permanentes
 * (art. 1.353 CC) — rodada 3. Somente leitura: nunca altera cédulas.
 */

/** Rótulo pt-BR da opção de voto (padrão da apuração) */
export const rotuloOpcaoRelatorio = (opcao?: string | null): string => {
  switch (opcao) {
    case 'favoravel':
      return 'Favorável'
    case 'contrario':
      return 'Contrário'
    case 'abstencao':
      return 'Abstenção'
    default:
      return opcao ? `Opção ${opcao}` : '—'
  }
}

/** Classe de cor do texto por opção */
export const corOpcaoRelatorio = (opcao?: string | null): string => {
  switch (opcao) {
    case 'favoravel':
      return 'text-emerald-700'
    case 'contrario':
      return 'text-red-700'
    case 'abstencao':
      return 'text-amber-700'
    default:
      return 'text-slate-700'
  }
}

/** Formatação pt-BR de data/hora (ISO → "dd/mm/aaaa hh:mm") */
export const dataHoraPtBr = (iso?: string | null): string => {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleString('pt-BR')
}

/**
 * Mapa recibo_codigo → comprovante. O vínculo da unidade real dos votos é
 * `comprovantes.recibo_codigo` ↔ `cedulas.recibo_codigo` (confirmado em dados
 * reais da assembleia orvq60ibgkilkbq); `codigo_conferencia` é aceito como
 * fallback para comprovantes legados.
 */
export const mapaVotanteComprovante = (
  comprovantes: ComprovanteRecord[],
): Map<string, ComprovanteRecord> => {
  const mapa = new Map<string, ComprovanteRecord>()
  comprovantes.forEach((c: ComprovanteRecord & { codigo_recibo?: string }) => {
    if (c.codigo_conferencia) mapa.set(c.codigo_conferencia.toUpperCase(), c)
    const recibo = (c as { codigo_recibo?: string }).codigo_recibo
    if (recibo) mapa.set(recibo.toUpperCase(), c)
  })
  return mapa
}

/** Canal do voto: presencial (sem comprovante remoto) ou urna eletrônica remota */
export const canalDoVoto = (temComprovanteRemoto: boolean): string =>
  temComprovanteRemoto ? 'Remoto (urna eletrônica)' : 'Lançamento manual'

/** Rótulo de origem do voto (usado nas linhas da tabela e no mapa) */
export const rotuloOrigemVoto = (
  origem?: 'sessao' | 'intervalo' | null,
  detalhe?: string | null,
): string => {
  if (origem === 'sessao') return `Sessão — ${detalhe || 'n/d'}`
  if (origem === 'intervalo') return `Intervalo — ${detalhe || 'n/d'}`
  return '—'
}
