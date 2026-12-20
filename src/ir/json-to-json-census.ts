import type { ClassLayout } from '../projection/classes.js'
import type { Representation } from '../representation/model.js'
import { cppDateType } from '../representation/prototype-domains.js'
import type { IrValueId } from '../identity/ids.js'
import { allOperationsOf, type IrBody, type IrOperation } from './model.js'
import { operandsOfIrOperation } from './queries.js'

/**
 * Whether any object this program can build may answer `toJSON`, which
 * JSON.stringify asks of every object it reaches (ECMA-262
 * SerializeJSONProperty). A program for which this is false keeps the writer
 * that never asks, so it pays nothing for the question.
 *
 * A `toJSON` property comes from one of these places, and any of them answers
 * yes:
 *  - a key spelled `toJSON`: a class member, a record field or accessor, a
 *    constant key;
 *  - a key computed at run time from a string, which may spell it, written by
 *    `[[Set]]`, a define, `Reflect.set`, `Object.defineProperty` or
 *    `Object.fromEntries` (a copy such as a spread or `Object.assign` moves a
 *    key some earlier write made, with the value that write stored);
 *  - a Date, whose prototype has one, and a class built on Date;
 *  - a Proxy, whose `get` trap answers any key;
 *  - code made at run time (`Function`), which this census cannot see.
 *
 * `JSON.parse` may produce a `toJSON` key, but its value is never callable.
 *
 * A program that never reaches `JSON.stringify` keeps that writer too, so that
 * its output does not change with a question it never asks.
 */
export interface JsonToJsonCensusInput {
  readonly bodies: Iterable<IrBody>
  readonly classes: Iterable<ClassLayout>
  readonly dynamicFallback: boolean
  /** Carriers the plan holds beyond those the operations name, such as a record field's. */
  readonly representations?: Iterable<Representation>
}

const toJSON = 'toJSON'
const keyInstallers: ReadonlySet<string> = new Set(['defineProperty', 'fromEntries'])
// A sequence in the target or key slot may be a spread that shifts the real key to a later position.
const spreadable: ReadonlySet<Representation['kind']> = new Set(['array-object', 'dense-buffer', 'typed-array'])
// Carriers that never hold a function object. Anything not listed, `dynamic` above all, may.
const uncallable: ReadonlySet<Representation['kind']> = new Set([
  'scalar',
  'string',
  'symbol',
  'null',
  'undefined',
  'void',
  'record',
  'array-object',
  'dense-buffer',
  'typed-array'
])

const mayHoldCallable = (representation: Representation): boolean =>
  representation.kind === 'optional'
    ? mayHoldCallable(representation.payload)
    : representation.kind === 'tagged-union'
      ? representation.arms.some((arm) => mayHoldCallable(arm.value))
      : !uncallable.has(representation.kind)

const classMayAnswer = (layout: ClassLayout): boolean =>
  (layout.nativeBase !== null && String(layout.nativeBase).includes('Date')) ||
  [layout.fields, layout.methods, layout.accessors, layout.staticFields, layout.staticMethods, layout.staticAccessors].some((members) =>
    (members as readonly { readonly key: unknown }[]).some((member) => member.key === toJSON)
  )

/** Whether a carrier anywhere inside `value` is a Date, a Proxy, or a record with a `toJSON` accessor. */
const holdsAnswering = (value: unknown, seen: WeakSet<object>): boolean => {
  if (typeof value !== 'object' || value === null || seen.has(value)) return false
  seen.add(value)
  const record = value as { readonly kind?: unknown; readonly native?: unknown; readonly accessors?: unknown }
  if (record.kind === 'proxy-object' || (record.kind === 'native-record-ref' && record.native === cppDateType)) return true
  // An object literal's `get toJSON()` is a carrier accessor, not a key any operation writes.
  if (record.kind === 'record' && (record.accessors as readonly { readonly key: string }[]).some((accessor) => accessor.key === toJSON))
    return true
  for (const nested of Object.values(value)) if (holdsAnswering(nested, seen)) return true
  return false
}

const isJsonNamespace = (representation: Representation): boolean =>
  representation.kind === 'native-handle' && representation.protocol === 'JSON'

/**
 * Whether `operation` may reach `JSON.stringify`: any read of a `JSON` member
 * but `parse`, and `JSON` itself handed on as a value. A call's receiver is
 * the namespace its callee was read from, and that read is judged on its own.
 */
const operationMaySerialize = (operation: IrOperation, constantTexts: ReadonlyMap<IrValueId, string>): boolean => {
  if (operation.kind === 'get' && isJsonNamespace(operation.receiver.representation))
    return constantTexts.get(operation.key.value) !== 'parse'
  const operands = operation.kind === 'call' ? [operation.callee, ...operation.arguments] : operandsOfIrOperation(operation)
  return operands.some((operand) => isJsonNamespace(operand.representation))
}

