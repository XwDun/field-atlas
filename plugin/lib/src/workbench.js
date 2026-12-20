/**
 * Interactive workbench: one self-contained HTML artifact per atlas, plus the
 * same page served by DSH's webServer for the native right-sidebar tab.
 *
 * The browser code is plain JavaScript and the page has no external assets or
 * network dependency when opened from disk. Data is embedded at build time for
 * workbench.html; the DSH route leaves it empty and fetches the read-only API.
 */
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { applyDirections, applyLabels, inspectAtlas, verifyAtlas } from "./atlas.js";
import { openAtlasDb, queryAtlas, readAtlasDirections, readPaperTextStats, } from "./db.js";
import { readJson, writeText } from "./util.js";
const ASSET_DIR = dirname(fileURLToPath(import.meta.url));
export async function loadWorkbenchData(root) {
    const atlasRoot = resolve(root);
    const manifest = await readJson(join(atlasRoot, 'atlas.json'));
    const tree = await readJson(join(atlasRoot, 'tree.json'));
    const corpusText = await readFile(join(atlasRoot, 'corpus.jsonl'), 'utf8');
    const papers = corpusText.split('\n').filter((line) => line.trim().length > 0).map((line) => JSON.parse(line));
    const directions = [...readAtlasDirections(atlasRoot).values()];
    return {
        schema: 'field-atlas/workbench/1',
        root: atlasRoot,
        manifest,
        tree,
        papers: papers.map((paper) => ({
            id: paper.id,
            title: paper.title,
            published: paper.published,
            primaryCategory: paper.primaryCategory,
            citationCount: paper.inspire?.citationCount,
            leafId: tree.find((node) => node.children.length === 0 && node.papers.includes(paper.id))?.id,
        })),
        directions,
    };
}
function safeJson(value) {
    // The payload is inside a script element. Escaping "<" prevents an abstract or
    // title containing "</script>" from terminating it; U+2028/29 are escaped for
    // older script parsers as well.
    return JSON.stringify(value)
        .replace(/</g, '\\u003c')
        .replace(/\u2028/g, '\\u2028')
        .replace(/\u2029/g, '\\u2029');
}
export async function renderWorkbenchDocument(data, actionToken) {
    const [css, js] = await Promise.all([
        readFile(join(ASSET_DIR, 'workbench.css'), 'utf8'),
        readFile(join(ASSET_DIR, 'workbench.browser.js'), 'utf8'),
    ]);
    return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark">
<link rel="icon" href="data:,">
<title>Field Atlas · 交互式领域工作台</title>
<style>${css}</style>
</head>
<body>
<div id="app"><div class="boot">正在装载 Field Atlas…</div></div>
<script>window.__FIELD_ATLAS_DATA__=${data === null ? 'null' : safeJson(data)};window.__FIELD_ATLAS_ACTION__=${actionToken === undefined ? 'null' : safeJson(actionToken)};</script>
<script>${js}</script>
</body>
</html>
`;
}
/** Regenerate the portable, fully offline workbench next to review.md. */
export async function renderWorkbenchFile(root) {
    const target = join(root, 'workbench.html');
    await writeText(target, await renderWorkbenchDocument(await loadWorkbenchData(root)));
    return target;
}
function jsonResponse(value, status = 200) {
    return new Response(JSON.stringify(value), {
        status,
        headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
    });
}
function buildInput(value) {
    if (typeof value !== 'object' || value === null)
        throw new Error('请求必须是 JSON 对象');
    const body = value;
    const field = typeof body.field === 'string' ? body.field.trim() : '';
    if (!field)
        throw new Error('请填写研究方向');
    if (field.length > 300)
        throw new Error('研究方向不能超过 300 字');
    if (!Array.isArray(body.concepts))
        throw new Error('概念组必须是字符串数组');
    const concepts = body.concepts.filter((v) => typeof v === 'string').map((v) => v.trim()).filter(Boolean);
    if (concepts.length === 0 || concepts.length > 5)
        throw new Error('请填写 1–5 个英文概念组，每组一行');
    if (!Array.isArray(body.categories))
        throw new Error('categories 必须是字符串数组');
    const categories = body.categories.filter((v) => typeof v === 'string').map((v) => v.trim()).filter(Boolean);
    const from = typeof body.from === 'string' ? body.from : '';
    const to = typeof body.to === 'string' ? body.to : '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to))
        throw new Error('时间窗必须使用 YYYY-MM-DD');
    if (from > to)
        throw new Error('开始日期不能晚于结束日期');
    const requestedOut = typeof body.outDir === 'string' ? body.outDir.trim() : '';
    if (requestedOut && !isAbsolute(requestedOut))
        throw new Error('输出目录必须是绝对路径，或留空使用文档/FieldAtlas');
    const maxPapers = Number(body.maxPapers ?? 500);
    if (!Number.isFinite(maxPapers))
        throw new Error('论文上限必须是数字');
    const seed = Number(body.seed ?? 20261203);
    if (!Number.isFinite(seed))
        throw new Error('随机种子必须是数字');
    const autoDirections = body.autoDirections === true;
    return {
        options: {
            field,
            concepts,
            categories,
            from,
            to,
            outDir: requestedOut ? resolve(requestedOut) : join(homedir(), 'Documents', 'FieldAtlas'),
            maxPapers: Math.min(1200, Math.max(20, Math.round(maxPapers))),
            offline: body.offline === true,
            seed: Math.round(seed),
        },
        // Directions need node names; enabling them implies the labelling step.
        autoLabel: body.autoLabel === true || autoDirections,
        autoDirections,
        autoFullText: body.autoFullText === true,
    };
}
function publicFullTextJob(job) {
    return {
        id: job.id,
        root: job.root,
        status: job.status,
        stage: job.stage,
        detail: job.detail,
        result: job.result,
        error: job.error,
        elapsedMs: Date.now() - job.createdAt,
    };
}
function fullTextStatus(root) {
    const db = openAtlasDb(root);
    try {
        const stats = readPaperTextStats(db);
        const total = db.prepare('SELECT count(*) c FROM papers').get().c;
        const rows = db.prepare(`SELECT paper_id, title, status, chars, sections, source_url, error, fetched_at
       FROM paper_texts
       ORDER BY CASE status WHEN 'missing' THEN 0 WHEN 'error' THEN 1 ELSE 2 END, paper_id
       LIMIT 500`).all();
        return { root, papers: total, ...stats, rows };
    }
    finally {
        db.close();
    }
}
async function mergedLabelEntries(root, entries) {
    const tree = await readJson(join(root, 'tree.json'));
    const merged = new Map();
    for (const node of tree) {
        if (node.label === undefined)
            continue;
        merged.set(node.id, {
            nodeId: node.id,
            name: node.label.name,
            summary: node.label.summary,
            note: node.label.note,
        });
    }
    for (const entry of entries) {
        const previous = merged.get(entry.nodeId);
        merged.set(entry.nodeId, {
            nodeId: entry.nodeId,
            name: entry.name ?? previous?.name,
            summary: entry.summary ?? previous?.summary,
            note: entry.note ?? previous?.note,
        });
    }
    return [...merged.values()];
}
function publicJob(job) {
    return {
        id: job.id,
        field: job.field,
        status: job.status,
        stage: job.stage,
        detail: job.detail,
        root: job.root,
        error: job.error,
        papers: job.papers,
        nodes: job.nodes,
        leaves: job.leaves,
        labelled: job.labelled,
        directed: job.directed,
        leafTotal: job.leafTotal,
        fullTextOk: job.fullTextOk,
        fullTextTotal: job.fullTextTotal,
        fullTextChars: job.fullTextChars,
        warning: job.warning,
        elapsedMs: Date.now() - job.createdAt,
    };
}
/** Host routes for the workbench. Atlas reads and explicit user-started builds share this page. */
export function registerWorkbenchRoutes(ctx, executeBuild, executeLabels, executeDirections, executeFullText) {
    const webServer = ctx.webServer;
    const jobs = new Map();
    const fulltextJobs = new Map();
    // DSH 0.2.2 resources admit GET/HEAD only. Mutating operations therefore use
    // explicit GET actions guarded by this per-page, unguessable capability token.
    const actionToken = randomUUID();
    function anyActive() {
        return [...jobs.values()].some((job) => job.status === 'queued' || job.status === 'running')
            || [...fulltextJobs.values()].some((job) => job.status === 'queued' || job.status === 'running');
    }
    function validRoot(root) {
        return root.trim().length > 0 && existsSync(join(root, 'atlas.json'));
    }
    function pruneJobs() {
        if (jobs.size <= 20)
            return;
        for (const job of jobs.values()) {
            if (job.status === 'queued' || job.status === 'running')
                continue;
            jobs.delete(job.id);
            if (jobs.size <= 12)
                break;
        }
    }
    function pruneFullTextJobs() {
        if (fulltextJobs.size <= 20)
            return;
        for (const job of fulltextJobs.values()) {
            if (job.status === 'queued' || job.status === 'running')
                continue;
            fulltextJobs.delete(job.id);
            if (fulltextJobs.size <= 12)
                break;
        }
    }
    const resource = async (request) => {
        const url = new URL(request.url);
        if (url.pathname === '/field-atlas/api/build') {
            if (request.method !== 'GET' && request.method !== 'HEAD')
                return jsonResponse({ error: 'method not allowed' }, 405);
            if (url.searchParams.get('op') === 'start') {
                if (url.searchParams.get('key') !== actionToken)
                    return jsonResponse({ error: '无效或过期的页面操作令牌，请刷新工作台。' }, 403);
                if (anyActive()) {
                    return jsonResponse({ error: '已有一个建图或正文任务正在运行；请先等待完成或取消该任务。' }, 409);
                }
                const payload = url.searchParams.get('payload') ?? '';
                if (payload.length > 65_536)
                    return jsonResponse({ error: '请求过大' }, 413);
                let parsed;
                try {
                    parsed = buildInput(JSON.parse(payload));
                }
                catch (error) {
                    return jsonResponse({ error: error instanceof Error ? error.message : String(error) }, 400);
                }
                const { options, autoLabel, autoDirections, autoFullText } = parsed;
                const controller = new AbortController();
                const now = Date.now();
                const job = {
                    id: randomUUID(), field: options.field, status: 'queued', stage: 'queued', detail: '任务已进入队列',
                    createdAt: now, updatedAt: now, controller,
                };
                jobs.set(job.id, job);
                pruneJobs();
                void (async () => {
                    job.status = 'running';
                    job.stage = 'prepare';
                    job.detail = '正在启动构建';
                    job.updatedAt = Date.now();
                    try {
                        const result = await executeBuild({
                            ...options,
                            signal: controller.signal,
                            onProgress: (stage, detail) => {
                                job.stage = stage;
                                job.detail = detail;
                                job.updatedAt = Date.now();
                            },
                        });
                        job.root = result.root;
                        job.papers = result.manifest.corpus.retrieved;
                        job.nodes = result.manifest.tree.nodes;
                        job.leaves = result.manifest.tree.leaves;
                        if (autoLabel) {
                            job.stage = 'label';
                            job.detail = '图谱已生成，正在调用当前默认模型撰写名称与概述';
                            job.updatedAt = Date.now();
                            try {
                                if (!executeLabels)
                                    throw new Error('当前环境没有可用的模型标注服务');
                                const labelled = await executeLabels(result.root, controller.signal, (stage, detail) => {
                                    job.stage = stage;
                                    job.detail = detail;
                                    job.updatedAt = Date.now();
                                });
                                job.labelled = labelled.applied;
                            }
                            catch (error) {
                                job.warning = `${controller.signal.aborted ? '自动标注已取消' : '自动标注失败'}：${error instanceof Error ? error.message : String(error)}；图谱已保留，可稍后重试。`;
                                job.updatedAt = Date.now();
                            }
                        }
                        if (autoDirections) {
                            if (!job.labelled) {
                                job.warning = `${job.warning ? `${job.warning} ` : ''}方向分析已跳过：节点名称未生成。`;
                            }
                            else if (!executeDirections) {
                                job.warning = `${job.warning ? `${job.warning} ` : ''}方向分析已跳过：当前环境没有可用的模型服务。`;
                            }
                            else {
                                job.stage = 'directions';
                                job.detail = '正在为每个叶子方向撰写 open problems 与跨领域连接（可能需要数分钟）';
                                job.updatedAt = Date.now();
                                try {
                                    const directed = await executeDirections(result.root, controller.signal, (stage, detail) => {
                                        job.stage = stage;
                                        job.detail = detail;
                                        job.updatedAt = Date.now();
                                    });
                                    job.directed = directed.applied;
                                    job.leafTotal = directed.total;
                                    if (directed.failed.length > 0) {
                                        job.warning = `${job.warning ? `${job.warning} ` : ''}方向分析完成 ${directed.applied}/${directed.total}，未完成：${directed.failed.join('、')}；重新运行可补齐。`;
                                    }
                                }
                                catch (error) {
                                    job.warning = `${job.warning ? `${job.warning} ` : ''}${controller.signal.aborted ? '方向分析已取消' : '方向分析未完成'}：${error instanceof Error ? error.message : String(error)}；图谱与节点概述已保留，可重新运行补齐。`;
                                    job.updatedAt = Date.now();
                                }
                            }
                        }
                        if (autoFullText) {
                            if (!executeFullText) {
                                job.warning = `${job.warning ? `${job.warning} ` : ''}正文抓取已跳过：当前环境没有可用的正文抓取服务。`;
                            }
                            else {
                                job.stage = 'fulltext';
                                job.detail = '正在抓取代表论文的 arXiv HTML 正文并写入数据库（约 2–4 分钟）';
                                job.updatedAt = Date.now();
                                try {
                                    const full = await executeFullText(result.root, { scope: 'representatives' }, controller.signal, (stage, detail) => {
                                        job.stage = stage;
                                        job.detail = detail;
                                        job.updatedAt = Date.now();
                                    });
                                    job.fullTextOk = full.ok;
                                    job.fullTextTotal = full.selected;
                                    job.fullTextChars = full.chars;
                                    if (full.errors > 0 || full.missing > 0) {
                                        job.warning = `${job.warning ? `${job.warning} ` : ''}正文入库完成 ${full.ok}/${full.selected}，${full.missing} 篇 arXiv 无 HTML，${full.errors} 篇抓取失败；可稍后重试。`;
                                    }
                                }
                                catch (error) {
                                    if (controller.signal.aborted)
                                        throw error;
                                    job.warning = `${job.warning ? `${job.warning} ` : ''}正文抓取未完成：${error instanceof Error ? error.message : String(error)}；图谱与已有正文已保留。`;
                                    job.updatedAt = Date.now();
                                }
                            }
                        }
                        job.status = 'done';
                        job.stage = 'done';
                        const generated = ['图谱'];
                        if (job.labelled)
                            generated.push(`${job.labelled} 个节点概述`);
                        if (job.directed && job.leafTotal !== undefined)
                            generated.push(`${job.directed}/${job.leafTotal} 个方向`);
                        if (job.fullTextOk !== undefined)
                            generated.push(`${job.fullTextOk}/${job.fullTextTotal} 篇正文`);
                        job.detail = job.warning
                            ? '图谱已生成；部分步骤未完成'
                            : `${generated.join('、')}已生成，正在载入工作台`;
                        job.updatedAt = Date.now();
                    }
                    catch (error) {
                        job.status = controller.signal.aborted || (error instanceof Error && error.name === 'AbortError') ? 'cancelled' : 'error';
                        job.stage = job.status;
                        job.detail = job.status === 'cancelled' ? '任务已取消' : '构建失败';
                        job.error = error instanceof Error ? error.message : String(error);
                        job.updatedAt = Date.now();
                    }
                })();
                return jsonResponse({ jobId: job.id }, 202);
            }
            const id = url.searchParams.get('id') ?? '';
            const job = jobs.get(id);
            if (!job)
                return jsonResponse({ error: '构建任务不存在或已被清理' }, 404);
            if (url.searchParams.get('op') === 'cancel') {
                if (url.searchParams.get('key') !== actionToken)
                    return jsonResponse({ error: '无效或过期的页面操作令牌，请刷新工作台。' }, 403);
                if (job.status !== 'queued' && job.status !== 'running')
                    return jsonResponse({ error: '任务已经结束' }, 409);
                job.stage = 'cancelling';
                job.detail = '正在取消；将在当前请求或阶段边界停止';
                job.updatedAt = Date.now();
                job.controller.abort(new Error('用户在工作台取消了构建'));
                return jsonResponse(publicJob(job), 202);
            }
            if (request.method === 'GET' || request.method === 'HEAD')
                return jsonResponse(publicJob(job));
            return jsonResponse({ error: 'method not allowed' }, 405);
        }
        if (url.pathname === '/field-atlas/api/label') {
            if (request.method !== 'GET' && request.method !== 'HEAD')
                return jsonResponse({ error: 'method not allowed' }, 405);
            if (url.searchParams.get('op') !== 'save')
                return jsonResponse({ error: 'unknown label operation' }, 400);
            if (url.searchParams.get('key') !== actionToken)
                return jsonResponse({ error: '无效或过期的页面操作令牌，请刷新工作台。' }, 403);
            const root = url.searchParams.get('root') ?? '';
            const payload = url.searchParams.get('payload') ?? '';
            if (!validRoot(root))
                return jsonResponse({ error: '图谱目录不存在或缺少 atlas.json' }, 400);
            if (anyActive())
                return jsonResponse({ error: '建图或正文任务正在运行；请等待完成后再改标注。' }, 409);
            if (payload.length > 262_144)
                return jsonResponse({ error: '标注请求过大' }, 413);
            let raw;
            try {
                raw = JSON.parse(payload);
            }
            catch {
                return jsonResponse({ error: '标注请求不是合法 JSON' }, 400);
            }
            if (!Array.isArray(raw) || raw.length === 0 || raw.length > 200) {
                return jsonResponse({ error: '标注请求必须是 1–200 条记录的数组' }, 400);
            }
            const entries = [];
            for (const item of raw) {
                if (typeof item !== 'object' || item === null)
                    return jsonResponse({ error: '标注条目必须是对象' }, 400);
                const entry = item;
                const nodeId = typeof entry.nodeId === 'string' ? entry.nodeId.trim() : '';
                if (!nodeId)
                    return jsonResponse({ error: '标注条目缺少 nodeId' }, 400);
                const name = typeof entry.name === 'string' ? entry.name.trim().slice(0, 120) : undefined;
                if (name !== undefined && name.length === 0)
                    return jsonResponse({ error: `节点 ${nodeId} 的名称不能为空` }, 400);
                entries.push({
                    nodeId,
                    name,
                    summary: typeof entry.summary === 'string' ? entry.summary.trim().slice(0, 20_000) : undefined,
                    note: typeof entry.note === 'string' ? entry.note.trim().slice(0, 4_000) : undefined,
                });
            }
            try {
                const merged = await mergedLabelEntries(root, entries);
                return jsonResponse({ ok: true, text: await applyLabels(root, merged) });
            }
            catch (error) {
                return jsonResponse({ error: `写入标注失败：${error instanceof Error ? error.message : String(error)}` }, 400);
            }
        }
        if (url.pathname === '/field-atlas/api/directions') {
            if (request.method !== 'GET' && request.method !== 'HEAD')
                return jsonResponse({ error: 'method not allowed' }, 405);
            if (url.searchParams.get('op') !== 'save')
                return jsonResponse({ error: 'unknown directions operation' }, 400);
            if (url.searchParams.get('key') !== actionToken)
                return jsonResponse({ error: '无效或过期的页面操作令牌，请刷新工作台。' }, 403);
            const root = url.searchParams.get('root') ?? '';
            const payload = url.searchParams.get('payload') ?? '';
            if (!validRoot(root))
                return jsonResponse({ error: '图谱目录不存在或缺少 atlas.json' }, 400);
            if (anyActive())
                return jsonResponse({ error: '建图或正文任务正在运行；请等待完成后再改方向。' }, 409);
            if (payload.length > 262_144)
                return jsonResponse({ error: '方向请求过大' }, 413);
            let raw;
            try {
                raw = JSON.parse(payload);
            }
            catch {
                return jsonResponse({ error: '方向请求不是合法 JSON' }, 400);
            }
            if (!Array.isArray(raw) || raw.length === 0 || raw.length > 50) {
                return jsonResponse({ error: '方向请求必须是 1–50 条记录的数组' }, 400);
            }
            const entries = [];
            for (const item of raw) {
                if (typeof item !== 'object' || item === null)
                    return jsonResponse({ error: '方向条目必须是对象' }, 400);
                const entry = item;
                const nodeId = typeof entry.nodeId === 'string' ? entry.nodeId.trim() : '';
                if (!nodeId)
                    return jsonResponse({ error: '方向条目缺少 nodeId' }, 400);
                const openProblems = Array.isArray(entry.openProblems)
                    ? entry.openProblems.filter((v) => typeof v === 'string').map((v) => v.trim().slice(0, 4_000)).filter(Boolean).slice(0, 10)
                    : [];
                const crossDomain = Array.isArray(entry.crossDomain)
                    ? entry.crossDomain.flatMap((value) => {
                        if (typeof value !== 'object' || value === null)
                            return [];
                        const cross = value;
                        const domain = typeof cross.domain === 'string' ? cross.domain.trim().slice(0, 160) : '';
                        const bridge = typeof cross.bridge === 'string' ? cross.bridge.trim().slice(0, 4_000) : '';
                        if (!domain || !bridge)
                            return [];
                        return [{
                                domain,
                                bridge,
                                nodeIds: Array.isArray(cross.nodeIds) ? cross.nodeIds.filter((v) => typeof v === 'string').slice(0, 20) : undefined,
                                papers: Array.isArray(cross.papers) ? cross.papers.filter((v) => typeof v === 'string').slice(0, 30) : undefined,
                            }];
                    }).slice(0, 12)
                    : [];
                entries.push({
                    nodeId,
                    openProblems,
                    angles: typeof entry.angles === 'string' ? entry.angles.trim().slice(0, 8_000) : undefined,
                    crossDomain,
                    confidence: entry.confidence === 'grounded' ? 'grounded' : 'tentative',
                });
            }
            try {
                return jsonResponse({ ok: true, text: await applyDirections(root, entries) });
            }
            catch (error) {
                return jsonResponse({ error: `写入方向失败：${error instanceof Error ? error.message : String(error)}` }, 400);
            }
        }
        if (url.pathname === '/field-atlas/api/query') {
            if (request.method !== 'GET' && request.method !== 'HEAD')
                return jsonResponse({ error: 'method not allowed' }, 405);
            const root = url.searchParams.get('root') ?? '';
            const sql = url.searchParams.get('sql') ?? '';
            if (!validRoot(root))
                return jsonResponse({ error: '图谱目录不存在或缺少 atlas.json' }, 400);
            if (!sql.trim())
                return jsonResponse({ error: '请提供 atlasDir 与 SQL' }, 400);
            const limit = Math.min(1_000, Math.max(1, Number(url.searchParams.get('limit') ?? 100) || 100));
            const db = openAtlasDb(root);
            try {
                return jsonResponse(queryAtlas(db, sql, limit));
            }
            catch (error) {
                return jsonResponse({ error: error instanceof Error ? error.message : String(error) }, 400);
            }
            finally {
                db.close();
            }
        }
        if (url.pathname === '/field-atlas/api/inspect') {
            if (request.method !== 'GET' && request.method !== 'HEAD')
                return jsonResponse({ error: 'method not allowed' }, 405);
            const root = url.searchParams.get('root') ?? '';
            const node = url.searchParams.get('node') ?? undefined;
            if (!validRoot(root))
                return jsonResponse({ error: '图谱目录不存在或缺少 atlas.json' }, 400);
            try {
                return jsonResponse({ text: await inspectAtlas(root, node) });
            }
            catch (error) {
                return jsonResponse({ error: error instanceof Error ? error.message : String(error) }, 400);
            }
        }
        if (url.pathname === '/field-atlas/api/verify') {
            if (request.method !== 'GET' && request.method !== 'HEAD')
                return jsonResponse({ error: 'method not allowed' }, 405);
            const root = url.searchParams.get('root') ?? '';
            if (!validRoot(root))
                return jsonResponse({ error: '图谱目录不存在或缺少 atlas.json' }, 400);
            try {
                return jsonResponse(await verifyAtlas(root, { online: url.searchParams.get('online') === '1' }));
            }
            catch (error) {
                return jsonResponse({ error: error instanceof Error ? error.message : String(error) }, 400);
            }
        }
        if (url.pathname === '/field-atlas/api/fulltext') {
            if (request.method !== 'GET' && request.method !== 'HEAD')
                return jsonResponse({ error: 'method not allowed' }, 405);
            if (url.searchParams.get('op') === 'start') {
                if (url.searchParams.get('key') !== actionToken)
                    return jsonResponse({ error: '无效或过期的页面操作令牌，请刷新工作台。' }, 403);
                if (anyActive())
                    return jsonResponse({ error: '已有建图或正文任务正在运行；请先等待完成或取消。' }, 409);
                if (!executeFullText)
                    return jsonResponse({ error: '当前环境没有正文抓取服务' }, 503);
                const root = url.searchParams.get('root') ?? '';
                if (!existsSync(join(root, 'atlas.json')))
                    return jsonResponse({ error: '图谱目录不存在或缺少 atlas.json' }, 400);
                const scope = url.searchParams.get('scope') === 'all' ? 'all' : 'representatives';
                const limitRaw = Number(url.searchParams.get('limit') ?? 1200);
                const limit = Number.isFinite(limitRaw) ? Math.min(1_200, Math.max(1, Math.round(limitRaw))) : 1_200;
                const controller = new AbortController();
                const now = Date.now();
                const job = {
                    id: randomUUID(), root, status: 'queued', stage: 'queued', detail: '正文任务已进入队列',
                    createdAt: now, updatedAt: now, controller,
                };
                fulltextJobs.set(job.id, job);
                pruneFullTextJobs();
                void (async () => {
                    job.status = 'running';
                    job.stage = 'fulltext';
                    job.detail = '正在抓取 arXiv HTML 并清洗入库';
                    job.updatedAt = Date.now();
                    try {
                        job.result = await executeFullText(root, {
                            scope,
                            limit,
                            refresh: url.searchParams.get('refresh') === '1',
                            offline: url.searchParams.get('offline') === '1',
                        }, controller.signal, (stage, detail) => {
                            job.stage = stage;
                            job.detail = detail;
                            job.updatedAt = Date.now();
                        });
                        job.status = 'done';
                        job.stage = 'done';
                        job.detail = job.result.attempted === 0
                            ? `本次没有新抓取：${job.result.selected} 篇已跳过`
                            : `正文入库完成：${job.result.attempted ?? job.result.ok}/${job.result.selected} 篇尝试，${job.result.ok} 篇可查询`;
                        job.updatedAt = Date.now();
                        job.updatedAt = Date.now();
                    }
                    catch (error) {
                        job.status = controller.signal.aborted || (error instanceof Error && error.name === 'AbortError') ? 'cancelled' : 'error';
                        job.stage = job.status;
                        job.detail = job.status === 'cancelled' ? '正文任务已取消' : '正文抓取失败';
                        job.error = error instanceof Error ? error.message : String(error);
                        job.updatedAt = Date.now();
                    }
                })();
                return jsonResponse({ jobId: job.id }, 202);
            }
            const id = url.searchParams.get('id') ?? '';
            if (id) {
                const job = fulltextJobs.get(id);
                if (!job)
                    return jsonResponse({ error: '正文任务不存在或已被清理' }, 404);
                if (url.searchParams.get('op') === 'cancel') {
                    if (url.searchParams.get('key') !== actionToken)
                        return jsonResponse({ error: '无效或过期的页面操作令牌，请刷新工作台。' }, 403);
                    if (job.status !== 'queued' && job.status !== 'running')
                        return jsonResponse({ error: '任务已经结束' }, 409);
                    job.stage = 'cancelling';
                    job.detail = '正在取消；将在当前请求边界停止';
                    job.updatedAt = Date.now();
                    job.controller.abort(new Error('用户在工作台取消了正文抓取'));
                    return jsonResponse(publicFullTextJob(job), 202);
                }
                return jsonResponse(publicFullTextJob(job));
            }
            const root = url.searchParams.get('root') ?? '';
            if (!existsSync(join(root, 'atlas.json')))
                return jsonResponse({ error: '图谱目录不存在或缺少 atlas.json' }, 400);
            try {
                return jsonResponse(fullTextStatus(root));
            }
            catch (error) {
                return jsonResponse({ error: error instanceof Error ? error.message : String(error) }, 400);
            }
        }
        if (url.pathname === '/field-atlas/api/atlas') {
            if (request.method !== 'GET')
                return jsonResponse({ error: 'method not allowed' }, 405);
            const root = url.searchParams.get('root');
            if (root === null || root.trim().length === 0) {
                return jsonResponse({ error: '请提供 atlasDir（包含 atlas.json 的目录）。' }, 400);
            }
            try {
                return jsonResponse(await loadWorkbenchData(root));
            }
            catch (error) {
                return jsonResponse({ error: `无法读取图谱：${error instanceof Error ? error.message : String(error)}` }, 400);
            }
        }
        if (url.pathname === '/field-atlas' || url.pathname === '/field-atlas/' || url.pathname === '/field-atlas/index.html') {
            return new Response(await renderWorkbenchDocument(null, actionToken), {
                headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' },
            });
        }
        return jsonResponse({ error: 'not found' }, 404);
    };
    // Science Space 0.11.12 exposes the plugin HTTP layer as Node
    // (req, res) handlers and exposes registerFetch for exact Fetch routes.
    // DeepSeek Harness 0.2.2 exposes register({ resource }) instead. Keep one
    // implementation and adapt the transport at the boundary.
    if (typeof webServer.registerFetch === 'function') {
        return webServer.register({
            kind: 'prefix',
            path: '/field-atlas',
            handler: (req, res) => {
                const headers = new Headers();
                for (const [name, value] of Object.entries(req.headers ?? {})) {
                    if (value === undefined)
                        continue;
                    headers.set(name, Array.isArray(value) ? value.join(', ') : String(value));
                }
                const request = new Request(new URL(req.url ?? '/field-atlas/', 'http://field-atlas.local'), {
                    method: req.method ?? 'GET',
                    headers,
                });
                void resource(request).then(async (response) => {
                    res.statusCode = response.status;
                    response.headers.forEach((value, name) => res.setHeader(name, value));
                    const bytes = req.method === 'HEAD' ? undefined : new Uint8Array(await response.arrayBuffer());
                    res.end(bytes);
                }).catch((error) => {
                    if (res.headersSent) {
                        res.end();
                        return;
                    }
                    res.statusCode = 500;
                    res.setHeader('content-type', 'application/json; charset=utf-8');
                    res.end(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }));
                });
            },
        });
    }
    return webServer.register({ kind: 'prefix', path: '/field-atlas', resource });
}
