import { numericInput } from './operators.js'
import { objectRepresentation } from './objects.js'
import type { ClassLayout } from '../../projection/classes.js'
import { errorResultShapes } from './errors.js'
import type { DeclarationId, StructuralTypeId } from '../../identity/ids.js'
import { operandOf } from '../../semantics/model/operands.js'
import type { SemanticGraph } from '../../semantics/model/graph.js'
import type { RepresentationDeriver } from '../../representation/derive.js'
import { emptyConversionRegistry } from '../../conversion/build.js'
import { callablePayloadPlan } from '../../conversion/structural-plan.js'
import { dynamicNativeArrayViewPlanOf, nativeArrayViewWithObservation } from '../../conversion/array-view.js'
import type { ConversionRuntimeRegistry } from '../../conversion/registry.js'
import { carriesUndefined, representationKey, type CallableAbi, type Representation } from '../../representation/model.js'

// A callable tag establishes no typed parameter or result guarantees.
// For an all-any frame the receiver registry is the only call adapter.
function dynamicCallable(abi: CallableAbi) {
  const any = (r: Representation) => r.kind === 'dynamic' && r.reason === 'declared-any-never-narrowed'
  // A no-argument method returning void requires no positional or result
  // conversion. The receiver registry still controls the actual self slot.
  if (
    abi.receiver?.kind === 'class-ref' &&
    abi.parameters.length === 0 &&
    abi.restFrom === null &&
    !abi.argumentsFrame &&
    !abi.overloadJoined &&
    abi.result.kind === 'void'
  )
    return true
  return (
    !abi.receiver &&
    abi.restFrom === null &&
    !abi.argumentsFrame &&
    !abi.overloadJoined &&
    abi.parameters.every((p) => any(p.value)) &&
    any(abi.result)
  )
}

// Preserve values directly. Absence is nil for undefined and a unique table
// for null. No dynamic carrier, wrapper allocation or truthiness cast is needed.
function hostValue(item: Representation, sum: Representation): boolean {
  if (sum.kind === 'dynamic' && sum.reason === 'untyped-callable')
    return item.kind === 'function-value-dispatch' || item.kind === 'constructor-family'
  if (sum.kind === 'dynamic' && sum.reason === 'thrown-error-carrier') return true
  if (
    sum.kind === 'dynamic' &&
    sum.reason === 'declared-any-never-narrowed' &&
    ((item.kind === 'dynamic' && item.reason === 'thrown-error-carrier') ||
      objectRepresentation(item) ||
      (item.kind === 'array-object' && !item.recursive && item.extension === null) ||
      item.kind === 'undefined' ||
      item.kind === 'null' ||
      item.kind === 'symbol' ||
      item.kind === 'class-ref' ||
      item.kind === 'promise' ||
      item.kind === 'keyed-collection' ||
      (item.kind === 'optional' && hostValue(item.payload, sum)) ||
      (item.kind === 'tagged-union' && item.arms.every((a) => hostValue(a.value, sum))) ||
      item.kind === 'constructor-family' ||
      item.kind === 'function-value-dispatch' ||
      item.kind === 'string' ||
      item.kind === 'scalar')
  )
    return true
  return false
}
function member(sum: Representation, item: Representation): boolean {
  if (item.kind === 'optional' && sum.kind === 'optional' && item.absence === sum.absence)
    return representationKey(sum.payload) === representationKey(item.payload) || member(sum.payload, item.payload)
  if (sum.kind === 'optional')
    return item.kind === sum.absence || representationKey(sum.payload) === representationKey(item) || member(sum.payload, item)
  // A nested optional and a flat carrier union share the same Lua
  // representation. Account for each absence independently, including
  // null inside the undefined returned by Array.pop.
  if (sum.kind === 'tagged-union' && sum.arms.every((a) => a.runtimeDiscriminator.kind === 'carrier')) {
    if (item.kind === 'optional') return member(sum, { kind: item.absence }) && member(sum, item.payload)
    if (item.kind === 'tagged-union' && item.arms.every((a) => a.runtimeDiscriminator.kind === 'carrier' && member(sum, a.value)))
      return true
  }
  if (sum.kind === 'tagged-union' && item.kind === 'undefined') return carriesUndefined(sum)
  if (sum.kind === 'tagged-union') return sum.arms.some((a) => representationKey(a.value) === representationKey(item))
  return false
}
// A function value retains its concrete frame in the receiver registry.
// Neither erasing a method receiver nor supplying this:any to an arrow
// changes its identity or the positions of its ordinary arguments.
function receiverView(source: Representation | null, target: Representation | null) {
  const dynamic = (r: Representation | null) => r?.kind === 'dynamic' && r.reason === 'declared-any-never-narrowed'
  if (
    !source &&
    target &&
    (target.kind === 'record' || target.kind === 'class-ref' || (target.kind === 'native-record-ref' && target.native === null))
  )
    return true
  if (target && !dynamic(target)) return !!source && representationKey(source) === representationKey(target)
  return (
    !source ||
    dynamic(source) ||
    source.kind === 'string' ||
    (source.kind === 'scalar' && (source.domain === 'number' || source.domain === 'boolean')) ||
    ['record', 'native-record-ref', 'class-ref', 'constructor-family'].includes(source.kind)
  )
}

