import type { DeclarationId, FunctionId } from '../identity/ids.js'
import { constructedBaseOf, type ClassLayout } from '../projection/classes.js'

type Layout = Pick<ClassLayout, 'declaration' | 'base' | 'prototypeBase' | 'constructor'> & {
  readonly fields: readonly Pick<ClassLayout['fields'][number], 'initializer'>[]
}

interface ClassInputs {
  base: DeclarationId | null
  constructed: DeclarationId | null
  entries: readonly FunctionId[]
}

export interface ClassEffects {
  /** Including the class itself, in class map order (the order of slot links). */
  ancestors: readonly DeclarationId[]
  family: readonly DeclarationId[]
  /** Constructors and initializers, in derived-to-base execution graph order. */
  construction: readonly FunctionId[]
}

interface Graph {
  inputs: Map<DeclarationId, ClassInputs>
  effects: Map<DeclarationId, ClassEffects>
}

// An IR publication can replace every layout object. Keep only the IDs
// governing heap aliases and construction, never the layouts or solver cells.
const graphs = new WeakMap<object, Graph>()

const sameEntries = (layout: Layout, prior: ClassInputs): boolean => {
  let index = 0
  if (layout.constructor !== null && prior.entries[index++] !== layout.constructor) return false
  for (const field of layout.fields) if (field.initializer !== null && prior.entries[index++] !== field.initializer) return false
  return index === prior.entries.length
}

export const classEffectsOf = (scope: object, classes: ReadonlyMap<DeclarationId, Layout>): ReadonlyMap<DeclarationId, ClassEffects> => {
  const prior = graphs.get(scope)
  const inputs = new Map<DeclarationId, ClassInputs>()
  const changed = new Set<DeclarationId>()
  const order = new Map<DeclarationId, number>()
  let reordered = false
  const oldOrder = prior ? [...prior.inputs.keys()].filter((id) => classes.has(id)) : []
  let position = 0
  for (const layout of classes.values()) {
    const id = layout.declaration
    order.set(id, order.size)
    if (prior?.inputs.has(id) && oldOrder[position++] !== id) reordered = true
    const old = prior?.inputs.get(id)
    const constructed = constructedBaseOf(layout)
    if (old && old.base === layout.base && old.constructed === constructed && sameEntries(layout, old)) inputs.set(id, old)
    else {
      changed.add(id)
      const entries: FunctionId[] = []
      if (layout.constructor !== null) entries.push(layout.constructor)
      for (const field of layout.fields) if (field.initializer !== null) entries.push(field.initializer)
      inputs.set(id, { base: layout.base, constructed, entries })
    }
  }
  if (prior) {
    for (const id of prior.inputs.keys()) if (!inputs.has(id)) changed.add(id)
    if (!changed.size && !reordered) return prior.effects
  }

  // A changed parent affects the ancestry and construction of descendants.
  // Removed parents are included, even when a child still names the missing ID.
  const children = new Map<DeclarationId, DeclarationId[]>()
  for (const [id, input] of inputs) {
    if (input.base === null) continue
    let list = children.get(input.base)
    if (!list) children.set(input.base, (list = []))
    list.push(id)
  }
  for (const id of changed) for (const child of children.get(id) ?? []) changed.add(child)
  const byOrder = (a: DeclarationId, b: DeclarationId) => order.get(a)! - order.get(b)!
  const effects = new Map<DeclarationId, ClassEffects>()
  // A move can remove a descendant from its previous ancestors as well
  // as add it to new ones. Only those families need new membership lists.
  const dirtyFamilies = new Set<DeclarationId>()
  for (const id of changed) for (const ancestor of prior?.effects.get(id)?.ancestors ?? []) dirtyFamilies.add(ancestor)
  for (const id of inputs.keys()) {
    const old = prior?.effects.get(id)
    if (old && !changed.has(id) && !reordered) {
      effects.set(id, old)
      continue
    }
    const ancestors = new Set<DeclarationId>()
    const construction: FunctionId[] = []
    let current: DeclarationId | null = id
    let constructs = true
    while (current !== null && !ancestors.has(current)) {
      const input = inputs.get(current)
      if (!input) break
      ancestors.add(current)
      dirtyFamilies.add(current)
      if (constructs) for (const entry of input.entries) construction.push(entry)
      if (input.constructed === null) constructs = false
      current = input.base
    }
    effects.set(id, { ancestors: [...ancestors].sort(byOrder), family: [], construction })
  }
  for (const id of dirtyFamilies) {
    const current = effects.get(id)
    if (!current) continue
    const descendants = new Set([id])
    for (const child of descendants) for (const next of children.get(child) ?? []) descendants.add(next)
    for (const ancestor of current.ancestors) descendants.add(ancestor)
    effects.set(id, { ...current, family: [...descendants].sort(byOrder) })
  }
  graphs.set(scope, { inputs, effects })
  return effects
}
