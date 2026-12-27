import { register } from 'tsx/esm/api'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const alvo = process.argv[2]
if (!alvo) {
  console.error('Uso: npx tsx scripts/run-test.ts <caminho-do-teste.ts>')
  process.exit(1)
}

register({
  url: pathToFileURL(process.cwd() + '/').href,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  resolver: ((specifier: string) => {
    if (specifier.startsWith('@/')) {
      return pathToFileURL(path.resolve(process.cwd(), specifier.slice(2))).href
    }
    return undefined
  }) as any,
})

await import(pathToFileURL(path.resolve(process.cwd(), alvo)).href)
