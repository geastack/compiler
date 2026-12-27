import type { DeclarationId, FunctionId, IrValueId } from '../identity/ids.js'
import type { ClassLayout } from '../projection/classes.js'
import { classMemberOf } from '../projection/fields.js'
import type { Representation } from '../representation/model.js'
import { allOperationsOf, type CallOperation, type IrBody, type IrOperand, type IrOperation } from './model.js'
import { operandsOfIrOperation } from './queries.js'

/**
 * Which of the `gated` class fields the program can CHANGE after the instance
 * that holds them is built.
 *
 * A component field a template reads only needs a cell when something writes
 * it later: a field set by its initializer or its own constructor holds the
 * value the first render already shows, and a cell around it would notify
 * nobody. The plugin states which fields a template reads
 * (`PluginCapabilities.mutationGatedReactiveClassFields`); this answers the
 * other half from the lowered program, by type and through aliases, which the
 * source text cannot.
 *
 * A field counts as changed when, outside construction (the class's own
 * constructor body and its field initializers, acting on their own receiver):
 * - a `set` or `delete` names it through any receiver typed as its class, a
 *   `binding-write` writes its declaration, or a store with a key known only at
 *   run time reaches a receiver of its class family (every gated field of the
 *   family, then);
 * - the object it holds is written INTO: a value read out of it -- followed
 *   through conversions, phis, locals, nested member reads, iteration and the
 *   element accessors of arrays and keyed collections -- is the receiver of a
 *   `set`, a `delete`, or any method that is not a known read-only one;
 * - the object it holds ESCAPES where this walk cannot follow it: passed as an
 *   argument, stored, returned, captured by another body, handed to a callback,
 *   or consumed by any operation not listed above. Escape counts as change,
 *   because what this cannot see it must not assume unchanged.
 *
 * An instance of the family handed to code with no lowered body (a host call,
 * an unresolved callee) or converted to a dynamic value may be written by
 * name there, so every gated field of the family counts as changed.
 *
 * Fields of primitive type (number, string, boolean, ...) cannot be written
 * into, so only their direct writes are looked for.
 */
