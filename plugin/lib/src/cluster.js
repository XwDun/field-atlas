import { cTfidf, dot } from "./text.js";
import { clamp } from "./util.js";
export function mulberry32(seed) {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}
/** Dense cosine-distance matrix (1 - cos). n² Float32; n is bounded by maxPapers. */
export function distanceMatrix(vectors, indices) {
    const m = indices.length;
    const out = new Float32Array(m * m);
    for (let i = 0; i < m; i += 1) {
        const vi = vectors[indices[i]];
        for (let j = i + 1; j < m; j += 1) {
            const d = 1 - dot(vi, vectors[indices[j]]);
            out[i * m + j] = d;
            out[j * m + i] = d;
        }
    }
    return out;
}
/** L2-normalised centroid as a sparse map; normalisation is essential so that
 *  a large cluster's centroid does not out-score a small one merely by mass. */
function centroidMap(vectors, members) {
    const acc = new Map();
    for (const m of members) {
        const v = vectors[m];
        for (let k = 0; k < v.idx.length; k += 1)
            acc.set(v.idx[k], (acc.get(v.idx[k]) ?? 0) + v.val[k]);
    }
    let norm = 0;
    for (const w of acc.values())
        norm += w * w;
    norm = Math.sqrt(norm) || 1;
    for (const [k, w] of acc)
        acc.set(k, w / norm);
    return acc;
}
function dotMap(vec, v) {
    let sum = 0;
    for (let k = 0; k < v.idx.length; k += 1) {
        const w = vec.get(v.idx[k]);
        if (w !== undefined)
            sum += w * v.val[k];
    }
    return sum;
}
export function sphericalKmeans(vectors, indices, k, rng, maxIters = 30, restarts = 4) {
    const once = (mode) => {
        const n = indices.length;
        const kk = Math.max(1, Math.min(k, n));
        const assign = new Array(n).fill(-1);
        const centers = [];
        if (mode === 'plusplus') {
            // k-means++ initialisation in cosine space.
            centers.push(indices[Math.floor(rng() * n)]);
            while (centers.length < kk) {
                const dist = new Array(n).fill(Number.POSITIVE_INFINITY);
                for (let i = 0; i < n; i += 1) {
                    for (const c of centers)
                        dist[i] = Math.min(dist[i], 1 - dot(vectors[indices[i]], vectors[c]));
                }
                const total = dist.reduce((s, d) => s + d * d, 0);
                if (total <= 1e-12)
                    break;
                let r = rng() * total;
                let pick = n - 1;
                for (let i = 0; i < n; i += 1) {
                    r -= dist[i] * dist[i];
                    if (r <= 0) {
                        pick = i;
                        break;
                    }
                }
                centers.push(indices[pick]);
            }
        }
        else {
            // Farthest-first traversal: spreads seeds over the simplex and avoids the
            // one-giant-cluster collapse that k-means++ can reach on uniform corpora.
            centers.push(indices[Math.floor(rng() * n)]);
            while (centers.length < kk) {
                let pick = -1;
                let pickDist = -1;
                for (let i = 0; i < n; i += 1) {
                    let minD = Number.POSITIVE_INFINITY;
                    for (const c of centers)
                        minD = Math.min(minD, 1 - dot(vectors[indices[i]], vectors[c]));
                    if (minD > pickDist) {
                        pickDist = minD;
                        pick = i;
                    }
                }
                if (pick < 0)
                    break;
                centers.push(indices[pick]);
            }
        }
        const kEff = centers.length;
        const maps = centers.map((c) => centroidMap(vectors, [c]));
        let iters = 0;
        let changed = true;
        while (changed && iters < maxIters) {
            changed = false;
            iters += 1;
            for (let i = 0; i < n; i += 1) {
                const v = vectors[indices[i]];
                let best = 0;
                let bestScore = dotMap(maps[0], v);
                for (let c = 1; c < kEff; c += 1) {
                    const score = dotMap(maps[c], v);
                    if (score > bestScore) {
                        bestScore = score;
                        best = c;
                    }
                }
                if (assign[i] !== best) {
                    assign[i] = best;
                    changed = true;
                }
            }
            const groups = Array.from({ length: kEff }, () => []);
            for (let i = 0; i < n; i += 1)
                groups[assign[i]].push(i);
            for (let c = 0; c < kEff; c += 1) {
                if (groups[c].length === 0) {
                    // Re-seed an empty cluster with the point farthest from its centre.
                    let worst = 0;
                    let worstScore = Number.POSITIVE_INFINITY;
                    for (let i = 0; i < n; i += 1) {
                        const s = dotMap(maps[assign[i]], vectors[indices[i]]);
                        if (s < worstScore) {
                            worstScore = s;
                            worst = i;
                        }
                    }
                    groups[c].push(worst);
                    assign[worst] = c;
                    changed = true;
                }
                maps[c] = centroidMap(vectors, groups[c].map((g) => indices[g]));
            }
        }
        let inertia = 0;
        for (let i = 0; i < n; i += 1)
            inertia += 1 - dotMap(maps[assign[i]], vectors[indices[i]]);
        return { assign, k: kEff, inertia, iters };
    };
    let best = null;
    const attempts = Math.max(2, restarts);
    for (let r = 0; r < attempts; r += 1) {
        const result = once(r % 2 === 0 ? 'farthest' : 'plusplus');
        if (best === null || result.inertia < best.inertia)
            best = result;
    }
    return best;
}
/** Per-point silhouette from a distance matrix over local indices. */
export function silhouettePerPoint(assign, dist, m) {
    const clusters = new Map();
    assign.forEach((c, i) => {
        const list = clusters.get(c);
        if (list === undefined)
            clusters.set(c, [i]);
        else
            list.push(i);
    });
    const out = new Float64Array(m);
    if (clusters.size < 2)
        return out;
    for (let i = 0; i < m; i += 1) {
        const own = clusters.get(assign[i]) ?? [];
        if (own.length <= 1)
            continue;
        let a = 0;
        for (const j of own)
            if (j !== i)
                a += dist[i * m + j];
        a /= own.length - 1;
        let b = Number.POSITIVE_INFINITY;
        for (const [c, members] of clusters) {
            if (c === assign[i])
                continue;
            let s = 0;
            for (const j of members)
                s += dist[i * m + j];
            b = Math.min(b, s / members.length);
        }
        out[i] = (b - a) / Math.max(a, b, 1e-9);
    }
    return out;
}
/** Mean silhouette of a partition, from a distance matrix over local indices. */
export function silhouette(assign, dist, m) {
    const per = silhouettePerPoint(assign, dist, m);
    let total = 0;
    for (const v of per)
        total += v;
    return total / Math.max(1, m);
}
/** Distance sub-matrix for one node's members, indexed in member order. */
function localDistance(members, dist, stride, localIndex, m) {
    const sub = new Float32Array(m * m);
    for (let i = 0; i < m; i += 1) {
        const gi = localIndex.get(members[i]) ?? -1;
        for (let j = i + 1; j < m; j += 1) {
            const gj = localIndex.get(members[j]) ?? -1;
            const d = gi >= 0 && gj >= 0 ? dist[gi * stride + gj] : 1;
            sub[i * m + j] = d;
            sub[j * m + i] = d;
        }
    }
    return sub;
}
export function buildHierarchy(vectors, indices, dist, opts, tokens) {
    const rng = mulberry32(opts.seed);
    const nodes = [];
    const root = { id: 'n000', parent: null, depth: 0, members: indices, children: [], silhouette: 0 };
    nodes.push(root);
    let counter = 1;
    const candidates = [];
    let topK = 0;
    let maxDepthSeen = 0;
    const localIndex = new Map();
    indices.forEach((g, i) => localIndex.set(g, i));
    const splitNode = (node) => {
        const m = node.members.length;
        if (m < opts.minSplit || node.depth >= opts.maxDepth)
            return;
        const kHi = node.depth === 0 ? opts.maxTopK : 5;
        const kLo = node.depth === 0 ? 3 : 2;
        // Granularity is chosen from size, not from silhouette: with short
        // abstracts every partition scores ~0.01, so optimising that number buys
        // unstable boundaries, while a size target keeps sibling granularity even.
        const kBase = node.depth === 0 ? clamp(Math.round(m / 70), kLo, kHi) : clamp(Math.round(m / 28), kLo, kHi);
        const kList = [...new Set([kBase, kBase + 1])].filter((k) => k >= kLo && k <= kHi && k <= Math.floor(m / opts.minLeaf));
        if (kList.length === 0)
            return;
        let chosen = null;
        let chosenSil = 0;
        for (const k of kList) {
            const res = sphericalKmeans(vectors, node.members, k, rng);
            if (new Set(res.assign).size < 2)
                continue;
            const sub = localDistance(node.members, dist, indices.length, localIndex, m);
            const per = silhouettePerPoint(res.assign, sub, m);
            let mean = 0;
            for (const v of per)
                mean += v;
            mean /= Math.max(1, m);
            if (node.depth === 0) {
                candidates.push({ k, silhouette: Number(mean.toFixed(4)), inertia: Number(res.inertia.toFixed(4)) });
            }
            if (chosen === null || mean > chosenSil + 1e-6) {
                chosen = { k: res.k, assign: res.assign, inertia: res.inertia };
                chosenSil = mean;
            }
        }
        if (chosen === null)
            return;
        const groups = Array.from({ length: chosen.k }, () => []);
        chosen.assign.forEach((c, i) => groups[c].push(node.members[i]));
        // Fold undersized groups into their nearest sibling centre, but never let
        // folding destroy the split: a two-way split is always preferred to none.
        const kept = [];
        const orphans = [];
        for (const g of groups) {
            if (g.length === 0)
                continue;
            if (g.length < opts.minLeaf && kept.length > 0)
                orphans.push(...g);
            else
                kept.push(g);
        }
        if (kept.length < 2) {
            const ranked = groups.filter((g) => g.length > 0).sort((a, b) => b.length - a.length);
            if (ranked.length < 2)
                return;
            kept.length = 0;
            kept.push(ranked[0], ranked[1]);
            orphans.length = 0;
            for (const g of ranked.slice(2))
                orphans.push(...g);
        }
        for (const orphan of orphans) {
            let bestIdx = 0;
            let bestSim = -1;
            for (let c = 0; c < kept.length; c += 1) {
                const centre = centroidMap(vectors, kept[c]);
                const sim = dotMap(centre, vectors[orphan]);
                if (sim > bestSim) {
                    bestSim = sim;
                    bestIdx = c;
                }
            }
            kept[bestIdx].push(orphan);
        }
        // A sub-node must introduce vocabulary its parent does not already have.
        // Without this, a homogeneous block (e.g. 40 surveys) is re-split into
        // children whose class-TF-IDF terms are the parent's own terms, which adds
        // depth but no distinguishable sub-field.
        let finalGroups = kept;
        if (tokens !== undefined && kept.length >= 2) {
            const parentKw = new Set(cTfidf(node.members.map((i) => tokens[i]), tokens, { maxTerms: 5 }).map((t) => t.term));
            const novel = [];
            const redundant = [];
            for (const group of kept) {
                const kw = cTfidf(group.map((i) => tokens[i]), tokens, { maxTerms: 5 }).map((t) => t.term);
                const overlap = kw.filter((t) => parentKw.has(t)).length / Math.max(1, kw.length);
                // Only near-duplicate vocabulary (>=4 of 5 class terms shared) counts as
                // redundant. A stricter cut also folds genuine sub-fields whose
                // vocabulary overlaps the parent's, which loses resolution.
                if (overlap >= 0.8)
                    redundant.push(group);
                else
                    novel.push(group);
            }
            if (novel.length < 2)
                return;
            for (const group of redundant) {
                for (const paper of group) {
                    let bestIdx = 0;
                    let bestSim = -1;
                    for (let c = 0; c < novel.length; c += 1) {
                        const sim = dotMap(centroidMap(vectors, novel[c]), vectors[paper]);
                        if (sim > bestSim) {
                            bestSim = sim;
                            bestIdx = c;
                        }
                    }
                    novel[bestIdx].push(paper);
                }
            }
            finalGroups = novel;
        }
        finalGroups.sort((a, b) => b.length - a.length);
        // Per-child silhouette inside the final sibling partition.
        const finalAssign = new Array(m).fill(0);
        const pos = new Map();
        finalGroups.forEach((g, gi) => g.forEach((globalIdx) => pos.set(globalIdx, gi)));
        node.members.forEach((g, i) => {
            finalAssign[i] = pos.get(g) ?? 0;
        });
        const sub = localDistance(node.members, dist, indices.length, localIndex, m);
        const per = silhouettePerPoint(finalAssign, sub, m);
        node.silhouette = Number((Array.from(per).reduce((s, v) => s + v, 0) / Math.max(1, m)).toFixed(4));
        if (node.depth === 0)
            topK = finalGroups.length;
        for (const members of finalGroups) {
            if (members.length < opts.minLeaf)
                continue;
            const own = members.map((g) => per[node.members.indexOf(g)] ?? 0);
            const ownSil = own.reduce((s, v) => s + v, 0) / Math.max(1, own.length);
            const child = {
                id: `n${String(counter).padStart(3, '0')}`,
                parent: node.id,
                depth: node.depth + 1,
                members,
                children: [],
                silhouette: Number(ownSil.toFixed(4)),
            };
            counter += 1;
            maxDepthSeen = Math.max(maxDepthSeen, child.depth);
            node.children.push(child.id);
            nodes.push(child);
            splitNode(child);
        }
    };
    splitNode(root);
    // Root has no papers of its own; hoist top-level clusters under it.
    return { root: root.id, nodes, topK, maxDepth: maxDepthSeen, candidates };
}
