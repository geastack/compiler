import ts from '#typescript'
import type { IntrinsicProtocolRequirement } from './deferred-intrinsic-protocols.js'
import type { ValueFlowIndex } from './flow/model.js'
import { intrinsicPrototypeKeyIsAbsent } from './intrinsic-prototype.js'

type PrototypeIntrinsic =
  'Object' | 'Array' | 'Map' | 'Set' | 'WeakMap' | 'WeakSet' | 'Error' | 'Function' | 'String' | 'Number' | 'Boolean' | 'BigInt' | 'Symbol'

interface SourcePrototype {
  readonly type: ts.Type
  readonly singleKeyRequirements: Map<string, IntrinsicProtocolRequirement | null>
  multipleKeyRequirements?: Map<string, IntrinsicProtocolRequirement | null>
}

const prototypeCaches = new WeakMap<
  ts.TypeChecker,
  {
    readonly byLocation: WeakMap<ts.Node, Map<PrototypeIntrinsic, SourcePrototype | null>>
    readonly absence: WeakMap<ts.Type, Map<string, boolean>>
  }
>()

/** Declaration absence and final mutation intactness are separate facts.
 * Only the actual standard prototype can supply this obligation.
 * @semanticCategory generic-primitive
 */
export const sourcePrototypeAbsenceOf = (
  checker: ts.TypeChecker,
  intrinsic: PrototypeIntrinsic,
  names: readonly string[],
  location: ts.Node
): IntrinsicProtocolRequirement | null => {
  let cache = prototypeCaches.get(checker)
  if (!cache) prototypeCaches.set(checker, (cache = { byLocation: new WeakMap(), absence: new WeakMap() }))
  let owners = cache.byLocation.get(location)
  if (!owners) cache.byLocation.set(location, (owners = new Map()))
  let source = owners.get(intrinsic)
  if (source === undefined) {
    source = null
    // Interface merges contribute to the member inventory below, but do not
    // replace the intrinsic value binding. The runtime project loads a String
    // augmentation from Node's ambient compatibility declarations.
    const owner = checker.resolveName(intrinsic, location, ts.SymbolFlags.Value, false)
    if (
      owner?.valueDeclaration?.getSourceFile().hasNoDefaultLib &&
      owner.declarations?.every((declaration) => ts.isInterfaceDeclaration(declaration) || declaration.getSourceFile().hasNoDefaultLib)
    ) {
      const prototype = checker.getTypeOfSymbolAtLocation(owner, location).getProperty('prototype')
      if (prototype?.declarations?.length && prototype.declarations.every((declaration) => declaration.getSourceFile().hasNoDefaultLib))
        source = { type: checker.getTypeOfSymbolAtLocation(prototype, location), singleKeyRequirements: new Map() }
    }
    owners.set(intrinsic, source)
  }
  if (source === null) return null
  const grouped = names.length !== 1
  const key = grouped ? JSON.stringify(names) : names[0]!
  const requirements = grouped ? (source.multipleKeyRequirements ??= new Map()) : source.singleKeyRequirements
  const previous = requirements.get(key)
  if (previous !== undefined) return previous
  const type = source.type
  let absence = cache.absence.get(type)
  if (!absence) cache.absence.set(type, (absence = new Map()))
  for (const key of names) {
    const signature = `${intrinsic}\0${key}`
    let absent = absence.get(signature)
    if (absent === undefined) {
      absent = intrinsicPrototypeKeyIsAbsent(checker, intrinsic, type, key)
      absence.set(signature, absent)
    }
    if (!absent) {
      requirements.set(key, null)
      return null
    }
  }
  // Cache declaration evidence. Each consumer still discharges mutations at its own location.
  const absentNames = [...names]
  const requirement = { intrinsic, prototypeKeys: { names: absentNames }, prototypeAbsentNames: absentNames, location }
  requirements.set(key, requirement)
  return requirement
}

export const sourceObjectPrototypeAbsenceOf = (
  checker: ts.TypeChecker,
  names: readonly string[],
  location: ts.Node
): IntrinsicProtocolRequirement | null => sourcePrototypeAbsenceOf(checker, 'Object', names, location)

const implicitObjectAbsences = new WeakMap<IntrinsicProtocolRequirement, IntrinsicProtocolRequirement>()
const implicitObjectObserverAbsences = new WeakMap<ValueFlowIndex, WeakMap<IntrinsicProtocolRequirement, IntrinsicProtocolRequirement>>()

/** Absence from the default prototype of a known ordinary object. */
export const sourceImplicitObjectPrototypeAbsenceOf = (
  checker: ts.TypeChecker,
  names: readonly string[],
  location: ts.Node,
  observerFlow?: ValueFlowIndex
): IntrinsicProtocolRequirement | null => {
  const explicit = sourceObjectPrototypeAbsenceOf(checker, names, location)
  if (explicit === null) return null
  let absences = observerFlow ? implicitObjectObserverAbsences.get(observerFlow) : implicitObjectAbsences
  if (!absences && observerFlow) implicitObjectObserverAbsences.set(observerFlow, (absences = new WeakMap()))
  const cache = absences ?? implicitObjectAbsences
  let implicit = cache.get(explicit)
  if (implicit === undefined) {
    implicit = {
      ...explicit,
      implicitObjectPrototype: true,
      ...(observerFlow && { implicitObjectPrototypeObserverFlow: observerFlow })
    }
    cache.set(explicit, implicit)
  }
  return implicit
}

export const sourceArrayPrototypeAbsenceOf = (
  checker: ts.TypeChecker,
  names: readonly string[],
  location: ts.Node
): IntrinsicProtocolRequirement | null => sourcePrototypeAbsenceOf(checker, 'Array', names, location)
