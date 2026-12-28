import type { CedulaRecord, ComprovanteRecord } from '@/lib/api'

/**
 * Helpers e tipos compartilhados pelos relatórios das sessões permanentes
 * (art. 1.353 CC) — rodada 3. Somente leitura: nunca altera cédulas.
 */

// Tipos dos relatórios definidos em api.ts (contrato do backend /backend/v1/relatorios/*)
export type {
  VotoIntervaloLinha,
  VotosIntervaloResponse,
  LinhaMapaConsolidado,
  TotaisMapaConsolidado,
  MapaConsolidadoResponse,
} from '@/lib/api'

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
  // PocketBase grava timestamp em UTC — exibir sempre no fuso de Brasília
  // (Intl com timeZone explícito, independente do fuso do dispositivo).
  return d.toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })
}

/**
 * Mapa recibo/voto → comprovante. O vínculo real da unidade é
 * `cedulas.recibo_codigo` ↔ `comprovantes.codigo_conferencia` (comprovantes
 * NÃO tem recibo_codigo — confirmado em dados reais da orvq60ibgkilkbq).
 */
export const mapaVotanteComprovante = (
  comprovantes: ComprovanteRecord[],
): Map<string, ComprovanteRecord> => {
  const mapa = new Map<string, ComprovanteRecord>()
  comprovantes.forEach((c) => {
    if (c.codigo_conferencia) mapa.set(c.codigo_conferencia.toUpperCase(), c)
  })
  return mapa
}

/** Canal do voto: remoto (tem comprovante de urna eletrônica) ou lançamento manual */
export const canalDoVoto = (temComprovanteRemoto: boolean): string =>
  temComprovanteRemoto ? 'Remoto (urna eletrônica)' : 'Lançamento manual'

/** Rótulo de origem do voto (linhas da tabela e mapa consolidado) */
export const rotuloOrigemVoto = (
  origem?: 'sessao' | 'intervalo' | null,
  detalhe?: string | null,
): string => {
  if (origem === 'sessao') return `Sessão — ${detalhe || 'n/d'}`
  if (origem === 'intervalo') return `Intervalo — ${detalhe || 'n/d'}`
  return '—'
}

/** Chave de dedupe de cédulas por unidade (último voto válido vence) */
export const cedulaValidaRelatorio = (c: CedulaRecord): boolean => !c.anulada && !!c.opcao

/** Ordena cédulas por timestamp (antigo → novo) para pegar o voto final */
export const ordenarPorTimestamp = (a: CedulaRecord, b: CedulaRecord): number =>
  (a.timestamp || a.created || '').localeCompare(b.timestamp || b.created || '')
