/**
 * Full-text smoke: a local HTTP server stands in for arxiv.org/html, so the
 * versioned-URL fallback, HTML cleaning, SQLite/FTS write and resume logic run
 * without touching arXiv. Run with `npm run smoke:fulltext`.
 */
import { createServer } from 'node:http'
import { mkdtemp, rm, writeFile, mkdir, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fetchAtlasFullText } from '../lib/src/fulltext.js'

const html = `<!doctype html><html><head><title>Fallback title</title><style>.x{color:red}</style></head>
<body><nav>Skip this navigation</nav><article class="ltx_document">
<h1 class="ltx_title ltx_title_document">Quantum <em>Test</em> Paper</h1>
<div class="ltx_abstract"><h6 class="ltx_title ltx_title_abstract">Abstract</h6>
<p class="ltx_p">We study quantum entanglement &amp; gravity in a controlled model. This abstract is intentionally long enough to survive the cleaner and to test entity decoding.</p></div>
<section class="ltx_section"><h2 class="ltx_title ltx_title_section">1 Introduction</h2>
<p class="ltx_p">The introduction explains why quantum gravity needs a testable model. <math alttext="E = mc^2"><mi>E</mi></math> relates energy and mass. We add more text to make the paragraph long enough for extraction and to ensure that the article body is not rejected by the minimum length rule.</p>
<p class="ltx_p">A second paragraph mentions entanglement, decoherence, and holography. The cleaner should preserve these words and strip the surrounding HTML tags.</p>
</section>
<section class="ltx_section"><h2 class="ltx_title ltx_title_section">2 Methods</h2>
<p class="ltx_p">We use a lattice model with a quantum source and a gravity dual. The methods section adds enough words to exercise section splitting and to keep the cleaned document above the minimum length threshold used by the extractor.</p>
</section>
</article><footer>Footer junk</footer></body></html>`

const papers = [
  {
    id: '2401.00001',
    version: '2',
    title: 'Quantum Test Paper',
    abstract: 'abstract one',
    authors: ['A. Author'],
    published: '2024-01-01T00:00:00Z',
    updated: '2024-01-02T00:00:00Z',
    primaryCategory: 'gr-qc',
    categories: ['gr-qc'],
  },
  {
    id: '2401.00002',
    version: '1',
    title: 'Missing HTML Paper',
    abstract: 'abstract two',
    authors: ['B. Author'],
    published: '2024-01-01T00:00:00Z',
    updated: '2024-01-02T00:00:00Z',
    primaryCategory: 'hep-th',
    categories: ['hep-th'],
  },
  {
    id: '2401.00003',
    version: '1',
    title: 'Second HTML Paper',
    abstract: 'abstract three',
    authors: ['C. Author'],
    published: '2024-01-01T00:00:00Z',
    updated: '2024-01-02T00:00:00Z',
    primaryCategory: 'quant-ph',
    categories: ['quant-ph'],
  },
]

const root = await mkdtemp(join(tmpdir(), 'field-atlas-fulltext-'))
const server = createServer((req, res) => {
  if (req.url === '/html/2401.00001v2' || req.url === '/html/2401.00002' || req.url === '/html/2401.00002v1') {
    res.writeHead(404, { 'content-type': 'text/plain' })
    res.end('no html')
    return
  }
  if (req.url === '/html/2401.00001' || req.url === '/html/2401.00003v1') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
    res.end(html)
    return
  }
  res.writeHead(404)
  res.end('not found')
})
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const port = server.address().port

const tree = [
  { id: 'n000', parent: null, depth: 0, name: 'root', papers: [], representatives: [], children: ['n001', 'n002'], keywords: [], risingTerms: [], stats: { size: 3, growth: 0, citationMedian: 0 } },
  { id: 'n001', parent: 'n000', depth: 1, name: 'leaf one', papers: ['2401.00001', '2401.00002'], representatives: ['2401.00001', '2401.00002'], children: [], keywords: [], risingTerms: [], stats: { size: 2, growth: 0, citationMedian: 0 } },
  { id: 'n002', parent: 'n000', depth: 1, name: 'leaf two', papers: ['2401.00003'], representatives: ['2401.00003'], children: [], keywords: [], risingTerms: [], stats: { size: 1, growth: 0, citationMedian: 0 } },
]
const manifest = {
  schema: 'field-atlas/1',
  field: 'Full text smoke',
  slug: 'full-text-smoke',
  root,
  createdAt: '2024-01-01',
  corpus: { field: 'Full text smoke', query: '', concepts: [], categories: [], from: '2023-01-01', to: '2024-12-31', requestedMax: 3, retrieved: 3, arxivTotal: 3, inspireRequested: 3, inspireMatched: 0, citationEdges: 0, fetchedAt: '2024-01-01', offline: true, requests: { arxiv: 0, inspire: 0 } },
  tree: { rootId: 'n000', nodes: 3, leaves: 2, maxDepth: 1, topK: 2, seed: 1 },
  analysis: { citationEdges: 0, crossClusterEdges: 0, citationCoverage: 0, citationLayer: 'none', gaps: [] },
  labels: { applied: 0, total: 2 },
  files: {},
}
await mkdir(root, { recursive: true })
await writeFile(join(root, 'atlas.json'), JSON.stringify(manifest, null, 2), 'utf8')
await writeFile(join(root, 'tree.json'), JSON.stringify(tree, null, 2), 'utf8')
await writeFile(join(root, 'corpus.jsonl'), `${papers.map((p) => JSON.stringify(p)).join('\n')}\n`, 'utf8')

