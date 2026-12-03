/**
 * Relatório Consolidado de Assembleia em BYTES (jsPDF + html2canvas)
 * --------------------------------------------------------------------------
 * Renderiza o mesmo HTML A4 de gerarHtmlRelatorioConsolidado num container
 * offscreen, captura com html2canvas, pagina por BLOCO (paginacaoPdf.ts,
 * compartilhada com edital/ata/lista de presença) e grava o rodapé REAL
 * "Página X de N" em todas as páginas via doc.getNumberOfPages()/setPage/text
 * — o CSS @page @bottom-center { content: counter(page) } NÃO renderiza no
 * Chromium (rodapé saía vazio), por isso a numeração vive aqui, no jsPDF.
 *
 * Pipeline idêntico ao de gerarPdfEditalBytes.ts / gerarPdfListaPresencaBytes.ts:
 * montarContainerCaptura → capturarContainer → paginarCanvasPorBloco → loop de
 * rodapé → bytes do PDF (download do arquivo pelo chamador).
 *
 * v0.0.290 — fonte Poppins da plataforma: o container de captura replica o
 * body do HTML com fontFamily própria (opt fontFamily de montarContainerCaptura);
 * sem isso a serifada padrão do paginador sobrepunha o body do documento.
 */

import {
  gerarHtmlRelatorioConsolidado,
  type DadosRelatorioConsolidadoPdf,
} from '@/lib/pdfRelatorioConsolidado'
import {
  MARGEM_LATERAL_MM,
  capturarContainer,
  montarContainerCaptura,
  paginarCanvasPorBloco,
} from './paginacaoPdf'

export interface ProvaRelatorioConsolidadoPdf {
  bytes: Uint8Array
  blob: Blob
  nomeArquivo: string
  totalPaginas: number
}

export async function gerarPdfRelatorioConsolidadoBytes(
  dados: DadosRelatorioConsolidadoPdf,
  nomeArquivo?: string,
): Promise<ProvaRelatorioConsolidadoPdf> {
  const html = gerarHtmlRelatorioConsolidado(dados)

  const { container } = montarContainerCaptura(html, {
    lineHeight: 1.45,
    fontFamily: '"Poppins", "Segoe UI", Arial, sans-serif',
  })

  try {
    const canvas = await capturarContainer(
      container,
      'Captura do relatório consolidado veio vazia (canvas 0px).',
    )
    const { pdf, totalPaginas } = paginarCanvasPorBloco(canvas, container, {
      mensagemFalhaPagina: 'Falha ao preparar a fatia de página do relatório consolidado.',
    })

    // Rodapé real de numeração em TODAS as páginas (padrão da lista de
    // presença: getNumberOfPages + setPage + text — nada de CSS counter).
    const alturaPaginaPt = pdf.internal.pageSize.getHeight()
    const margemLateralPt = (MARGEM_LATERAL_MM * 72) / 25.4
    const yRodape = alturaPaginaPt - 20 // ~7mm do bordo inferior (pt)

    const paginas = pdf.getNumberOfPages()
    for (let p = 1; p <= paginas; p++) {
      pdf.setPage(p)
      pdf.setFont('helvetica', 'normal')
      pdf.setFontSize(7.5)
      pdf.setTextColor(100, 116, 139)
      pdf.text(`Página ${p} de ${totalPaginas}`, margemLateralPt, yRodape)
      pdf.text(
        `Koinon — Relatório Consolidado • ${new Date().toLocaleDateString('pt-BR')}`,
        pdf.internal.pageSize.getWidth() - margemLateralPt,
        yRodape,
        { align: 'right' },
      )
    }

    const bytes = new Uint8Array(pdf.output('arraybuffer'))
    const blob = new Blob([bytes.slice().buffer as ArrayBuffer], {
      type: 'application/pdf',
    })
    const nome = nomeArquivo || `relatorio-consolidado-${new Date().toISOString().slice(0, 10)}.pdf`

    return { bytes, blob, nomeArquivo: nome, totalPaginas }
  } finally {
    document.body.removeChild(container)
  }
}
