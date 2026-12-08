/**
 * INSPIRE-HEP REST client: per-paper metadata, global citation counts and the
 * intra-corpus citation graph. INSPIRE covers hep-th, hep-ph, gr-qc, astro-ph
 * and part of physics.ins-det; coverage outside those areas is reported, never
 * assumed.
 *
 * Metadata fetch and edge resolution are separate so a caller can enrich page 1
 * while arXiv page 2 is still being fetched: batches run concurrently (the HTTP
 * client spaces request starts), then edges are resolved once, in corpus order,
 * so the resulting graph does not depend on completion order.
 */
import type { Paper } from './types.ts'
import type { HttpClient } from './http.ts'

const BASE = 'https://inspirehep.net/api/literature'
const FIELDS = [
  'titles',
  'arxiv_eprints',
  'citation_count',
  'references',
  'control_number',
  'publication_info',
].join(',')

interface InspireHit {
  metadata: {
    control_number?: number
    titles?: { title?: string }[]
    arxiv_eprints?: { value?: string }[]
    citation_count?: number
    references?: { record?: { $ref?: string } }[]
  }
}

function recidOf(ref: string | undefined): number | null {
  if (ref === undefined) return null
  const m = /\/(\d+)$/.exec(ref)
  return m === null ? null : Number.parseInt(m[1], 10)
}

export interface InspireStats {
  requested: number
  matched: number
  edges: number
  batches: number
}

export interface InspireMetadata {
  recidToArxiv: Map<number, string>
  /** arXiv id -> cited INSPIRE recids, in the order INSPIRE returned them. */
  references: Map<string, number[]>
  matched: number
  batches: number
}

async function fetchBatch(http: HttpClient, chunk: Paper[], batchSize: number): Promise<InspireHit[]> {
  const q = chunk.map((p) => `arxiv_eprints.value:"${p.id}"`).join(' or ')
  // `size` is the configured batch size, not the chunk length: it keeps the URL
  // (and therefore the cache key) identical when the last batch is short.
  const params = new URLSearchParams({ q, size: String(batchSize), page: '1', fields: FIELDS })
  const body = await http.get(`${BASE}?${params.toString()}`)
  try {
    const parsed = JSON.parse(body) as { hits?: { hits?: InspireHit[] } }
    return parsed.hits?.hits ?? []
  } catch {
    return []
  }
}

/**
 * Fetch INSPIRE records for the given papers and write `paper.inspire`.
 * Batches are issued concurrently; results are applied in batch order, so the
 * same cache produces the same in-memory state regardless of network timing.
 */
export async function fetchInspireMetadata(
  http: HttpClient,
  papers: Paper[],
  opts: { batchSize?: number } = {},
): Promise<InspireMetadata> {
  const batchSize = opts.batchSize ?? 15
  const batches: Paper[][] = []
  for (let i = 0; i < papers.length; i += batchSize) batches.push(papers.slice(i, i + batchSize))

  const pages = await Promise.all(batches.map((chunk) => fetchBatch(http, chunk, batchSize)))

  const byArxiv = new Map<string, Paper>()
  for (const p of papers) byArxiv.set(p.id.toLowerCase(), p)

  const recidToArxiv = new Map<number, string>()
  const references = new Map<string, number[]>()
  let matched = 0

  for (const hits of pages) {
    for (const hit of hits) {
      const md = hit.metadata
      if (md.control_number === undefined) continue
      const arxivId = md.arxiv_eprints?.[0]?.value?.toLowerCase()
      if (arxivId === undefined) continue
      const paper = byArxiv.get(arxivId)
      if (paper === undefined) continue
      const refs: number[] = []
      for (const ref of md.references ?? []) {
        const id = recidOf(ref.record?.$ref)
        if (id !== null) refs.push(id)
      }
      recidToArxiv.set(md.control_number, arxivId)
      references.set(arxivId, refs)
      paper.inspire = {
        recid: md.control_number,
        title: md.titles?.[0]?.title ?? '',
        citationCount: md.citation_count ?? 0,
        referenceCount: refs.length,
        cites: [],
        citedBy: [],
      }
      matched += 1
    }
  }

  return { recidToArxiv, references, matched, batches: batches.length }
}

/** Resolve intra-corpus edges once every record is known. Returns the edge count. */
export function resolveCitationEdges(papers: Paper[], meta: InspireMetadata): number {
  const byArxiv = new Map<string, Paper>()
  for (const p of papers) byArxiv.set(p.id.toLowerCase(), p)
  const seen = new Set<string>()
  let edges = 0
  for (const paper of papers) {
    const refs = meta.references.get(paper.id.toLowerCase())
    if (refs === undefined || paper.inspire === undefined) continue
    for (const recid of refs) {
      const target = meta.recidToArxiv.get(recid)
      if (target === undefined || target === paper.id.toLowerCase()) continue
      const targetPaper = byArxiv.get(target)
      if (targetPaper?.inspire === undefined) continue
      const key = `${paper.id}>${target}`
      if (seen.has(key)) continue
      seen.add(key)
      paper.inspire.cites.push(target)
      targetPaper.inspire.citedBy.push(paper.id.toLowerCase())
      edges += 1
    }
  }
  return edges
}

export async function enrichWithInspire(
  http: HttpClient,
  papers: Paper[],
  opts: { batchSize?: number } = {},
): Promise<InspireStats> {
  const meta = await fetchInspireMetadata(http, papers, opts)
  const edges = resolveCitationEdges(papers, meta)
  return { requested: papers.length, matched: meta.matched, edges, batches: meta.batches }
}
