import type { ConversionNodeId } from '../conversion/algebra.js'
import type { ConversionCensus } from '../conversion/nodes.js'
import { withoutFunctionSpecialization, type DeclarationId, type StructuralTypeId } from '../identity/ids.js'
import type { ClassLayout } from '../projection/classes.js'
import { declaredRecordFieldOf } from '../projection/fields.js'
import { describedFieldRepresentationOf } from '../projection/native-object-data.js'
import type { RepresentationDeriver } from '../representation/derive.js'
import { representationKey, type Representation } from '../representation/model.js'
import type { PropertyOperation } from '../semantics/model/operations.js'
import type { SemanticGraph } from '../semantics/model/graph.js'
import { operandOf } from '../semantics/model/operands.js'
import type { StructuralShape } from '../semantics/model/structural-types.js'

/**
 * The property family's two SEALED computed-key certificates.
 *
 * A computed key whose semantic type is a finite set of string literals is a
 * closed question, but only while the semantic graph is still in hand: by
 * emission time the key is a `std::string` and the literal union that bounded
 * it is gone. So the fact is asked ONCE here, during lowering, and carried on
 * the operation for the printer to spell -- the read side as
 * `GetOperation.typedComputedRead`, the write side as
 * `SetOperation.typedComputedWrite`. Both share `literalKeyTextsOf`, which
 * is the one authority for "what strings can this key be"; neither re-derives
 * it, and the emitter has no way to ask it.
 */

/** One fixed field arm of a sealed computed read. */
export interface TypedComputedReadArm {
  readonly key: string
  readonly source: Representation
  /** The conversion census node that carries this field into the get result. */
  readonly conversion: ConversionNodeId
  /**
   * Present for an OPTIONAL declared member (`TlsOptions.ca?`): the struct
   * holds a presence bit beside the value, and an absent member reads
   * `undefined` through this sealed conversion, exactly as the constant-key
   * read of the same member answers from that bit (`emit-properties.ts`'s
   * `fixedFieldReadText`).
   */
  readonly absent?: ConversionNodeId
}

/**
 * A fixed-field read over a closed data record. String literal keys bound
 * the selected arms; numeric keys use all fields and an explicit absence arm.
 * The emitter may switch on the key,
 * but it must keep the ordinary dynamic route when this certificate is absent.
 */
export interface TypedComputedReadRecipe {
  readonly kind: 'closed-record'
  readonly receiver: string
  readonly result: string
  readonly arms: readonly TypedComputedReadArm[]
  /**
   * Present when the RECEIVER bounds the arms rather than the key's own value
   * set: the key can miss every fixed field, so absence needs its own sealed
   * conversion. `carrier` is the key carrier the arms were selected for, so a
   * later carrier change invalidates the certificate instead of silently
   * changing which route runs.
   */
  readonly receiverBounded?: { readonly carrier: string; readonly missing: ConversionNodeId }
  /**
   * Present on `declaredMemberReadRecipeOf`'s recipe: every arm is the
   * constant-key read of a DECLARED member, which reads the member's storage
   * (and presence bit) whatever reflection the receiver is exposed to -- so
   * this recipe does not wait on a keys-only demand row (`reflection-demand.ts`'s
   * `finalizeTypedComputedReads`).
   */
  readonly declaredMembers?: true
}

/**
 * A key whose value set cannot be enumerated, so the record's own fields bound
 * the read instead. Numeric and nullish keys were always here; a plain `string`
 * key belongs for the same reason, and it is the common case -- `for (const key
 * in values) target[key]`, a shader-chunk table read by name -- that otherwise
 * costs the whole receiver its sealed field protocol.
 *
 * The comment this replaces excluded strings because a string key CAN name
 * `Object.prototype.toString` while a numeric one cannot. That is a true fact
 * about JavaScript and the wrong test for this recipe: the route this
 * certificate replaces is `gea_readOwnField`, an OWN-property read over a
 * record with no prototype object in the model at all, so absence already
 * answers `undefined` on both routes. The switch changes which instructions
 * run, never which value comes back.
 *
 * Symbol keys stay out. A symbol is not addressable by a string field switch
 * and cannot be rendered into one, which is also why symbol-keyed fields
 * disqualify the receiver above.
 */
