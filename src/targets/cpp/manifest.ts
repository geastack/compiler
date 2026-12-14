import { objectTagExpression, objectTagCapability } from './emit-object-tag.js'
import type { SealedRepresentationPlan } from '../../representation/plan.js'
import type { Representation } from '../../representation/model.js'
import { representationKey } from '../../representation/model.js'
import type { TargetRuntimeManifest } from '../../preflight/obligations.js'
import { cppTypeOf } from './types.js'
import { presenceIsAnswerable } from './emit-presence.js'
import { typeofIsAnswerable } from './emit-typeof.js'
import type { CppRuntimeCapabilities } from './manifest/capabilities.js'
import { currentCppRuntimeCapabilities } from './manifest/capabilities.js'
import type { HostMemberTable } from './host/host-members.js'
import { coreHostMembers } from './host/host-members.js'
import { cppNativeProtocolsOf } from './host/native-protocols.js'
import { cppTextCodecConstructors } from './emit-buffers.js'
import { cppInstanceofLeftKinds } from './emit-instanceof.js'
import { intrinsicAccessorGetterIsSpellable } from './host/emit-host-value.js'
import { intrinsicAccessorGetterCapability } from '../../ir/certify/runtime-helper.js'
import { intrinsicAccessorGetters } from '../../semantics/model/intrinsic-accessor-getters.js'
import type { IrBody } from '../../ir/model.js'

/**
 * What the C++ backend can actually do, stated as a manifest preflight censuses
 * against.
 *
 * The manifest is computed, not declared. A hand-written list of capabilities
 * drifts from the emitter the moment either changes, and a manifest that claims
 * more than the emitter implements turns a preflight pass into a crash during
 * rendering -- which is precisely the failure preflight exists to prevent.
 *
 * So the physical-type rows are derived by asking the one authoritative type
 * mapping whether it can spell each carrier the plan actually selected. Every
 * other row reports what the emitter has been written to render, and the sets
 * are small on purpose: reporting empty where nothing is built is the honest
 * answer, and it makes each gap measurable instead of invisible.
 */

// Re-exported so `capabilities.ts` stays an implementation detail of this
// module's own contract: every consumer already asks the manifest what the
// backend can do, and a second import path for the same answer is a second
// place for the two to be read out of step.
export type { CppRuntimeCapabilities } from './manifest/capabilities.js'
export { currentCppRuntimeCapabilities } from './manifest/capabilities.js'

/** Whether the one authoritative type mapping can spell this carrier. */
const isSpellable = (representation: Representation): boolean => {
  // `void` is spellable even though it has no storage: a result that occupies
  // nothing still lowers, as an absent slot or a `void` return.
  if (representation.kind === 'void') return true
  try {
    cppTypeOf(representation)
    return true
  } catch {
    // The mapping throws for exactly the carriers it cannot spell. Treating the
    // throw as the answer keeps one authority instead of a second predicate
    // that could disagree with it.
    return false
  }
}

const cppOperandHelperCapabilitiesOf = (
  typeofOperands: readonly Representation[],
  objectTagOperands: readonly Representation[]
): ReadonlySet<string> => {
  const helpers = new Set<string>()
  for (const representation of typeofOperands)
    if (typeofIsAnswerable(representation)) helpers.add(`computation:typeof:${representationKey(representation)}`)
  for (const representation of objectTagOperands)
    if (objectTagExpression(representation, 'value') !== null) helpers.add(objectTagCapability(representation))
  return helpers
}

/** Lowering can refine a callable result beyond its original semantic carrier.
 * Claim only helpers the printer can spell for the final operation's operand.
 */
export const withCppIrOperandHelpers = (manifest: TargetRuntimeManifest, bodies: Iterable<IrBody>): TargetRuntimeManifest => {
  const typeofOperands: Representation[] = []
  const objectTagOperands: Representation[] = []
  for (const body of bodies)
    for (const block of body.blocks.values())
      for (const operation of block.operations) {
        if (operation.kind !== 'compute') continue
        const operand = operation.operands[0]
        if (!operand) continue
        if (operation.form === 'typeof') typeofOperands.push(operand.representation)
        else if (operation.form === 'unary' && operation.operator === 'ObjectTag') objectTagOperands.push(operand.representation)
      }
  return {
    ...manifest,
    runtimeHelpers: new Set([...manifest.runtimeHelpers, ...cppOperandHelperCapabilitiesOf(typeofOperands, objectTagOperands)])
  }
}

