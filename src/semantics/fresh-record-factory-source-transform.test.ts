import assert from 'node:assert/strict'
import test from 'node:test'
import { freshRecordFactorySourceTransform } from './fresh-record-factory-source-transform.js'

const factory = 'function make(value) { return { current: value } }'
const bindings = 'const a = make(null), b = make(2);'
const source = `${factory}\n${bindings}\nexports.a = a; exports.b = b;`
const rewrite = (text: string) => freshRecordFactorySourceTransform({ fileName: 'factory.js', text })

test('a local factory yields separate record allocations at module initialization', () => {
  assert.match(rewrite(source) ?? '', /const a = \(\{ current: null \}\), b = \(\{ current: 2 \}\)/)
})

test('a closed wrapper initializes its own independent factory allocations', () => {
  const nested = `const load = () => { ${factory} ${bindings} return [a, b]; };`
  assert.match(rewrite(nested) ?? '', /const a = \(\{ current: null \}\), b = \(\{ current: 2 \}\)/)
  assert.equal(rewrite(nested.replace('return [a, b]', 'return [a, b, make]')), null)
  assert.equal(rewrite(nested.replace('() =>', '(make) =>')), null)
})

test('factory inlining requires private direct calls and ordinary record initialization', () => {
  for (const changed of [
    `${factory}\n${bindings}`,
    `${source}\neval(code)`,
    `${source}\nmake = replacement`,
    `${source}\nexports.make = make`,
    `${source}\nfunction f(make) {}`,
    source.replace('current:', "'__proto__':"),
    source.replace('make(2)', 'make(effect())')
  ]) {
    assert.equal(rewrite(changed), null, changed)
  }
})

test('filled array factories keep separate allocations inside a constructor', () => {
  const source = `
    function filled(initial) {
      for (var entries = [], i = 0; 31 > i; i++) entries.push(initial);
      return entries;
    }
    export class Root {
      constructor() { this.expiration = filled(-1); this.hidden = filled(null); }
    }
  `
  const output = rewrite(source) ?? ''
  assert.match(output, /this\.expiration = \(function \(\) \{[^}]*entries\.push\(-1\)/)
  assert.match(output, /this\.hidden = \(function \(\) \{[^}]*entries\.push\(null\)/)
  assert.equal(rewrite(source.replace('filled(null)', 'filled(getValue())')), null)
  assert.equal(rewrite(source.replace('entries.push(initial)', 'entries.push(initial + other)')), null)
})
