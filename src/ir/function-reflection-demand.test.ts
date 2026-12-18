import assert from 'node:assert/strict'
import test from 'node:test'
import { resolve } from 'node:path'
import { compile } from '../compiler.js'
import { functionReflectionDemandOf } from './function-reflection-demand.js'

test('a replaced overloaded intrinsic does not turn its captured identity into an invocation ABI', () => {
  const entry = resolve('test/fixtures/captured-overloaded-intrinsic.js')
  const compileAlias = (before: string) =>
    compile({
      rootFileNames: [entry],
      projectFileName: null,
      sourceOverlay: new Map([
        [
          entry,
          `export {};
        ${before}
        var assign = Object.assign;
        const result = assign({ value: 1 }, { value: 42 });
        console.log(result.value);
      `
        ]
      ])
    })
  const intact = compileAlias('')
  assert.ok(intact.source, JSON.stringify(intact.refusals))
  const replaced = compileAlias('Object.assign = Object.assign.bind(Object);')
  assert.equal(replaced.source, null)
  assert.ok(replaced.refusals.some(({ key }) => key === 'call-abi:native-own-assignment'))
  assert.equal(
    replaced.refusals.some(({ key }) => key.startsWith('conversion:callable-identity->function-value-dispatch')),
    false
  )
})

test('a Function used as an unknown logical receiver retains its observable metadata', () => {
  const result = compile({
    rootFileNames: [resolve('test/runtime/native-function-logical-receiver.runtime.ts')],
    projectFileName: resolve('test/runtime/tsconfig.json'),
    closedScriptScope: true,
    includeIr: true
  })
  assert.equal(result.source !== null, true, JSON.stringify(result.refusals))
  assert.deepEqual(functionReflectionDemandOf(result.irBodies ?? []), { facts: true, sources: true })
  assert.match(result.source ?? '', /entryWithFacts</)
})

test('name and length reflection retain facts without original function source', () => {
  const result = compile({
    rootFileNames: [resolve('test/runtime/function-metadata-does-not-retain-source.runtime.js')],
    projectFileName: resolve('test/runtime/tsconfig.json'),
    closedScriptScope: true,
    includeIr: true
  })
  assert.equal(result.source !== null, true, JSON.stringify(result.refusals))
  assert.deepEqual(functionReflectionDemandOf(result.irBodies ?? []), { facts: true, sources: false })
  assert.doesNotMatch(result.source ?? '', /return x \+ 7331/)
})

test('ordinary invocation does not retain Function reflection metadata', () => {
  const entry = resolve('test/runtime/unobserved-function-reflection.ts')
  const result = compile({
    rootFileNames: [entry],
    projectFileName: null,
    closedScriptScope: true,
    includeIr: true,
    sourceOverlay: new Map([[entry, 'export {}; function answer(): number { return 7 }; console.log(answer())']])
  })
  assert.equal(result.source !== null, true, JSON.stringify(result.refusals))
  assert.deepEqual(functionReflectionDemandOf(result.irBodies ?? []), { facts: false, sources: false })
})

test('loose nullish checks on optional callbacks do not retain metadata for the whole program', () => {
  const entry = resolve('test/runtime/nullish-callback-reflection.ts')
  for (const comparison of ['o.callback != null', 'null == o.callback', 'undefined != o.callback', 'o.callback == undefined']) {
    const result = compile({
      rootFileNames: [entry],
      projectFileName: null,
      closedScriptScope: true,
      includeIr: true,
      sourceOverlay: new Map([
        [
          entry,
          `export {};
        interface Options { callback?: (() => void) | null }
        function check(o: Options): boolean { return ${comparison} }
        function answer(): void { console.log(7) }
        console.log(check({callback:answer}), check({callback:null}), check({}))`
        ]
      ])
    })
    assert.ok(result.source, JSON.stringify(result.refusals))
    assert.ok(result.irBodies?.length)
    assert.deepEqual(functionReflectionDemandOf(result.irBodies), { facts: false, sources: false }, comparison)
    assert.doesNotMatch(result.source, /entryWithFacts</)
  }
})
