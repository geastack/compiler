import assert from 'node:assert/strict'
import test from 'node:test'
import { runInNewContext } from 'node:vm'
import { reusedPostfixBindingSourceTransform } from './reused-postfix-binding-source-transform.js'

const source = `
  let counter = 31
  function render(hydrate) {
    let prefix = "id"
    if (hydrate) {
      var part = "tree"
      prefix += part
      part = counter++
      prefix += part.toString(32)
    } else (part = counter++), (prefix += part.toString(32))
    return prefix
  }
  JSON.stringify([render(false), render(true), render(false)])
`
const transform = (text: string) => reusedPostfixBindingSourceTransform({ fileName: 'counter.js', text })

test('postfix resets across conditional branches preserve evaluation and radix results', () => {
  const rewritten = transform(source)
  assert.ok(rewritten)
  assert.equal(runInNewContext(rewritten), '["idv","idtree10","id11"]')
  assert.equal(runInNewContext(rewritten), runInNewContext(source))
})

test('postfix reset splitting declines observable shared bindings', () => {
  for (const text of [
    source.replace('return prefix', 'return part'),
    source.replace('part = counter++', 'part = part++'),
    source.replace('prefix += part\n', 'prefix += part; eval("part")\n'),
    source.replace('if (hydrate)', 'while (hydrate) if (hydrate)'),
    source.replace('prefix += part\n', 'prefix += part; const capture = () => part\n')
  ])
    assert.equal(transform(text), null)
})
