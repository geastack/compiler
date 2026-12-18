import type { DeclarationId, FunctionId } from '../../identity/ids.js'
import { representationKey, type AbiParameter, type CallableAbi, type Representation } from '../../representation/model.js'
import type { ClassLayout } from '../../projection/classes.js'
import { nativeClassReferenceTransportMatches } from '../../conversion/native-class-reference.js'
import { isNativeCallableCarrier } from '../../representation/callable-object.js'
import { prototypeSetterValue, virtualConversionOwnerOf, type ProgramConversionRole } from '../../ir/program-conversions.js'
import {
  extendsClass,
  virtualDispatchKey,
  classAbstractMemberMissesAt,
  virtualMethodFamiliesOf,
  type VirtualDispatchVerdict,
  type VirtualFamilyRefusal,
  type VirtualFamilyVerdict,
  type VirtualMemberRole,
  type VirtualMethodFamily,
  type VirtualMethodImplementor
} from '../../projection/dispatch.js'
export {
  extendsClass,
  virtualDispatchKey,
  classAbstractMemberMissesAt,
  virtualMethodFamiliesOf,
  type VirtualDispatchVerdict,
  type VirtualFamilyRefusal,
  type VirtualFamilyVerdict,
  type VirtualMemberRole,
  type VirtualMethodFamily,
  type VirtualMethodImplementor
}
import { cppFormalName } from './emit-context.js'
import { nativeFieldPolicyType, switchedByKeyLength, wellKnownSymbolEnumNameOf } from './records.js'
import {
  cppAbiParameterType,
  cppBodyName,
  cppCallableDeclarationTagName,
  cppClassName,
  cppRecordFieldKeyIsSymbol,
  cppRecordFieldName,
  cppResultTypeOf,
  cppStringLiteral,
  cppTypeOf,
  cppUndefinedIn
} from './types.js'
import { programConversionText, dynamicCarrierBoxText, type ConversionSite } from './emit-narrowing.js'
import { cppShadowDefinedFlagName, shadowDefinedFlagKey } from './class-layout.js'

/**
 * Dispatch for a method the program overrides.
 *
 * `class-layout.ts` resolves a member by walking UP from the receiver's class,
 * which is the language's lookup only when the receiver's class is known
 * exactly. It is not what a CALL does: a receiver annotated as a base holds
 * whatever was constructed, and the language runs that object's implementation.
 * Binding the body the upward walk found is therefore right only while nothing
 * below redeclares the key -- and when something does, the emitted program runs
 * the base's body for every instance of a subclass, compiles, links, and is
 * silently wrong. The worked case: a scene-graph base class's `collectSelf` is
 * empty and its `Mesh`/`Light` subclasses override it, so a scene walk
 * collected zero meshes and painted a cleared frame with no diagnostic anywhere.
 *
 * The mechanism here is C++'s own. The emitted structs already model the
 * language's inheritance as C++ inheritance (`records.ts`), single and with the
 * base subobject at offset zero -- which `gea::Ref`'s converting constructor
 * asserts -- so a virtual member on the root struct dispatches exactly as the
 * language specifies, at the cost of one vtable pointer per object. Nothing
 * else in the emission has to change shape: the member forwards to the same
 * free-function body the direct bind used to name.
 */

// `VirtualMemberRole`, `VirtualMethodFamily`, `VirtualMethodImplementor`,
// `extendsClass`, `virtualMethodFamiliesOf`, `virtualDispatchKey` and the
// dispatchability VERDICT (`VirtualDispatchVerdict`, `VirtualFamilyVerdict`,
// `VirtualFamilyRefusal`, `virtualDispatchVerdictOf` -- imported where used
// below, not re-exported by name since nothing outside this file and
// `translation-unit.ts` calls it directly) all moved to `projection/
// dispatch.ts`: they are pure functions of `ClassLayout` plus the published
// `IrBody.facts` capture answer, no C++ text among them, and re-exported here
// so nothing consuming them by this module's old name has to change.
//
// What is left here is the one thing that IS a C++ spelling: turning a
// verdict this file no longer decides into struct members and out-of-line
// definitions -- `virtualMethodEmission` below -- and the parameter/receiver/
// result conversion TEXT an adapter body needs, which `virtualDispatchVerdictOf`
// already proved exists (`virtualMethodAdapterOf`'s job is therefore now to
// SPELL those conversions, not to decide whether they exist).

export interface VirtualMethodRefusal {
  readonly key: string
  readonly owner: DeclarationId
  readonly reason: string
}

/**
 * The C++ member one family dispatches through.
 *
 * Prefixed rather than named after the key alone: a class may declare a FIELD
 * and a method whose names would otherwise collide inside one struct, and the
 * field's spelling is already `cppRecordFieldName`'s.
 */
export const cppVirtualMemberName = (key: string, role: VirtualMemberRole = 'call', copy?: string): string =>
  `${role === 'set' ? 'gea_vset_' : role === 'get' ? 'gea_vget_' : 'gea_vcall_'}${cppRecordFieldName(key)}${copy === undefined ? '' : `_c${copyTagOf(copy)}`}`

/**
 * A short, stable spelling of a generic-method copy's convention for its
 * member name (`projection/dispatch.ts`'s `virtualCopyFamiliesOf`): FNV-1a over
 * the receiverless ABI key, so the family and every call site derive the same
 * name from the convention alone.
 */
