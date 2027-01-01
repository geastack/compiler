import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import test from 'node:test'
import { compile } from '../dist/compiler.js'

const entry = resolve('test/runtime/array-tuple-flatmap-empty.ts')
const program = readFileSync(entry, 'utf8')
const reversed = program.replace('origin && destination ? ', '!origin || !destination ? [] : ').replace(' : []\n', '\n')
const expression = program.replace(
  /flatMap\(\(\[start, end, distance\]\) => \{[\s\S]*?\n\}\)/,
  'flatMap(([start, end, distance]) =>\n' +
    '  stations.has(start) && stations.has(end)\n' +
    '    ? [[stations.get(start)!, stations.get(end)!, distance] as [Station, Station, number]] : [])'
)
assert.notEqual(reversed, program)
assert.notEqual(expression, program)

function certified(source: string, closedScriptScope: boolean) {
  const result = compile({
    rootFileNames: [entry],
    projectFileName: resolve('test/runtime/tsconfig.json'),
    closedScriptScope,
    sourceOverlay: new Map([[entry, source]])
  })
  assert.equal(result.diagnostics.diagnostics.length, 0, result.diagnostics.diagnostics.map((d) => d.message).join('\n'))
  assert.ok(result.certificate, result.refusals.map((r) => r.key + ': ' + r.reason).join('\n'))
  assert.ok(result.source, result.emissionRefusals.map((r) => r.reason).join('\n'))
  // The list leaves the callback. A contextual read-only view cannot escape.
  assert.equal(
    result.certificate.conversionNodeIds.some((id) => id.endsWith('#read-only-array-arms')),
    false
  )
  return result.source
}

for (const closedScriptScope of [false, true]) {
  const scope = closedScriptScope ? 'closed' : 'open'
  for (const [label, source] of [
    ['empty false arm', program],
    ['empty true arm', reversed],
    ['expression body', expression]
  ] as const) {
    test(scope + ' scope certifies flatMap returning a tuple list with ' + label, () => {
      assert.match(certified(source, closedScriptScope), /gea::runtime::array::flatMap\(/)
    })
  }
  test(scope + ' scope keeps an explicit undefined entry distinct from an empty list', () => {
    const source = `const flags = [false, true, false]
const values = flags.flatMap(flag => flag ? [undefined] : [])
console.log('kept=' + values.length)`
    const emitted = certified(source, closedScriptScope)
    assert.equal(emitted.match(/->push\(\(gea::Undefined\{\}\)\)/g)?.length, 1)
  })
  test(scope + ' scope keeps a custom flatMap callback independent of the method result', () => {
    // The method returns a wider array, but its callback produces mutable number lists.
    const source = `class Router {
  flatMap(select: (keep: boolean) => number[]): (number | string)[] {
    const list = select(true)
    const other = select(false)
    list.push(9)
    return [String(list.length + other.length)]
  }
}
const values = new Router().flatMap(keep => keep ? [1] : [])
console.log('kept=' + values[0])`
    const emitted = certified(source, closedScriptScope)
    assert.doesNotMatch(emitted, /gea::runtime::array::flatMap\(/)
    assert.match(emitted, /gea::Ref<gea::ArrayObject<double>> \w+\(bool /)
    assert.match(emitted, /gea::runtime::array::push\(/)
  })
}
