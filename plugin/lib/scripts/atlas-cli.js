/**
 * Headless CLI for the atlas pipeline. Same code path as the DSH tools, so a
 * reviewer can reproduce every artifact without booting the harness.
 *
 *   node plugin/scripts/atlas-cli.ts build --field "..." --concepts "a,b" --from 2018-01-01 --to 2025-12-31 --out ./artifacts --max 500
 *        [--offline] [--seed N] [--max-inflight 6] [--inspire-delay 450] [--fulltext [--scope all]]
 *   node plugin/scripts/atlas-cli.ts label --atlas <dir> --labels labels.json
 *   node plugin/scripts/atlas-cli.ts directions --atlas <dir> --input directions.json
 *   node plugin/scripts/atlas-cli.ts fulltext --atlas <dir> [--scope representatives|all] [--limit N] [--refresh] [--offline]
 *   node plugin/scripts/atlas-cli.ts query --atlas <dir> --sql "SELECT ..." [--limit 50]
 *   node plugin/scripts/atlas-cli.ts inspect --atlas <dir> [--node n003]
 *   node plugin/scripts/atlas-cli.ts verify --atlas <dir> [--online]
 */
import { readFile } from 'node:fs/promises';
import { buildAtlas, applyLabels, applyDirections, inspectAtlas, verifyAtlas, queryDatabase, } from "../src/atlas.js";
import { fetchAtlasFullText } from "../src/fulltext.js";
function flags(argv) {
    const out = new Map();
    for (let i = 0; i < argv.length; i += 1) {
        const token = argv[i];
        if (!token.startsWith('--'))
            continue;
        const key = token.slice(2);
        const next = argv[i + 1];
        if (next !== undefined && !next.startsWith('--')) {
            out.set(key, next);
            i += 1;
        }
        else
            out.set(key, true);
    }
    return out;
}
function req(f, key) {
    const v = f.get(key);
    if (typeof v !== 'string')
        throw new Error(`--${key} is required`);
    return v;
}
async function main() {
    const [command, ...rest] = process.argv.slice(2);
    const f = flags(rest);
    if (command === 'build') {
        const concepts = req(f, 'concepts').split(',').map((s) => s.trim()).filter((s) => s.length > 0);
        const categories = (typeof f.get('categories') === 'string' ? String(f.get('categories')) : '').split(',').filter((s) => s.length > 0);
        const result = await buildAtlas({
            field: req(f, 'field'),
            concepts,
            categories,
            from: req(f, 'from'),
            to: req(f, 'to'),
            maxPapers: Number(f.get('max') ?? 500),
            outDir: req(f, 'out'),
            offline: f.get('offline') === true,
            seed: Number(f.get('seed') ?? 20261203),
            maxInFlight: f.get('max-inflight') === undefined ? undefined : Number(f.get('max-inflight')),
            inspireDelayMs: f.get('inspire-delay') === undefined ? undefined : Number(f.get('inspire-delay')),
        });
        console.log(result.digest);
        if (f.get('fulltext') === true) {
            const full = await fetchAtlasFullText(result.root, {
                scope: f.get('scope') === 'all' ? 'all' : 'representatives',
                limit: f.get('limit') === undefined ? undefined : Number(f.get('limit')),
                refresh: f.get('refresh') === true,
                offline: f.get('offline') === true,
            });
            console.log(full.summary);
        }
        return;
    }
    if (command === 'label') {
        const entries = JSON.parse(await readFile(req(f, 'labels'), 'utf8'));
        console.log(await applyLabels(req(f, 'atlas'), entries));
        return;
    }
    if (command === 'directions') {
        const entries = JSON.parse(await readFile(req(f, 'input'), 'utf8'));
        console.log(await applyDirections(req(f, 'atlas'), entries));
        return;
    }
    if (command === 'fulltext') {
        const result = await fetchAtlasFullText(req(f, 'atlas'), {
            scope: f.get('scope') === 'all' ? 'all' : 'representatives',
            limit: f.get('limit') === undefined ? undefined : Number(f.get('limit')),
            refresh: f.get('refresh') === true,
            offline: f.get('offline') === true,
            delayMs: f.get('delay') === undefined ? undefined : Number(f.get('delay')),
        });
        console.log(result.summary);
        return;
    }
    if (command === 'query') {
        const limit = f.get('limit') === undefined ? 100 : Number(f.get('limit'));
        console.log(await queryDatabase(req(f, 'atlas'), req(f, 'sql'), limit));
        return;
    }
    if (command === 'inspect') {
        console.log(await inspectAtlas(req(f, 'atlas'), typeof f.get('node') === 'string' ? String(f.get('node')) : undefined));
        return;
    }
    if (command === 'verify') {
        const report = await verifyAtlas(req(f, 'atlas'), { online: f.get('online') === true });
        console.log(report.text);
        process.exitCode = report.ok ? 0 : 1;
        return;
    }
    console.error('usage: atlas-cli.ts <build|label|directions|fulltext|query|inspect|verify> [flags]');
    process.exitCode = 2;
}
main().catch((error) => {
    console.error(`error: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
});