const receiverBoundedPropertyKeyOf = (key: Representation): boolean => {
  if (key.kind === 'null' || key.kind === 'undefined' || key.kind === 'string') return true
  if (key.kind === 'optional') return receiverBoundedPropertyKeyOf(key.payload)
  if (key.kind === 'tagged-union') return key.arms.length > 0 && key.arms.every((arm) => receiverBoundedPropertyKeyOf(arm.value))
  return key.kind === 'scalar' && (key.domain === 'number' || key.domain === 'int32' || key.domain === 'uint32' || key.domain === 'float64')
}

/**
 * A NUMBER literal key is exactly as closed a question as a string literal
 * one -- `{ type: 0, nameOffset: 1, nameLength: 2, offset: 3, length: 4 } as
 * const` gives `Offset.nameLength` the literal type `2`, not the wide `number`
 * domain, so `element[Offset.nameLength]` names ONE fixed position as
 * certainly as `options[LEGAL_OPTIONS[i]]` names one fixed string
 * field. A record's own positional fields are already keyed by the decimal
 * spelling of their position (`derive.ts`'s `deriveTuple`, `String(position)`),
 * which is exactly a numeric literal shape's own `text` -- an
 * enum-offset lookup table over a homogeneous tuple is the
 * motivating case this widening exists for. Originally string-only (the
 * doc comment this replaced said so): a specific number literal was excluded
 * for no reason that still holds once tuples can be data records, and falling
 * through to `receiverBoundedPropertyKeyOf`'s wider fallback instead demands
 * an absence arm (`undefined` converts into the result) that a REQUIRED
 * result type has no conversion for, refusing emission entirely for a key
 * this function can otherwise bound exactly. `bigint`/`boolean` literals stay
 * out: neither is a record or array key JavaScript itself narrows this way.
 */
const literalKeyTextsOf = (
  graph: SemanticGraph,
  type: StructuralTypeId,
  visited = new Set<StructuralTypeId>()
): readonly string[] | null => {
  if (visited.has(type)) return null
  visited.add(type)
  const entry = graph.structuralTypes.get(type)
  if (!entry) return null
  const shape: StructuralShape = entry.shape
  if (shape.kind === 'literal') return shape.primitive === 'string' || shape.primitive === 'number' ? [shape.text] : null
  if (shape.kind === 'declared' && shape.body !== null) return literalKeyTextsOf(graph, shape.body, visited)
  if (shape.kind !== 'union' || shape.members.length === 0) return null
  const texts: string[] = []
  for (const member of shape.members) {
    const nested = literalKeyTextsOf(graph, member, new Set(visited))
    if (nested === null) return null
    texts.push(...nested)
  }
  return [...new Set(texts)].sort()
}

/** A specialized key type can narrow the sealed source key domain before its literal identity is erased by native storage. */
export const computedPropertyKeyTextsOf = (graph: SemanticGraph, operation: PropertyOperation): readonly string[] | undefined => {
  if (!operation.keyIsComputed) return operation.provenKeyTexts
  const key = operandOf(operation, 'key')
  const literal = key === undefined ? null : literalKeyTextsOf(graph, key.type)
  if (literal === null) return operation.provenKeyTexts
  if (operation.provenKeyTexts === undefined) return literal
  const proven = new Set(operation.provenKeyTexts)
  return literal.filter((text) => proven.has(text))
}

/**
 * Publishes a candidate fixed-field computed-read recipe from the
 * semantic/representation contracts. A later whole-program reflection census
 * is the authority for whether the receiver can escape to mutation, an
 * accessor, or an unknown call; that finalization pass must revoke this
 * candidate when it finds such demand. This selector deliberately excludes
 * index-bearing, accessor-bearing, symbol-bearing and optional layouts: each
 * can have an additional runtime answer that a direct field switch would
 * erase even before whole-program exposure is considered.
 */
