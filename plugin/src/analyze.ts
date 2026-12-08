/**
 * Structural analysis of a clustered corpus: node keywords, representative
 * papers, temporal growth, rising vocabulary, citation coupling and gaps.
 * Everything here is computed from the retrieved corpus; nothing is inferred
 * from outside knowledge.
 */
import type { Paper, TreeNode, YearBucket, GapSignal, CitationEdge } from './types.ts'
import type { SparseVector } from './text.ts'
import { cTfidf, centroid, dot, tokenize } from './text.ts'
import type { ClusterNodeDraft } from './cluster.ts'
import { mean, median, round, yearOf } from './util.ts'

export interface AnalyzeInput {
  papers: Paper[]
  vectors: SparseVector[]
  nodes: ClusterNodeDraft[]
  fromYear: number
  toYear: number
  field: string
}

export interface AnalyzeOutput {
  tree: TreeNode[]
  gaps: GapSignal[]
  edges: CitationEdge[]
  crossClusterEdges: number
  leaves: string[]
  citationCoverage: number
  citationLayer: 'inspire' | 'unavailable'
}

function yearBuckets(papers: Paper[], from: number, to: number): YearBucket[] {
  const counts = new Map<number, number>()
  for (let y = from; y <= to; y += 1) counts.set(y, 0)
  for (const p of papers) {
    const y = yearOf(p.published)
    if (counts.has(y)) counts.set(y, (counts.get(y) ?? 0) + 1)
  }
  return [...counts.entries()].map(([year, count]) => ({ year, count }))
}

/** Annualised growth: recent two-year rate over the window's average rate, minus 1. */
function growthOf(papers: Paper[], from: number, to: number): number {
  const span = Math.max(1, to - from + 1)
  const recent = papers.filter((p) => yearOf(p.published) >= to - 1).length
  const recentSpan = Math.min(2, span)
  const baseline = papers.length / span
  if (baseline <= 0) return 0
  return round(recent / recentSpan / baseline - 1, 3)
}

function cohesionOf(indices: number[], vectors: SparseVector[], centre: SparseVector): number {
  if (indices.length === 0) return 0
  let sum = 0
  for (const i of indices) sum += dot(vectors[i], centre)
  return round(sum / indices.length, 3)
}

function risingTerms(
  members: Paper[],
  tokensById: Map<string, string[]>,
  toYear: number,
): { term: string; score: number; recent: number; earlier: number }[] {
  const recentCut = toYear - 1
  const recent = new Map<string, number>()
  const earlier = new Map<string, number>()
  let recentDocs = 0
  let earlierDocs = 0
  for (const p of members) {
    const toks = tokensById.get(p.id) ?? []
    const isRecent = yearOf(p.published) >= recentCut
    const target = isRecent ? recent : earlier
    if (isRecent) recentDocs += 1
    else earlierDocs += 1
    for (const t of new Set(toks)) target.set(t, (target.get(t) ?? 0) + 1)
  }
  if (recentDocs < 3 || earlierDocs < 3) return []
  const out: { term: string; score: number; recent: number; earlier: number }[] = []
  for (const [term, r] of recent) {
    if (r < 3) continue
    const e = earlier.get(term) ?? 0
    const shareR = r / recentDocs
    const shareE = e / earlierDocs
    const score = shareR - shareE
    if (score > 0.04) out.push({ term, score: round(score, 3), recent: r, earlier: e })
  }
  out.sort((a, b) => b.score - a.score || (a.term < b.term ? -1 : 1))
  return out.slice(0, 6)
}

function pickRepresentatives(indices: number[], vectors: SparseVector[], centre: SparseVector, papers: Paper[]): string[] {
  const scored = indices
    .map((i) => ({ i, sim: dot(vectors[i], centre), id: papers[i].id }))
    .sort((a, b) => b.sim - a.sim || (a.id < b.id ? -1 : 1))
  const picked: string[] = []
  const chosen: number[] = []
  for (const cand of scored) {
    if (picked.length >= 3) break
    // Keep the representatives from collapsing onto near-duplicates.
    if (chosen.some((c) => dot(vectors[c], vectors[cand.i]) > 0.93)) continue
    chosen.push(cand.i)
    picked.push(cand.id)
  }
  for (const cand of scored) {
    if (picked.length >= 3) break
    if (!picked.includes(cand.id)) picked.push(cand.id)
  }
  return picked
}

