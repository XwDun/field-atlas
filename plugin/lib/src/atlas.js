/**
 * Atlas orchestration: retrieve → enrich → cluster → analyse → render.
 * Writes a reproducible directory: raw API cache, corpus, tree, wiki, figures,
 * and a provenance log. `field_atlas_label` then replaces auto-generated node
 * names/summaries with LLM-written ones without touching the structure.
 */
import { join } from 'node:path';
import { readFile, readdir, unlink } from 'node:fs/promises';
import { atlasPaths, ensureDir, isoDate, readJson, RunLog, slugify, writeJson, writeText, yearOf } from "./util.js";
import { HttpClient } from "./http.js";
import { searchArxiv } from "./arxiv.js";
import { fetchInspireMetadata, resolveCitationEdges } from "./inspire.js";
import { buildTfidf, tokenize } from "./text.js";
import { buildHierarchy, distanceMatrix } from "./cluster.js";
import { analyze } from "./analyze.js";
import { renderGraph, renderIndex, renderNodePage, renderPaperPage, renderTimeline, renderTreePage, paperFile, } from "./wiki.js";
import { figureSet, summarizeStructure } from "./figures.js";
import { deleteDirections, openAtlasDb, queryAtlasText, readAtlasDirections, syncAtlas, writeDirections, } from "./db.js";
import { renderReview } from "./review.js";
import { renderWorkbenchFile } from "./workbench.js";
const USER_AGENT = 'dsh-field-atlas/0.1 (research tool; contact: local user)';
function normalizePaper(p) {
    return {
        ...p,
        title: p.title.replace(/\s+/g, ' ').trim(),
        abstract: p.abstract.replace(/\s+/g, ' ').trim(),
        authors: p.authors.map((a) => a.replace(/\s+/g, ' ').trim()),
    };
}
export async function buildAtlas(opts) {
    if (opts.concepts.length === 0)
        throw new Error('at least one concept phrase is required');
    const fromYear = Number.parseInt(opts.from.slice(0, 4), 10);
    const toYear = Number.parseInt(opts.to.slice(0, 4), 10);
    if (!(fromYear >= 1991 && toYear >= fromYear && toYear <= 2100)) {
        throw new Error(`invalid window: ${opts.from} → ${opts.to}`);
    }
    const slug = slugify(opts.field);
    const root = join(opts.outDir, slug);
    const paths = atlasPaths(root);
    opts.onProgress?.('prepare', '正在准备输出目录与缓存');
    await ensureDir(paths.root);
    await ensureDir(paths.cache);
    const log = new RunLog(paths.log);
    await log.add('build', 'start', {
        field: opts.field,
        concepts: opts.concepts,
        from: opts.from,
        to: opts.to,
        maxPapers: opts.maxPapers,
    });
    const http = new HttpClient({
        cacheDir: paths.cache,
        offline: opts.offline,
        userAgent: USER_AGENT,
        signal: opts.signal,
        maxInFlight: opts.maxInFlight,
        delays: opts.inspireDelayMs === undefined ? undefined : { 'inspirehep.net': opts.inspireDelayMs },
        onRequest: (url, cached, ms) => {
            void log.add('http', cached ? 'cache-hit' : 'fetch', { url: url.slice(0, 300), ms });
        },
    });
    const startedAt = performance.now();
    const timings = {};
    const elapsed = () => Math.round(performance.now() - startedAt);
    // Pages are fetched one at a time: arXiv asks for >=3 s between requests, and a
    // retry after a 503 is cheaper than a burst. Enrichment then runs over the
    // id-sorted corpus so INSPIRE batch URLs stay stable across rebuilds — that is
    // what keeps an existing cache/ usable for offline replay.
    opts.onProgress?.('crawl', `正在检索 arXiv，最多 ${opts.maxPapers} 篇`);
    const search = await searchArxiv(http, {
        concepts: opts.concepts,
        categories: opts.categories,
        from: opts.from,
        to: opts.to,
        maxPapers: opts.maxPapers,
    });
    timings.crawlMs = elapsed();
    if (search.papers.length < 12) {
        throw new Error(`only ${search.papers.length} papers matched (${search.total} reported by arXiv). Broaden the concepts, widen the window, or drop the category filter.`);
    }
    const papers = search.papers.map(normalizePaper).sort((a, b) => (a.id < b.id ? -1 : 1));
    opts.onProgress?.('crawl', `arXiv 检索完成：${papers.length} 篇`);
    await log.add('arxiv', 'retrieved', { kept: papers.length, total: search.total, requests: search.requests });
    opts.onProgress?.('enrich', `正在补全 INSPIRE 元数据与引用关系：0/${papers.length}`);
    const merged = await fetchInspireMetadata(http, papers);
    const edges = resolveCitationEdges(papers, merged);
    const inspire = {
        requested: papers.length,
        matched: merged.matched,
        edges,
        batches: merged.batches,
    };
    timings.enrichMs = elapsed() - timings.crawlMs;
    opts.onProgress?.('enrich', `INSPIRE 完成：匹配 ${inspire.matched}/${papers.length}，语料内引用边 ${inspire.edges}`);
    await log.add('inspire', 'enriched', { ...inspire, concurrentBatches: inspire.batches, peakInFlight: http.stats.peakInFlight });
    const corpus = {
        field: opts.field,
        query: search.query,
        concepts: opts.concepts,
        categories: opts.categories,
        from: opts.from,
        to: opts.to,
        requestedMax: opts.maxPapers,
        retrieved: papers.length,
        arxivTotal: search.total,
        inspireMatched: inspire.matched,
        citationEdges: inspire.edges,
        fetchedAt: new Date().toISOString(),
        offline: opts.offline,
        requests: { arxiv: search.requests, inspire: inspire.batches },
    };
    await writeText(paths.corpus, papers.map((p) => JSON.stringify(p)).join('\n') + '\n');
    opts.onProgress?.('cluster', '正在计算 TF-IDF、层次聚类与结构信号');
    const space = buildTfidf(papers.map((p) => `${p.title} ${p.title} ${p.abstract}`), {
        minDf: 2,
        maxDfRatio: 0.5,
        maxTerms: 24_000,
    });
    await log.add('vectorize', 'tfidf', { terms: space.vocab.length, docs: papers.length });
    timings.vectorizeMs = elapsed() - timings.crawlMs - timings.enrichMs;
    const indices = papers.map((_, i) => i);
    const dist = distanceMatrix(space.vectors, indices);
    const tokens = papers.map((p) => tokenize(`${p.title} ${p.title} ${p.abstract}`));
    const draft = buildHierarchy(space.vectors, indices, dist, {
        seed: opts.seed,
        minSplit: 42,
        minLeaf: 6,
        maxDepth: 3,
        maxTopK: 8,
    }, tokens);
    await log.add('cluster', 'hierarchy', {
        nodes: draft.nodes.length,
        topK: draft.topK,
        depth: draft.maxDepth,
        candidates: draft.candidates,
    });
    timings.clusterMs = elapsed() - timings.crawlMs - timings.enrichMs - timings.vectorizeMs;
    opts.onProgress?.('cluster', `聚类完成：${draft.nodes.length} 个节点，${draft.topK} 个一级方向`);
    const analysis = analyze({ papers, vectors: space.vectors, nodes: draft.nodes, fromYear, toYear, field: opts.field });
    await log.add('analyze', 'done', {
        gaps: analysis.gaps.length,
        edges: analysis.edges.length,
        cross: analysis.crossClusterEdges,
    });
    timings.analyzeMs =
        elapsed() - timings.crawlMs - timings.enrichMs - timings.vectorizeMs - timings.clusterMs;
    const manifest = {
        schema: 'field-atlas/1',
        field: opts.field,
        slug,
        root,
        createdAt: isoDate(new Date()),
        corpus,
        tree: {
            rootId: draft.root,
            nodes: analysis.tree.length,
            leaves: analysis.tree.filter((n) => n.children.length === 0 && n.depth > 0).length,
            maxDepth: draft.maxDepth,
            topK: draft.topK,
            seed: opts.seed,
        },
        analysis: {
            citationEdges: analysis.edges.length,
            crossClusterEdges: analysis.crossClusterEdges,
            citationCoverage: analysis.citationCoverage,
            citationLayer: analysis.citationLayer,
            gaps: analysis.gaps,
        },
        labels: { applied: 0, total: analysis.tree.filter((n) => n.depth > 0).length },
        files: {
            corpus: 'corpus.jsonl',
            tree: 'tree.json',
            wiki: 'wiki/index.md',
            figures: 'wiki/figures/tree.svg',
            log: 'run.log',
        },
    };
    await writeJson(paths.tree, analysis.tree);
    await writeJson(paths.manifest, manifest);
    const wikiCtx = { manifest, tree: analysis.tree, papers: new Map(papers.map((p) => [p.id, p])) };
    opts.onProgress?.('render', '正在写入论文证据页、SVG 图与 Wiki');
    await renderAll(paths, wikiCtx);
    await log.add('render', 'wiki', { files: 5 + analysis.tree.length + papers.length });
    timings.renderMs =
        elapsed() - timings.crawlMs - timings.enrichMs - timings.vectorizeMs - timings.clusterMs - timings.analyzeMs;
    timings.totalMs = elapsed();
    timings.httpRequests = http.stats.requests;
    timings.httpCached = http.stats.cached;
    timings.peakInFlight = http.stats.peakInFlight;
    manifest.timings = timings;
    await writeJson(paths.manifest, manifest);
    await log.add('build', 'timings', { ...timings });
    // Local database + readable survey are derived artifacts of the same build:
    // the database mirrors corpus/tree/citations and keeps LLM-written directions,
    // the review renders both into one document.
    opts.onProgress?.('database', '正在同步 SQLite、综述与交互工作台');
    const dbStarted = performance.now();
    const db = openAtlasDb(root);
    const sync = syncAtlas(db, manifest, analysis.tree, papers);
    db.close();
    const directions = readAtlasDirections(root);
    const reviewPath = join(root, 'review.md');
    await writeText(reviewPath, renderReview({ manifest, tree: analysis.tree, papers: wikiCtx.papers, directions, dbFile: 'atlas.db' }));
    manifest.files.review = 'review.md';
    manifest.files.db = 'atlas.db';
    manifest.files.directions = 'directions.json';
    manifest.files.workbench = 'workbench.html';
    await writeJson(paths.manifest, manifest);
    await writeJson(join(root, 'directions.json'), [...directions.values()]);
    await renderWorkbenchFile(root);
    await log.add('database', 'synced', { ...sync, ms: Math.round(performance.now() - dbStarted), review: 'review.md', workbench: 'workbench.html' });
    timings.databaseMs = Math.round(performance.now() - dbStarted);
    timings.totalMs = elapsed();
    const digest = buildDigest(manifest, analysis.tree, papers, timings);
    opts.onProgress?.('done', `完成：${papers.length} 篇论文，${analysis.tree.length} 个节点`);
    return { root, digest, manifest };
}
async function pruneStale(dir, keep, suffix) {
    let removed = 0;
    for (const entry of await readdir(dir, { withFileTypes: true })) {
        if (!entry.isFile() || !entry.name.endsWith(suffix) || keep.has(entry.name))
            continue;
        await unlink(join(dir, entry.name));
        removed += 1;
    }
    return removed;
}
async function renderAll(paths, ctx) {
    await ensureDir(paths.nodes);
    await ensureDir(paths.papers);
    await ensureDir(paths.figures);
    await writeText(join(paths.wiki, 'index.md'), renderIndex(ctx));
    await writeText(join(paths.wiki, 'tree.md'), renderTreePage(ctx));
    await writeText(join(paths.wiki, 'timeline.md'), renderTimeline(ctx));
    await writeText(join(paths.wiki, 'graph.md'), renderGraph(ctx));
    for (const node of ctx.tree) {
        await writeText(join(paths.nodes, `${node.id}.md`), renderNodePage(node, ctx));
    }
    for (const paper of ctx.papers.values()) {
        await writeText(join(paths.papers, paperFile(paper.id)), renderPaperPage(paper, ctx));
    }
    const figures = figureSet({ manifest: ctx.manifest, tree: ctx.tree });
    for (const fig of figures) {
        await writeText(join(paths.figures, fig.name), fig.svg);
    }
    // Rebuilding the same directory must not leave pages for nodes or papers that
    // no longer exist (a smaller corpus or a different seed changes the id set).
    const pruned = (await pruneStale(paths.nodes, new Set(ctx.tree.map((n) => `${n.id}.md`)), '.md')) +
        (await pruneStale(paths.papers, new Set([...ctx.papers.keys()].map((id) => paperFile(id))), '.md')) +
        (await pruneStale(paths.figures, new Set(figures.map((f) => f.name)), '.svg'));
    if (pruned > 0)
        await new RunLog(paths.log).add('render', 'pruned', { files: pruned });
    await writeJson(join(paths.root, 'subdirections.json'), subdirectionExport(ctx));
    await writeJson(join(paths.root, 'graph.json'), graphExport(ctx));
}
/** Machine-readable sub-direction table for downstream tools and Skills. */
function subdirectionExport(ctx) {
    const nameOf = new Map(ctx.tree.map((n) => [n.id, n.label?.name ?? n.name]));
    const leaves = ctx.tree
        .filter((n) => n.children.length === 0 && n.depth > 0)
        .sort((a, b) => b.stats.size - a.stats.size);
    return {
        schema: 'field-atlas/subdirections/1',
        field: ctx.manifest.field,
        generatedAt: new Date().toISOString(),
        corpus: {
            papers: ctx.manifest.corpus.retrieved,
            from: ctx.manifest.corpus.from,
            to: ctx.manifest.corpus.to,
            query: ctx.manifest.corpus.query,
        },
        items: leaves.map((n) => ({
            nodeId: n.id,
            name: n.label?.name ?? n.name,
            parent: n.parent === null ? null : nameOf.get(n.parent) ?? n.parent,
            size: n.stats.size,
            growth: n.stats.growth,
            citationMedian: n.stats.citationMedian,
            internalCitationsMean: n.stats.meanInternalCitations,
            keywords: n.keywords,
            risingTerms: n.risingTerms.map((t) => t.term),
            representatives: n.representatives.map((id) => {
                const p = ctx.papers.get(id);
                return p === undefined
                    ? { id }
                    : {
                        id,
                        title: p.title,
                        year: Number.parseInt(p.published.slice(0, 4), 10),
                        authors: p.authors.slice(0, 4),
                        citations: p.inspire?.citationCount ?? null,
                        arxiv: `https://arxiv.org/abs/${p.id}`,
                    };
            }),
            signals: ctx.manifest.analysis.gaps
                .filter((g) => g.a === n.id || g.b === n.id)
                .map((g) => ({ kind: g.kind, score: g.score, detail: g.detail, other: g.b === n.id ? nameOf.get(g.a) : nameOf.get(g.b) })),
        })),
    };
}
function graphExport(ctx) {
    const edges = [];
    for (const paper of ctx.papers.values()) {
        for (const target of paper.inspire?.cites ?? []) {
            if (ctx.papers.has(target))
                edges.push({ from: paper.id, to: target });
        }
    }
    return {
        schema: 'field-atlas/graph/1',
        nodes: ctx.papers.size,
        edges,
    };
}
function buildDigest(manifest, tree, papers, timings = {}) {
    const c = manifest.corpus;
    const top = tree.filter((n) => n.depth === 1).sort((a, b) => b.stats.size - a.stats.size);
    const leaves = tree.filter((n) => n.children.length === 0 && n.depth > 0).sort((a, b) => b.stats.size - a.stats.size);
    const nameOf = new Map(tree.map((n) => [n.id, n.label?.name ?? n.name]));
    const lines = [];
    lines.push(`# ${c.field}`);
    lines.push(`atlas: ${manifest.root}`);
    lines.push(`papers ${c.retrieved} (arXiv total ${c.arxivTotal}) · ${c.from} → ${c.to} · INSPIRE ${c.inspireMatched}/${c.retrieved} · citation edges ${c.citationEdges} · nodes ${manifest.tree.nodes} · ${summarizeStructure(tree)}`);
    lines.push('');
    lines.push('## 一级结构');
    for (const n of top) {
        lines.push(`- ${n.id} ${nameOf.get(n.id)} — ${n.stats.size} papers · growth ${n.stats.growth} · cites(median) ${n.stats.citationMedian}`);
    }
    lines.push('');
    lines.push('## 叶子方向（按体量）');
    for (const n of leaves.slice(0, 14)) {
        const reps = n.representatives
            .map((id) => papers.find((p) => p.id === id))
            .filter((p) => p !== undefined)
            .map((p) => `${p.title.slice(0, 70)} (${yearOf(p.published)})`);
        lines.push(`- ${n.id} [${n.stats.size}p, growth ${n.stats.growth}] kw: ${n.keywords.slice(0, 5).join(', ')}`);
        if (reps.length > 0)
            lines.push(`  reps: ${reps.join(' | ')}`);
    }
    if (leaves.length > 14)
        lines.push(`- … ${leaves.length - 14} more leaves in tree.json`);
    lines.push('');
    lines.push('## 结构信号');
    for (const g of manifest.analysis.gaps.slice(0, 6)) {
        const label = g.b === undefined ? nameOf.get(g.a) : `${nameOf.get(g.a)} ↔ ${nameOf.get(g.b)}`;
        lines.push(`- (${g.kind}) ${label}: ${g.detail}`);
    }
    lines.push('');
    if (timings.totalMs !== undefined) {
        lines.push(`timings: crawl ${sec(timings.crawlMs)} · enrich ${sec(timings.enrichMs)} · cluster ${sec((timings.vectorizeMs ?? 0) + (timings.clusterMs ?? 0) + (timings.analyzeMs ?? 0))} · render ${sec(timings.renderMs)} · db ${sec(timings.databaseMs)} · total ${sec(timings.totalMs)} · http ${timings.httpRequests ?? 0} live / ${timings.httpCached ?? 0} cached, peak ${timings.peakInFlight ?? 0} in flight`);
        lines.push('');
    }
    lines.push(`wiki: ${join(manifest.root, 'wiki', 'index.md')}`);
    lines.push(`review: ${join(manifest.root, 'review.md')}`);
    lines.push(`workbench: ${join(manifest.root, 'workbench.html')} (interactive; also available as the Field Atlas page in DSH's right sidebar)`);
    lines.push(`db: ${join(manifest.root, 'atlas.db')}`);
    lines.push('next: in the workbench click “生成后自动撰写节点名称与概述 + 方向分析” for a one-click pass, or call field_atlas_label → field_atlas_directions → field_atlas_verify individually.');
    return lines.join('\n');
}
function sec(ms) {
    if (ms === undefined)
        return '0.0s';
    return `${(ms / 1000).toFixed(1)}s`;
}
export async function applyLabels(root, entries) {
    const paths = atlasPaths(root);
    const manifest = await readJson(paths.manifest);
    const tree = await readJson(paths.tree);
    const papers = await loadCorpus(paths.corpus);
    const byId = new Map(tree.map((n) => [n.id, n]));
    const applied = [];
    const rejected = [];
    for (const entry of entries) {
        const node = byId.get(entry.nodeId);
        if (node === undefined) {
            rejected.push(entry.nodeId);
            continue;
        }
        if (entry.name !== undefined && entry.name.trim().length > 0) {
            node.label = {
                name: entry.name.trim().slice(0, 120),
                summary: (entry.summary ?? node.label?.summary ?? '').trim(),
                note: (entry.note ?? node.label?.note ?? '').trim() || undefined,
            };
            if (node.label.summary.length === 0)
                node.label.summary = autoLabel(node);
            applied.push(node.id);
        }
        else if (entry.summary !== undefined && node.label !== undefined) {
            node.label.summary = entry.summary.trim();
            applied.push(node.id);
        }
    }
    await writeJson(paths.tree, tree);
    await writeJson(paths.labels, entries);
    manifest.labels = {
        applied: tree.filter((n) => n.depth > 0 && n.label !== undefined).length,
        total: tree.filter((n) => n.depth > 0).length,
        updatedAt: new Date().toISOString(),
    };
    await writeJson(paths.manifest, manifest);
    const ctx = { manifest, tree, papers: new Map(papers.map((p) => [p.id, p])) };
    await renderAll(paths, ctx);
    const db = openAtlasDb(root);
    const sync = syncAtlas(db, manifest, tree, papers);
    db.close();
    const directions = readAtlasDirections(root);
    await writeText(join(root, 'review.md'), renderReview({ manifest, tree, papers: ctx.papers, directions, dbFile: 'atlas.db' }));
    manifest.files.workbench = 'workbench.html';
    await writeJson(paths.manifest, manifest);
    await renderWorkbenchFile(root);
    await new RunLog(paths.log).add('label', 'applied', { applied: applied.length, rejected, db: sync });
    return [
        `labels applied: ${applied.length}${rejected.length > 0 ? `, unknown node ids: ${rejected.join(', ')}` : ''}`,
        `wiki regenerated: ${join(root, 'wiki', 'index.md')}`,
        `review regenerated: ${join(root, 'review.md')}`,
    ].join('\n');
}
function autoLabel(node) {
    return `该节点包含 ${node.stats.size} 篇论文，关键词为 ${node.keywords.slice(0, 5).join('、')}。`;
}
/**
 * Write open problems, angles and cross-domain bridges for one or more nodes,
 * then rebuild review.md. The database is the source of truth for these
 * judgements; this function is the only writer.
 */