export const typedComputedReadRecipeOf = (
  graph: SemanticGraph,
  operation: PropertyOperation,
  receiver: Representation,
  result: Representation,
  keyRepresentation: Representation,
  deriver: RepresentationDeriver,
  classes: ReadonlyMap<DeclarationId, ClassLayout>,
  conversions: ConversionCensus
): TypedComputedReadRecipe | null => {
  if (operation.internalMethod !== 'get' || !operation.keyIsComputed) return null
  // A bounds-unchecked array/tuple read (`this.elements[i]!`) is `optional`
  // at this compiler's own physical layer even where the CHECKER's static
  // type is the bare element -- `emitGet` already unwraps it (`unwrapPresentValue`)
  // BEFORE ever consulting a recipe, throwing on absence and re-entering with
  // the bare payload, so by the time this recipe is actually rendered the
  // receiver in hand is always the peeled record, never the optional. Peeling
  // here too, rather than refusing, is what lets `array[i]![Offset.field]` --
  // a tuple element read through `this.elements[index]` -- reach the same
  // switch a directly-typed parameter does; `finalizeTypedComputedReads`
  // peels identically before comparing, so the two stay in agreement.
  const peeledReceiver = receiver.kind === 'optional' ? receiver.payload : receiver
  if (
    peeledReceiver.kind === 'native-record-ref' ||
    (peeledReceiver.kind === 'record' && peeledReceiver.fields.some((field) => !field.required))
  )
    return declaredMemberReadRecipeOf(graph, operation, peeledReceiver, result, deriver, classes, conversions)
  if (peeledReceiver.kind !== 'record' || peeledReceiver.accessors.length !== 0) return null
  if (peeledReceiver.fields.some((field) => !field.required || field.key.startsWith('sym('))) return null
  if (!operandOf(operation, 'receiver')) return null
  const keyOperand = operandOf(operation, 'key')
  if (!keyOperand) return null
  let keys = literalKeyTextsOf(graph, keyOperand.type)
  let receiverBounded: TypedComputedReadRecipe['receiverBounded']
  if (keys === null && receiverBoundedPropertyKeyOf(keyRepresentation)) {
    const missing = conversions.nodeFor({ kind: 'undefined' }, result)
    if (missing.capability.kind === 'never') return null
    // The receiver, rather than the key's value set, bounds these arms.
    // Exposure finalization still revokes this recipe for unknown mutation.
    keys = peeledReceiver.fields.map((field) => field.key)
    receiverBounded = { carrier: representationKey(keyRepresentation), missing: missing.id }
  }
  if (keys === null || keys.length === 0) return null
  const arms: TypedComputedReadArm[] = []
  for (const key of keys) {
    const field = declaredRecordFieldOf(deriver, peeledReceiver, key, classes)
    if (field === null) return null
    const conversion = conversions.nodeFor(field.value, result)
    if (conversion.capability.kind === 'never') return null
    arms.push({ key, source: field.value, conversion: conversion.id })
  }
  if (arms.length === 0 || arms.some((arm) => representationKey(arm.source) === 'unresolved')) return null
  return {
    kind: 'closed-record',
    receiver: representationKey(peeledReceiver),
    result: representationKey(result),
    arms,
    ...(receiverBounded === undefined ? {} : { receiverBounded })
  }
}

/**
 * The same sealed read over a layout with OPTIONAL members -- an interface's
 * shared layout (`native-record-ref`) or a record -- bounded only by the key's
 * own literal set: a parser copying `options[name]` for each `name` of an
 * `as const` tuple `LEGAL_OPTIONS`, every one a declared, mostly optional,
 * member of the options interface.
 *
 * Each arm is the constant-key read of that member, spelled once per key:
 * the member's own storage converted by its own census node into the read's
 * union, with the presence bit answering `undefined` for an absent optional
 * member. The dynamic route this replaces boxes each member into a `Value`
 * and decodes it back into the union, which has no decoder for a callable arm
 * (`checkServerIdentity`) -- a typed read made dynamic for no reason.
 *
 * Only a key set the checker bounds: a key that can miss every member would
 * need the layout's dynamic answer, and that is the receiver-bounded recipe's
 * question, asked only of closed data records. A layout with accessors or an
 * index sidecar is refused, as above: either can answer a declared key from
 * somewhere other than the member's storage.
 */