export const mutatedClassFieldsOf = (
  bodies: Iterable<IrBody>,
  classes: ReadonlyMap<DeclarationId, ClassLayout>,
  gated: ReadonlyMap<DeclarationId, ReadonlySet<string>>
): ReadonlyMap<DeclarationId, ReadonlySet<string>> => {
  const mutated = new Map<DeclarationId, Set<string>>()
  if (gated.size === 0) return mutated
  const all = [...bodies]
  const mark = (owner: DeclarationId, key: string): void => {
    const keys = mutated.get(owner) ?? new Set<string>()
    keys.add(key)
    mutated.set(owner, keys)
  }
  const ancestorsOf = (declaration: DeclarationId): readonly DeclarationId[] => {
    const chain: DeclarationId[] = []
    const seen = new Set<DeclarationId>()
    for (let at: DeclarationId | null = declaration; at !== null && !seen.has(at); at = classes.get(at)?.base ?? null) {
      seen.add(at)
      chain.push(at)
    }
    return chain
  }
  // Every gated field a receiver typed as `declaration` may hold at run time:
  // its own and its ancestors', and its descendants' (the instance may be one).
  const markFamily = (declaration: DeclarationId): void => {
    for (const [owner, keys] of gated) {
      if (ancestorsOf(owner).includes(declaration) || ancestorsOf(declaration).includes(owner)) for (const key of keys) mark(owner, key)
    }
  }
  const gatedFieldOf = (representation: Representation, key: string): DeclarationId | null => {
    if (representation.kind !== 'class-ref') return null
    const site = classMemberOf(classes, representation.declaration, key)
    return site?.kind === 'field' && gated.get(site.owner)?.has(key) === true ? site.owner : null
  }
  const fieldOfDeclaration = new Map<DeclarationId, { readonly owner: DeclarationId; readonly key: string }>()
  // The bodies that build an instance, and the class each builds.
  const construction = new Map<FunctionId, DeclarationId>()
  for (const layout of classes.values()) {
    if (layout.constructor !== null) construction.set(layout.constructor, layout.declaration)
    for (const field of layout.fields) {
      if (field.initializer !== null) construction.set(field.initializer, layout.declaration)
      if (gated.get(layout.declaration)?.has(field.key) === true)
        fieldOfDeclaration.set(field.declaration, { owner: layout.declaration, key: field.key })
    }
  }
  // Which bodies touch each binding, so a local this walk tracks is known not
  // to be read or written behind its back by a closure.
  const bindingBodies = new Map<DeclarationId, Set<IrBody>>()
  for (const body of all) {
    for (const block of body.blocks.values()) {
      for (const operation of block.operations) {
        if (operation.kind !== 'binding-read' && operation.kind !== 'binding-write') continue
        const users = bindingBodies.get(operation.declaration) ?? new Set<IrBody>()
        users.add(body)
        bindingBodies.set(operation.declaration, users)
      }
    }
  }
  for (const body of all) censusBody(body)
  return mutated

  function censusBody(body: IrBody): void {
    const byResult = new Map<IrValueId, IrOperation>()
    const receivers = new Set<IrValueId>()
    for (const block of body.blocks.values()) {
      for (const operation of allOperationsOf(block)) {
        const result = 'result' in operation ? operation.result : null
        if (result) byResult.set(result.id, operation)
        if (operation.kind === 'receiver') receivers.add(operation.result.id)
      }
    }
    const built = isFunctionOwner(body) ? (construction.get(body.sourceOwner) ?? null) : null
    // A write construction makes to its own receiver happens before the first render.
    const ownConstruction = (receiver: IrOperand): boolean => built !== null && receivers.has(receiver.value)
    const constantText = (value: IrValueId): string | null => {
      const operation = byResult.get(value)
      return operation?.kind === 'constant' ? operation.text : null
    }
    // The gated fields each value was read out of (or out of something read out of one).
    const derived = new Map<IrValueId, Set<string>>()
    const derivedBindings = new Map<DeclarationId, Set<string>>()
    const encode = (owner: DeclarationId, key: string): string => `${owner}\u0000${key}`
    const markEncoded = (origins: Iterable<string>): void => {
      for (const origin of origins) {
        const split = origin.indexOf('\u0000')
        mark(origin.slice(0, split) as DeclarationId, origin.slice(split + 1))
      }
    }
    // Writes INTO a field's object made by construction, through its own receiver, are construction too.
    const constructionOrigins = new Set<IrValueId>()
    let grew = true
    const relay = (into: IrValueId, origins: Iterable<string>, viaConstruction: boolean): void => {
      const known = derived.get(into) ?? new Set<string>()
      for (const origin of origins) {
        if (!known.has(origin)) {
          known.add(origin)
          grew = true
        }
      }
      derived.set(into, known)
      if (viaConstruction) constructionOrigins.add(into)
    }
    const originsOf = (operand: IrOperand): Set<string> | undefined => derived.get(operand.value)
    const writeInto = (operand: IrOperand): void => {
      const origins = originsOf(operand)
      if (origins === undefined || constructionOrigins.has(operand.value)) return
      markEncoded(origins)
    }
    for (let round = 0; grew && round < 32; round += 1) {
      grew = false
      for (const blockId of body.blockOrder) {
        const block = body.blocks.get(blockId)
        if (block === undefined) continue
        for (const operation of allOperationsOf(block)) visit(operation)
      }
    }

    function visit(operation: IrOperation): void {
      // Seeds: a read of a gated field whose value is an object.
      if (operation.kind === 'get') {
        const key = constantText(operation.key.value)
        const owner = key === null ? null : gatedFieldOf(operation.receiver.representation, key)
        if (owner !== null && key !== null && !primitive(operation.result.representation)) {
          relay(operation.result.id, [encode(owner, key)], ownConstruction(operation.receiver))
        }
        const through = originsOf(operation.receiver)
        if (through !== undefined && !primitive(operation.result.representation)) {
          relay(operation.result.id, through, constructionOrigins.has(operation.receiver.value))
        }
        escapeOperands(operation, [operation.receiver, operation.key])
        return
      }
      if (operation.kind === 'binding-read') {
        const field = fieldOfDeclaration.get(operation.declaration)
        if (field !== undefined && !primitive(operation.result.representation)) {
          relay(operation.result.id, [encode(field.owner, field.key)], built !== null)
        }
        const tracked = derivedBindings.get(operation.declaration)
        if (tracked !== undefined) relay(operation.result.id, tracked, false)
        return
      }
      // Direct writes of a field.
      if (operation.kind === 'set' || operation.kind === 'delete' || operation.kind === 'define-own-property') {
        const key = constantText(operation.key.value)
        const receiver = operation.receiver.representation
        if (key === null) {
          if (receiver.kind === 'class-ref') markFamily(receiver.declaration)
        } else {
          const owner = gatedFieldOf(receiver, key)
          // A class field's own definition is construction wherever it is lowered.
          const definition = operation.kind === 'define-own-property' && owner !== null
          if (owner !== null && !definition && !ownConstruction(operation.receiver)) mark(owner, key)
        }
        writeInto(operation.receiver)
        escapeOperands(operation, [operation.receiver, operation.key])
        return
      }
      if (operation.kind === 'binding-write') {
        const field = fieldOfDeclaration.get(operation.declaration)
        if (field !== undefined && built === null) mark(field.owner, field.key)
        const origins = originsOf(operation.value)
        if (origins !== undefined) {
          const users = bindingBodies.get(operation.declaration)
          if (users !== undefined && users.size === 1) {
            const tracked = derivedBindings.get(operation.declaration) ?? new Set<string>()
            for (const origin of origins) {
              if (!tracked.has(origin)) {
                tracked.add(origin)
                grew = true
              }
            }
            derivedBindings.set(operation.declaration, tracked)
          } else if (!constructionOrigins.has(operation.value.value)) markEncoded(origins)
        }
        return
      }
      if (operation.kind === 'convert') {
        const origins = originsOf(operation.source)
        if (origins !== undefined) relay(operation.result.id, origins, constructionOrigins.has(operation.source.value))
        if (operation.source.representation.kind === 'class-ref' && operation.result.representation.kind === 'dynamic') {
          markFamily(operation.source.representation.declaration)
        }
        return
      }
      if (operation.kind === 'phi') {
        for (const edge of operation.incoming) {
          const origins = originsOf(edge.value)
          if (origins !== undefined) relay(operation.result.id, origins, false)
        }
        return
      }
      if (operation.kind === 'get-iterator' || operation.kind === 'iterator-next') {
        for (const operand of operandsOfIrOperation(operation)) {
          const origins = originsOf(operand)
          if (origins !== undefined && operation.result !== null && !primitive(operation.result.representation)) {
            relay(operation.result.id, origins, constructionOrigins.has(operand.value))
          }
        }
        return
      }
      if (operation.kind === 'call') {
        call(operation)
        return
      }
      // Reading a value to compute, compare, branch or test on it changes nothing.
      if (
        operation.kind === 'compute' ||
        operation.kind === 'test' ||
        operation.kind === 'branch' ||
        operation.kind === 'switch' ||
        operation.kind === 'has-property' ||
        operation.kind === 'own-property-keys' ||
        operation.kind === 'iterator-done' ||
        operation.kind === 'iterator-close' ||
        operation.kind === 'jump'
      ) {
        return
      }
      escapeOperands(operation, [])
    }

    // Every derived operand of `operation` other than `except` escapes.
    function escapeOperands(operation: IrOperation, except: readonly IrOperand[]): void {
      for (const operand of operandsOfIrOperation(operation)) {
        if (except.includes(operand)) continue
        const origins = originsOf(operand)
        if (origins !== undefined && !constructionOrigins.has(operand.value)) markEncoded(origins)
      }
    }

    function call(operation: CallOperation): void {
      const method = byResult.get(operation.callee.value)
      const name = method?.kind === 'get' ? constantText(method.key.value) : null
      const target = method?.kind === 'get' ? method.receiver : (operation.receiver ?? operation.thisArgument ?? null)
      const origins = target === null ? undefined : originsOf(target)
      if (target !== null && origins !== undefined) {
        const verdict = name === null ? 'writes' : readOnlyMethodVerdict(target.representation, name)
        if (verdict === 'writes') writeInto(target)
        else if (verdict === 'element' && operation.result !== null && !primitive(operation.result.representation)) {
          relay(operation.result.id, origins, constructionOrigins.has(target.value))
        } else if (verdict === 'callback' && !elementsPrimitive(target.representation)) writeInto(target)
        else if (
          verdict === 'fresh' &&
          operation.result !== null &&
          !primitive(operation.result.representation) &&
          !elementsPrimitive(target.representation)
        ) {
          // A fresh array or iterator still holds the SAME element objects
          // (`this.rows.slice()[0].on = true`, `for (const row of this.rows.values())`),
          // so a write into one of them is a write into what the field holds.
          relay(operation.result.id, origins, constructionOrigins.has(target.value))
        }
      }
      // An argument this call receives is out of the walk's sight.
      for (const argument of operation.arguments) {
        const argumentOrigins = originsOf(argument)
        if (argumentOrigins !== undefined && !constructionOrigins.has(argument.value)) markEncoded(argumentOrigins)
      }
      // An instance handed to code with no lowered body may be written by name there.
      const resolved = operation.target?.kind === 'direct' || operation.target?.kind === 'virtual' || operation.target?.kind === 'union-arm'
      if (!resolved) {
        for (const operand of [...operation.arguments, ...(operation.thisArgument ? [operation.thisArgument] : [])]) {
          if (operand.representation.kind === 'class-ref') markFamily(operand.representation.declaration)
        }
      }
    }
  }
}