const copyTagOf = (copy: string): string => {
  let hash = 0x811c9dc5
  for (let index = 0; index < copy.length; index++) {
    hash ^= copy.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash.toString(16).padStart(8, '0')
}

/** The parameter list a family's member takes: the body's ABI minus the receiver, which becomes `this`. */
const memberFormalsOf = (abi: CallableAbi): readonly string[] =>
  abi.parameters.map((parameter: AbiParameter, ordinal: number) => `${cppAbiParameterType(parameter)} ${cppFormalName(ordinal)}`)

/**
 * The receiver/parameter/result conversion TEXT for a class-ref pair.
 *
 * `projection/dispatch.ts`'s `virtualDispatchVerdictOf` already proved this
 * pair is one of the two shapes below (same-or-ancestor, or a runtime-checked
 * descendant) before this file is ever asked to spell it -- see that module's
 * `classRefConvertible`, the identical structural test with no text attached.
 * A `null` return here on a pair the verdict approved is therefore this
 * file's own bug, not a program defect, and `virtualMethodAdapterOf` treats it
 * as exactly that (a thrown internal error, never a refusal).
 */
const classRefConversionText = (
  classes: ReadonlyMap<DeclarationId, ClassLayout>,
  source: Extract<Representation, { kind: 'class-ref' }>,
  target: Extract<Representation, { kind: 'class-ref' }>,
  text: string
): string | null => {
  if (source.ownership !== 'shared-refcount' || target.ownership !== 'shared-refcount') return null
  if (source.declaration === target.declaration || extendsClass(classes, source.declaration, target.declaration)) {
    return `${cppTypeOf(target)}(${text})`
  }
  if (!extendsClass(classes, target.declaration, source.declaration)) return null
  const possible = [...classes.keys()]
    .filter((declaration) => declaration === target.declaration || extendsClass(classes, declaration, target.declaration))
    .sort((left, right) => String(left).localeCompare(String(right)))
  if (possible.length === 0) return null
  const test = `gea::host::hasNativeClassLayoutRef<${possible.map(cppClassName).join(', ')}>(${text})`
  const failure =
    `std::fprintf(stderr, "gea: virtual dispatch argument is not an instance of ${String(target.declaration)}\\n"); ` + 'std::abort();'
  return `[&]() -> ${cppTypeOf(target)} { if (!${test}) { ${failure} } return gea::host::downcastClassRef<${cppClassName(target.declaration)}>(${text}); }()`
}

const virtualValueConversionText = (
  site: ConversionSite,
  classes: ReadonlyMap<DeclarationId, ClassLayout>,
  role: ProgramConversionRole,
  owner: string,
  slot: string,
  source: Representation,
  target: Representation,
  text: string
): string | null => {
  if (source.kind === 'class-ref' && target.kind === 'class-ref') return classRefConversionText(classes, source, target, text)
  return programConversionText(site, role, owner, slot, source, target, text)
}

interface VirtualMethodAdapter {
  readonly result: string
}

/**
 * One implementor's out-of-line body, as an expression the family's member
 * forwards to.
 *
 * Every conversion here was already PROVED to exist by `virtualDispatchVerdictOf`
 * -- this function only has to spell it. A `null`/`undefined` from a text
 * builder that the verdict already cleared is therefore an internal
 * consistency error (this file drifting from `projection/dispatch.ts`'s own
 * predicate), reported as a thrown `Error` rather than folded into
 * `VirtualMethodEmission.refused`: refusing here would silently drop a
 * program the verdict certified as dispatchable, which is worse than crashing
 * loudly on a compiler bug.
 */
const virtualMethodAdapterOf = (
  site: ConversionSite,
  classes: ReadonlyMap<DeclarationId, ClassLayout>,
  family: VirtualMethodFamily,
  implementor: VirtualMethodImplementor,
  rootAbi: CallableAbi,
  actualAbi: CallableAbi
): VirtualMethodAdapter => {
  // Every `?? drift(...)` below leans on `drift`'s `never` return type to
  // both throw AND narrow the left-hand side to its non-null variant, rather
  // than on an `if`-then-throw's control-flow narrowing -- the same value,
  // asked the more robust of the two ways this file's own architecture
  // rules already prefer over a non-null assertion.
  const drift = (what: string): never =>
    throwVirtualAdapterDrift(family, implementor, `the dispatch verdict proved ${what} converts, but this file could not spell it`)
  const receiverAbi = actualAbi.receiver ?? drift('a receiver')
  const instanceValue = classes.get(implementor.declaration)?.instance ?? null
  const instance = instanceValue !== null && instanceValue.kind === 'class-ref' ? instanceValue : drift('a class-ref instance carrier')
  const owner = virtualConversionOwnerOf(family, implementor.declaration)
  const receiverText =
    virtualValueConversionText(
      site,
      classes,
      'virtual-receiver',
      owner,
      '',
      instance,
      receiverAbi,
      `gea::Ref<${cppClassName(implementor.declaration)}>::adopt(this, true)`
    ) ?? drift('a receiver')
  const actuals: string[] = [receiverText]
  for (const [position, parameter] of actualAbi.parameters.entries()) {
    const source = rootAbi.parameters[position]
    if (source !== undefined) {
      actuals.push(
        virtualValueConversionText(
          site,
          classes,
          'virtual-parameter',
          owner,
          String(position),
          source.value,
          parameter.value,
          cppFormalName(position)
        ) ?? drift(`parameter ${position}`)
      )
      continue
    }
    if (actualAbi.restFrom === position && parameter.value.kind === 'array-object') {
      actuals.push(`gea::makeRef<gea::ArrayObject<${cppTypeOf(parameter.value.element)}>>()`)
      continue
    }
    actuals.push(cppUndefinedIn(parameter.value) ?? drift(`an undefined default for parameter ${position}`))
  }
  const invocation = `${cppBodyName(implementor.callable)}(${actuals.join(', ')})`
  const result =
    virtualValueConversionText(site, classes, 'virtual-result', owner, '', actualAbi.result, rootAbi.result, invocation) ??
    drift('the result')
  return { result }
}

const throwVirtualFieldDrift = (declaration: DeclarationId, key: string): never => {
  throw new Error(`virtual field implementation ${declaration}.${key}: the dispatch verdict proved a conversion the emitter found none for`)
}

const throwVirtualAdapterDrift = (family: VirtualMethodFamily, implementor: VirtualMethodImplementor, reason: string): never => {
  throw new Error(`virtual method adapter for ${implementor.declaration}.${family.key}: ${reason}`)
}

export interface VirtualMethodEmission {
  /** Member declarations to place inside each struct, by struct name. */
  readonly membersByStruct: ReadonlyMap<string, readonly string[]>
  /** Out-of-line definitions, emitted after every body has been declared. */
  readonly definitions: readonly string[]
  /** Families that cannot be dispatched, so the call sites refuse rather than bind one body. */
  readonly refused: readonly VirtualMethodRefusal[]
  /** Every `class key` a call site may dispatch, with the root member ABI it must call. */
  readonly dispatched: ReadonlyMap<string, CallableAbi>
  /** The fields (`shadowDefinedFlagKey`) whose members fall back to an inherited implementation until defined. */
  readonly shadowDefinedFlags: ReadonlySet<string>
}

/**
 * The class above `declaration` whose own implementation of the family's key
 * an instance answers with before `declaration`'s field is defined, or `null`
 * when only an abstract declaration is above it.
 */
const inheritedImplementationOf = (
  classes: ReadonlyMap<DeclarationId, ClassLayout>,
  family: VirtualMethodFamily,
  declaration: DeclarationId
): DeclarationId | null => {
  const implemented = new Set<DeclarationId>([
    ...family.implementors.map((implementor) => implementor.declaration),
    ...(family.fieldImplementors ?? []).map((implementor) => implementor.declaration)
  ])
  const walked = new Set<DeclarationId>()
  for (
    let current: DeclarationId | null = classes.get(declaration)?.base ?? null;
    current !== null && !walked.has(current);
    current = classes.get(current)?.base ?? null
  ) {
    walked.add(current)
    if (implemented.has(current)) return current
  }
  return null
}

/**
 * The struct members and out-of-line definitions for every family
 * `verdict` already proved dispatchable.
 *
 * This function used to decide dispatchability itself (an ABI-compatibility
 * walk plus a capture-environment refusal, both duplicated between here and
 * whatever asked the same question before a call site was allowed to bind a
 * body directly). That verdict is `projection/dispatch.ts`'s
 * `virtualDispatchVerdictOf` now, computed once by `translation-unit.ts` from
 * the published `IrBody.facts` and threaded in as `verdict` -- this file
 * reads the fact and renders it, rather than re-deriving it from a whole-unit
 * capture index at render time the way `targets/cpp/captures.ts`'s
 * `buildCaptureIndex` used to require.
 */
export const virtualMethodEmission = (
  site: ConversionSite,
  classes: ReadonlyMap<DeclarationId, ClassLayout>,
  abiOf: (callable: FunctionId) => CallableAbi | null,
  verdict: VirtualDispatchVerdict,
  reparentTargets: ReadonlyMap<DeclarationId, ReadonlySet<DeclarationId>> = new Map<DeclarationId, ReadonlySet<DeclarationId>>()
): VirtualMethodEmission => {
  const membersByStruct = new Map<string, string[]>()
  const definitions: string[] = []
  const reparented = reparentedAllocationsOf(reparentTargets)
  const shadowDefinedFlags = new Set<string>()

  for (const { family, rootAbi } of verdict.families) {
    const adapters = new Map<DeclarationId, VirtualMethodAdapter>()
    for (const implementor of family.implementors) {
      const actualAbi =
        abiOf(implementor.callable) ??
        throwVirtualAdapterDrift(family, implementor, 'the dispatch verdict proved a callable convention exists, but this file found none')
      adapters.set(implementor.declaration, virtualMethodAdapterOf(site, classes, family, implementor, rootAbi, actualAbi))
    }

    const formals = memberFormalsOf(rootAbi).join(', ')
    const result = cppResultTypeOf(rootAbi.result)
    if (family.abstractRoot) {
      // Declared on the root and DEFINED, rather than pure virtual: nothing in
      // the program can construct an abstract class, but `gea::Ref`'s
      // operations table and every downcast name the root type, and an
      // abstract C++ type is a different type for all of them. TypeScript
      // already proves every concrete subclass overrides this, so the
      // definition is unreachable and says so instead of returning a value it
      // would have to invent.
      // A method, though, can be reached: an abstract constructor runs at run
      // time, and an observer holding an instance can recover it from the
      // prototype chain (`class-allocation-domain.ts`). Such an instance has
      // no own or inherited member under the key, so the call is JavaScript's
      // call of `undefined`. A root that does have a body, only not at this
      // convention copy, is no such miss and stays unreachable.
      const failure =
        family.role === 'call' && classAbstractMemberMissesAt(classes, family.root, family.key)
          ? `gea::host::throwRuntimeError("TypeError", "${family.key} is not a function");`
          : `std::fprintf(stderr, "gea: abstract method ${String(family.root)}.${family.key} has no implementation\\n"); std::abort();`
      membersByStruct.set(cppClassName(family.root), [
        ...(membersByStruct.get(cppClassName(family.root)) ?? []),
        `  virtual ${result} ${cppVirtualMemberName(family.key, family.role, family.copy)}(${formals});`
      ])
      definitions.push(
        `${result} ${cppClassName(family.root)}::${cppVirtualMemberName(family.key, family.role, family.copy)}(${formals}) { ${failure} }`
      )
    }
    for (const implementor of family.implementors) {
      const structName = cppClassName(implementor.declaration)
      const isRoot = implementor.declaration === family.root && !family.abstractRoot
      const members = membersByStruct.get(structName) ?? []
      members.push(
        `  ${isRoot ? 'virtual ' : ''}${result} ${cppVirtualMemberName(family.key, family.role, family.copy)}(${formals})${isRoot ? '' : ' override'};`
      )
      membersByStruct.set(structName, members)
      const adapter = adapters.get(implementor.declaration)
      if (adapter === undefined) throw new Error(`virtual method adapter for ${implementor.declaration}.${family.key} was not retained`)
      const prefix = reparentPrefixOf(classes, family, implementor.declaration, reparented, rootAbi.parameters.length)
      definitions.push(
        `${result} ${structName}::${cppVirtualMemberName(family.key, family.role, family.copy)}(${formals}) { ${prefix}${result === 'void' ? '' : 'return '}${adapter.result}; }`
      )
    }
    // A derived class whose own data field implements the accessor or the
    // method: the override reads, writes or calls that field, which is what
    // the property is on such an instance (`VirtualMethodFamily.fieldImplementors`).
    // The field is an own property only once its initializer has run -- a base
    // constructor reaching the key earlier finds the inherited implementation
    // -- so where one exists the override answers with it until then.
    for (const { declaration, field } of family.fieldImplementors ?? []) {
      const structName = cppClassName(declaration)
      const stored = field.representation
      if (stored === null) throw new Error(`virtual field implementation ${declaration}.${family.key} has no carrier`)
      const member = cppVirtualMemberName(family.key, family.role, family.copy)
      const slot = `this->${cppRecordFieldName(family.key)}`
      const owner = virtualConversionOwnerOf(family, declaration)
      const base = classes.get(declaration)?.base ?? null
      const inherited = base === null ? null : inheritedImplementationOf(classes, family, declaration)
      const flag = cppShadowDefinedFlagName(family.key)
      const formalNames = rootAbi.parameters.map((_, position) => cppFormalName(position))
      const fallback =
        inherited === null || base === null
          ? ''
          : `if (!this->${flag}) return ${cppClassName(base)}::${member}(${formalNames.join(', ')}); `
      if (inherited !== null && !shadowDefinedFlags.has(shadowDefinedFlagKey(declaration, family.key))) {
        shadowDefinedFlags.add(shadowDefinedFlagKey(declaration, family.key))
        membersByStruct.set(structName, [...(membersByStruct.get(structName) ?? []), `  bool ${flag} = false;`])
      }
      const written = rootAbi.parameters[0]?.value
      const body =
        family.role === 'call'
          ? `${fallback}${fieldCallText(site, classes, family, declaration, owner, stored, rootAbi, slot, result)}`
          : family.role === 'get'
            ? `${fallback}return ${virtualValueConversionText(site, classes, 'virtual-field', owner, '', stored, rootAbi.result, slot) ?? throwVirtualFieldDrift(declaration, family.key)};`
            : `${fallback}${slot} = ${(written && virtualValueConversionText(site, classes, 'virtual-field', owner, '', written, stored, cppFormalName(0))) ?? throwVirtualFieldDrift(declaration, family.key)};` +
              (result === 'void' ? '' : ` return ${cppUndefinedIn(rootAbi.result) ?? throwVirtualFieldDrift(declaration, family.key)};`)
      membersByStruct.set(structName, [...(membersByStruct.get(structName) ?? []), `  ${result} ${member}(${formals}) override;`])
      definitions.push(`${result} ${structName}::${member}(${formals}) { ${body} }`)
    }
    // A getter-only redeclaration: OrdinarySet (10.1.9.2) finds this class's
    // accessor, its [[Set]] is undefined, and the assignment fails. Every site
    // that reaches this member is strict (`emit-properties.ts` refuses a sloppy
    // one), where PutValue turns that failure into a TypeError.
    for (const declaration of family.setterHiddenIn ?? []) {
      const structName = cppClassName(declaration)
      const member = cppVirtualMemberName(family.key, family.role, family.copy)
      const prefix = reparentPrefixOf(classes, family, declaration, reparented, rootAbi.parameters.length)
      const failure = `gea::host::throwRuntimeError("TypeError", ${cppStringLiteral(`Cannot set property ${family.key}, which has only a getter`)});`
      membersByStruct.set(structName, [...(membersByStruct.get(structName) ?? []), `  ${result} ${member}(${formals}) override;`])
      definitions.push(`${result} ${structName}::${member}(${formals}) { ${prefix}${failure} }`)
    }
  }

  return {
    membersByStruct,
    definitions,
    refused: verdict.refused.map((refusal: VirtualFamilyRefusal) => ({ key: refusal.key, owner: refusal.owner, reason: refusal.reason })),
    dispatched: new Map([...verdict.dispatched].map(([key, entry]) => [key, entry.rootAbi])),
    shadowDefinedFlags
  }
}

/**
 * A method family's member body on a class whose own field holds the method's
 * replacement: call what the field holds. The verdict admitted only a
 * receiverless `function-value-dispatch` whose parameters and result convert
 * (`virtualDispatchVerdictOf`); an empty slot -- an abstract method's field
 * read before its initializer -- raises the TypeError calling `undefined` does.
 */
const fieldCallText = (
  site: ConversionSite,
  classes: ReadonlyMap<DeclarationId, ClassLayout>,
  family: VirtualMethodFamily,
  declaration: DeclarationId,
  owner: string,
  stored: Representation,
  rootAbi: CallableAbi,
  slot: string,
  result: string
): string => {
  if (stored.kind !== 'function-value-dispatch') return throwVirtualFieldDrift(declaration, family.key)
  const fieldAbi = stored.abi
  const actuals = fieldAbi.parameters.map((parameter, position) => {
    const source = rootAbi.parameters[position]
    if (source === undefined) return cppUndefinedIn(parameter.value) ?? throwVirtualFieldDrift(declaration, family.key)
    return (
      virtualValueConversionText(
        site,
        classes,
        'virtual-field',
        owner,
        `parameter:${position}`,
        source.value,
        parameter.value,
        cppFormalName(position)
      ) ?? throwVirtualFieldDrift(declaration, family.key)
    )
  })
  // `object.key(...)` passes the object as `this` whatever the field holds --
  // an arrow ignores it, but a function the field was assigned (a borrowed
  // prototype method) reads it, as the direct call through the field does.
  // Built only for such a target (`callWithLazyReceiver`): building it per
  // call -- a retain and two releases -- cost every arrow field a receiver it
  // never reads.
  const self = `gea::Ref<${cppClassName(declaration)}>(gea::Ref<${cppClassName(declaration)}>::adopt(this, true))`
  const receiver = `[this]() -> gea::NativeCallReceiver { return gea::NativeCallReceiver::object(${self}); }`
  const invocation = `${slot}.callWithLazyReceiver(${[receiver, ...actuals].join(', ')})`
  const converted =
    virtualValueConversionText(site, classes, 'virtual-field', owner, 'result', fieldAbi.result, rootAbi.result, invocation) ??
    throwVirtualFieldDrift(declaration, family.key)
  return result === 'void' ? `${converted};` : `return ${converted};`
}

/**
 * Which classes an instance ALLOCATED as each class may be re-classed onto,
 * closed over chains: an instance re-classed S -> M and then M -> M2 still
 * carries S's vtable, so S's members must know M2 as well.
 */
const reparentedAllocationsOf = (
  targets: ReadonlyMap<DeclarationId, ReadonlySet<DeclarationId>>
): ReadonlyMap<DeclarationId, ReadonlySet<DeclarationId>> => {
  const allocations = new Map<DeclarationId, Set<DeclarationId>>()
  for (const [target, sources] of targets) allocations.set(target, new Set(sources))
  let changed = true
  while (changed) {
    changed = false
    for (const [target, sources] of allocations) {
      for (const source of [...sources]) {
        for (const inherited of allocations.get(source) ?? []) {
          if (inherited === target || sources.has(inherited)) continue
          sources.add(inherited)
          changed = true
        }
      }
    }
  }
  const byAllocation = new Map<DeclarationId, Set<DeclarationId>>()
  for (const [target, sources] of allocations) {
    for (const source of sources) byAllocation.set(source, (byAllocation.get(source) ?? new Set()).add(target))
  }
  return byAllocation
}

/** The class whose body a `key` call on an exact `declaration` instance runs: the nearest along its chain that implements it. */
const implementorFor = (
  classes: ReadonlyMap<DeclarationId, ClassLayout>,
  family: VirtualMethodFamily,
  declaration: DeclarationId
): DeclarationId | null => {
  const implementors = new Set([...family.implementors.map((implementor) => implementor.declaration), ...(family.setterHiddenIn ?? [])])
  const walked = new Set<DeclarationId>()
  for (
    let current: DeclarationId | null = declaration;
    current !== null && !walked.has(current);
    current = classes.get(current)?.base ?? null
  ) {
    walked.add(current)
    if (implementors.has(current)) return current
  }
  return null
}

/**
 * The re-class test a virtual member's definition runs first, when an
 * instance whose vtable leads here may have been re-classed
 * (`gea::reparentInstance`) onto a class that answers this key with a
 * different body.
 *
 * A re-classed object keeps the vtable of the class it was allocated as --
 * C++ gives no way to change it -- while its ref header now names the new
 * class. So the definition every such vtable resolves to asks the header, and
 * forwards to the new class's own definition by a QUALIFIED (non-virtual)
 * call. The static downcast is sound only because the target adds no storage,
 * which `ir/instance-reparenting.ts` proves and `gea::reparentInstance`
 * re-asserts: the object is laid out exactly as the target is.
 *
 * Only definitions some allocated class's vtable reaches for a proven
 * re-parent get a test; every other class pays nothing.
 */
const reparentPrefixOf = (
  classes: ReadonlyMap<DeclarationId, ClassLayout>,
  family: VirtualMethodFamily,
  definer: DeclarationId,
  reparented: ReadonlyMap<DeclarationId, ReadonlySet<DeclarationId>>,
  arity: number
): string => {
  const forwards: string[] = []
  const seenTargets = new Set<DeclarationId>()
  const actuals = Array.from({ length: arity }, (_, ordinal) => `std::move(${cppFormalName(ordinal)})`).join(', ')
  for (const [allocated, targets] of [...reparented].sort(([left], [right]) => (left < right ? -1 : 1))) {
    if (implementorFor(classes, family, allocated) !== definer) continue
    for (const target of [...targets].sort()) {
      if (seenTargets.has(target)) continue
      const answering = implementorFor(classes, family, target)
      if (answering === null || answering === definer) continue
      seenTargets.add(target)
      forwards.push(
        `if (gea::detail::refHeaderOf(static_cast<void*>(this))->operations == &gea::detail::RefOperationsFor<${cppClassName(target)}>::table) ` +
          `return static_cast<${cppClassName(target)}*>(this)->${cppClassName(answering)}::${cppVirtualMemberName(family.key, family.role, family.copy)}(${actuals}); `
      )
    }
  }
  return forwards.join('')
}

export interface PrototypeReadHooks {
  readonly membersByStruct: ReadonlyMap<string, readonly string[]>
  readonly definitions: readonly string[]
}

/**
 * The runtime's `NativePrototypeTable` hooks for every class that declares a
 * getter or method, so a boxed instance answers a dynamic read of either.
 *
 * A class accessor has no storage (`ClassLayout.accessors`), so the boxed
 * payload's field table cannot see it, and `Value::getProperty` found nothing
 * and answered `undefined` -- a program that reads `request.method` off
 * an `Object.create`d instance it only holds as `any`. The hook calls the
 * getter's own body on the instance and boxes its result; a getter whose
 * result has no boxed form is left out rather than answered wrongly.
 *
 * The nearest ancestor with getters declares the members `virtual`, so the
 * runtime's `static_cast` to the box's declared class still reaches the
 * dynamic class's getters; a class without getters of its own inherits them.
 *
 * `readDynamically` is the reflection census's verdict per class (the same
 * `full`-demand answer `records.ts` spells the struct's own dynamic field
 * protocol from, bases included): only a class some box can hold is ever
 * asked for a prototype property through `gea::Value`, and a class no box
 * holds gets no value-reading hook -- the hook's method arm boxes every method into a
 * `gea::Value` function object, which a program whose classes never reach a
 * dynamic carrier must not spell at all (`test/stored-listener-native-flow`,
 * `native-method-overrides`' `emitted-lacks: gea::Value::box`).
 */
export const prototypeReadHooks = (
  classes: ReadonlyMap<DeclarationId, ClassLayout>,
  abiOf: (callable: FunctionId) => CallableAbi | null,
  capturesNothing: (callable: FunctionId) => boolean,
  readDynamically: (declaration: DeclarationId) => boolean,
  wellKnownSymbols: ReadonlyMap<DeclarationId, string> = new Map<DeclarationId, string>(),
  hasNatively: (declaration: DeclarationId) => boolean = () => false,
  site?: ConversionSite
): PrototypeReadHooks => {
  // A method read yields the ONE function object its class evaluation holds
  // for that method (`gea::nativeClassMethodValue`), the object a native read
  // of it yields too. A fresh object per read made `box.m === box.m` false and
  // dropped every write through it: code that patches a
  // method's `bind` through a boxed instance wrote onto a throwaway, and a
  // native `this.m.bind(this)` guarded on that object's own `bind`
  // (`emit-callable.ts`'s `guardedBindLines`) could not see the write.
  const methods = (layout: ClassLayout): { readonly key: string; readonly text: string }[] =>
    layout.methods.flatMap((method) => {
      if (method.callable === null || !capturesNothing(method.callable)) return []
      const abi = abiOf(method.callable)
      if (abi === null || abi.receiver === null) return []
      const callable = method.callable
      const owner = [...classes.values()].find((candidate) =>
        candidate.methods.some((entry) => entry.callable === callable && entry.key === method.key)
      )
      if (owner === undefined) return []
      const value: Representation = { kind: 'function-value-dispatch', abi }
      const receiver = abi.receiver
      const formals = [
        `${cppTypeOf(receiver)} gea_receiver`,
        ...abi.parameters.map((p, i) => `${cppAbiParameterType(p)} ${cppFormalName(i)}`)
      ]
      const actuals = ['gea_receiver', ...abi.parameters.map((_, i) => cppFormalName(i))]
      const thunk = `+[](void*, ${formals.join(', ')}) -> ${cppResultTypeOf(abi.result)} { return ${cppBodyName(method.callable)}(${actuals.join(', ')}); }`
      const identified =
        `gea::nativeClassMethodValue<${cppClassName(owner.declaration)}, &${cppCallableDeclarationTagName(callable)}>` +
        `(this->gea_method_state, ${cppTypeOf(value)}{${thunk}, nullptr})`
      const boxed = dynamicCarrierBoxText(value, identified)
      return boxed === null ? [] : [{ key: method.key, text: boxed }]
    })
  const readable = (layout: ClassLayout): { readonly key: string; readonly text: string }[] => [
    ...layout.accessors.flatMap((accessor) => {
      if (accessor.getter === null || !capturesNothing(accessor.getter)) return []
      const abi = abiOf(accessor.getter)
      if (abi === null || abi.parameters.length > 0 || abi.restFrom !== null || !layout.instance || site === undefined) return []
      const self = `gea::Ref<${cppClassName(layout.declaration)}>::adopt(const_cast<${cppClassName(layout.declaration)}*>(this), true)`
      const receiver =
        abi.receiver === null
          ? ''
          : programConversionText(
              site,
              'prototype-getter-receiver',
              String(layout.declaration),
              accessor.key,
              layout.instance,
              abi.receiver,
              self
            )
      if (receiver === null) return []
      const invocation = `${cppBodyName(accessor.getter)}(${receiver})`
      if (cppResultTypeOf(abi.result) === 'void') return [{ key: accessor.key, text: `(${invocation}, gea::Value())` }]
      const boxed = programConversionText(
        site,
        'prototype-getter-result',
        String(layout.declaration),
        accessor.key,
        abi.result,
        prototypeSetterValue,
        invocation
      )
      return boxed === null ? [] : [{ key: accessor.key, text: boxed }]
    }),
    ...methods(layout)
  ]
  const setters = (layout: ClassLayout): { readonly key: string; readonly text: string }[] =>
    layout.accessors.map((accessor) => {
      if (accessor.setter === null) return { key: accessor.key, text: 'return gea::detail::NativePrototypeOps::SetResult::Rejected;' }
      const abi = abiOf(accessor.setter)
      if (
        site === undefined ||
        !layout.instance ||
        abi === null ||
        !capturesNothing(accessor.setter) ||
        abi.parameters.length !== 1 ||
        abi.restFrom !== null
      ) {
        return {
          key: accessor.key,
          text: 'gea::host::throwRuntimeError("TypeError", "a native prototype setter has no authenticated body entry");'
        }
      }
      const argument = programConversionText(
        site,
        'prototype-setter-argument',
        String(layout.declaration),
        accessor.key,
        prototypeSetterValue,
        abi.parameters[0]!.value,
        'gea_value'
      )
      const source = `gea_receiver.as<${cppClassName(layout.declaration)}>()`
      const receiver =
        abi.receiver === null
          ? null
          : programConversionText(
              site,
              'prototype-setter-receiver',
              String(layout.declaration),
              accessor.key,
              layout.instance,
              abi.receiver,
              source
            )
      if (argument === null || (abi.receiver !== null && receiver === null))
        return {
          key: accessor.key,
          text: 'gea::host::throwRuntimeError("TypeError", "a native prototype setter has no certified physical conversion");'
        }
      return {
        key: accessor.key,
        text:
          `${cppBodyName(accessor.setter)}(${[...(receiver === null ? [] : [receiver]), argument].join(', ')}); ` +
          'return gea::detail::NativePrototypeOps::SetResult::Accepted;'
      }
    })
  // A typed entry writer owns its already-certified argument adapters. Ask
  // that adapter for the retained setter body's exact carrier/policy, rather
  // than materializing the stored payload through the legacy Value entry.
  const nativeSetters = (layout: ClassLayout): { readonly key: string; readonly text: string }[] =>
    layout.accessors.map((accessor) => {
      if (accessor.setter === null) return { key: accessor.key, text: 'return gea::detail::NativePrototypeOps::SetResult::Rejected;' }
      const abi = abiOf(accessor.setter)
      const argument = abi?.parameters.length === 1 ? abi.parameters[0]!.value : null
      // Leaf type/policy tags cannot authenticate a Function's rest or actual
      // argument frame. Such payloads require a distinct entry ABI receipt.
      const erasedArgument = (value: Representation): boolean =>
        value.kind === 'optional'
          ? erasedArgument(value.payload)
          : value.kind === 'tagged-union'
            ? value.arms.some((arm) => erasedArgument(arm.value))
            : value.kind === 'dynamic' || value.kind === 'unresolved' || value.kind === 'void' || isNativeCallableCarrier(value.kind)
      if (
        site === undefined ||
        !layout.instance ||
        abi === null ||
        !capturesNothing(accessor.setter) ||
        argument === null ||
        erasedArgument(argument) ||
        abi.restFrom !== null
      )
        return {
          key: accessor.key,
          text: 'gea::host::throwRuntimeError("TypeError", "a native prototype setter has no authenticated typed body entry");'
        }
      const source = `gea_receiver.as<${cppClassName(layout.declaration)}>()`
      let receiver: string | null = null
      // Narrowed through a local: a property path narrowed to one arm
      // (`abi.receiver` as a class-ref) has no native widening back.
      const receiverCarrier = abi.receiver
      if (receiverCarrier !== null) {
        const recipe = site.programConversionRecipes?.find(
          (entry) => entry.role === 'prototype-setter-receiver' && entry.owner === String(layout.declaration) && entry.slot === accessor.key
        )
        if (
          receiverCarrier.kind !== 'class-ref' ||
          (representationKey(receiverCarrier) !== representationKey(layout.instance) &&
            !nativeClassReferenceTransportMatches(layout.instance, receiverCarrier, recipe?.conversion))
        )
          return {
            key: accessor.key,
            text: 'gea::host::throwRuntimeError("TypeError", "a native prototype setter has no native receiver entry");'
          }
        receiver = programConversionText(
          site,
          'prototype-setter-receiver',
          String(layout.declaration),
          accessor.key,
          layout.instance,
          receiverCarrier,
          source
        )
        if (receiver === null)
          return {
            key: accessor.key,
            text: 'gea::host::throwRuntimeError("TypeError", "a native prototype setter has no certified receiver conversion");'
          }
      }
      return {
        key: accessor.key,
        text:
          `std::optional<${cppTypeOf(argument)}> gea_argument; ` +
          `if (!gea_written.read<${nativeFieldPolicyType(argument)}>(gea_argument)) ` +
          'gea::host::throwRuntimeError("TypeError", "a native prototype setter has no selected argument conversion"); ' +
          `${cppBodyName(accessor.setter)}(${[...(receiver === null ? [] : [receiver]), 'std::move(*gea_argument)'].join(', ')}); ` +
          'return gea::detail::NativePrototypeOps::SetResult::Accepted;'
      }
    })
  const own = new Map<DeclarationId, { readonly key: string; readonly text: string }[]>()
  const writable = new Map<DeclarationId, { readonly key: string; readonly text: string }[]>()
  const nativeWritable = new Map<DeclarationId, { readonly key: string; readonly text: string }[]>()
  const presence = new Map<DeclarationId, readonly string[]>()
  for (const [declaration, layout] of classes) {
    const keys = [
      ...new Set([
        ...layout.methods.filter((method) => method.callable !== null).map((method) => method.key),
        ...layout.accessors.filter((accessor) => accessor.getter !== null || accessor.setter !== null).map((accessor) => accessor.key)
      ])
    ]
    if (hasNatively(declaration)) presence.set(declaration, keys)
    if (readDynamically(declaration)) {
      const getters = readable(layout)
      const stores = setters(layout)
      if (getters.length > 0 || stores.length > 0) {
        own.set(declaration, getters)
        writable.set(declaration, stores)
        nativeWritable.set(declaration, nativeSetters(layout))
        // The runtime installs a prototype table only for a type stating the
        // whole read/has/set triple (`NativePrototypeTable`); a read hook with
        // no `has` beside it was compiled out, and a boxed instance's getter
        // read `undefined`.
        presence.set(declaration, keys)
      }
    }
  }
  const hookedAncestorOf = (declaration: DeclarationId, dynamic: boolean): DeclarationId | null => {
    for (let base = classes.get(declaration)?.base ?? null; base !== null; base = classes.get(base)?.base ?? null)
      if ((dynamic ? own : presence).has(base)) return base
    return null
  }
  const membersByStruct = new Map<string, string[]>()
  const definitions: string[] = []
  const extendedClasses = new Set([...classes.values()].flatMap((layout) => (layout.base === null ? [] : [layout.base])))
  for (const declaration of new Set([...presence.keys(), ...own.keys()])) {
    const keys = presence.get(declaration)
    const getters = own.get(declaration) ?? []
    const stores = writable.get(declaration) ?? []
    const nativeStores = nativeWritable.get(declaration) ?? []
    const dynamic = own.has(declaration)
    const struct = cppClassName(declaration)
    const ancestor = hookedAncestorOf(declaration, false)
    const dynamicAncestor = hookedAncestorOf(declaration, true)
    const rootLead = extendedClasses.has(declaration) ? 'virtual ' : ''
    const [lead, tail] = ancestor === null ? [rootLead, ''] : ['', ' override']
    const [dynamicLead, dynamicTail] = dynamicAncestor === null ? [rootLead, ''] : ['', ' override']
    membersByStruct.set(struct, [
      ...(!dynamic
        ? []
        : [
            `  ${dynamicLead}bool gea_readPrototypeProperty(const gea::PropertyKey& gea_key, gea::Value& gea_out) const${dynamicTail};`,
            `  ${dynamicLead}gea::detail::NativePrototypeOps::SetResult gea_setPrototypeProperty(const gea::PropertyKey& gea_key, const gea::Value& gea_value, const gea::Value& gea_receiver)${dynamicTail};`,
            `  ${dynamicLead}gea::detail::NativePrototypeOps::SetResult gea_setPrototypePropertyNative(const gea::PropertyKey& gea_key, const gea::Value& gea_value, const gea::NativeCallReceiver& gea_receiver)${dynamicTail};`,
            `  ${dynamicLead}gea::detail::NativePrototypeOps::SetResult gea_setPrototypePropertyFieldNative(const gea::PropertyKey& gea_key, const gea::NativeFieldWrite& gea_written, const gea::NativeCallReceiver& gea_receiver)${dynamicTail};`
          ]),
      ...(keys === undefined ? [] : [`  ${lead}bool gea_hasPrototypeProperty(const gea::PropertyKey& gea_key) const${tail};`])
    ])
    const inherited = ancestor === null ? null : cppClassName(ancestor)
    const dynamicInherited = dynamicAncestor === null ? null : cppClassName(dynamicAncestor)
    // A symbol-keyed member (`get [VERSION_SYMBOL]()` on a base class) is
    // laid out under its `sym(<declaration>)` marker, which no
    // text key ever equals: it matches by the symbol's runtime id -- a
    // well-known symbol's fixed one, or the id the program's own symbol cell
    // registered (`gea::detail::registerDeclaredSymbol`), exactly as the
    // record field dispatcher compares them (`records.ts`).
    const texts = getters.filter((getter) => !cppRecordFieldKeyIsSymbol(getter.key))
    const symbols = getters.filter((getter) => cppRecordFieldKeyIsSymbol(getter.key))
    const symbolTest = (key: string): string => {
      const wellKnown = wellKnownSymbolEnumNameOf(wellKnownSymbols, key)
      return wellKnown === null
        ? `gea_key.symbolId() == gea::detail::declaredSymbolId<${cppStringLiteral(key)}>()`
        : `gea_key.symbolId() == static_cast<std::uint32_t>(gea::detail::WellKnownSymbol::${wellKnown})`
    }
    const has = [
      ...((keys ?? []).every((key) => cppRecordFieldKeyIsSymbol(key))
        ? []
        : [
            `(!gea_key.isSymbol() && (${keys!
              .filter((key) => !cppRecordFieldKeyIsSymbol(key))
              .map((key) => `std::string_view{gea_key.text()} == ${cppStringLiteral(key)}`)
              .join(' || ')}))`
          ]),
      ...(keys?.some(cppRecordFieldKeyIsSymbol)
        ? [`(gea_key.isSymbol() && (${keys.filter(cppRecordFieldKeyIsSymbol).map(symbolTest).join(' || ')}))`]
        : [])
    ]
    definitions.push(
      [
        ...(!dynamic
          ? []
          : [
              `bool ${struct}::gea_readPrototypeProperty(const gea::PropertyKey& gea_key, gea::Value& gea_out) const {`,
              ...(texts.length === 0
                ? []
                : [
                    '  if (!gea_key.isSymbol()) {',
                    // A `string_view` under a switch on the length, as the
                    // record field dispatchers do (`switchedByKeyLength`): a
                    // class with seventy methods answered a read of a name it
                    // does not have -- an optional member probed on an object
                    // of a sibling class -- with seventy `strlen`+`memcmp`s.
                    '    const std::string_view gea_name = gea_key.text();',
                    ...switchedByKeyLength(
                      texts.map(
                        (getter) => `    if (gea_name == ${cppStringLiteral(getter.key)}) { gea_out = ${getter.text}; return true; }`
                      )
                    ),
                    '  }'
                  ]),
              ...(symbols.length === 0
                ? []
                : [
                    '  if (gea_key.isSymbol()) {',
                    ...symbols.map((getter) => `    if (${symbolTest(getter.key)}) { gea_out = ${getter.text}; return true; }`),
                    '  }'
                  ]),
              `  return ${dynamicInherited === null ? 'false' : `${dynamicInherited}::gea_readPrototypeProperty(gea_key, gea_out)`};`,
              '}'
            ]),
        ...(keys === undefined
          ? []
          : [
              `bool ${struct}::gea_hasPrototypeProperty(const gea::PropertyKey& gea_key) const {`,
              ...(has.length === 0 ? [] : [`  if (${has.join(' || ')}) return true;`]),
              `  return ${inherited === null ? 'false' : `${inherited}::gea_hasPrototypeProperty(gea_key)`};`,
              '}'
            ]),
        ...(!dynamic
          ? []
          : [
              `gea::detail::NativePrototypeOps::SetResult ${struct}::gea_setPrototypeProperty(const gea::PropertyKey& gea_key, const gea::Value& gea_value, const gea::Value& gea_receiver) {`,
              '  return gea_setPrototypePropertyNative(gea_key, gea_value, gea::NativeCallReceiver::fromValue(gea_receiver));',
              '}',
              `gea::detail::NativePrototypeOps::SetResult ${struct}::gea_setPrototypePropertyNative(const gea::PropertyKey& gea_key, const gea::Value& gea_value, const gea::NativeCallReceiver& gea_receiver) {`,
              '  (void)gea_key; (void)gea_value; (void)gea_receiver;',
              ...stores.map(
                (store) =>
                  `  if (${cppRecordFieldKeyIsSymbol(store.key) ? `gea_key.isSymbol() && ${symbolTest(store.key)}` : `!gea_key.isSymbol() && gea_key.text() == ${cppStringLiteral(store.key)}`}) { ${store.text} }`
              ),
              `  return ${dynamicInherited === null ? 'gea::detail::NativePrototypeOps::SetResult::Absent' : `${dynamicInherited}::gea_setPrototypePropertyNative(gea_key, gea_value, gea_receiver)`};`,
              '}',
              `gea::detail::NativePrototypeOps::SetResult ${struct}::gea_setPrototypePropertyFieldNative(const gea::PropertyKey& gea_key, const gea::NativeFieldWrite& gea_written, const gea::NativeCallReceiver& gea_receiver) {`,
              '  (void)gea_key; (void)gea_written; (void)gea_receiver;',
              ...nativeStores.map(
                (store) =>
                  `  if (${cppRecordFieldKeyIsSymbol(store.key) ? `gea_key.isSymbol() && ${symbolTest(store.key)}` : `!gea_key.isSymbol() && gea_key.text() == ${cppStringLiteral(store.key)}`}) { ${store.text} }`
              ),
              `  return ${dynamicInherited === null ? 'gea::detail::NativePrototypeOps::SetResult::Absent' : `${dynamicInherited}::gea_setPrototypePropertyFieldNative(gea_key, gea_written, gea_receiver)`};`,
              '}'
            ])
      ].join('\n')
    )
  }
  return { membersByStruct, definitions }
}
