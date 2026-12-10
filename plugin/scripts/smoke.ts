/**
 * Smoke test without DSH: calls apply() with a capturing fake ctx and checks the
 * parts of the DSH 0.2.x tool contract the plugin relies on — schema + render,
 * the presenter hooks (which must be total), the read-only concurrency flags,
 * and that an aborted signal stops the HTTP layer instead of being ignored.
 *
 *   node plugin/scripts/smoke.ts
 */
import { apply, name, inject } from '../src/index.ts'
import { HttpClient } from '../src/http.ts'

type ContentBlock = { type: string; text?: string }
type View = { card: string; title?: string }

interface Captured {
  name: string
  description: string
  parameters: Record<string, { required?: true; type?: string }>
  output: { schema: unknown; render: (args: unknown, value: unknown) => ContentBlock[] }
  execute: (args: unknown, exec: { signal: AbortSignal }) => Promise<unknown>
  timeoutMs?: number
  isConcurrencySafe?: (args: unknown) => boolean
  presentCall?: (args: unknown) => View | undefined
  presentResult?: (args: unknown, result: unknown) => View | undefined
}

const captured: Captured[] = []
const ctx = {
  tools: {
    register: (definition: Captured) => {
      captured.push(definition)
      return () => {}
    },
  },
} as unknown as Parameters<typeof apply>[0]

apply(ctx)

const expected = [
  'field_atlas_build',
  'field_atlas_label',
  'field_atlas_directions',
  'field_atlas_fulltext',
  'field_atlas_query',
  'field_atlas_inspect',
  'field_atlas_verify',
]
const sampleArgs: Record<string, unknown> = {
  field_atlas_build: { field: 'demo', from: '2020-01-01', to: '2022-12-31', outDir: 'C:/tmp', maxPapers: 100 },
  field_atlas_label: { atlasDir: 'C:/tmp/atlas', labels: [{ nodeId: 'n001', name: 'x' }] },
  field_atlas_directions: { atlasDir: 'C:/tmp/atlas', directions: [{ nodeId: 'n001', openProblems: ['x'] }] },
  field_atlas_fulltext: { atlasDir: 'C:/tmp/atlas', scope: 'representatives' },
  field_atlas_query: { atlasDir: 'C:/tmp/atlas', sql: 'SELECT count(*) c FROM papers' },
  field_atlas_inspect: { atlasDir: 'C:/tmp/atlas', nodeId: 'n003' },
  field_atlas_verify: { atlasDir: 'C:/tmp/atlas', online: false },
}
const readOnly = new Set(['field_atlas_query', 'field_atlas_inspect', 'field_atlas_verify'])

const problems: string[] = []
if (name !== 'field-atlas') problems.push(`plugin name ${name}`)
if (!inject.includes('tools')) problems.push('inject missing tools')

for (const tool of expected) {
  const found = captured.find((c) => c.name === tool)
  if (found === undefined) {
    problems.push(`missing tool ${tool}`)
    continue
  }
  if (found.description.length < 40) problems.push(`${tool} description too short`)
  if (found.output.schema === undefined) problems.push(`${tool} has no output schema`)

  const rendered = found.output.render(sampleArgs[tool], 'hello')
  if (!Array.isArray(rendered)) problems.push(`${tool} render did not return content parts`)
  else if (rendered.length === 0 || rendered[0].type !== 'text') problems.push(`${tool} render is not a text block`)

  if (typeof found.execute !== 'function') problems.push(`${tool} has no execute`)
  if (typeof found.timeoutMs !== 'number' || found.timeoutMs <= 0) problems.push(`${tool} declares no timeoutMs`)

  // Presenters run during live streaming and replay; partial args must not throw.
  for (const args of [undefined, {}, sampleArgs[tool]]) {
    try {
      const view = found.presentCall?.(args)
      if (view === undefined || view.card !== 'generic') problems.push(`${tool} presentCall returned no generic card`)
      else if (typeof view.title !== 'string' || view.title.length === 0) problems.push(`${tool} presentCall has no title`)
    } catch (error) {
      problems.push(`${tool} presentCall threw on ${JSON.stringify(args)}: ${(error as Error).message}`)
    }
  }
  try {
    const view = found.presentResult?.(sampleArgs[tool], { content: [{ type: 'text', text: '# head\nfirst line' }], isError: false })
    if (view === undefined || typeof view.title !== 'string') problems.push(`${tool} presentResult has no title`)
    else if (view.title !== 'first line') problems.push(`${tool} presentResult title "${view.title}" did not use the result text`)
  } catch (error) {
    problems.push(`${tool} presentResult threw: ${(error as Error).message}`)
  }

  const safe = found.isConcurrencySafe?.(sampleArgs[tool])
  if (readOnly.has(tool) && safe !== true) problems.push(`${tool} should be concurrency-safe`)
  if (!readOnly.has(tool) && safe === true) problems.push(`${tool} writes, so it must not be concurrency-safe`)
}

const build = captured.find((c) => c.name === 'field_atlas_build')
for (const key of ['field', 'concepts', 'from', 'to', 'outDir']) {
  if (build?.parameters[key]?.required !== true) problems.push(`build.${key} should be required`)
}

// The HTTP layer must refuse to work after cancellation instead of retrying.
const aborted = new AbortController()
aborted.abort(new Error('cancelled by test'))
const http = new HttpClient({
  cacheDir: process.env.TEMP ?? '.',
  offline: true,
  userAgent: 'smoke',
  signal: aborted.signal,
})
try {
  await http.get('https://export.arxiv.org/api/query?search_query=test')
  problems.push('HttpClient ignored an aborted signal')
} catch (error) {
  if (!String((error as Error).message).includes('cancelled by test')) {
    problems.push(`HttpClient threw the wrong abort reason: ${(error as Error).message}`)
  }
}

if (problems.length > 0) {
  console.error(`SMOKE FAIL\n${problems.map((p) => `- ${p}`).join('\n')}`)
  process.exitCode = 1
} else {
  console.log(`SMOKE OK: ${captured.map((c) => c.name).join(', ')} (0.2.2 contract + abort)`)
}
