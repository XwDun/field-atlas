/**
 * arXiv HTML full-text ingestion.
 *
 * arXiv's LaTeXML HTML is the only machine-readable full text the service
 * exposes without a PDF parser. We fetch it through the same cached, rate-limited
 * HttpClient as the metadata, strip navigation/scripts/math duplicates, keep
 * section headings, and write both the cleaned text and an FTS5 copy into
 * atlas.db. Missing HTML is a first-class status, not a build failure: many older
 * papers never had an HTML rendering.
 */
import { appendFile, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { AtlasManifest, Paper, TreeNode } from './types.ts'
import { HttpClient, PermanentHttpError } from './http.ts'
import {
  openAtlasDb,
  readPaperTextStats,
  readPaperTextStatuses,
  writePaperText,
  type PaperTextRecord,
} from './db.ts'
import { readJson, sha1, writeJson } from './util.ts'

const USER_AGENT = 'dsh-field-atlas/0.9 (research tool; contact: local user)'

export type FullTextScope = 'representatives' | 'all'

export interface FullTextOptions {
  scope?: FullTextScope
  /** Maximum papers attempted in this run (default 1200). */
  limit?: number
  /** Re-fetch rows that already have status ok or missing. */
  refresh?: boolean
  /** Use cache/ only; no network. */
  offline?: boolean
  /** Start-to-start spacing for arxiv.org (default 3200 ms). */
  delayMs?: number
  /** HTML root; override for a mirror or a local test server. */
  baseUrl?: string
  signal?: AbortSignal
  onProgress?: (stage: string, detail: string) => void
}

export interface FullTextResult {
  root: string
  scope: FullTextScope
  corpus: number
  selected: number
  attempted: number
  skipped: number
  ok: number
  missing: number
  errors: number
  chars: number
  log: string
  summary: string
}

export interface CleanedSection {
  heading: string
  level: number
  chars: number
  text: string
}

export interface CleanedFullText {
  title: string
  abstract: string
  text: string
  sections: CleanedSection[]
}

const BLOCK_END = /<\/(?:p|div|section|article|h[1-6]|li|tr|figcaption|blockquote|pre|table|ul|ol|dl|dt|dd)>/gi

function decodeEntities(text: string): string {
  const named: Record<string, string> = {
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    apos: "'",
    nbsp: ' ',
    ndash: '–',
    mdash: '—',
    hellip: '…',
    laquo: '«',
    raquo: '»',
    lsquo: '‘',
    rsquo: '’',
    ldquo: '“',
    rdquo: '”',
    times: '×',
    minus: '−',
    plusmn: '±',
    deg: '°',
  }
  return text
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex: string) => {
      const code = Number.parseInt(hex, 16)
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ' '
    })
    .replace(/&#(\d+);/g, (_m, dec: string) => {
      const code = Number.parseInt(dec, 10)
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ' '
    })
    .replace(/&([a-zA-Z]+);/g, (m, name: string) => named[name.toLowerCase()] ?? m)
}

function replaceMath(fragment: string): string {
  return fragment.replace(/<math\b([^>]*)>([\s\S]*?)<\/math>/gi, (_m, attrs: string, body: string) => {
    const alt =
      /\balttext\s*=\s*"([^"]*)"/i.exec(attrs)?.[1] ??
      /\balttext\s*=\s*'([^']*)'/i.exec(attrs)?.[1]
    if (alt !== undefined && alt.trim().length > 0) return ` ${decodeEntities(alt)} `
    const annotation = /<annotation[^>]*>([\s\S]*?)<\/annotation>/i.exec(body)?.[1]
    return annotation !== undefined && annotation.trim().length > 0 ? ` ${decodeEntities(annotation)} ` : ' '
  })
}

