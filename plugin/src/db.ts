/**
 * Local SQLite mirror of an atlas, built with the Node built-in `node:sqlite`
 * driver so the plugin keeps its zero-dependency property.
 *
 * The database is a *derived* artifact: every build rewrites it from tree.json +
 * corpus.jsonl, so schema upgrades and rebuilds never require migrations. Two
 * tables hold data that does not come from the corpus — `directions` (LLM-written
 * open problems, angles and cross-domain links) and `meta` — and those are
 * preserved across a rebuild when their node ids still exist.
 */
import { DatabaseSync } from 'node:sqlite'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { AtlasManifest, Paper, TreeNode } from './types.ts'

export const DB_FILE = 'atlas.db'

export interface DirectionCross {
  /** Field or discipline this direction connects to, e.g. "quantum metrology". */
  domain: string
  /** What the bridge is, one sentence. */
  bridge: string
  /** Node ids in this atlas that carry the evidence, when there are any. */
  nodeIds?: string[]
  /** arXiv ids that show the bridge in practice. */
  papers?: string[]
}

export interface DirectionEntry {
  nodeId: string
  /** Concrete, checkable open questions; each should name what would settle it. */
  openProblems?: string[]
  /** Free-form reflection: tensions, what is over/under-explored, what a newcomer should know. */
  angles?: string
  crossDomain?: DirectionCross[]
  /** How sure the writer is about these statements: "grounded" | "tentative". */
  confidence?: string
}

export interface QueryResult {
  columns: string[]
  rows: Record<string, unknown>[]
  truncated: boolean
}

