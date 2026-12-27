import assert from 'node:assert/strict'
import test from 'node:test'
import { resolve } from 'node:path'
import { compile } from '../compiler.js'
import { noPluginCapabilities, type CompilerPlugin } from '../plugins/model.js'

const entry = resolve('test/fixtures/host-namespace-ownership.ts')
const firstDeclaration = resolve('test/fixtures/host-namespace-ownership-first.d.ts')
const secondDeclaration = resolve('test/fixtures/host-namespace-ownership-second.d.ts')

/** A host that claims `sharedClock` by name alone, as a host with one declaration file does. */
const first: CompilerPlugin = {
  name: 'first-host',
  instantiate: () => ({
    producers: () => [],
    lower: () => false,
    capabilities: {
      ...noPluginCapabilities,
      hostNamespaces: {
        roots: new Set(['sharedClock']),
        typeofs: new Map([['sharedClock', 'object']]),
        methods: new Map([['sharedClock.now', { kind: 'path', text: 'first::now' }]]),
        properties: new Map(),
        propertySetters: new Map()
      },
      hostNamespaceRootTypes: new Map([['sharedClock', 'first::Clock']])
    }
  })
}

/** A host that ties the same name to its own declaration, and is merged later. */
const second: CompilerPlugin = {
  name: 'second-host',
  instantiate: () => ({
    producers: () => [],
    lower: () => false,
    capabilities: {
      ...noPluginCapabilities,
      hostNamespaces: {
        roots: new Set(['sharedClock']),
        typeofs: new Map([['sharedClock', 'object']]),
        methods: new Map([['sharedClock.now', { kind: 'path', text: 'second::now' }]]),
        properties: new Map(),
        propertySetters: new Map()
      },
      hostNamespaceRootDeclarations: [{ declarationName: 'sharedClock', declarationFileName: secondDeclaration }],
      hostNamespaceRootTypes: new Map([['sharedClock', 'second::Clock']])
    }
  })
}

const declarationText = 'interface SharedClock { now(): number }\ndeclare var sharedClock: SharedClock;'
const build = (declarations: readonly string[], plugins: readonly CompilerPlugin[]) =>
  compile({
    rootFileNames: [entry, ...declarations],
    projectFileName: null,
    plugins: [...plugins],
    sourceOverlay: new Map([
      ...declarations.map((declaration, index): [string, string] => [
        declaration,
        index === 0 ? declarationText : 'declare var sharedClock: SharedClock;'
      ]),
      [entry, 'export {};\nconst started: number = sharedClock.now();\nconsole.log(started);']
    ])
  })

test('a global two hosts claim belongs to the host whose declaration the program resolves', () => {
  const firsts = build([firstDeclaration], [first, second])
  assert.equal(firsts.diagnostics.clean, true, JSON.stringify(firsts.diagnostics.diagnostics))
  assert.match(firsts.source ?? '', /first::now\(/)
  assert.doesNotMatch(firsts.source ?? '', /second::now\(/)

  const seconds = build([secondDeclaration], [first, second])
  assert.equal(seconds.diagnostics.clean, true, JSON.stringify(seconds.diagnostics.diagnostics))
  assert.match(seconds.source ?? '', /second::now\(/)
  assert.doesNotMatch(seconds.source ?? '', /first::now\(/)
})

test('a global whose declarations merge two hosts is refused with both hosts named', () => {
  const merged = build([firstDeclaration, secondDeclaration], [first, second])
  assert.equal(merged.source, null)
  const message = merged.diagnostics.diagnostics.find((diagnostic) => diagnostic.id === 'host-namespace-ownership/sharedClock')?.message
  assert.match(message ?? '', /sharedClock merges declarations from more than one installed host \(second-host, first-host\)/)
})

test('an exact namespace claim with no other claimant still refuses a foreign declaration', () => {
  const foreign = build([firstDeclaration], [second])
  assert.doesNotMatch(foreign.source ?? '', /second::now\(/)
})
