import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import test from 'node:test'
import { compile } from '../../compiler.js'

test('a missing callable on the host global can be tested before invocation', () => {
  const entry = resolve('test/runtime/host-callable-probe.ts')
  const source = `
    declare global {
      var optionalProbe: (key: string) => { matches: boolean }
    }
    function probe() {
      return globalThis.optionalProbe ? globalThis.optionalProbe('touch').matches : false
    }
    console.log(probe())
    export {}
  `
  const result = compile({
    rootFileNames: [entry],
    projectFileName: resolve('test/runtime/tsconfig.json'),
    sourceOverlay: new Map([[entry, source]]),
    closedScriptScope: true,
    statedModuleSet: true
  })
  assert.ok(result.certificate)
  assert.ok(result.source)
  assert.ok(result.source.includes('gea_callable_value.tag() == gea::Value::Tag::Undefined'))
  assert.ok(result.source.includes('return {}; return gea::detail::DynamicCarrier'))
  assert.ok(result.source.includes('.invoke != nullptr'))
})