export async function applyDirections(root, entries) {
    const paths = atlasPaths(root);
    const manifest = await readJson(paths.manifest);
    const tree = await readJson(paths.tree);
    const papers = new Map((await loadCorpus(paths.corpus)).map((p) => [p.id, p]));
    const byId = new Map(tree.map((n) => [n.id, n]));
    const unknown = entries.filter((e) => !byId.has(e.nodeId)).map((e) => e.nodeId);
    let droppedEvidence = 0;
    // Evidence ids are constrained to the node's own membership. A model that
    // invents an id should not be able to attach an unrelated paper to a claim.
    const accepted = entries.filter((e) => byId.has(e.nodeId)).map((entry) => {
        const allowed = new Set(byId.get(entry.nodeId)?.papers ?? []);
        const crossDomain = (entry.crossDomain ?? []).map((cross) => {
            const kept = (cross.papers ?? []).filter((id) => {
                if (allowed.has(id))
                    return true;
                droppedEvidence += 1;
                return false;
            });
            return { ...cross, papers: kept.length > 0 ? kept : undefined };
        });
        return { ...entry, crossDomain };
    });
    const isCleared = (entry) => (entry.openProblems?.length ?? 0) === 0 &&
        (entry.angles ?? '').trim().length === 0 &&
        (entry.crossDomain?.length ?? 0) === 0;
    const cleared = accepted.filter(isCleared).map((e) => e.nodeId);
    const toWrite = accepted.filter((e) => !isCleared(e));
    const db = openAtlasDb(root);
    let written = 0;
    let removed = 0;
    try {
        written = writeDirections(db, toWrite);
        removed = deleteDirections(db, cleared);
    }
    finally {
        db.close();
    }
    const directions = readAtlasDirections(root);
    await writeText(join(root, 'review.md'), renderReview({ manifest, tree, papers, directions, dbFile: 'atlas.db' }));
    await writeJson(join(root, 'directions.json'), [...directions.values()]);
    manifest.files.workbench = 'workbench.html';
    manifest.files.directions = 'directions.json';
    await writeJson(paths.manifest, manifest);
    await renderWorkbenchFile(root);
    await new RunLog(paths.log).add('directions', 'written', { written, cleared: removed, droppedEvidence, unknown, review: 'review.md', workbench: 'workbench.html' });
    const leaves = tree.filter((n) => n.children.length === 0 && n.depth > 0);
    const covered = leaves.filter((n) => (directions.get(n.id)?.openProblems?.length ?? 0) > 0).length;
    return [
        `directions written: ${written}, cleared: ${removed}${unknown.length > 0 ? `, unknown node ids: ${unknown.join(', ')}` : ''}` +
            (droppedEvidence > 0 ? `, dropped ${droppedEvidence} evidence ids outside the node` : ''),
        `coverage: ${covered}/${leaves.length} leaf directions have open problems`,
        `review regenerated: ${join(root, 'review.md')}`,
    ].join('\n');
}
/** Read-only SQL over atlas.db. */
export async function queryDatabase(root, sql, limit = 100) {
    const manifest = await readJson(join(root, 'atlas.json')).catch(() => null);
    if (manifest === null)
        throw new Error(`not an atlas root (no atlas.json): ${root}`);
    return queryAtlasText(root, sql, limit);
}
const ID_RE = /^(\d{4}\.\d{4,5}|[a-z-]+(\.[A-Z]{2})?\/\d{7})$/;
export async function loadCorpus(path) {
    const text = await readFile(path, 'utf8');
    const out = [];
    for (const line of text.split('\n')) {
        const trimmed = line.trim();
        if (trimmed.length === 0)
            continue;
        out.push(JSON.parse(trimmed));
    }
    return out;
}
export async function inspectAtlas(root, nodeId) {
    const paths = atlasPaths(root);
    const manifest = await readJson(paths.manifest);
    const tree = await readJson(paths.tree);
    const papers = new Map((await loadCorpus(paths.corpus)).map((p) => [p.id, p]));
    const byId = new Map(tree.map((n) => [n.id, n]));
    if (nodeId === undefined || nodeId === manifest.tree.rootId) {
        const top = tree.filter((n) => n.depth === 1).sort((a, b) => b.stats.size - a.stats.size);
        const lines = [
            `# ${manifest.field}`,
            `papers ${manifest.corpus.retrieved} · nodes ${manifest.tree.nodes} · leaves ${manifest.tree.leaves}`,
            '',
        ];
        for (const n of top) {
            lines.push(`## ${n.id} ${n.name} (${n.stats.size})`);
            lines.push(`keywords: ${n.keywords.slice(0, 6).join(', ')}`);
            lines.push(`growth ${n.stats.growth} · mean age ${n.stats.meanAge} · cites median ${n.stats.citationMedian} · cohesion ${n.stats.cohesion}`);
            for (const childId of n.children) {
                const child = byId.get(childId);
                if (child !== undefined)
                    lines.push(`  - ${child.id} ${child.name} (${child.stats.size})`);
            }
            lines.push('');
        }
        return lines.join('\n');
    }
    const node = byId.get(nodeId);
    if (node === undefined)
        return `unknown node ${nodeId}; available: ${tree.map((n) => n.id).join(', ')}`;
    const lines = [
        `# ${node.id} ${node.label?.name ?? node.name}`,
        `parent ${node.parent ?? '—'} · depth ${node.depth} · ${node.stats.size} papers`,
        '',
    ];
    lines.push(`keywords: ${node.keywords.map((k, i) => `${k}(${node.keywordScores[i]})`).join(', ')}`);
    lines.push(`growth ${node.stats.growth} · mean age ${node.stats.meanAge} · cites median ${node.stats.citationMedian} · cohesion ${node.stats.cohesion} · silhouette ${node.stats.silhouette}`);
    lines.push('');
    if (node.representatives.length > 0) {
        lines.push('## representatives');
        for (const id of node.representatives) {
            const p = papers.get(id);
            if (p === undefined)
                continue;
            lines.push(`- ${p.id} "${p.title}" (${p.published.slice(0, 10)}) cites=${p.inspire?.citationCount ?? 'n/a'}`);
            lines.push(`  ${p.abstract.slice(0, 420)}${p.abstract.length > 420 ? '…' : ''}`);
        }
        lines.push('');
    }
    if (node.risingTerms.length > 0) {
        lines.push(`## rising terms: ${node.risingTerms.map((t) => `${t.term}(+${t.score})`).join(', ')}`);
    }
    if (node.children.length > 0)
        lines.push(`## children: ${node.children.join(', ')}`);
    const related = manifest.analysis.gaps.filter((g) => g.a === node.id || g.b === node.id);
    if (related.length > 0) {
        lines.push('');
        lines.push('## structural signals');
        for (const g of related)
            lines.push(`- (${g.kind}) ${g.detail}`);
    }
    const direction = readAtlasDirections(root).get(node.id);
    if (direction !== undefined) {
        lines.push('');
        lines.push('## written analysis');
        if (direction.openProblems !== undefined && direction.openProblems.length > 0) {
            lines.push('open problems:');
            direction.openProblems.forEach((p, i) => lines.push(`${i + 1}. ${p}`));
        }
        if (direction.angles !== undefined)
            lines.push(`angles: ${direction.angles}`);
        if (direction.crossDomain !== undefined && direction.crossDomain.length > 0) {
            lines.push(`cross-domain: ${direction.crossDomain.map((c) => `${c.domain} — ${c.bridge}`).join(' | ')}`);
        }
        if (direction.confidence !== undefined)
            lines.push(`confidence: ${direction.confidence}`);
    }
    return lines.join('\n');
}
function tokens(text) {
    return new Set(text
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, ' ')
        .split(' ')
        .filter((w) => w.length > 2));
}
function jaccard(a, b) {
    let inter = 0;
    for (const x of a)
        if (b.has(x))
            inter += 1;
    const union = a.size + b.size - inter;
    return union === 0 ? 0 : inter / union;
}
export async function verifyAtlas(root, opts = { online: false }) {
    const paths = atlasPaths(root);
    const checks = [];
    const add = (name, ok, detail) => checks.push({ name, ok, detail });
    let manifest;
    let tree;
    let papers;
    try {
        manifest = await readJson(paths.manifest);
        tree = await readJson(paths.tree);
        papers = await loadCorpus(paths.corpus);
        add('artifacts-parse', true, `${tree.length} nodes, ${papers.length} papers`);
    }
    catch (error) {
        add('artifacts-parse', false, String(error));
        return { ok: false, checks, text: 'artifacts unreadable' };
    }
    const ids = papers.map((p) => p.id);
    const dup = ids.filter((id, i) => ids.indexOf(id) !== i);
    add('unique-arxiv-ids', dup.length === 0, dup.length === 0 ? `${ids.length} unique` : `duplicates: ${[...new Set(dup)].slice(0, 5).join(', ')}`);
    const badId = ids.filter((id) => !ID_RE.test(id));
    add('arxiv-id-format', badId.length === 0, badId.length === 0 ? 'all ids match arXiv patterns' : `bad: ${badId.slice(0, 5).join(', ')}`);
    const leaves = tree.filter((n) => n.children.length === 0 && n.depth > 0);
    const assigned = new Map();
    for (const node of tree) {
        if (node.depth === 0)
            continue;
        for (const id of node.papers) {
            const list = assigned.get(id);
            if (list === undefined)
                assigned.set(id, [node.id]);
            else
                list.push(node.id);
        }
        for (const id of node.representatives) {
            if (!node.papers.includes(id))
                add('representative-membership', false, `${node.id} representative ${id} not in node`);
        }
    }
    const leafCovered = new Set(leaves.flatMap((n) => n.papers));
    const uncovered = ids.filter((id) => !leafCovered.has(id));
    add('leaf-coverage', uncovered.length === 0, uncovered.length === 0 ? 'every paper sits in exactly one leaf' : `${uncovered.length} papers not in any leaf`);
    const doubleLeaf = [...leafCovered].filter((id) => (assigned.get(id) ?? []).filter((n) => leaves.some((l) => l.id === n)).length > 1);
    add('leaf-disjoint', doubleLeaf.length === 0, doubleLeaf.length === 0 ? 'leaves are disjoint' : `${doubleLeaf.length} papers in several leaves`);
    add('node-sizes', tree.every((n) => n.stats.size === n.papers.length), 'stats.size matches membership');
    add('keywords-present', tree.filter((n) => n.depth > 0).every((n) => n.keywords.length >= 3), 'every non-root node has >=3 keywords');
    // INSPIRE join sanity: title agreement catches mismatched arXiv↔recid joins.
    // A handful of genuine retitlings (arXiv v1 title vs published title) is
    // normal, so variants are tolerated; a near-total title disagreement is not.
    const matched = papers.filter((p) => p.inspire !== undefined && p.inspire.title.length > 0);
    let agree = 0;
    const variants = [];
    const suspicious = [];
    for (const p of matched) {
        const score = jaccard(tokens(p.title), tokens(p.inspire?.title ?? ''));
        if (score >= 0.6)
            agree += 1;
        else if (score >= 0.1)
            variants.push(`${p.id} (${score.toFixed(2)})`);
        else
            suspicious.push(`${p.id} (${score.toFixed(2)})`);
    }
    const allowedVariants = Math.max(1, Math.ceil(matched.length * 0.02));
    add('inspire-join', suspicious.length === 0 && variants.length <= allowedVariants, `${agree}/${matched.length} titles agree (Jaccard>=0.6)` +
        (variants.length > 0 ? `; retitled: ${variants.slice(0, 4).join(', ')}` : '') +
        (suspicious.length > 0 ? `; SUSPECT: ${suspicious.slice(0, 4).join(', ')}` : ''));
    const badCount = papers.filter((p) => p.inspire !== undefined && (!Number.isFinite(p.inspire.citationCount) || p.inspire.citationCount < 0));
    add('inspire-counts', badCount.length === 0, badCount.length === 0 ? 'citation counts are non-negative integers' : `${badCount.length} invalid`);
    // Wiki link integrity.
    let broken = 0;
    let links = 0;
    const walk = async (dir) => {
        for (const entry of await readdir(dir, { withFileTypes: true })) {
            const full = join(dir, entry.name);
            if (entry.isDirectory()) {
                await walk(full);
            }
            else if (entry.name.endsWith('.md')) {
                const text = await readFile(full, 'utf8');
                const re = /\]\(([^)\s]+?\.(?:md|svg))\)/g;
                let m;
                while ((m = re.exec(text)) !== null) {
                    links += 1;
                    try {
                        await readFile(join(full, '..', m[1]));
                    }
                    catch {
                        broken += 1;
                    }
                }
            }
        }
    };
    try {
        await walk(paths.wiki);
        add('wiki-links', broken === 0, `${links} internal links, ${broken} broken`);
    }
    catch (error) {
        add('wiki-links', false, String(error));
    }
    add('labels', manifest.labels.applied > 0, `${manifest.labels.applied}/${manifest.labels.total} nodes labelled by the LLM${manifest.labels.applied === 0 ? ' (auto keywords only)' : ''}`);
    // Local database mirrors the corpus-derived tables; directions are LLM input,
    // so coverage is reported without failing the run.
    const dbFile = join(root, 'atlas.db');
    let dbOk = false;
    try {
        await readFile(dbFile);
        dbOk = true;
    }
    catch {
        dbOk = false;
    }
    if (!dbOk) {
        add('db-present', false, 'atlas.db missing; rerun field_atlas_build to regenerate it');
    }
    else {
        const db = openAtlasDb(root);
        try {
            const counts = db.prepare('SELECT (SELECT count(*) FROM papers) p, (SELECT count(*) FROM nodes) n, (SELECT count(*) FROM citations) e').get();
            const paperRows = db.prepare('SELECT count(*) c FROM papers WHERE leaf_id IS NULL').get().c;
            add('db-counts', counts.p === papers.length && counts.n === tree.length, `papers ${counts.p}/${papers.length}, nodes ${counts.n}/${tree.length}, citations ${counts.e}, papers without a leaf ${paperRows}`);
            const leaves = tree.filter((n) => n.children.length === 0 && n.depth > 0);
            const covered = db.prepare('SELECT count(*) c FROM directions WHERE json_array_length(open_problems_json) > 0').get().c;
            add('db-directions', true, covered > 0
                ? `${covered}/${leaves.length} leaf directions carry open problems (optional; field_atlas_directions writes them)`
                : `0/${leaves.length} leaf directions carry open problems (optional; the workbench can write them after labelling)`);
        }
        finally {
            db.close();
        }
        const reviewOk = await readFile(join(root, 'review.md')).then(() => true, () => false);
        add('review-present', reviewOk, reviewOk ? 'review.md rendered from tree + directions' : 'review.md missing');
        const workbenchOk = await readFile(join(root, 'workbench.html')).then((html) => html.includes('__FIELD_ATLAS_DATA__') && html.includes('tree-svg'), () => false);
        add('workbench-present', workbenchOk, workbenchOk ? 'workbench.html embeds the interactive tree and atlas data' : 'workbench.html missing or incomplete');
    }
    if (opts.online) {
        // A verification pass must not mutate the replay cache; it is a read-only
        // check, and a refreshed title otherwise changes cache/ hashes for no reason.
        const http = new HttpClient({ cacheDir: paths.cache, offline: false, userAgent: USER_AGENT, writeCache: false });
        const sample = papers.filter((_, i) => i % Math.max(1, Math.floor(papers.length / 6)) === 0).slice(0, 6);
        const q = sample.map((p) => p.id).join(',');
        try {
            const xml = await http.get(`https://export.arxiv.org/api/query?id_list=${encodeURIComponent(q)}&max_results=${sample.length}`);
            const titles = new Map();
            const re = /<entry>([\s\S]*?)<\/entry>/g;
            let m;
            while ((m = re.exec(xml)) !== null) {
                const idm = /<id>https?:\/\/arxiv\.org\/abs\/([^<]+)<\/id>/.exec(m[1]);
                const tm = /<title>([\s\S]*?)<\/title>/.exec(m[1]);
                if (idm !== null && tm !== null)
                    titles.set(idm[1].replace(/v\d+$/, ''), tm[1].replace(/\s+/g, ' ').trim());
            }
            let hits = 0;
            const misses = [];
            for (const p of sample) {
                const remote = titles.get(p.id);
                if (remote !== undefined && jaccard(tokens(remote), tokens(p.title)) >= 0.6)
                    hits += 1;
                else
                    misses.push(p.id);
            }
            add('arxiv-recheck', misses.length === 0, `${hits}/${sample.length} sampled titles match the live arXiv API${misses.length > 0 ? `; misses: ${misses.join(', ')}` : ''}`);
        }
        catch (error) {
            add('arxiv-recheck', false, `network check failed: ${String(error)}`);
        }
    }
    const ok = checks.every((c) => c.ok);
    const lines = [
        `${ok ? 'PASS' : 'FAIL'} — ${checks.filter((c) => c.ok).length}/${checks.length} checks`,
        ...checks.map((c) => `${c.ok ? 'ok  ' : 'FAIL'} ${c.name}: ${c.detail}`),
    ];
    return { ok, checks, text: lines.join('\n') };
}
