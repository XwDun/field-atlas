/**
 * arXiv Atom API client: query construction, paged retrieval, tolerant parsing.
 * Field syntax reference: https://info.arxiv.org/help/api/user-manual.html
 */
import type { Paper } from './types.ts'
import type { HttpClient } from './http.ts'

const BASE = 'https://export.arxiv.org/api/query'

export interface ArxivQueryOptions {
  concepts: string[]
  categories: string[]
  from: string
  to: string
  maxPapers: number
  pageSize?: number
  sortBy?: 'relevance' | 'submittedDate' | 'lastUpdatedDate'
}

function compact(iso: string): string {
  return iso.replace(/-/g, '')
}

/** Build an arXiv search_query from concept phrases, categories and a date window.
 *  A concept may list alternatives with "|": "machine learning|deep learning"
 *  becomes (abs:"machine learning" OR ti:"machine learning" OR ...). */
export function buildQuery(opts: Pick<ArxivQueryOptions, 'concepts' | 'categories' | 'from' | 'to'>): string {
  const parts: string[] = []
  const concepts = opts.concepts.map((c) => c.trim()).filter((c) => c.length > 0)
  if (concepts.length > 0) {
    const clauses = concepts.map((c) => {
      const phrases = c
        .split('|')
        .map((p) => p.replace(/"/g, '').replace(/\s+/g, ' ').trim())
        .filter((p) => p.length > 0)
      const unique = [...new Set(phrases)]
      return `(${unique.map((p) => `(abs:"${p}" OR ti:"${p}")`).join(' OR ')})`
    })
    parts.push(clauses.join(' AND '))
  }
  if (opts.categories.length > 0) {
    parts.push(`(${opts.categories.map((c) => `cat:${c}`).join(' OR ')})`)
  }
  parts.push(`submittedDate:[${compact(opts.from)}0000 TO ${compact(opts.to)}2359]`)
  return parts.join(' AND ')
}

function decodeEntities(text: string): string {
  return text
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex: string) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_m, dec: string) => String.fromCodePoint(Number.parseInt(dec, 10)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
}

function cleanText(text: string): string {
  return decodeEntities(text)
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function tag(block: string, name: string): string | null {
  const re = new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`)
  const m = re.exec(block)
  return m === null ? null : cleanText(m[1])
}

export function parseFeed(xml: string): { papers: Paper[]; total: number } {
  const totalMatch = /<opensearch:totalResults[^>]*>(\d+)<\/opensearch:totalResults>/.exec(xml)
  const total = totalMatch === null ? 0 : Number.parseInt(totalMatch[1], 10)
  const entries = xml.split('<entry>').slice(1)
  const papers: Paper[] = []
  for (const raw of entries) {
    const block = raw.split('</entry>')[0]
    const idUrl = tag(block, 'id')
    if (idUrl === null) continue
    const idPart = idUrl.replace(/^https?:\/\/arxiv\.org\/abs\//, '').trim()
    const versionMatch = /v(\d+)$/.exec(idPart)
    const version = versionMatch === null ? '' : versionMatch[1]
    const id = versionMatch === null ? idPart : idPart.slice(0, -versionMatch[0].length)
    const authors: string[] = []
    const authorRe = /<author>([\s\S]*?)<\/author>/g
    let am: RegExpExecArray | null
    while ((am = authorRe.exec(block)) !== null) {
      const name = tag(am[1], 'name')
      if (name !== null) authors.push(name)
    }
    const categories: string[] = []
    const catRe = /<category[^>]*term="([^"]+)"/g
    let cm: RegExpExecArray | null
    while ((cm = catRe.exec(block)) !== null) categories.push(cm[1])
    const primaryMatch = /<arxiv:primary_category[^>]*term="([^"]+)"/.exec(block)
    const published = tag(block, 'published') ?? ''
    papers.push({
      id,
      version,
      title: (tag(block, 'title') ?? '').replace(/\s+/g, ' '),
      abstract: (tag(block, 'summary') ?? '').replace(/\s+/g, ' '),
      authors,
      published,
      updated: tag(block, 'updated') ?? published,
      primaryCategory: primaryMatch === null ? (categories[0] ?? 'unknown') : primaryMatch[1],
      categories: [...new Set(categories)],
      journalRef: tag(block, 'arxiv:journal_ref') ?? undefined,
      doi: tag(block, 'arxiv:doi') ?? undefined,
      comments: tag(block, 'arxiv:comment') ?? undefined,
    })
  }
  return { papers, total }
}

export interface ArxivResult {
  papers: Paper[]
  total: number
  query: string
  requests: number
}

export async function searchArxiv(
  http: HttpClient,
  opts: ArxivQueryOptions,
  hooks: { onPage?: (papers: Paper[], page: number) => void } = {},
): Promise<ArxivResult> {
  const query = buildQuery(opts)
  const pageSize = Math.min(200, Math.max(25, opts.pageSize ?? 100))
  const papers: Paper[] = []
  const seen = new Set<string>()
  let total = 0
  let requests = 0
  for (let start = 0; start < opts.maxPapers; start += pageSize) {
    const params = new URLSearchParams({
      search_query: query,
      start: String(start),
      max_results: String(Math.min(pageSize, opts.maxPapers - start)),
      sortBy: opts.sortBy ?? 'relevance',
      sortOrder: 'descending',
    })
    const xml = await http.get(`${BASE}?${params.toString()}`)
    requests += 1
    const parsed = parseFeed(xml)
    total = Math.max(total, parsed.total)
    const fresh: Paper[] = []
    for (const paper of parsed.papers) {
      if (seen.has(paper.id)) continue
      seen.add(paper.id)
      papers.push(paper)
      fresh.push(paper)
    }
    if (fresh.length > 0) hooks.onPage?.(fresh, requests)
    if (parsed.papers.length === 0 || papers.length >= parsed.total) break
  }
  return { papers, total, query, requests }
}