export function dbPath(root: string): string {
  return join(root, DB_FILE)
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT
);
CREATE TABLE IF NOT EXISTS runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  field TEXT,
  slug TEXT,
  from_date TEXT,
  to_date TEXT,
  max_papers INTEGER,
  papers INTEGER,
  nodes INTEGER,
  leaves INTEGER,
  inspire_matched INTEGER,
  citation_edges INTEGER,
  seed INTEGER,
  created_at TEXT,
  timings_json TEXT
);
CREATE TABLE IF NOT EXISTS nodes (
  id TEXT PRIMARY KEY,
  parent_id TEXT,
  depth INTEGER,
  name TEXT,
  auto_name TEXT,
  size INTEGER,
  growth REAL,
  citation_median REAL,
  keywords_json TEXT,
  rising_json TEXT,
  summary TEXT,
  note TEXT
);
CREATE TABLE IF NOT EXISTS papers (
  id TEXT PRIMARY KEY,
  title TEXT,
  year INTEGER,
  published TEXT,
  primary_category TEXT,
  authors_json TEXT,
  doi TEXT,
  journal_ref TEXT,
  inspire_recid INTEGER,
  citation_count INTEGER,
  leaf_id TEXT,
  path TEXT
);
CREATE TABLE IF NOT EXISTS citations (
  src TEXT NOT NULL,
  dst TEXT NOT NULL,
  PRIMARY KEY (src, dst)
);
CREATE TABLE IF NOT EXISTS signals (
  kind TEXT NOT NULL,
  a TEXT NOT NULL,
  b TEXT,
  score REAL,
  detail TEXT
);
CREATE TABLE IF NOT EXISTS directions (
  node_id TEXT PRIMARY KEY,
  open_problems_json TEXT,
  angles TEXT,
  cross_domain_json TEXT,
  confidence TEXT,
  updated_at TEXT
);
CREATE VIRTUAL TABLE IF NOT EXISTS papers_fts USING fts5(id UNINDEXED, title, abstract);
CREATE TABLE IF NOT EXISTS paper_texts (
  paper_id TEXT PRIMARY KEY,
  title TEXT,
  status TEXT NOT NULL,
  source_url TEXT,
  version TEXT,
  http_status INTEGER,
  chars INTEGER,
  sections INTEGER,
  html_sha1 TEXT,
  text_sha1 TEXT,
  cleaned_text TEXT,
  sections_json TEXT,
  fetched_at TEXT,
  error TEXT
);
CREATE VIRTUAL TABLE IF NOT EXISTS paper_texts_fts USING fts5(paper_id UNINDEXED, title, body);
CREATE INDEX IF NOT EXISTS papers_leaf ON papers(leaf_id);
CREATE INDEX IF NOT EXISTS papers_year ON papers(year);
CREATE INDEX IF NOT EXISTS paper_texts_status ON paper_texts(status);
CREATE INDEX IF NOT EXISTS nodes_parent ON nodes(parent_id);
`

export function openAtlasDb(root: string): DatabaseSync {
  const db = new DatabaseSync(dbPath(root))
  db.exec('PRAGMA journal_mode = WAL;')
  db.exec(SCHEMA)
  return db
}

export interface SyncResult {
  papers: number
  nodes: number
  edges: number
  directionsKept: number
}

/** Rewrite the corpus-derived tables. Directions written for surviving node ids are kept. */
export function syncAtlas(db: DatabaseSync, manifest: AtlasManifest, tree: TreeNode[], papers: Paper[]): SyncResult {
  const byId = new Map(tree.map((n) => [n.id, n]))
  // Membership lives on the nodes, not on the papers: build the paper -> leaf map
  // from the leaves so `papers.leaf_id` is the subdivision a paper actually sits in.
  const leafOfPaper = new Map<string, string>()
  for (const node of tree) {
    if (node.children.length > 0) continue
    for (const paperId of node.papers) leafOfPaper.set(paperId, node.id)
  }
  const pathOfLeaf = (leafId: string): string => {
    const parts: string[] = []
    let cursor: TreeNode | undefined = byId.get(leafId)
    while (cursor !== undefined) {
      parts.unshift(cursor.id)
      cursor = cursor.parent === null ? undefined : byId.get(cursor.parent)
    }
    return parts.join('/')
  }

  const saved = (db.prepare('SELECT node_id, open_problems_json, angles, cross_domain_json, confidence, updated_at FROM directions').all() as {
    node_id: string
    open_problems_json: string | null
    angles: string | null
    cross_domain_json: string | null
    confidence: string | null
    updated_at: string | null
  }[]).filter((row) => byId.has(row.node_id))

  db.exec('BEGIN')
  try {
    db.exec('DELETE FROM nodes; DELETE FROM papers; DELETE FROM citations; DELETE FROM signals; DELETE FROM papers_fts; DELETE FROM directions;')

    const insertNode = db.prepare(
      `INSERT INTO nodes (id, parent_id, depth, name, auto_name, size, growth, citation_median, keywords_json, rising_json, summary, note)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    for (const node of tree) {
      insertNode.run(
        node.id,
        node.parent,
        node.depth,
        node.label?.name ?? node.name,
        node.name,
        node.stats.size,
        node.stats.growth,
        node.stats.citationMedian,
        JSON.stringify(node.keywords),
        JSON.stringify(node.risingTerms.map((t) => t.term)),
        node.label?.summary ?? null,
        node.label?.note ?? null,
      )
    }

    const insertPaper = db.prepare(
      `INSERT INTO papers (id, title, year, published, primary_category, authors_json, doi, journal_ref, inspire_recid, citation_count, leaf_id, path)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    const insertFts = db.prepare('INSERT INTO papers_fts (id, title, abstract) VALUES (?, ?, ?)')
    for (const paper of papers) {
      const leaf = leafOfPaper.get(paper.id) ?? null
      const path = leaf === null ? null : pathOfLeaf(leaf)
      insertPaper.run(
        paper.id,
        paper.title,
        Number.parseInt(paper.published.slice(0, 4), 10) || null,
        paper.published,
        paper.primaryCategory,
        JSON.stringify(paper.authors),
        paper.doi ?? null,
        paper.journalRef ?? null,
        paper.inspire?.recid ?? null,
        paper.inspire?.citationCount ?? null,
        leaf,
        path,
      )
      insertFts.run(paper.id, paper.title, paper.abstract)
    }

    // Full texts are expensive to fetch and survive a rebuild for papers that
    // are still in the corpus; stale paper ids are removed with their FTS rows.
    db.exec('DELETE FROM paper_texts WHERE paper_id NOT IN (SELECT id FROM papers)')
    db.exec('DELETE FROM paper_texts_fts WHERE paper_id NOT IN (SELECT id FROM papers)')

    const insertEdge = db.prepare('INSERT OR IGNORE INTO citations (src, dst) VALUES (?, ?)')
    const seen = new Set<string>()
    let edges = 0
    for (const paper of papers) {
      for (const target of paper.inspire?.cites ?? []) {
        const key = `${paper.id}>${target}`
        if (seen.has(key)) continue
        seen.add(key)
        insertEdge.run(paper.id, target)
        edges += 1
      }
    }

    const insertSignal = db.prepare('INSERT INTO signals (kind, a, b, score, detail) VALUES (?, ?, ?, ?, ?)')
    for (const gap of manifest.analysis.gaps) {
      insertSignal.run(gap.kind, gap.a, gap.b ?? null, gap.score, gap.detail)
    }

    // Restore the LLM-written directions that still point at an existing node.
    const restore = db.prepare(
      'INSERT INTO directions (node_id, open_problems_json, angles, cross_domain_json, confidence, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
    )
    for (const row of saved) {
      restore.run(row.node_id, row.open_problems_json, row.angles, row.cross_domain_json, row.confidence, row.updated_at)
    }

    const upsertMeta = db.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    upsertMeta.run('schema', 'field-atlas/db/1')
    upsertMeta.run('field', manifest.field)
    upsertMeta.run('slug', manifest.slug)
    upsertMeta.run('generated_at', new Date().toISOString())

    db.prepare(
      `INSERT INTO runs (field, slug, from_date, to_date, max_papers, papers, nodes, leaves, inspire_matched, citation_edges, seed, created_at, timings_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      manifest.field,
      manifest.slug,
      manifest.corpus.from,
      manifest.corpus.to,
      manifest.corpus.requestedMax,
      manifest.corpus.retrieved,
      manifest.tree.nodes,
      manifest.tree.leaves,
      manifest.corpus.inspireMatched,
      manifest.corpus.citationEdges,
      manifest.tree.seed,
      manifest.createdAt,
      JSON.stringify(manifest.timings ?? {}),
    )

    db.exec('COMMIT')
    return { papers: papers.length, nodes: tree.length, edges, directionsKept: saved.length }
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

export interface PaperTextRecord {
  paperId: string
  title: string
  status: 'ok' | 'missing' | 'error'
  sourceUrl: string
  version?: string
  httpStatus?: number
  chars: number
  sections: number
  htmlSha1?: string
  textSha1?: string
  cleanedText?: string
  sectionsJson?: string
  fetchedAt: string
  error?: string
}

/**
 * Upsert one cleaned full text and its FTS copy in a single transaction. Rows
 * with status missing/error keep the failure reason so a resume does not hammer
 * arXiv for the same unavailable HTML.
 */
export function writePaperText(db: DatabaseSync, record: PaperTextRecord): void {
  db.exec('BEGIN')
  try {
    db.prepare(
      `INSERT INTO paper_texts
        (paper_id, title, status, source_url, version, http_status, chars, sections, html_sha1, text_sha1, cleaned_text, sections_json, fetched_at, error)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(paper_id) DO UPDATE SET
         title = excluded.title,
         status = excluded.status,
         source_url = excluded.source_url,
         version = excluded.version,
         http_status = excluded.http_status,
         chars = excluded.chars,
         sections = excluded.sections,
         html_sha1 = excluded.html_sha1,
         text_sha1 = excluded.text_sha1,
         cleaned_text = excluded.cleaned_text,
         sections_json = excluded.sections_json,
         fetched_at = excluded.fetched_at,
         error = excluded.error`,
    ).run(
      record.paperId,
      record.title,
      record.status,
      record.sourceUrl,
      record.version ?? null,
      record.httpStatus ?? null,
      record.chars,
      record.sections,
      record.htmlSha1 ?? null,
      record.textSha1 ?? null,
      record.cleanedText ?? null,
      record.sectionsJson ?? null,
      record.fetchedAt,
      record.error ?? null,
    )
    db.prepare('DELETE FROM paper_texts_fts WHERE paper_id = ?').run(record.paperId)
    if (record.status === 'ok' && record.cleanedText !== undefined) {
      db.prepare('INSERT INTO paper_texts_fts (paper_id, title, body) VALUES (?, ?, ?)').run(
        record.paperId,
        record.title,
        record.cleanedText,
      )
    }
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

export interface PaperTextStatus {
  paperId: string
  status: 'ok' | 'missing' | 'error'
  chars: number
}

export function readPaperTextStatuses(db: DatabaseSync): Map<string, PaperTextStatus> {
  const rows = db.prepare('SELECT paper_id, status, chars FROM paper_texts').all() as {
    paper_id: string
    status: 'ok' | 'missing' | 'error'
    chars: number
  }[]
  return new Map(rows.map((row) => [row.paper_id, { paperId: row.paper_id, status: row.status, chars: row.chars }]))
}

export interface PaperTextStats {
  total: number
  ok: number
  missing: number
  errors: number
  chars: number
}

export function readPaperTextStats(db: DatabaseSync): PaperTextStats {
  const row = db.prepare(
    `SELECT count(*) total,
            sum(CASE WHEN status = 'ok' THEN 1 ELSE 0 END) ok,
            sum(CASE WHEN status = 'missing' THEN 1 ELSE 0 END) missing,
            sum(CASE WHEN status = 'error' THEN 1 ELSE 0 END) errors,
            sum(CASE WHEN status = 'ok' THEN chars ELSE 0 END) chars
     FROM paper_texts`,
  ).get() as { total: number; ok: number | null; missing: number | null; errors: number | null; chars: number | null }
  return {
    total: row.total,
    ok: row.ok ?? 0,
    missing: row.missing ?? 0,
    errors: row.errors ?? 0,
    chars: row.chars ?? 0,
  }
}

/** Write LLM analysis for one or more nodes; returns the number of rows written. */
export function writeDirections(db: DatabaseSync, entries: DirectionEntry[]): number {
  const now = new Date().toISOString()
  const stmt = db.prepare(
    `INSERT INTO directions (node_id, open_problems_json, angles, cross_domain_json, confidence, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(node_id) DO UPDATE SET
       open_problems_json = excluded.open_problems_json,
       angles = excluded.angles,
       cross_domain_json = excluded.cross_domain_json,
       confidence = excluded.confidence,
       updated_at = excluded.updated_at`,
  )
  let written = 0
  db.exec('BEGIN')
  try {
    for (const entry of entries) {
      stmt.run(
        entry.nodeId,
        JSON.stringify(entry.openProblems ?? []),
        entry.angles ?? null,
        JSON.stringify(entry.crossDomain ?? []),
        entry.confidence ?? null,
        now,
      )
      written += 1
    }
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
  return written
}

export function readDirections(db: DatabaseSync): Map<string, DirectionEntry> {
  const rows = db.prepare('SELECT node_id, open_problems_json, angles, cross_domain_json, confidence FROM directions').all() as {
    node_id: string
    open_problems_json: string | null
    angles: string | null
    cross_domain_json: string | null
    confidence: string | null
  }[]
  const out = new Map<string, DirectionEntry>()
  for (const row of rows) {
    out.set(row.node_id, {
      nodeId: row.node_id,
      openProblems: parseJson<string[]>(row.open_problems_json, []),
      angles: row.angles ?? undefined,
      crossDomain: parseJson<DirectionCross[]>(row.cross_domain_json, []),
      confidence: row.confidence ?? undefined,
    })
  }
  return out
}

/** Remove analysis rows that were explicitly cleared by the caller. */
export function deleteDirections(db: DatabaseSync, nodeIds: string[]): number {
  if (nodeIds.length === 0) return 0
  const stmt = db.prepare('DELETE FROM directions WHERE node_id = ?')
  let removed = 0
  db.exec('BEGIN')
  try {
    for (const nodeId of nodeIds) {
      const before = db.prepare('SELECT count(*) c FROM directions WHERE node_id = ?').get(nodeId) as { c: number }
      stmt.run(nodeId)
      removed += before.c
    }
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
  return removed
}

function parseJson<T>(text: string | null, fallback: T): T {
  if (text === null) return fallback
  try {
    return JSON.parse(text) as T
  } catch {
    return fallback
  }
}

const FORBIDDEN = /\b(insert|update|delete|drop|alter|create|replace|attach|detach|pragma|vacuum|reindex|begin|commit|rollback)\b/i

/** Run a read-only query. Only SELECT/WITH/EXPLAIN are accepted. */
export function queryAtlas(db: DatabaseSync, sql: string, limit = 100): QueryResult {
  const trimmed = sql.trim().replace(/;\s*$/, '')
  if (trimmed.length === 0) throw new Error('sql is empty')
  if (!/^(select|with|explain)\b/i.test(trimmed)) throw new Error('only SELECT / WITH / EXPLAIN queries are allowed')
  if (FORBIDDEN.test(trimmed)) throw new Error('query contains a statement that could modify the database')
  const capped = Math.min(1000, Math.max(1, Math.round(limit)))
  // A user-supplied trailing LIMIT is part of the query. Wrapping it keeps that
  // limit authoritative while still enforcing the console's hard cap.
  const hasTrailingLimit = /\blimit\s+\d+(?:\s*,\s*\d+)?(?:\s+offset\s+\d+)?\s*$/i.test(trimmed)
  const statement = hasTrailingLimit && !/^explain\b/i.test(trimmed)
    ? `SELECT * FROM (${trimmed}) LIMIT ${capped}`
    : `${trimmed} LIMIT ${capped}`
  const rows = db.prepare(statement).all() as Record<string, unknown>[]
  const columns = rows.length > 0 ? Object.keys(rows[0]) : []
  return { columns, rows, truncated: rows.length >= capped }
}

export function dbExists(root: string): boolean {
  return existsSync(dbPath(root))
}

/** Directions map for a root, without keeping the database open. */
export function readAtlasDirections(root: string): Map<string, DirectionEntry> {
  if (!existsSync(dbPath(root))) return new Map()
  const db = new DatabaseSync(dbPath(root))
  try {
    return readDirections(db)
  } finally {
    db.close()
  }
}

/** Run a read-only query against an atlas database and format the result as a text table. */
export function queryAtlasText(root: string, sql: string, limit = 100): string {
  const db = new DatabaseSync(dbPath(root))
  try {
    const result = queryAtlas(db, sql, limit)
    if (result.rows.length === 0) return '（0 行）'
    const widths = result.columns.map((col) =>
      Math.max(col.length, ...result.rows.map((row) => String(row[col] ?? '').length)),
    )
    const header = result.columns.map((col, i) => col.padEnd(widths[i])).join('  ')
    const rule = widths.map((w) => '-'.repeat(w)).join('  ')
    const body = result.rows.map((row) => result.columns.map((col, i) => String(row[col] ?? '').padEnd(widths[i])).join('  '))
    return [header, rule, ...body, result.truncated ? `… 结果已截断到 ${limit} 行` : ''].filter((l) => l.length > 0).join('\n')
  } finally {
    db.close()
  }
}
