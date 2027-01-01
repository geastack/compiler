import type { DeclarationId, StructuralTypeId } from '../identity/ids.js'
import type { SemanticGraph } from '../semantics/model/graph.js'
import type { SemanticOperand } from '../semantics/model/operands.js'
import type { SemanticOperation } from '../semantics/model/operations.js'
import type { PropertyKeyShape, SignatureParameter, SignatureShape, StructuralShape } from '../semantics/model/structural-types.js'
import { instantiatedParameterTypes } from '../semantics/model/selected-signature.js'
import { sharedPrimitiveDomainOf } from './primitive-domain.js'

/**
 * The object types this program may carry BY VALUE rather than behind a
 * refcounted handle.
 *
 * A JavaScript object is a reference: two names for one object see each
 * other's writes, and `a === b` answers whether they are that one object. A
 * C++ struct held by value has neither property, so carrying a record by value
 * is sound exactly when the program cannot tell the difference -- and this is
 * the proof of that, computed once over the whole graph before any carrier is
 * derived.
 *
 * Three facts make the difference unobservable, and all three are required:
 *
 *   - **Nothing ever writes a field of it.** A record built once and only read
 *     has no write for a second reference to observe, so a copy and the
 *     original stay equal forever. This is the condition that does the work:
 *     one `o.x = 1` anywhere in the program on this type disqualifies it.
 *   - **Nothing compares it by identity.** `===` on two objects asks which
 *     object, not which value; copies answer that question differently.
 *   - **Every field is a primitive.** A field that is itself a reference would
 *     make the copy share what it points at, which is the aliasing question
 *     again one level down; and a field of its own type would make the struct
 *     contain itself, which has no size.
 *
 * What this buys is the layout a program filling an array with small
 * `{ x, y }` objects wants: a `Point[]` becomes a
 * contiguous `std::vector` of structs, with no per-object allocation and no
 * refcount traffic on a store -- exactly what the hand-written C++ baseline
 * does, and what `gea::Ref<Point>` per element cannot.
 */

/**
 * The set holds only OBJECT shape ids -- never the declared name of one. A
 * declared name derives a `native-record-ref`, whose whole purpose is that the
 * layout is NOT expanded here, and a by-value carrier for an unexpanded name is
 * an incomplete type: twelve corpus programs stopped compiling the first time
 * an alias was admitted. `derive.ts`'s `'declared'` case reaches the value
 * record by DELEGATING to its body instead, which is the only place that knows
 * a name can be expanded safely.
 */

/** How wide a struct may get before copying it stops being cheaper than sharing it. */
const maximumValueFields = 8

/**
 * What a container type carries, one level deep -- `Point[]` carries `Point`.
 *
 * `array` is its own shape kind with an `element`, NOT a `declared` `Array<T>`
 * with a type argument, and reading only the latter is why `RailStore.items`
 * looked like it held nothing: the whole point of the walk that consumes this
 * is to reach a record through the array a class stores it in.
 */
const typeArgumentsOf = (graph: SemanticGraph, id: StructuralTypeId): ReadonlySet<StructuralTypeId> => {
  const shape = graph.structuralTypes.get(id)?.shape
  if (!shape) return new Set()
  if (shape.kind === 'array') return new Set([shape.element])
  if (shape.kind === 'tuple') return new Set(shape.elements.map((element) => element.type))
  if (shape.kind === 'declared' || shape.kind === 'class-instance') return new Set(shape.typeArguments)
  return new Set()
}

/** `any`/`unknown`: the one view no later operation on it can attribute to a record type. */
const isDynamic = (graph: SemanticGraph, id: StructuralTypeId): boolean => {
  const shape = graph.structuralTypes.get(id)?.shape
  return shape?.kind === 'primitive' && (shape.primitive === 'any' || shape.primitive === 'unknown')
}

/** The layout a named type stands for. */
const bodyOf = (graph: SemanticGraph, id: StructuralTypeId): StructuralTypeId => {
  const shape = graph.structuralTypes.get(id)?.shape
  if ((shape?.kind === 'declared' || shape?.kind === 'class-instance') && shape.body !== null) return bodyOf(graph, shape.body)
  return shape?.kind === 'object-anchor' ? bodyOf(graph, shape.body) : id
}

/** The type an argument at `ordinal` binds to, a rest parameter's element included. */
const parameterTypeAt = (
  graph: SemanticGraph,
  parameters: readonly SignatureParameter[],
  ordinal: number
): StructuralTypeId | undefined => {
  const last = parameters[parameters.length - 1]
  if (!last?.rest || ordinal < parameters.length - 1) return parameters[ordinal]?.type
  const rest = graph.structuralTypes.get(bodyOf(graph, last.type))?.shape
  return rest?.kind === 'array' ? rest.element : undefined
}

const sameKey = (left: PropertyKeyShape, right: PropertyKeyShape): boolean =>
  left.kind === 'symbol'
    ? right.kind === 'symbol' && right.declaration === left.declaration
    : right.kind !== 'symbol' && right.kind === left.kind && right.value === left.value

/** The cores of a type that can hold an object, as `objectCoresOf` finds them. */
const objectHoldersOf = (graph: SemanticGraph, id: StructuralTypeId): StructuralTypeId[] => {
  const cores = new Set<StructuralTypeId>()
  objectCoresOf(graph, id, cores)
  const scalar = new Set(['primitive', 'literal', 'unique-symbol', 'union', 'intersection'])
  return [...cores].filter((core) => {
    const shape = graph.structuralTypes.get(core)?.shape
    return shape !== undefined && !scalar.has(shape.kind)
  })
}

