import assert from 'node:assert/strict'
import test from 'node:test'
import { resolve } from 'node:path'
import { compile } from '../compiler.js'
import { noPluginCapabilities, type CompilerPlugin } from '../plugins/model.js'

const file = resolve('test/fixtures/optional-global-helpers.js')
const source = `
  export {}
  function optional() {
    function read() {
      void OptionalBrowserService.currentEntry
    }
    function next() {
      read()
    }
    if ("object" === typeof OptionalBrowserService) next()
    return 4
  }
  if (optional() !== 4) throw new Error("optional helper result changed")
`

const compileFixture = (text: string) =>
  compile({
    rootFileNames: [file],
    projectFileName: resolve('test/runtime/inferred-array-index-absence.tsconfig.json'),
    sourceOverlay: new Map([[file, text]])
  })

test('a missing browser name in a helper referenced only by a dead feature guard can remain unresolvable', () => {
  const result = compileFixture(source)
  assert.deepEqual(result.diagnostics.diagnostics, [])
  assert.ok(result.source)
  assert.match(result.source, /return \(4\);/)
  assert.doesNotMatch(result.source, /optional helper result changed|OptionalBrowserService/)
})

test('an unguarded helper escape or an installed global retains the missing-name diagnostic', () => {
  for (const text of [
    source.replace('return 4', 'const outside = { read }; outside.read(); return 4'),
    source.replace('export {}', 'export {}; const host = globalThis; Reflect.defineProperty(host, "OptionalBrowserService", { value: {} })')
  ]) {
    const result = compileFixture(text)
    assert.equal(result.source, null)
    assert.ok(result.diagnostics.diagnostics.some((diagnostic) => diagnostic.message.includes("Cannot find name 'OptionalBrowserService'")))
  }
})

test('an absent global guard excludes unrelated effects only while the global cannot be installed', () => {
  const guarded = `
    export {}
    if ('object' === typeof OptionalBrowserService) MissingBrowserOperation()
    console.log('fallback')
  `
  const off = compileFixture(guarded)
  assert.ok(off.source, JSON.stringify(off.diagnostics.diagnostics))
  const installed = compileFixture(
    guarded.replace('export {}', 'export {}; Reflect.defineProperty(globalThis, "OptionalBrowserService", {value: {}})')
  )
  assert.ok(installed.diagnostics.diagnostics.some((diagnostic) => diagnostic.message.includes('MissingBrowserOperation')))
})

test('host-declared absence keeps a guarded replacement out of source value flow', () => {
  const absentFeature: CompilerPlugin = {
    name: 'absence-feature',
    instantiate: () => ({
      producers: () => [],
      lower: () => false,
      capabilities: { ...noPluginCapabilities, absentGlobals: new Set(['OptionalBrowserService']) }
    })
  }
  const result = compile({
    rootFileNames: [file],
    projectFileName: resolve('test/runtime/inferred-array-index-absence.tsconfig.json'),
    plugins: [absentFeature],
    sourceOverlay: new Map([
      [
        file,
        `
      export {}
      let update = () => 4
      if ("undefined" !== typeof OptionalBrowserService) {
        update = OptionalBrowserService.update
      }
      if (update() !== 4) throw new Error("fallback was replaced")
    `
      ]
    ])
  })
  assert.ok(result.source, JSON.stringify(result.diagnostics.diagnostics))
  assert.match(result.source, /return \(4\);/)
  assert.doesNotMatch(result.source, /fallback was replaced|OptionalBrowserService/)
})