function cleanFragment(fragment: string): string {
  let text = replaceMath(fragment)
  text = text.replace(/<(script|style|noscript|svg|iframe|form|button)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
  text = text.replace(/<br\s*\/?>/gi, '\n')
  text = text.replace(BLOCK_END, '\n\n')
  text = text.replace(/<li\b[^>]*>/gi, '\n- ')
  text = text.replace(/<\/(?:td|th)>/gi, '\t')
  text = text.replace(/<[^>]+>/g, ' ')
  text = decodeEntities(text)
    .replace(/\u00ad/g, '')
    .replace(/\u200b/g, '')
    .replace(/\r/g, '')
  const lines = text
    .split('\n')
    .map((line) => line.replace(/[ \t\u00a0]+/g, ' ').trim())
    .filter((line) => !/^(report (?:an )?issue|report github issue|back to arxiv|change to browse by|bibliographic explorer|code, data, and media|about arxiv|help|contact)$/i.test(line))
  const out: string[] = []
  for (const line of lines) {
    if (line.length === 0) {
      if (out.length > 0 && out[out.length - 1] !== '') out.push('')
    } else out.push(line)
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim()
}

function firstMatch(html: string, re: RegExp): string {
  const match = re.exec(html)
  return match === null ? '' : match[1]
}

function articleSlice(html: string): string {
  const article = /<article\b[^>]*>/i.exec(html)
  if (article !== null) {
    const end = html.lastIndexOf('</article>')
    if (end > article.index) return html.slice(article.index, end + '</article>'.length)
  }
  const page = /<div\b[^>]*class="[^"]*ltx_page_content[^"]*"[^>]*>/i.exec(html)
  if (page !== null) {
    const end = html.lastIndexOf('</div>')
    if (end > page.index) return html.slice(page.index, end + 6)
  }
  return html
}

function extractSections(article: string, title: string): CleanedSection[] {
  // Keep structural headings, not abstract/acknowledgements/bibliography titles:
  // an abstract heading immediately followed by the bibliography would otherwise
  // swallow the whole main body into one 20k-character "Abstract" section.
  const heading = /<h([2-6])\b[^>]*class="[^"]*(?:ltx_title_section|ltx_title_subsection|ltx_title_subsubsection)[^"]*"[^>]*>([\s\S]*?)<\/h\1>/gi
  const matches = [...article.matchAll(heading)]
  const sections: CleanedSection[] = []
  for (let i = 0; i < matches.length; i += 1) {
    const match = matches[i]
    const headingText = cleanFragment(match[2]).replace(/\s+/g, ' ').trim()
    if (headingText.length === 0 || headingText === title) continue
    const start = (match.index ?? 0) + match[0].length
    const end = matches[i + 1]?.index ?? article.length
    const text = cleanFragment(article.slice(start, end))
    if (text.length < 20) continue
    sections.push({
      heading: headingText,
      level: Number.parseInt(match[1], 10),
      chars: text.length,
      text,
    })
  }
  return sections
}

/** Clean one arXiv HTML document; null means arXiv served no article body. */
export function cleanArxivHtml(html: string, paper: Pick<Paper, 'id' | 'title'>): CleanedFullText | null {
  if (/no html (?:is )?available|does not have an html version|html is not available/i.test(html)) return null
  const article = articleSlice(html)
  if (!/<(?:article|div)\b[^>]*class="[^"]*ltx_/i.test(article) && !/ltx_document|ltx_page_content/i.test(html)) return null
  const title =
    cleanFragment(firstMatch(article, /<h1\b[^>]*class="[^"]*ltx_title_document[^"]*"[^>]*>([\s\S]*?)<\/h1>/i)) ||
    cleanFragment(firstMatch(html, /<title\b[^>]*>([\s\S]*?)<\/title>/i)) ||
    paper.title
  const abstract = cleanFragment(firstMatch(article, /<div\b[^>]*class="[^"]*ltx_abstract[^"]*"[^>]*>([\s\S]*?)<\/div>/i))
  const text = cleanFragment(article)
  if (text.length < 300) return null
  const sections = extractSections(article, title)
  return {
    title: title.replace(/\s+/g, ' ').trim() || paper.title,
    abstract,
    text,
    sections,
  }
}

function htmlUrls(paper: Paper, baseUrl: string): string[] {
  const base = `${baseUrl.replace(/\/+$/, '')}/${paper.id}`
  return paper.version.length > 0 ? [`${base}v${paper.version}`, base] : [base]
}

function httpStatusOf(error: unknown): number | undefined {
  return error instanceof PermanentHttpError ? error.status : undefined
}

async function fetchOne(http: HttpClient, paper: Paper, baseUrl: string): Promise<PaperTextRecord> {
  const urls = htmlUrls(paper, baseUrl)
  let lastError: unknown
  let lastUrl = urls[0]
  for (const url of urls) {
    lastUrl = url
    try {
      const html = await http.get(url)
      const cleaned = cleanArxivHtml(html, paper)
      if (cleaned === null) {
        return {
          paperId: paper.id,
          title: paper.title,
          status: 'missing',
          sourceUrl: url,
          version: paper.version,
          httpStatus: 200,
          chars: 0,
          sections: 0,
          htmlSha1: sha1(html),
          fetchedAt: new Date().toISOString(),
          error: 'arXiv HTML page has no article body',
        }
      }
      return {
        paperId: paper.id,
        title: cleaned.title,
        status: 'ok',
        sourceUrl: url,
        version: paper.version,
        httpStatus: 200,
        chars: cleaned.text.length,
        sections: cleaned.sections.length,
        htmlSha1: sha1(html),
        textSha1: sha1(cleaned.text),
        cleanedText: cleaned.text,
        sectionsJson: JSON.stringify(cleaned.sections),
        fetchedAt: new Date().toISOString(),
      }
    } catch (error) {
      lastError = error
      if (error instanceof PermanentHttpError && error.status === 404) continue
      break
    }
  }
  const status = httpStatusOf(lastError)
  return {
    paperId: paper.id,
    title: paper.title,
    status: status === 404 || status === 406 || status === 410 ? 'missing' : 'error',
    sourceUrl: lastUrl,
    version: paper.version,
    httpStatus: status,
    chars: 0,
    sections: 0,
    fetchedAt: new Date().toISOString(),
    error: lastError instanceof Error ? lastError.message : String(lastError ?? 'unknown error'),
  }
}

function selectPapers(manifest: AtlasManifest, tree: TreeNode[], papers: Paper[], scope: FullTextScope, limit: number): Paper[] {
  const byId = new Map(papers.map((paper) => [paper.id, paper]))
  let ids: string[]
  if (scope === 'representatives') {
    const seen = new Set<string>()
    ids = []
    for (const node of tree) {
      for (const id of node.representatives) {
        if (!seen.has(id) && byId.has(id)) {
          seen.add(id)
          ids.push(id)
        }
      }
    }
    // A tiny atlas may have no representative ids; fall back to one paper per leaf.
    if (ids.length === 0) {
      for (const node of tree) {
        if (node.depth > 0 && node.children.length === 0 && node.papers.length > 0) ids.push(node.papers[0])
      }
    }
  } else {
    ids = papers.map((paper) => paper.id)
  }
  return ids.slice(0, limit).map((id) => byId.get(id)).filter((paper): paper is Paper => paper !== undefined)
}

/**
 * Fetch and clean arXiv HTML for the selected corpus papers, writing each result
 * to atlas.db as it completes. Already-ok papers are skipped unless refresh;
 * missing HTML is also skipped on resume because arXiv rarely adds it later.
 */
export async function fetchAtlasFullText(root: string, opts: FullTextOptions = {}): Promise<FullTextResult> {
  const manifest = await readJson<AtlasManifest>(join(root, 'atlas.json'))
  const tree = await readJson<TreeNode[]>(join(root, 'tree.json'))
  const corpusText = await readFile(join(root, 'corpus.jsonl'), 'utf8')
  const papers = corpusText
    .split('\n')
    .filter((line) => line.trim().length > 0)
    .map((line) => JSON.parse(line) as Paper)
  const scope = opts.scope ?? 'representatives'
  const limit = Math.min(1200, Math.max(1, Math.round(opts.limit ?? 1200)))
  const selected = selectPapers(manifest, tree, papers, scope, limit)
  if (selected.length === 0) throw new Error('no papers selected for full-text ingestion')

  const db = openAtlasDb(root)
  const logPath = join(root, 'fulltext.jsonl')
  const baseUrl = opts.baseUrl ?? 'https://arxiv.org/html'
  const host = new URL(baseUrl).host
  const delays: Record<string, number> = { 'arxiv.org': opts.delayMs ?? 3200 }
  if (host !== 'arxiv.org') delays[host] = opts.delayMs ?? 0
  await appendFile(
    logPath,
    JSON.stringify({ event: 'run-start', scope, selected: selected.length, refresh: opts.refresh === true, at: new Date().toISOString() }) + '\n',
    'utf8',
  )
  const http = new HttpClient({
    cacheDir: join(root, 'cache'),
    offline: opts.offline === true,
    userAgent: USER_AGENT,
    signal: opts.signal,
    maxInFlight: 1,
    delays,
  })

  let attempted = 0
  let skipped = 0
  let ok = 0
  let missing = 0
  let errors = 0
  let chars = 0
  try {
    const existing = readPaperTextStatuses(db)
    for (const [index, paper] of selected.entries()) {
      opts.signal?.throwIfAborted()
      const previous = existing.get(paper.id)
      if (!opts.refresh && (previous?.status === 'ok' || previous?.status === 'missing')) {
        skipped += 1
        continue
      }
      opts.onProgress?.('fulltext', `正在抓取正文：${index + 1}/${selected.length}（${paper.id}）`)
      const record = await fetchOne(http, paper, baseUrl)
      writePaperText(db, record)
      attempted += 1
      if (record.status === 'ok') {
        ok += 1
        chars += record.chars
      } else if (record.status === 'missing') {
        missing += 1
      } else {
        errors += 1
      }
      await appendFile(
        logPath,
        JSON.stringify({
          paperId: record.paperId,
          status: record.status,
          sourceUrl: record.sourceUrl,
          httpStatus: record.httpStatus,
          chars: record.chars,
          sections: record.sections,
          error: record.error,
          fetchedAt: record.fetchedAt,
        }) + '\n',
        'utf8',
      )
    }
  } finally {
    db.close()
  }

  const summaryDb = openAtlasDb(root)
  const stats = readPaperTextStats(summaryDb)
  summaryDb.close()
  await appendFile(
    logPath,
    JSON.stringify({
      event: 'run-end',
      attempted,
      skipped,
      ok: stats.ok,
      missing: stats.missing,
      errors: stats.errors,
      chars: stats.chars,
      at: new Date().toISOString(),
    }) + '\n',
    'utf8',
  )
  manifest.fullText = {
    scope,
    attempted,
    ok: stats.ok,
    missing: stats.missing,
    errors: stats.errors,
    chars: stats.chars,
    updatedAt: new Date().toISOString(),
  }
  manifest.files.fulltextLog = 'fulltext.jsonl'
  await writeJson(join(root, 'atlas.json'), manifest)

  const summary = [
    `full text: ${stats.ok}/${papers.length} papers with cleaned HTML text (${stats.chars} chars)`,
    `this run: ${attempted} attempted, ${skipped} skipped, ${missing} missing HTML, ${errors} errors`,
    `database: ${join(root, 'atlas.db')} (paper_texts, paper_texts_fts)`,
    `log: ${logPath}`,
  ].join('\n')
  return {
    root,
    scope,
    corpus: papers.length,
    selected: selected.length,
    attempted,
    skipped,
    ok,
    missing,
    errors,
    chars,
    log: logPath,
    summary,
  }
}
