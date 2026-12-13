/**
 * Testes unitários da condição do quadro de assinatura pendente do PDF do edital
 * ("Documento em fase de elaboração / aguardando assinatura eletrônica oficial do
 * convocante"). Executados via `npx tsx <arquivo>` (sem Vitest no template),
 * mesmo padrão de src/lib/selo/__tests__/honestidade.test.ts.
 *
 * Cenário do usuário (recorte de tela): edital complementar pa6uffcpbincla0 salvo
 * com hash_assinado (status 'assinado') e assinado EXTERNAMENTE via gov.br — o
 * PDF impresso não pode trazer o quadro de "aguardando assinatura".
 */
import { gerarHtmlDocumentoEdital, type DadosEditalPdf } from '@/lib/pdfEdital'

const TEXTO_QUADRO_PENDENTE = 'Documento em fase de elaboração / aguardando assinatura eletrônica'
const FONTE = 'Helvetica'

function baseDados(sobre: Partial<DadosEditalPdf> = {}): DadosEditalPdf {
  return {
    nomeCondominio: 'Condomínio Residencial Teste',
    titulo: 'EDITAL DE CONVOCAÇÃO — SESSÃO DE ENCERRAMENTO DE VOTAÇÃO',
    subtitulo: 'Condomínio Residencial Teste — Rua Teste, 123 | Cidade-UF',
    textoAbertura: '<p>Convocação de teste.</p>',
    dataAssembleia: '15/12/2026',
    localTexto: 'Salão de Festas',
    itensPauta: [],
    sindicoNome: 'Alexandre Aurélio Assis',
    sindicoCpf: '810.226.207-97',
    cargoConvocante: 'Síndico Administrador',
    formatoAssinatura: 'em_branco',
    complementar: true,
    ...sobre,
  }
}

function gerar(sobre: Partial<DadosEditalPdf> = {}): string {
  return gerarHtmlDocumentoEdital(baseDados(sobre))
}

let falhas = 0
function verificar(nome: string, condicao: boolean, detalhe?: unknown) {
  if (condicao) {
    console.log(`  ✓ ${nome}`)
  } else {
    falhas++
    console.error(`  ✗ ${nome}`, detalhe !== undefined ? detalhe : '')
  }
}

// 1. Caso do usuário: complementar com hash_assinado + assinatura externa (gov.br)
// → SEM o quadro "em fase de elaboração", COM a linha de assinatura externa.
{
  const html = gerar({
    hashAssinatura: 'c2e1250960440c3d5aeefc9645cd31727443235bc63f1eee41722396243e6a6f',
    dataAssinatura: '2026-12-13T03:32:16.175Z',
    assinadoExternamente: true,
  })
  verificar(
    'complementar assinado externamente → SEM quadro "em fase de elaboração"',
    !html.includes(TEXTO_QUADRO_PENDENTE),
  )
  verificar(
    'complementar assinado externamente → linha de assinatura externa presente',
    html.includes('Assinatura externa:') && html.includes('gov.br, cartório'),
  )
  verificar(
    'complementar assinado externamente → linha de autenticidade (hash SHA-256) permanece',
    html.includes('A autenticidade deste edital pode ser confirmada por meio do hash SHA-256'),
  )
  verificar(
    'complementar assinado externamente → hash renderizado no documento',
    html.includes('c2e12509'),
  )
}

// 2. Edital realmente pendente (sem hash, sem snapshot) → quadro continua aparecendo.
{
  const html = gerar({})
  verificar(
    'pendente (sem hash) → quadro "aguardando assinatura" presente',
    html.includes(TEXTO_QUADRO_PENDENTE),
  )
  verificar('pendente → sem linha de assinatura externa', !html.includes('Assinatura externa:'))
}

// 3. Edital principal assinado internamente (hash, SEM assinadoExternamente) →
// comportamento atual preservado (bloco criptográfico completo, sem o quadro pendente
// e sem a linha de assinatura externa).
{
  const html = gerar({
    complementar: false,
    hashAssinatura: '026457c3aa11bb22cc33dd44ee55ff6600112233445566778899aabbccddeeff',
    dataAssinatura: '2026-11-29T20:00:00.000Z',
    assinaturaVisual:
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    formatoAssinatura: 'desenho',
  })
  verificar(
    'principal assinado internamente → SEM quadro "em fase de elaboração"',
    !html.includes(TEXTO_QUADRO_PENDENTE),
  )
  verificar(
    'principal assinado internamente → bloco criptográfico completo preservado',
    html.includes('Documento Assinado Eletronicamente') &&
      html.includes('Signatário Oficial') &&
      html.includes('Hash Criptográfico de Integridade (SHA-256)'),
  )
  verificar(
    'principal assinado internamente → SEM linha de assinatura externa',
    !html.includes('Assinatura externa:'),
  )
}

// 4. Impressão limpa continua sem NENHUMA menção a assinatura eletrônica.
{
  const html = gerar({
    impressaoLimpa: true,
    assinadoExternamente: true,
    hashAssinatura: 'c2e1250960440c3d5aeefc9645cd31727443235bc63f1eee41722396243e6a6f',
  })
  verificar('impressão limpa → sem quadro pendente', !html.includes(TEXTO_QUADRO_PENDENTE))
  verificar(
    'impressão limpa → sem linha de assinatura externa',
    !html.includes('Assinatura externa:'),
  )
  verificar(
    'impressão limpa → sem bloco criptográfico/hash',
    !html.includes('Hash Criptográfico') && !html.includes('c2e12509'),
  )
}

// 5. viaZapsign (bytes para ZapSign) continua com a nota enxuta, sem o quadro pendente
// e sem a linha de assinatura externa.
{
  const html = gerar({
    viaZapsign: true,
    hashAssinatura: 'c2e1250960440c3d5aeefc9645cd31727443235bc63f1eee41722396243e6a6f',
  })
  verificar('viaZapsign → sem quadro pendente', !html.includes(TEXTO_QUADRO_PENDENTE))
  verificar('viaZapsign → SEM linha de assinatura externa', !html.includes('Assinatura externa:'))
  verificar(
    'viaZapsign → nota de assinatura ZapSign presente',
    html.includes('Nota de Assinatura Eletrônica (ZapSign)'),
  )
}

// 6. FONTE: o HTML do edital usa Poppins/Inter/Archivo/EB Garamond (Google Fonts)
// + font-family nativas — Helvetica nunca entra no documento.
{
  const html = gerar({ assinadoExternamente: true })
  verificar('sem FONTE Helvetica no HTML gerado', !html.includes(FONTE))
}

if (falhas > 0) {
  console.error(`\n${falhas} verificação(ões) falharam.`)
  throw new Error(`${falhas} verificação(ões) do quadro de assinatura do edital falharam.`)
} else {
  console.log('\nTodos os testes do quadro de assinatura do edital passaram.')
}
