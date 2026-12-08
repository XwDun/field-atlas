import { round } from "./util.js";
const PALETTE = [
    '#2f6f9f',
    '#c25e4c',
    '#5b8c5a',
    '#8a6bbf',
    '#c99a31',
    '#3f9c9c',
    '#b5637f',
    '#6f7f9c',
    '#a2764a',
    '#4f8f6b',
];
function esc(text) {
    return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
/** LLM label when present, otherwise the auto keyword name. */
function dn(node) {
    return node.label?.name ?? node.name;
}
function worst(areas, sum, side) {
    const max = Math.max(...areas);
    const min = Math.min(...areas);
    return Math.max((side * side * max) / (sum * sum), (sum * sum) / (side * side * min));
}
function squarify(values, x, y, w, h) {
    const out = [];
    const total = values.reduce((a, b) => a + b, 0);
    if (total <= 0 || w <= 0 || h <= 0)
        return out;
    const scale = (w * h) / total;
    const items = values.map((v) => v * scale);
    let cx = x;
    let cy = y;
    let cw = w;
    let ch = h;
    let i = 0;
    while (i < items.length) {
        const side = Math.min(cw, ch);
        let rowSum = 0;
        const row = [];
        let bestWorst = Number.POSITIVE_INFINITY;
        while (i < items.length) {
            const trial = [...row, items[i]];
            const trialSum = rowSum + items[i];
            const wr = worst(trial, trialSum, side);
            if (row.length === 0 || wr <= bestWorst) {
                row.push(items[i]);
                rowSum = trialSum;
                bestWorst = wr;
                i += 1;
            }
            else
                break;
        }
        if (row.length === 0)
            break;
        if (cw >= ch) {
            const colW = rowSum / ch;
            let oy = cy;
            for (const area of row) {
                const hh = area / colW;
                out.push({ x: cx, y: oy, w: colW, h: hh });
                oy += hh;
            }
            cx += colW;
            cw -= colW;
        }
        else {
            const rowH = rowSum / cw;
            let ox = cx;
            for (const area of row) {
                const ww = area / rowH;
                out.push({ x: ox, y: cy, w: ww, h: rowH });
                ox += ww;
            }
            cy += rowH;
            ch -= rowH;
        }
    }
    return out;
}
export function treemapSvg(ctx, width = 960, height = 560) {
    const top = ctx.tree.filter((n) => n.depth === 1).sort((a, b) => b.stats.size - a.stats.size);
    const byId = new Map(ctx.tree.map((n) => [n.id, n]));
    const pad = 8;
    const rects = squarify(top.map((n) => n.stats.size), pad, pad + 28, width - pad * 2, height - pad * 2 - 28);
    const parts = [];
    parts.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="ui-sans-serif, Segoe UI, Helvetica, Arial">`);
    parts.push(`<rect width="${width}" height="${height}" fill="#fbfaf7"/>`);
    parts.push(`<text x="${pad}" y="24" font-size="15" font-weight="600" fill="#222">${esc(ctx.manifest.field)} · ${ctx.manifest.corpus.retrieved} papers · treemap by sub-field</text>`);
    top.forEach((node, idx) => {
        const r = rects[idx];
        const color = PALETTE[idx % PALETTE.length];
        parts.push(`<g><title>${esc(`${dn(node)} — ${node.stats.size} papers, growth ${node.stats.growth}`)}</title>`);
        parts.push(`<rect x="${r.x.toFixed(1)}" y="${r.y.toFixed(1)}" width="${Math.max(0, r.w - 2).toFixed(1)}" height="${Math.max(0, r.h - 2).toFixed(1)}" fill="${color}" opacity="0.14" stroke="${color}" stroke-width="1.2"/>`);
        const kids = node.children.map((id) => byId.get(id)).filter((n) => n !== undefined);
        if (kids.length > 0 && r.w > 60 && r.h > 50) {
            const inner = squarify(kids.map((k) => k.stats.size), r.x + 2, r.y + 2, Math.max(1, r.w - 4), Math.max(1, r.h - 4));
            kids.forEach((kid, ki) => {
                const ir = inner[ki];
                parts.push(`<rect x="${ir.x.toFixed(1)}" y="${ir.y.toFixed(1)}" width="${Math.max(0, ir.w - 1.5).toFixed(1)}" height="${Math.max(0, ir.h - 1.5).toFixed(1)}" fill="${color}" opacity="${0.1 + 0.05 * (ki % 4)}" stroke="#fff" stroke-width="1"/>`);
            });
        }
        if (r.w > 70 && r.h > 34) {
            const full = dn(node);
            const label = full.length > Math.floor(r.w / 7) ? `${full.slice(0, Math.max(4, Math.floor(r.w / 7)))}…` : full;
            parts.push(`<text x="${(r.x + 6).toFixed(1)}" y="${(r.y + 17).toFixed(1)}" font-size="12" font-weight="600" fill="#1b2b3a">${esc(label)}</text>`);
            if (r.h > 52)
                parts.push(`<text x="${(r.x + 6).toFixed(1)}" y="${(r.y + 32).toFixed(1)}" font-size="11" fill="#44586a">${node.stats.size} papers · ${node.stats.growth > 0 ? '+' : ''}${node.stats.growth.toFixed(2)}</text>`);
        }
        parts.push('</g>');
    });
    parts.push('</svg>');
    return parts.join('\n');
}
export function timelineSvg(ctx, width = 900, height = 460) {
    const top = ctx.tree.filter((n) => n.depth === 1).sort((a, b) => b.stats.size - a.stats.size);
    const years = [...new Set(top.flatMap((n) => n.stats.years.map((y) => y.year)))].sort((a, b) => a - b);
    const totals = years.map((y) => top.reduce((s, n) => s + (n.stats.years.find((b) => b.year === y)?.count ?? 0), 0));
    const maxTotal = Math.max(...totals, 1);
    const left = 56;
    const right = 24;
    const topPad = 52;
    const bottom = 96;
    const plotW = width - left - right;
    const plotH = height - topPad - bottom;
    const barW = Math.min(58, (plotW / Math.max(1, years.length)) * 0.62);
    const parts = [];
    parts.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="ui-sans-serif, Segoe UI, Helvetica, Arial">`);
    parts.push(`<rect width="${width}" height="${height}" fill="#fbfaf7"/>`);
    parts.push(`<text x="${left}" y="26" font-size="15" font-weight="600" fill="#222">Yearly composition (papers per sub-field)</text>`);
    // Nice axis step: 1/2/5 x 10^k.
    const rawStep = maxTotal / 4;
    const mag = 10 ** Math.floor(Math.log10(Math.max(1, rawStep)));
    const step = ([1, 2, 5, 10].find((m) => m * mag >= rawStep) ?? 10) * mag;
    const axisMax = Math.ceil(maxTotal / step) * step;
    for (let value = 0; value <= axisMax; value += step) {
        const y = topPad + plotH - (value / axisMax) * plotH;
        parts.push(`<line x1="${left}" y1="${y.toFixed(1)}" x2="${left + plotW}" y2="${y.toFixed(1)}" stroke="#e2ded5" stroke-width="1"/>`);
        parts.push(`<text x="${left - 8}" y="${(y + 4).toFixed(1)}" font-size="10" fill="#7a7469" text-anchor="end">${value}</text>`);
    }
    years.forEach((year, yi) => {
        const cx = left + (plotW / years.length) * (yi + 0.5);
        let acc = 0;
        top.forEach((node, ni) => {
            const count = node.stats.years.find((b) => b.year === year)?.count ?? 0;
            if (count === 0)
                return;
            const h = (count / axisMax) * plotH;
            const y = topPad + plotH - (acc / axisMax) * plotH - h;
            parts.push(`<rect x="${(cx - barW / 2).toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${h.toFixed(1)}" fill="${PALETTE[ni % PALETTE.length]}" opacity="0.85"><title>${esc(`${year} · ${dn(node)}: ${count}`)}</title></rect>`);
            acc += count;
        });
        parts.push(`<text x="${cx.toFixed(1)}" y="${(topPad + plotH + 16).toFixed(1)}" font-size="10" fill="#5f5a52" text-anchor="middle">${year}</text>`);
    });
    top.forEach((node, ni) => {
        const ly = topPad + plotH + 42 + Math.floor(ni / 3) * 18;
        const lx = left + (ni % 3) * (plotW / 3);
        parts.push(`<rect x="${lx.toFixed(1)}" y="${(ly - 9).toFixed(1)}" width="9" height="9" fill="${PALETTE[ni % PALETTE.length]}"/>`);
        parts.push(`<text x="${(lx + 14).toFixed(1)}" y="${ly.toFixed(1)}" font-size="10" fill="#3c3a35">${esc(dn(node).slice(0, 18))} (${node.stats.size})</text>`);
    });
    parts.push('</svg>');
    return parts.join('\n');
}
export function couplingSvg(ctx, width = 720, height = 720) {
    const top = ctx.tree.filter((n) => n.depth === 1).sort((a, b) => b.stats.size - a.stats.size);
    const R = Math.min(width, height) / 2 - 150;
    const cx = width / 2;
    const cy = height / 2;
    const parts = [];
    parts.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="ui-sans-serif, Segoe UI, Helvetica, Arial">`);
    parts.push(`<rect width="${width}" height="${height}" fill="#fbfaf7"/>`);
    parts.push(`<text x="24" y="26" font-size="15" font-weight="600" fill="#222">Cross-cluster citation coupling (INSPIRE)</text>`);
    const angles = top.map((_, i) => (2 * Math.PI * i) / top.length - Math.PI / 2);
    const pos = angles.map((a) => ({ x: cx + R * Math.cos(a), y: cy + R * Math.sin(a) }));
    const gaps = ctx.manifest.analysis.gaps.filter((g) => g.kind === 'boundary');
    const pairCount = new Map();
    for (const g of gaps)
        if (g.b !== undefined)
            pairCount.set(`${g.a}|${g.b}`, Number.parseFloat(g.detail.match(/(\d+) cross-citations/)?.[1] ?? '0'));
    top.forEach((node, i) => {
        const p = pos[i];
        const color = PALETTE[i % PALETTE.length];
        const angle = angles[i];
        const lx = cx + (R + 26) * Math.cos(angle);
        const ly = cy + (R + 26) * Math.sin(angle);
        const anchor = Math.cos(angle) >= 0 ? 'start' : 'end';
        parts.push(`<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${Math.max(5, Math.sqrt(node.stats.size) * 1.7).toFixed(1)}" fill="${color}" opacity="0.85"/>`);
        parts.push(`<text x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" font-size="10" fill="#333" text-anchor="${anchor}">${esc(dn(node).slice(0, 16))} (${node.stats.size})</text>`);
    });
    for (const g of gaps) {
        if (g.b === undefined)
            continue;
        const ia = top.findIndex((n) => n.id === g.a);
        const ib = top.findIndex((n) => n.id === g.b);
        if (ia < 0 || ib < 0)
            continue;
        const a = pos[ia];
        const b = pos[ib];
        const count = pairCount.get(`${g.a}|${g.b}`) ?? 0;
        const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        const bend = { x: mid.x * 0.62 + cx * 0.38, y: mid.y * 0.62 + cy * 0.38 };
        parts.push(`<path d="M ${a.x.toFixed(1)} ${a.y.toFixed(1)} Q ${bend.x.toFixed(1)} ${bend.y.toFixed(1)} ${b.x.toFixed(1)} ${b.y.toFixed(1)}" fill="none" stroke="#8b8578" stroke-width="${Math.min(4, 0.8 + count / 6).toFixed(2)}" opacity="0.5"/>`);
    }
    parts.push(`<text x="${cx}" y="${height - 22}" font-size="10" fill="#7a7469" text-anchor="middle">Edges: the four topic-adjacent clusters with the fewest cross-citations; node radius = papers.</text>`);
    parts.push('</svg>');
    return parts.join('\n');
}
export function figureSet(ctx) {
    return [
        { name: 'tree.svg', svg: treemapSvg(ctx) },
        { name: 'timeline.svg', svg: timelineSvg(ctx) },
        { name: 'coupling.svg', svg: couplingSvg(ctx) },
    ];
}
export function summarizeStructure(tree) {
    const leaves = tree.filter((n) => n.children.length === 0 && n.depth > 0);
    const sizes = leaves.map((n) => n.stats.size).sort((a, b) => a - b);
    return `${leaves.length} leaves; leaf size min ${sizes[0] ?? 0}, median ${sizes[Math.floor(sizes.length / 2)] ?? 0}, max ${sizes[sizes.length - 1] ?? 0}`;
}