interface BodyFacts {
  readonly constants: ReadonlyMap<IrValueId, IrOperation & { readonly kind: 'constant' }>
  readonly uses: ReadonlyMap<IrValueId, readonly IrOperation[]>
}

const bodyFactsOf = (operations: readonly IrOperation[]): BodyFacts => {
  const constants = new Map<IrValueId, IrOperation & { readonly kind: 'constant' }>()
  const uses = new Map<IrValueId, IrOperation[]>()
  for (const operation of operations) {
    if (operation.kind === 'constant') constants.set(operation.result.id, operation)
    for (const operand of operandsOfIrOperation(operation)) {
      const users = uses.get(operand.value)
      if (users) users.push(operation)
      else uses.set(operand.value, [operation])
    }
  }
  return { constants, uses }
}

const isConstantKey = (value: IrValueId, facts: BodyFacts): boolean => {
  const constant = facts.constants.get(value)
  return constant !== undefined && (constant.literal === 'number' || (constant.literal === 'string' && constant.text !== toJSON))
}

/**
 * Whether `Object.defineProperty` (or `Reflect.defineProperty`) read into
 * `installer` is only ever called directly with a constant key other than
 * `toJSON`. Any other use may hand the function a key built at run time.
 */
const definesOnlyConstantKeys = (installer: IrValueId | undefined, facts: BodyFacts): boolean =>
  installer === undefined ||
  (facts.uses.get(installer) ?? []).every(
    (use) =>
      use.kind === 'call' &&
      use.callee.value === installer &&
      use.receiver?.value !== installer &&
      use.thisArgument?.value !== installer &&
      use.arguments.every((argument) => argument.value !== installer) &&
      use.argumentsAreSpread !== true &&
      !use.arguments.slice(0, 2).some((argument) => spreadable.has(argument.representation.kind)) &&
      use.arguments[1] !== undefined &&
      isConstantKey(use.arguments[1].value, facts)
  )

/** Whether the constant `defineProperty` text at `key` is only ever the key of a read whose function defines constant keys. */
const namesOnlyConstantDefines = (key: IrValueId, facts: BodyFacts): boolean =>
  (facts.uses.get(key) ?? []).every(
    (use) => use.kind === 'get' && use.key.value === key && use.receiver.value !== key && definesOnlyConstantKeys(use.result?.id, facts)
  )

const operationMayAnswer = (operation: IrOperation, facts: BodyFacts): boolean => {
  switch (operation.kind) {
    case 'constant':
      if (operation.literal !== 'string') return false
      if (operation.text === 'defineProperty') return !namesOnlyConstantDefines(operation.result.id, facts)
      return operation.text === toJSON || keyInstallers.has(operation.text)
    case 'allocate-proxy':
      return true
    case 'allocate-record':
      return operation.fields.some((field) => field.key === toJSON)
    case 'spread-copy':
      return [operation.keys, operation.later, operation.overwritten].some((keys) => keys?.includes(toJSON) === true)
    case 'get':
      if (operation.hostMethod?.member === 'defineProperty') return !definesOnlyConstantKeys(operation.result?.id, facts)
      if (operation.hostMethod && keyInstallers.has(operation.hostMethod.member)) return true
      return operation.provenKeyTexts?.includes(toJSON) === true
    case 'set':
    case 'define-own-property': {
      // A proven key set is not used here: it trusts a cast, so `name as 'a' | 'b'` holding "toJSON" would pass.
      if (facts.constants.has(operation.key.value)) return false
      // SerializeJSONProperty calls toJSON only when it is callable, so a number, string or plain object stored under it changes nothing.
      if (!mayHoldCallable(operation.value.representation)) return false
      const kind = operation.key.representation.kind
      return kind !== 'scalar' && kind !== 'symbol'
    }
    case 'call':
      return operation.intrinsicReflection === 'set'
    default:
      return false
  }
}

export const jsonMayAskToJsonOf = (input: JsonToJsonCensusInput): boolean => {
  if (input.dynamicFallback) return true
  const bodies = [...input.bodies].map((body) => [...body.blocks.values()].flatMap(allOperationsOf))
  const serializes = bodies.some((operations) => {
    const constantTexts = new Map(
      operations.flatMap((operation) => (operation.kind === 'constant' ? [[operation.result.id, operation.text] as const] : []))
    )
    return operations.some((operation) => operationMaySerialize(operation, constantTexts))
  })
  if (!serializes) return false
  const seen = new WeakSet<object>()
  // A field's carrier is the plan's even where no operation stores into it.
  for (const layout of input.classes) if (classMayAnswer(layout) || holdsAnswering(layout.fields, seen)) return true
  for (const operations of bodies) {
    const facts = bodyFactsOf(operations)
    for (const operation of operations) {
      if (operationMayAnswer(operation, facts)) return true
      if (holdsAnswering(operation, seen)) return true
    }
  }
  for (const representation of input.representations ?? []) if (holdsAnswering(representation, seen)) return true
  return false
}
