// Execute the actual no-build client entry against a minimal Cordis face.
// Only the factory's module local is exposed for assertions; all registration
// code runs unchanged. This catches module-loader and API-shape errors early.
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import assert from 'node:assert/strict'

let descriptor
const context = {
  console,
  URL,
  document: { baseURI: 'dsh-app://app/' },
  window: {
    __ModuleLoader__: {
      load(value) { descriptor = value },
    },
  },
}
const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  .replace('const module = { exports: {} }', 'const module = globalThis.__testModule = { exports: {} }')
runInNewContext(source, context)
assert.equal(descriptor.id, 'dsh-field-atlas')
const returned = descriptor.factory((name) => {
  assert.equal(name, 'react')
  return { createElement: (...args) => ({ args }), useMemo: (fn) => fn() }
})
const plugin = context.__testModule.exports
assert.equal(returned, plugin, 'the module system consumes the factory return value')
assert.deepEqual(Array.from(plugin.inject), ['slots', 'sidebarRightTabs'])

let tabDefinition
const registrations = []
const disposers = []
const ctx = {
  effect(fn) { disposers.push(fn()) },
  sidebarRightTabs: {
    register(definition) { tabDefinition = definition; return () => {} },
  },
  slots: {
    inject(_name, fn) { return fn() },
    register(definition, component) {
      registrations.push({ definition, component })
      return () => {}
    },
  },
}
plugin.apply(ctx)
const right = registrations.find((r) => r.definition.name === 'sidebar.right.pane.tab')
const main = registrations.find((r) => r.definition.name === 'main')
const panel = registrations.find((r) => r.definition.name === 'sidebar.panellist')
assert.equal(tabDefinition.id, 'dsh-field-atlas/workbench')
assert.equal(tabDefinition.kind, 'field-atlas')
assert.equal(tabDefinition.keepMounted, true)
assert.equal(tabDefinition.guide[0].title(), 'Field Atlas')
assert.equal(right.definition.key, tabDefinition.id)
assert.equal(main.definition.key, 'field-atlas')
assert.equal(panel.definition.id, main.definition.key)
assert.equal(panel.definition.label(), 'Field Atlas 科研工作台')
assert.equal(panel.component({ size: 18 }).args[0], 'svg')
assert.equal(disposers.length, 4)

const rightElement = right.component({
  useTabInfo: () => ({ tab: { navigation: { params: { root: 'C:\\atlas root' }, revision: 0 } } }),
})
const rightFrame = rightElement.args[0](rightElement.args[1])
assert.equal(rightFrame.args[0], 'iframe')
assert.equal(rightFrame.args[1].src, 'dsh-app://app/field-atlas/?root=C%3A%5Catlas+root')
const mainElement = main.component()
const mainFrame = mainElement.args[0](mainElement.args[1])
assert.equal(mainFrame.args[0], 'iframe')
assert.equal(mainFrame.args[1].src, 'dsh-app://app/field-atlas/')
assert.equal(mainFrame.args[1].style.flex, '1 1 auto')
console.log('CLIENT SMOKE OK: plugin exports, left sidebar entry, global main workbench, right tab, desktop-safe URLs')
