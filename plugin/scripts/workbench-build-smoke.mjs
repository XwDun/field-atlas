import assert from 'node:assert/strict'
import { registerWorkbenchRoutes } from '../lib/src/workbench.js'

function capture(executor, labeler, director, fulltexter) {
  let route
  let disposed = 0
  registerWorkbenchRoutes({ webServer: { register(value) { route = value; return () => { disposed += 1 } } } }, executor, labeler, director, fulltexter)
  return { request: (req) => route.resource(req), dispose: () => disposed, token: async () => {
    const html = await (await route.resource(new Request('http://localhost/field-atlas/'))).text()
    return html.match(/__FIELD_ATLAS_ACTION__="([^"]+)"/)?.[1]
  } }
}

function startRequest(key, body) {
  const url = new URL('http://localhost/field-atlas/api/build')
  url.searchParams.set('op', 'start')
  url.searchParams.set('key', key)
  url.searchParams.set('payload', JSON.stringify(body))
  return new Request(url)
}

const valid = {
  field: 'Demo atlas', concepts: ['gravitational wave|gravitational-wave', 'machine learning'],
  categories: [], from: '2020-01-01', to: '2022-12-31', outDir: '', maxPapers: 70, seed: 42, offline: true, autoLabel: true,
}

{
  let observed
  const host = capture(async (options) => {
    observed = options
    options.onProgress('crawl', 'test crawl')
    return { root: 'C:/tmp/demo-atlas', digest: 'ok', manifest: { corpus: { retrieved: 70 }, tree: { nodes: 5, leaves: 4 } } }
  }, async (root, signal, onProgress) => {
    assert.equal(root, 'C:/tmp/demo-atlas')
    onProgress('label', 'test labels')
    return { applied: 5 }
  })
  const key = await host.token()
  assert.ok(key)
  const forbidden = await host.request(startRequest('invalid', valid))
  assert.equal(forbidden.status, 403)
  const invalid = await host.request(startRequest(key, { ...valid, from: 'bad' }))
  assert.equal(invalid.status, 400)
  const started = await host.request(startRequest(key, valid))
  assert.equal(started.status, 202)
  const { jobId } = await started.json()
  await new Promise((r) => setTimeout(r, 20))
  const status = await host.request(new Request(`http://localhost/field-atlas/api/build?id=${jobId}`))
  const job = await status.json()
  assert.equal(job.status, 'done')
  assert.equal(job.root, 'C:/tmp/demo-atlas')
  assert.equal(job.papers, 70)
  assert.equal(job.nodes, 5)
  assert.equal(job.labelled, 5)
  assert.equal(job.warning, undefined)
  assert.equal(observed.offline, true)
  assert.equal(observed.concepts.length, 2)
  assert.ok(observed.outDir.length > 3)
  console.log('ok build API validation, progress, completion and result metadata')
}

{
  let directedRoot
  const host = capture(async () => ({
    root: 'C:/tmp/one-click-atlas', digest: 'ok', manifest: { corpus: { retrieved: 70 }, tree: { nodes: 5, leaves: 4 } },
  }), async () => ({ applied: 5 }), async (root, signal, onProgress) => {
    assert.equal(root, 'C:/tmp/one-click-atlas')
    assert.ok(signal instanceof AbortSignal)
    onProgress('directions', 'test directions')
    directedRoot = root
    return { applied: 4, skipped: 0, failed: [], total: 4 }
  })
  const key = await host.token()
  const started = await host.request(startRequest(key, { ...valid, autoDirections: true }))
  assert.equal(started.status, 202)
  const { jobId } = await started.json()
  await new Promise((r) => setTimeout(r, 20))
  const job = await (await host.request(new Request(`http://localhost/field-atlas/api/build?id=${jobId}`))).json()
  assert.equal(job.status, 'done')
  assert.equal(directedRoot, 'C:/tmp/one-click-atlas')
  assert.equal(job.labelled, 5)
  assert.equal(job.directed, 4)
  assert.equal(job.leafTotal, 4)
  assert.equal(job.warning, undefined)
  assert.ok(job.detail.includes('4/4'))
  console.log('ok one-click label + directions pipeline reports both stages')
}

{
  let fullTextRoot
  const host = capture(async () => ({
    root: 'C:/tmp/fulltext-atlas', digest: 'ok', manifest: { corpus: { retrieved: 70 }, tree: { nodes: 5, leaves: 4 } },
  }), undefined, undefined, async (root, options, signal, onProgress) => {
    assert.equal(root, 'C:/tmp/fulltext-atlas')
    assert.equal(options.scope, 'representatives')
    assert.ok(signal instanceof AbortSignal)
    onProgress('fulltext', 'test full text')
    fullTextRoot = root
    return { ok: 4, selected: 4, missing: 0, errors: 0, chars: 12345 }
  })
  const key = await host.token()
  const started = await host.request(startRequest(key, { ...valid, autoLabel: false, autoDirections: false, autoFullText: true }))
  assert.equal(started.status, 202)
  const { jobId } = await started.json()
  await new Promise((r) => setTimeout(r, 20))
  const job = await (await host.request(new Request(`http://localhost/field-atlas/api/build?id=${jobId}`))).json()
  assert.equal(job.status, 'done')
  assert.equal(fullTextRoot, 'C:/tmp/fulltext-atlas')
  assert.equal(job.fullTextOk, 4)
  assert.equal(job.fullTextTotal, 4)
  assert.equal(job.fullTextChars, 12345)
  assert.equal(job.warning, undefined)
  assert.ok(job.detail.includes('4/4'))
  console.log('ok one-click full-text stage writes SQLite metadata')
}

{
  let abortSeen = false
  const host = capture(async (options) => {
    await new Promise((resolve, reject) => {
      options.signal.addEventListener('abort', () => {
        abortSeen = true
        reject(new DOMException('cancelled', 'AbortError'))
      }, { once: true })
    })
  })
  const key = await host.token()
  const start = () => host.request(startRequest(key, valid))
  const first = await start()
  assert.equal(first.status, 202)
  const { jobId } = await first.json()
  const second = await start()
  assert.equal(second.status, 409)
  const cancelUrl = new URL('http://localhost/field-atlas/api/build')
  cancelUrl.searchParams.set('op', 'cancel')
  cancelUrl.searchParams.set('id', jobId)
  cancelUrl.searchParams.set('key', key)
  const cancelled = await host.request(new Request(cancelUrl))
  assert.equal(cancelled.status, 202)
  await new Promise((r) => setTimeout(r, 20))
  const final = await (await host.request(new Request(`http://localhost/field-atlas/api/build?id=${jobId}`))).json()
  assert.equal(final.status, 'cancelled')
  assert.equal(abortSeen, true)
  console.log('ok single-writer guard and cooperative cancellation')
}
{
  const host = capture(async () => ({
    root: 'C:/tmp/preserved-atlas', digest: 'ok', manifest: { corpus: { retrieved: 70 }, tree: { nodes: 5, leaves: 4 } },
  }), async () => { throw new Error('model unavailable') })
  const key = await host.token()
  const started = await host.request(startRequest(key, valid))
  const { jobId } = await started.json()
  await new Promise((r) => setTimeout(r, 20))
  const job = await (await host.request(new Request(`http://localhost/field-atlas/api/build?id=${jobId}`))).json()
  assert.equal(job.status, 'done')
  assert.equal(job.root, 'C:/tmp/preserved-atlas')
  assert.ok(job.warning.includes('model unavailable'))
  console.log('ok label failure preserves the built atlas and returns a warning')
}
console.log('WORKBENCH BUILD SMOKE OK')