/** The receiver's own declared view of the slot a store under `key` lands in (`null`: a computed key). */
const slotTypesOf = (graph: SemanticGraph, receiver: StructuralTypeId, key: string | null): StructuralTypeId[] => {
  if (isDynamic(graph, receiver)) return [receiver]
  const slots: StructuralTypeId[] = []
  for (const core of objectHoldersOf(graph, receiver)) {
    const shape = graph.structuralTypes.get(core)?.shape
    if (shape?.kind === 'array') slots.push(shape.element)
    if (shape?.kind !== 'object') continue
    const member = shape.members.find((candidate) => candidate.key.kind === 'string' && candidate.key.value === key)
    if (member) slots.push(member.type)
    else for (const index of shape.index) slots.push(index.value)
  }
  return slots
}

/** Object shapes reachable from a type that a mutation or an identity test named. */
const objectCoresOf = (graph: SemanticGraph, id: StructuralTypeId, into: Set<StructuralTypeId>): void => {
  if (into.has(id)) return
  into.add(id)
  const shape = graph.structuralTypes.get(id)?.shape
  if (!shape) return
  // A named type stands for its body, and the body is the id a record carrier
  // is keyed by -- so a write through the NAME has to reach the layout the
  // name stands for, or `type Point = {...}` would be judged immutable while
  // `p.x = 1` sits in the program.
  if ((shape.kind === 'declared' || shape.kind === 'class-instance') && shape.body !== null) objectCoresOf(graph, shape.body, into)
  if (shape.kind === 'object-anchor') objectCoresOf(graph, shape.body, into)
  if (shape.kind === 'union' || shape.kind === 'intersection') for (const member of shape.members) objectCoresOf(graph, member, into)
}

/** Whether every member of this object shape is a primitive-shaped, required field. */
const isFlatData = (graph: SemanticGraph, shape: Extract<StructuralShape, { kind: 'object' }>): boolean => {
  if (shape.members.length === 0 || shape.members.length > maximumValueFields) return false
  if (shape.index.length > 0 || shape.membersDropped) return false
  return shape.members.every((member) => {
    if (member.accessor !== null || member.optional || member.key.kind !== 'string') return false
    // A field is primitive DATA when every value it can hold is of one
    // primitive -- which a union of literals of that primitive is, and which
    // `sharedPrimitiveDomainOf` is the one authority on. Reading only
    // `kind === 'primitive'` judged `CameraDevice`'s `facing: 'front' | 'back' |
    // 'external'` a reference, so a `CameraDevice[]` allocated a `gea::Ref` per
    // element for a struct of two strings -- and the deriver carries that field
    // as one `std::string`, which is exactly what the same authority says.
    const domain = sharedPrimitiveDomainOf((id) => graph.structuralTypes.get(id)?.shape, graph.structuralTypes.get(member.type)?.shape)
    return domain !== null && domain !== 'symbol'
  })
}

/**
 * Whether every position of this CLOSED tuple is a required, primitive-typed
 * element -- the tuple-shaped counterpart of `isFlatData` above, and judged by
 * the identical rule: a rest/optional/variadic position has no fixed field
 * set (an `array-object` already carries it, `derive.ts`'s `deriveTuple`),
 * and a non-primitive element reopens the aliasing question `isFlatData`'s
 * third condition exists to close.
 */
const isFlatTupleData = (graph: SemanticGraph, shape: Extract<StructuralShape, { kind: 'tuple' }>): boolean => {
  if (shape.elements.length === 0 || shape.elements.length > maximumValueFields) return false
  return shape.elements.every((element) => {
    if (element.optional || element.rest || element.variadic) return false
    const domain = sharedPrimitiveDomainOf((id) => graph.structuralTypes.get(id)?.shape, graph.structuralTypes.get(element.type)?.shape)
    // `any`/`unknown` are `primitiveDomainOf` domains but not primitive VALUES: the position is the dynamic box. A
    // `[unknown, unknown]` pair stays the shared-carrier Array, which is the shape a Map cursor over a typed map mints
    // per step with each half boxed (`makeMapEntry`, `publish.ts`'s `mapPairCursorElementOf`); a by-value record of two
    // `Value`s has no such boxing constructor and refused `Map<K, V>.entries()` walked as `Map<unknown, unknown>`.
    return domain !== null && domain !== 'symbol' && domain !== 'any' && domain !== 'unknown'
  })
}

