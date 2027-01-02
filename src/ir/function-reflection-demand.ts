import { isNativeCallableCarrier } from '../representation/callable-object.js'
import type { RepresentationDeriver } from '../representation/derive.js'
import { representationKey, type Representation } from '../representation/model.js'
import type { ClassLayout } from '../projection/classes.js'
import { recordFieldsOfShape } from '../projection/fields.js'
import { hostTemplateMemberOf } from './host-template-conversions.js'
import { allOperationsOf, type IrBody, type IrOperation, type SetOperation } from './model.js'
import { resultOfIrOperation } from './queries.js'
import type { DeclarationId, IrValueId } from '../identity/ids.js'

export interface FunctionReflectionDemand {
  readonly facts: boolean
  readonly sources: boolean
}

const holdsCallable = (representation: Representation): boolean =>
  isNativeCallableCarrier(representation.kind) ||
  (representation.kind === 'optional' && holdsCallable(representation.payload)) ||
  (representation.kind === 'tagged-union' && representation.arms.some((arm) => holdsCallable(arm.value)))

const constructorCarriers: ReadonlySet<Representation['kind']> = new Set(['constructor-family', 'constructor-value-dispatch'])

export const isInspectedFunctionCarrier = (representation: Representation): boolean =>
  isNativeCallableCarrier(representation.kind) || constructorCarriers.has(representation.kind)

export interface InspectedLayouts {
  readonly classes: ReadonlyMap<DeclarationId, ClassLayout>
  readonly deriver: RepresentationDeriver
}

/** The carriers of every argument a program hands to `console`, whose inspection walks each one. */
export const consoleArgumentsOf = (bodies: Iterable<IrBody>): readonly Representation[] => {
  const inspected: Representation[] = []
  for (const body of bodies) {
    const operations = [...body.blocks.values()].flatMap(allOperationsOf)
    const definitions = new Map<IrValueId, IrOperation>()
    for (const operation of operations) {
      const result = resultOfIrOperation(operation)
      if (result) definitions.set(result.id, operation)
    }
    for (const operation of operations)
      if (operation.kind === 'call' && hostTemplateMemberOf(operation, (value) => definitions.get(value) ?? null)?.protocol === 'Console')
        inspected.push(...operation.arguments.map((argument) => argument.representation))
  }
  return inspected
}

const reachesFunction = (roots: readonly Representation[], { classes, deriver }: InspectedLayouts): boolean => {
  const seen = new Set<string>()
  const reaches = (representation: Representation): boolean => {
    if (isInspectedFunctionCarrier(representation)) return true
    const key = representationKey(representation)
    if (seen.has(key)) return false
    seen.add(key)
    switch (representation.kind) {
      case 'optional':
        return reaches(representation.payload)
      case 'borrowed-ref':
        return reaches(representation.referent)
      case 'tagged-union':
        return representation.arms.some((arm) => reaches(arm.value))
      case 'array-object':
        return reaches(representation.element)
      case 'dictionary':
        return reaches(representation.value)
      case 'keyed-collection':
        return reaches(representation.key) || (representation.value !== null && reaches(representation.value))
      case 'record':
      case 'record-with-index':
        return representation.fields.some((field) => reaches(field.value))
      case 'native-record-ref':
        return (recordFieldsOfShape(deriver, representation.shapeId) ?? []).some((field) => reaches(field.value))
      case 'class-ref':
        for (let current: DeclarationId | null = representation.declaration; current !== null; current = classes.get(current)?.base ?? null)
          if (classes.get(current)?.fields.some((field) => field.representation !== null && reaches(field.representation))) return true
        return false
      default:
        return false
    }
  }
  return roots.some(reaches)
}

const reflectiveObjectMembers: ReadonlySet<string> = new Set([
  'getOwnPropertyDescriptor',
  'getOwnPropertyNames',
  'hasOwn',
  'defineProperty',
  'keys',
  'entries',
  'values'
])