// An outer Function accepts callbacks contravariantly. A receiverless
// callback that observes no arguments can occupy a variadic void callback
// slot: extra arguments are ignored and the caller discards the result.
function ignoresCallbackArguments(actual: Representation, slot: Representation): boolean {
  if (actual.kind !== 'function-value-dispatch' || slot.kind !== 'function-value-dispatch') return false
  const from = actual.abi
  const to = slot.abi
  return (
    !actual.recursive &&
    !slot.recursive &&
    from.receiver === null &&
    from.restFrom === null &&
    from.parameters.length === 0 &&
    !from.argumentsFrame &&
    !from.overloadJoined &&
    to.receiver === null &&
    to.restFrom === 0 &&
    to.parameters.length === 1 &&
    !to.overloadJoined &&
    to.result.kind === 'void'
  )
}

export function directLuaConversion(source: Representation, target: Representation): boolean {
  // An empty object view requires no field conversion. A function remains
  // the original Lua closure (not a wrapper), including as a weak key.
  if (
    source.kind === 'function-value-dispatch' &&
    target.kind === 'record' &&
    !target.fields.length &&
    !target.accessors.length &&
    target.ownership === 'shared-refcount'
  )
    return true
  // With a single callable arm, injection preserves both the function
  // identity and its registered receiver. Multiple frames are ambiguous.
  if (source.kind === 'function-value-dispatch' && target.kind === 'tagged-union') {
    const calls = target.arms.filter((arm) => arm.value.kind === 'function-value-dispatch')
    if (calls.length === 1 && directLuaConversion(source, calls[0]!.value)) return true
  }
  return (
    representationKey(source) === representationKey(target) ||
    // A concrete closure stored in a Function union keeps its identity
    // and receiver metadata. All non-callable arms must already match.
    (source.kind === 'tagged-union' &&
      target.kind === 'tagged-union' &&
      target.arms.some((a) => a.value.kind === 'dynamic' && a.value.reason === 'untyped-callable') &&
      source.arms.every(
        (a) => a.value.kind === 'function-value-dispatch' || (a.runtimeDiscriminator.kind === 'carrier' && member(target, a.value))
      )) ||
    // Lua preserves the value directly. Widening or reordering a union of
    // carrier-discriminated values has no numeric tag to rewrite.
    (source.kind === 'tagged-union' &&
      target.kind === 'tagged-union' &&
      source.arms.every((a) => a.runtimeDiscriminator.kind === 'carrier' && member(target, a.value)) &&
      target.arms.every((a) => a.runtimeDiscriminator.kind === 'carrier')) ||
    (source.kind === 'promise' && source.value.kind === 'void' && source.value.bottom === true && target.kind === 'promise') ||
    // A declared any[] view uses the same zero-based table. This is a
    // widening only: a dynamic array cannot stand in for a typed array.
    (source.kind === 'array-object' &&
      target.kind === 'optional' &&
      target.payload.kind === 'array-object' &&
      directLuaConversion(source, target.payload)) ||
    (source.kind === 'array-object' &&
      target.kind === 'array-object' &&
      !source.recursive &&
      !target.recursive &&
      target.extension === null &&
      source.extension === null &&
      target.element.kind === 'dynamic' &&
      target.element.reason === 'declared-any-never-narrowed') ||
    // An object-only parameter exposes no storage. Preserve the instance,
    // including prototype identity, for this structural view.
    (source.kind === 'class-ref' && target.kind === 'record' && !target.fields.length && !target.accessors.length) ||
    (source.kind === 'function-value-dispatch' &&
      target.kind === 'optional' &&
      target.payload.kind === 'function-value-dispatch' &&
      directLuaConversion(source, target.payload)) ||
    (source.kind === 'optional' &&
      target.kind === 'optional' &&
      source.absence === target.absence &&
      source.payload.kind === 'function-value-dispatch' &&
      target.payload.kind === 'function-value-dispatch' &&
      directLuaConversion(source.payload, target.payload)) ||
    // Rest arguments are expanded by the caller and collected by the
    // concrete callee. A fixed parameter reads the corresponding element
    // of the rest frame, including a specialized tuple's numbered slot.
    (source.kind === 'function-value-dispatch' &&
      target.kind === 'function-value-dispatch' &&
      receiverView(source.abi.receiver, target.abi.receiver) &&
      (target.abi.result.kind === 'void' ||
        (source.abi.result.kind === 'void' &&
          target.abi.result.kind === 'dynamic' &&
          target.abi.result.reason === 'declared-any-never-narrowed') ||
        representationKey(source.abi.result) === representationKey(target.abi.result) ||
        hostValue(source.abi.result, target.abi.result)) &&
      source.abi.parameters.every((p, i) => {
        const rest = target.abi.restFrom
        const arg = rest !== null && i >= rest ? target.abi.parameters[rest]?.value : target.abi.parameters[i]?.value
        // JS and Lua both pass undefined/nil for missing trailing arguments.
        // Keep required parameters and rest packs outside this rule.
        if (!arg) return source.abi.restFrom === null && p.value.kind === 'optional' && p.value.absence === 'undefined'
        if (rest !== null && i >= rest && source.abi.restFrom === null) {
          const field = arg.kind === 'record' ? arg.fields[i - rest] : undefined
          const element =
            arg.kind === 'array-object' ? arg.element : field?.key === String(i - rest) && field.required ? field.value : undefined
          if (element && representationKey(element) === representationKey(p.value)) return true
        }
        if (
          rest !== null &&
          i >= rest &&
          arg.kind === 'array-object' &&
          arg.element.kind === 'dynamic' &&
          arg.element.reason === 'declared-any-never-narrowed'
        )
          return true
        return (
          source.abi.restFrom === target.abi.restFrom &&
          (representationKey(p.value) === representationKey(arg) ||
            ignoresCallbackArguments(arg, p.value) ||
            member(p.value, arg) ||
            hostValue(arg, p.value) ||
            hostValue(p.value, arg))
        )
      })) ||
    member(source, target) ||
    hostValue(source, target) ||
    member(target, source) ||
    // A mixed enum field is optional during initialization. A direct IR
    // conversion can combine narrowing to its payload and injection into
    // the enum union. Both preserve the Lua value, including nil on an
    // unchecked read. Checked presence is enforced by the convert operation.
    (source.kind === 'optional' && target.kind === 'tagged-union' && member(target, source.payload)) ||
    // A contextual string dictionary and its more precise indexed literal
    // are the same table. Keep the index contract and every named value.
    (source.kind === 'record-with-index' &&
      target.kind === 'dictionary' &&
      target.key === 'string' &&
      !target.recursive &&
      source.indexes.some((index) => index.key === 'string') &&
      source.indexes.every((index) => index.key !== 'symbol' && representationKey(index.value) === representationKey(target.value)) &&
      source.fields.every(
        (field) => representationKey(field.value) === representationKey(target.value) || hostValue(field.value, target.value)
      )) ||
    ((source.kind === 'record' || source.kind === 'record-with-index') &&
      target.kind === 'record' &&
      target.fields.every(
        (f) => !f.required || source.fields.some((s) => s.key === f.key && representationKey(s.value) === representationKey(f.value))
      )) ||
    (source.kind === 'constructor-family' &&
      target.kind === 'constructor-family' &&
      source.abi.result.kind === 'class-ref' &&
      target.abi.result.kind === 'class-ref' &&
      source.abi.result.ancestors.includes(target.abi.result.declaration)) ||
    (source.kind === 'class-ref' && target.kind === 'class-ref' && source.ancestors.includes(target.declaration))
  )
}