export const valueRecordTypesOf = (graph: SemanticGraph): ReadonlySet<StructuralTypeId> => {
  const disqualified = new Set<StructuralTypeId>()
  // An open tuple such as [pointLiteral, ...points] has ONE array store.
  // Its prefix and rest may name distinct tuple ids, even though a reader
  // sees both as the same point type. A by-value prefix alongside a shared
  // rest would require projecting a tagged record as an array reference.
  // Match deriveTuple's expansion of variadic positions before deciding
  // which closed tuples can be stored by value.
  for (const { shape } of graph.structuralTypes.values()) {
    if (shape.kind !== 'tuple' && shape.kind !== 'array') continue
    if (shape.kind === 'tuple' && !shape.elements.some((entry) => entry.rest || entry.variadic)) continue
    if (shape.kind === 'array' && graph.structuralTypes.get(bodyOf(graph, shape.element))?.shape.kind !== 'union') continue
    const alternatives = new Set<StructuralTypeId>()
    const collect = (id: StructuralTypeId): void => {
      for (const core of objectHoldersOf(graph, id)) {
        if (graph.structuralTypes.get(core)?.shape.kind === 'tuple') alternatives.add(core)
      }
    }
    if (shape.kind === 'tuple') {
      for (const entry of shape.elements) {
        if (!entry.variadic) collect(entry.type)
        else {
          const spread = graph.structuralTypes.get(bodyOf(graph, entry.type))?.shape
          if (spread?.kind === 'array') collect(spread.element)
          if (spread?.kind === 'tuple') for (const inner of spread.elements) collect(inner.type)
        }
      }
    } else collect(shape.element)
    if (alternatives.size > 1) for (const id of alternatives) disqualified.add(id)
  }
  // Binding initialization and assignment preserve object identity, even
  // when their two checker views use different structural ids. Connect all
  // reads/writes of the exact declaration before propagating copy failures.
  const aliases = new Map<StructuralTypeId, Set<StructuralTypeId>>()
  const bindings = new Map<DeclarationId, Set<StructuralTypeId>>()
  const connect = (values: Iterable<StructuralTypeId>): void => {
    const cores = new Set<StructuralTypeId>()
    for (const value of values) objectCoresOf(graph, value, cores)
    const ids = [...cores]
    const root = ids[0]
    if (root === undefined) return
    for (const id of ids.slice(1)) {
      const from = aliases.get(root) ?? new Set<StructuralTypeId>()
      const into = aliases.get(id) ?? new Set<StructuralTypeId>()
      from.add(id)
      into.add(root)
      aliases.set(root, from)
      aliases.set(id, into)
    }
  }
  const hasOnlyDataReads = (id: StructuralTypeId, seen = new Set<StructuralTypeId>()): boolean => {
    if (seen.has(id)) return false
    const next = new Set(seen).add(id)
    const shape = graph.structuralTypes.get(id)?.shape
    if (!shape) return false
    if (shape.kind === 'declared' || shape.kind === 'class-instance') return shape.body !== null && hasOnlyDataReads(shape.body, next)
    if (shape.kind === 'object-anchor') return hasOnlyDataReads(shape.body, next)
    if (shape.kind === 'union' || shape.kind === 'intersection') return shape.members.every((member) => hasOnlyDataReads(member, next))
    if (shape.kind === 'primitive') return shape.primitive !== 'any' && shape.primitive !== 'unknown'
    if (shape.kind === 'literal' || shape.kind === 'unique-symbol') return true
    if (shape.kind === 'tuple') return isFlatTupleData(graph, shape)
    return shape.kind === 'object' && isFlatData(graph, shape)
  }
  for (const operation of graph.operations.values()) {
    if (operation.family !== 'binding') continue
    const types = bindings.get(operation.declaration) ?? new Set<StructuralTypeId>()
    for (const result of operation.results) types.add(result.type)
    if (operation.action === 'initialize' || operation.action === 'write')
      for (const operand of operation.operands) {
        types.add(operand.type)
        // A primitive-looking projection of a class/accessor object must not
        // run its getter while it is bound, nor cache later native writes.
        if (!hasOnlyDataReads(operand.type)) objectCoresOf(graph, operand.type, disqualified)
      }
    bindings.set(operation.declaration, types)
  }
  for (const types of bindings.values()) connect(types)
  /** Whether this operand names the result of an allocation -- the object being built. */
  const namesFreshObject = (operand: SemanticOperand): boolean => {
    if (operand.source.kind !== 'result') return false
    const producer = graph.results.get(operand.source.result)
    return producer !== undefined && graph.operations.get(producer)?.family === 'allocation'
  }
  /** The call signatures a type carries, resolved through a declared name or a union of callables. */
  const signatureShapesOf = (
    id: StructuralTypeId,
    seen: Set<StructuralTypeId> = new Set<StructuralTypeId>()
  ): readonly SignatureShape[] => {
    if (seen.has(id)) return []
    seen.add(id)
    const shape = graph.structuralTypes.get(id)?.shape
    if (!shape) return []
    if (shape.kind === 'signature') return shape.call
    if (shape.kind === 'declared' && shape.body !== null) return signatureShapesOf(shape.body, seen)
    if (shape.kind === 'union') return shape.members.flatMap((member) => signatureShapesOf(member, seen))
    return []
  }
  /**
   * A callable escaping this compiler's view is exactly as much a boundary for
   * its OWN return and parameter types as the operand a `dynamic-language`/
   * `boundary`/`protocol` operation touches is for ITS type, just one hop
   * further out -- nothing about a value record's three conditions (top of
   * this file) changes once the record is reached only by calling a function
   * dynamically instead of by naming it directly. Runtime-side, this is the
   * same boundary `gea_runtime.h`'s `DynamicCarrier`/`DynamicCallableCarrier`
   * describe: their closed carrier set has a rule for `gea::Ref<T>` and never
   * for a bare record, so a callable's record-typed result or parameter that
   * is not disqualified here reaches `gea::CallableObject<...>` stored BY
   * VALUE, which `nativeCallOpsFor` then refuses to adapt at all -- aborting
   * the first dynamic call, not merely mis-copying one.
   */
  // `keepTupleParameters` is for exactly one caller (the class-member walk
  // below): that call disqualifies EVERY member's callable type whether or
  // not this particular class instance is ever proven to escape, because a
  // bound method value (`instance.method`) can always be extracted and
  // handed somewhere this compiler cannot see -- a blanket rule an escape
  // proof would be too expensive to earn per class. For an OBJECT parameter
  // that is right: a foreign caller could retain the argument and mutate a
  // field the instance later reads back through a different alias. A
  // primitive-only TUPLE parameter has no such field -- crossing a dynamic
  // boundary already means every argument is boxed into `gea::Value` and
  // read back positionally at the entry thunk, which is exactly as sound for
  // a by-value tuple as it already is for a bare `double`/`string` parameter,
  // neither of which this function disqualifies either. Every OTHER caller
  // (an operand actually PROVEN to cross a dynamic/boundary/protocol/`any`
  // edge) leaves this `false`, because there a real foreign value is what the
  // parameter binds to, tuple or not.
  const disqualifyCallable = (id: StructuralTypeId, keepTupleParameters = false): void => {
    const disqualifyParameter = (type: StructuralTypeId): void => {
      if (keepTupleParameters && graph.structuralTypes.get(type)?.shape.kind === 'tuple') return
      objectCoresOf(graph, type, disqualified)
    }
    for (const signature of signatureShapesOf(id)) {
      disqualifyParameter(signature.result)
      for (const parameter of signature.parameters) disqualifyParameter(parameter.type)
    }
  }
  // A write or identity test made through an `any`/`unknown` view names no
  // record type, so the type-keyed proof above cannot see it. Everything a
  // value carries BY VALUE leaves with it: a dynamic read of a by-value field
  // boxes a copy, so `view.inner.t = 2` would land in that copy. A worklist,
  // not recursion: an app's object graph nests deeper than the stack.
  const exposed = new Set<StructuralTypeId>()
  const exposeToDynamic = (id: StructuralTypeId): void => {
    const pending = [id]
    for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
      if (exposed.has(next)) continue
      exposed.add(next)
      disqualifyCallable(next)
      const cores = new Set<StructuralTypeId>()
      objectCoresOf(graph, next, cores)
      for (const core of cores) {
        disqualified.add(core)
        const shape = graph.structuralTypes.get(core)?.shape
        if (shape?.kind === 'object') for (const member of shape.members) pending.push(member.type)
        for (const argument of typeArgumentsOf(graph, core)) pending.push(argument)
      }
    }
  }
  // A value of type `source` stored where the program's view of it is
  // `destination` -- a parameter, a field, a callback's parameter. The proof
  // keys every write and identity test by the type at that site, so the two
  // must be one alias class, as a binding's own views are; a dynamic view
  // escapes the proof outright. The walk follows fields, elements and
  // callable parameters, which hold the same objects under their own types.
  // A host's own declared type (`join` false) is no view the program writes
  // through, and the call already disqualified what it was handed; only its
  // dynamic slots and the program callbacks it calls back are walked.
  const entered = new Set<string>()
  const entersView = (source: StructuralTypeId, destination: StructuralTypeId, join = true): void => {
    const edge = `${join ? '' : 'host '}${source}>${destination}`
    if (source === destination || entered.has(edge)) return
    entered.add(edge)
    const held = objectHoldersOf(graph, source)
    if (held.length === 0) return
    if (isDynamic(graph, destination)) return exposeToDynamic(source)
    // A getter seen through a by-value copy runs once, when the copy is made,
    // and never again: `boxes.push(lazy)` into a `Box[]` of structs would
    // snapshot `lazy.min` where JavaScript calls the getter at every
    // `boxes[i].min`. A destination reading a key some source answers with an
    // accessor needs the live view only a shared carrier has. This holds
    // whether or not the edge joins the two alias classes: a host's own
    // signature (`Array.prototype.push`) does not, and is the usual way in.
    const accessorKeys = new Set<string>()
    for (const core of held) {
      const shape = graph.structuralTypes.get(core)?.shape
      if (shape?.kind === 'object')
        for (const member of shape.members)
          if (member.accessor !== null && member.key.kind !== 'symbol') accessorKeys.add(`${member.key.kind}:${member.key.value}`)
    }
    if (accessorKeys.size > 0)
      for (const core of objectHoldersOf(graph, destination)) {
        const shape = graph.structuralTypes.get(core)?.shape
        if (
          shape?.kind === 'object' &&
          shape.members.some((member) => member.key.kind !== 'symbol' && accessorKeys.has(`${member.key.kind}:${member.key.value}`))
        )
          disqualified.add(core)
      }
    // Only the object-shaped cores join: an alias through a shared primitive
    // id would let any comparison against that primitive disqualify both.
    if (join) connect([...held, ...objectHoldersOf(graph, destination)])
    const from = graph.structuralTypes.get(bodyOf(graph, source))?.shape
    const to = graph.structuralTypes.get(bodyOf(graph, destination))?.shape
    // Two separately named by-value tuples use distinct native struct
    // layouts even when their fields match. A shared outer array cannot
    // change the layout of its slots when it crosses that boundary.
    const enterElement = (element: StructuralTypeId, slot: StructuralTypeId): void => {
      if (element === slot) return
      for (const id of [element, slot]) {
        const body = bodyOf(graph, id)
        if (graph.structuralTypes.get(body)?.shape.kind === 'tuple') disqualified.add(body)
      }
      entersView(element, slot, join)
    }
    // A native slot widened by assignment may retain more than one live
    // array layout. Reading the declared array type through a local alias
    // still reaches the elements in every possible source array.
    if (join && from?.kind === 'union' && to?.kind === 'array') {
      for (const core of held) if (graph.structuralTypes.get(core)?.shape.kind === 'array') entersView(core, destination)
    }
    if (from?.kind === 'array' && join) {
      // The assignment may put a non-optional source into a defaulted
      // parameter. Its present array still aliases the caller's storage.
      for (const core of objectHoldersOf(graph, destination)) {
        const view = graph.structuralTypes.get(core)?.shape
        if (view?.kind !== 'array') continue
        const held = bodyOf(graph, from.element)
        const seen = bodyOf(graph, view.element)
        if (held !== seen) {
          for (const id of [held, seen]) if (graph.structuralTypes.get(id)?.shape.kind === 'object') disqualified.add(id)
        }
        enterElement(from.element, view.element)
      }
    } else if (from?.kind === 'array' && to?.kind === 'array') enterElement(from.element, to.element)
    if (
      from?.kind === 'tuple' &&
      to?.kind === 'tuple' &&
      !from.elements.some((entry) => entry.rest || entry.variadic) &&
      !to.elements.some((entry) => entry.rest || entry.variadic)
    ) {
      from.elements.forEach((entry, index) => {
        const slot = to.elements[index]
        if (slot) enterElement(entry.type, slot.type)
      })
    }
    if (from?.kind === 'object' && to?.kind === 'object')
      for (const member of from.members) {
        const slot = to.members.find((candidate) => sameKey(candidate.key, member.key))
        if (slot) entersView(member.type, slot.type, join)
      }
    // A structural formal widened to include the caller's class can still
    // project an array field through the public arm. Its element must retain
    // native identity even if the remaining fields are all primitives.
    if (join && from?.kind === 'object' && to?.kind === 'union')
      for (const member of from.members) {
        if (graph.structuralTypes.get(bodyOf(graph, member.type))?.shape.kind !== 'array') continue
        for (const arm of to.members) {
          const view = graph.structuralTypes.get(bodyOf(graph, arm))?.shape
          if (view?.kind !== 'object') continue
          const slot = view.members.find((candidate) => sameKey(candidate.key, member.key))
          if (slot) entersView(member.type, slot.type)
        }
      }
    // A named field entering an index-only table still names the same
    // object. In particular a write into an optional table can publish a
    // wider entry type through which a later read observes a mutated slot.
    if (join && from?.kind === 'object' && !from.index.length && from.members.length)
      for (const core of objectHoldersOf(graph, destination)) {
        const view = graph.structuralTypes.get(core)?.shape
        if (view?.kind !== 'object' || view.members.length) continue
        const entry = view.index.find((index) => index.key === 'string' && !index.finite)
        if (!entry || graph.structuralTypes.get(bodyOf(graph, entry.value))?.shape.kind !== 'object') continue
        const destinationBody = bodyOf(graph, entry.value)
        for (const member of from.members) {
          const memberBody = bodyOf(graph, member.type)
          if (member.key.kind === 'symbol' || graph.structuralTypes.get(memberBody)?.shape.kind !== 'object') continue
          if (memberBody !== destinationBody) {
            disqualified.add(memberBody)
            disqualified.add(destinationBody)
          }
          entersView(member.type, entry.value)
        }
      }
    const [fromCall] = signatureShapesOf(source)
    const [toCall] = signatureShapesOf(destination)
    if (!fromCall || !toCall) return
    // A callback's parameters receive what its caller passes, so values flow
    // from the destination's parameters into the source's.
    fromCall.parameters.forEach((parameter, ordinal) => {
      const passed = parameterTypeAt(graph, toCall.parameters, ordinal)
      if (passed !== undefined && !parameter.rest) entersView(passed, parameter.type)
    })
    entersView(fromCall.result, toCall.result, join)
  }
  // Where an invocation's argument lands: the callee's own type at the call
  // site is instantiated, while a selected generic signature may still name
  // its type parameters, and joining a type parameter would alias every
  // record it is ever filled with. That fallback only answers whether the
  // parameter is dynamic, which no instantiation changes.
  const enterArguments = (operation: Extract<SemanticOperation, { family: 'invocation' }>): void => {
    const callee = operation.operands.find((operand) => operand.role === 'callee')
    const calleeSignatures = callee ? signatureShapesOf(callee.type) : []
    const exact = calleeSignatures.length === 1 ? calleeSignatures[0]!.parameters : null
    const join = operation.selectedSignature?.provenance !== 'ambient'
    for (const operand of operation.operands) {
      if (operand.role !== 'argument') continue
      const destination = exact ? parameterTypeAt(graph, exact, operand.ordinal) : undefined
      if (destination !== undefined) entersView(operand.type, destination, join)
      else {
        const declared = operation.selectedSignature
          ? parameterTypeAt(graph, operation.selectedSignature.parameters, operand.ordinal)
          : undefined
        if (declared !== undefined && isDynamic(graph, declared)) exposeToDynamic(operand.type)
        else if (declared !== undefined && join && graph.structuralTypes.get(bodyOf(graph, operand.type))?.shape.kind === 'array')
          entersView(operand.type, declared)
      }
    }
  }
  for (const operation of graph.operations.values()) {
    // An erased assertion (`list as any[]`) hands a typed result to an operand
    // whose own type is dynamic, with no operation in between to compare.
    for (const operand of operation.operands) {
      const source = operand.source
      if (source.kind !== 'result' || !isDynamic(graph, operand.type)) continue
      const producer = graph.results.get(source.result)
      const produced =
        producer === undefined ? undefined : graph.operations.get(producer)?.results.find((result) => result.id === source.result)
      if (produced) entersView(produced.type, operand.type)
    }
    // A `VariableDeclaration` with an initializer is the one binding shape
    // whose operand and result can carry two DIFFERENT types: `initializer`
    // reads `typeAt(initializer)`, the value's own concrete type, while the
    // result reads `typeAt(node)`, the declaration's -- see
    // `contributeVariableDeclaration` in `producers/bindings.ts`. Every other
    // binding shape (a plain parameter, a destructured element, a plain `x =
    // expr` write) reuses ONE type for both, so this never fires for them.
    //
    // Only a RESULT resolving to `any`/`unknown` disqualifies, not the two
    // types merely differing: an ordinary typed widening (`let n: number = 5
    // as const`, a literal into its declared interface where
    // `recordStorageFamilies` did not happen to connect the two Type objects)
    // differs by identity constantly without being an escape, and disqualifying
    // on that alone moved well over a hundred unrelated programs' emitted
    // output measured against `npm run gate`. Such a widening is a second view
    // of the same object, which `entersView` joins to the operand's alias
    // class. `any`/`unknown` is the one declared type this compiler can never
    // narrow back to the operand's own shape, which is exactly the condition a
    // second, differently-typed name for this cell needs to retain the object
    // after this rule's proof.
    if (operation.family === 'binding') {
      if (operation.action !== 'initialize' && operation.action !== 'write') continue
      const result = operation.results[0]
      if (!result) continue
      const resultShape = graph.structuralTypes.get(result.type)?.shape
      const resultIsDynamic = resultShape?.kind === 'primitive' && (resultShape.primitive === 'any' || resultShape.primitive === 'unknown')
      // A TUPLE flowing into a slot declared as a plain (non-tuple) Array is a
      // widening this object rule never had to consider: JS gives the two
      // names the SAME array (`const arr: number[] = t`), so a by-value tuple
      // copy would leave `arr.push`/`arr.length = n`/an indexed write on `arr`
      // unobserved through `t`'s own name. Scoped to a TUPLE operand only --
      // an object shape is never assignable to a declared array type by
      // structure, so this can never disqualify anything the check above
      // already decides for objects.
      const resultIsWideningArray = !resultIsDynamic && resultShape?.kind === 'array'
      for (const operand of operation.operands) {
        if (operand.type === result.type) continue
        if (resultIsWideningArray && graph.structuralTypes.get(operand.type)?.shape.kind === 'tuple') {
          objectCoresOf(graph, operand.type, disqualified)
          disqualifyCallable(operand.type)
        } else entersView(operand.type, result.type)
      }
      continue
    }
    if (operation.family === 'property') {
      if (operation.internalMethod === 'own-property-keys') continue
      const receiver = operation.operands.find((operand) => operand.role === 'receiver')
      if (!receiver) continue
      const value = operation.operands.find((operand) => operand.role === 'value')
      const key = operation.operands.find((operand) => operand.role === 'key')?.source
      if (operation.internalMethod === 'get' || operation.internalMethod === 'has-property') {
        // A runtime key can name an own extension or follow the receiver's
        // prototype. Unlike a fixed data-field read this lookup needs the
        // object's identity table. Tuples keep their own index representation.
        if (operation.keyIsComputed && key?.kind !== 'constant' && operation.normalResult !== 'undefined') {
          // A runtime index across several tuple layouts needs the shared
          // array carrier, not a separate positional struct for each arm.
          const shape = graph.structuralTypes.get(bodyOf(graph, receiver.type))?.shape
          if (shape?.kind === 'union') {
            const tuples = shape.members
              .map((id) => bodyOf(graph, id))
              .filter((id) => graph.structuralTypes.get(id)?.shape.kind === 'tuple')
            if (tuples.length > 1) for (const id of tuples) disqualified.add(id)
          }
          for (const core of objectHoldersOf(graph, receiver.type)) {
            if (graph.structuralTypes.get(core)?.shape.kind === 'object') disqualified.add(core)
          }
        }
        continue
      }
      // Function properties live in an identity-bearing descriptor table.
      // Keep the installed record's handle even if its own fields are flat:
      // that table cannot transport an unboxed structural copy.
      if (value && operation.internalMethod === 'set' && signatureShapesOf(receiver.type).length > 0)
        objectCoresOf(graph, value.type, disqualified)
      if (value && operation.internalMethod === 'set' && value.source.kind === 'result') {
        // A Set operand already states the destination's contextual type.
        // Its producer is the earlier boundary where each named object
        // enters the dictionary, including an optional table.
        const result = value.source.result
        const producer = graph.results.get(result)
        const produced = producer && graph.operations.get(producer)?.results.find((candidate) => candidate.id === result)
        if (
          produced &&
          produced.type !== value.type &&
          objectHoldersOf(graph, value.type).some((id) => {
            const view = graph.structuralTypes.get(id)?.shape
            return view?.kind === 'object' && !view.members.length && view.index.some((index) => index.key === 'string' && !index.finite)
          })
        )
          entersView(produced.type, value.type)
      }
      if (value)
        for (const slot of slotTypesOf(graph, receiver.type, key?.kind === 'constant' ? key.text : null)) entersView(value.type, slot)
      // `define-own-property` is how an object LITERAL installs its own fields,
      // so every record in the program carries one and reading it as a mutation
      // disqualifies all of them. The write that matters is one aimed at an
      // object that already exists; a definition on the allocation's own result
      // is the construction itself.
      if (operation.internalMethod === 'define-own-property' && namesFreshObject(receiver)) continue
      objectCoresOf(graph, receiver.type, disqualified)
      continue
    }
    // A call the compiler does not itself compile can RETAIN what it was
    // handed -- `gea::jsx::reactiveChild` keeps a pointer to the object and a
    // member-pointer into it, so a by-value copy would leave it observing
    // storage that has gone -- and no signature here says which host does.
    // Only a call whose target is exactly one function of this program is
    // admitted, because that function's own body compiles against the same
    // carrier and its copy is the value the language already promises.
    if (operation.family === 'invocation') {
      enterArguments(operation)
      const target = operation.target
      if (target.kind === 'exact' && target.target.kind === 'function') {
        // The exemption's own premise -- "the callee's body compiles against
        // the same carrier" -- assumes the parameter IS this operand's own
        // structural type. A TUPLE operand can be merely ASSIGNABLE to a
        // differently-shaped plain-array parameter (`function useArr(x:
        // number[])` called as `useArr(t)`), the identical widening the
        // `binding` branch above closes for a variable of that same array
        // type -- but `push(element: Elem)` called as `push(t)` where `t` IS
        // `Elem` is not that: the parameter and the argument are the SAME
        // structural id, so the callee's body already compiles against this
        // operand's own carrier and there is nothing to disqualify. Comparing
        // against the SELECTED signature's own declared parameter type (not
        // merely "is this a tuple") is what tells the two apart -- the same
        // per-operand comparison the `binding` branch makes against its
        // result's type, one level further out. A method call (`instance.
        // method(...)`) resolves to this same `kind: 'function'` target
        // (`SemanticRuntimeTarget`'s own doc: "rather than an arrow, method,
        // async function, or generator" describes `constructable`, not this
        // union arm), so `elements.push([...])` reaches here exactly like a
        // free function call does.
        const declaredParameterTypes = operation.selectedSignature !== null ? instantiatedParameterTypes(operation.selectedSignature) : null
        for (const operand of operation.operands) {
          if (graph.structuralTypes.get(operand.type)?.shape.kind !== 'tuple') continue
          const declaredType = operand.role === 'argument' && declaredParameterTypes ? declaredParameterTypes[operand.ordinal] : undefined
          if (declaredType === operand.type) continue
          objectCoresOf(graph, operand.type, disqualified)
        }
        continue
      }
      const receiver = operation.operands.find((operand) => operand.role === 'receiver')
      const carried = receiver ? typeArgumentsOf(graph, receiver.type) : new Set<StructuralTypeId>()
      // `target.kind` here is `'closed-family'` or `'open'` -- this compiler
      // could not prove ONE runtime callee, which is exactly the boundary the
      // exact-function branch's own reasoning depends on for an OBJECT
      // argument: an unidentified callee's body is not known to compile
      // against this operand's own carrier, so it might retain a REFERENCE
      // this compiler never sees again. A primitive-only TUPLE has no such
      // reference to retain -- carriers are chosen per structural id for the
      // whole program (this file's own header), so every declaration typed to
      // receive this exact tuple type, whichever one the open dispatch
      // actually reaches, was ALREADY compiled to take it by value; the
      // checker's own selected signature is what proves the operand is not
      // WIDER than that declared parameter (the same `useArr(t)` widening the
      // `binding` and exact-function branches close), not a claim about which
      // override runs. `OnDemandDocument.isElementName(name, element)` is
      // exactly this: a `private` method call this compiler does not prove
      // exact, taking the tuple it already stores by value.
      const declaredParameterTypes = operation.selectedSignature !== null ? instantiatedParameterTypes(operation.selectedSignature) : null
      const isUnwidenedTupleArgument = (operand: SemanticOperand): boolean => {
        if (operand.role !== 'argument') return false
        if (graph.structuralTypes.get(operand.type)?.shape.kind !== 'tuple') return false
        return declaredParameterTypes !== null && declaredParameterTypes[operand.ordinal] === operand.type
      }
      for (const operand of operation.operands) {
        // A container's own method handed one of its ELEMENTS is not an
        // escape: the element type is what the container stores, so the copy
        // the call makes is the copy the container was always going to hold.
        // `ring.push({ x, y, z })` is the whole shape of a value record's use.
        if (operand.role === 'argument' && carried.has(operand.type)) continue
        if (isUnwidenedTupleArgument(operand)) continue
        objectCoresOf(graph, operand.type, disqualified)
      }
      // A RESULT is not "handed" to the call the way an argument is -- it
      // comes OUT of it -- so the reference-retention hazard above never
      // applied here to begin with; what this disqualifies instead is an
      // OPEN target that may be a HOST/native call (`Array.prototype.pop()`),
      // whose native implementation this compiler's own record-copy
      // invariants do not govern merely because the declared TS return type
      // matches one. Left exactly as before, for every shape kind.
      for (const result of operation.results) objectCoresOf(graph, result.type, disqualified)
      continue
    }
    // A missing key is not proof of absence. HasProperty also sees the
    // expando table and prototype, which require the receiver's identity.
    // Known declared fields retain their ordinary by-value presence bits.
    if (operation.family === 'computation' && operation.form === 'in') {
      const key = operation.operands.find((o) => o.role === 'left')?.source
      const receiver = operation.operands.find((o) => o.role === 'right')
      if (receiver)
        for (const core of objectHoldersOf(graph, receiver.type)) {
          const shape = graph.structuralTypes.get(core)?.shape
          if (
            shape?.kind === 'object' &&
            !(key?.kind === 'constant' && shape.members.some((m) => m.key.kind === 'string' && m.key.value === key.text))
          )
            disqualified.add(core)
        }
      continue
    }
    // An identity test, and every boundary an object can leave this compiler's
    // view through: a dynamic-language operation and a protocol step can both
    // retain what they were handed, and a retained copy is a second object.
    const identityTest = operation.family === 'computation' && operation.form === 'equality'
    if (!identityTest && operation.family !== 'dynamic-language' && operation.family !== 'boundary' && operation.family !== 'protocol')
      continue
    for (const operand of operation.operands) {
      objectCoresOf(graph, operand.type, disqualified)
      disqualifyCallable(operand.type)
    }
  }

  // An object held in a CLASS's state is not a private local. This compiler's
  // reactive layer binds a component's field, and the ELEMENTS of a reactive
  // array with it, by reference -- `gea::jsx::reactiveChild` takes a
  // `const gea::Ref<Owner>&` and a member pointer INTO the object, so a
  // by-value copy would leave it observing storage that has gone.
  // An `Item` interface that is a flat, never-written record and also a
  // store's `items` element type is exactly that.
  //
  // A class is identified by having a CONSTRUCTOR shape, which is what keeps
  // this from reading every interface: `Array<Point>`'s own body declares
  // `pop(): Point | undefined`, so walking interfaces would disqualify the
  // element type of every array in every program.
  const classDeclarations = new Set<DeclarationId>()
  for (const type of graph.structuralTypes.values())
    if (type.shape.kind === 'class-constructor') classDeclarations.add(type.shape.declaration)
  for (const type of graph.structuralTypes.values()) {
    const shape = type.shape
    if (shape.kind !== 'class-instance' && shape.kind !== 'declared') continue
    if (!classDeclarations.has(shape.declaration) || shape.body === null) continue
    const body = graph.structuralTypes.get(shape.body)?.shape
    if (body?.kind !== 'object') continue
    for (const member of body.members) {
      objectCoresOf(graph, member.type, disqualified)
      disqualifyCallable(member.type, true)
      for (const argument of typeArgumentsOf(graph, member.type)) {
        // A tuple element carried here only when every position is primitive
        // (`isFlatTupleData` below) has no NAMED sub-field a reactive binding
        // could take a member pointer into -- the hazard this propagation
        // guards against is `gea::jsx::reactiveChild`'s pointer into a nested
        // object's OWN field, and a positional, all-primitive tuple has no
        // such field for one to name. The argument's own shape kind decides
        // which rule it is judged by, not the class field's: an object
        // element keeps the unconditional propagation exactly as before.
        if (graph.structuralTypes.get(argument)?.shape.kind === 'tuple') continue
        objectCoresOf(graph, argument, disqualified)
      }
    }
  }

  // A record disqualified above can itself have METHODS -- a member whose
  // type is a call signature -- and once the record escapes (dynamically, by
  // identity, by mutation, whatever this file already proved), those methods
  // are exactly as callable from outside this compiler's view as the record's
  // fields are readable, so their own return/parameter records need the same
  // proof. This is a separate propagation from the two loops above because a
  // record's disqualification and its method's callable TYPE are two
  // different structural ids, connected only through `StructuralMember` --
  // and it runs to a fixed point because disqualifying a NEWLY found nested
  // record can itself have methods that still need the same treatment.
  let disqualifiedMethodsChanged = true
  while (disqualifiedMethodsChanged) {
    disqualifiedMethodsChanged = false
    const pending = [...disqualified]
    for (let index = 0; index < pending.length; index++)
      for (const alias of aliases.get(pending[index]!) ?? []) {
        if (disqualified.has(alias)) continue
        disqualified.add(alias)
        pending.push(alias)
        disqualifiedMethodsChanged = true
      }
    for (const id of [...disqualified]) {
      const shape = graph.structuralTypes.get(id)?.shape
      if (shape?.kind !== 'object') continue
      for (const member of shape.members) {
        const before = disqualified.size
        disqualifyCallable(member.type)
        if (disqualified.size > before) disqualifiedMethodsChanged = true
      }
    }
  }

  const value = new Set<StructuralTypeId>()
  for (const [id, type] of graph.structuralTypes) {
    if (disqualified.has(id)) continue
    if (type.shape.kind === 'object') {
      if (!isFlatData(graph, type.shape)) continue
      value.add(id)
      continue
    }
    // A closed tuple is already carried as a positional `record`
    // (`derive.ts`'s `deriveTuple`) whenever it is not homogeneous; this is
    // the same by-value proof for that carrier, extended to the homogeneous
    // case `deriveTuple` otherwise widens to `array-object` so it keeps
    // aliasing a real `T[]` (`Array.prototype` dispatch, `names.forEach`).
    // Nothing here changes THAT choice -- `deriveTuple` still makes it, off
    // this same set -- it only lets a tuple this proof clears take the
    // cheaper carrier when nothing in the program relies on the wider one.
    if (type.shape.kind === 'tuple') {
      if (!isFlatTupleData(graph, type.shape)) continue
      value.add(id)
    }
  }
  return value
}
