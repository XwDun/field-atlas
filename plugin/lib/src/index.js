import { buildAtlas, applyLabels, applyDirections, inspectAtlas, verifyAtlas, queryDatabase } from "./atlas.js";
import { registerWorkbenchRoutes } from "./workbench.js";
import { generateAtlasLabels } from "./llm-label.js";
import { generateAtlasDirections } from "./llm-directions.js";
import { fetchAtlasFullText } from "./fulltext.js";
export const name = 'field-atlas';
export const inject = ['tools'];
function str(args, key) {
    const value = args[key];
    return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
}
function num(args, key) {
    const value = args[key];
    return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}
function strList(args, key) {
    const value = args[key];
    if (!Array.isArray(value))
        return [];
    return value.filter((v) => typeof v === 'string' && v.trim().length > 0).map((v) => v.trim());
}
function isoDay(value, fallback, label) {
    const v = value ?? fallback;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v))
        throw new Error(`${label} must be YYYY-MM-DD, got "${v}"`);
    return v;
}
const textOutput = (value) => [{ type: 'text', text: value }];
/** First non-empty line of a text result, for the completed-state card title. */
function firstLine(result) {
    const blocks = result?.content;
    if (!Array.isArray(blocks))
        return undefined;
    for (const block of blocks) {
        if (typeof block !== 'object' || block === null)
            continue;
        const text = block.text;
        if (typeof text !== 'string')
            continue;
        const line = text.split('\n').map((l) => l.trim()).find((l) => l.length > 0 && !l.startsWith('#') && !l.startsWith('-'));
        if (line !== undefined)
            return line.length > 90 ? `${line.slice(0, 87)}…` : line;
    }
    return undefined;
}
/** Presenter helpers stay total: the UI may call them during replay with partial args. */
function argField(args, key) {
    return typeof args === 'object' && args !== null ? args[key] : undefined;
}
export function apply(ctx, config = {}) {
    console.log('[field-atlas] plugin loaded: seven tools + interactive workbench');
    // The web server is absent in headless profiles. A conditional injection adds
    // the read-only workbench route where it exists without weakening tool loading.
    if (typeof ctx.inject === 'function') {
        ctx.inject(['webServer'], (injected) => registerWorkbenchRoutes(injected, (options) => buildAtlas(options), (root, signal, onProgress) => {
            const llm = injected.get('llm');
            const agentDefaultModel = injected.get('agentDefaultModel');
            if (!llm || !agentDefaultModel)
                throw new Error('请先在 DSH 中配置并选择默认模型');
            return generateAtlasLabels({ llm, agentDefaultModel }, root, signal, onProgress);
        }, (root, signal, onProgress) => {
            const llm = injected.get('llm');
            const agentDefaultModel = injected.get('agentDefaultModel');
            if (!llm || !agentDefaultModel)
                throw new Error('请先在 DSH 中配置并选择默认模型');
            return generateAtlasDirections({ llm, agentDefaultModel }, root, signal, onProgress);
        }, (root, signal, onProgress) => fetchAtlasFullText(root, { scope: 'representatives', signal, onProgress })));
    }
    ctx.tools.register({
        name: 'field_atlas_build',
        description: 'Build a knowledge tree of an arXiv research field and a markdown wiki from it. ' +
            'Retrieves papers for the given concept phrases inside a submission-date window, enriches them with INSPIRE-HEP ' +
            'citation records, clusters titles+abstracts with TF-IDF/spherical k-means, and writes corpus.jsonl, tree.json, ' +
            'atlas.db (SQLite, full-text indexed), review.md (a readable survey), wiki/ and figures/ under outDir. ' +
            'Returns a digest with node ids, sizes, keywords, structural signals and stage timings. ' +
            'Give English concept phrases (arXiv is English): e.g. field="ML for gravitational waves", ' +
            'concepts=["gravitational wave","machine learning","neural network"]. ' +
            'Then call field_atlas_label to name the nodes, field_atlas_directions to write open problems for each ' +
            'sub-direction, field_atlas_fulltext to fetch and clean arXiv HTML into atlas.db, and field_atlas_verify to check ' +
            'every claim. The workbench can run labelling, directions and optional full-text ingestion after a build with ' +
            'one click; use the individual tools when reviewing or correcting its output.',
        parameters: {
            field: { type: 'string', required: true, description: 'Human-readable field name, used as the atlas title and directory slug.' },
            concepts: {
                type: 'array',
                items: { type: 'string' },
                required: true,
                description: '2-5 English concept phrases combined with AND; each becomes (abs:"p" OR ti:"p").',
            },
            from: { type: 'string', required: true, description: 'Window start, YYYY-MM-DD (submittedDate).' },
            to: { type: 'string', required: true, description: 'Window end, YYYY-MM-DD (submittedDate).' },
            outDir: { type: 'string', required: true, description: 'Absolute directory that will contain the atlas folder.' },
            categories: {
                type: 'array',
                items: { type: 'string' },
                description: 'Optional arXiv categories to intersect, e.g. ["gr-qc","astro-ph.IM"]; omit for all categories.',
            },
            maxPapers: { type: 'integer', description: 'Corpus cap, 20-1200 (default 500). Retrieved by arXiv relevance.' },
            offline: { type: 'boolean', description: 'Replay only cached API responses (for reproducible rebuilds).' },
            seed: { type: 'integer', description: 'Clustering seed; the same seed and corpus give the same tree.' },
        },
        output: { schema: { type: 'string' }, render: (_args, value) => textOutput(String(value)) },
        timeoutMs: 900_000,
        isConcurrencySafe: () => false,
        presentCall: (args) => {
            const field = argField(args, 'field');
            const from = argField(args, 'from');
            const to = argField(args, 'to');
            const outDir = argField(args, 'outDir');
            const max = argField(args, 'maxPapers');
            return {
                card: 'generic',
                kind: 'search',
                title: `建图：${typeof field === 'string' ? field : '未命名字段'}`,
                rawInput: `${String(from ?? '?')} → ${String(to ?? '?')} · 上限 ${String(max ?? 500)} 篇`,
                locations: typeof outDir === 'string' ? [{ path: outDir }] : undefined,
            };
        },
        presentResult: (args, result) => {
            const summary = firstLine(result);
            return {
                card: 'generic',
                title: summary ?? `已建图：${String(argField(args, 'field') ?? '')}`,
            };
        },
        async execute(args, exec) {
            const record = args;
            const field = str(record, 'field');
            const outDir = str(record, 'outDir') ?? config.defaultOutDir;
            if (field === undefined)
                throw new Error('field is required');
            if (outDir === undefined)
                throw new Error('outDir is required (absolute path)');
            const concepts = strList(record, 'concepts');
            if (concepts.length === 0)
                throw new Error('concepts is required: give 2-5 English phrases');
            const from = isoDay(str(record, 'from'), '2018-01-01', 'from');
            const to = isoDay(str(record, 'to'), new Date().toISOString().slice(0, 10), 'to');
            if (from > to)
                throw new Error(`from (${from}) is after to (${to})`);
            const maxPapers = Math.min(1200, Math.max(20, Math.round(num(record, 'maxPapers') ?? 500)));
            const result = await buildAtlas({
                field,
                concepts,
                categories: strList(record, 'categories'),
                from,
                to,
                maxPapers,
                outDir,
                offline: record.offline === true,
                seed: Math.round(num(record, 'seed') ?? 20261203),
                signal: exec.signal,
            });
            return result.digest;
        },
    });
    ctx.tools.register({
        name: 'field_atlas_label',
        description: 'Write LLM-authored names and summaries onto atlas nodes, then regenerate the wiki. ' +
            'Use the node ids and evidence returned by field_atlas_build / field_atlas_inspect. ' +
            'A name should be a sub-field label a specialist would recognise (e.g. "Glitch classification"), ' +
            'the summary should state what the cluster studies and what distinguishes it, grounded in the node keywords ' +
            'and representative papers. Only names and prose are written; clustering and paper membership are not changed.',
        parameters: {
            atlasDir: { type: 'string', required: true, description: 'Atlas root returned by field_atlas_build.' },
            labels: {
                type: 'array',
                required: true,
                description: 'One entry per node to label.',
                items: {
                    type: 'object',
                    additionalProperties: false,
                    properties: {
                        nodeId: { type: 'string', required: true, description: 'Node id such as n003.' },
                        name: { type: 'string', description: 'Sub-field name (<= 60 chars).' },
                        summary: { type: 'string', description: '2-4 sentences on what this cluster studies.' },
                        note: { type: 'string', description: 'Optional caveat or reading suggestion.' },
                    },
                },
            },
        },
        output: { schema: { type: 'string' }, render: (_args, value) => textOutput(String(value)) },
        timeoutMs: 300_000,
        isConcurrencySafe: () => false,
        presentCall: (args) => {
            const labels = argField(args, 'labels');
            const count = Array.isArray(labels) ? labels.length : 0;
            const atlasDir = argField(args, 'atlasDir');
            return {
                card: 'generic',
                kind: 'edit',
                title: `标注 ${count} 个节点`,
                rawInput: count === 0 ? 'labels[]' : `第一个：${String(labels[0]?.nodeId ?? '')}`,
                locations: typeof atlasDir === 'string' ? [{ path: atlasDir }] : undefined,
            };
        },
        presentResult: (_args, result) => {
            const summary = firstLine(result);
            return { card: 'generic', title: summary ?? '标注已写入' };
        },
        async execute(args) {
            const record = args;
            const atlasDir = str(record, 'atlasDir');
            if (atlasDir === undefined)
                throw new Error('atlasDir is required');
            const raw = record.labels;
            if (!Array.isArray(raw) || raw.length === 0)
                throw new Error('labels must be a non-empty array');
            const entries = raw.map((item, i) => {
                const entry = item;
                const nodeId = str(entry, 'nodeId');
                if (nodeId === undefined)
                    throw new Error(`labels[${i}].nodeId is required`);
                return { nodeId, name: str(entry, 'name'), summary: str(entry, 'summary'), note: str(entry, 'note') };
            });
            return applyLabels(atlasDir, entries);
        },
    });
    ctx.tools.register({
        name: 'field_atlas_directions',
        description: 'The supported writer for per-sub-direction analysis: call it for every leaf node returned by field_atlas_build, ' +
            'do not hand-edit directions.json or compose the analysis in review.md. For each node supply exactly three concrete ' +
            'open problems (each naming the calculation, observation or counterexample that would settle it), a short reflection ' +
            'on what is over- or under-explored, and cross-domain links naming the other field, the bridge, and arXiv ids from ' +
            'that node. Evidence ids outside the node are dropped and reported, so call field_atlas_inspect first. ' +
            'Only judgements are written; no numbers, clustering or membership change. Mark confidence "grounded" when the ' +
            'linked papers support the claim and "tentative" when it is an extrapolation. Re-calling a node replaces its entry; ' +
            'an entry with no problems, angles or links clears it.',
        parameters: {
            atlasDir: { type: 'string', required: true, description: 'Atlas root returned by field_atlas_build.' },
            directions: {
                type: 'array',
                required: true,
                description: 'One entry per node; call again to extend or correct earlier entries.',
                items: {
                    type: 'object',
                    additionalProperties: false,
                    properties: {
                        nodeId: { type: 'string', required: true, description: 'Node id such as n003.' },
                        openProblems: {
                            type: 'array',
                            items: { type: 'string' },
                            description: '3-5 concrete open questions; each should state what evidence would settle it.',
                        },
                        angles: { type: 'string', description: '2-4 sentences: tensions, what is saturated, what a newcomer should know.' },
                        crossDomain: {
                            type: 'array',
                            description: 'Links to other fields or disciplines, with the evidence inside this corpus.',
                            items: {
                                type: 'object',
                                additionalProperties: false,
                                properties: {
                                    domain: { type: 'string', required: true, description: 'The other field, e.g. "quantum metrology".' },
                                    bridge: { type: 'string', required: true, description: 'One sentence on what transfers and why.' },
                                    nodeIds: { type: 'array', items: { type: 'string' }, description: 'Node ids in this atlas that carry the bridge.' },
                                    papers: { type: 'array', items: { type: 'string' }, description: 'arXiv ids that show the bridge in practice.' },
                                },
                            },
                        },
                        confidence: { type: 'string', description: '"grounded" or "tentative".' },
                    },
                },
            },
        },
        output: { schema: { type: 'string' }, render: (_args, value) => textOutput(String(value)) },
        timeoutMs: 120_000,
        isConcurrencySafe: () => false,
        presentCall: (args) => {
            const directions = argField(args, 'directions');
            const count = Array.isArray(directions) ? directions.length : 0;
            const atlasDir = argField(args, 'atlasDir');
            return {
                card: 'generic',
                kind: 'edit',
                title: `写入 ${count} 个方向的分析`,
                rawInput: count === 0 ? 'directions[]' : `第一个：${String(directions[0]?.nodeId ?? '')}`,
                locations: typeof atlasDir === 'string' ? [{ path: atlasDir }] : undefined,
            };
        },
        presentResult: (_args, result) => {
            const summary = firstLine(result);
            return { card: 'generic', title: summary ?? '方向分析已写入' };
        },
        async execute(args) {
            const record = args;
            const atlasDir = str(record, 'atlasDir');
            if (atlasDir === undefined)
                throw new Error('atlasDir is required');
            const raw = record.directions;
            if (!Array.isArray(raw) || raw.length === 0)
                throw new Error('directions must be a non-empty array');
            const entries = raw.map((item, i) => {
                const entry = item;
                const nodeId = str(entry, 'nodeId');
                if (nodeId === undefined)
                    throw new Error(`directions[${i}].nodeId is required`);
                const problems = Array.isArray(entry.openProblems)
                    ? entry.openProblems.filter((p) => typeof p === 'string' && p.trim().length > 0).map((p) => p.trim())
                    : [];
                const cross = Array.isArray(entry.crossDomain)
                    ? entry.crossDomain
                        .map((c) => c)
                        .filter((c) => typeof c.domain === 'string' && typeof c.bridge === 'string')
                        .map((c) => ({
                        domain: String(c.domain),
                        bridge: String(c.bridge),
                        nodeIds: Array.isArray(c.nodeIds) ? c.nodeIds.filter((n) => typeof n === 'string') : undefined,
                        papers: Array.isArray(c.papers) ? c.papers.filter((n) => typeof n === 'string') : undefined,
                    }))
                    : [];
                return {
                    nodeId,
                    openProblems: problems,
                    angles: str(entry, 'angles'),
                    crossDomain: cross,
                    confidence: str(entry, 'confidence'),
                };
            });
            return applyDirections(atlasDir, entries);
        },
    });
    ctx.tools.register({
        name: 'field_atlas_fulltext',
        description: 'Fetch arXiv HTML for the atlas corpus, clean the article body, and write it to atlas.db. ' +
            'Creates paper_texts (one row per paper: status, chars, sections, cleaned_text, HTML/text hashes) and ' +
            'paper_texts_fts for full-text search. Default scope=representatives fetches up to three representative papers ' +
            'per node; scope=all walks the corpus. arXiv HTML is rate-limited to 3.2 s per request, so all 500 papers takes ' +
            'roughly 27 minutes. Papers without an HTML rendering are recorded as status=missing instead of failing the run; ' +
            'already-ok and missing rows are skipped on rerun unless refresh=true. Use field_atlas_query with ' +
            'paper_texts_fts to search the cleaned text.',
        parameters: {
            atlasDir: { type: 'string', required: true, description: 'Atlas root returned by field_atlas_build.' },
            scope: {
                type: 'string',
                description: 'representatives (default; up to 3 per node) or all papers in the corpus.',
            },
            limit: { type: 'number', description: 'Maximum papers attempted in this run (default 1200).' },
            refresh: { type: 'boolean', description: 'Re-fetch papers that already have status ok or missing.' },
            offline: { type: 'boolean', description: 'Use cache/ only; no network.' },
        },
        output: { schema: { type: 'string' }, render: (_args, value) => textOutput(String(value)) },
        timeoutMs: 1_800_000,
        isConcurrencySafe: () => false,
        presentCall: (args) => {
            const atlasDir = argField(args, 'atlasDir');
            const scope = argField(args, 'scope');
            return {
                card: 'generic',
                kind: 'search',
                title: `抓取 arXiv HTML 正文：${scope === 'all' ? '全部论文' : '代表论文'}`,
                rawInput: typeof atlasDir === 'string' ? atlasDir : undefined,
                locations: typeof atlasDir === 'string' ? [{ path: atlasDir }] : undefined,
            };
        },
        presentResult: (_args, result) => {
            const summary = firstLine(result);
            return { card: 'generic', title: summary ?? '正文已写入数据库' };
        },
        async execute(args, exec) {
            const record = args;
            const atlasDir = str(record, 'atlasDir');
            if (atlasDir === undefined)
                throw new Error('atlasDir is required');
            const rawScope = str(record, 'scope');
            const scope = rawScope === 'all' ? 'all' : 'representatives';
            const limit = num(record, 'limit');
            const result = await fetchAtlasFullText(atlasDir, {
                scope,
                limit,
                refresh: record.refresh === true,
                offline: record.offline === true,
                signal: exec.signal,
            });
            return result.summary;
        },
    });
    ctx.tools.register({
        name: 'field_atlas_query',
        description: 'Run a read-only SQL query against the atlas SQLite database (atlas.db) and return a text table. ' +
            'Tables: papers(id, title, year, published, primary_category, authors_json, doi, journal_ref, inspire_recid, ' +
            'citation_count, leaf_id, path), nodes(id, parent_id, depth, name, size, growth, citation_median, keywords_json, ' +
            'summary, note), citations(src, dst), signals(kind, a, b, score, detail), directions(node_id, open_problems_json, ' +
            'angles, cross_domain_json, confidence), papers_fts(id, title, abstract), paper_texts(paper_id, title, status, ' +
            'source_url, version, http_status, chars, sections, html_sha1, text_sha1, cleaned_text, sections_json, fetched_at, ' +
            'error), paper_texts_fts(paper_id, title, body) for full-text search of cleaned arXiv HTML. ' +
            'Only SELECT / WITH / EXPLAIN is accepted; results are capped by `limit`.',
        parameters: {
            atlasDir: { type: 'string', required: true, description: 'Atlas root containing atlas.db.' },
            sql: { type: 'string', required: true, description: 'A single read-only statement, e.g. "SELECT year, count(*) c FROM papers GROUP BY year ORDER BY year".' },
            limit: { type: 'integer', description: 'Maximum rows (default 100, max 1000).' },
        },
        output: { schema: { type: 'string' }, render: (_args, value) => textOutput(String(value)) },
        timeoutMs: 60_000,
        isConcurrencySafe: () => true,
        presentCall: (args) => {
            const sql = argField(args, 'sql');
            const atlasDir = argField(args, 'atlasDir');
            const compact = typeof sql === 'string' ? sql.replace(/\s+/g, ' ').slice(0, 80) : 'SQL';
            return {
                card: 'generic',
                kind: 'search',
                title: `查询：${compact}`,
                rawInput: typeof atlasDir === 'string' ? atlasDir : undefined,
                locations: typeof atlasDir === 'string' ? [{ path: atlasDir }] : undefined,
            };
        },
        presentResult: (_args, result) => {
            const summary = firstLine(result);
            return { card: 'generic', title: summary ?? '查询结果' };
        },
        async execute(args) {
            const record = args;
            const atlasDir = str(record, 'atlasDir');
            const sql = str(record, 'sql');
            if (atlasDir === undefined)
                throw new Error('atlasDir is required');
            if (sql === undefined)
                throw new Error('sql is required');
            return queryDatabase(atlasDir, sql, Math.round(num(record, 'limit') ?? 100));
        },
    });
    ctx.tools.register({
        name: 'field_atlas_inspect',
        description: 'Read one atlas node (or the top-level overview) with its evidence: keywords and c-TF-IDF scores, growth, ' +
            'citation statistics, three representative papers with abstract excerpts, rising terms, children, and any ' +
            'structural signal involving the node. This is the intended way to read the atlas: call it before labelling or ' +
            'writing directions instead of parsing tree.json/corpus.jsonl by hand, because it returns the exact evidence ids ' +
            'that field_atlas_directions accepts and keeps the reasoning traceable.',
        parameters: {
            atlasDir: { type: 'string', required: true, description: 'Atlas root.' },
            nodeId: { type: 'string', description: 'Node id (n003). Omit for the field overview.' },
        },
        output: { schema: { type: 'string' }, render: (_args, value) => textOutput(String(value)) },
        timeoutMs: 120_000,
        isConcurrencySafe: () => true,
        presentCall: (args) => {
            const atlasDir = argField(args, 'atlasDir');
            const nodeId = argField(args, 'nodeId');
            return {
                card: 'generic',
                kind: 'read',
                title: `读节点 ${typeof nodeId === 'string' ? nodeId : '（总览）'}`,
                rawInput: typeof atlasDir === 'string' ? atlasDir : undefined,
                locations: typeof atlasDir === 'string' ? [{ path: atlasDir }] : undefined,
            };
        },
        presentResult: (_args, result) => {
            const summary = firstLine(result);
            return { card: 'generic', title: summary ?? '节点证据' };
        },
        async execute(args) {
            const record = args;
            const atlasDir = str(record, 'atlasDir');
            if (atlasDir === undefined)
                throw new Error('atlasDir is required');
            return inspectAtlas(atlasDir, str(record, 'nodeId'));
        },
    });
    ctx.tools.register({
        name: 'field_atlas_verify',
        description: 'Check atlas integrity and provenance: unique/well-formed arXiv ids, every paper in exactly one leaf, ' +
            'representative membership, INSPIRE join agreement between arXiv and INSPIRE titles, citation counts, ' +
            'every internal wiki link resolving, label coverage, and how many leaves carry open problems. With online=true ' +
            'it also re-fetches a sample of papers from the live arXiv API and compares titles; that check is read-only and ' +
            'does not rewrite cache/.',
        parameters: {
            atlasDir: { type: 'string', required: true, description: 'Atlas root.' },
            online: { type: 'boolean', description: 'Also re-check sampled papers against the live arXiv API.' },
        },
        output: { schema: { type: 'string' }, render: (_args, value) => textOutput(String(value)) },
        timeoutMs: 300_000,
        isConcurrencySafe: () => true,
        presentCall: (args) => {
            const atlasDir = argField(args, 'atlasDir');
            const online = argField(args, 'online');
            return {
                card: 'generic',
                kind: 'search',
                title: online === true ? '核对（含在线回查）' : '核对',
                rawInput: typeof atlasDir === 'string' ? atlasDir : undefined,
                locations: typeof atlasDir === 'string' ? [{ path: atlasDir }] : undefined,
            };
        },
        presentResult: (_args, result) => {
            const summary = firstLine(result);
            return { card: 'generic', title: summary ?? '核对完成' };
        },
        async execute(args) {
            const record = args;
            const atlasDir = str(record, 'atlasDir');
            if (atlasDir === undefined)
                throw new Error('atlasDir is required');
            const report = await verifyAtlas(atlasDir, { online: record.online === true });
            return report.text;
        },
    });
}