const declaredMemberReadRecipeOf = (
  graph: SemanticGraph,
  operation: PropertyOperation,
  receiver: Extract<Representation, { kind: 'native-record-ref' | 'record' }>,
  result: Representation,
  deriver: RepresentationDeriver,
  classes: ReadonlyMap<DeclarationId, ClassLayout>,
  conversions: ConversionCensus
): TypedComputedReadRecipe | null => {
  if (receiver.kind === 'native-record-ref' && (receiver.native !== null || receiver.ownership !== 'shared-refcount')) return null
  // Inside a monomorphized copy the key's literal set is the COPY's type
  // argument, not a bound on the run-time key: `cached = <Key extends
  // keyof Readers>(key: Key) => ...` stores one copy in a callable field that
  // every caller invokes with its own key, so the `'text'` copy is asked for
  // `'count'`. The dynamic read answers that; a switch closed over `'text'`
  // aborts (`pending-promise-payload-narrowed-at-call`).
  if (operation.caller.kind === 'function' && withoutFunctionSpecialization(operation.caller.functionId) !== operation.caller.functionId)
    return null
  const layout = receiver.kind === 'record' ? receiver : deriver.layoutOf(receiver.shapeId as StructuralTypeId)
  if (layout.kind !== 'record' || layout.accessors.length !== 0) return null
  if (!operandOf(operation, 'receiver')) return null
  const keyOperand = operandOf(operation, 'key')
  if (!keyOperand) return null
  const keys = literalKeyTextsOf(graph, keyOperand.type)
  if (keys === null || keys.length === 0) return null
  const arms: TypedComputedReadArm[] = []
  let absence: ConversionNodeId | null = null
  for (const key of keys) {
    const field = declaredRecordFieldOf(deriver, receiver, key, classes)
    if (field === null || representationKey(field.value) === 'unresolved') return null
    const conversion = conversions.nodeFor(field.value, result)
    if (conversion.capability.kind === 'never') return null
    if (!field.required && absence === null) {
      const missing = conversions.nodeFor({ kind: 'undefined' }, result)
      if (missing.capability.kind === 'never') return null
      absence = missing.id
    }
    arms.push({ key, source: field.value, conversion: conversion.id, ...(field.required || absence === null ? {} : { absent: absence }) })
  }
  return { kind: 'closed-record', receiver: representationKey(receiver), result: representationKey(result), arms, declaredMembers: true }
}

/**
 * A computed WRITE whose semantic key is a finite set of string literals, each
 * naming a declared field of the receiver.
 *
 * The read's twin, and deliberately thinner. The read recipe carries a
 * conversion node per arm because the emitter renders the field load itself;
 * the write recipe carries only the KEYS, because the emitter renders each arm
 * by re-entering the ordinary CONSTANT-key store path with that key
 * (`emit-properties.ts`). That is the whole point of the shape: a computed
 * store into a declared field must reach the same storage, the same
 * conversion, the same setter and the same reactive tick a source-literal
 * store to that member reaches -- and the only way to guarantee it is to call
 * that renderer, not to re-implement its tail.
 *
 * What this buys over the runtime field dispatcher (`gea_writeOwnField`, which
 * `class-ref:set:true` already claims) is the carriers it cannot address. The
 * dispatcher goes through `gea::Value`, so a field whose carrier has no tag --
 * an `optional`, an iterator, a CALLABLE -- refuses at run time by name
 * (`refuseUnaddressableField`). `this[name] = fn` where `name: 'a' | 'b'` and
 * both fields hold a callable is a perfectly static write that the dynamic
 * route cannot express; asked as a closed set, it is two ordinary stores.
 */
export interface TypedComputedWriteRecipe {
  readonly kind: 'closed-record'
  readonly receiver: string
  readonly keys: readonly string[]
}

/**
 * Publishes a candidate closed computed-write recipe.
 *
 * The exclusions are the read's, for the read's reasons, plus one of its own:
 * an ACCESSOR anywhere on the receiver means a key might name a setter rather
 * than storage, and a field switch would write past it. Symbol keys cannot be
 * named by a string literal at all. A field that is not required carries a
 * presence bit, which the constant-key renderer does set -- so those are
 * admitted, and it is the accessor case alone that is refused here.
 */
