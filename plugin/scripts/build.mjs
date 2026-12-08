// Development-only build: emit JavaScript for installation under node_modules.
// The package still has no runtime dependencies and users never run this step.
import { readdir, readFile, mkdir, writeFile, copyFile, rm } from 'node:fs/promises'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const outDir = join(root, 'lib')
const inputs = []

async function collect(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) await collect(path)
    else if (entry.isFile() && entry.name.endsWith('.ts')) inputs.push(path)
  }
}
await collect(join(root, 'src'))
await collect(join(root, 'scripts'))
await rm(outDir, { recursive: true, force: true })

for (const input of inputs) {
  const source = await readFile(input, 'utf8')
  const result = ts.transpileModule(source, {
    fileName: input,
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      rewriteRelativeImportExtensions: true,
      isolatedModules: true,
      verbatimModuleSyntax: true,
    },
    reportDiagnostics: true,
  })
  const errors = (result.diagnostics || []).filter((d) => d.category === ts.DiagnosticCategory.Error)
  if (errors.length) {
    throw new Error(`${relative(root, input)}: ${errors.map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n')).join('\n')}`)
  }
  const output = join(outDir, relative(root, input).replace(/\.ts$/, '.js'))
  await mkdir(dirname(output), { recursive: true })
  await writeFile(output, result.outputText, 'utf8')
  if (/from\s+['"]\.{1,2}\/[^'"]+\.ts['"]/.test(result.outputText)) {
    throw new Error(`${relative(root, input)}: an emitted relative import still ends in .ts`)
  }
}
await copyFile(join(root, 'src', 'workbench.browser.js'), join(outDir, 'src', 'workbench.browser.js'))
await copyFile(join(root, 'src', 'workbench.css'), join(outDir, 'src', 'workbench.css'))
console.log(`BUILD OK: ${inputs.length} TypeScript files -> lib/; browser assets copied`)
