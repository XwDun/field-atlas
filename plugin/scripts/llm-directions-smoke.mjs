import assert from 'node:assert/strict'
import { mkdtemp, cp, readFile } from 'node:fs/promises'
import { join, basename, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { tmpdir } from 'node:os'
import { generateAtlasDirections } from '../lib/src/llm-directions.js'
import { applyDirections, verifyAtlas } from '../lib/src/atlas.js'
import { readAtlasDirections } from '../lib/src/db.js'

const project = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const source = join(project, 'samples', 'gravitational-wave-denoising-sample')
const out = await mkdtemp(join(tmpdir(), 'field-atlas-directions-smoke-'))
const root = join(out, basename(source))
await cp(source, root, { recursive: true })

// Start from an unanalysed copy, otherwise resume semantics skip every leaf.
const tree = JSON.parse(await readFile(join(root, 'tree.json'), 'utf8'))
const leaves = tree.filter((node) => node.depth > 0 && node.children.length === 0)
const existing = [...readAtlasDirections(root).keys()]
if (existing.length > 0) {
  const cleared = await applyDirections(root, existing.map((nodeId) => ({ nodeId, openProblems: [], angles: '', crossDomain: [] })))
  assert.match(cleared, new RegExp(`coverage: 0/${leaves.length}`))
}

let calls = 0
const ctx = {
  agentDefaultModel: { currentSelection: () => ({ provider: 'fake', model: 'directions-smoke' }) },
  llm: {
    async *stream(options) {
      calls += 1
      const input = JSON.parse(options.messages[0].content[0].text)
      const node = input.node
      const valid = node.representatives?.[0]?.arXiv ?? '0000.00000'
      const directions = [{
        nodeId: node.nodeId,
        openProblems: [
          `${node.nodeId} 问题一：什么观测能判定该方向的预测？`,
          `${node.nodeId} 问题二：哪种反例会推翻当前方法？`,
          `${node.nodeId} 问题三：哪个基线尚未被系统比较？`,
        ],
        angles: `${node.nodeId} 的方法张力集中在数据量与先验假设之间。`,
        crossDomain: [{
          domain: 'quantum metrology',
          bridge: '压缩态读出可以迁移到该方向的噪声建模。',
          nodeIds: [node.nodeId],
          papers: [valid, '9999.99999'],
        }],
        confidence: 'grounded',
      }]
      yield { type: 'text-delta', index: 0, text: JSON.stringify({ directions }) }
      yield { type: 'finish', reason: { kind: 'stop' } }
    },
  },
}

const first = await generateAtlasDirections(ctx, root)
assert.equal(first.total, leaves.length)
assert.equal(first.applied, leaves.length)
assert.equal(first.failed.length, 0)
assert.equal(calls, leaves.length)

const written = JSON.parse(await readFile(join(root, 'directions.json'), 'utf8'))
assert.equal(written.length, leaves.length)
for (const entry of written) {
  assert.equal(entry.openProblems.length, 3)
  for (const cross of entry.crossDomain) {
    assert.ok(cross.papers.every((id) => id !== '9999.99999'))
  }
}
const review = await readFile(join(root, 'review.md'), 'utf8')
assert.ok(review.includes('**Open problems**'))
assert.ok(review.includes('**与其它领域的交叉**'))
const log = await readFile(join(root, 'llm-directions.jsonl'), 'utf8')
assert.equal(log.trim().split('\n').length, leaves.length)

const beforeSecond = calls
const second = await generateAtlasDirections(ctx, root)
assert.equal(second.applied, 0)
assert.equal(second.skipped, leaves.length)
assert.equal(calls, beforeSecond)

const report = await verifyAtlas(root, { online: false })
assert.ok(report.ok)
const dbCheck = report.checks.find((check) => check.name === 'db-directions')
assert.ok(dbCheck.detail.startsWith(`${leaves.length}/${leaves.length}`))
console.log(`LLM DIRECTIONS SMOKE OK: ${first.applied} leaves analysed, evidence filtered, verify ${dbCheck.detail.split(' ')[0]}, rerun resumed without model calls`)