export const typedComputedWriteRecipeOf = (
  graph: SemanticGraph,
  operation: PropertyOperation,
  receiver: Representation,
  deriver: RepresentationDeriver,
  classes: ReadonlyMap<DeclarationId, ClassLayout>,
  keyCarrier?: Representation
): TypedComputedWriteRecipe | null => {
  // A literal's `[k]: v` is a definition, not a `[[Set]]`, but with the default
  // descriptor on a fresh data record the two install the same field.
  if ((operation.internalMethod !== 'set' && operation.internalMethod !== 'define-own-property') || !operation.keyIsComputed) return null
  if (receiver.kind === 'record' && receiver.accessors.length !== 0) return null
  if (receiver.kind !== 'record' && receiver.kind !== 'class-ref') return null
  if (receiver.kind === 'class-ref' && classAccessorKeysOf(classes, receiver.declaration).size !== 0) return null
  if (!operandOf(operation, 'receiver')) return null
  const keyOperand = operandOf(operation, 'key')
  if (!keyOperand) return null
  // A sealed string key can identify one class field even when the
  // checker reports string for the loop variable. An overriding subclass
  // could replace the field with an accessor, so require a leaf class.
  const sealed =
    receiver.kind === 'class-ref' &&
    keyCarrier?.kind === 'string' &&
    operation.provenKeyTexts?.length === 1 &&
    ![...classes.values()].some((layout) => layout.base === receiver.declaration)
      ? operation.provenKeyTexts
      : null
  const keys = literalKeyTextsOf(graph, keyOperand.type) ?? sealed
  if (keys === null || keys.length === 0) return null
  if (keys.some((key) => key.startsWith('sym('))) return null
  for (const key of keys) {
    const field = declaredRecordFieldOf(deriver, receiver, key, classes)
    if (field === null || representationKey(field.value) === 'unresolved') return null
  }
  return { kind: 'closed-record', receiver: representationKey(receiver), keys }
}

/** Every accessor key on a class and its bases -- the exclusion above, asked once. */
const classAccessorKeysOf = (classes: ReadonlyMap<DeclarationId, ClassLayout>, declaration: DeclarationId): ReadonlySet<string> => {
  const keys = new Set<string>()
  const seen = new Set<DeclarationId>()
  let current: DeclarationId | null = declaration
  while (current !== null && !seen.has(current)) {
    seen.add(current)
    const layout: ClassLayout | undefined = classes.get(current)
    if (!layout) break
    for (const accessor of layout.accessors) keys.add(accessor.key)
    current = layout.base
  }
  return keys
}

/** One key of a correlated copy: the carrier of the field the stored value was read from. */
export interface CorrelatedSourceField {
  readonly key: string
  readonly source: Representation
}

/**
 * `target[ name ] = source[ name ]` over a closed key domain stores, for each
 * key, exactly what the source holds under that same key -- `ca` copies the
 * source's `ca`, never its `rejectUnauthorized`. The stored value's own
 * carrier is the union across every key, so a store into one key's slot
 * would otherwise have to check, at run time, an arm the copy already fixes.
 *
 * Both keys must be reads of one immutable binding, and the value must be the
 * source read itself, not a value held across statements: the key is then the
 * same string at the read and at the store. Each key's source carrier is the
 * field the source's static type declares for it; a key with no plain data
 * field on the source (an accessor, an index signature) names no carrier, and
 * the whole copy is left uncorrelated.
 */
export const correlatedSourceFieldsOf = (
  graph: SemanticGraph,
  operation: PropertyOperation,
  deriver: RepresentationDeriver
): readonly CorrelatedSourceField[] | undefined => {
  if (operation.internalMethod !== 'set' || !operation.keyIsComputed) return undefined
  const keys = computedPropertyKeyTextsOf(graph, operation)
  if (keys === undefined || keys.length < 2) return undefined
  const producerOf = (source: ReturnType<typeof operandOf>) => {
    if (source?.source.kind !== 'result') return undefined
    const id = graph.results.get(source.source.result)
    return id === undefined ? undefined : graph.operations.get(id)
  }
  // A plain `=` assignment evaluates to exactly its right-hand value, so the
  // stored value is that value whichever of the two the set consumes.
  let read = producerOf(operandOf(operation, 'value'))
  if (read?.family === 'computation' && read.form === 'assignment' && read.operator === '=') read = producerOf(operandOf(read, 'value'))
  if (read?.family !== 'property' || read.internalMethod !== 'get' || !read.keyIsComputed) return undefined
  const bindingOf = (key: ReturnType<typeof operandOf>) => {
    if (key?.source.kind !== 'result') return undefined
    const id = graph.results.get(key.source.result)
    const binding = id === undefined ? undefined : graph.operations.get(id)
    return binding?.family === 'binding' && binding.action === 'read' && !binding.mutable ? binding.declaration : undefined
  }
  const storedKey = bindingOf(operandOf(operation, 'key'))
  if (storedKey === undefined || storedKey !== bindingOf(operandOf(read, 'key'))) return undefined
  const source = operandOf(read, 'receiver')?.type
  if (source === undefined) return undefined
  const fields: CorrelatedSourceField[] = []
  for (const key of keys) {
    const field = describedFieldRepresentationOf(deriver, source, key)
    if (field === null) return undefined
    fields.push({ key, source: field })
  }
  return fields
}
