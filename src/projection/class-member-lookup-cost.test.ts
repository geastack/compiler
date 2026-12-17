import assert from 'node:assert/strict'
import test from 'node:test'
import type { DeclarationId } from '../identity/ids.js'
import type { ClassLayout } from './classes.js'
import { classMemberOf, classMethodOverrideOf } from './fields.js'

// A root declaring `read` and `hook` as methods and fields `a`-`d`, under
// `depth` subclasses that each restate `a`-`d` and `hook` with `declare`.
// Every `classes.get` is counted: a lookup that re-walked the ancestors at
// each `declare` field grew exponentially with the depth (1,864,131 reads
// for `read` at depth 10, against 11 on a chain without the restatements).
const restatedChain = (depth: number) => {
  const id = (index: number) => index as unknown as DeclarationId
  const layouts = new Map<DeclarationId, ClassLayout>()
  layouts.set(id(0), {
    base: null,
    fields: ['a', 'b', 'c', 'd'].map((key) => ({ key })),
    accessors: [],
    methods: [{ key: 'read' }, { key: 'hook' }]
  } as unknown as ClassLayout)
  for (let index = 1; index <= depth; index++)
    layouts.set(id(index), {
      base: id(index - 1),
      fields: ['a', 'b', 'c', 'd', 'hook'].map((key) => ({ key, ambient: true })),
      accessors: [],
      methods: []
    } as unknown as ClassLayout)
  let reads = 0
  const classes: ReadonlyMap<DeclarationId, ClassLayout> = {
    get: (declaration: DeclarationId) => {
      reads++
      return layouts.get(declaration)
    }
  } as ReadonlyMap<DeclarationId, ClassLayout>
  const counted = <T>(lookup: () => T): { result: T; reads: number } => {
    reads = 0
    const result = lookup()
    return { result, reads }
  }
  return { classes, leaf: id(depth), root: id(0), counted }
}

test('a member lookup through restating `declare` fields reads each ancestor a bounded number of times', () => {
  for (const depth of [2, 4, 6, 8, 10]) {
    const { classes, leaf, root, counted } = restatedChain(depth)
    const levels = depth + 1

    // An unrelated method: no field restates it, so one walk to the root.
    const unrelated = counted(() => classMemberOf(classes, leaf, 'read'))
    assert.equal(unrelated.result?.kind, 'method')
    assert.equal(unrelated.result?.owner, root)
    assert.equal(unrelated.reads, levels, `read at depth ${depth}`)

    // A key restated over a field: the lowest restatement is the member, after
    // one walk to the field it restates.
    const overField = counted(() => classMemberOf(classes, leaf, 'a'))
    assert.equal(overField.result?.kind, 'field')
    assert.equal(overField.result?.owner, leaf)
    assert.ok(overField.reads <= 2 * levels, `a at depth ${depth}: ${overField.reads} reads`)

    // A key restated at every level over a method: every restatement is passed
    // and the method answers, from one ancestor walk shared by all of them.
    const overMethod = counted(() => classMemberOf(classes, leaf, 'hook'))
    assert.equal(overMethod.result?.kind, 'method')
    assert.equal(overMethod.result?.owner, root)
    assert.ok(overMethod.reads <= 2 * levels, `hook at depth ${depth}: ${overMethod.reads} reads`)

    const overrideSlot = counted(() => classMethodOverrideOf(classes, leaf, 'hook'))
    assert.equal(overrideSlot.result, null)
    assert.ok(overrideSlot.reads <= 2 * levels + 1, `hook's override slot at depth ${depth}: ${overrideSlot.reads} reads`)
  }
})
