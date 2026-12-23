import assert from 'node:assert/strict'
import test from 'node:test'
import { resolve } from 'node:path'
import { compile } from '../../../compiler.js'

for (const member of ['[key] = 2', 'get [key]() { return 2 }']) {
  test(`inherited unretained symbol identity refuses own-key enumeration: ${member}`, () => {
    const entry = resolve('test/runtime/native-symbol-property-identity.runtime.ts')
    const result = compile({
      rootFileNames: [entry],
      projectFileName: null,
      sourceOverlay: new Map([
        [
          entry,
          `const key = Symbol('key'); class Base { ${member} }; class Child extends Base {} console.log(Reflect.ownKeys(new Child()).length);`
        ]
      ])
    })
    assert.ok(result.certificate, 'the input must reach native emission')
    assert.ok(result.emissionRefusals.some((refusal) => JSON.stringify(refusal).includes('no retained runtime identity')))
  })
}

test('symbol data storage cannot erase a neighboring string accessor', () => {
  const entry = resolve('test/runtime/native-symbol-property-identity.runtime.ts')
  const result = compile({
    rootFileNames: [entry],
    projectFileName: null,
    sourceOverlay: new Map([
      [
        entry,
        `const key = Symbol('key'); const object = { get value() { return 7 }, [key]: 1 }; console.log(object.value, Reflect.ownKeys(object).length);`
      ]
    ])
  })
  assert.equal(result.certificate, null)
  assert.ok(result.diagnostics.diagnostics.some((entry) => entry.message.includes('preserves both index storage and accessor descriptors')))
})

test('function-local unique symbols cannot become fixed class member keys', () => {
  const entry = resolve('test/runtime/native-symbol-property-identity.runtime.ts')
  const result = compile({
    rootFileNames: [entry],
    projectFileName: null,
    sourceOverlay: new Map([
      [
        entry,
        `function makeClass() {
          const key: unique symbol = Symbol('key')
          return class Local {
            [key]: number = 1
          }
        }
        const First = makeClass()
        const Second = makeClass()
        console.log(new First(), new Second())`
      ]
    ])
  })
  assert.equal(result.certificate, null)
  assert.ok(
    result.diagnostics.diagnostics.some((entry) =>
      entry.message.includes('function-local unique symbol') && entry.message.includes('fixed class member key')
    ),
    'the class lifecycle must refuse a per-evaluation symbol identity before native layout'
  )
})

test('function-local unique symbols cannot become fixed class method keys', () => {
  const entry = resolve('test/runtime/native-symbol-property-identity.runtime.ts')
  const result = compile({
    rootFileNames: [entry],
    projectFileName: null,
    sourceOverlay: new Map([
      [
        entry,
        `function makeClass() {
          const key: unique symbol = Symbol('key')
          return class Local {
            [key]() { return 1 }
          }
        }
        const First = makeClass()
        const Second = makeClass()
        console.log(new First(), new Second())`
      ]
    ])
  })
  assert.equal(result.certificate, null)
  assert.ok(
    result.diagnostics.diagnostics.some((entry) =>
      entry.message.includes('function-local unique symbol') && entry.message.includes('fixed class member key')
    ),
    'the class lifecycle must refuse a per-evaluation symbol identity before native layout'
  )
})

test('module-level unique symbols remain valid fixed class member keys', () => {
  const entry = resolve('test/runtime/native-symbol-property-identity.runtime.ts')
  const result = compile({
    rootFileNames: [entry],
    projectFileName: null,
    sourceOverlay: new Map([
      [
        entry,
        `const fieldKey: unique symbol = Symbol('field')
        const methodKey: unique symbol = Symbol('method')
        class Stable {
          [fieldKey]: number = 1
          [methodKey]() { return this[fieldKey] }
        }
        console.log(new Stable())`
      ]
    ])
  })
  assert.ok(result.certificate, 'module-evaluated symbol identities must remain eligible for native class layout')
  assert.ok(
    !result.diagnostics.diagnostics.some((entry) =>
      entry.message.includes('function-local unique symbol') && entry.message.includes('fixed class member key')
    ),
    'module-evaluated symbol identities must remain eligible for fixed class layout keys'
  )
})


test('function-local aliases of module-level unique symbols retain the stable class member key', () => {
  const entry = resolve('test/runtime/native-symbol-property-identity.runtime.ts')
  const result = compile({
    rootFileNames: [entry],
    projectFileName: null,
    sourceOverlay: new Map([
      [
        entry,
        `const stableKey: unique symbol = Symbol('stable')
        function makeClass() {
          const localKey: typeof stableKey = stableKey
          return class Local {
            [localKey]: number = 1
          }
        }
        console.log(new (makeClass())())`
      ]
    ])
  })
  assert.ok(
    result.certificate,
    'a function-local binding that aliases a module-evaluated unique symbol must retain the original stable key'
  )
  assert.ok(
    !result.diagnostics.diagnostics.some((entry) =>
      entry.message.includes('function-local unique symbol') && entry.message.includes('fixed class member key')
    ),
    'the local alias must not be mistaken for a fresh per-evaluation Symbol'
  )
})