export const createCppTargetManifest = (
  plan: SealedRepresentationPlan,
  capabilities: CppRuntimeCapabilities = currentCppRuntimeCapabilities,
  typeofOperandRepresentations: readonly Representation[] = [],
  // The host member table this compilation's native-boundary claims are
  // derived from -- defaulted to the core, plugin-independent table so every
  // existing caller (tests included) keeps computing the same answer
  // `capabilities.nativeProtocols` already states, without having to learn
  // about this parameter. `compiler.ts`'s own call passes `coreHostMembers`
  // explicitly, from the one place in that file it is already imported,
  // which is what lets this manifest's claim stay tied to the same table the
  // emitter renders from rather than to a frozen capabilities snapshot taken
  // before any host tables for THIS compilation existed.
  hostMembers: HostMemberTable = coreHostMembers,
  objectTagOperands: readonly Representation[] = [],
  // The installed hosts' own `[[HasInstance]]` predicates, keyed by the native
  // type the right-hand operand of `instanceof` carries -- see
  // `PluginCapabilities.hostInstanceTests`. A row here is a claim for EVERY
  // left carrier kind, which is what that capability's contract states the
  // spelling must accept; `emit-instanceof.ts`'s `hostInstanceTestText`
  // unwraps an optional or a union first and calls the predicate on each leaf.
  hostInstanceTests: ReadonlyMap<string, string> = new Map(),
  hostPropertyPresence: ReadonlyMap<string, ReadonlyMap<string, boolean>> = new Map(),
  hostStringPropertyPresence: ReadonlyMap<string, string> = new Map(),
  hostNamedPropertyPresence: ReadonlyMap<string, ReadonlyMap<string, string>> = new Map()
): TargetRuntimeManifest => {
  const spellable = new Set<string>()
  for (const representation of plan.selected.values()) {
    if (isSpellable(representation)) spellable.add(representationKey(representation))
  }

  // `typeof` is answerable over a complete carrier, not its outer kind. An
  // optional and a tagged union recurse into their payloads and arms, so two
  // values with the same outer kind may have different answers. Keying the
  // claim by kind made one unsupported union withdraw the capability for every
  // other union in the program, including unions this emitter could render.
  // The representation key is the same complete carrier the emitter receives;
  // an unsupported shape remains absent without vetoing an unrelated one.
  // This is deliberately NOT every selected carrier: a target capability
  // claim is evidence that this particular compilation has an emitted
  // `typeof` over that carrier. Results, constants, and null all arrive here
  // through the same operand resolver in `runtime-helper-key.ts`, so the
  // manifest and obligation census have exactly one set to compare.
  const runtimeHelpers = new Set<string>([
    ...capabilities.runtimeHelpers,
    ...cppOperandHelperCapabilitiesOf(typeofOperandRepresentations, objectTagOperands)
  ])

  // The nullish test is likewise derived from the actual carrier contents.
  const presenceKinds = new Map<string, boolean>()
  for (const representation of plan.selected.values()) {
    const answerable = presenceIsAnswerable(representation)
    presenceKinds.set(representation.kind, (presenceKinds.get(representation.kind) ?? true) && answerable)
  }
  for (const [kind, answerable] of presenceKinds) if (answerable) runtimeHelpers.add(`conversion:is-present:${kind}`)

  // An intrinsic accessor getter's value is spellable in exactly the carrier
  // `intrinsicAccessorGetterValueText` renders; a claim is per carrier, like
  // the presence test above, so no other convention is ever claimed for it.
  for (const representation of plan.selected.values()) {
    if (!intrinsicAccessorGetterIsSpellable(representation)) continue
    for (const getter of intrinsicAccessorGetters) runtimeHelpers.add(intrinsicAccessorGetterCapability(getter, representation))
  }

  if (hostInstanceTests.size > 0) {
    const operands = new Set(cppInstanceofLeftKinds)
    const constructors = new Set([...hostInstanceTests.keys()].map((native) => `native-record-ref(${native})`))
    for (const representation of plan.selected.values()) {
      if (representation.kind !== 'native-handle') continue
      const protocol = `native-handle(${representation.protocol})`
      operands.add(protocol)
      if (representation.native !== null && hostInstanceTests.has(representation.native)) constructors.add(protocol)
    }
    for (const constructor of constructors) for (const left of operands) runtimeHelpers.add(`computation:instanceof:${left}:${constructor}`)
  }
  for (const [native, answers] of hostPropertyPresence) {
    for (const key of answers.keys()) runtimeHelpers.add(`computation:in:static-string:host(${JSON.stringify([native, key])})`)
  }
  for (const [native, answers] of hostNamedPropertyPresence) {
    for (const key of answers.keys()) {
      const family = `host-own(${JSON.stringify([native, key])})`
      runtimeHelpers.add(`computation:in:static-string:${family}`)
      runtimeHelpers.add(`computation:in:static-string:optional(${family})`)
    }
  }
  for (const native of hostStringPropertyPresence.keys()) {
    for (const key of ['static-string', 'string']) {
      runtimeHelpers.add(`computation:in:${key}:host-string(${native})`)
      runtimeHelpers.add(`computation:in:${key}:optional(host-string(${native}))`)
    }
  }

  return {
    hasGenericCallPath: capabilities.hasGenericCallPath,
    hasDynamicCallPath: capabilities.hasDynamicCallPath,
    // No devirtualization fast path is registered: without one, preflight takes
    // the mandatory generic path, which is a slower answer and not a wrong one.
    functionAbis: new Set(),
    implicitConstructorAbis: new Set(),
    propertyRecipes: capabilities.propertyRecipes,
    captureOwnershipSupport: capabilities.captureOwnershipSupport,
    nativeProtocols: cppNativeProtocolsOf(hostMembers),
    hostMembers: new Set(hostMembers.keys()),
    hostConstructors: new Set(cppTextCodecConstructors.keys()),
    dynamicArgumentHostParameters: capabilities.dynamicArgumentHostParameters,
    runtimeHelpers,
    unsupportedRuntimeHelpers: capabilities.unsupportedRuntimeHelpers,
    physicalTypes: spellable,
    spellable: isSpellable,
    // A carrier this backend can spell is one it can verify and emit: all three
    // come from the same mapping, so publishing different sets would claim a
    // distinction that does not exist.
    verifierRecipes: spellable,
    emitterRecipes: spellable,
    abruptEdgeHandlers: capabilities.abruptEdgeHandlers
  }
}