const isFunctionOwner = (body: IrBody): body is IrBody & { readonly sourceOwner: FunctionId } => !body.sourceOwner.startsWith('region|')

export const primitive = (representation: Representation): boolean => {
  switch (representation.kind) {
    case 'scalar':
    case 'string':
    case 'symbol':
    case 'null':
    case 'undefined':
    case 'void':
      return true
    case 'optional':
      return primitive(representation.payload)
    default:
      return false
  }
}

export const elementsPrimitive = (representation: Representation): boolean =>
  representation.kind === 'array-object' ? primitive(representation.element) : false

// Array members that read their receiver and return a fresh value, an element, or run a callback over the elements.
// A fresh value may still share the receiver's elements (`slice`, `values()`): the caller relays the origin to it
// whenever the elements are objects.
const arrayFresh = new Set([
  'slice',
  'concat',
  'indexOf',
  'lastIndexOf',
  'includes',
  'join',
  'toString',
  'toLocaleString',
  'flat',
  'keys',
  'values',
  'entries',
  'toSorted',
  'toReversed',
  'toSpliced',
  'with',
  'length'
])
const arrayElement = new Set(['at'])
const arrayCallback = new Set([
  'map',
  'filter',
  'forEach',
  'find',
  'findIndex',
  'findLast',
  'findLastIndex',
  'some',
  'every',
  'reduce',
  'reduceRight',
  'flatMap'
])
const collectionFresh = new Set(['has', 'keys', 'values', 'entries', 'size'])
const collectionElement = new Set(['get'])
const collectionCallback = new Set(['forEach'])

/**
 * What calling `name` on a value of `representation` does to it: leaves it as it
 * was and returns a new value, which may share its elements (`fresh`), returns
 * an element of it (`element`), runs a callback over its elements (`callback`),
 * or anything else, which counts as a write.
 */
export const readOnlyMethodVerdict = (representation: Representation, name: string): 'fresh' | 'element' | 'callback' | 'writes' => {
  if (representation.kind === 'array-object') {
    if (arrayFresh.has(name)) return 'fresh'
    if (arrayElement.has(name)) return 'element'
    if (arrayCallback.has(name)) return 'callback'
    return 'writes'
  }
  if (representation.kind === 'keyed-collection') {
    if (collectionFresh.has(name)) return 'fresh'
    if (collectionElement.has(name)) return 'element'
    if (collectionCallback.has(name)) return 'callback'
    return 'writes'
  }
  return 'writes'
}
