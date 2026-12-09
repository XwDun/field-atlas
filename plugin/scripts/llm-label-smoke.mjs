import assert from 'node:assert/strict'
import { mkdtemp, cp, readFile, writeFile } from 'node:fs/promises'
import { join, basename, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { tmpdir } from 'node:os'
import { generateAtlasLabels } from '../lib/src/llm-label.js'

const project = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const source = join(project, 'samples', 'gravitational-wave-denoising-sample')

function labelsFor(input, noisy = false) {
  const labels = input.nodes.map((node) => {
    if (node.isRoot) {
      const names = (node.branches ?? []).map((branch) => branch.name)
      return { nodeId: node.nodeId, name: '测试根', summary: `本领域包括${names.join('、')}。` }
    }
    return { nodeId: node.nodeId, name: `测试 ${node.nodeId}`, summary: `这是 ${node.nodeId} 的测试概述。` }
  })
  if (noisy) {
    // Real deepseek-flash returned a duplicate and labels for context nodes; both
    // must be ignored without failing the batch.
    labels.push({ ...labels[0] }, { nodeId: 'n999', name: '不存在', summary: '不存在' })
  }
  return { labels }
}

{
  const out = await mkdtemp(join(tmpdir(), 'field-atlas-label-smoke-'))
  const root = join(out, basename(source))
  await cp(source, root, { recursive: true })
  const before = JSON.parse(await readFile(join(root, 'tree.json'), 'utf8'))
  await writeFile(join(root, 'wiki', 'nodes', 'n999.md'), '# stale node\n')
  await writeFile(join(root, 'wiki', 'papers', '9999.99999.md'), '# stale paper\n')
  let calls = 0
  const ctx = {
    agentDefaultModel: { currentSelection: () => ({ provider: 'fake', model: 'label-smoke' }) },
    llm: {
      async *stream(options) {
        calls += 1
        assert.equal(options.maxTokens, 6144)
        const input = JSON.parse(options.messages[0].content[0].text)
        yield { type: 'text-delta', index: 0, text: JSON.stringify(labelsFor(input, true)) }
        yield { type: 'finish', reason: { kind: 'stop' } }
      },
    },
  }
  const result = await generateAtlasLabels(ctx, root)
  assert.equal(result.applied, before.length)
  assert.equal(result.batches, 2)
  assert.equal(result.splits, 0)
  assert.equal(result.rootRepaired, false)
  assert.equal(calls, 2)
  const after = JSON.parse(await readFile(join(root, 'tree.json'), 'utf8'))
  assert.equal(after.length, before.length)
  for (let i = 0; i < before.length; i += 1) {
    assert.deepEqual(after[i].papers, before[i].papers)
    assert.deepEqual(after[i].children, before[i].children)
    assert.ok(after[i].label.summary.length > 0)
  }
  assert.equal(after[0].label.name, JSON.parse(await readFile(join(root, 'atlas.json'), 'utf8')).field)
  const manifest = JSON.parse(await readFile(join(root, 'atlas.json'), 'utf8'))
  assert.equal(manifest.labels.applied, 4)
  assert.equal(manifest.labels.total, 4)
  assert.equal(manifest.files.llmLog, 'llm-labels.jsonl')
  const log = await readFile(join(root, 'llm-labels.jsonl'), 'utf8')
  assert.ok(log.includes('"provider":"fake"'))
  assert.ok(log.includes('"response"'))
  assert.ok(log.includes('"duplicates":1'))
  assert.ok(log.includes('"extra":1'))
  await assert.rejects(readFile(join(root, 'wiki', 'nodes', 'n999.md')), /ENOENT/)
  await assert.rejects(readFile(join(root, 'wiki', 'papers', '9999.99999.md')), /ENOENT/)
  console.log(`ok ${result.applied} labels in ${result.batches} batch, membership unchanged, stale wiki pages pruned, durable request/response log`)
}

// A 4096-token batch used to fail the whole run. The same finish reason must now
// split the batch and finish with per-node calls.
{
  const out = await mkdtemp(join(tmpdir(), 'field-atlas-label-split-'))
  const root = join(out, basename(source))
  await cp(source, root, { recursive: true })
  const before = JSON.parse(await readFile(join(root, 'tree.json'), 'utf8'))
  let calls = 0
  const ctx = {
    agentDefaultModel: { currentSelection: () => ({ provider: 'fake', model: 'split-smoke' }) },
    llm: {
      async *stream(options) {
        calls += 1
        const system = String(options.system)
        const input = JSON.parse(options.messages[0].content[0].text)
        if (calls === 1) {
          yield { type: 'finish', reason: { kind: 'max-tokens' } }
          return
        }
        if (system.includes('只重写根节点概述')) {
          const summary = `本领域包括${input.branches.map((branch) => branch.name).join('、')}。`
          yield { type: 'text-delta', index: 0, text: JSON.stringify({ summary }) }
          yield { type: 'finish', reason: { kind: 'stop' } }
          return
        }
        yield { type: 'text-delta', index: 0, text: JSON.stringify(labelsFor(input)) }
        yield { type: 'finish', reason: { kind: 'stop' } }
      },
    },
  }
  const result = await generateAtlasLabels(ctx, root)
  assert.equal(result.applied, before.length)
  assert.equal(result.splits, 1)
  assert.ok(calls >= 3)
  const logLines = (await readFile(join(root, 'llm-labels.jsonl'), 'utf8')).trim().split('\n').map((line) => JSON.parse(line))
  assert.ok(logLines.some((entry) => entry.kind === 'label-error' && String(entry.error).includes('未完整结束')))
  assert.ok(logLines.some((entry) => entry.kind === 'labels'))
  console.log(`ok truncated batch split ${result.splits} time(s), ${calls} calls, ${result.applied} labels, no data loss`)
}

console.log('LLM LABEL SMOKE OK')
