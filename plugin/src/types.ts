/** Data model shared by retrieval, clustering, wiki rendering and verification. */

export interface Paper {
  id: string
  version: string
  title: string
  abstract: string
  authors: string[]
  published: string
  updated: string
  primaryCategory: string
  categories: string[]
  journalRef?: string
  doi?: string
  comments?: string
  inspire?: InspireRecord
}

export interface InspireRecord {
  recid: number
  citationCount: number
  /** Number of parsed references in INSPIRE; 0 when the record has none. */
  referenceCount: number
  /** INSPIRE record ids cited by this paper that also belong to the corpus. */
  cites: string[]
  /** INSPIRE record ids of corpus papers that cite this paper. */
  citedBy: string[]
}

export interface QuerySpec {
  field: string
  concepts: string[]
  categories: string[]
  from: string
  to: string
  maxPapers: number
}

export interface CorpusMeta {
  field: string
  query: string
  concepts: string[]
  categories: string[]
  from: string
  to: string
  requestedMax: number
  retrieved: number
  arxivTotal: number
  inspireMatched: number
  citationEdges: number
  fetchedAt: string
  offline: boolean
  requests: { arxiv: number; inspire: number }
}

export interface YearBucket {
  year: number
  count: number
}

export interface NodeStats {
  size: number
  share: number
  years: YearBucket[]
  growth: number
  meanAge: number
  meanCitations: number
  /** Median INSPIRE citation count; robust to one highly-cited review. */
  citationMedian: number
  meanInternalCitations: number
  silhouette: number
  cohesion: number
}

export interface TreeNode {
  id: string
  parent: string | null
  depth: number
  name: string
  keywords: string[]
  /** c-TF-IDF score of each keyword, aligned with `keywords`. */
  keywordScores: number[]
  summary: string
  papers: string[]
  children: string[]
  representatives: string[]
  risingTerms: { term: string; score: number; recent: number; earlier: number }[]
  stats: NodeStats
  /** Labels supplied by an LLM through field_atlas_label. */
  label?: { name: string; summary: string; note?: string }
}

export interface CitationEdge {
  from: string
  to: string
}

export interface GapSignal {
  kind: 'boundary' | 'rising' | 'isolated'
  a: string
  b?: string
  score: number
  detail: string
}

export interface AtlasManifest {
  schema: 'field-atlas/1'
  field: string
  slug: string
  root: string
  createdAt: string
  corpus: CorpusMeta
  tree: {
    rootId: string
    nodes: number
    leaves: number
    maxDepth: number
    topK: number
    seed: number
  }
  analysis: {
    citationEdges: number
    crossClusterEdges: number
    /** Fraction of the corpus with an INSPIRE record; the citation layer is
     *  only used for boundary signals when this is high enough. */
    citationCoverage: number
    citationLayer: 'inspire' | 'unavailable'
    gaps: GapSignal[]
  }
  labels: { applied: number; total: number; updatedAt?: string }
  /** Optional full-text ingestion summary written by field_atlas_fulltext. */
  fullText?: {
    scope: 'representatives' | 'all'
    attempted: number
    ok: number
    missing: number
    errors: number
    chars: number
    updatedAt: string
  }
  files: Record<string, string>
  /** Stage wall times in ms plus HTTP counters; written at the end of a build. */
  timings?: Record<string, number>
}