// Object literals under a nested binding pattern may have a contextual
// any slot. A fresh data record can be moved into a typed field after
// checking every such slot. No alias, accessor or optional field can make
// the check stale between the read and installation.
export function checkedRecordFields(source: Representation, target: Representation) {
  if (
    source.kind !== 'record' ||
    target.kind !== 'record' ||
    source.ownership !== 'owned' ||
    target.ownership !== 'owned' ||
    source.accessors.length ||
    target.accessors.length
  )
    return null
  return primitiveFieldChecks(source, target)
}

// A $multi invocation packs fresh positional values. Only that producer
// can move a shared tuple into an owned return after checking its slots.
export function checkedMultipleFields(source: Representation, target: Representation) {
  if (
    source.kind !== 'record' ||
    target.kind !== 'record' ||
    target.ownership !== 'owned' ||
    source.accessors.length ||
    target.accessors.length ||
    source.fields.length !== target.fields.length ||
    !target.fields.every((field, i) => field.key === String(i))
  )
    return null
  return primitiveFieldChecks(source, target)
}

function primitiveFieldChecks(source: Extract<Representation, { kind: 'record' }>, target: Extract<Representation, { kind: 'record' }>) {
  const checks: { key: string; tag: string }[] = []
  for (const field of target.fields) {
    const from = source.fields.find((f) => f.key === field.key)
    if (!field.required || !from?.required) return null
    if (representationKey(from.value) === representationKey(field.value)) continue
    if (from.value.kind !== 'dynamic' || from.value.reason !== 'declared-any-never-narrowed') return null
    const tag = field.value.kind === 'scalar' ? field.value.domain : field.value.kind
    if (tag !== 'number' && tag !== 'boolean' && tag !== 'string') return null
    checks.push({ key: field.key, tag })
  }
  return checks.length ? checks : null
}

