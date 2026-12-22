import assert from 'node:assert/strict'
import test from 'node:test'
import type { DeclarationId, FunctionId } from '../identity/ids.js'
import type { ClassLayout } from './classes.js'
import { virtualMethodFamiliesOf } from './dispatch.js'

// Counts every `classes.get`. Finding a family's field implementors walked
// every class for every member entry, checking ancestry for each, so `count`
// unrelated classes with one method each cost `count`² reads (4,000,000 at
// 2,000 classes) to find no family at all.
class CountingClasses extends Map<DeclarationId, ClassLayout> {
  reads = 0
  override get(declaration: DeclarationId): ClassLayout | undefined {
    this.reads++
    return super.get(declaration)
  }
}

const id = (name: string) => name as unknown as DeclarationId
const callable = (name: string) => name as unknown as FunctionId
const layout = (base: string | null, methods: readonly string[], fields: readonly string[] = []): ClassLayout =>
  ({
    base: base === null ? null : id(base),
    fields: fields.map((key) => ({ key })),
    accessors: [],
    methods: methods.map((key) => ({ key, callable: callable(`${key}-body`) }))
  }) as unknown as ClassLayout

const unrelatedClasses = (count: number): CountingClasses => {
  const classes = new CountingClasses()
  for (let index = 0; index < count; index++) classes.set(id(`C${index}`), layout(null, [`m${index}`]))
  return classes
}

test('unrelated classes cost the families pass a bounded number of reads per class', () => {
  for (const count of [100, 500, 1000, 2000]) {
    const classes = unrelatedClasses(count)
    assert.deepEqual(virtualMethodFamiliesOf(classes), [])
    assert.ok(classes.reads <= 4 * count, `${count} classes: ${classes.reads} reads`)
  }
})

test('a field shadowing a base method among unrelated classes is still its family implementor', () => {
  for (const count of [100, 2000]) {
    const classes = unrelatedClasses(count)
    classes.set(id('Base'), layout(null, ['run']))
    classes.set(id('Child'), layout('Base', [], ['run']))
    // A field under the same key in a class outside the family is no implementor.
    classes.set(id('Stranger'), layout(null, [], ['run']))
    const families = virtualMethodFamiliesOf(classes)
    assert.equal(families.length, 1)
    const [family] = families
    assert.equal(family?.root, id('Base'))
    assert.equal(family?.key, 'run')
    assert.equal(family?.role, 'call')
    assert.deepEqual(
      family?.fieldImplementors?.map((implementor) => implementor.declaration),
      [id('Child')]
    )
    assert.ok(classes.reads <= 4 * (count + 3), `${count} classes with a shadow: ${classes.reads} reads`)
  }
})
