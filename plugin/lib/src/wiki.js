import { round, yearOf } from "./util.js";
export function paperFile(id) {
    return `${id.replace(/[^A-Za-z0-9._-]/g, '_')}.md`;
}
function nodeById(ctx) {
    return new Map(ctx.tree.map((n) => [n.id, n]));
}
/** LLM label when present, otherwise the auto keyword name. */
function displayName(node) {
    return node.label?.name ?? node.name;
}
export function pathTo(node, nodes, base) {
    const parts = [];
    let cur = node;
    while (cur !== undefined) {
        parts.unshift(cur.id === 'n000' ? '∅ root' : `[${displayName(cur)}](nodes/${cur.id}.md)`);
        cur = cur.parent === null ? undefined : nodes.get(cur.parent);
    }
    return parts.join(' › ').replace(/\]\(nodes\//g, `](${base}nodes/`);
}
function yearBar(count, max, width = 24) {
    const n = max <= 0 ? 0 : Math.round((count / max) * width);
    return '█'.repeat(n);
}
function pct(x) {
    return `${round(x * 100, 1)}%`;
}
function authors(paper) {
    if (paper.authors.length <= 3)
        return paper.authors.join(', ');
    return `${paper.authors.slice(0, 3).join(', ')} et al.`;
}
function paperLink(paper, base) {
    const title = paper.title.replace(/\|/g, '\\|');
    return `[${title}](${base}papers/${paperFile(paper.id)})`;
}
function leafTable(ctx, base, nodes) {
    const leaves = ctx.tree.filter((n) => n.children.length === 0 && n.depth > 0);
    leaves.sort((a, b) => b.stats.size - a.stats.size);
    const rows = leaves.map((n) => {
        const kw = n.keywords.slice(0, 4).join(', ');
        const reps = n.representatives
            .map((id) => ctx.papers.get(id))
            .filter((p) => p !== undefined)
            .map((p) => `[${yearOf(p.published)}](${base}papers/${paperFile(p.id)})`)
            .join(' ');
        return `| [${displayName(n)}](${base}nodes/${n.id}.md) | ${n.stats.size} | ${n.stats.growth > 0 ? '+' : ''}${n.stats.growth.toFixed(2)} | ${n.stats.citationMedian.toFixed(1)} | ${kw} | ${reps} |`;
    });
    return [
        '| 细分方向 | 篇数 | 增长 | 被引中位数 | 关键词 | 代表年份 |',
        '| --- | ---: | ---: | ---: | --- | --- |',
        ...rows,
    ].join('\n');
}
function outline(ctx, base, node, nodes, depth = 0) {
    const line = depth === 0
        ? `${'  '.repeat(depth)}- [${displayName(node)}](${base}nodes/${node.id}.md) — ${node.stats.size} 篇`
        : `${'  '.repeat(depth)}- [${displayName(node)}](${base}nodes/${node.id}.md) — ${node.stats.size} 篇 · ${node.stats.growth > 0 ? '+' : ''}${node.stats.growth.toFixed(2)} 增长`;
    const out = [line];
    for (const childId of node.children) {
        const child = nodes.get(childId);
        if (child !== undefined)
            out.push(...outline(ctx, base, child, nodes, depth + 1));
    }
    return out;
}
export function renderIndex(ctx) {
    const base = '';
    const nodes = nodeById(ctx);
    const root = nodes.get(ctx.manifest.tree.rootId);
    const c = ctx.manifest.corpus;
    const lines = [];
    lines.push(`# ${c.field} — 知识树`);
    lines.push('');
    lines.push(`> ${c.retrieved} 篇 arXiv 论文（${c.from} → ${c.to}）；INSPIRE 匹配 ${c.inspireMatched} 篇，语料内引用边 ${c.citationEdges} 条；` +
        `时间窗内 arXiv 命中 ${c.arxivTotal} 条，本次按相关度取前 ${c.retrieved} 篇。`);
    lines.push('');
    lines.push('**检索式**');
    lines.push('');
    lines.push('```');
    lines.push(c.query);
    lines.push('```');
    lines.push('');
    lines.push('## 知识树');
    lines.push('');
    if (root !== undefined)
        lines.push(...outline(ctx, base, root, nodes));
    lines.push('');
    lines.push('## 细分方向（叶子节点）');
    lines.push('');
    lines.push(leafTable(ctx, base, nodes));
    lines.push('');
    lines.push('## 结构信号');
    lines.push('');
    const boundary = ctx.manifest.analysis.gaps.filter((g) => g.kind === 'boundary');
    const rising = ctx.manifest.analysis.gaps.filter((g) => g.kind === 'rising');
    const isolated = ctx.manifest.analysis.gaps.filter((g) => g.kind === 'isolated');
    if (boundary.length > 0) {
        lines.push('**主题相邻但引用稀少的边界**');
        lines.push('');
        for (const g of boundary) {
            const a = nodes.get(g.a);
            const b = g.b === undefined ? undefined : nodes.get(g.b);
            if (a === undefined || b === undefined)
                continue;
            lines.push(`- [${displayName(a)}](${base}nodes/${a.id}.md) ↔ [${displayName(b)}](${base}nodes/${b.id}.md)：${g.detail}`);
        }
        lines.push('');
    }
    if (ctx.manifest.analysis.citationLayer === 'unavailable') {
        lines.push(`**引用层未启用**：INSPIRE 仅覆盖 ${pct(ctx.manifest.analysis.citationCoverage)} 的论文（${ctx.manifest.analysis.citationEdges} 条语料内引用边），不足以判断方向之间的引用耦合，因此不报告边界与“未被吸收”信号。`);
        lines.push('');
    }
    if (rising.length > 0) {
        lines.push('**近两年词频上升**');
        lines.push('');
        for (const g of rising) {
            const a = nodes.get(g.a);
            if (a === undefined)
                continue;
            lines.push(`- [${displayName(a)}](${base}nodes/${a.id}.md)：${g.detail}`);
        }
        lines.push('');
    }
    if (isolated.length > 0) {
        lines.push('**中心但尚未被语料内引用的新工作**');
        lines.push('');
        for (const g of isolated)
            lines.push(`- ${g.detail}`);
        lines.push('');
    }
    lines.push('## 怎么读这张图');
    lines.push('');
    lines.push('- 每个节点是 TF-IDF 余弦空间里的一块连续区域，不是预先设定的分类；节点名来自 LLM 标注，关键词来自类内 TF-IDF，可与论文原文核对。');
    lines.push('- “增长”= 最近两年年均篇数 ÷ 整个时间窗年均篇数 − 1；正值表示该方向在加速。');
    const spanYears = yearOf(`${c.to}T00:00:00Z`) - yearOf(`${c.from}T00:00:00Z`) + 1;
    if (spanYears <= 3) {
        lines.push(`- 本次时间窗只有 ${spanYears} 年，“最近两年”覆盖了其中大部分，增长值主要反映领域整体扩张，不宜用于方向之间的比较。`);
    }
    lines.push('- “被引中位数”只用 INSPIRE 能匹配到的论文，覆盖率见页首；覆盖率低时不要把它当作领域影响力排序。');
    lines.push('- 引用边来自 INSPIRE 的参考文献记录，只保留语料内部边；跨簇边少说明两个方向在文献中尚未互相引用，不等同于没有关系。');
    lines.push('');
    lines.push(`生成时间 ${ctx.manifest.createdAt} · [完整树](tree.md) · [年度分布](timeline.md) · [引用结构](graph.md)`);
    lines.push('');
    return lines.join('\n');
}
export function renderTreePage(ctx) {
    const nodes = nodeById(ctx);
    const root = nodes.get(ctx.manifest.tree.rootId);
    const lines = [`# 完整知识树`, '', `${ctx.manifest.tree.nodes} 个节点 · 最大深度 ${ctx.manifest.tree.maxDepth}`, ''];
    if (root !== undefined)
        lines.push(...outline(ctx, '', root, nodes));
    lines.push('');
    return lines.join('\n');
}
export function renderNodePage(node, ctx) {
    const base = '../';
    const nodes = nodeById(ctx);
    const lines = [];
    lines.push(`# ${node.label?.name ?? node.name}`);
    lines.push('');
    lines.push(`> 节点 \`${node.id}\` · 父节点 ${node.parent === null ? '—' : `[${displayName(nodes.get(node.parent))}](${base}nodes/${node.parent}.md)`} · ${node.stats.size} 篇（${pct(node.stats.share)}）`);
    lines.push('');
    lines.push(node.label?.summary ?? autoSummary(node, ctx));
    lines.push('');
    if (node.label?.note !== undefined && node.label.note.length > 0) {
        lines.push('**标注者补充**');
        lines.push('');
        lines.push(node.label.note);
        lines.push('');
    }
    if (node.children.length > 0) {
        lines.push('## 子方向');
        lines.push('');
        for (const childId of node.children) {
            const child = nodes.get(childId);
            if (child === undefined)
                continue;
            lines.push(`- [${displayName(child)}](${base}nodes/${child.id}.md) — ${child.stats.size} 篇 · ${child.stats.growth > 0 ? '+' : ''}${child.stats.growth.toFixed(2)} 增长 · ${child.keywords.slice(0, 5).join(', ')}`);
        }
        lines.push('');
    }
    lines.push('## 关键词（类内 TF-IDF）');
    lines.push('');
    lines.push('| 词 | 权重 |');
    lines.push('| --- | ---: |');
    node.keywords.forEach((kw, i) => lines.push(`| ${kw} | ${node.keywordScores[i]?.toFixed(3) ?? ''} |`));
    lines.push('');
    lines.push('## 结构指标');
    lines.push('');
    lines.push('| 指标 | 值 |');
    lines.push('| --- | ---: |');
    lines.push(`| 篇数 | ${node.stats.size} |`);
    lines.push(`| 增长 | ${node.stats.growth > 0 ? '+' : ''}${node.stats.growth.toFixed(2)} |`);
    lines.push(`| 平均年龄（年） | ${node.stats.meanAge.toFixed(1)} |`);
    lines.push(`| 语料内平均被引 | ${node.stats.meanInternalCitations.toFixed(2)} |`);
    lines.push(`| INSPIRE 被引（中位数 / 均值） | ${node.stats.citationMedian.toFixed(1)} / ${node.stats.meanCitations.toFixed(1)} |`);
    lines.push(`| 类内聚度（到质心余弦） | ${node.stats.cohesion.toFixed(3)} |`);
    lines.push(`| 划分轮廓系数 | ${node.stats.silhouette.toFixed(3)} |`);
    lines.push('');
    const years = node.stats.years;
    const maxYear = Math.max(...years.map((y) => y.count), 1);
    lines.push('## 年度分布');
    lines.push('');
    lines.push('| 年份 | 篇数 | |');
    lines.push('| --- | ---: | --- |');
    for (const y of years)
        lines.push(`| ${y.year} | ${y.count} | ${yearBar(y.count, maxYear)} |`);
    lines.push('');
    if (node.risingTerms.length > 0) {
        lines.push('## 上升词');
        lines.push('');
        lines.push('| 词 | 近期篇数 | 早期篇数 | 份额变化 |');
        lines.push('| --- | ---: | ---: | ---: |');
        for (const t of node.risingTerms)
            lines.push(`| ${t.term} | ${t.recent} | ${t.earlier} | +${t.score.toFixed(3)} |`);
        lines.push('');
    }
    if (node.representatives.length > 0) {
        lines.push('## 代表论文');
        lines.push('');
        for (const id of node.representatives) {
            const paper = ctx.papers.get(id);
            if (paper === undefined)
                continue;
            lines.push(`- ${paperLink(paper, base)} — ${authors(paper)} (${yearOf(paper.published)})${paper.inspire !== undefined ? ` · 被引 ${paper.inspire.citationCount}` : ''}`);
        }
        lines.push('');
    }
    lines.push('## 全部论文');
    lines.push('');
    const inNode = node.papers
        .map((id) => ctx.papers.get(id))
        .filter((p) => p !== undefined)
        .sort((a, b) => b.published.localeCompare(a.published));
    for (const paper of inNode) {
        lines.push(`- ${paper.published.slice(0, 10)} · ${paperLink(paper, base)}`);
    }
    lines.push('');
    return lines.join('\n');
}
function autoSummary(node, ctx) {
    const reps = node.representatives
        .map((id) => ctx.papers.get(id))
        .filter((p) => p !== undefined);
    const names = reps.map((p) => `“${p.title}”`).slice(0, 2).join('、');
    const span = node.stats.years.filter((y) => y.count > 0);
    const spanText = span.length === 0 ? '' : `${span[0].year}–${span[span.length - 1].year}`;
    return [
        `该节点汇集 ${node.stats.size} 篇论文（${spanText}），关键词为 ${node.keywords.slice(0, 5).join('、')}。`,
        names.length > 0 ? `按与簇质心的接近程度，代表工作包括 ${names}。` : '',
        node.stats.growth > 0.2
            ? `近两年发文速度为时间窗均值的 ${(1 + node.stats.growth).toFixed(1)} 倍，属于加速方向。`
            : node.stats.growth < -0.2
                ? `近两年发文速度低于时间窗均值，方向趋于稳定。`
                : '',
    ]
        .filter((s) => s.length > 0)
        .join('');
}
export function renderPaperPage(paper, ctx) {
    const base = '../';
    const nodes = nodeById(ctx);
    const leaf = ctx.tree
        .filter((n) => n.papers.includes(paper.id) && n.children.length === 0 && n.depth > 0)
        .sort((a, b) => a.stats.size - b.stats.size)[0];
    const lines = [];
    lines.push(`# ${paper.title}`);
    lines.push('');
    lines.push(`- arXiv: [${paper.id}](https://arxiv.org/abs/${paper.id})${paper.doi === undefined ? '' : ` · DOI [${paper.doi}](https://doi.org/${paper.doi})`}`);
    lines.push(`- 作者: ${paper.authors.join(', ')}`);
    lines.push(`- 提交: ${paper.published.slice(0, 10)} · 主分类 \`${paper.primaryCategory}\` · 分类 ${paper.categories.map((c) => `\`${c}\``).join(' ')}`);
    if (paper.journalRef !== undefined)
        lines.push(`- 期刊: ${paper.journalRef}`);
    if (paper.inspire !== undefined) {
        lines.push(`- INSPIRE: [recid ${paper.inspire.recid}](https://inspirehep.net/literature/${paper.inspire.recid}) · 总被引 ${paper.inspire.citationCount} · 本文引用语料内 ${paper.inspire.cites.length} 篇 · 被语料内 ${paper.inspire.citedBy.length} 篇引用`);
    }
    else {
        lines.push('- INSPIRE: 未匹配到记录（该领域可能不在 INSPIRE 收录范围内）');
    }
    if (leaf !== undefined)
        lines.push(`- 归属: ${pathTo(leaf, nodes, base)}`);
    lines.push('');
    lines.push('## 摘要');
    lines.push('');
    lines.push(paper.abstract);
    lines.push('');
    return lines.join('\n');
}
export function renderTimeline(ctx) {
    const base = '';
    const top = ctx.tree.filter((n) => n.depth === 1).sort((a, b) => b.stats.size - a.stats.size);
    const years = [...new Set(top.flatMap((n) => n.stats.years.map((y) => y.year)))].sort((a, b) => a - b);
    const lines = [`# 年度分布`, '', `${years[0]}–${years[years.length - 1]}，按一级节点统计。`, ''];
    lines.push(`| 年份 | ${top.map((n) => `[${displayName(n)}](${base}nodes/${n.id}.md)`).join(' | ')} | 合计 |`);
    lines.push(`| --- | ${top.map(() => '---:').join(' | ')} | ---: |`);
    for (const y of years) {
        const cells = top.map((n) => String(n.stats.years.find((b) => b.year === y)?.count ?? 0));
        const total = cells.reduce((s, c) => s + Number(c), 0);
        lines.push(`| ${y} | ${cells.join(' | ')} | ${total} |`);
    }
    lines.push('');
    return lines.join('\n');
}
export function renderGraph(ctx) {
    const nodes = nodeById(ctx);
    const lines = [`# 引用结构`, '', `语料内引用边 ${ctx.manifest.analysis.citationEdges} 条，其中跨一级节点 ${ctx.manifest.analysis.crossClusterEdges} 条。`, ''];
    const byCluster = new Map();
    for (const n of ctx.tree.filter((t) => t.depth === 1)) {
        const inCorpus = n.papers
            .map((id) => ctx.papers.get(id))
            .filter((p) => p !== undefined && p.inspire !== undefined);
        const cited = inCorpus.reduce((s, p) => s + (p.inspire?.citedBy.length ?? 0), 0);
        byCluster.set(n.id, cited);
    }
    lines.push('## 语料内被引最多的一级节点');
    lines.push('');
    lines.push('| 节点 | 语料内被引总次数 |');
    lines.push('| --- | ---: |');
    for (const [id, count] of [...byCluster.entries()].sort((a, b) => b[1] - a[1])) {
        lines.push(`| [${displayName(nodes.get(id))}](nodes/${id}.md) | ${count} |`);
    }
    lines.push('');
    const mostCited = [...ctx.papers.values()]
        .filter((p) => p.inspire !== undefined)
        .sort((a, b) => (b.inspire?.citedBy.length ?? 0) - (a.inspire?.citedBy.length ?? 0))
        .slice(0, 20);
    lines.push('## 语料内被引最多的论文');
    lines.push('');
    for (const p of mostCited) {
        lines.push(`- [${p.title}](papers/${paperFile(p.id)}) — 语料内被引 ${p.inspire?.citedBy.length ?? 0} · 总被引 ${p.inspire?.citationCount ?? 0}`);
    }
    lines.push('');
    return lines.join('\n');
}
