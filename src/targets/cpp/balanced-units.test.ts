import assert from 'node:assert/strict'
import test from 'node:test'
import { balanceCppUnits, cppUnitByteBudget, splitCppProgram, type CppUnitItem } from './balanced-units.js'
import { createCppDocumentBuilder, emptyCppFacts, render } from './document.js'
import type { CppRenderedUnit } from './translation-unit.js'

const unit = (name: string, bytes = 100): CppRenderedUnit => {
  const builder = createCppDocumentBuilder()
  builder.append({ text: `${name}:${' '.repeat(bytes)}`, facts: emptyCppFacts })
  return { role: 'module', fileName: `${name}.cpp`, sourceFile: `${name}.ts`, source: render(builder.seal()) }
}

test('balanced grouping retains every source exactly once and bounds small batches', () => {
  const input = Array.from({ length: 180 }, (_, index) => unit(`module-${index}`, 7000))
  const output = balanceCppUnits(input, 'app')
  assert.ok(output.length < input.length / 2)
  assert.deepEqual(
    output.flatMap((entry) => entry.sourceFiles ?? (entry.sourceFile ? [entry.sourceFile] : [])).sort(),
    input.map((entry) => entry.sourceFile).sort()
  )
  for (const entry of output) {
    assert.ok(entry.source.length <= 64 * 1024 + 16)
    assert.ok((entry.sourceFiles?.length ?? 1) <= 16)
  }
  assert.deepEqual(balanceCppUnits([...input].reverse(), 'app'), output)
})

test('large and non-module units remain separate; unrelated buckets stay stable after an edit', () => {
  const large = unit('large', 20000)
  const header = { ...unit('header'), role: 'header' as const }
  const input = [large, header, ...Array.from({ length: 180 }, (_, index) => unit(`module-${index}`))]
  const before = balanceCppUnits(input, 'app')
  assert.equal(before[0], large)
  assert.equal(before[1], header)
  const after = balanceCppUnits(
    input.map((entry) => (entry.fileName === 'module-40.cpp' ? unit('module-40', 400) : entry)),
    'app'
  )
  assert.deepEqual(
    before.map((entry) => entry.fileName),
    after.map((entry) => entry.fileName)
  )
  assert.equal(before.filter((entry, index) => entry.source !== after[index]?.source).length, 1)
})

test('a large shared header amortizes medium modules while respecting the per-file byte budget', () => {
  const header = { ...unit('header', cppUnitByteBudget), role: 'header' as const }
  const table = { ...unit('table', 2000), sourceFile: null }
  const huge = unit('huge', cppUnitByteBudget + 1)
  const modules = Array.from({ length: 256 }, (_, i) => unit(`m-${i}`, 64 * 1024))
  const input = [header, table, huge, ...modules]
  const groups = balanceCppUnits(input, 'app')
  assert.deepEqual(groups.slice(0, 3), [header, table, huge])
  assert.ok(groups.length < modules.length / 6)
  assert.deepEqual(
    groups
      .slice(3)
      .flatMap((entry) => entry.sourceFiles ?? (entry.sourceFile ? [entry.sourceFile] : []))
      .sort(),
    modules.map((entry) => entry.sourceFile).sort()
  )
  for (const group of groups.slice(3)) {
    assert.ok(Buffer.byteLength(group.source) <= cppUnitByteBudget)
    assert.ok((group.sourceFiles?.length ?? 1) <= 32)
  }
  assert.deepEqual(balanceCppUnits([header, table, huge, ...modules.reverse()], 'app'), groups)
})

test('balanced batches count UTF-8 bytes and never recombine split definitions from one owner', () => {
  const header = { ...unit('header', cppUnitByteBudget), role: 'header' as const }
  const modules = Array.from({ length: 64 }, (_, i) => unit(`part-${i}`))
  // Find two members in a single bucket without depending on the hash function.
  const batch = balanceCppUnits([header, ...modules], 'app').find((entry) => entry.sourceFiles !== undefined)
  assert.ok(batch?.sourceFiles)
  const [first, second] = modules.filter((entry) => batch.sourceFiles?.includes(entry.sourceFile ?? ''))
  assert.ok(first && second)
  const builder = createCppDocumentBuilder()
  builder.append({ text: 'é'.repeat(cppUnitByteBudget / 4), facts: emptyCppFacts })
  const source = render(builder.seal())
  assert.equal(balanceCppUnits([header, { ...first, source }, { ...second, source }], 'app').length, 3)
  assert.equal(balanceCppUnits([header, first, { ...second, sourceFile: first.sourceFile }], 'app').length, 3)
  assert.equal(balanceCppUnits([header, first, second], 'app').length, 2)
})

test('large programs split tables and virtual methods without moving the globals', () => {
  const plain = (text: string) => ({ text, facts: emptyCppFacts })
  const methods = Array.from({ length: 10 }, (_, i) => [plain(`method-${i}`)])
  const tables = Array.from({ length: 10 }, (_, i) => [plain(`field-${i}`)])
  const program = (items: readonly CppUnitItem[]) => {
    const builder = createCppDocumentBuilder()
    builder.append(plain('globals'))
    for (const item of items) for (const artifact of item) builder.append(artifact)
    builder.append(plain('entry'))
    return render(builder.seal())
  }
  const split = (budget: number) => splitCppProgram('game', program, [plain('start')], [plain('end')], methods, tables, budget)
  const small = split(256)
  assert.equal(small.length, 1)
  assert.equal(small[0]?.source, program([...methods, ...tables]))
  const medium = split(128)
  assert.equal(medium[0]?.source, program(methods))
  const large = split(48)
  assert.equal(large[0]?.source, program([]))
  for (const units of [medium, large]) {
    assert.equal(units[0]?.fileName, 'game.cpp')
    assert.equal(new Set(units.map((unit) => unit.fileName)).size, units.length)
    const text = units.map((unit) => unit.source).join('\n')
    for (const [member] of [...methods, ...tables]) assert.equal(text.split(member!.text).length, 2)
    for (const unit of units.slice(1)) {
      assert.ok(unit.source.startsWith('start\n') && unit.source.endsWith('end'))
      assert.ok(unit.source.length <= (units === large ? 48 : 128))
    }
  }
})
