/**
 * Tokenisation and sparse TF-IDF. Deterministic, dependency-free: the same
 * corpus always yields the same vocabulary order and the same vectors.
 */

export interface SparseVector {
  idx: Int32Array
  val: Float64Array
}

export interface TfidfSpace {
  vocab: string[]
  idf: Float64Array
  df: Int32Array
  vectors: SparseVector[]
  docFreqTotal: number
}

const STOPWORDS = new Set(
  `a about above after again against all also am an and any are as at be because been before being below between both but by
  can could did do does doing down during each few for from further had has have having he her here hers herself him himself his
  how i if in into is it its itself just me more most my myself no nor not now of off on once only or other our ours ourselves out
  over own same she should so some such than that the their theirs them themselves then there these they this those through to too
  under until up very was we were what when where which while who whom why will with would you your yours yourself yourselves
  using used use uses show shows shown find found propose proposed present presents paper work works study studies approach
  approaches method methods result results based new novel two three first second however thus therefore moreover furthermore
  within without across among towards toward via per including include includes provide provides allow allows enable enables
  may might must shall can could obtain obtained achieve achieved perform performed report reported observe observed
  respectively well also high low large small good better best significant significantly different similar
  successfully existing problem application level larger future generation process function structure system
  like effectively potential challenge demonstrate demonstrates demonstrated indicate indicates suggest suggests consider
  investigated investigate improving improve improved focus focuses aim aims key main various several overall
  we here case cases order set sets given due e g i.e et al eq fig section table appendix`
    .split(/\s+/)
    .filter((w) => w.length > 0),
)

export function tokenize(text: string): string[] {
  const cleaned = text
    .toLowerCase()
    .replace(/\$[^$]*\$/g, ' ')
    .replace(/\\[a-z]+/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
  const out: string[] = []
  for (const raw of cleaned.split(' ')) {
    if (raw.length < 3 || raw.length > 32) continue
    if (/^\d+$/.test(raw)) continue
    if (STOPWORDS.has(raw)) continue
    if (raw.length > 5 && /(ches|shes|sses|xes)$/.test(raw)) {
      out.push(raw.slice(0, -2))
      continue
    }
    if (raw.length > 5 && raw.endsWith('ies')) {
      out.push(`${raw.slice(0, -3)}y`)
      continue
    }
    if (raw.length > 4 && raw.endsWith('s') && !/(ss|us|is|ys|os)$/.test(raw)) {
      out.push(raw.slice(0, -1))
      continue
    }
    out.push(raw)
  }
  return out
}

export function buildTfidf(
  texts: string[],
  opts: { minDf?: number; maxDfRatio?: number; maxTerms?: number } = {},
): TfidfSpace {
  const minDf = opts.minDf ?? 2
  const maxDfRatio = opts.maxDfRatio ?? 0.55
  const maxTerms = opts.maxTerms ?? 24_000
  const n = texts.length
  const tokens = texts.map(tokenize)
  const df = new Map<string, number>()
  for (const toks of tokens) {
    for (const term of new Set(toks)) df.set(term, (df.get(term) ?? 0) + 1)
  }
  const kept = [...df.entries()]
    .filter(([, count]) => count >= minDf && count <= Math.max(minDf, Math.floor(n * maxDfRatio)))
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
    .slice(0, maxTerms)
    .map(([term]) => term)
  kept.sort()
  const index = new Map<string, number>()
  kept.forEach((term, i) => index.set(term, i))
  const idf = new Float64Array(kept.length)
  const dfArr = new Int32Array(kept.length)
  for (let i = 0; i < kept.length; i += 1) {
    const count = df.get(kept[i]) ?? 1
    dfArr[i] = count
    idf[i] = Math.log(1 + n / count)
  }
  const vectors: SparseVector[] = tokens.map((toks) => {
    const counts = new Map<number, number>()
    for (const term of toks) {
      const i = index.get(term)
      if (i === undefined) continue
      counts.set(i, (counts.get(i) ?? 0) + 1)
    }
    const entries = [...counts.entries()].sort((a, b) => a[0] - b[0])
    const idx = new Int32Array(entries.length)
    const val = new Float64Array(entries.length)
    let norm = 0
    entries.forEach(([i, count], k) => {
      idx[k] = i
      const w = (1 + Math.log(count)) * idf[i]
      val[k] = w
      norm += w * w
    })
    norm = Math.sqrt(norm) || 1
    for (let k = 0; k < val.length; k += 1) val[k] /= norm
    return { idx, val }
  })
  return { vocab: kept, idf, df: dfArr, vectors, docFreqTotal: n }
}

export function dot(a: SparseVector, b: SparseVector): number {
  let i = 0
  let j = 0
  let sum = 0
  while (i < a.idx.length && j < b.idx.length) {
    const ai = a.idx[i]
    const bj = b.idx[j]
    if (ai === bj) {
      sum += a.val[i] * b.val[j]
      i += 1
      j += 1
    } else if (ai < bj) i += 1
    else j += 1
  }
  return sum
}

/** L2-normalised centroid of sparse vectors. */
export function centroid(vectors: SparseVector[]): SparseVector {
  const acc = new Map<number, number>()
  for (const v of vectors) {
    for (let k = 0; k < v.idx.length; k += 1) acc.set(v.idx[k], (acc.get(v.idx[k]) ?? 0) + v.val[k])
  }
  const entries = [...acc.entries()].sort((a, b) => a[0] - b[0])
  const idx = new Int32Array(entries.length)
  const val = new Float64Array(entries.length)
  let norm = 0
  entries.forEach(([i, w], k) => {
    idx[k] = i
    val[k] = w / vectors.length
    norm += val[k] * val[k]
  })
  norm = Math.sqrt(norm) || 1
  for (let k = 0; k < val.length; k += 1) val[k] /= norm
  return { idx, val }
}

/**
 * Class-based TF-IDF: a term scores high when it is common inside one cluster
 * and rare in the corpus. This is what separates sibling sub-fields whose
 * vocabulary otherwise overlaps (e.g. "denoising" vs "parameter estimation").
 */
export function cTfidf(
  members: string[][],
  allDocs: string[][],
  opts: { maxTerms?: number } = {},
): { term: string; score: number; df: number }[] {
  const maxTerms = opts.maxTerms ?? 8
  const n = Math.max(1, allDocs.length)
  const inDf = new Map<string, number>()
  for (const toks of members) for (const t of new Set(toks)) inDf.set(t, (inDf.get(t) ?? 0) + 1)
  const totalDf = new Map<string, number>()
  for (const toks of allDocs) for (const t of new Set(toks)) totalDf.set(t, (totalDf.get(t) ?? 0) + 1)
  const scored: { term: string; score: number; df: number }[] = []
  for (const [term, dfIn] of inDf) {
    if (dfIn < 2) continue
    const dfAll = totalDf.get(term) ?? dfIn
    const score = (dfIn / Math.max(1, members.length)) * Math.log(1 + n / Math.max(1, dfAll))
    scored.push({ term, score, df: dfIn })
  }
  scored.sort((a, b) => b.score - a.score || (a.term < b.term ? -1 : 1))
  return scored.slice(0, maxTerms)
}
