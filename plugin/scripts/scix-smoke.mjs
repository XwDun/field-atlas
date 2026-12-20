#!/usr/bin/env node
/**
 * Science Space compatibility gate.
 *
 * Checks the bundle manifest and the two DSH surfaces the Science Space
 * 0.11.7 host actually consumes: a native `./client` entry and a
 * `webServer.register` route. It does not launch the desktop client.
 */
import { readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { registerWorkbenchRoutes } from '../lib/src/workbench.js'

const plugin = resolve(import.meta.dirname, '..')
const pkg = JSON.parse(await readFile(join(plugin, 'package.json'), 'utf8'))
const client = await readFile(join(plugin, 'client.js'), 'utf8')
const fail = (message) => { throw new Error(message) }

if (pkg.name !== 'dsh-field-atlas') fail('unexpected package name')
if (pkg.dsh?.client?.platform !== 'web') fail('missing dsh.client.platform=web')
if (pkg.exports?.['./client'] !== './client.js') fail('missing ./client export')
if (pkg.dsh?.bundle?.patch !== './cordis.patch.yml') fail('missing bundle patch')
if (!client.includes("new URL('/field-atlas/', document.baseURI)")) fail('client must use the absolute /field-atlas/ route')
if (!client.includes("ctx.slots.inject('main'")) fail('client must register the main workspace')
if (!client.includes("ctx.slots.inject('sidebar.panellist'")) fail('client must register the sidebar entry')

const routes = []
const ctx = {
  webServer: {
    register(route) {
      routes.push(route)
      return () => {}
    },
  },
}
registerWorkbenchRoutes(ctx, async () => { throw new Error('build not used in this smoke') })
if (routes.length !== 1) fail('expected exactly one webServer route')
if (routes[0].kind !== 'prefix' || routes[0].path !== '/field-atlas') fail('unexpected route registration')

const page = await routes[0].resource(new Request('http://localhost/field-atlas/'))
if (page.status !== 200) fail(`workbench route returned ${page.status}`)
const html = await page.text()
for (const needle of ['Field Atlas', 'data-view="query"', '__FIELD_ATLAS_ACTION__']) {
  if (!html.includes(needle)) fail(`workbench page missing ${needle}`)
}

const sampleRoot = process.argv[2]
if (sampleRoot) {
  const res = await routes[0].resource(new Request(`http://localhost/field-atlas/api/atlas?root=${encodeURIComponent(resolve(sampleRoot))}`))
  if (res.status !== 200) fail(`atlas API returned ${res.status}: ${(await res.text()).slice(0, 200)}`)
  const data = await res.json()
  if (data.schema !== 'field-atlas/workbench/1') fail('atlas API returned the wrong schema')
  if (!Array.isArray(data.tree) || !Array.isArray(data.papers)) fail('atlas API is missing tree/papers')
  console.log(`SCIENCE SPACE SMOKE OK: ${pkg.name}@${pkg.version}, route ${routes[0].path}, ${data.papers.length} papers`)
} else {
  console.log(`SCIENCE SPACE SMOKE OK: ${pkg.name}@${pkg.version}, route ${routes[0].path}`)
}