// A stateless Lua iterator can return a spread of a heterogeneous
// array. The array's element sum alone proves neither tuple arity nor
// positions. Each requested slot must have a unique Lua tag identifying
// the identical source arm; its actual tag is checked at every yield.
export function checkedIteratorTags(source: Representation, target: Representation) {
  if (
    source.kind !== 'function-value-dispatch' ||
    target.kind !== 'function-value-dispatch' ||
    source.abi.receiver ||
    target.abi.receiver ||
    source.abi.parameters.length ||
    target.abi.parameters.length
  )
    return null
  const result = source.abi.result,
    tuple = target.abi.result
  return result.kind === 'optional' && result.absence === 'undefined' ? checkedTupleTags(result.payload, tuple) : null
}

// An overloaded function can return either native multiple values or
// an ordinary array. Its body has one array ABI. Reusing the storage at
// a tuple call site requires a length and discriminant check per slot.
export function checkedTupleTags(array: Representation, tuple: Representation) {
  if (
    array.kind !== 'array-object' ||
    array.extension ||
    array.recursive ||
    array.element.kind !== 'tagged-union' ||
    tuple.kind !== 'record' ||
    tuple.accessors.length ||
    !tuple.fields.length
  )
    return null
  const tags = new Map<string, string>()
  const distinct = new Set<string>()
  for (const arm of array.element.arms) {
    const type = arm.value
    const tag =
      type.kind === 'string'
        ? 'string'
        : type.kind === 'record'
          ? 'table'
          : type.kind === 'scalar' && (type.domain === 'number' || type.domain === 'boolean')
            ? type.domain
            : null
    if (!tag || distinct.has(tag)) return null
    distinct.add(tag)
    tags.set(representationKey(type), tag)
  }
  const expected: string[] = []
  for (const [i, field] of tuple.fields.entries()) {
    const tag = tags.get(representationKey(field.value))
    if (field.key !== String(i) || !field.required || !tag) return null
    expected.push(tag)
  }
  return expected
}

