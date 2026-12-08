function signed(value) {
    return `${value >= 0 ? '+' : ''}${value.toFixed(2)}`;
}
function median(values) {
    if (values.length === 0)
        return null;
    const sorted = [...values].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}
function paperLine(paper) {
    if (paper === undefined)
        return null;
    const year = paper.published.slice(0, 4);
    const cites = paper.inspire?.citationCount;
    const citeText = cites === undefined ? '' : ` · ${cites} cites`;
    return `${paper.title}（${year}${citeText}）— arXiv:${paper.id}`;
}
export function renderReview(ctx) {
    const { manifest, tree, papers, directions } = ctx;
    const c = manifest.corpus;
    const top = tree.filter((n) => n.depth === 1).sort((a, b) => b.stats.size - a.stats.size);
    const leaves = tree.filter((n) => n.children.length === 0 && n.depth > 0);
    const nameOf = new Map(tree.map((n) => [n.id, n.label?.name ?? n.name]));
    const leafOf = (node) => {
        if (node.children.length === 0)
            return [node];
        return node.children.flatMap((id) => {
            const child = tree.find((n) => n.id === id);
            return child === undefined ? [] : leafOf(child);
        });
    };
    const allCitations = [...papers.values()]
        .map((p) => p.inspire?.citationCount)
        .filter((v) => typeof v === 'number');
    const corpusMedian = median(allCitations);
    const filled = leaves.filter((l) => directions.has(l.id)).length;
    const lines = [];
    lines.push(`# ${c.field}：细分方向综述`);
    lines.push('');
    lines.push(`> 语料：arXiv ${c.from} → ${c.to}，保留 ${c.retrieved} 篇（arXiv 命中 ${c.arxivTotal}）；INSPIRE 覆盖 ${c.inspireMatched}/${c.retrieved}，语料内引用 ${c.citationEdges} 条。`);
    lines.push(`> 结构：TF-IDF + 球面 k-means 层次划分，${manifest.tree.nodes} 个节点 / ${manifest.tree.leaves} 个细分方向，种子 ${manifest.tree.seed}；引用层${manifest.analysis.citationLayer === 'inspire' ? '启用' : '未启用'}（覆盖率 ${(manifest.analysis.citationCoverage * 100).toFixed(0)}%）。`);
    lines.push(`> 分析覆盖：${filled}/${leaves.length} 个细分方向已写入 open problems 与交叉判断${filled < leaves.length ? '，其余标注为待补充' : ''}。生成时间 ${new Date().toISOString().slice(0, 16).replace('T', ' ')}。`);
    lines.push('');
    lines.push('## 0. 怎么读');
    lines.push('');
    lines.push('- 「数据观察」由插件从语料计算，条目可回溯到论文；「Open problems」「思考」「交叉」由模型基于同一批数据写成，末尾标注把握程度。');
    lines.push('- 括号里的 `n003` 是节点编号，对应 `wiki/nodes/n003.md`；`arXiv:2401.00001` 对应 `wiki/papers/2401.00001.md`。');
    lines.push('- 增长值是「近两年发文速率 / 全窗平均速率 − 1」，只在 ≥4 年窗口下可比；≤3 年窗口下不要用它比较方向。');
    lines.push('');
    lines.push('## 1. 领域地图');
    lines.push('');
    lines.push('| 一级方向 | 节点 | 篇数 | 增长 | 被引中位数 | 关键词 |');
    lines.push('| --- | --- | ---: | ---: | ---: | --- |');
    for (const node of top) {
        lines.push(`| ${nameOf.get(node.id)} | ${node.id} | ${node.stats.size} | ${signed(node.stats.growth)} | ${node.stats.citationMedian} | ${node.keywords.slice(0, 4).join('、')} |`);
    }
    lines.push('');
    lines.push('![领域构成](figures/tree.svg)');
    lines.push('');
    lines.push('## 2. 细分方向');
    lines.push('');
    let section = 0;
    for (const parent of top) {
        const kids = leafOf(parent).sort((a, b) => b.stats.size - a.stats.size);
        section += 1;
        lines.push(`### 2.${section} ${nameOf.get(parent.id)}（${parent.id} · ${parent.stats.size} 篇 · 增长 ${signed(parent.stats.growth)}）`);
        lines.push('');
        if (parent.label?.summary !== undefined) {
            lines.push(`${parent.label.summary}`);
            lines.push('');
        }
        for (const leaf of kids) {
            const direction = directions.get(leaf.id);
            const reps = leaf.representatives.map((id) => paperLine(papers.get(id))).filter((x) => x !== null);
            const gaps = manifest.analysis.gaps.filter((g) => g.a === leaf.id || g.b === leaf.id);
            lines.push(`#### ${nameOf.get(leaf.id)}（${leaf.id} · ${leaf.stats.size} 篇 · 增长 ${signed(leaf.stats.growth)} · 被引中位数 ${leaf.stats.citationMedian}）`);
            lines.push('');
            lines.push(`- 关键词：${leaf.keywords.slice(0, 5).join('、')}`);
            if (leaf.risingTerms.length > 0) {
                lines.push(`- 上升词：${leaf.risingTerms.slice(0, 4).map((t) => `\`${t.term}\``).join('、')}`);
            }
            if (reps.length > 0) {
                lines.push(`- 代表论文：${reps.slice(0, 3).join('；')}`);
            }
            const observations = [];
            if (corpusMedian !== null && leaf.stats.citationMedian < corpusMedian * 0.7 && leaf.stats.growth > 0.8) {
                observations.push(`增长 ${signed(leaf.stats.growth)} 但被引中位数（${leaf.stats.citationMedian}）低于全语料中位数（${corpusMedian}），像是新方法涌入、尚未沉淀`);
            }
            else if (leaf.stats.growth < 0) {
                observations.push(`篇数在收缩（${signed(leaf.stats.growth)}），要么问题被解决，要么入口被邻近方向吸走——需要读代表论文判断`);
            }
            else if (leaf.stats.citationMedian >= (corpusMedian ?? 0) * 1.3) {
                observations.push(`被引中位数（${leaf.stats.citationMedian}）明显高于全语料（${corpusMedian}），本方向已有公认的基础工作`);
            }
            for (const gap of gaps.slice(0, 2)) {
                const other = gap.b === undefined ? '' : `与「${nameOf.get(gap.b)}」`;
                observations.push(`${gap.kind === 'boundary' ? '边界信号' : '新近信号'}${other}：${gap.detail}`);
            }
            if (observations.length > 0) {
                lines.push(`- 数据观察：${observations.join('；')}`);
            }
            lines.push('');
            if (direction === undefined) {
                lines.push('> 待补充：用 `field_atlas_directions` 写入这个方向的 open problems、思考与跨领域交叉。');
                lines.push('');
                continue;
            }
            const problems = direction.openProblems ?? [];
            if (problems.length > 0) {
                lines.push('**Open problems**');
                lines.push('');
                problems.forEach((problem, i) => lines.push(`${i + 1}. ${problem}`));
                lines.push('');
            }
            if (direction.angles !== undefined && direction.angles.trim().length > 0) {
                lines.push('**思考**');
                lines.push('');
                lines.push(direction.angles.trim());
                lines.push('');
            }
            const cross = direction.crossDomain ?? [];
            if (cross.length > 0) {
                lines.push('**与其它领域的交叉**');
                lines.push('');
                for (const item of cross) {
                    const evidence = [];
                    if (item.nodeIds !== undefined && item.nodeIds.length > 0)
                        evidence.push(item.nodeIds.join('、'));
                    if (item.papers !== undefined && item.papers.length > 0)
                        evidence.push(item.papers.map((id) => `arXiv:${id}`).join('、'));
                    lines.push(`- **${item.domain}**：${item.bridge}${evidence.length > 0 ? `（证据：${evidence.join('；')}）` : ''}`);
                }
                lines.push('');
            }
            if (direction.confidence !== undefined) {
                lines.push(`*判断把握：${direction.confidence === 'grounded' ? '有语料支撑' : direction.confidence === 'tentative' ? '初步，需要读原文确认' : direction.confidence}*`);
                lines.push('');
            }
        }
    }
    lines.push('## 3. 结构信号');
    lines.push('');
    const boundaries = manifest.analysis.gaps.filter((g) => g.kind === 'boundary');
    const isolated = manifest.analysis.gaps.filter((g) => g.kind === 'isolated');
    if (manifest.analysis.citationLayer !== 'inspire') {
        lines.push('引用层未启用：INSPIRE 覆盖率不足以判断方向之间是否互相引用，本节只列结构信号，不列边界信号。');
        lines.push('');
    }
    else if (boundaries.length === 0) {
        lines.push('本轮没有满足阈值（主题余弦 ≥0.22、跨引率 ≤0.3）的边界信号。');
        lines.push('');
    }
    else {
        for (const gap of boundaries.slice(0, 6)) {
            lines.push(`- **${nameOf.get(gap.a)} ↔ ${gap.b === undefined ? '—' : nameOf.get(gap.b)}**（score ${gap.score.toFixed(2)}）：${gap.detail}`);
        }
        lines.push('');
        lines.push('这些信号只是候选：质心余弦会把共享 `model/data/analysis` 的异构论文拉近，读代表论文后才能判断是否真有方法迁移空间。');
        lines.push('');
    }
    if (isolated.length > 0) {
        lines.push('未被吸收的新工作：');
        lines.push('');
        for (const gap of isolated.slice(0, 6)) {
            lines.push(`- ${nameOf.get(gap.a)}：${gap.detail}`);
        }
        lines.push('');
    }
    lines.push('## 4. 阅读路径');
    lines.push('');
    for (const parent of top.slice(0, 4)) {
        const kids = leafOf(parent).sort((a, b) => b.stats.size - a.stats.size).slice(0, 2);
        lines.push(`- **${nameOf.get(parent.id)}**：${kids.map((k) => `「${nameOf.get(k.id)}」${k.representatives[0] === undefined ? '' : `起步读 arXiv:${k.representatives[0]}`}`).join('；')}`);
    }
    lines.push('');
    lines.push('## 5. 方法与局限');
    lines.push('');
    lines.push('- 检索：概念组之间 AND、组内同义写法用 `|`；语料先按 arXiv 编号排序再向量化，因此同一语料两次离线重建的树完全相同。');
    lines.push('- 结构：TF-IDF（标题加权）+ 球面 k-means，簇数由体量驱动；每个节点给出关键词、上升词、代表论文与年度分布。');
    lines.push('- 引用：INSPIRE 参考列表解析为语料内边；覆盖不足时引用层自动关闭，不输出边界信号。');
    lines.push('- 判读：open problems / 思考 / 交叉由模型写成，属于判断而非测量；每条都标了把握程度，读之前先看数据观察。');
    lines.push('');
    if (ctx.dbFile !== undefined) {
        lines.push(`- 本地数据库：\`${ctx.dbFile}\`（SQLite，FTS5 全文索引），可用 \`field_atlas_query\` 直接查。`);
        lines.push('');
    }
    lines.push('## 6. 复现');
    lines.push('');
    lines.push('```text');
    lines.push(`node plugin/scripts/atlas-cli.ts build --field "${c.field}" --concepts "${c.concepts.join(',')}" --from ${c.from} --to ${c.to} --out <dir> --max ${c.requestedMax} --offline`);
    lines.push('node plugin/scripts/atlas-cli.ts label --atlas <dir> --labels labels-input.json');
    lines.push('node plugin/scripts/atlas-cli.ts directions --atlas <dir> --input directions-input.json');
    lines.push('node plugin/scripts/atlas-cli.ts verify --atlas <dir> --online');
    lines.push('```');
    return lines.join('\n') + '\n';
}
