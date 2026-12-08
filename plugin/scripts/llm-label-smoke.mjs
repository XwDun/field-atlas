import assert from 'node:assert/strict'
import { mkdtemp, cp, readFile } from 'node:fs/promises'
import { join, basename, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { tmpdir } from 'node:os'
import { generateAtlasLabels } from '../lib/src/llm-label.js'

const project = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const source = join(project, 'samples', 'gravitational-wave-denoising-sample')
const out = await mkdtemp(join(tmpdir(), 'field-atlas-label-smoke-'))
const root = join(out, basename(source))
await cp(source, root, { recursive: true })
const before = JSON.parse(await readFile(join(root, 'tree.json'), 'utf8'))
let calls = 0
const ctx = {
  agentDefaultModel: { currentSelection: () => ({ provider: 'fake', model: 'label-smoke' }) },
  llm: {
    async *stream(options) {
      calls += 1
      assert.equal(options.maxTokens, 4096)
      const input = JSON.parse(options.messages[0].content[0].text)
      const response = JSON.stringify({ labels: input.nodes.map((node) => ({
        nodeId: node.nodeId, name: `测试 ${node.nodeId}`, summary: `这是 ${node.nodeId} 的测试概述。`,
      })) })
      yield { type: 'text-delta', index: 0, text: response }
      yield { type: 'finish', reason: { kind: 'stop' } }
    },
  },
}
const count = await generateAtlasLabels(ctx, root)
assert.equal(count, before.length)
assert.equal(calls, 1)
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
console.log(`LLM LABEL SMOKE OK: ${count} labels, membership unchanged, durable request/response log`)