const problems = []
try {
  const first = await fetchAtlasFullText(root, {
    scope: 'representatives',
    baseUrl: `http://127.0.0.1:${port}/html`,
    delayMs: 0,
  })
  if (first.ok !== 2) problems.push(`ok=${first.ok}, expected 2`)
  if (first.missing !== 1) problems.push(`missing=${first.missing}, expected 1`)
  if (first.errors !== 0) problems.push(`errors=${first.errors}, expected 0`)
  if (first.attempted !== 3) problems.push(`attempted=${first.attempted}, expected 3`)

  const db = new DatabaseSync(join(root, 'atlas.db'))
  try {
    const rows = db.prepare('SELECT paper_id, status, chars, cleaned_text, sections_json FROM paper_texts ORDER BY paper_id').all()
    if (rows.length !== 3) problems.push(`paper_texts rows=${rows.length}, expected 3`)
    const ok = rows.find((row) => row.paper_id === '2401.00001')
    if (ok?.status !== 'ok') problems.push(`2401.00001 status=${ok?.status}`)
    if (!ok?.cleaned_text?.includes('quantum entanglement & gravity')) problems.push('entity decoding/body text missing')
    if (!ok?.cleaned_text?.includes('E = mc^2')) problems.push('math alttext missing')
    if (ok?.cleaned_text?.includes('<p>') || ok?.cleaned_text?.includes('&amp;')) problems.push('raw HTML/entity leaked')
    if (ok?.chars < 300) problems.push(`cleaned text too short: ${ok?.chars}`)
    const sections = JSON.parse(ok?.sections_json || '[]')
    if (!sections.some((section) => section.heading.includes('Introduction'))) problems.push('Introduction section missing')
    const source = db.prepare('SELECT source_url FROM paper_texts WHERE paper_id = ?').get('2401.00001')
    if (!source?.source_url?.endsWith('/2401.00001')) problems.push(`version fallback URL=${source?.source_url}`)
    const missing = db.prepare('SELECT status, error FROM paper_texts WHERE paper_id = ?').get('2401.00002')
    if (missing?.status !== 'missing') problems.push(`2401.00002 status=${missing?.status}`)
    const fts = db.prepare("SELECT paper_id FROM paper_texts_fts WHERE paper_texts_fts MATCH 'quantum'").all()
    if (fts.length !== 2) problems.push(`FTS hits=${fts.length}, expected 2`)
  } finally {
    db.close()
  }

  const second = await fetchAtlasFullText(root, {
    scope: 'representatives',
    baseUrl: `http://127.0.0.1:${port}/html`,
    delayMs: 0,
  })
  if (second.attempted !== 0 || second.skipped !== 3) problems.push(`resume attempted=${second.attempted} skipped=${second.skipped}`)

  const manifestAfter = JSON.parse(await readFile(join(root, 'atlas.json'), 'utf8'))
  if (manifestAfter.fullText?.ok !== 2 || manifestAfter.fullText?.missing !== 1) problems.push(`manifest summary=${JSON.stringify(manifestAfter.fullText)}`)
  const logText = await readFile(join(root, 'fulltext.jsonl'), 'utf8')
  if (!logText.includes('"event":"run-start"') || !logText.includes('"event":"run-end"')) problems.push('log lacks run-start/run-end records')
} finally {
  server.close()
  await rm(root, { recursive: true, force: true })
}

if (problems.length > 0) {
  console.error(`FULLTEXT SMOKE FAIL\n${problems.map((p) => `- ${p}`).join('\n')}`)
  process.exitCode = 1
} else {
  console.log('FULLTEXT SMOKE OK: 2 cleaned, 1 missing, version fallback, FTS, resume')
}