function sameValue(source: Representation, target: Representation) {
  const domain = representationKey(source) + '->' + representationKey(target)
  return {
    classifier: { id: 'lua-presence', domain },
    materializer: {
      id: 'lua-same-value',
      domain,
      allocates: false,
      nativeFieldProtocol: 'unused' as const,
      nativePayloadTransport: 'preserved' as const
    }
  }
}

// Only materialize structural views that our runtime actually implements.
// A random object with the same storage carrier is not an iterable or a set.
export function createLuaConversions(
  graph: SemanticGraph,
  symbols: ReadonlyMap<DeclarationId, string>,
  deriver: RepresentationDeriver,
  reps: Iterable<Representation>,
  classes: ReadonlyMap<DeclarationId, ClassLayout>
): ConversionRuntimeRegistry {
  const errors = errorResultShapes(reps)
  // A LuaPairsIterable assertion describes the existing table's entries.
  // Require a certified iteration site and the exact protocol-only shape.
  // Keys of fresh data records are strings. For Pairs (as opposed to
  // PairsKey) each value must already inhabit the declared second slot.
  const entries = new Map<string, Representation | null>()
  const multipleYields = new Set<string>()
  const iteratorResults = new Map<string, Representation>()
  for (const operation of graph.operations.values()) {
    if (operation.family === 'protocol' && operation.luaIteratorMethod) {
      const step = operation.results.find((result) => result.role === 'iterator-record')
      if (!step) continue
      const record = deriver.derive(step.type)
      const layout = record.kind === 'native-record-ref' ? deriver.layoutOf(record.shapeId as StructuralTypeId) : record
      if (layout.kind !== 'record') continue
      const next = layout.fields.find((field) => field.key === 'next')?.value
      if (next?.kind === 'function-value-dispatch' && next.abi.result.kind === 'tagged-union')
        iteratorResults.set(representationKey(next.abi.result), deriver.derive(operation.luaIteratorMethod.element))
    }
    if (operation.family === 'protocol' && operation.luaIteration?.kind === 'MultiIterable')
      multipleYields.add(representationKey(deriver.derive(operation.luaIteration.element)))
    if (operation.family === 'invocation' && (operation.luaMultiResult || operation.luaOperator?.name === 'MultiFunction')) {
      const result = operation.results.find((r) => r.role === 'value')
      if (result) multipleYields.add(representationKey(deriver.derive(result.type)))
    }
    if (
      operation.family !== 'protocol' ||
      !operation.luaIteration ||
      (operation.luaIteration.kind !== 'Pairs' && operation.luaIteration.kind !== 'PairsKey')
    )
      continue
    const target = operandOf(operation, 'target')
    if (!target) continue
    const view = deriver.derive(target.type)
    if (view.kind !== 'record' || view.fields.length !== 2 || view.accessors.length) continue
    const shape = graph.structuralTypes.get(view.shapeId as StructuralTypeId)?.shape
    if (
      shape?.kind !== 'object' ||
      shape.membersDropped ||
      shape.index.length ||
      shape.members.length !== 2 ||
      !shape.members.some(({ key }) => key.kind === 'symbol' && symbols.get(key.declaration) === 'iterator') ||
      !shape.members.some(({ key }) => key.kind === 'string' && key.value === '__tstlIterable')
    )
      continue
    const { kind, element } = operation.luaIteration
    const pair = graph.structuralTypes.get(element)?.shape
    if (kind === 'Pairs' && (pair?.kind !== 'tuple' || pair.elements.length !== 2)) continue
    const slots = kind === 'Pairs' && pair?.kind === 'tuple' ? pair.elements : null
    const key = graph.structuralTypes.get(slots?.[0]?.type ?? element)?.shape
    if (key?.kind !== 'primitive' || key.primitive !== 'string') continue
    entries.set(view.shapeId, slots ? deriver.derive(slots[1]!.type) : null)
  }
  function view(source: Representation, target: Representation) {
    // IteratorResult<T> selects its variant by done. A literal returning
    // {value:T,done:boolean} already carries the discriminant and payload
    // for either result. Require both declared arms to accept the data.
    if (source.kind === 'record' && target.kind === 'tagged-union' && target.arms.length === 2 && !source.accessors.length) {
      const yielded = iteratorResults.get(representationKey(target))
      const done = source.fields.find((f) => f.key === 'done' && f.required)?.value
      const value = source.fields.find((f) => f.key === 'value' && f.required)?.value
      // The final call can put an absent indexed element into a tuple.
      // IteratorComplete tests done before exposing that tuple. Its slots
      // use the same direct nil representation as a scalar yield.
      const payloadFits = (from: Representation, to: Representation) => {
        if (directLuaConversion(from, to)) return true
        if (from.kind !== 'record' || to.kind !== 'record' || from.fields.length !== to.fields.length) return false
        if (
          graph.structuralTypes.get(from.shapeId as StructuralTypeId)?.shape.kind !== 'tuple' ||
          graph.structuralTypes.get(to.shapeId as StructuralTypeId)?.shape.kind !== 'tuple'
        )
          return false
        return from.fields.every((item, i) => {
          const slot = to.fields[i]
          if (!slot?.required || !item.required || item.key !== String(i) || item.key !== slot.key) return false
          const carrier = item.value.kind === 'optional' && item.value.absence === 'undefined' ? item.value.payload : item.value
          return representationKey(carrier) === representationKey(slot.value)
        })
      }
      if (
        yielded &&
        done?.kind === 'scalar' &&
        done.domain === 'boolean' &&
        value &&
        payloadFits(value, yielded) &&
        target.arms.every(({ value: arm }) => {
          if (arm.kind !== 'native-record-ref' || arm.native !== null) return false
          const layout = deriver.layoutOf(arm.shapeId as StructuralTypeId)
          if (layout.kind !== 'record' || layout.accessors.length || layout.fields.length !== 2) return false
          const flag = layout.fields.find((f) => f.key === 'done')?.value
          const payload = layout.fields.find((f) => f.key === 'value')?.value
          const tag = flag?.kind === 'optional' ? flag.payload : flag
          return tag?.kind === 'scalar' && tag.domain === 'boolean' && !!payload && payloadFits(value, payload)
        })
      )
        return true
    }
    if (source.kind === 'record' && target.kind === 'record' && source.ownership === 'owned' && !source.accessors.length) {
      const value = entries.get(target.shapeId)
      if (value === undefined) return false
      const shape = graph.structuralTypes.get(source.shapeId as StructuralTypeId)?.shape
      return (
        shape?.kind === 'object' &&
        !shape.membersDropped &&
        !shape.index.length &&
        shape.members.length === source.fields.length &&
        shape.members.every(({ key, optional, accessor }) => key.kind === 'string' && !optional && !accessor) &&
        source.fields.every((f) => f.required && (!value || representationKey(f.value) === representationKey(value)))
      )
    }
    if (
      source.kind === 'constructor-family' &&
      target.kind === 'constructor-family' &&
      source.members.length === 1 &&
      target.members.length === 1
    ) {
      const a = classes.get(source.members[0]!),
        b = classes.get(target.members[0]!)
      const plain = (c: ClassLayout) =>
        !c.base &&
        !c.nativeBase &&
        !c.constructor &&
        !c.methods.length &&
        !c.accessors.length &&
        !c.staticFields.length &&
        !c.staticMethods.length &&
        !c.staticAccessors.length
      return (
        !!a &&
        !!b &&
        plain(a) &&
        plain(b) &&
        b.fields.every(
          (f) =>
            !!f.representation &&
            a.fields.some(
              (other) =>
                other.key === f.key &&
                !!other.representation &&
                representationKey(other.representation) === representationKey(f.representation!)
            )
        )
      )
    }
    if (target.kind !== 'native-record-ref') return false
    if (source.kind === 'dynamic' && errors.has(target.shapeId)) return true
    if (target.native !== null) return false
    const shapeId = target.shapeId as StructuralTypeId
    // An interface view preserves identity and dispatches through __index and
    // __newindex. Check each declared field or accessor against its actual ABI.
    if (source.kind === 'class-ref') {
      const layout = classes.get(source.declaration)
      const shape = graph.structuralTypes.get(shapeId)?.shape
      if (!layout || shape?.kind !== 'object' || shape.membersDropped || shape.index.length || !shape.members.length) return false
      return shape.members.every(({ key, type, optional, readonly }) => {
        if (key.kind !== 'string' || optional) return false
        const expected = representationKey(deriver.derive(type))
        const data = layout.fields.find((f) => f.key === key.value)
        if (data?.representation) return representationKey(data.representation) === expected
        const prop = layout.accessors.find((a) => a.key === key.value)
        if (!prop) return false
        const get = prop.representation,
          set = prop.setterRepresentation
        if (prop.getter && (get?.kind !== 'function-value-dispatch' || representationKey(get.abi.result) !== expected)) return false
        if (readonly) return !!prop.getter
        return (
          !!prop.setter &&
          set?.kind === 'function-value-dispatch' &&
          set.abi.parameters.length === 1 &&
          representationKey(set.abi.parameters[0]!.value) === expected
        )
      })
    }
    if (
      source.kind === 'array-object' ||
      source.kind === 'iterator' ||
      source.kind === 'string' ||
      (source.kind === 'keyed-collection' && (source.family === 'map' || source.family === 'set'))
    ) {
      const shape = graph.structuralTypes.get(shapeId)?.shape
      if (shape?.kind === 'object' && !shape.membersDropped && !shape.index.length && shape.members.length === 1) {
        const key = shape.members[0]?.key
        return key?.kind === 'symbol' && symbols.get(key.declaration) === 'iterator'
      }
    }
    if (source.kind !== 'keyed-collection' || source.family !== 'set') return false
    const record = deriver.layoutOf(shapeId)
    if (record.kind !== 'record' || record.accessors.length || record.fields.length !== 3 || !record.fields.every((f) => f.required))
      return false
    const field = (k: string) => record.fields.find((f) => f.key === k)?.value
    const size = field('size'),
      keys = field('keys'),
      has = field('has')
    if (
      size?.kind !== 'scalar' ||
      size.domain !== 'number' ||
      keys?.kind !== 'function-value-dispatch' ||
      has?.kind !== 'function-value-dispatch'
    )
      return false
    const arg = has.abi.parameters[0]?.value
    return (
      !keys.abi.receiver &&
      !has.abi.receiver &&
      keys.abi.restFrom === null &&
      has.abi.restFrom === null &&
      keys.abi.parameters.length === 0 &&
      keys.abi.result.kind === 'native-record-ref' &&
      has.abi.parameters.length === 1 &&
      has.abi.result.kind === 'scalar' &&
      has.abi.result.domain === 'boolean' &&
      !!arg &&
      (representationKey(arg) === representationKey(source.key) || (arg.kind === 'dynamic' && arg.reason === 'declared-any-never-narrowed'))
    )
  }
  return {
    ...emptyConversionRegistry,
    // Optional transport must still certify the callable frame used when
    // present. The payload is unchanged and nil needs no allocation.
    structuralRecipe: (source, target, lookup, _members, _method, resolve) => {
      if (target.kind !== 'optional' || target.payload.kind !== 'function-value-dispatch' || !directLuaConversion(source, target))
        return null
      const callablePayload = callablePayloadPlan(source, target, lookup, resolve)
      return callablePayload
        ? { ...sameValue(source, target).materializer, callablePayload, dependencies: [callablePayload.payload] }
        : null
    },
    // A brand check admits only the unchanged any[] view. The selected
    // reader and replacement writer both operate on the original slots.
    nativeArrayViewRecipe: (source, target, lookup, read, resolve) => {
      if (
        source.kind !== 'dynamic' ||
        source.reason !== 'declared-any-never-narrowed' ||
        target.kind !== 'array-object' ||
        representationKey(target.element) !== representationKey(source)
      )
        return null
      const base = dynamicNativeArrayViewPlanOf(source, target, lookup, read, resolve)
      const plan = base && nativeArrayViewWithObservation(base, lookup(source, source), resolve)
      if (!plan) return null
      const domain = 'lua-array'
      return {
        classifier: { id: 'array.isArray', domain },
        materializer: {
          id: 'lua-assert-array',
          domain,
          allocates: false,
          requiresSourceGuard: true,
          executesSourceGuard: true,
          nativePayloadTransport: 'preserved',
          nativeFieldProtocol: 'unused',
          nativeArrayView: plan,
          dependencies: plan.dependencies
        }
      }
    },
    taggedUnionArmClassifier: (arm) => {
      if (arm.runtimeDiscriminator.kind !== 'carrier') return null
      if (arm.value.kind === 'string') return checkedTag('string').classifier
      if (arm.value.kind === 'scalar' && arm.value.domain === 'number') return checkedTag('number').classifier
      return null
    },
    scalarMaterializer: (domain) => (domain === 'number' || domain === 'boolean' ? checkedTag(domain) : null),
    nullMaterializer: () => checkedTag('null'),
    undefinedMaterializer: () => checkedTag('undefined'),
    optionalAbsenceTag: (tag) => 'lua-tag:' + tag,
    stringMaterializer: () => checkedTag('string'),
    functionValueDispatchMaterializer: (abi) => (dynamicCallable(abi) ? checkedTag('function') : null),
    recordRefMaterializer: (shapeId) =>
      errors.has(shapeId)
        ? {
            classifier: { domain: 'lua-error', id: 'lua-error-brand' },
            materializer: { id: 'lua-error', domain: 'lua-error', allocates: false }
          }
        : null,
    coercion: (source, operation) =>
      operation === 'ToNumber' && (numericInput(source) || (source.kind === 'dynamic' && source.reason === 'declared-any-never-narrowed'))
        ? {
            id: 'lua-to-number',
            domain: 'coercion:ToNumber:' + representationKey(source),
            allocates: false,
            nativeFieldProtocol: 'unused' as const,
            nativePayloadTransport: 'preserved' as const
          }
        : null,
    recasting: (source, target) => {
      if (multipleYields.has(representationKey(source)) && checkedMultipleFields(source, target))
        return checkedTag('multiple-fields:' + representationKey(target))
      if (checkedRecordFields(source, target)) return checkedTag('record:' + representationKey(target))
      if (
        multipleYields.size &&
        ((source.kind === 'record' && target.kind === 'array-object') || (source.kind === 'array-object' && target.kind === 'record'))
      ) {
        const tuple = source.kind === 'record' ? source : target,
          array = source.kind === 'array-object' ? source : target
        if (multipleYields.has(representationKey(tuple)) && checkedTupleTags(array, tuple))
          return checkedTag('multiple:' + representationKey(tuple))
      }
      if (
        !multipleYields.size ||
        target.kind !== 'function-value-dispatch' ||
        !checkedIteratorTags(source, target) ||
        !multipleYields.has(representationKey(target.abi.result))
      )
        return null
      const domain = 'lua-step:' + representationKey(source) + '->' + representationKey(target)
      return { classifier: { domain, id: 'lua-iterator-tuple' }, materializer: { domain, id: 'lua-check-yield', allocates: true } }
    },
    narrowing: (source, target) => (member(source, target) ? sameValue(source, target) : null),
    widening: (source, target) => (hostValue(source, target) || member(target, source) ? sameValue(source, target) : null),
    staticRecipe: (source, target) =>
      directLuaConversion(source, target) || view(source, target) ? sameValue(source, target).materializer : null
  }
}

// A dynamic assertion tests the exact Lua tag. Callers must emit the check
// at the conversion site, never just accept the source as an identity.
function checkedTag(tag: string) {
  const domain = 'lua-tag:' + tag
  return { classifier: { id: 'lua-type', domain }, materializer: { id: 'lua-assert', domain, allocates: false } }
}
