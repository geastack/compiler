import assert from 'node:assert/strict'
import test from 'node:test'
import { resolve } from 'node:path'
import { compile } from '../compiler.js'

const file = resolve('test/fixtures/throwing-slot-replacement.js')
const source = `
  let count = 0
  var state = { slot: { run: function () { throw new Error('not installed') } } }
  function replace() { count = 42 }
  state.slot = { run: replace }
  state.slot.run()
  if (count !== 42) throw new Error('replacement did not execute')
`

const compileFixture = (text: string) =>
  compile({
    rootFileNames: [file],
    projectFileName: resolve('test/runtime/inferred-array-index-absence.tsconfig.json'),
    sourceOverlay: new Map([[file, text]])
  })

test('an inferred throwing placeholder does not impose a return contract on a replacement', () => {
  const result = compileFixture(source)
  assert.deepEqual(result.diagnostics.diagnostics, [])
  assert.match(result.source ?? '', /replacement did not execute/)
})

test('an explicit JS annotation keeps its throwing return contract', () => {
  const text = source.replace('var state', '/** @type {{slot: {run: () => never}}} */\nvar state')
  const result = compileFixture(text)
  assert.equal(result.source, null)
  assert.ok(result.diagnostics.diagnostics.some((diagnostic) => diagnostic.id.startsWith('checker/2322/')))
})