export function analyze(input: AnalyzeInput): AnalyzeOutput {
  const { papers, vectors, nodes, fromYear, toYear, field } = input
  const tokensById = new Map<string, string[]>()
  const tokens: string[][] = papers.map((p) => {
    const t = tokenize(`${p.title} ${p.title} ${p.abstract}`)
    tokensById.set(p.id, t)
    return t
  })

  const cites = papers.map((p) => p.inspire?.cites ?? [])
  const citedBy = papers.map((p) => p.inspire?.citedBy ?? [])
  const idToIndex = new Map<string, number>()
  papers.forEach((p, i) => idToIndex.set(p.id, i))

  const edges: CitationEdge[] = []
  for (let i = 0; i < papers.length; i += 1) {
    for (const target of cites[i]) {
      if (idToIndex.has(target)) edges.push({ from: papers[i].id, to: target })
    }
  }

  const nodeById = new Map(nodes.map((n) => [n.id, n]))
  const primaryCluster = new Map<string, string>()
  const setPrimary = (node: ClusterNodeDraft, clusterId: string) => {
    for (const m of node.members) {
      const id = papers[m].id
      if (!primaryCluster.has(id)) primaryCluster.set(id, clusterId)
    }
  }
  // Depth-1 clusters define the coarse map used for citation coupling.
  const topLevel = nodes.filter((n) => n.depth === 1)
  for (const n of topLevel) setPrimary(n, n.id)

  let crossClusterEdges = 0
  for (const e of edges) {
    const a = primaryCluster.get(e.from)
    const b = primaryCluster.get(e.to)
    if (a !== undefined && b !== undefined && a !== b) crossClusterEdges += 1
  }

  const citationCount = (i: number) => papers[i].inspire?.citationCount ?? 0
  const internalCited = (i: number) => citedBy[i].filter((id) => idToIndex.has(id)).length

  const tree: TreeNode[] = []
  for (const node of nodes) {
    const members = node.members
    const memberPapers = members.map((i) => papers[i])
    const centre = centroid(members.map((i) => vectors[i]))
    const keywords = cTfidf(members.map((i) => tokens[i]), tokens, { maxTerms: 7 })
    const isRoot = node.depth === 0
    const name = isRoot
      ? field
      : keywords
          .slice(0, 3)
          .map((k) => k.term)
          .join(' · ')
    const years = yearBuckets(memberPapers, fromYear, toYear)
    const withInspire = memberPapers.filter((p) => p.inspire !== undefined)
    const treeNode: TreeNode = {
      id: node.id,
      parent: node.parent,
      depth: node.depth,
      name,
      keywords: keywords.map((k) => k.term),
      keywordScores: keywords.map((k) => round(k.score, 4)),
      summary: '',
      papers: memberPapers.map((p) => p.id),
      children: [...node.children],
      representatives: isRoot ? [] : pickRepresentatives(members, vectors, centre, papers),
      risingTerms: isRoot ? [] : risingTerms(memberPapers, tokensById, toYear),
      stats: {
        size: members.length,
        share: round(members.length / papers.length, 4),
        years,
        growth: growthOf(memberPapers, fromYear, toYear),
        meanAge: round(mean(memberPapers.map((p) => toYear + 0.5 - yearOf(p.published))), 2),
        meanCitations: round(mean(withInspire.map((p) => p.inspire?.citationCount ?? 0)), 1),
        citationMedian: round(median(withInspire.map((p) => p.inspire?.citationCount ?? 0)), 1),
        meanInternalCitations: round(mean(members.map((i) => internalCited(i))), 2),
        silhouette: node.silhouette,
        cohesion: cohesionOf(members, vectors, centre),
      },
    }
    tree.push(treeNode)
  }

  const leaves = tree.filter((n) => n.children.length === 0 && n.depth > 0).map((n) => n.id)
  const leafOf = new Map<string, string>()
  for (const node of tree) {
    if (node.children.length > 0) continue
    for (const id of node.papers) if (!leafOf.has(id)) leafOf.set(id, node.id)
  }

  // ---- gap signals -------------------------------------------------------
  const gaps: GapSignal[] = []
  const leafNodes = tree.filter((n) => n.children.length === 0 && n.depth > 0)
  const centres = new Map(leafNodes.map((n) => [n.id, centroid(nodeById.get(n.id)!.members.map((i) => vectors[i]))]))
  // Distinct papers that cite across a leaf pair, in either direction.
  const crossByPair = new Map<string, Set<string>>()
  for (const e of edges) {
    const a = leafOf.get(e.from)
    const b = leafOf.get(e.to)
    if (a === undefined || b === undefined || a === b) continue
    const key = a < b ? `${a}|${b}` : `${b}|${a}`
    const set = crossByPair.get(key)
    if (set === undefined) crossByPair.set(key, new Set([e.from]))
    else set.add(e.from)
  }
  for (let i = 0; i < leafNodes.length; i += 1) {
    for (let j = i + 1; j < leafNodes.length; j += 1) {
      const a = leafNodes[i]
      const b = leafNodes[j]
      const ca = centres.get(a.id)
      const cb = centres.get(b.id)
      if (ca === undefined || cb === undefined) continue
      const sim = dot(ca, cb)
      const key = a.id < b.id ? `${a.id}|${b.id}` : `${b.id}|${a.id}`
      const crossings = crossByPair.get(key)?.size ?? 0
      const smaller = Math.max(1, Math.min(a.stats.size, b.stats.size))
      const rate = crossings / smaller
      if (sim < 0.22) continue
      const score = sim * Math.max(0, 1 - rate / 0.3)
      if (score < 0.05) continue
      gaps.push({
        kind: 'boundary',
        a: a.id,
        b: b.id,
        score: round(score, 3),
        detail: `topic cosine ${round(sim, 2)}; only ${crossings}/${smaller} papers of the smaller side cite across`,
      })
    }
  }
  // Citation-based signals are only meaningful where INSPIRE actually covers the
  // field. With no coverage every pair would look "uncited", so the layer is
  // switched off explicitly instead of reporting artefacts.
  const matchedPapers = papers.filter((p) => p.inspire !== undefined).length
  const citationCoverage = round(matchedPapers / Math.max(1, papers.length), 3)
  const citationLayer: 'inspire' | 'unavailable' =
    citationCoverage >= 0.25 && edges.length >= 30 ? 'inspire' : 'unavailable'

  gaps.sort((x, y) => y.score - x.score)
  const boundary = citationLayer === 'inspire' ? gaps.splice(0, 4) : []

  const rising: GapSignal[] = []
  for (const id of leaves) {
    const node = tree.find((n) => n.id === id)
    if (node === undefined) continue
    const top = node.risingTerms[0]
    if (top === undefined) continue
    rising.push({
      kind: 'rising',
      a: id,
      score: top.score,
      detail: `"${top.term}" used in ${top.recent} recent vs ${top.earlier} earlier papers of this node`,
    })
  }
  rising.sort((x, y) => y.score - x.score)

  const isolated: GapSignal[] = []
  for (const id of leaves) {
    const node = tree.find((n) => n.id === id)
    if (node === undefined) continue
    const ranked = node.papers
      .map((pid) => ({ pid, i: idToIndex.get(pid)! }))
      .filter((x) => x.i !== undefined && nodes.length > 0)
      .sort((a, b) => internalCited(b.i) - internalCited(a.i) || citationCount(b.i) - citationCount(a.i))
    const top = ranked.slice(0, Math.max(1, Math.ceil(ranked.length * 0.15)))
    for (const cand of top) {
      const paper = papers[cand.i]
      if (paper.inspire === undefined) continue
      if (internalCited(cand.i) > 0) continue
      if (citationCount(cand.i) > 60) continue
      if (yearOf(paper.published) < toYear - 2) continue
      isolated.push({
        kind: 'isolated',
        a: node.id,
        score: round(1 / (1 + citationCount(cand.i)), 3),
        detail: `${paper.id} "${paper.title.slice(0, 90)}" (${yearOf(paper.published)}): central to its node, not yet cited inside the corpus`,
      })
    }
  }
  isolated.sort((x, y) => y.score - x.score)

  return {
    tree,
    gaps: [
      ...boundary,
      ...rising.slice(0, 4),
      ...(citationLayer === 'inspire' ? isolated.slice(0, 3) : []),
    ],
    edges,
    crossClusterEdges,
    citationCoverage,
    citationLayer,
  }
}