/**
 * Minted Function objects need their observable facts before entering an unknown value boundary.
 * Certified conversions inside calls and native logical receiver entries are boundaries too;
 * neither necessarily introduces a standalone Convert operation.
 *
 * `hostTakesOperand` answers for a store to a named host property whose setter
 * is given the value in its own carrier. Such a store cites a conversion to the
 * property's declared type, but that value is never made: `worker.onmessage =
 * handler` hands the host the native callable. Counting it kept the source text
 * of every function in a program that has one worker, 64 KB in one app.
 */
export const functionReflectionDemandOf = (
  bodies: Iterable<IrBody>,
  hostTakesOperand: (store: SetOperation, key: string) => boolean = () => false,
  inspectedLayouts?: InspectedLayouts
): FunctionReflectionDemand => {
  if (inspectedLayouts && reachesFunction(consoleArgumentsOf(bodies), inspectedLayouts)) return { facts: true, sources: true }
  let facts = false
  const boxed = new Map<string, Representation>()
  const noteBoxed = (source: Representation, target: Representation): void => {
    if (!facts && target.kind === 'dynamic') boxed.set(representationKey(source), source)
  }
  for (const body of bodies) {
    const operations = [...body.blocks.values()].flatMap(allOperationsOf)
    const keys = new Map(
      operations.flatMap((operation) =>
        operation.kind === 'constant' && operation.literal === 'string' ? [[operation.result.id, operation.text] as const] : []
      )
    )
    const reflectors = new Set<IrValueId>()
    for (const operation of operations) {
      if ((operation.kind === 'set' || operation.kind === 'call') && operation.nativeCallableDataWrite !== undefined)
        return { facts: true, sources: true }
      if (operation.kind === 'set') {
        const key = keys.get(operation.key.value)
        if (key !== undefined && hostTakesOperand(operation, key)) continue
      }
      if (
        operation.conversionRecipes?.some((recipe) => holdsCallable(recipe.source) && recipe.target.kind === 'dynamic') ||
        (operation.kind === 'convert' &&
          holdsCallable(operation.source.representation) &&
          operation.result.representation.kind === 'dynamic')
      )
        return { facts: true, sources: true }
      for (const recipe of operation.conversionRecipes ?? []) noteBoxed(recipe.source, recipe.target)
      if (operation.kind === 'convert') noteBoxed(operation.source.representation, operation.result.representation)
      if (operation.kind === 'call') {
        const logical = operation.thisArgument ?? operation.receiver
        if (logical && holdsCallable(logical.representation)) return { facts: true, sources: true }
      }
      if (operation.kind === 'bind-callable' && operation.thisArgument && holdsCallable(operation.thisArgument.representation))
        return { facts: true, sources: true }
      if (
        operation.kind === 'compute' &&
        operation.form !== 'typeof' &&
        operation.operator !== '===' &&
        operation.operator !== '!==' &&
        // Abstract equality against null or undefined tests only absence.
        // Other loose comparisons can coerce a function and observe its source.
        !(
          (operation.operator === '==' || operation.operator === '!=') &&
          operation.operands.some(({ representation }) => representation.kind === 'null' || representation.kind === 'undefined')
        ) &&
        operation.operands.some((operand) => holdsCallable(operand.representation))
      )
        return { facts: true, sources: true }
      if (operation.kind === 'get') {
        if (holdsCallable(operation.receiver.representation)) {
          const key = keys.get(operation.key.value)
          if (key === 'name' || key === 'length') facts = true
          else if (key === undefined || key === 'toString') return { facts: true, sources: true }
        }
        const receiver = operation.receiver.representation
        const member =
          operation.hostMethod?.protocol === 'ObjectConstructor'
            ? operation.hostMethod.member
            : receiver.kind === 'native-handle' && (receiver.native ?? receiver.protocol) === 'ObjectConstructor'
              ? keys.get(operation.key.value)
              : undefined
        if (member !== undefined && reflectiveObjectMembers.has(member)) reflectors.add(operation.result.id)
      }
      if (
        operation.kind === 'call' &&
        reflectors.has(operation.callee.value) &&
        operation.arguments.some((argument) => holdsCallable(argument.representation))
      )
        return { facts: true, sources: true }
    }
  }
  return { facts: facts || (inspectedLayouts !== undefined && reachesFunction([...boxed.values()], inspectedLayouts)), sources: false }
}
