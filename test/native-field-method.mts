import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import test from 'node:test'
import { compile } from '../dist/compiler.js'
import { adoptGeaPackage } from '../dist/plugins/gea/host.js'

const support = './support/framework.mjs'
const { framework }: { framework: { core: string; host: string; plugin: string } } = await import(support)
adoptGeaPackage(resolve(framework.plugin, 'dist/index.js'))
const entry = resolve(import.meta.dirname, 'fixtures/gea-host-namespace-members/native-field-method.ts')

function run(source = readFileSync(entry, 'utf8'), statedModuleSet = false) {
  return compile({
    sourceOverlay: new Map([[entry, source]]),
    rootFileNames: [entry, resolve(framework.core, 'index.d.ts')],
    projectFileName: resolve(import.meta.dirname, 'runtime/module-local-ambient-any-global-guarded.runtime.tsconfig.json'),
    statedModuleSet,
    pluginOptions: new Map([
      ['gea.native-signature-core-root', framework.core],
      ['gea.native-signature-host-root', framework.host]
    ])
  })
}

test('a checked DOM handle stored in a constructor field retains its native method receiver', () => {
  const result = run()
  assert.ok(result.certificate, result.diagnostics.diagnostics.map((d) => d.message).join('\n'))
  assert.ok(result.source, JSON.stringify(result.emissionRefusals))
  assert.match(result.source, /NodeHandle\([^\n]*\.querySelector\(/)
  assert.match(result.source, /\.getBoundingClientRect\(/)
})

test('a type-only mention of a second constructor preserves shared DOM method proofs', () => {
  const source =
    readFileSync(entry, 'utf8') +
    `
    class View {
      root: HTMLElement
      constructor(node: HTMLElement) { this.root = node }
    }
    export class Controller {
      view: View
      constructor(view: View) { this.view = view }
    }
    type ActiveView = import('./native-field-method.js').Controller['view']
    const controller = new Controller(new View(root))
    const current: ActiveView = controller.view
    current.root.style.setProperty('opacity', '1')
    console.log(panel.find())
  `
  const result = run(source, true)
  assert.ok(result.certificate, result.diagnostics.diagnostics.map((d) => d.message).join('\n'))
  assert.ok(result.source, JSON.stringify(result.emissionRefusals))
  assert.match(result.source, /NodeHandle\([^\n]*\.querySelector\(/)
  assert.match(result.source, /\.getBoundingClientRect\(/)
})

test('an alias replacing the method invalidates the unchanged receiver proof', () => {
  const result = run(readFileSync(entry, 'utf8').replace('const panel =', 'root.querySelector = () => null\nconst panel ='))
  assert.ok(!result.source || !/NodeHandle\([^\n]*\.querySelector\(/.test(result.source))
})

test('a checked handle from an imported factory requires an enumerable importer set', () => {
  const source = readFileSync(entry, 'utf8').replace(
    /function layer\(\): HTMLElement \{[^}]+\}/,
    "import { layer } from './native-field-factory.js'"
  )
  assert.ok(source.includes('import { layer }'))
  const open = run(source)
  assert.ok(open.certificate)
  assert.ok(open.emissionRefusals?.some((failure) => failure.key === 'property-access:tagged-union:get:false'))
  const closed = run(source, true)
  assert.ok(closed.certificate)
  assert.ok(closed.source, JSON.stringify(closed.emissionRefusals))
  assert.match(closed.source, /NodeHandle\([^\n]*\.querySelector\(/)
})
