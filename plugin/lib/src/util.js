/**
 * Shared primitives: hashing, slugs, dates, fs helpers, provenance log.
 * No runtime dependencies so the plugin can be loaded straight from .ts.
 */
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
export function sha1(text) {
    return createHash('sha1').update(text).digest('hex');
}
export function shortHash(text) {
    return sha1(text).slice(0, 8);
}
export function slugify(text) {
    const ascii = text
        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 48);
    return ascii.length >= 2 ? ascii : `atlas-${shortHash(text)}`;
}
export function pad2(n) {
    return n < 10 ? `0${n}` : String(n);
}
export function isoDate(d) {
    return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
}
export function yearOf(iso) {
    return Number.parseInt(iso.slice(0, 4), 10);
}
export function median(values) {
    if (values.length === 0)
        return 0;
    const sorted = [...values].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}
export function mean(values) {
    if (values.length === 0)
        return 0;
    let sum = 0;
    for (const v of values)
        sum += v;
    return sum / values.length;
}
export function round(value, digits = 3) {
    const f = 10 ** digits;
    return Math.round(value * f) / f;
}
export function clamp(value, lo, hi) {
    return value < lo ? lo : value > hi ? hi : value;
}
export async function ensureDir(path) {
    await mkdir(path, { recursive: true });
}
export async function writeText(path, text) {
    await ensureDir(dirname(path));
    await writeFile(path, text, 'utf8');
}
export async function writeJson(path, value) {
    await writeText(path, `${JSON.stringify(value, null, 2)}\n`);
}
export async function readJson(path) {
    return JSON.parse(await readFile(path, 'utf8'));
}
export async function exists(path) {
    try {
        await readFile(path);
        return true;
    }
    catch {
        return false;
    }
}
/** Append-only provenance log; every network call and artifact write is recorded. */
export class RunLog {
    lines = [];
    path;
    constructor(path) {
        this.path = path;
    }
    async add(phase, message, data) {
        const line = { at: new Date().toISOString(), phase, message };
        if (data !== undefined)
            line.data = data;
        this.lines.push(line);
        await writeText(this.path, this.lines.map((l) => JSON.stringify(l)).join('\n') + '\n');
    }
}
export function atlasPaths(root) {
    return {
        root,
        manifest: join(root, 'atlas.json'),
        corpus: join(root, 'corpus.jsonl'),
        tree: join(root, 'tree.json'),
        labels: join(root, 'labels.json'),
        log: join(root, 'run.log'),
        cache: join(root, 'cache'),
        wiki: join(root, 'wiki'),
        figures: join(root, 'wiki', 'figures'),
        nodes: join(root, 'wiki', 'nodes'),
        papers: join(root, 'wiki', 'papers'),
    };
}
