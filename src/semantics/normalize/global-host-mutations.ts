import { progress, progressed } from '../frontend-timing.js' // WIP-SOLVER-TIMING: not for commit
import { prototypeFunctionInstallOf } from '../constructor-function-class-source-transform.js'
import { callableCompletionSummaryOf, callableCompletionValuesOf } from './flow/callable-completions.js'
import { relative } from 'node:path'
import ts from '#typescript'
import type { DeclarationId } from '../../identity/ids.js'
import { globalSymbolBehindModuleAmbientConst, isAmbientDeclaration, moduleAmbientGlobalSatisfiesDeclaration } from '../ambient.js'
import type { IdentityTable } from './identities.js'
import type { UnresolvableNameCensus } from './unresolvable-names.js'
import { absentGlobalGuardExcludedChild } from './absent-globals.js'
import { outermostErasureOf, unwrapErasedExpression } from './producers/erasure.js'
import { isStrictContext } from './producers/shared.js'
import {
  sourceCommonJsCallableInstallationOf,
  sourceCommonJsScopeIsClosed,
  sourceCommonJsUnreadCallableStoreOf
} from './flow/source-commonjs-exports.js'
import { commonJsExportPublicationReads, reportCommonJsActivation } from './commonjs-callable-activation.js'
import { expressionResultIsDiscarded } from './flow/expression-result.js'
import { scriptGlobalValueRedefinitionOf } from './script-global-redefinition.js'
import type { ExplicitThisCallFrame, ReceiverReference, ValueFlowIndex, ValueWrite } from './flow/model.js'
import { reflectiveDefinitionMayInstallGetterOf, sourceClassDataMemberPlanOf } from './flow/source-class-data.js'
import { sourceRecordSlotValuesOf } from './flow/source-record-data.js'
import { isRealCallableDeclaration, runtimeParametersOf, statedModuleSetOf } from './flow/targets.js'
import { isVacuousOrigin, seededOriginSolver, type SeededOriginNode } from './flow/seeded-origins.js'
import {
  closedCallableAuthorityOf,
  closedValueOriginAuthorityOf,
  hasClosedValueUses,
  sourceInvocationFactHasJointTargets
} from './flow/callable-reach.js'
import { primitiveBinaryResults, sourceValueSessionOf } from './flow/source-value-session.js'
import {
  dominatingBindingValueOf,
  localBranchOverwriteBefore,
  sequencedBindingOverwriteBefore,
  sequencedBindingValueOf,
  sourceBindingValuesOf
} from './flow/value-provenance.js'
import { directParameterArgumentUpperBoundOf, sourceExecutingParameterValuesOf } from './flow/source-executing-parameter-values.js'
import { standardPrototypeMethodSourceOf } from './flow/standard-prototype-method-source.js'
import { sourceCallableObjectOf, sourceCallableOwnDataWriteOf } from './flow/source-callable-own-data.js'
import { sourceIntrinsicMemberInvocationOf } from './flow/source-intrinsic-member-data.js'
import type { SourceInvocationFact, SourceInvocationFrame } from './flow/invocation-facts.js'
import { sourceConstructorSelectionsOf, sourceConstructorReturnValuesOf } from './flow/member-call-forwarding.js'
import { wholeProgram, type ProgramReachability } from './reachability.js'
import { stockArrayEffectMemberOf, stockArrayEffectRealmRequirements, stockLiteralStringSplitOf } from './stock-array-operation.js'
import {
  createPropertyKeyDomains,
  privateDirectArgumentSourcesOf,
  privateDirectArgumentsOf,
  privateDirectStringPropertyKeysOf,
  sourcePrefixedPropertyKey,
  statementCompletionPrecedesRead,
  testedFirstCharacterOf,
  type PropertyKeyDomain
} from './property-key-domain.js'
import {
  HostMutationTaint,
  everyKey,
  isCanonicalNumericKey,
  keySetTouches,
  namedKey,
  numericKeys,
  programSymbolKeys,
  type MutationKey,
  type MutationKeySet
} from './host-mutation-keys.js'
import type { CensusComputedKeysOf } from './host-mutation-computed-keys.js'
import type { StaticRequireOutcome } from './commonjs-require.js'
import {
  attachDeferredIntrinsicProtocolLedger,
  createDeferredIntrinsicProtocolLedger,
  deferredIntrinsicProtocolLedgerOf,
  failedIntrinsicProtocolRequirements,
  intrinsicProtocolRequirementKind,
  intrinsicProtocolValidator,
  isStandardGlobalBindingName,
  type IntrinsicProtocolRequirement
} from './deferred-intrinsic-protocols.js'
import {
  declarationCanDescribeAbsentHostMember,
  symbolIsStandardLibraryMutator,
  symbolReturnsFreshOrdinaryObject,
  symbolReturnsOrdinaryObjectOrNull,
  symbolStatesHostInert,
  symbolWritesNoIntrinsicProperty
} from './host-effect-contracts.js'
import { createMutationKeyReader, hostAccessorNamesOf, keyOfName } from './host-mutation-key-reader.js'
import { programSymbolOriginOf } from './callable-data-write.js'
import { intrinsicAccessorGetterChainOf } from './intrinsic-accessor-getter.js'
import { explainIntrinsicProtocolFailure } from './intrinsic-prototype.js'
import { stockReflectFallbackGuardOf } from './flow/private-initial-condition.js'
import { literalSymbolRegistryMemberOf, startupIntrinsicCallHasNoUserEffects } from './startup-intrinsic-effects.js'
import { literalScalarStaticMemberOf } from './intrinsic-static-member.js'
import { sourceNativeGlobalMember, sourceNativeGlobalMemberName, sourceNativeGlobalOf } from '../host-declaration-provenance.js'

export type { GlobalHostMutationTaint } from './host-mutation-keys.js'

// A source file named the way a reader finds it: from the directory the compiler runs in.
const displayPath = (fileName: string): string => relative(process.cwd(), fileName)

const absent: unique symbol = Symbol('absent')
const SMALL_SET_LIST = 8
/**
 * The alias graph's per-node and per-component sets: a node's copy edges and
 * seeds, a component's edges and terms. A large program builds a quarter of a
 * million nodes and as many components, and nearly every one of those sets
 * holds a handful of members -- while even an empty `Set` costs about two
 * hundred bytes of hash table, which made these sets most of the census's
 * peak. One member is held inline and up to eight in a list; a `Set` is
 * built only beyond that.
 * Iteration is insertion order and visits a member added while it runs,
 * exactly as a `Set`'s does, so no visit order -- and no answer -- depends on
 * which form a set holds.
 */
class SmallSet<T> implements Iterable<T> {
  first: T | typeof absent = absent
  /** Two to `SMALL_SET_LIST` members, in insertion order. */
  list: T[] | null = null
  members: Set<T> | null = null
  get size(): number {
    return this.members !== null ? this.members.size : this.list !== null ? this.list.length : this.first === absent ? 0 : 1
  }
  has(member: T): boolean {
    return this.members !== null ? this.members.has(member) : this.list !== null ? this.list.includes(member) : this.first === member
  }
  add(member: T): this {
    if (this.members !== null) this.members.add(member)
    else if (this.list !== null) {
      if (this.list.includes(member)) return this
      // Rebuilt at its exact length: `push` (and a spread) would grow a
      // two-member list to nineteen slots.
      if (this.list.length < SMALL_SET_LIST) {
        const list = new Array<T>(this.list.length + 1)
        for (let index = 0; index < this.list.length; index++) list[index] = this.list[index]!
        list[this.list.length] = member
        this.list = list
      } else {
        this.members = new Set(this.list).add(member)
        this.list = null
      }
    } else if (this.first === absent) this.first = member
    else if (this.first !== member) this.list = [this.first, member]
    return this
  }
  clear(): void {
    this.first = absent
    this.list = null
    this.members = null
  }
  values(): Iterator<T> {
    return this[Symbol.iterator]()
  }
  // Each form holds the earlier form's members first and in order, so a
  // visit that sees the set grow into the next form resumes at the same
  // position in it.
  *[Symbol.iterator](): Iterator<T> {
    let visited = 0
    for (;;) {
      if (this.members !== null) break
      if (this.list !== null) {
        if (visited >= this.list.length) return
        yield this.list[visited++]!
      } else {
        if (visited > 0 || this.first === absent) return
        visited = 1
        yield this.first
      }
    }
    let skipped = 0
    for (const member of this.members as Set<T>) {
      if (skipped < visited) skipped++
      else yield member
    }
  }
}

/**
 * A short insertion-ordered set that never changes once built: adding a member
 * yields another list (`withTerm` in the census). The alias graph's term sets
 * are a few hundred thousand, nearly all of two to eight members, and nearly
 * all repeats of a few thousand distinct lists -- each held once this way
 * instead of once per component and per selector. Iterating one visits a
 * snapshot, which no caller can tell apart from a `SmallSet`'s live visit: no
 * walk over a set's terms adds a term to that same set.
 */
class SharedList<T> implements Iterable<T> {
  constructor(
    readonly members: readonly T[],
    readonly id: number
  ) {}
  get size(): number {
    return this.members.length
  }
  has(member: T): boolean {
    return this.members.includes(member)
  }
  values(): Iterator<T> {
    return this.members.values()
  }
  [Symbol.iterator](): Iterator<T> {
    return this.members.values()
  }
}

const staticKeyOf = (node: ts.PropertyAccessExpression | ts.ElementAccessExpression): string | null => {
  if (ts.isPropertyAccessExpression(node)) return node.name.text
  const argument = node.argumentExpression
  return ts.isStringLiteralLike(argument) || ts.isNumericLiteral(argument) ? argument.text : null
}

/** A function declaration with no body in an ambient context: a declaration file, or under `declare` (`declare global { ... }`). */
const isBodilessAmbientFunction = (declaration: ts.Declaration): boolean => {
  if (!ts.isFunctionDeclaration(declaration) || declaration.body !== undefined) return false
  if (declaration.getSourceFile().isDeclarationFile) return true
  for (let current: ts.Node | undefined = declaration; current !== undefined; current = current.parent)
    if (ts.canHaveModifiers(current) && (ts.getCombinedModifierFlags(current as ts.Declaration) & ts.ModifierFlags.Ambient) !== 0)
      return true
  return false
}

const staticKeyExpression = (expression: ts.Expression): string | null => {
  const current = unwrapErasedExpression(expression)
  return ts.isStringLiteralLike(current) || ts.isNumericLiteral(current) ? current.text : null
}

const staticPropertyName = (name: ts.PropertyName): string | null => {
  if (ts.isIdentifier(name) || ts.isStringLiteralLike(name) || ts.isNumericLiteral(name)) return name.text
  if (!ts.isComputedPropertyName(name)) return null
  const expression = unwrapErasedExpression(name.expression)
  if (ts.isStringLiteralLike(expression) || ts.isNumericLiteral(expression)) return expression.text
  if (
    ts.isPrefixUnaryExpression(expression) &&
    (expression.operator === ts.SyntaxKind.PlusToken || expression.operator === ts.SyntaxKind.MinusToken) &&
    ts.isNumericLiteral(expression.operand)
  ) {
    return `${expression.operator === ts.SyntaxKind.MinusToken ? '-' : ''}${expression.operand.text}`
  }
  return null
}

const isIntrinsicGlobalThis = (node: ts.Expression, names: UnresolvableNameCensus): boolean => {
  const expression = unwrapErasedExpression(node)
  return ts.isIdentifier(expression) && names.isIntrinsicGlobalThis(expression)
}

/**
 * What one census run learned that an earlier decision in the same run had
 * to assume, carried into a re-run. Every field only grows, so it ends.
 *
 * - `names`/`all`: intrinsic members the census must not trust. A key
 *   written through a receiver that may be ANY intrinsic is known only after
 *   the alias graph -- which already trusted intrinsic callees by name -- is
 *   solved, so a census whose own writes reach a name it trusted is repeated
 *   with that name distrusted from the start.
 * - `objectPrototypeKeys`: every key the previous run may have written on
 *   Object.prototype. A `for-in` key set (`host-mutation-computed-keys.ts`)
 *   holds all of them.
 * - `rejectedComputedKeyProofs`: computed keys whose own assumptions failed
 *   against the census's result.
 */
type CensusSeed = {
  readonly names: ReadonlySet<string>
  readonly all: boolean
  readonly objectPrototypeKeys: MutationKeySet
  readonly rejectedComputedKeyProofs: ReadonlySet<ts.Expression>
  readonly rejectedCallableProofs: ReadonlySet<ts.Node>
  readonly rejectedUnenteredBodyProofs: ReadonlySet<ts.FunctionDeclaration>
  /** Omit these bodies provisionally, then verify every first-entry premise against the rebuilt census. */
  readonly unenteredBodies?: ReadonlyMap<ts.FunctionDeclaration, readonly IntrinsicProtocolRequirement[]>
  /** Accepted once from a full opaque census. Replay may only withdraw them. */
  readonly startupIntrinsicCalls?: ReadonlySet<ts.CallExpression>
  /** Ordinary intrinsic operations whose provisional argument stamps were checked as a group. */
  readonly ordinaryIntrinsicArgumentEffects?: ReadonlyMap<ts.CallExpression, readonly IntrinsicProtocolRequirement[]>
  /** Array effects whose validation also preserved an exact source invocation. */
  readonly earlyArrayArgumentEffects?: ReadonlyMap<ts.CallExpression, readonly IntrinsicProtocolRequirement[]>
  /** Argument wildcard stamps whose calls lie inside a proved unentered private body. */
  readonly passivePrototypeArgumentEffects?: ReadonlyMap<ts.CallExpression, readonly IntrinsicProtocolRequirement[]>
}
const initialCensusSeed: CensusSeed = {
  names: new Set(),
  all: false,
  objectPrototypeKeys: { names: new Set(), numeric: false, every: false },
  rejectedComputedKeyProofs: new Set(),
  rejectedCallableProofs: new Set(),
  rejectedUnenteredBodyProofs: new Set()
}

// Replaying mutation obligations changes the accepted effects, while the
// checker's lexical binding for a source identifier remains the same.
const lexicalValueSymbols = new WeakMap<ts.TypeChecker, WeakMap<ts.Identifier, ts.Symbol | undefined>>()

const lexicalValueSymbolOf = (checker: ts.TypeChecker, identifier: ts.Identifier): ts.Symbol | undefined => {
  let symbols = lexicalValueSymbols.get(checker)
  if (!symbols) {
    symbols = new WeakMap()
    lexicalValueSymbols.set(checker, symbols)
  }
  if (!symbols.has(identifier)) {
    symbols.set(
      identifier,
      checker.getSymbolsInScope(identifier, ts.SymbolFlags.Value).find((candidate) => candidate.name === identifier.text) ??
        checker.getSymbolAtLocation(identifier)
    )
  }
  return symbols.get(identifier)
}

/** A fixed native call that can neither observe options nor publish a source value on this noncallable branch. */
export const hostNoncallableObjectEffectFreeRequirementsOf = (
  checker: ts.TypeChecker,
  flow: ValueFlowIndex,
  call: ts.CallExpression
): readonly IntrinsicProtocolRequirement[] | null => {
  const ledger = deferredIntrinsicProtocolLedgerOf(flow)
  if (!ledger) return null
  const callee = unwrapErasedExpression(call.expression)
  if (!ts.isPropertyAccessExpression(callee) || ts.isPropertyAccessChain(callee) || ts.isCallChain(call)) return null
  const owner = unwrapErasedExpression(callee.expression)
  if (!ts.isIdentifier(owner)) return null
  const host = sourceNativeGlobalOf(flow, owner)
  const contract = host?.singletonNoncallableObjectEffectFreeMethods?.[callee.name.text]
  if (
    !host?.nativeSingletonHasNoSidecar ||
    !contract ||
    call.arguments.length !== contract.arity ||
    call.arguments.some(ts.isSpreadElement) ||
    !contract.stringArguments.every((index) => {
      const operand = call.arguments[index]
      return operand !== undefined && ts.isStringLiteralLike(unwrapErasedExpression(operand))
    })
  )
    return null
  const member = sourceNativeGlobalMember(checker, owner, host, callee.name.text)
  if (!member || member.declarations?.some((declaration) => flow.writesToDeclaration(declaration).length > 0)) return null
  const proof = ledger.capture(() => {
    const actual = call.arguments[contract.argument]
    if (!actual) return false
    const value = unwrapErasedExpression(actual)
    const binding = ts.isIdentifier(value) ? flow.targetOf(value)?.declaration : null
    const origins =
      binding && ts.isVariableDeclaration(binding) && ts.isIdentifier(value)
        ? sourceBindingValuesOf(checker, flow, binding, undefined, value)
        : [value]
    // Properties, including accessors, cannot make an ordinary literal
    // object callable. Avoid asking the object-escape question here:
    // it needs the very host argument effect this call is proving.
    if (!origins?.length || !origins.every((origin) => ts.isObjectLiteralExpression(unwrapErasedExpression(origin)))) return false
    return ledger.include([{ intrinsic: 'HostGlobal', hostGlobalBinding: host, member: callee.name.text, location: owner }])
  })
  return proof.value ? proof.requirements : null
}

/**
 * Host-global bindings whose `globalThis` property can be changed by this
 * program. The census is deliberately whole-program: a direct binding
 * projection is valid only when no reachable source can replace/delete that
 * property. A runtime-computed key can name any host global and therefore
 * taints all of them; ordinary exact expando names taint none.
 */
export const censusGlobalHostMutations = (
  checker: ts.TypeChecker,
  identities: IdentityTable,
  files: readonly ts.SourceFile[],
  names: UnresolvableNameCensus,
  hostBindings: ReadonlySet<DeclarationId>,
  flow: ValueFlowIndex,
  reachable: ProgramReachability = wholeProgram,
  nativeReceiverDeclarations: ReadonlySet<DeclarationId> = new Set(),
  nativeReceiverSymbols: ReadonlySet<ts.Symbol> = new Set(),
  nativeConstructorSymbols: ReadonlySet<ts.Symbol> = new Set(),
  // The completed inference pipeline owns the value type. Declaration and
  // alias identity still come from the checker and the shared flow index.
  publishedTypeAt: (expression: ts.Expression) => ts.Type = (expression) => checker.getTypeAtLocation(expression),
  /**
   * Declaration files the program loaded (the standard library included).
   * They are read for one fact only: which keys a host or library ACCESSOR
   * owns, since a write of that key through an unknown receiver may run it.
   */
  declarationFiles: readonly ts.SourceFile[] = [],
  /**
   * A proven finite key set for a computed key expression, or `null`. The
   * census only ever narrows a write's key through this; `null` keeps the
   * key unknown.
   */
  computedKeysOf: CensusComputedKeysOf = () => null,
  /**
   * The outcome kind when this call is a checker-authenticated static
   * CommonJS `require` the invocation producer lowers to a `commonjs-require`
   * module-record operation (`staticRequireOutcomeOf`), else `null`. Such a
   * call runs only a compiled module body, or nothing at all when it throws
   * `MODULE_NOT_FOUND` for a package absent from the build; see
   * `unknownCalleeStampIsNarrowed` and the alias graph's call rule.
   */
  staticCommonJsRequireOutcomeOf: (call: ts.CallExpression) => StaticRequireOutcome['kind'] | null = () => null,
  hostSidecarMembers: ReadonlySet<string> = new Set(),
  trustSeed: CensusSeed = initialCensusSeed
): HostMutationTaint => {
  const tainted = new HostMutationTaint()
  const invocationRequirements = new Map<ts.Node, readonly IntrinsicProtocolRequirement[]>()
  const deferredRegistrationRequirements = new Map<ts.CallExpression, readonly IntrinsicProtocolRequirement[]>()
  const invocationLedger = deferredIntrinsicProtocolLedgerOf(flow) ?? createDeferredIntrinsicProtocolLedger()
  if (!deferredIntrinsicProtocolLedgerOf(flow)) attachDeferredIntrinsicProtocolLedger(flow, invocationLedger)
  const retainRequirements = (node: ts.Node, requirements: readonly IntrinsicProtocolRequirement[]): void => {
    const previous = invocationRequirements.get(node) ?? []
    invocationRequirements.set(node, [...previous, ...requirements.filter((requirement) => !previous.includes(requirement))])
  }
  // Every intrinsic member name this run trusted, and every key its visit
  // wrote on a surface, a global binding or an intrinsic object: see
  // `IntrinsicTrustSeed`.
  const trustedIntrinsicNames = new Set<string>()
  const visitWrittenKeys = new HostMutationTaint()
  const argumentWrittenKeys = new HostMutationTaint()
  const fixedNamespaceWrites = new Map<DeclarationId, { readonly name: string; readonly keys: Set<string> }>()
  const noteWritten = (key: MutationKey, receiver?: ts.Expression): void => {
    visitWrittenKeys.taintSurface(key)
    if (receiver && key.kind === 'name' && key.name !== '__proto__' && key.name !== 'prototype') {
      const current = unwrapErasedExpression(receiver)
      const namespace = ts.isIdentifier(current) ? intrinsicConstructorSeedOf(current) : null
      const declaration = namespace && identities.symbolValueDeclarationId(namespace, current)
      if (namespace && declaration) {
        let writes = fixedNamespaceWrites.get(declaration)
        if (!writes) fixedNamespaceWrites.set(declaration, (writes = { name: namespace.name, keys: new Set() }))
        writes.keys.add(key.name)
        return
      }
    }
    argumentWrittenKeys.taintSurface(key)
  }
  // Every key this program may have put on Object.prototype: through a
  // receiver that may be any intrinsic, or on Object.prototype's own identity.
  const objectPrototypeId = (): DeclarationId | null => {
    const anchor = files[0]
    const object = anchor ? checker.resolveName('Object', anchor, ts.SymbolFlags.Value, false) : undefined
    const prototype = object && anchor ? checker.getTypeOfSymbolAtLocation(object, anchor).getProperty('prototype') : undefined
    return prototype ? identities.symbolDeclarationId(prototype) : null
  }
  const objectPrototypeKeysOf = (taint: HostMutationTaint): MutationKeySet => {
    const id = objectPrototypeId()
    const own: MutationKeySet | undefined = id === null ? { names: new Set<string>(), numeric: false, every: true } : taint.keysOf(id)
    const surface = taint.surfaceKeys
    return {
      names: new Set([...surface.names, ...(own?.names ?? [])]),
      numeric: surface.numeric || (own?.numeric ?? false),
      programSymbols: surface.programSymbols === true || own?.programSymbols === true,
      every: surface.every || (own?.every ?? false) || !!surface.prefixes?.size || !!own?.prefixes?.size
    }
  }
  const debugSite = (node: ts.Node, reason: string): void => {
    const file = node.getSourceFile()
    const position = file.getLineAndCharacterOfPosition(node.getStart(file))
    process.stderr.write(
      `${file.fileName}:${position.line + 1}:${position.character + 1}: ${reason}: ${node.getText(file).replace(/\s+/g, ' ')}\n`
    )
  }
  const watchedMutationKey = process.env['GEA_DEBUG_MUTATION_KEY']
  const writeIntrinsicKeyAt = (object: DeclarationId, key: MutationKey, node: ts.Node, reason: string): void => {
    if (watchedMutationKey && key.kind === 'name' && key.name === watchedMutationKey)
      debugSite(node, `[INTRINSIC-KEY-WRITE] ${key.name} on ${object} (${reason})`)
    tainted.taintObject(object, key, key.kind === 'name' || key.kind === 'every' ? node : undefined)
  }
  /**
   * Whether reflection still says what the program's text says.
   *
   * A replaced `Object.keys`/`Object.getOwnPropertyNames` receives objects
   * the program hands it and can write any slot of them, so after one the
   * checker's static selection is no longer a statement about which body a
   * member call reaches -- the spec states this as `Object.keys = replacement`
   * revoking source slot closure. It is deliberately whole-program and
   * all-or-nothing: which intrinsic was replaced does not bound which slot
   * the replacement can reach.
   */
  const intrinsicReflectionIsIntact = (): boolean => !allIntrinsicTrustInvalidated && !intrinsicSurfaceMemberReplaced

  /** `GEA_PROGRAM_BODY_CALLS=0` files the wildcard for every unnamed callee again, so one build can be measured with and without the rule. */
  const programBodyCallsEnabled = process.env['GEA_PROGRAM_BODY_CALLS'] !== '0'
  // These entries authenticate a real own-data installation and its exact
  // source frame, independently of the intentionally replaced library
  // member. Their captured obligations still owe final census discharge.
  const sourceIntrinsicReplacementCalls = new Set<ts.CallExpression>()
  const sourceJointInvocationCalls = new Set<ts.CallExpression>()
  const sourceIntrinsicInstallations = new Set<ts.PropertyAccessExpression | ts.ElementAccessExpression>()
  const callRunsOnlyProgramBodies = (call: ts.CallExpression): boolean =>
    programBodyCallsEnabled &&
    ((programBodyOnlyCalls.has(call) && intrinsicReflectionIsIntact()) ||
      lexicalProgramBodyCalls.has(call) ||
      sourceIntrinsicReplacementCalls.has(call) ||
      sourceJointInvocationIsClosed(call))

  const wildcardReasonCounts = new Map<string, number>()
  /** `GEA_PROGRAM_BODY_DEBUG=1`: every wildcard site, so the residue can be ranked by shape without the full mutation log. */
  const wildcardSites: string[] = []
  /** `GEA_PROGRAM_BODY_DEBUG=1`: why each candidate call was kept out of `programBodyOnlyCalls`. */
  const programBodyRejections: string[] = []
  /** `GEA_PROGRAM_BODY_DEBUG=1`: the first site that taints each named surface key, with how many sites repeat it. */
  const surfaceKeyOrigins = new Map<string, { count: number; site: string }>()
  const markWildcard = (node: ts.Node, reason: string, argumentCall?: ts.CallExpression): void => {
    if (process.env['GEA_DEBUG_GLOBAL_MUTATION']) debugSite(node, reason)
    if (process.env['GEA_PROGRAM_BODY_DEBUG']) {
      wildcardReasonCounts.set(reason, (wildcardReasonCounts.get(reason) ?? 0) + 1)
      const file = node.getSourceFile()
      const position = file.getLineAndCharacterOfPosition(node.getStart(file))
      const where = `${displayPath(file.fileName)}:${position.line + 1}`
      wildcardSites.push(`${reason} :: ${where} ${node.getText(file).slice(0, 90).replace(/\s+/g, ' ')}`)
    }
    if (argumentCall) tainted.taintArgumentSurfaceWildcard(argumentCall)
    else tainted.taintSurface(everyKey, node)
  }
  // An unknown-key write onto a receiver that may be some intrinsic object but, by `mayAliasGlobal`,
  // not the global object: every intrinsic proof stays as refused as before, while the global
  // object's own slots (the host bindings) are untouched by it.
  const markIntrinsicWildcard = (node: ts.Node, reason: string): void => {
    if (process.env['GEA_DEBUG_GLOBAL_MUTATION']) debugSite(node, `${reason} (intrinsic only)`)
    if (process.env['GEA_PROGRAM_BODY_DEBUG']) {
      const tagged = `${reason} (intrinsic only)`
      wildcardReasonCounts.set(tagged, (wildcardReasonCounts.get(tagged) ?? 0) + 1)
    }
    tainted.taintIntrinsicSurfaceWildcard(node)
  }
  const hostAccessorNames = hostAccessorNamesOf(declarationFiles, files)
  const reachableStatements = new Map<ts.SourceFile, ReadonlySet<ts.Statement>>()
  const reachableStatementsOf = (file: ts.SourceFile): ReadonlySet<ts.Statement> => {
    const known = reachableStatements.get(file)
    if (known) return known
    const statements = new Set(reachable.statementsOf(file))
    reachableStatements.set(file, statements)
    return statements
  }
  const reachableFlowSites = new Map<ts.Node, boolean>()
  const unenteredBlocks = new Set<ts.Node>()
  for (const body of trustSeed.unenteredBodies?.keys() ?? []) if (body.body) unenteredBlocks.add(body.body)
  const absentHostBranches = new WeakMap<ts.Node, boolean>()
  const absentHostBranch = (node: ts.Node): boolean => {
    const parent = node.parent
    if (
      !parent ||
      (!(ts.isIfStatement(parent) && parent.expression !== node) &&
        !(ts.isConditionalExpression(parent) && parent.condition !== node) &&
        !(
          ts.isBinaryExpression(parent) &&
          parent.right === node &&
          (parent.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken || parent.operatorToken.kind === ts.SyntaxKind.BarBarToken)
        )) ||
      trustSeed.rejectedCallableProofs.has(node)
    )
      return false
    const known = absentHostBranches.get(node)
    if (known !== undefined) return known
    const proof = invocationLedger.capture(() => {
      const location = absentGlobalGuardExcludedChild(flow, node)
      if (location) return invocationLedger.include([{ intrinsic: 'AbsentHostGlobal', location }])
      return (
        ts.isIfStatement(parent) &&
        parent.thenStatement === node &&
        sourceValueSessionOf(checker, flow).absentNativeMemberThenBranch(parent)
      )
    })
    absentHostBranches.set(node, proof.value)
    if (proof.value) retainRequirements(node, proof.requirements)
    return proof.value
  }
  const flowSiteIsReachable = (site: ts.Node): boolean => {
    const known = reachableFlowSites.get(site)
    if (known !== undefined) return known
    let current = site
    while (current.parent && !ts.isSourceFile(current.parent)) {
      if (unenteredBlocks.has(current) || reachable.memberIsPruned(current) || absentHostBranch(current)) {
        reachableFlowSites.set(site, false)
        return false
      }
      current = current.parent
    }
    const result = !!current.parent && ts.isSourceFile(current.parent) && reachableStatementsOf(current.parent).has(current as ts.Statement)
    reachableFlowSites.set(site, result)
    return result
  }
  const reachableFlowCalls = flow.calls.filter((site) => flowSiteIsReachable(site.call))
  const reachableWrites = flow.allWrites.filter((write) => flowSiteIsReachable(write.site))
  // Write positions come from the shared edge inventory, including erased
  // wrappers and destructuring. Reclassifying parent syntax here missed
  // `(Symbol as any) = replacement` and preserved a false stock-factory proof.
  const directWriteTargets = new Set<ts.Node>()
  for (const write of reachableWrites) {
    if (write.propertyAccess !== null) {
      directWriteTargets.add(write.propertyAccess)
      continue
    }
    if (write.slot !== 'whole' || write.naming === null) continue
    if (
      write.edge === 'identifier-assignment' ||
      write.edge === 'compound-assignment' ||
      write.edge === 'logical-assignment' ||
      write.edge === 'destructuring' ||
      write.edge === 'destructuring-default' ||
      write.edge === 'iteration-binding'
    )
      directWriteTargets.add(write.naming)
  }
  const isDirectAssignmentTarget = (node: ts.Node): boolean => directWriteTargets.has(node)
  // The JS binder adds expando-owner identifiers to a library symbol's
  // declarations. They describe these runtime writes, not a new value binding.
  // Keep only names on the shared write-address spine; a source declaration
  // that really shadows the binding remains outside the standard identity.
  const writtenAddressNames = new Set<ts.Identifier>()
  for (const write of reachableWrites) {
    let address = write.propertyAccess ?? write.naming
    while (address !== null) {
      const current = unwrapErasedExpression(address)
      if (ts.isIdentifier(current)) {
        writtenAddressNames.add(current)
        break
      }
      if (ts.isPropertyAccessExpression(current) && ts.isIdentifier(current.name)) writtenAddressNames.add(current.name)
      if (!ts.isPropertyAccessExpression(current) && !ts.isElementAccessExpression(current)) break
      address = current.expression
    }
  }
  const nodes: ts.Node[] = []
  for (const file of files) {
    if (file.isDeclarationFile) continue
    const collect = (node: ts.Node): void => {
      if (unenteredBlocks.has(node) || absentHostBranch(node)) return
      nodes.push(node)
      if (reachable.memberIsPruned(node)) return
      ts.forEachChild(node, collect)
    }
    for (const statement of reachableStatementsOf(file)) collect(statement)
  }
  // `ts.isExpression` is a pure SYNTAX-KIND test: `Identifier` is one shared
  // node kind between value and type positions, so it answers `true` for the
  // `globalThis` naming a dotted TYPE too -- the qualifier of a
  // `ts.QualifiedName` (a `globalThis.ResponseInit` type annotation, as a
  // library may spell it). A `QualifiedName` navigates a
  // NAMESPACE to look up a type member; it never asks what `globalThis` is AS
  // A VALUE, so `checker.getTypeAtLocation` on the qualifier answers `any` --
  // and an `any` `intrinsicGlobalType` makes `isTypeAssignableTo(x,
  // intrinsicGlobalType)` succeed for every host binding whatsoever,
  // authenticating every one of them (`isAuthenticatedEquivalentGlobal`) as
  // the global object itself. That was the whole of a false
  // `Buffer.from`/`Buffer.isBuffer`/`Buffer.alloc` "opaque or global method
  // receiver" wildcard on a program where nothing reachable reads
  // `globalThis` as a value, but one library file spells `init?:
  // globalThis.ResponseInit`, and this loop took that type-only occurrence as
  // its evidence of the real thing.
  //
  // A bare `typeof globalThis` type QUERY (a host global script's `var global:
  // typeof globalThis`) is not the same hazard and must NOT be excluded the
  // same way: `typeof X` has to resolve `X` as a value to build its type, so
  // `getTypeAtLocation` on a `TypeQueryNode`'s `exprName` answers with
  // `globalThis`'s real object type, and it is the ONLY node this program's
  // `window`/`global` alias tests seed `intrinsicGlobalType` from -- neither
  // alias is itself read as a value anywhere reachable in those fixtures, so
  // excluding the type query too made `intrinsicGlobalThis` stay `null` and
  // silently cleared their fail-closed expectation.
  const namesDottedTypeRatherThanValue = (identifier: ts.Identifier): boolean => ts.isQualifiedName(identifier.parent)
  let intrinsicGlobalThis: ts.Identifier | null = null
  const abruptWriteExclusions = new WeakMap<ts.Expression, boolean>()
  const abruptHostExcludesEffect = (site: ts.Expression): boolean => {
    if (trustSeed.rejectedCallableProofs.has(site)) return false
    const known = abruptWriteExclusions.get(site)
    if (known !== undefined) return known
    const proof = invocationLedger.capture(() => sourceValueSessionOf(checker, flow).abruptHostPredecessorExcludes(site))
    abruptWriteExclusions.set(site, proof.value)
    if (proof.value) retainRequirements(site, proof.requirements)
    return proof.value
  }
  for (const node of nodes) {
    if (!ts.isExpression(node)) continue
    const current = unwrapErasedExpression(node)
    if (!ts.isIdentifier(current) || namesDottedTypeRatherThanValue(current) || !names.isIntrinsicGlobalThis(current)) continue
    intrinsicGlobalThis = current
    break
  }
  const intrinsicGlobalType = intrinsicGlobalThis ? checker.getTypeAtLocation(intrinsicGlobalThis) : null
  if (process.env['GEA_DEBUG_GLOBAL_MUTATION'] && intrinsicGlobalThis) {
    const file = intrinsicGlobalThis.getSourceFile()
    const at = file.getLineAndCharacterOfPosition(intrinsicGlobalThis.getStart(file))
    process.stderr.write(
      `[INTRINSIC-GLOBALTHIS] ${file.fileName}:${at.line + 1} ${intrinsicGlobalThis.text} type=${checker.typeToString(intrinsicGlobalType!)}\n`
    )
  }
  const declarationOfIntrinsicGlobalMember = (key: string, location: ts.Node): DeclarationId | null => {
    const symbol = intrinsicGlobalType ? checker.getPropertyOfType(intrinsicGlobalType, key) : undefined
    return symbol ? identities.symbolValueDeclarationId(symbol, location) : null
  }

  // An import binding is an ALIAS, not a cell: `import { audioContext } from
  // '@geastack/core'` binds live to the exporting module's own declaration,
  // and no write in this program can target the specifier itself. The flow
  // index files the initializer write under that exporting declaration, so a
  // census that stops at the `ImportSpecifier` sees a name with no writes and
  // no ambience, and every host object reached through a package import
  // (which is every one an app reaches) lost its representation there.
  const importedValueDeclarationOf = (expression: ts.Expression): ts.Node | null => {
    if (!ts.isIdentifier(expression)) return null
    const symbol = checker.getSymbolAtLocation(expression)
    if (!symbol || (symbol.flags & ts.SymbolFlags.Alias) === 0) return null
    const aliased = actualSymbol(symbol)
    return aliased ? identities.valueDeclarationOfSymbol(aliased) : null
  }
  const bindingOf = (expression: ts.Expression): ts.Node | null => {
    const current = unwrapErasedExpression(expression)
    const declaration = flow.targetOf(current)?.declaration ?? null
    if (declaration && (ts.isImportSpecifier(declaration) || ts.isImportClause(declaration))) {
      return importedValueDeclarationOf(current) ?? declaration
    }
    return declaration
  }
  const isAuthenticatedEquivalentGlobal = (expression: ts.Expression): boolean => {
    if (!intrinsicGlobalType) return false
    const current = unwrapErasedExpression(expression)
    if (!ts.isIdentifier(current)) return false
    const symbol = checker.getSymbolAtLocation(current)
    const declaration = symbol ? identities.symbolValueDeclarationId(symbol, current) : null
    if (declaration === null || !hostBindings.has(declaration)) return false
    const type = checker.getTypeAtLocation(current)
    return checker.isTypeAssignableTo(type, intrinsicGlobalType)
  }
  const isProvenGlobalObject = (expression: ts.Expression): boolean =>
    isIntrinsicGlobalThis(expression, names) || isAuthenticatedEquivalentGlobal(expression)
  const equivalentGlobalMemberKeys = new Set<string>()
  if (intrinsicGlobalThis && intrinsicGlobalType) {
    for (const symbol of checker.getPropertiesOfType(intrinsicGlobalType)) {
      const declaration = identities.symbolValueDeclarationId(symbol, intrinsicGlobalThis)
      if (declaration === null || !hostBindings.has(declaration)) continue
      const type = checker.getTypeOfSymbolAtLocation(symbol, intrinsicGlobalThis)
      if (checker.isTypeAssignableTo(type, intrinsicGlobalType)) equivalentGlobalMemberKeys.add(symbol.name)
    }
  }

  /**
   * Whether `file` is PROVABLY strict-mode code, by the two facts the spec
   * actually grounds strictness in -- never by assuming a `.ts` extension
   * means it.
   *
   * Module code (`ECMAScript Language: Strict Mode Code`) is unconditionally
   * strict, with no directive needed: `ts.isExternalModule` is the checker's
   * own "does this file have a top-level `import`/`export`" answer, so it is
   * the same fact the runtime uses to decide the file's own module-ness.
   * A file with neither is a SCRIPT and is sloppy unless it opens with its
   * own `'use strict'` directive prologue -- runtime polyfill files that
   * install globals are often exactly this: deliberately-authored scripts,
   * not modules, so they must NOT be read as strict just because the rest of
   * the program is ESM.
   *
   * This is a per-FILE answer, not a per-function one: a function-level
   * `'use strict'` prologue inside an already-sloppy script would also make
   * that one function strict, but skipping that case only keeps the OLD
   * (fail-closed) answer for it, which is sound either way -- there is no
   * direction in which ignoring it makes this predicate say "strict" when a
   * function is not.
   */
  const sourceFileStrictness = new Map<ts.SourceFile, boolean>()
  const fileHasUseStrictPrologue = (file: ts.SourceFile): boolean => {
    for (const statement of file.statements) {
      if (!ts.isExpressionStatement(statement) || !ts.isStringLiteralLike(statement.expression)) break
      if (statement.expression.text === 'use strict') return true
    }
    return false
  }
  const sourceFileIsProvablyStrict = (file: ts.SourceFile): boolean => {
    const known = sourceFileStrictness.get(file)
    if (known !== undefined) return known
    const strict = ts.isExternalModule(file) || fileHasUseStrictPrologue(file)
    sourceFileStrictness.set(file, strict)
    return strict
  }

  /**
   * Whether ANY reachable `.call`/`.apply`/`.bind`/`Reflect.apply` site could
   * hand the global object to a callee as an EXPLICIT receiver argument.
   *
   * Strict mode removes `this`-substitution only for a call that supplies no
   * receiver at all -- `fn()` inside a strict function gets `this === undefined`,
   * never the global object. It does nothing to a call that names a receiver
   * explicitly, so `fn.call(globalThis)` / `fn.apply(globalThis)` /
   * `fn.bind(globalThis)()` / `Reflect.apply(fn, globalThis, args)` really do
   * bind `this` to the global object inside `fn`'s body even though `fn` is
   * strict. The bare-`this` rule below (`mayAliasGlobal`'s seeding of a
   * `this` token with no enumerated receivers) is sound only if NO such site
   * exists anywhere the program can reach: a `this` token cannot itself see
   * which caller supplied it, so one genuine finding anywhere has to disable
   * the rule for every `this`, not just the one call it was found at.
   *
   * Deliberately syntactic and computed ONCE, before the alias-graph census
   * below runs. `isProvenGlobalObject` needs only identifier/type facts that
   * already exist at this point in the file -- asking the alias graph itself
   * "is this argument the global object" would be a cycle, because that graph
   * is what a `this` token's own seed (which this answer gates) helps build.
   */
  const globalReceiverMethodNames: ReadonlySet<string> = new Set(['call', 'apply', 'bind'])
  const expressionMayNameGlobal = (expression: ts.Expression): boolean => {
    let found = false
    const visit = (node: ts.Node): void => {
      if (found) return
      if (ts.isIdentifier(node) && isProvenGlobalObject(node)) {
        found = true
        return
      }
      ts.forEachChild(node, visit)
    }
    visit(expression)
    return found
  }
  let anyCallSiteMayBindThisToGlobal = false
  for (const node of nodes) {
    if (anyCallSiteMayBindThisToGlobal || !ts.isCallExpression(node)) continue
    const callee = unwrapErasedExpression(node.expression)
    if (!ts.isPropertyAccessExpression(callee) && !ts.isElementAccessExpression(callee)) continue
    const key = staticKeyOf(callee)
    const owner = unwrapErasedExpression(callee.expression)
    // `Reflect.apply(target, thisArgument, argumentsList)` names its receiver
    // in argument position 1, not 0 -- checked first so a literal `Reflect`
    // spelling of `.apply` is never misread as the generic `X.apply(receiver)`
    // shape below, which would ask the wrong argument.
    const receiverArgumentIndex =
      key === 'apply' && ts.isIdentifier(owner) && owner.text === 'Reflect'
        ? 1
        : key !== null && globalReceiverMethodNames.has(key)
          ? 0
          : null
    if (receiverArgumentIndex === null) continue
    const receiverArgument = node.arguments[receiverArgumentIndex]
    if (receiverArgument && expressionMayNameGlobal(receiverArgument)) anyCallSiteMayBindThisToGlobal = true
  }

  type MutatorPath =
    | 'Object.assign'
    | 'Object.defineProperties'
    | 'Object.defineProperty'
    | 'Object.setPrototypeOf'
    | 'Reflect.setPrototypeOf'
    | 'Reflect.defineProperty'
    | 'Reflect.deleteProperty'
    | 'Reflect.set'
  type MutatorFact = MutatorPath | 'UNKNOWN'
  const mutatorPaths: ReadonlySet<string> = new Set<MutatorPath>([
    'Object.assign',
    'Object.defineProperties',
    'Object.defineProperty',
    'Object.setPrototypeOf',
    'Reflect.setPrototypeOf',
    'Reflect.defineProperty',
    'Reflect.deleteProperty',
    'Reflect.set'
  ])
  const mutatorSpellingOf = (expression: ts.Expression): { readonly path: MutatorPath; readonly owner: ts.Identifier } | null => {
    const current = unwrapErasedExpression(expression)
    if (!ts.isPropertyAccessExpression(current) && !ts.isElementAccessExpression(current)) return null
    const key = staticKeyOf(current)
    const owner = unwrapErasedExpression(current.expression)
    if (key === null || !ts.isIdentifier(owner) || (owner.text !== 'Object' && owner.text !== 'Reflect')) return null
    const path = `${owner.text}.${key}`
    return mutatorPaths.has(path) ? { path: path as MutatorPath, owner } : null
  }
  const isStandardLibrarySymbol = (symbol: ts.Symbol | undefined): boolean => {
    if (!symbol) return false
    const actual = (symbol.flags & ts.SymbolFlags.Alias) !== 0 ? checker.getAliasedSymbol(symbol) : symbol
    const declarations = actual.declarations ?? []
    // An INTERFACE declared outside the library is an augmentation: it adds
    // members to the type and cannot change which value the name is bound to.
    // This compiler ships one -- `indexable.d.ts` augments `String`, and the
    // same shape reaches every intrinsic a plugin or a host declaration file
    // extends -- so requiring EVERY declaration to be a library one answered
    // false for `String` itself. `String( key )` then read as a call to a
    // callee this census cannot name, and an unauthenticated call's arguments
    // taint the intrinsic prototypes their component reaches: one `String( x )`
    // anywhere in a program took `Object` with it, and every proof that asks
    // whether `Object.getOwnPropertyDescriptor` is intact answered no.
    return (
      declarations.some((declaration) => declaration.getSourceFile().hasNoDefaultLib) &&
      declarations.every(
        (declaration) =>
          declaration.getSourceFile().hasNoDefaultLib ||
          ts.isInterfaceDeclaration(declaration) ||
          (ts.isIdentifier(declaration) && writtenAddressNames.has(declaration))
      )
    )
  }
  const hasStandardLibraryDeclaration = (symbol: ts.Symbol): boolean =>
    (symbol.declarations ?? []).some((declaration) => declaration.getSourceFile().hasNoDefaultLib)
  const isStandardLibraryDeclaration = (declaration: ts.Declaration | undefined): boolean =>
    !!declaration && declaration.getSourceFile().hasNoDefaultLib
  const actualSymbol = (symbol: ts.Symbol | undefined): ts.Symbol | null => {
    if (!symbol) return null
    return (symbol.flags & ts.SymbolFlags.Alias) !== 0 ? checker.getAliasedSymbol(symbol) : symbol
  }
  const authenticatedNativeConstructorSymbol = (symbol: ts.Symbol | null): boolean =>
    !!symbol && [...nativeConstructorSymbols].some((candidate) => actualSymbol(candidate) === symbol)
  type IntrinsicConstructor = ts.Symbol
  const canonicalConstructors = new Map<ts.Symbol, IntrinsicConstructor>()
  const canonicalConstructorIds = new Set<DeclarationId>()
  const admitIntrinsicConstructor = (symbol: ts.Symbol | null, location: ts.Node): void => {
    if (!symbol) return
    // Console's ambient declarations can merge across the DOM and Node
    // libraries. Track writes through its aliases even in that case, without
    // treating the added overloads as standard library implementations.
    const ambientConsole =
      symbol.name === 'console' &&
      isStandardLibraryDeclaration(symbol.valueDeclaration) &&
      symbol.declarations?.every((d) => d.getSourceFile().isDeclarationFile)
    if (!ambientConsole && !isStandardLibrarySymbol(symbol)) return
    const type = checker.getTypeOfSymbolAtLocation(symbol, location)
    // Call-only factories and namespace objects own replaceable members too;
    // their aliases must participate in the same mutation authority as constructors.
    if (
      ambientConsole ||
      type.getConstructSignatures().length > 0 ||
      symbol.name === 'Reflect' ||
      symbol.name === 'Symbol' ||
      symbol.name === 'JSON' ||
      symbol.name === 'Math'
    ) {
      canonicalConstructors.set(symbol, symbol)
      const declaration = identities.symbolValueDeclarationId(symbol, location)
      if (declaration !== null) canonicalConstructorIds.add(declaration)
    }
  }
  if (intrinsicGlobalThis && intrinsicGlobalType) {
    for (const symbol of checker.getPropertiesOfType(intrinsicGlobalType))
      admitIntrinsicConstructor(actualSymbol(symbol), intrinsicGlobalThis)
  }
  // Authenticate declaration identities even without a globalThis reference.
  for (const node of nodes) {
    if (ts.isIdentifier(node)) admitIntrinsicConstructor(actualSymbol(checker.getSymbolAtLocation(node)), node)
  }
  const intrinsicConstructorSeedOf = (expression: ts.Expression): IntrinsicConstructor | null => {
    const current = unwrapErasedExpression(expression)
    if (ts.isIdentifier(current)) {
      const symbol = actualSymbol(checker.getSymbolAtLocation(current))
      return symbol ? (canonicalConstructors.get(symbol) ?? null) : null
    }
    if (!ts.isPropertyAccessExpression(current) && !ts.isElementAccessExpression(current)) return null
    if (!isIntrinsicGlobalThis(current.expression, names)) return null
    const key = staticKeyOf(current)
    if (key === null) return null
    const symbol = actualSymbol(
      ts.isPropertyAccessExpression(current)
        ? checker.getSymbolAtLocation(current.name)
        : checker.getPropertyOfType(checker.getTypeAtLocation(current.expression), key)
    )
    return symbol ? (canonicalConstructors.get(symbol) ?? null) : null
  }
  const constructorAliases = new Map<ts.Node, Set<IntrinsicConstructor>>()
  const constructorDependents = new Map<ts.Node, Set<ts.Node>>()
  const pendingConstructorFacts: { readonly declaration: ts.Node; readonly constructor: IntrinsicConstructor }[] = []
  let pendingConstructorIndex = 0
  const addConstructorFact = (declaration: ts.Node, constructor: IntrinsicConstructor): void => {
    let facts = constructorAliases.get(declaration)
    if (!facts) {
      facts = new Set<IntrinsicConstructor>()
      constructorAliases.set(declaration, facts)
    }
    if (facts.has(constructor)) return
    facts.add(constructor)
    pendingConstructorFacts.push({ declaration, constructor })
  }
  const projectedIntrinsicConstructorOf = (source: ts.Expression, name: ts.PropertyName): IntrinsicConstructor | null => {
    if (!isIntrinsicGlobalThis(source, names)) return null
    const key = staticPropertyName(name)
    if (key === null) return null
    const symbol = actualSymbol(checker.getPropertyOfType(checker.getTypeAtLocation(source), key))
    return symbol ? (canonicalConstructors.get(symbol) ?? null) : null
  }
  for (const node of nodes) {
    if (ts.isVariableDeclaration(node) && ts.isObjectBindingPattern(node.name) && node.initializer) {
      for (const element of node.name.elements) {
        if (element.dotDotDotToken || !ts.isIdentifier(element.name)) continue
        const property = element.propertyName ?? element.name
        if (ts.isObjectBindingPattern(property) || ts.isArrayBindingPattern(property)) continue
        const constructor = projectedIntrinsicConstructorOf(node.initializer, property)
        const declaration = bindingOf(element.name)
        if (constructor && declaration) addConstructorFact(declaration, constructor)
      }
      continue
    }
    let target: ts.Expression | null = null
    let value: ts.Expression | null = null
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
      target = node.name
      value = node.initializer
    } else if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      ts.isIdentifier(unwrapErasedExpression(node.left))
    ) {
      target = unwrapErasedExpression(node.left)
      value = node.right
    }
    if (!target || !value) continue
    const targetDeclaration = bindingOf(target)
    if (targetDeclaration === null) continue
    const seed = intrinsicConstructorSeedOf(value)
    if (seed) {
      addConstructorFact(targetDeclaration, seed)
      continue
    }
    const source = unwrapErasedExpression(value)
    if (!ts.isIdentifier(source)) continue
    const sourceDeclaration = bindingOf(source)
    if (sourceDeclaration === null) continue
    const dependents = constructorDependents.get(sourceDeclaration)
    if (dependents) dependents.add(targetDeclaration)
    else constructorDependents.set(sourceDeclaration, new Set([targetDeclaration]))
  }
  while (pendingConstructorIndex < pendingConstructorFacts.length) {
    const { declaration, constructor } = pendingConstructorFacts[pendingConstructorIndex++]!
    for (const dependent of constructorDependents.get(declaration) ?? []) addConstructorFact(dependent, constructor)
  }
  const constructorFactsOf = (expression: ts.Expression): ReadonlySet<IntrinsicConstructor> => {
    const seed = intrinsicConstructorSeedOf(expression)
    if (seed) return new Set([seed])
    const current = unwrapErasedExpression(expression)
    if (!ts.isIdentifier(current)) return new Set()
    const declaration = bindingOf(current)
    return declaration === null ? new Set() : (constructorAliases.get(declaration) ?? new Set())
  }
  // Namespace intrinsics also own mutable members. The constructor alias
  // census above identifies the receiver even through a local alias.
  // The owner records the key; an existing member it names is replaced whole.
  const taintIntrinsicMember = (target: ts.Expression, keys: readonly MutationKey[], site: ts.Expression, solvedBulk = false): void => {
    const facts = constructorFactsOf(target)
    if (facts.size === 0) {
      // A merged or host-owned surface may lack a canonical constructor
      // identity. Its solved bulk keys still invalidate trust; absence from
      // the constructor alias table is not proof that the write is harmless.
      if (solvedBulk && isIntrinsicSurface(target)) deferReflectiveWrite(target, keys, 'surface')
      return
    }
    for (const [symbol, name] of canonicalConstructors) {
      if (!facts.has(name)) continue
      const owner = identities.symbolValueDeclarationId(symbol, target)
      const type = checker.getTypeOfSymbolAtLocation(symbol, target)
      for (const key of keys) {
        noteWritten(key, target)
        if (owner !== null) writeIntrinsicKeyAt(owner, key, site, 'namespace receiver')
        const members =
          key.kind === 'prefix'
            ? type.getProperties().filter((one) => one.name.startsWith(key.prefix))
            : key.kind === 'name'
              ? [type.getProperty(key.name)]
              : []
        for (const member of members) {
          const declaration = member ? identities.symbolDeclarationId(member) : null
          if (declaration !== null) tainted.taintObject(declaration, everyKey, site)
        }
      }
    }
  }
  const authenticatedIntrinsicMutatorOf = (expression: ts.Expression): MutatorPath | null => {
    const spelling = mutatorSpellingOf(expression)
    if (!spelling) return null
    if (!isStandardLibrarySymbol(checker.getSymbolAtLocation(spelling.owner))) return null
    const current = unwrapErasedExpression(expression)
    const memberSymbol = ts.isPropertyAccessExpression(current)
      ? checker.getSymbolAtLocation(current.name)
      : checker.getPropertyOfType(checker.getTypeAtLocation(spelling.owner), spelling.path.slice(spelling.path.indexOf('.') + 1))
    return isStandardLibrarySymbol(memberSymbol) ? spelling.path : null
  }
  const authenticatedIntrinsicOverwriteOf = (expression: ts.Expression): MutatorPath | null => {
    const current = unwrapErasedExpression(expression)
    if (!ts.isPropertyAccessExpression(current) && !ts.isElementAccessExpression(current)) return null
    const key = staticKeyOf(current)
    if (key === null) return null
    const memberSymbol = ts.isPropertyAccessExpression(current)
      ? checker.getSymbolAtLocation(current.name)
      : checker.getPropertyOfType(checker.getTypeAtLocation(current.expression), key)
    if (!isStandardLibrarySymbol(memberSymbol)) return null
    for (const constructor of constructorFactsOf(current.expression)) {
      const path = `${constructor.name}.${key}`
      if (mutatorPaths.has(path)) return path as MutatorPath
    }
    return null
  }
  const intrinsicOverwrites = new Set<MutatorPath>()
  for (const node of nodes) {
    if ((!ts.isPropertyAccessExpression(node) && !ts.isElementAccessExpression(node)) || !isDirectAssignmentTarget(node)) continue
    const path = authenticatedIntrinsicOverwriteOf(node)
    if (path) intrinsicOverwrites.add(path)
  }
  // The reflective READERS: each answers a fact about, or a member of, its
  // first argument and writes nothing to it. A target handed to one is read
  // exactly as `target[key]` reads it, which `benignGlobalPosition` already
  // admits, so the global object passed there has not escaped into data.
  const readerPaths: ReadonlySet<string> = new Set([
    'Reflect.get',
    'Reflect.has',
    'Reflect.getOwnPropertyDescriptor',
    'Object.getOwnPropertyDescriptor',
    'Object.hasOwn'
  ])
  const readerOverwrites = new Set<string>()
  for (const node of nodes) {
    if ((!ts.isPropertyAccessExpression(node) && !ts.isElementAccessExpression(node)) || !isDirectAssignmentTarget(node)) continue
    const key = staticKeyOf(node)
    if (key === null) continue
    for (const constructor of constructorFactsOf(node.expression)) {
      const path = `${constructor.name}.${key}`
      if (readerPaths.has(path)) readerOverwrites.add(path)
    }
  }
  /** Whether `expression` is an authenticated, never-overwritten intrinsic reflective reader. */
  const isIntrinsicReader = (expression: ts.Expression): boolean => {
    const current = unwrapErasedExpression(expression)
    if (!ts.isPropertyAccessExpression(current) && !ts.isElementAccessExpression(current)) return false
    const key = staticKeyOf(current)
    const owner = unwrapErasedExpression(current.expression)
    if (key === null || !ts.isIdentifier(owner) || (owner.text !== 'Object' && owner.text !== 'Reflect')) return false
    const path = `${owner.text}.${key}`
    if (!readerPaths.has(path) || readerOverwrites.has(path)) return false
    if (!isStandardLibrarySymbol(checker.getSymbolAtLocation(owner))) return false
    const memberSymbol = ts.isPropertyAccessExpression(current)
      ? checker.getSymbolAtLocation(current.name)
      : checker.getPropertyOfType(checker.getTypeAtLocation(owner), key)
    return isStandardLibrarySymbol(memberSymbol)
  }
  const intrinsicMutatorOf = (expression: ts.Expression): MutatorPath | null => {
    const path = authenticatedIntrinsicMutatorOf(expression)
    if (!path) return null
    return intrinsicOverwrites.has(path) ? null : path
  }

  /**
   * This census does not infer object identity from a spelling or a structural
   * type.  It can, however, use the representation policy already authenticated
   * by the frontend: a primitive has no object identity, and a native receiver
   * has a carrier which is distinct from the process-wide global object.
   *
   * The proof is deliberately only admitted at an intrinsic call/construct
   * boundary.  A value merely *annotated* as `string` or `Uint8Array` can still
   * have reached that cell through `any`; its ordinary value-flow edges remain
   * authoritative and an opaque source still fails closed.
   */
  /**
   * The argument positions of a call into a bodiless ambient function -- a
   * host native -- whose declared parameter type is primitive, with that type.
   *
   * Such a native receives its arguments across the host boundary as the
   * declared types: a `number` parameter is a scalar there, whatever cell the
   * argument was read out of, because the call converts it (or refuses) on
   * the way in. What the native can reach through that argument is what a
   * primitive of that type reaches -- its own wrapper's prototype chain, which
   * `prototypeNamesOf` already models -- not the alias component of the cell
   * it was read from. Charging the component instead stamped `every` onto each
   * intrinsic prototype the component had been merged with, `Map.prototype`
   * among them, for every `x` and `width` handed to a `readPixels`-style
   * native, and refused obligations no native could touch.
   *
   * An argument whose own type is primitive as well reaches nothing at all
   * (`primitiveArgumentReachesNothing` below).
   */
  const NO_SCALAR_POSITIONS: ReadonlyMap<number, ts.Type> = new Map()
  const hostNativeScalarParametersOf = (call: ts.CallExpression): ReadonlyMap<number, ts.Type> => {
    if (call.arguments.some(ts.isSpreadElement)) return NO_SCALAR_POSITIONS
    const signature = checker.getResolvedSignature(call)
    const declaration = signature?.declaration
    if (!signature || !declaration || !isBodilessAmbientFunction(declaration)) return NO_SCALAR_POSITIONS
    const positions = new Map<number, ts.Type>()
    signature.parameters.forEach((parameter, position) => {
      const declared = parameter.valueDeclaration
      if (!declared || !ts.isParameter(declared) || declared.dotDotDotToken) return
      const type = checker.getTypeOfSymbolAtLocation(parameter, call)
      if (primitiveResult(type)) positions.set(position, type)
    })
    return positions
  }
  const primitiveResult = (type: ts.Type): boolean => {
    if (type.isUnion()) return type.types.every(primitiveResult)
    const primitive =
      ts.TypeFlags.StringLike |
      ts.TypeFlags.NumberLike |
      ts.TypeFlags.BooleanLike |
      ts.TypeFlags.BigIntLike |
      ts.TypeFlags.ESSymbolLike |
      ts.TypeFlags.Null |
      ts.TypeFlags.Undefined |
      ts.TypeFlags.Void |
      ts.TypeFlags.Never
    return (type.flags & primitive) !== 0 && (type.flags & ~primitive) === 0
  }
  // A type parameter carries no identity of its own: a value typed `T extends
  // Component` is whatever its constraint admits, and an unconstrained `T` is
  // `unknown`, which proves nothing. Answer for the constraint, never for the
  // parameter -- `representedObjectResult` used to lump `TypeParameter` in
  // with `any`, which made `new component()` behind `component: new () => T`
  // an opaque receiver and one `instance.render()` a wildcard over every host
  // binding in the program.
  const constraintOf = (type: ts.Type): ts.Type | null => {
    if ((type.flags & ts.TypeFlags.TypeParameter) === 0) return null
    const constraint = checker.getBaseConstraintOfType(type)
    return constraint && constraint !== type && (constraint.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) === 0 ? constraint : null
  }
  // The authenticated native receivers are fixed for one census: their
  // resolved symbols, declarations and declared types are computed once, not
  // per question. `size` guards a caller that grows the set after the fact.
  // A type's mayBeAuthenticatedNativeSurface answer is a pure relation of the
  // checker: asked per expression, it was the same pair of relations for every
  // expression of one type.
  const mayBeAuthenticatedNativeSurfaceAnswers = new Map<ts.Type, boolean>()
  let nativeReceiverFacts: {
    readonly size: number
    readonly symbols: ReadonlySet<ts.Symbol>
    readonly declarations: ReadonlySet<ts.Declaration>
    readonly declaredTypes: readonly ts.Type[]
  } | null = null
  const nativeReceiverFactsOf = (): NonNullable<typeof nativeReceiverFacts> => {
    if (nativeReceiverFacts?.size === nativeReceiverSymbols.size) return nativeReceiverFacts
    const symbols = new Set<ts.Symbol>()
    const declarations = new Set<ts.Declaration>()
    const declaredTypes: ts.Type[] = []
    for (const candidate of nativeReceiverSymbols) {
      for (const declaration of candidate.declarations ?? []) declarations.add(declaration)
      const symbol = actualSymbol(candidate)
      if (!symbol) continue
      symbols.add(symbol)
      declaredTypes.push(checker.getDeclaredTypeOfSymbol(symbol))
    }
    mayBeAuthenticatedNativeSurfaceAnswers.clear()
    return (nativeReceiverFacts = { size: nativeReceiverSymbols.size, symbols, declarations, declaredTypes })
  }
  const nativeResult = (type: ts.Type, location: ts.Node): boolean => {
    // `null`/`undefined` in the union is not the global object -- it is not
    // ANY object, native or otherwise -- so it must not force the whole union
    // to answer "not proven native" the way an unauthenticated member
    // correctly does. Before this, `NativeHostContext | null` (the
    // checker's own type for a host-context field at every call the compiler had not already
    // null-narrowed) answered `false` here on the strength of the `null`
    // member alone, even though the SAME symbol, read at a narrowed site with
    // type `NativeHostContext`, already authenticates. Allowing a
    // primitive member (which is what `null`/`undefined` are, per
    // `primitiveResult`'s mask) to satisfy its own slot mirrors the identical
    // allowance `objectResult`/`representedObjectResult` already make below --
    // and stays fail-closed for the case that allowance exists to guard: `any`
    // is not in `primitiveResult`'s mask and has no registered native symbol,
    // so a union containing `any` still answers `false` here, same as before.
    if (type.isUnion()) return type.types.every((member) => primitiveResult(member) || nativeResult(member, location))
    if (type.isIntersection()) return type.types.some((member) => nativeResult(member, location))
    const constraint = constraintOf(type)
    if (constraint) return nativeResult(constraint, location)
    const symbol = actualSymbol(type.aliasSymbol ?? type.getSymbol())
    const declaration = symbol ? identities.symbolDeclarationId(symbol, location) : null
    if ((declaration !== null && nativeReceiverDeclarations.has(declaration)) || (!!symbol && nativeReceiverFactsOf().symbols.has(symbol)))
      return true
    if (!symbol) return false
    const authenticated = nativeReceiverFactsOf().declarations
    return (symbol.declarations ?? []).some((candidate) => authenticated.has(candidate))
  }
  const objectResult = (type: ts.Type): boolean => {
    if (type.isUnion()) return type.types.every((member) => primitiveResult(member) || objectResult(member))
    const constraint = constraintOf(type)
    if (constraint) return objectResult(constraint)
    if (
      (type.flags & ts.TypeFlags.Object) === 0 ||
      (type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown | ts.TypeFlags.TypeParameter)) !== 0
    ) {
      return false
    }
    return (
      !intrinsicGlobalType ||
      !checker.isTypeAssignableTo(type, intrinsicGlobalType) ||
      !checker.isTypeAssignableTo(intrinsicGlobalType, type)
    )
  }
  const representedObjectResult = (type: ts.Type): boolean => {
    if (type.isUnion()) return type.types.every((member) => primitiveResult(member) || representedObjectResult(member))
    // `any` is assignable to `readonly any[]`, so every array-like question
    // below answers YES for it -- and an `any` result would publish `object`,
    // the very provenance claim that says "this value is not the global
    // object". A dynamic result proves nothing about identity; it is the case
    // the fail-closed answer exists for.
    const constraint = constraintOf(type)
    if (constraint) return representedObjectResult(constraint)
    if ((type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown | ts.TypeFlags.TypeParameter)) !== 0) return false
    if (checker.isArrayLikeType(type) || checker.isTupleType(type) || checker.getIndexTypeOfType(type, ts.IndexKind.Number) !== undefined) {
      return true
    }
    const symbol = type.aliasSymbol ?? type.getSymbol()
    return !!symbol?.declarations?.some(
      (declaration) =>
        (ts.isClassDeclaration(declaration) || ts.isClassExpression(declaration)) && !declaration.getSourceFile().isDeclarationFile
    )
  }
  const mayBeAuthenticatedNativeSurface = (type: ts.Type): boolean => {
    if ((type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown | ts.TypeFlags.TypeParameter)) !== 0) return false
    const { declaredTypes } = nativeReceiverFactsOf()
    const known = mayBeAuthenticatedNativeSurfaceAnswers.get(type)
    if (known !== undefined) return known
    const answer = declaredTypes.some(
      (declared) => checker.isTypeAssignableTo(type, declared) || checker.isTypeAssignableTo(declared, type)
    )
    mayBeAuthenticatedNativeSurfaceAnswers.set(type, answer)
    return answer
  }
  const memberSymbolOf = (expression: ts.PropertyAccessExpression | ts.ElementAccessExpression): ts.Symbol | null => {
    if (ts.isPropertyAccessExpression(expression)) return actualSymbol(checker.getSymbolAtLocation(expression.name))
    const key = staticKeyOf(expression)
    return key === null ? null : actualSymbol(checker.getPropertyOfType(checker.getTypeAtLocation(expression.expression), key))
  }
  // A write through an erased alias can miss the checker's member symbol.
  // The inferred fallback cannot authenticate that name through such a write.
  const unresolvedMemberWrites = tainted.unresolvedMemberWrites
  const freshNativeMemberOf = (expression: ts.PropertyAccessExpression | ts.ElementAccessExpression): ts.Symbol | null => {
    const key = staticKeyOf(expression)
    if (key === null) return null
    const receiver = publishedTypeAt(expression.expression)
    if (!nativeResult(receiver, expression.expression)) return null
    const member = actualSymbol(checker.getPropertyOfType(checker.getNonNullableType(receiver), key))
    return symbolReturnsFreshOrdinaryObject(member ?? undefined) ? member : null
  }
  let sourceDefinedOrWrittenPropertyNames: Set<string> | null = null
  const exclusiveFreshNativeMembers = new Map<string, boolean>()
  const exclusiveOrdinaryNativeMembers = new Map<string, boolean>()
  const exclusiveIndexedHostNativeMembers = new Map<string, boolean>()
  const isRegisteredOrdinaryHostType = (type: ts.Type): boolean => {
    const present = checker.getNonNullableType(type)
    if (present.isUnion()) return present.types.length > 0 && present.types.every(isRegisteredOrdinaryHostType)
    if (
      (present.flags &
        (ts.TypeFlags.StringLike |
          ts.TypeFlags.NumberLike |
          ts.TypeFlags.BooleanLike |
          ts.TypeFlags.BigIntLike |
          ts.TypeFlags.ESSymbolLike |
          ts.TypeFlags.Null |
          ts.TypeFlags.Undefined |
          ts.TypeFlags.Void |
          ts.TypeFlags.Never)) !==
      0
    )
      return true
    const symbol = present.getSymbol()
    const decl = symbol && identities.symbolDeclarationId(symbol)
    if (present.getCallSignatures().length !== 0 || present.getConstructSignatures().length !== 0) return false
    if (decl && nativeReceiverDeclarations.has(decl)) return true
    if (
      symbol &&
      symbol.declarations &&
      symbol.declarations.length > 0 &&
      symbol.declarations.every((d) => d.getSourceFile().isDeclarationFile) &&
      (!intrinsicGlobalType || !checker.isTypeAssignableTo(intrinsicGlobalType, present)) &&
      present.getStringIndexType() === undefined &&
      present.getNumberIndexType() === undefined &&
      checker.getPropertiesOfType(present).length > 0
    )
      return true
    if (
      symbol &&
      /^(?:ArrayBuffer|ArrayBufferView|SharedArrayBuffer|DataView|Uint8Array|Int8Array|Uint16Array|Int16Array|Uint32Array|Int32Array|Float32Array|Float64Array|Uint8ClampedArray|BigInt64Array|BigUint64Array|ReadableStream|Blob|FormData|URLSearchParams)$/.test(
        symbol.getName()
      )
    )
      return true
    return false
  }
  const isIndexedHostCollectionSymbol = (symbol: ts.Symbol): boolean => {
    for (const declaration of symbol.declarations ?? []) {
      if (!ts.isMethodSignature(declaration) && !ts.isMethodDeclaration(declaration)) return false
      const signature = checker.getSignatureFromDeclaration(declaration)
      if (!signature) return false
      const returned = checker.getNonNullableType(signature.getReturnType())
      const element = checker.getIndexTypeOfType(returned, ts.IndexKind.Number)
      if (!element || !isRegisteredOrdinaryHostType(element)) return false
    }
    return (symbol.declarations?.length ?? 0) > 0
  }
  const isOrdinaryHostPropertySymbol = (symbol: ts.Symbol): boolean => {
    for (const declaration of symbol.declarations ?? []) {
      if (!ts.isPropertySignature(declaration) && !ts.isPropertyDeclaration(declaration)) return false
      if (!isRegisteredOrdinaryHostType(checker.getTypeOfSymbolAtLocation(symbol, declaration))) return false
    }
    return (symbol.declarations?.length ?? 0) > 0
  }
  const exclusiveOrdinaryHostProperties = new Map<string, boolean>()
  const exclusiveOrdinaryHostProperty = (key: string): boolean => {
    if (
      dynamicCodeCalleeExists() ||
      unresolvedMemberWrites.has(key) ||
      keySetTouches(tainted.surfaceKeys, { names: [key] }) ||
      keySetTouches(visitWrittenKeys.surfaceKeys, { names: [key] })
    )
      return false
    const cached = exclusiveOrdinaryHostProperties.get(key)
    if (cached !== undefined) return cached
    if (sourceDefinedOrWrittenPropertyNames === null) exclusiveFreshNativeMember(key)
    if (sourceDefinedOrWrittenPropertyNames?.has(key)) {
      exclusiveOrdinaryHostProperties.set(key, false)
      return false
    }
    let found = false
    let foundNonHost = false
    const scanDecl = (node: ts.Node): void => {
      if (foundNonHost) return
      if (
        (ts.isMethodSignature(node) || ts.isPropertySignature(node) || ts.isMethodDeclaration(node) || ts.isPropertyDeclaration(node)) &&
        (ts.isIdentifier(node.name) || ts.isStringLiteralLike(node.name)) &&
        node.name.text === key
      ) {
        const symbol = checker.getSymbolAtLocation(node.name)
        if (symbol && isOrdinaryHostPropertySymbol(symbol)) found = true
        else foundNonHost = true
        return
      }
      ts.forEachChild(node, scanDecl)
    }
    for (const file of declarationFiles) {
      if (foundNonHost) break
      scanDecl(file)
    }
    const ok = found && !foundNonHost
    exclusiveOrdinaryHostProperties.set(key, ok)
    return ok
  }
  const isOrdinaryHostResultSymbol = (symbol: ts.Symbol, allowOrdinaryHostResult: boolean): boolean => {
    if (symbolReturnsFreshOrdinaryObject(symbol)) return true
    if (!allowOrdinaryHostResult) return false
    if (symbolReturnsOrdinaryObjectOrNull(symbol)) return true
    for (const declaration of symbol.declarations ?? []) {
      if (!ts.isMethodSignature(declaration) && !ts.isMethodDeclaration(declaration)) return false
      const signature = checker.getSignatureFromDeclaration(declaration)
      if (!signature) return false
      if (!isRegisteredOrdinaryHostType(signature.getReturnType())) return false
    }
    return (symbol.declarations?.length ?? 0) > 0
  }
  const exclusiveFreshNativeMember = (key: string, allowOrdinaryHostResult = false, indexedElement = false): boolean => {
    if (
      unresolvedMemberWrites.has(key) ||
      keySetTouches(tainted.surfaceKeys, { names: [key] }) ||
      keySetTouches(visitWrittenKeys.surfaceKeys, { names: [key] })
    )
      return false
    const cache = indexedElement
      ? exclusiveIndexedHostNativeMembers
      : allowOrdinaryHostResult
        ? exclusiveOrdinaryNativeMembers
        : exclusiveFreshNativeMembers
    const cached = cache.get(key)
    if (cached !== undefined) return cached
    if (sourceDefinedOrWrittenPropertyNames === null) {
      sourceDefinedOrWrittenPropertyNames = new Set<string>()
      const recordName = (name: ts.PropertyName | undefined): void => {
        if (!name) return
        if (ts.isIdentifier(name) || ts.isStringLiteralLike(name) || ts.isNumericLiteral(name))
          sourceDefinedOrWrittenPropertyNames!.add(name.text)
      }
      const scan = (node: ts.Node): void => {
        if (reachable.memberIsPruned(node)) return
        if (
          ts.isPropertyAssignment(node) ||
          ts.isShorthandPropertyAssignment(node) ||
          ts.isMethodDeclaration(node) ||
          ts.isGetAccessorDeclaration(node) ||
          ts.isSetAccessorDeclaration(node) ||
          ts.isPropertyDeclaration(node)
        ) {
          recordName(node.name)
        } else if (
          ts.isBinaryExpression(node) &&
          node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
          node.operatorToken.kind <= ts.SyntaxKind.LastAssignment
        ) {
          const left = unwrapErasedExpression(node.left)
          if (ts.isPropertyAccessExpression(left)) sourceDefinedOrWrittenPropertyNames!.add(left.name.text)
          else if (ts.isElementAccessExpression(left) && ts.isStringLiteralLike(left.argumentExpression))
            sourceDefinedOrWrittenPropertyNames!.add(left.argumentExpression.text)
        }
        ts.forEachChild(node, scan)
      }
      for (const file of files) if (!file.isDeclarationFile) for (const statement of reachableStatementsOf(file)) scan(statement)
    }
    if (sourceDefinedOrWrittenPropertyNames.has(key)) {
      cache.set(key, false)
      return false
    }
    let foundFresh = false
    let foundNonFresh = false
    const scanDecl = (node: ts.Node): void => {
      if (foundNonFresh) return
      if (
        (ts.isMethodSignature(node) || ts.isPropertySignature(node) || ts.isMethodDeclaration(node) || ts.isPropertyDeclaration(node)) &&
        (ts.isIdentifier(node.name) || ts.isStringLiteralLike(node.name)) &&
        node.name.text === key
      ) {
        const symbol = checker.getSymbolAtLocation(node.name)
        if (
          symbol &&
          (indexedElement
            ? isIndexedHostCollectionSymbol(symbol)
            : isOrdinaryHostResultSymbol(symbol, allowOrdinaryHostResult) &&
              (nativeResult(checker.getTypeAtLocation(node.parent), node) ||
                sourceNativeGlobalMemberName(
                  checker,
                  flow,
                  key,
                  (member, receiver) =>
                    sourceNativeGlobalOf(flow, receiver)?.nativeCarrierHasSingletonIdentity === true && member === symbol
                )))
        )
          foundFresh = true
        else foundNonFresh = true
        return
      }
      ts.forEachChild(node, scanDecl)
    }
    for (const file of declarationFiles) {
      if (foundNonFresh) break
      scanDecl(file)
    }
    const ok = foundFresh && !foundNonFresh
    cache.set(key, ok)
    return ok
  }
  const isDefinitelyNumericElementKey = (expression: ts.PropertyAccessExpression | ts.ElementAccessExpression): boolean => {
    if (!ts.isElementAccessExpression(expression)) return false
    // The key reader consumes the settled physical type and complete finite
    // key proof. A second checker-only test loses inferred numeric parameters.
    return keyReader
      .keysOfKeyExpression(expression.argumentExpression)
      .every((key) => key.kind === 'numeric' || (key.kind === 'name' && String(Number(key.name)) === key.name))
  }
  /** Stock factory provenance, rather than a unique-symbol checker spelling,
   * keeps private symbol writes separate from named intrinsic replacement.
   * Factory integrity is discharged by the shared final census fixed point.
   */
  const isDefinitelyProgramSymbolElementKey = (expression: ts.PropertyAccessExpression | ts.ElementAccessExpression): boolean =>
    ts.isElementAccessExpression(expression) && isProgramSymbolKeyExpression(expression.argumentExpression)
  const overwrittenIntrinsicSymbols = new Set<ts.Symbol>()
  // Every declaration of an overwritten symbol, so `intrinsicSymbolIsOverwritten`
  // asks of a symbol's own declarations rather than scanning every assignment
  // target of the program on each question.
  const overwrittenDeclarations = new Set<ts.Declaration>()
  const overwriteIntrinsicSymbol = (symbol: ts.Symbol, site: ts.Expression): void => {
    overwrittenIntrinsicSymbols.add(symbol)
    if (
      symbolReturnsFreshOrdinaryObject(symbol) ||
      symbol.declarations?.some((declaration) => isAmbientDeclaration(declaration) && declarationCanDescribeAbsentHostMember(declaration))
    ) {
      const member = identities.symbolDeclarationId(symbol)
      if (member !== null) tainted.taintObject(member, everyKey, site)
    }
    for (const declaration of symbol.declarations ?? []) overwrittenDeclarations.add(declaration)
  }
  const propertyKeyDomains = createPropertyKeyDomains(checker, flow, flowSiteIsReachable, publishedTypeAt)
  // A computed key set, with Object.prototype's possible enumerable keys
  // added when it leans on them; its assumptions are checked at the end.
  let inheritedObjectPrototypeKeys = false
  const computedKeyRequirements = new Map<ts.Expression, Set<IntrinsicProtocolRequirement>>()
  const lexicalHostKeyUpperBound = process.env.GEA_HOST_COMPUTED_KEY_LEXICAL_UPPER_BOUND === '1'
  const retainComputedKeyRequirements = (key: ts.Expression, requirements: readonly IntrinsicProtocolRequirement[]): void => {
    if (requirements.length === 0) return
    let retained = computedKeyRequirements.get(key)
    if (!retained) computedKeyRequirements.set(key, (retained = new Set()))
    for (const requirement of requirements) retained.add(requirement)
  }
  const keyReader = createMutationKeyReader(
    checker,
    (key) => {
      if (trustSeed.rejectedComputedKeyProofs.has(key)) return null
      const upperBound = (): ReturnType<CensusComputedKeysOf> => {
        if (!lexicalHostKeyUpperBound || flow.hasComputedAccessorName) return null
        const access = key.parent
        if (!access || !ts.isElementAccessExpression(access) || access.argumentExpression !== key) return null
        const left = outermostErasureOf(access)
        const write = left.parent
        if (!ts.isBinaryExpression(write) || write.left !== left || write.operatorToken.kind !== ts.SyntaxKind.EqualsToken) return null
        const bounds = computedKeysOf(key, 'lexical-upper-bound')
        if (!bounds) return null
        const inherited = trustSeed.objectPrototypeKeys
        if (bounds.inheritsObjectPrototypeKeys && (inherited.every || inherited.numeric || inherited.programSymbols)) return null
        const ordinary = (name: string): boolean =>
          name !== '__proto__' &&
          name !== 'prototype' &&
          name !== 'globalThis' &&
          !hostAccessorNames.has(name) &&
          !flow.accessorNames.has(name)
        if (![...bounds.keys].every(ordinary) || (bounds.inheritsObjectPrototypeKeys && ![...inherited.names].every(ordinary))) return null
        // This is a conservative write inventory. It can taint an extra
        // key, but it never replaces the exact computed-key query for IR.
        return bounds
      }
      const answer = upperBound() ?? computedKeysOf(key)
      if (!answer) {
        if (ts.isIdentifier(unwrapErasedExpression(key)) && dynamicCodeCalleeExists()) return null
        const direct = privateDirectStringPropertyKeysOf(checker, flow, key)
        if (direct) return direct.map(keyOfName)
        const prefixed = sourcePrefixedPropertyKey(checker, flow, key)
        if (
          !prefixed ||
          'globalThis'.startsWith(prefixed.prefix) ||
          'prototype'.startsWith(prefixed.prefix) ||
          [...hostAccessorNames].some((name) => name.startsWith(prefixed.prefix))
        )
          return null
        const prefix: MutationKey = { kind: 'prefix', prefix: prefixed.prefix }
        return prefixed.possiblyUndefined ? [prefix, namedKey('undefined')] : [prefix]
      }
      const keys = [...answer.keys].map(keyOfName)
      if (answer.inheritsObjectPrototypeKeys) {
        const inherited = trustSeed.objectPrototypeKeys
        // No finite result consumes this proof when every inherited key
        // is possible, so a change to its assumptions cannot require a replay.
        if (inherited.every) return null
        inheritedObjectPrototypeKeys = true
        for (const name of inherited.names) keys.push(keyOfName(name))
        if (inherited.numeric) keys.push(numericKeys)
        if (inherited.programSymbols) keys.push(programSymbolKeys)
      }
      retainComputedKeyRequirements(key, answer.requirements)
      return keys
    },
    publishedTypeAt,
    (key) => {
      if (trustSeed.rejectedComputedKeyProofs.has(key)) return false
      const origin = programSymbolOriginOf(key, {
        checker,
        isStandardLibraryDeclaration: (declaration) => declaration.getSourceFile().hasNoDefaultLib
      })
      if (origin === null) return false
      retainComputedKeyRequirements(key, origin.requirements)
      return true
    }
  )
  /** The names a computed read of the intrinsic global object can select, when the key set is closed and holds only names. */
  const globalReadKeysOf = (access: ts.PropertyAccessExpression | ts.ElementAccessExpression, owner: ts.Expression): string[] | null => {
    if (!ts.isElementAccessExpression(access) || staticKeyOf(access) !== null || !isIntrinsicGlobalThis(owner, names)) return null
    const keyNames: string[] = []
    for (const key of keyReader.keysOfKeyExpression(access.argumentExpression)) {
      if (key.kind !== 'name') return null
      keyNames.push(key.name)
    }
    return keyNames.length > 0 ? keyNames : null
  }
  /**
   * `globalField('navigator')`, where `globalField(name)` returns
   * `globalThis[name]`: the call's result is the global's `navigator` slot,
   * not every slot every other call of the helper reads. One shared return
   * node merges `globalField('window')` -- the global object itself -- into
   * every caller's result, so a context-free link made each `nav.method()` a
   * possibly-global receiver. Only the exact shape: the returned read is keyed
   * by the callee's own never-reassigned parameter, in a module body (strict,
   * so `arguments` cannot alias it), and this call passes a string literal.
   */
  const callSiteGlobalReadKeysOf = (call: ts.CallExpression, returned: ts.Expression): readonly string[] | null => {
    const access = unwrapErasedExpression(returned)
    if (!ts.isElementAccessExpression(access) || staticKeyOf(access) !== null) return null
    if (!isIntrinsicGlobalThis(unwrapErasedExpression(access.expression), names)) return null
    const key = unwrapErasedExpression(access.argumentExpression)
    if (!ts.isIdentifier(key)) return null
    const parameter = bindingOf(key)
    if (!parameter || !ts.isParameter(parameter) || parameter.dotDotDotToken || parameter.initializer || !ts.isIdentifier(parameter.name))
      return null
    const owner = parameter.parent
    let enclosing: ts.Node | undefined = access.parent
    while (enclosing && !ts.isFunctionLike(enclosing)) enclosing = enclosing.parent
    if (!ts.isFunctionLike(owner) || enclosing !== owner) return null
    if (!ts.isExternalModule(owner.getSourceFile())) return null
    if (flow.writesToDeclaration(parameter).some((write) => write.slot === 'whole' && write.edge !== 'call-argument')) return null
    const index = owner.parameters.indexOf(parameter)
    if (call.arguments.slice(0, index + 1).some(ts.isSpreadElement)) return null
    const actual = call.arguments[index]
    const literal = actual === undefined ? undefined : unwrapErasedExpression(actual)
    return literal !== undefined && ts.isStringLiteralLike(literal) ? [literal.text] : null
  }
  const linkReturnedValue = (call: ts.Expression, returned: ts.Expression, node: ValueNode): void => {
    const keys = ts.isCallExpression(call) ? callSiteGlobalReadKeysOf(call, returned) : null
    if (keys === null) return link(valueNodeOf(returned), node)
    const read = unwrapErasedExpression(returned) as ts.ElementAccessExpression
    for (const key of keys) select(valueNodeOf(read.expression), key, node)
  }
  /** The keys an intrinsic mutator call writes on its target, from syntax alone. */
  const staticMutatorKeys = (call: ts.CallExpression, mutator: MutatorPath): readonly MutationKey[] => {
    if (
      mutator === 'Object.defineProperty' ||
      mutator === 'Reflect.defineProperty' ||
      mutator === 'Reflect.set' ||
      mutator === 'Reflect.deleteProperty'
    )
      return keyReader.keysOfKeyExpression(call.arguments[1])
    if (mutator !== 'Object.assign' && mutator !== 'Object.defineProperties') return [everyKey]
    const keys: MutationKey[] = []
    for (const source of mutator === 'Object.assign' ? call.arguments.slice(1) : call.arguments.slice(1, 2)) {
      const current = unwrapErasedExpression(source)
      if (!ts.isObjectLiteralExpression(current)) return [everyKey]
      for (const property of current.properties) {
        if (ts.isSpreadAssignment(property)) return [everyKey]
        keys.push(...keyReader.keysOfPropertyName(property.name))
      }
    }
    return keys
  }
  const computedIntrinsicKeys = new Set<PropertyKeyDomain>()
  const intrinsicSymbolIsOverwritten = (symbol: ts.Symbol): boolean => {
    if (trustSeed.names.has(symbol.name)) return true
    if (overwrittenIntrinsicSymbols.has(symbol)) return true
    if ([...computedIntrinsicKeys].some((domain) => propertyKeyDomains.mayName(domain, symbol.name))) return true
    const overwritten = (symbol.declarations ?? []).some((declaration) => overwrittenDeclarations.has(declaration))
    if (!overwritten) trustedIntrinsicNames.add(symbol.name)
    return overwritten
  }
  let allIntrinsicTrustInvalidated = trustSeed.all
  /**
   * Did the program assign to a member of an intrinsic SURFACE -- `Object.keys = f`?
   *
   * This is deliberately narrower than `overwrittenIntrinsicSymbols`, which
   * holds every assignment target in the program (`this.foo = x` and
   * `array.length = 0` are both in it, and `length` is a lib symbol). The
   * question a static callee selection depends on is only whether reflection
   * itself was replaced: `global-this-host-bindings.test.ts`'s "own-key
   * reflection dependencies revoke source slot closure after method
   * replacement" states it as exactly `Object.keys = replacement`.
   *
   * `isIntrinsicSurface` is the wrong instrument for it: that predicate is
   * true of every NATIVE host object as well, so a library's `_ctx.<slot> = v`
   * on a realized native host context object set this on the first frame
   * that program drew. Replacing a slot on a host object says nothing about
   * whether `Object.keys` still answers own keys.
   */
  let intrinsicSurfaceMemberReplaced = false
  /**
   * Is `x.k = v` writing through a STANDARD GLOBAL -- `Object`, `Reflect`,
   * `Array.prototype` -- rather than through some object the program owns?
   *
   * The walk is to the base identifier so `Object.prototype.k = v` answers the
   * same as `Object.k = v`; `globalThis.Object = v` is the global object
   * itself, which `isProvenGlobalObject` names.
   */
  const replacesStandardGlobalMember = (receiver: ts.Expression): boolean => {
    const current = unwrapErasedExpression(receiver)
    if (isProvenGlobalObject(current)) return true
    if (ts.isPropertyAccessExpression(current) || ts.isElementAccessExpression(current))
      return replacesStandardGlobalMember(current.expression)
    if (!ts.isIdentifier(current)) return false
    const symbol = actualSymbol(checker.getSymbolAtLocation(current))
    return !!symbol && hasStandardLibraryDeclaration(symbol)
  }
  const restoresIntrinsicExtension = (target: ts.PropertyAccessExpression, value: ts.Expression): boolean => {
    if (!ts.isIdentifier(value) || !ts.isIdentifier(target.expression) || dynamicCodeCalleeExists()) return false
    const snapshot = bindingOf(value)
    if (!snapshot || !ts.isVariableDeclaration(snapshot) || !snapshot.initializer) return false
    const read = unwrapErasedExpression(snapshot.initializer)
    if (!ts.isPropertyAccessExpression(read) || read.name.text !== target.name.text || !ts.isIdentifier(read.expression)) return false
    const builtin = actualSymbol(checker.getSymbolAtLocation(target.expression))
    if (
      !builtin ||
      !hasStandardLibraryDeclaration(builtin) ||
      actualSymbol(checker.getSymbolAtLocation(read.expression)) !== builtin ||
      intrinsicSymbolIsOverwritten(builtin)
    )
      return false
    const statement = snapshot.parent.parent
    if (!ts.isVariableStatement(statement) || !ts.isBlock(statement.parent)) return false
    const block = statement.parent
    const owner = ts.findAncestor(statement, ts.isFunctionLike)
    if (!owner || ts.findAncestor(target, ts.isFunctionLike) !== owner) return false
    if (
      ts.findAncestor(target, (node) => (node === block ? 'quit' : ts.isIterationStatement(node, false))) ||
      ts.findAncestor(target, (node) => (node === owner ? 'quit' : ts.isWithStatement(node)))
    )
      return false
    const enclosing = ts.findAncestor(target, (node) => node.parent === block)
    if (!enclosing || !ts.isStatement(enclosing) || block.statements.indexOf(enclosing) <= block.statements.indexOf(statement)) return false
    // Descendants can execute before the restore even when spelled later.
    // A write in the same activation after it is immaterial to the capture.
    return !flow
      .writesToDeclaration(snapshot)
      .some(
        (write) =>
          write.slot === 'whole' &&
          write.site !== snapshot &&
          (ts.findAncestor(write.site, ts.isFunctionLike) !== owner ||
            (write.site.getStart() >= snapshot.end && write.site.getStart() < target.getStart()))
      )
  }
  const invalidateAllIntrinsicTrust = (node: ts.Node): void => {
    if (process.env['GEA_DEBUG_GLOBAL_MUTATION'] && !allIntrinsicTrustInvalidated) {
      const file = node.getSourceFile()
      const position = file.getLineAndCharacterOfPosition(node.getStart(file))
      process.stderr.write(
        `${file.fileName}:${position.line + 1}:${position.character + 1}: invalidates all intrinsic trust: ${node.getText(file)}\n`
      )
    }
    allIntrinsicTrustInvalidated = true
  }
  let dynamicCodeCalleeAnswer: boolean | null = null
  const dynamicCodeCalleeExists = (): boolean => {
    if (dynamicCodeCalleeAnswer !== null) return dynamicCodeCalleeAnswer
    dynamicCodeCalleeAnswer = false
    for (const node of nodes) {
      if (!ts.isIdentifier(node) || (node.text !== 'eval' && node.text !== 'Function')) continue
      let operand: ts.Expression = node
      while (ts.isExpression(operand.parent) && unwrapErasedExpression(operand.parent) === node) operand = operand.parent
      const invoked = (ts.isCallExpression(operand.parent) || ts.isNewExpression(operand.parent)) && operand.parent.expression === operand
      if (invoked) {
        dynamicCodeCalleeAnswer = true
        break
      }
    }
    return dynamicCodeCalleeAnswer
  }
  /** A local write immediately before a containing statement dominates reads
   * in that statement, provided no later or captured write can replace it. */
  const freshLocalStoredBefore = (read: ts.Identifier, declaration: ts.VariableDeclaration): ts.Expression | null => {
    const owner = ts.findAncestor(read.parent, ts.isFunctionLike)
    if (
      !owner ||
      ts.findAncestor(declaration.parent, ts.isFunctionLike) !== owner ||
      ts.findAncestor(read.parent, (node) => (node === owner ? 'quit' : ts.isWithStatement(node))) ||
      dynamicCodeCalleeExists()
    )
      return null
    for (let child: ts.Node = read; child !== owner; child = child.parent) {
      const block = child.parent
      if (!ts.isBlock(block) || !ts.isStatement(child)) continue
      const previous = block.statements[block.statements.indexOf(child) - 1]
      if (!previous) continue
      let stored: ts.Expression
      if (
        ts.isVariableStatement(previous) &&
        previous.declarationList.declarations.length === 1 &&
        previous.declarationList.declarations[0] === declaration &&
        declaration.initializer
      ) {
        stored = declaration.initializer
      } else if (ts.isExpressionStatement(previous)) {
        const assignment = unwrapErasedExpression(previous.expression)
        if (
          !ts.isBinaryExpression(assignment) ||
          assignment.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
          !ts.isIdentifier(assignment.left) ||
          bindingOf(assignment.left) !== declaration
        )
          continue
        stored = assignment.right
      } else continue
      const value = unwrapErasedExpression(stored)
      if (!ts.isObjectLiteralExpression(value) && !ts.isArrayLiteralExpression(value)) return null
      if (
        flow
          .writesToDeclaration(declaration)
          .some(
            (write) =>
              write.slot === 'whole' &&
              (ts.findAncestor(write.site, ts.isFunctionLike) !== owner ||
                (write.site.getStart() >= previous.end && write.site.getStart() < block.end))
          )
      )
        return null
      return value
    }
    return null
  }
  // Structural compatibility cannot turn a fresh allocation into an existing
  // host object: {} is assignable to almost every native interface. Follow
  // every reachable whole-cell write before using that conservative type test.
  const freshLiteralOrigin = seededOriginSolver<ts.Expression>((expression) => {
    const current = unwrapErasedExpression(expression)
    if (ts.isObjectLiteralExpression(current)) return { seed: true, admitted: true, dependencies: [] }
    if (ts.isConditionalExpression(current)) return { seed: false, admitted: true, dependencies: [current.whenTrue, current.whenFalse] }
    const declaration = ts.isIdentifier(current) ? bindingOf(current) : null
    const stored =
      ts.isIdentifier(current) && declaration && ts.isVariableDeclaration(declaration) ? freshLocalStoredBefore(current, declaration) : null
    if (stored) return { seed: true, admitted: true, dependencies: [] }
    if (
      !declaration ||
      !ts.isVariableDeclaration(declaration) ||
      !ts.isVariableDeclarationList(declaration.parent) ||
      (declaration.parent.flags & ts.NodeFlags.Const) === 0
    )
      return { seed: false, admitted: false, dependencies: [] }
    const writes = flow.writesToDeclaration(declaration).filter((write) => flowSiteIsReachable(write.site) && write.slot === 'whole')
    return {
      seed: false,
      admitted: writes.length > 0 && writes.every((write) => write.value !== null),
      dependencies: writes.flatMap((write) => (write.value === null ? [] : [write.value]))
    }
  })
  const hasFreshLiteralIdentity = (expression: ts.Expression): boolean => freshLiteralOrigin(expression) === 'allocated'
  /**
   * `byType` admits the structural fallback: a receiver whose static type a
   * native receiver type is assignable to, or from, may be that native object
   * (or its intrinsic prototype, which the standard library types as an
   * instance). Without it the answer is identity only -- the global object, a
   * standard-library binding, or a local cell some write fills with one.
   */
  // Defined ahead of every census consumer: `isIntrinsicSurface` asks it while
  // the alias facts below are still being built.
  const completionValuesOf = (declaration: ts.SignatureDeclaration): readonly ts.Expression[] => {
    const summary = callableCompletionSummaryOf(flow, declaration)
    return summary === null ? [] : [...summary.values, ...summary.yields]
  }
  /**
   * What a call resolved to a source method can complete with: the values of
   * that body and of every override a class below its declaring class
   * supplies, since a receiver typed as the declaring class may hold any of
   * them. An abstract declaration contributes no body: an instance of its own
   * class misses the lookup and throws before completing. A class whose
   * `extends` this scan cannot resolve might be a subclass, so it counts. A
   * write to the slot, a non-method member under the name, or a body whose
   * completion this census cannot state leaves the answer unknown (`null`).
   */
  const methodCompletionValues = new Map<ts.MethodDeclaration, readonly ts.Expression[] | null>()
  let programClasses: readonly ts.ClassLikeDeclaration[] | null = null
  const methodFamilyCompletionValuesOf = (declaration: ts.MethodDeclaration): readonly ts.Expression[] | null => {
    const known = methodCompletionValues.get(declaration)
    if (known !== undefined) return known
    const answer = methodFamilyCompletionValuesUncached(declaration)
    methodCompletionValues.set(declaration, answer)
    return answer
  }
  const methodFamilyCompletionValuesUncached = (declaration: ts.MethodDeclaration): readonly ts.Expression[] | null => {
    if ((ts.getCombinedModifierFlags(declaration) & ts.ModifierFlags.Static) !== 0) return null
    const owner = declaration.parent
    const name = declaration.name
    if (!ts.isClassLike(owner) || !(ts.isIdentifier(name) || ts.isPrivateIdentifier(name))) return null
    const slot = checker.getSymbolAtLocation(name)
    if (slot === undefined || flow.writesToSymbol(slot).length > 0) return null
    const family = new Set<ts.ClassLikeDeclaration>([owner])
    const classes = (programClasses ??= nodes.filter(
      (node): node is ts.ClassLikeDeclaration => ts.isClassDeclaration(node) || ts.isClassExpression(node)
    ))
    for (let grew = true; grew;) {
      grew = false
      for (const candidate of classes) {
        if (family.has(candidate)) continue
        const heritage = candidate.heritageClauses?.find((clause) => clause.token === ts.SyntaxKind.ExtendsKeyword)?.types[0]
        if (!heritage) continue
        const extended = actualSymbol(checker.getSymbolAtLocation(unwrapErasedExpression(heritage.expression)))?.valueDeclaration
        if (extended === undefined || !ts.isClassLike(extended) || family.has(extended)) {
          family.add(candidate)
          grew = true
        }
      }
    }
    const values: ts.Expression[] = []
    let implemented = false
    for (const member of family) {
      for (const element of member.members) {
        if (element.name === undefined || !(ts.isIdentifier(element.name) || ts.isPrivateIdentifier(element.name))) continue
        if (element.name.text !== name.text) continue
        if (!ts.isMethodDeclaration(element)) return null
        if ((ts.getCombinedModifierFlags(element) & ts.ModifierFlags.Static) !== 0) continue
        if (element.body === undefined) continue
        const completed = completionValuesOf(element)
        if (completed.length === 0) return null
        implemented = true
        values.push(...completed)
      }
    }
    return implemented ? values : null
  }
  /**
   * Whether a call always completes with an object this program allocated
   * itself -- an object or array literal -- read through const-like locals
   * and further such calls. It asks nothing of the callee's parameters or
   * receiver: a refused invocation (one whose argument forwarding this census
   * could not model) can still be known to return a fresh object, which is
   * neither the global object nor an intrinsic.
   */
  const callReturnsFreshObject = (call: ts.CallExpression, seen: Set<ts.Node>): boolean => {
    if (seen.has(call) || seen.size > 32) return false
    seen.add(call)
    try {
      return callCompletionsAreFresh(call, seen)
    } finally {
      seen.delete(call)
    }
  }
  const callCompletionsAreFresh = (call: ts.CallExpression, seen: Set<ts.Node>): boolean => {
    const declaration = checker.getResolvedSignature(call)?.declaration
    if (declaration === undefined || ts.isJSDocSignature(declaration) || declaration.getSourceFile().isDeclarationFile) return false
    let completions: readonly ts.Expression[] | null = null
    if (ts.isMethodDeclaration(declaration)) completions = methodFamilyCompletionValuesOf(declaration)
    else if (ts.isFunctionDeclaration(declaration) && declaration.body !== undefined && declaration.name !== undefined) {
      // A function's own `return` values are filed under it too; only an
      // assignment to the binding replaces the function.
      const written = flow
        .writesToDeclaration(declaration)
        .some(
          (write) =>
            write.slot === 'whole' &&
            (write.edge === 'identifier-assignment' || write.edge === 'compound-assignment' || write.edge === 'logical-assignment')
        )
      const symbol = checker.getSymbolAtLocation(declaration.name)
      if (!written && symbol !== undefined && (symbol.declarations?.length ?? 0) === 1) completions = completionValuesOf(declaration)
    }
    return completions !== null && completions.length > 0 && completions.every((value) => valueIsFreshObject(value, seen))
  }
  const valueIsFreshObject = (expression: ts.Expression, seen: Set<ts.Node>): boolean => {
    const current = unwrapErasedExpression(expression)
    if (ts.isObjectLiteralExpression(current) || ts.isArrayLiteralExpression(current)) return true
    if (ts.isConditionalExpression(current))
      return valueIsFreshObject(current.whenTrue, seen) && valueIsFreshObject(current.whenFalse, seen)
    if (ts.isCallExpression(current)) return callReturnsFreshObject(current, seen)
    if (!ts.isIdentifier(current)) return false
    const binding = bindingOf(current)
    if (binding === null || !ts.isVariableDeclaration(binding) || seen.has(binding)) return false
    seen.add(binding)
    try {
      const writes = flow.writesToDeclaration(binding).filter((write) => write.slot === 'whole')
      return writes.length > 0 && writes.every((write) => write.value !== null && valueIsFreshObject(write.value, seen))
    } finally {
      seen.delete(binding)
    }
  }
  // Whether any value a binding can hold, through whole-binding writes and
  // `.prototype` reads, is an intrinsic surface. Every test is a property of
  // the node it is asked of, so the answer is reachability: one visited set
  // for the whole walk, not a copy per path (which enumerated every simple
  // path of the alias graph). A walk that found nothing proves nothing
  // reachable from any binding it entered, so those bindings are skipped by
  // later walks of the same kind.
  const surfacelessBindings = [new Set<ts.Node>(), new Set<ts.Node>()]
  const isIntrinsicSurface = (expression: ts.Expression, byType = true): boolean => {
    const seen = new Set<ts.Node>()
    if (surfaceFrom(expression, seen, byType)) return true
    const surfaceless = surfacelessBindings[byType ? 1 : 0]!
    for (const binding of seen) surfaceless.add(binding)
    return false
  }
  const surfaceFrom = (expression: ts.Expression, seen: Set<ts.Node>, byType: boolean): boolean => {
    const current = unwrapErasedExpression(expression)
    if (hasFreshLiteralIdentity(current)) return false
    // A value that is always the program's own fresh allocation (a literal,
    // read through locals and calls whose every runnable body returns one) is
    // that allocation, whatever intrinsic its declared type admits.
    if (valueIsFreshObject(current, new Set())) return false
    if (
      isProvenGlobalObject(current) ||
      (byType &&
        (nativeResult(checker.getTypeAtLocation(current), current) || mayBeAuthenticatedNativeSurface(checker.getTypeAtLocation(current))))
    ) {
      return true
    }
    if (ts.isIdentifier(current)) {
      const symbol = actualSymbol(checker.getSymbolAtLocation(current))
      if (symbol && hasStandardLibraryDeclaration(symbol)) return true
      const declaration = bindingOf(current)
      if (!declaration || seen.has(declaration) || surfacelessBindings[byType ? 1 : 0]!.has(declaration)) return false
      seen.add(declaration)
      return flow
        .writesToDeclaration(declaration)
        .filter((write) => flowSiteIsReachable(write.site) && write.slot === 'whole' && write.value !== null)
        .some((write) => surfaceFrom(write.value!, seen, byType))
    }
    if (!ts.isPropertyAccessExpression(current) && !ts.isElementAccessExpression(current)) return false
    if (staticKeyOf(current) === 'prototype') return surfaceFrom(current.expression, seen, byType)
    const symbol = memberSymbolOf(current)
    return isProvenGlobalObject(current.expression) && !!symbol && hasStandardLibraryDeclaration(symbol)
  }
  // A new property has no pre-existing member symbol to invalidate. Retain
  // the prototype object's identity itself, so absence proofs and inherited
  // descriptor reads observe the same mutation through direct or aliased use.
  const intrinsicPrototypeOrigins = new Map<ts.Expression, readonly DeclarationId[]>()
  const noIntrinsicPrototypes: readonly DeclarationId[] = []
  const intrinsicPrototypesOf = (expression: ts.Expression): readonly DeclarationId[] => {
    const root = unwrapErasedExpression(expression)
    const cached = intrinsicPrototypeOrigins.get(root)
    if (cached) return cached
    const identities = new Set<DeclarationId>()
    const visited = new Set<ts.Node>()
    const pending = [root]
    for (let index = 0; index < pending.length; index++) {
      const current = unwrapErasedExpression(pending[index]!)
      if (visited.has(current)) continue
      visited.add(current)
      const direct = intrinsicPrototypeDeclarationOf(current) ?? intrinsicCallableDeclarationOf(current)
      if (direct !== null) {
        identities.add(direct)
        continue
      }
      if (ts.isConditionalExpression(current)) {
        pending.push(current.whenTrue, current.whenFalse)
        continue
      }
      const declaration = ts.isIdentifier(current) ? bindingOf(current) : null
      if (!declaration || visited.has(declaration)) continue
      visited.add(declaration)
      for (const write of flow.writesToDeclaration(declaration))
        if (flowSiteIsReachable(write.site) && write.slot === 'whole' && write.value !== null) pending.push(write.value)
    }
    const result = identities.size === 0 ? noIntrinsicPrototypes : [...identities]
    intrinsicPrototypeOrigins.set(root, result)
    return result
  }
  const intrinsicPrototypeDeclarationOf = (current: ts.Expression): DeclarationId | null => {
    if (!(ts.isPropertyAccessExpression(current) || ts.isElementAccessExpression(current)) || staticKeyOf(current) !== 'prototype')
      return null
    const owner = unwrapErasedExpression(current.expression)
    const ownerType = checker.getTypeAtLocation(owner)
    const ownerSymbol = actualSymbol(ownerType.getSymbol())
    const ownerDeclaration = ownerSymbol?.valueDeclaration
    if (
      ownerSymbol &&
      ownerDeclaration &&
      ts.isClassDeclaration(ownerDeclaration) &&
      ownerDeclaration.getSourceFile().isDeclarationFile &&
      ownerType.getConstructSignatures().length !== 0
    ) {
      const id = identities.symbolValueDeclarationId(ownerSymbol, owner)
      if (id !== null && hostBindings.has(id)) return id
    }
    if (!isIntrinsicSurface(owner)) return null
    const symbol = memberSymbolOf(current) ?? checker.getPropertyOfType(ownerType, 'prototype')
    return symbol && hasStandardLibraryDeclaration(symbol) ? identities.symbolDeclarationId(symbol) : null
  }
  // A primordial method is itself a mutable Function object. Its own slots
  // participate in the same alias graph as the prototype/namespace that
  // initially owns it; Function.prototype integrity alone cannot guard them.
  const intrinsicCallableDeclarationOf = (expression: ts.Expression): DeclarationId | null => {
    const current = unwrapErasedExpression(expression)
    if (!ts.isPropertyAccessExpression(current) && !ts.isElementAccessExpression(current)) return null
    const holder = unwrapErasedExpression(current.expression)
    if (intrinsicPrototypeDeclarationOf(holder) === null && constructorFactsOf(holder).size === 0) return null
    const symbol = memberSymbolOf(current)
    if (
      symbol === null ||
      !isStandardLibrarySymbol(symbol) ||
      checker.getTypeOfSymbolAtLocation(symbol, current).getCallSignatures().length === 0
    )
      return null
    return identities.symbolDeclarationId(symbol)
  }
  const markIntrinsicPrototypeMutation = (target: ts.Expression): void => {
    for (const id of intrinsicPrototypesOf(target)) tainted.taintObject(id, everyKey, target)
  }
  const markIntrinsicPrototypeKeys = (target: ts.Expression, keys: readonly MutationKey[]): void => {
    for (const id of intrinsicPrototypesOf(target)) for (const key of keys) writeIntrinsicKeyAt(id, key, target, 'intrinsic origin')
  }
  /**
   * A write of an unknown key through a receiver only the STRUCTURAL fallback
   * places on an intrinsic surface -- `obj: Record<string, unknown> =
   * Object.create(null)`, or a `dest: Bag` parameter -- is decided after
   * the alias graph, not here. `Bag`'s `[key: string]: any` accepts every
   * object type, so the type test says yes for every such receiver; only the
   * value's provenance can say no, and the provenance proof
   * (`isFreshProgramObject` below) needs the closed caller frames and source
   * invocation facts this pass runs before. Until then this run assumes the
   * write is harmless, and the census re-runs with every intrinsic distrusted
   * from the start if the proof does not close -- the same fixed point
   * `CensusSeed` already runs for every other assumption made here.
   *
   * A receiver that IS an intrinsic by identity (a standard global, the global
   * object, a cell holding one) is not deferred: nothing downstream could
   * clear it, and a re-run would only cost the time.
   */
  const deferredSurfaceWrites = new Map<ts.Expression, ts.Node>()
  const deferredDescriptorTargets = new Set<ts.Expression>()
  type ReflectiveWrite = { readonly keys: readonly MutationKey[]; readonly surface: boolean; readonly opaque: boolean }
  const deferredReflectiveWrites = new Map<ts.Expression, ReflectiveWrite>()
  const openBulkDestinations = new Map<
    ts.Expression,
    { destination: ts.PropertyAccessExpression | ts.ParameterDeclaration; call: ts.CallExpression }
  >()
  const deferReflectiveWrite = (target: ts.Expression, keys: readonly MutationKey[], kind: 'surface' | 'opaque'): void => {
    if (keys.length === 0) return
    const previous = deferredReflectiveWrites.get(target)
    deferredReflectiveWrites.set(target, {
      keys,
      surface: kind === 'surface' || previous?.surface === true,
      opaque: kind === 'opaque' || previous?.opaque === true
    })
  }
  const isIntrinsicAccessorGetterDescriptorCall = (call: ts.CallExpression): boolean => {
    let current: ts.Node = call
    for (let depth = 0; depth < 4 && current.parent !== undefined; depth++) {
      current = current.parent
      if (ts.isPropertyAccessExpression(current) && current.name.text === 'get')
        return intrinsicAccessorGetterChainOf(checker, current)?.parts.includes(call) === true
    }
    return false
  }
  const invalidateForSurfaceWrite = (receiver: ts.Expression, site: ts.Node): void => {
    if (allIntrinsicTrustInvalidated) return
    if (isIntrinsicSurface(receiver, false)) invalidateAllIntrinsicTrust(site)
    else deferredSurfaceWrites.set(receiver, site)
  }
  /** A proven stock program symbol names no string-resolved member. Its
   * inherited symbol interception remains visible in the program-symbol domain.
   */
  const isProgramSymbolKeyExpression = (expression: ts.Expression | undefined): boolean => {
    if (expression === undefined) return false
    const keys = keyReader.keysOfKeyExpression(expression)
    return keys.length > 0 && keys.every((key) => key.kind === 'program-symbol')
  }
  const watchedGuardedKey = process.env['GEA_GUARDED_KEY_DEBUG']
  const guardedEnumerationKeyDomain = (access: ts.ElementAccessExpression): PropertyKeyDomain | null => {
    const watched = watchedGuardedKey !== undefined && access.getText() === watchedGuardedKey
    const report = (reason: string): null => {
      if (watched) debugSite(access, `guarded enumeration key: ${reason}`)
      return null
    }
    const key = unwrapErasedExpression(access.argumentExpression)
    const parameter = ts.isIdentifier(key) ? bindingOf(key) : null
    if (!parameter || !ts.isParameter(parameter) || trustSeed.rejectedComputedKeyProofs.has(key))
      return report('parameter or census not available')
    const owner = parameter.parent
    const character = testedFirstCharacterOf(access, parameter, bindingOf)
    if (character === null || dynamicCodeCalleeExists() || nodes.some(ts.isWithStatement))
      return report('character guard or lexical closure missing')
    const observesArguments = (node: ts.Node): boolean =>
      (ts.isIdentifier(node) && node.text === 'arguments') || ts.forEachChild(node, observesArguments) === true
    if (observesArguments(owner)) return report('arguments object is observable')
    const direct = ts.isIdentifier(key) ? privateDirectArgumentsOf(checker, flow, parameter, key) : null
    const proof =
      direct === null
        ? invocationLedger.capture(() => sourceValueSessionOf(checker, flow).parameterSourceExpressionsOf(parameter))
        : { value: direct, requirements: [] }
    const isEnumerationKey = (source: ts.Expression): boolean => {
      const value = unwrapErasedExpression(source)
      if (!ts.isIdentifier(value)) return false
      const declaration = bindingOf(value)
      if (!declaration || !ts.isVariableDeclaration(declaration)) return false
      const scope = ts.findAncestor(declaration, ts.isFunctionLike)
      if (!scope || ts.findAncestor(value, ts.isFunctionLike) !== scope) return false
      const writes = flow.writesToDeclaration(declaration).filter((write) => write.slot === 'whole')
      if (writes.length > 0 && writes.every((write) => write.iterationOrigin?.mode === 'keys')) return true
      for (let child: ts.Node = value, parent = value.parent; parent && parent !== scope; child = parent, parent = parent.parent) {
        if (!ts.isForInStatement(parent) || parent.statement !== child) continue
        const head = parent.initializer
        const names = ts.isVariableDeclarationList(head) ? head.declarations.map((entry) => entry.name) : [head]
        if (!names.some((name) => ts.isIdentifier(name) && bindingOf(name) === declaration)) continue
        const body = parent.statement
        return writes.every(
          (write) => ts.findAncestor(write.site, ts.isFunctionLike) === scope && !ts.findAncestor(write.site, (node) => node === body)
        )
      }
      return false
    }
    if (!proof.value?.length || !proof.value.every(isEnumerationKey))
      return watched ? report(`open caller inputs: ${proof.value?.map((source) => source.getText()).join(', ') ?? '(unresolved)'}`) : null
    retainComputedKeyRequirements(key, proof.requirements)
    // A nonempty string owns index zero. An empty string can inherit it,
    // so keep that possible key even when the character check succeeds.
    return {
      kind: 'union',
      members: [
        { kind: 'literal', value: '' },
        { kind: 'concat', left: { kind: 'literal', value: character }, right: { kind: 'unknown' } }
      ]
    }
  }
  const markOverwrittenMember = (target: ts.Expression, key: string | null, site: ts.Expression, keyExpression?: ts.Expression): void => {
    const keys = key === null ? keyReader.keysOfKeyExpression(keyExpression) : [key === '__proto__' ? everyKey : namedKey(key)]
    markIntrinsicPrototypeKeys(target, keys)
    if (key === null) {
      // A computed descriptor key can still name a finite set. Record each
      // member precisely, as for a computed assignment, instead of revoking
      // unrelated intrinsics merely because the argument is not a literal.
      if (keys.every((entry) => entry.kind === 'name' && entry.name !== '__proto__' && entry.name !== 'prototype')) {
        for (const entry of keys) if (entry.kind === 'name') markOverwrittenMember(target, entry.name, site)
        return
      }
      if (!isProgramSymbolKeyExpression(keyExpression) && isIntrinsicSurface(target)) invalidateForSurfaceWrite(target, target)
      return
    }
    const symbol = actualSymbol(checker.getPropertyOfType(checker.getTypeAtLocation(target), key))
    if (symbol) overwriteIntrinsicSymbol(symbol, site)
    else {
      const current = unwrapErasedExpression(target)
      // The key can be new while its receiver is already known. Reflection
      // on a fresh literal changes that allocation's descriptors only.
      if (!ts.isObjectLiteralExpression(current) && !ts.isArrayLiteralExpression(current)) tainted.noteUnresolvedMemberWrite(key, target)
    }
  }
  for (const node of nodes) {
    if (ts.isIdentifier(node) && isDirectAssignmentTarget(node)) {
      const symbol = actualSymbol(checker.getSymbolAtLocation(node))
      if (symbol) overwriteIntrinsicSymbol(symbol, node)
      continue
    }
    if ((ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) && isDirectAssignmentTarget(node)) {
      if (abruptHostExcludesEffect(node)) continue
      const actualKeys = keyReader.keysOfAccess(node)
      // The reader represents an unknown key with `every`. An empty set
      // means no execution of this write can name a property.
      if (actualKeys.length === 0) continue
      markIntrinsicPrototypeKeys(node.expression, actualKeys)
      // Replacing a prototype or intrinsic callable invalidates the old
      // slot value's identity at this exact source operation.
      markIntrinsicPrototypeMutation(node)
      // `delete Math.SQRT2` reaches here too (`isDirectAssignmentTarget` treats
      // a delete operand as a write, correctly, so the key itself still gets
      // tainted above). But `intrinsicSurfaceMemberReplaced` asks a narrower
      // question than "was some key written": did reflection's own callee
      // selection stop meaning anything, which is only true when a member is
      // REPLACED WITH A NEW VALUE a call could resolve to instead -- the
      // `Object.keys = replacement` shape this flag's own doc names. A delete
      // does not substitute a new body for anything to call; the member is
      // just gone (a non-configurable one, like `Math.SQRT2`, throws instead,
      // never even completing the removal). Counting it here made ANY delete
      // through ANY standard global -- `delete Math.SQRT2`, nothing to do
      // with reflection -- invalidate `intrinsicReflectionIsIntact()` for the
      // WHOLE program, which made every source call's closure proof refuse,
      // which stamped `every` on every intrinsic those calls' arguments could
      // reach, including `Object.prototype` from an argument as settled as
      // `Math` -- so `isAuthenticatedObjectTag` refused `Object.prototype
      // .toString.call(x)` and it fell to a dynamic property read on a boxed
      // native handle with no field dispatcher: a certified program that
      // aborts at run time (`static-intrinsic-reflection.runtime.js`).
      const symbol = memberSymbolOf(node) ?? freshNativeMemberOf(node)
      // An ambient augmentation describes a host extension without making it
      // a standard library callable.
      const extension =
        symbol === null ||
        symbol.declarations?.every(
          (declaration) => declaration.getSourceFile().isDeclarationFile && !isStandardLibraryDeclaration(declaration)
        )
      // A declared global extension can also live in a module's ambient
      // global augmentation. Initializing it to an empty ordinary object
      // introduces no callable. Keep recording the write and its exact key.
      const emptyGlobalInitializer =
        ts.isPropertyAccessExpression(node) &&
        ts.isIdentifier(node.expression) &&
        isProvenGlobalObject(node.expression) &&
        symbol?.declarations?.some((declaration) => ts.isVariableDeclaration(declaration)) === true &&
        symbol.declarations.every(
          (declaration) =>
            ts.isVariableDeclaration(declaration) &&
            !isStandardLibraryDeclaration(declaration) &&
            ts.findAncestor(
              declaration,
              (ancestor) => ts.isModuleDeclaration(ancestor) && (ancestor.flags & ts.NodeFlags.GlobalAugmentation) !== 0
            ) !== undefined
        ) &&
        node.name.text !== '__proto__' &&
        node.name.text !== 'prototype' &&
        !hostAccessorNames.has(node.name.text) &&
        !flow.accessorNames.has(node.name.text) &&
        ts.isBinaryExpression(node.parent) &&
        node.parent.left === node &&
        node.parent.operatorToken.kind === ts.SyntaxKind.QuestionQuestionEqualsToken &&
        ts.isObjectLiteralExpression(node.parent.right) &&
        node.parent.right.properties.length === 0
      const preservesExtensionCallables =
        extension &&
        ts.isPropertyAccessExpression(node) &&
        ts.isIdentifier(node.expression) &&
        node.name.text !== '__proto__' &&
        node.name.text !== 'prototype' &&
        !hostAccessorNames.has(node.name.text) &&
        !flow.accessorNames.has(node.name.text) &&
        ts.isBinaryExpression(node.parent) &&
        node.parent.left === node &&
        node.parent.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
        (() => {
          const value = unwrapErasedExpression(node.parent.right)
          return isVacuousOrigin(flow, value) || restoresIntrinsicExtension(node, value)
        })()
      // Clearing an extension or restoring its captured value
      // introduces no new callable. The key still changes property presence
      // or descriptors, and remains in the normal mutation census.
      if (
        !ts.isDeleteExpression(node.parent) &&
        !emptyGlobalInitializer &&
        !preservesExtensionCallables &&
        replacesStandardGlobalMember(node.expression)
      ) {
        if (!intrinsicSurfaceMemberReplaced && process.env['GEA_DEBUG_GLOBAL_MUTATION'])
          debugSite(node, 'first intrinsic surface replacement invalidates reflection trust')
        intrinsicSurfaceMemberReplaced = true
      }
      const writtenKey = staticKeyOf(node)
      if (symbol === null) {
        for (const key of actualKeys) {
          if (key.kind === 'name') tainted.noteUnresolvedMemberWrite(key.name, node)
        }
      }
      if (symbol) overwriteIntrinsicSymbol(symbol, node)
      else if (
        writtenKey === null &&
        !isDefinitelyNumericElementKey(node) &&
        !isDefinitelyProgramSymbolElementKey(node) &&
        isIntrinsicSurface(node.expression)
      ) {
        if (actualKeys.length > 0 && actualKeys.every((key) => key.kind !== 'every')) {
          for (const key of actualKeys) {
            if (key.kind === 'prefix') {
              computedIntrinsicKeys.add({ kind: 'concat', left: { kind: 'literal', value: key.prefix }, right: { kind: 'unknown' } })
              continue
            }
            if (key.kind !== 'name') continue
            const member = actualSymbol(checker.getPropertyOfType(checker.getTypeAtLocation(node.expression), key.name))
            if (member) overwriteIntrinsicSymbol(member, node)
          }
          continue
        }
        const domain = ts.isElementAccessExpression(node)
          ? (guardedEnumerationKeyDomain(node) ?? propertyKeyDomains.of(node.argumentExpression))
          : null
        // A prototype replacement can affect every method, regardless of its
        // name. Other computed writes invalidate only the names they can reach.
        if (domain === null || propertyKeyDomains.mayName(domain, '__proto__') || propertyKeyDomains.mayName(domain, 'prototype'))
          invalidateForSurfaceWrite(node.expression, node)
        else computedIntrinsicKeys.add(domain)
      }
      continue
    }
    if (!ts.isCallExpression(node)) continue
    const mutator = intrinsicMutatorOf(node.expression)
    const target = node.arguments[0]
    if (!mutator || !target) continue
    if (mutator !== 'Object.assign' && mutator !== 'Object.defineProperties')
      markIntrinsicPrototypeKeys(target, staticMutatorKeys(node, mutator))
    if (
      mutator === 'Object.defineProperty' ||
      mutator === 'Reflect.defineProperty' ||
      mutator === 'Reflect.set' ||
      mutator === 'Reflect.deleteProperty'
    ) {
      const key = node.arguments[1] ? staticKeyExpression(node.arguments[1]) : null
      markOverwrittenMember(target, key, node, node.arguments[1])
    } else if (mutator === 'Object.assign' || mutator === 'Object.defineProperties') {
      const sources = mutator === 'Object.assign' ? node.arguments.slice(1) : node.arguments.slice(1, 2)
      for (const source of sources) {
        const current = unwrapErasedExpression(source)
        if (!ts.isObjectLiteralExpression(current)) {
          // The solved own-key inventory below owns bulk copies. Guessing '*'
          // here destroys the intrinsic construction facts it needs to prove
          // that a Map has no copied own keys. Final writes revoke any trust
          // used by this run through the existing census fixed point.
          continue
        }
        for (const property of current.properties) {
          if (!ts.isSpreadAssignment(property)) markOverwrittenMember(target, staticPropertyName(property.name), node)
        }
      }
    }
  }

  const immutableAliasInitializer = (expression: ts.Identifier): ts.Expression | null => {
    const declaration = bindingOf(expression)
    if (!declaration || !ts.isVariableDeclaration(declaration) || !declaration.initializer) return null
    if (trustSeed.rejectedCallableProofs.has(declaration)) return null
    const proof = invocationLedger.capture(() => sourceBindingValuesOf(checker, flow, declaration))
    if (proof.value?.length !== 1 || proof.value[0] !== declaration.initializer) return null
    retainRequirements(declaration, proof.requirements)
    return declaration.initializer
  }
  const standardPrototypeMethodIsDistinct = (expression: ts.Expression): boolean => {
    const current = unwrapErasedExpression(expression)
    if (allIntrinsicTrustInvalidated || trustSeed.rejectedCallableProofs.has(current)) return false
    const method = standardPrototypeMethodSourceOf(checker, current, isStandardLibraryDeclaration)
    if (method === null) return false
    const proof = invocationLedger.capture(() => invocationLedger.requirePrototypeKeys(method.intrinsic, { names: [method.key] }, current))
    if (!proof.value) return false
    retainRequirements(current, proof.requirements)
    invocationLedger.include(proof.requirements)
    return true
  }
  const authenticatedNativeConstructor = (expression: ts.Expression, seen: Set<ts.Node> = new Set()): boolean => {
    const current = unwrapErasedExpression(expression)
    if (!ts.isIdentifier(current)) return false
    const symbol = actualSymbol(checker.getSymbolAtLocation(current))
    if (
      authenticatedNativeConstructorSymbol(symbol) &&
      !allIntrinsicTrustInvalidated &&
      !!symbol &&
      !intrinsicSymbolIsOverwritten(symbol)
    ) {
      return true
    }
    const declaration = bindingOf(current)
    if (!declaration || seen.has(declaration)) return false
    const initializer = immutableAliasInitializer(current)
    if (!initializer) return false
    seen.add(declaration)
    return authenticatedNativeConstructor(initializer, seen)
  }
  const standardGlobalValue = (expression: ts.Expression, seen: Set<ts.Node> = new Set()): boolean => {
    const current = unwrapErasedExpression(expression)
    if (ts.isIdentifier(current)) {
      const symbol = actualSymbol(checker.getSymbolAtLocation(current))
      if (symbol && hasStandardLibraryDeclaration(symbol) && !allIntrinsicTrustInvalidated && !intrinsicSymbolIsOverwritten(symbol))
        return true
      const declaration = bindingOf(current)
      const valueDeclaration = symbol ? identities.symbolValueDeclarationId(symbol, current) : null
      if (
        valueDeclaration !== null &&
        hostBindings.has(valueDeclaration) &&
        !allIntrinsicTrustInvalidated &&
        !!symbol &&
        !intrinsicSymbolIsOverwritten(symbol)
      ) {
        return true
      }
      if (!declaration || seen.has(declaration)) return false
      const initializer = immutableAliasInitializer(current)
      if (!initializer) return false
      seen.add(declaration)
      return standardGlobalValue(initializer, seen)
    }
    if (!ts.isPropertyAccessExpression(current) && !ts.isElementAccessExpression(current)) return false
    if (!isProvenGlobalObject(current.expression)) return false
    const symbol = memberSymbolOf(current)
    return !!symbol && isStandardLibrarySymbol(symbol) && !allIntrinsicTrustInvalidated && !intrinsicSymbolIsOverwritten(symbol)
  }
  let receiverHasPublishedRepresentation: (expression: ts.Expression) => boolean
  const authenticatedCallable = (
    expression: ts.Expression,
    declaration: ts.SignatureDeclaration | ts.JSDocSignature,
    seen: Set<ts.Node> = new Set()
  ): boolean => {
    const current = unwrapErasedExpression(expression)
    if (ts.isPropertyAccessExpression(current) || ts.isElementAccessExpression(current)) {
      const symbol = memberSymbolOf(current)
      return (
        !!symbol &&
        !allIntrinsicTrustInvalidated &&
        !intrinsicSymbolIsOverwritten(symbol) &&
        receiverHasPublishedRepresentation(current.expression)
      )
    }
    if (!ts.isIdentifier(current)) return false
    const namedSymbol = lexicalValueSymbolOf(checker, current)
    const symbol = actualSymbol(namedSymbol)
    if (symbol && hasStandardLibraryDeclaration(symbol) && !allIntrinsicTrustInvalidated && !intrinsicSymbolIsOverwritten(symbol))
      return true
    const aliasDeclaration = bindingOf(current)
    if (!aliasDeclaration || seen.has(aliasDeclaration)) return false
    const initializer = immutableAliasInitializer(current)
    if (!initializer) return false
    seen.add(aliasDeclaration)
    return authenticatedCallable(initializer, declaration, seen)
  }
  let intrinsicResult: (
    expression: ts.CallExpression | ts.NewExpression,
    declaration: ts.SignatureDeclaration | ts.JSDocSignature | undefined,
    callable?: ts.Expression
  ) => boolean
  type PublishedRepresentation = 'primitive' | 'native' | 'object'
  // Positive may-alias edges include values observable through deferred
  // execution. This is deliberately broader than direct result identity;
  // exact call completions use the execution-aware invocation projection.
  // Missing inventories are rejected independently at source-call admission.
  const observableCompletionValuesOf = (declaration: ts.SignatureDeclaration | ts.JSDocSignature): readonly ts.Expression[] => {
    const summary = callableCompletionSummaryOf(flow, declaration)
    return summary === null ? [] : [...summary.values, ...summary.yields]
  }
  /**
   * `new Proxy( target, handler )` with the standard `Proxy`, a handler that
   * is an object literal of program traps, and only the traps whose effect
   * this census can state: `set`/`has`/`deleteProperty` run program code
   * (censused where it is written) and hand back only a boolean, and `get`
   * hands back its own return values. Every other operation forwards to the
   * target. So the proxy is exactly its target plus the `get` trap's results
   * -- never the global object, never a host object -- which is what the alias
   * graph records (`AliasTerm` `proxy`). Anything else keeps the ordinary
   * `new` rule: a library constructor with no body is opaque.
   *
   * An optional-dependency stub is the typical case: a proxy over
   * `{ kModuleError }` whose `get` trap throws.
   */
  const proxyConstructorSymbol = (() => {
    const anchor = files[0]
    const symbol = anchor ? checker.resolveName('Proxy', anchor, ts.SymbolFlags.Value, false) : undefined
    return symbol && hasStandardLibraryDeclaration(symbol) ? symbol : null
  })()
  const programProxyTraps: ReadonlySet<string> = new Set(['get', 'set', 'has', 'deleteProperty'])
  const programProxyOf = (
    construct: ts.NewExpression
  ): { readonly target: ts.Expression; readonly reads: readonly ts.Expression[] } | null => {
    const callee = unwrapErasedExpression(construct.expression)
    if (proxyConstructorSymbol === null || allIntrinsicTrustInvalidated || !ts.isIdentifier(callee)) return null
    if (
      actualSymbol(checker.getSymbolAtLocation(callee)) !== proxyConstructorSymbol ||
      intrinsicSymbolIsOverwritten(proxyConstructorSymbol)
    )
      return null
    const [target, handler] = construct.arguments ?? []
    if (construct.arguments?.length !== 2 || !target || !handler || ts.isSpreadElement(target) || ts.isSpreadElement(handler)) return null
    const literal = unwrapErasedExpression(handler)
    if (!ts.isObjectLiteralExpression(literal)) return null
    const reads: ts.Expression[] = []
    for (const property of literal.properties) {
      const name = ts.isMethodDeclaration(property) || ts.isPropertyAssignment(property) ? staticPropertyName(property.name) : null
      if (name === null || !programProxyTraps.has(name)) return null
      const initializer = ts.isPropertyAssignment(property) ? unwrapErasedExpression(property.initializer) : null
      const trap = ts.isMethodDeclaration(property)
        ? property
        : initializer !== null && (ts.isArrowFunction(initializer) || ts.isFunctionExpression(initializer))
          ? initializer
          : null
      if (trap === null || trap.asteriskToken !== undefined) return null
      const summary = callableCompletionSummaryOf(flow, trap)
      if (summary === null || summary.execution !== 'sync') return null
      if (name === 'get') reads.push(...summary.values)
    }
    return { target, reads }
  }
  /**
   * The values a program proxy trap's `target` and `receiver` parameters can
   * hold, or `null` when this cannot be stated (another parameter, or a
   * program that can hand the proxy a receiver this census does not see).
   *
   * Only the proxy invokes its traps, with `target` = the proxy's target and
   * `receiver` = the object `[[Get]]`/`[[Set]]` started on: the proxy, an
   * object inheriting from it, or an explicit `Reflect.get`/`Reflect.set`
   * receiver. Putting a surface on the chain is a prototype replacement the
   * census already turns into a wildcard, a fresh inheriting object is the
   * program's own allocation, and the explicit receivers are enumerated here
   * -- so `receiver` is the proxy plus those arguments, provided nothing can
   * reach `Reflect.get`/`Reflect.set` other than as a direct call, and no
   * `super` access or `__proto__` key can start a lookup on an unseen object.
   * Sealing a trap's `receiver` opaque instead made `Reflect.set(target,
   * name, value, receiver)` -- the forwarding every set trap writes -- a
   * possible write to `globalThis` under every key, refusing every host
   * global in the program.
   */
  const reflectSymbol = (() => {
    const anchor = files[0]
    const symbol = anchor ? checker.resolveName('Reflect', anchor, ts.SymbolFlags.Value, false) : undefined
    return symbol && hasStandardLibraryDeclaration(symbol) ? symbol : null
  })()
  let explicitTrapReceivers: { readonly get: readonly ts.Expression[]; readonly set: readonly ts.Expression[] } | null | undefined
  const explicitTrapReceiversOf = (): { readonly get: readonly ts.Expression[]; readonly set: readonly ts.Expression[] } | null => {
    if (explicitTrapReceivers !== undefined) return explicitTrapReceivers
    const get: ts.Expression[] = []
    const set: ts.Expression[] = []
    const closed = ((): boolean => {
      if (reflectSymbol === null || intrinsicSymbolIsOverwritten(reflectSymbol)) return false
      for (const node of nodes) {
        if (
          (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) &&
          node.expression.kind === ts.SyntaxKind.SuperKeyword
        )
          return false
        if ((ts.isIdentifier(node) || ts.isStringLiteralLike(node) || ts.isPrivateIdentifier(node)) && node.text === '__proto__')
          return false
        if (!ts.isIdentifier(node) || actualSymbol(checker.getSymbolAtLocation(node)) !== reflectSymbol) continue
        const access = outermostErasureOf(node).parent
        // `Reflect` as a value (passed, stored, indexed) can reach `get`/`set` unseen.
        if (!access || !ts.isPropertyAccessExpression(access) || unwrapErasedExpression(access.expression) !== node) return false
        const member = access.name.text
        if (member !== 'get' && member !== 'set') continue
        const call = outermostErasureOf(access).parent
        if (!call || !ts.isCallExpression(call) || unwrapErasedExpression(call.expression) !== access) return false
        if (call.arguments.some(ts.isSpreadElement)) return false
        const receiver = call.arguments[member === 'get' ? 2 : 3]
        if (receiver) (member === 'get' ? get : set).push(receiver)
      }
      return true
    })()
    explicitTrapReceivers = closed ? { get, set } : null
    return explicitTrapReceivers
  }
  const handlerMentionsThis = (literal: ts.ObjectLiteralExpression): boolean => {
    const visit = (node: ts.Node): boolean => node.kind === ts.SyntaxKind.ThisKeyword || (ts.forEachChild(node, visit) ?? false)
    return visit(literal)
  }
  const proxyTrapParameterValuesOf = (parameter: ts.ParameterDeclaration): readonly ts.Expression[] | null => {
    if (parameter.dotDotDotToken || parameter.initializer) return null
    const trap = parameter.parent
    const property = ts.isMethodDeclaration(trap)
      ? trap
      : ts.isPropertyAssignment(outermostErasureOf(trap).parent)
        ? outermostErasureOf(trap).parent
        : null
    if (!property || (!ts.isMethodDeclaration(property) && !ts.isPropertyAssignment(property))) return null
    const literal = property.parent
    if (!ts.isObjectLiteralExpression(literal)) return null
    const construct = outermostErasureOf(literal).parent
    if (!construct || !ts.isNewExpression(construct) || construct.arguments?.[1] === undefined) return null
    if (unwrapErasedExpression(construct.arguments[1]) !== literal) return null
    const proxy = programProxyOf(construct)
    if (proxy === null) return null
    // Traps run with `this` = the handler, so `this.set(...)` calls a trap with
    // arguments of the program's choosing; so does a named trap calling itself.
    if ((ts.isFunctionExpression(trap) && trap.name) || handlerMentionsThis(literal)) return null
    const name = staticPropertyName(property.name)
    const index = trap.parameters.indexOf(parameter)
    if (index === 0) return [proxy.target]
    const receiverIndex = name === 'get' ? 2 : name === 'set' ? 3 : -1
    if (index !== receiverIndex) return null
    const explicit = explicitTrapReceiversOf()
    if (explicit === null) return null
    return [construct, ...(name === 'get' ? explicit.get : explicit.set)]
  }
  const publishedTypeRepresentation = (type: ts.Type, location: ts.Node): PublishedRepresentation | null =>
    primitiveResult(type) ? 'primitive' : nativeResult(type, location) ? 'native' : representedObjectResult(type) ? 'object' : null
  // An object-shaped result type is evidence only at an authenticated call
  // boundary.  It is never value provenance by itself: an annotation or cast
  // on an ordinary expression cannot manufacture a non-global identity.
  const publishedCallResultRepresentation = (type: ts.Type, location: ts.Node): PublishedRepresentation | null =>
    publishedTypeRepresentation(type, location) ?? (objectResult(type) ? 'object' : null)
  const typePublishesRepresentation = (type: ts.Type, location: ts.Node, expected: PublishedRepresentation): boolean =>
    publishedCallResultRepresentation(type, location) === expected
  const executableDeclarationOf = (
    declaration: ts.SignatureDeclaration | ts.JSDocSignature | undefined
  ): ts.SignatureDeclaration | ts.JSDocSignature | undefined => {
    if (!declaration || !ts.isFunctionLike(declaration) || (declaration as ts.FunctionLikeDeclarationBase).body) return declaration
    const name = ts.getNameOfDeclaration(declaration)
    const symbol = name ? actualSymbol(checker.getSymbolAtLocation(name)) : null
    return (
      symbol?.declarations?.find(
        (candidate): candidate is ts.SignatureDeclaration =>
          ts.isFunctionLike(candidate) && (candidate as ts.FunctionLikeDeclarationBase).body !== undefined
      ) ?? declaration
    )
  }
  let publishedRepresentationOf: (expression: ts.Expression) => PublishedRepresentation | null
  const localCallablePublishesRepresentation = (
    declaration: ts.SignatureDeclaration | ts.JSDocSignature,
    expected: PublishedRepresentation
  ): boolean => {
    const executable = executableDeclarationOf(declaration)
    if (
      !executable ||
      executable.getSourceFile().isDeclarationFile ||
      !ts.isFunctionLike(executable) ||
      !(executable as ts.FunctionLikeDeclarationBase).body ||
      !flow.callableBodyIsIndexed(executable)
    ) {
      return false
    }
    const returns = observableCompletionValuesOf(executable)
    if (returns.length > 0) return returns.every((value) => publishedRepresentationOf(value) === expected)
    const signature = checker.getSignatureFromDeclaration(executable)
    return expected === 'primitive' && !!signature && primitiveResult(checker.getReturnTypeOfSignature(signature))
  }
  const isAuthenticatedInvocationWrapper = (call: ts.CallExpression): boolean => {
    const callee = unwrapErasedExpression(call.expression)
    if (!ts.isPropertyAccessExpression(callee) && !ts.isElementAccessExpression(callee)) return false
    const key = staticKeyOf(callee)
    if (key !== 'call' && key !== 'apply') return false
    const symbol = memberSymbolOf(callee)
    return !!symbol && hasStandardLibraryDeclaration(symbol) && !allIntrinsicTrustInvalidated && !intrinsicSymbolIsOverwritten(symbol)
  }
  const boundCallableTarget = (expression: ts.Expression): { readonly target: ts.Expression; readonly receiver: ts.Expression } | null => {
    const current = unwrapErasedExpression(expression)
    if (!ts.isCallExpression(current)) return null
    const callee = unwrapErasedExpression(current.expression)
    if ((!ts.isPropertyAccessExpression(callee) && !ts.isElementAccessExpression(callee)) || staticKeyOf(callee) !== 'bind') return null
    const symbol = memberSymbolOf(callee)
    const receiver = current.arguments[0]
    if (
      !receiver ||
      !symbol ||
      !hasStandardLibraryDeclaration(symbol) ||
      allIntrinsicTrustInvalidated ||
      intrinsicSymbolIsOverwritten(symbol)
    ) {
      return null
    }
    return { target: callee.expression, receiver }
  }
  const declaredCallableRepresentation = (
    expression: ts.Expression,
    construct: boolean,
    seen: Set<ts.Node> = new Set()
  ): PublishedRepresentation | null => {
    const current = unwrapErasedExpression(expression)
    const bound = boundCallableTarget(current)
    if (bound) return declaredCallableRepresentation(bound.target, construct, seen)
    const signatures = checker.getSignaturesOfType(
      checker.getTypeAtLocation(current),
      construct ? ts.SignatureKind.Construct : ts.SignatureKind.Call
    )
    const represented = signatures.map((signature) =>
      publishedCallResultRepresentation(checker.getReturnTypeOfSignature(signature), current)
    )
    const first = represented[0] ?? null
    if (first !== null && represented.every((candidate) => candidate === first)) return first
    if (!ts.isIdentifier(current)) return null
    const declaration = bindingOf(current)
    if (!declaration || seen.has(declaration)) return null
    const initializer = immutableAliasInitializer(current)
    if (!initializer) return null
    seen.add(declaration)
    return declaredCallableRepresentation(initializer, construct, seen)
  }
  /**
   * `sourceConstructorSelectionsOf` resolves `component` in `new component()`
   * by following the AST -- parameter forwarding, call arguments -- with no
   * regard for what the type system actually promises at this expression.
   * `mountAny<T>(component: new () => T)` calling `new component()` and being
   * called once, as `mountAny(App)`, is a fact about *this program*: the
   * walk correctly names `App` as the only value the parameter cell can hold
   * HERE. But `T` is unconstrained, which is the same fact `constraintOf`
   * states for `representedObjectResult`/`objectResult`/`nativeResult` above
   * -- a type parameter carries no identity of its own, and an unconstrained
   * one is `unknown`, which proves nothing. `mountAny`'s own signature admits
   * ANY class; the syntactic answer is sound about the call site and unsound
   * about the construction, which is what the callee's body is actually
   * reasoning over. Trusting it regardless published `new component()` as a
   * fresh, non-global object, and a subsequent `(instance as
   * any).hostProcess = 1` read as a safe write to a known-fresh receiver
   * instead of an opaque one, silently dropping the taint the write should
   * have carried. A constrained type parameter (`T extends Component`) is
   * unaffected: its constraint is a source class, so `constraintOf` returns
   * non-null and the syntactic answer stands, corroborated rather than alone.
   */
  const constructedTypeParameterIsUnconstrained = (expression: ts.Expression): boolean => {
    const signatures = checker.getSignaturesOfType(checker.getTypeAtLocation(expression), ts.SignatureKind.Construct)
    return signatures.some((signature) => {
      const returned = checker.getReturnTypeOfSignature(signature)
      return (returned.flags & ts.TypeFlags.TypeParameter) !== 0 && constraintOf(returned) === null
    })
  }
  const sourceConstructionReturnsOf = (expression: ts.Expression): readonly ts.Expression[] | null => {
    if (constructedTypeParameterIsUnconstrained(expression)) return null
    const selections = sourceConstructorSelectionsOf(checker, flow, expression)
    if (selections === null) return null
    const values = new Set<ts.Expression>()
    for (const selection of selections) {
      const returns = sourceConstructorReturnValuesOf(checker, flow, selection)
      if (returns === null) return null
      for (const value of returns) values.add(value)
    }
    return [...values]
  }
  const sourceClassConstructionIsFresh = (expression: ts.Expression): boolean => sourceConstructionReturnsOf(expression)?.length === 0
  const constructionResultOriginsOf = (construction: ts.NewExpression): readonly ts.Expression[] | null => {
    const classReturns = sourceConstructionReturnsOf(construction.expression)
    if (classReturns !== null || trustSeed.rejectedCallableProofs.has(construction)) return classReturns
    // Ordinary function construction does not require the class field family.
    const proof = invocationLedger.capture(() => sourceValueSessionOf(checker, flow).sourceFunctionConstructionReturnsOf(construction))
    if (proof.value !== null) retainRequirements(construction, proof.requirements)
    return proof.value
  }
  const sourceClassThisIsRepresented = (expression: ts.Expression): boolean => {
    // `super` inside an instance member denotes the identical receiver `this`
    // does there -- home-object lookup changes which body runs, never which
    // object it runs on -- so every fact this walk proves from the ancestor
    // chain (a real class, not a declaration file) holds for `super` exactly
    // as it does for `this`. A `copy(s) { super.copy(s); ... }` override reads
    // `super` as a method call's receiver; refusing it here (the ThisKeyword
    // only gate this used to be) left it "opaque", which is what widened the
    // final host-mutation census to `*` for the whole clone-idiom family.
    if (expression.kind !== ts.SyntaxKind.ThisKeyword && expression.kind !== ts.SyntaxKind.SuperKeyword) return false
    for (let current: ts.Node | undefined = expression.parent; current; current = current.parent) {
      if (ts.isArrowFunction(current)) continue
      if (ts.isFunctionLike(current)) {
        const owner = current.parent
        return (ts.isClassDeclaration(owner) || ts.isClassExpression(owner)) && !owner.getSourceFile().isDeclarationFile
      }
      if (ts.isClassDeclaration(current) || ts.isClassExpression(current)) return !current.getSourceFile().isDeclarationFile
    }
    return false
  }
  const primitiveTypeofGuard = (condition: ts.Expression, identifier: ts.Identifier): boolean => {
    const current = unwrapErasedExpression(condition)
    if (ts.isBinaryExpression(current) && current.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) {
      return primitiveTypeofGuard(current.left, identifier) || primitiveTypeofGuard(current.right, identifier)
    }
    if (!ts.isBinaryExpression(current)) return false
    const equality =
      current.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken || current.operatorToken.kind === ts.SyntaxKind.EqualsEqualsToken
    if (!equality) return false
    const matches = (typeQuery: ts.Expression, literal: ts.Expression): boolean => {
      if (!ts.isTypeOfExpression(typeQuery) || !ts.isStringLiteralLike(literal)) return false
      const operand = unwrapErasedExpression(typeQuery.expression)
      if (!ts.isIdentifier(operand) || checker.getSymbolAtLocation(operand) !== checker.getSymbolAtLocation(identifier)) return false
      return ['string', 'number', 'boolean', 'bigint', 'symbol', 'undefined'].includes(literal.text)
    }
    return matches(current.left, current.right) || matches(current.right, current.left)
  }
  const isRuntimePrimitiveGuarded = (identifier: ts.Identifier): boolean => {
    let child: ts.Node = identifier
    for (let current = identifier.parent; current; child = current, current = current.parent) {
      if (ts.isBinaryExpression(current) && current.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) {
        if (child === current.right && primitiveTypeofGuard(current.left, identifier)) return true
      } else if (ts.isConditionalExpression(current)) {
        if (child === current.whenTrue && primitiveTypeofGuard(current.condition, identifier)) return true
      } else if (ts.isIfStatement(current)) {
        if (child === current.thenStatement && primitiveTypeofGuard(current.expression, identifier)) return true
      }
      if (ts.isFunctionLike(current)) return false
    }
    return false
  }
  const ambientCallableBindingIsIntact = (declaration: ts.Declaration, symbol: ts.Symbol | null): boolean => {
    if (flow.writesToDeclaration(declaration).some((write) => flowSiteIsReachable(write.site) && write.slot === 'whole')) return false
    // A declaration at module scope names a lexical native binding. A write
    // to a global property with the same spelling cannot replace that binding.
    // `declare global` is intentionally excluded: its parent is a module block.
    if (ts.isSourceFile(declaration.parent) && ts.isExternalModule(declaration.parent)) return true
    return !allIntrinsicTrustInvalidated && symbol !== null && !intrinsicSymbolIsOverwritten(symbol)
  }

  const callablePublishesRepresentation = (
    expression: ts.Expression,
    construct: boolean,
    expected: PublishedRepresentation,
    seen: ReadonlySet<ts.Node> = new Set(),
    /**
     * The signature the checker resolved at the call this question is asked
     * for, when there is one. A callee's TYPE can carry more signatures than
     * the call reaches: the host's `declare global { function fetch(url):
     * FetchResponse }` merges with lib.dom's `fetch(): Promise<Response>`
     * into one symbol, and the call resolves to exactly one of them. Judging
     * every signature of the type refused the host's result on the strength
     * of an overload the call never took.
     */
    resolved?: ts.SignatureDeclaration | ts.JSDocSignature
  ): boolean => {
    const current = unwrapErasedExpression(expression)
    // Operand normalization may already have erased the assertion while the
    // resolved signature still names its type node. Authenticate the actual
    // callable regardless of whether this consumer sees the original wrapper.
    if (resolved && (ts.isConstructorTypeNode(resolved) || ts.isFunctionTypeNode(resolved) || ts.isJSDocFunctionType(resolved))) {
      return callablePublishesRepresentation(current, construct, expected, seen)
    }
    const bound = boundCallableTarget(current)
    if (bound) {
      return receiverHasPublishedRepresentation(bound.receiver) && callablePublishesRepresentation(bound.target, construct, expected, seen)
    }
    const access = ts.isPropertyAccessExpression(current) || ts.isElementAccessExpression(current) ? current : null
    const statedMember = access === null ? null : memberSymbolOf(access)
    const inferredMember =
      access !== null &&
      statedMember === null &&
      !construct &&
      expected === 'native' &&
      !unresolvedMemberWrites.has(staticKeyOf(access) ?? '')
        ? freshNativeMemberOf(access)
        : null
    const resolvedSignature = resolved && !ts.isJSDocSignature(resolved) ? checker.getSignatureFromDeclaration(resolved) : undefined
    const callableType =
      inferredMember === null ? checker.getTypeAtLocation(current) : checker.getTypeOfSymbolAtLocation(inferredMember, current)
    const signatures = resolvedSignature
      ? [resolvedSignature]
      : checker.getSignaturesOfType(callableType, construct ? ts.SignatureKind.Construct : ts.SignatureKind.Call)
    if (
      signatures.length === 0 ||
      !signatures.every((signature) => typePublishesRepresentation(checker.getReturnTypeOfSignature(signature), current, expected))
    ) {
      return false
    }
    if (ts.isFunctionExpression(current) || ts.isArrowFunction(current)) {
      const signature = signatures[0]?.declaration
      return !!signature && localCallablePublishesRepresentation(signature, expected)
    }
    if (ts.isPropertyAccessExpression(current) || ts.isElementAccessExpression(current)) {
      const declaration = signatures[0]?.declaration
      const symbol = statedMember ?? inferredMember
      if (!declaration || !symbol || allIntrinsicTrustInvalidated || intrinsicSymbolIsOverwritten(symbol)) return false
      if (hasStandardLibraryDeclaration(symbol)) return authenticatedCallable(current, declaration)
      if (localCallablePublishesRepresentation(declaration, expected)) return receiverHasPublishedRepresentation(current.expression)
      return (
        (isAmbientDeclaration(declaration) || !(declaration as ts.FunctionLikeDeclarationBase).body) &&
        (publishedRepresentationOf(current.expression) === 'native' || standardGlobalValue(current.expression))
      )
    }
    if (!ts.isIdentifier(current)) return false
    const namedSymbol = lexicalValueSymbolOf(checker, current)
    const symbol = actualSymbol(namedSymbol)
    // A symbol merged from the library and the host answers by the
    // declaration the call resolved to: the intrinsic rule when that is the
    // library's, the ambient-function rule below when it is the host's.
    if (symbol && hasStandardLibraryDeclaration(symbol) && (resolved === undefined || isStandardLibraryDeclaration(resolved))) {
      const declaration = signatures[0]?.declaration
      return !!declaration && authenticatedCallable(current, declaration)
    }
    const declaredValue =
      resolved && ts.isFunctionDeclaration(resolved)
        ? resolved
        : [...(namedSymbol?.declarations ?? []), ...(symbol?.declarations ?? [])].find(
            (declaration) =>
              ts.isVariableDeclaration(declaration) ||
              ts.isFunctionDeclaration(declaration) ||
              ts.isClassDeclaration(declaration) ||
              ts.isEnumDeclaration(declaration)
          )
    const binding =
      declaredValue ?? bindingOf(current) ?? symbol?.valueDeclaration ?? (symbol ? identities.valueDeclarationOfSymbol(symbol) : null)
    if (!binding || seen.has(binding)) return false
    if (ts.isFunctionDeclaration(binding) && binding.body) return localCallablePublishesRepresentation(binding, expected)
    // `mount(App)` binds `component: new () => RootComponent` to a source
    // class; `new component()` then constructs exactly what `new App()` would,
    // and `sourceClassConstructionIsFresh` already states when that is a fresh
    // object rather than something a constructor chose to return.
    if (ts.isClassDeclaration(binding) && !binding.getSourceFile().isDeclarationFile) {
      return construct && expected === 'object' && sourceClassConstructionIsFresh(current)
    }
    const next = new Set(seen)
    next.add(binding)
    const writes = flow
      .writesToDeclaration(binding)
      .filter((write) => flowSiteIsReachable(write.site) && write.slot === 'whole' && write.value !== null)
      .map((write) => write.value!)
    if (ts.isParameter(binding)) {
      return writes.length > 0 && writes.every((value) => callablePublishesRepresentation(value, construct, expected, next))
    }
    if (isAmbientDeclaration(binding as ts.Declaration)) {
      if (construct) return authenticatedNativeConstructor(current)
      // An ambient function with no body -- `declare global { function
      // fetch(url): FetchResponse }`, the host's own protocol -- is an
      // authenticated call boundary the same way a standard-library
      // declaration is: its signature is the one authority for what it
      // returns, and every signature was checked above to publish `expected`.
      // What is proved here is that the CALLEE is still that declaration --
      // the program writes nothing to the binding, and no intrinsic-surface
      // patch has replaced it -- the same two facts `authenticatedCallable`
      // asks of an intrinsic. Without this every `fetch(url).text()` was an
      // opaque method receiver, and one of them wildcarded every host global
      // in the program.
      return (
        ts.isFunctionDeclaration(binding) &&
        !binding.body &&
        writes.length === 0 &&
        ambientCallableBindingIsIntact(binding as ts.Declaration, symbol ?? null)
      )
    }
    if (
      !ts.isVariableDeclaration(binding) ||
      !binding.initializer ||
      !ts.isVariableDeclarationList(binding.parent) ||
      (binding.parent.flags & ts.NodeFlags.Const) === 0
    ) {
      return false
    }
    return writes.length > 0 && writes.every((value) => callablePublishesRepresentation(value, construct, expected, next))
  }
  const publicationAllocations = new Set<ts.Expression>()
  const publishedRepresentations = new Map<ts.Expression, PublishedRepresentation | null>()
  const publishingRepresentations = new Map<ts.Expression, PublishedRepresentation | null>()
  const candidatePublicationOf = (expression: ts.Expression): PublishedRepresentation | null => {
    const current = unwrapErasedExpression(expression)
    if (publishedRepresentations.has(current)) return publishedRepresentations.get(current) ?? null
    if (ts.isCallExpression(current) && refusedSourceInvocationCalls.has(current)) {
      // `refusedSourceInvocationCalls` only ever marks a call whose CALLEE the
      // checker already resolved to one bodied, in-source declaration
      // (`sourceOwnedOrdinaryCall` in this file) -- the gap is in modeling how
      // this call's arguments forward into that body's parameters, not in
      // what the callee is. That says nothing about what the checker resolved
      // THIS invocation's own result type to be, so answer from the type
      // exactly as far as every other authenticated boundary in this file
      // does: never for `any`/`unknown`/a type parameter, the one uniform
      // primitive/native/object test below. A method of a source class or a
      // registered native/plugin receiver (`gl.bindBuffer(...)`,
      // `plane.coplanarPoint(v)`) publishes its declared result this way
      // without needing the unmodelled frame; a method whose result the
      // checker cannot type past `any` still answers null, unchanged.
      //
      // This is a leaf fact -- no recursive `publishedRepresentationOf` call
      // backs it, so it carries no publication dependency -- and must still
      // go through the same memo the rest of this function writes, or the
      // dependency solver below never sees it as grounded and discards it.
      //
      // A result type an intrinsic could inhabit (`Document`) still publishes
      // `object` when every body the call can run returns a fresh allocation
      // of its own (`callReturnsFreshObject`), which reads no parameter.
      const result =
        publishedTypeRepresentation(publishedTypeAt(current), current) ?? (callReturnsFreshObject(current, new Set()) ? 'object' : null)
      publishedRepresentations.set(current, result)
      return result
    }
    const type = publishedTypeAt(current)
    let expected: PublishedRepresentation | null =
      ts.isNewExpression(current) && authenticatedNativeConstructor(current.expression)
        ? 'native'
        : publishedTypeRepresentation(type, current)
    if (expected === null && (ts.isCallExpression(current) || ts.isNewExpression(current))) {
      const call = reachableCallOfNode.get(current)
      expected = declaredCallableRepresentation(call?.callable ?? current.expression, ts.isNewExpression(current))
    }
    const binding = ts.isIdentifier(current) ? bindingOf(current) : null
    if (binding && ts.isParameter(binding) && binding.dotDotDotToken) {
      // The rest frame allocates an Array even with no arguments. Body writes
      // remain dependencies, but a slice/reassignment cycle has this real seed.
      publicationAllocations.add(current)
      expected ??= 'object'
    }
    if (publishingRepresentations.has(current)) return publishingRepresentations.get(current) ?? null
    publishingRepresentations.set(current, expected)
    let result: PublishedRepresentation | null = null
    if (standardPrototypeMethodIsDistinct(current)) {
      result = 'object'
    } else if (authenticatedIntrinsicPrototype(current)) {
      result = 'object'
    } else if (standardGlobalValue(current) && !isProvenGlobalObject(current)) {
      // An intact host binding supplies value identity, including structural
      // singleton objects such as Math. Its aliases retain that provenance.
      result = publishedCallResultRepresentation(type, current)
    } else if (ts.isIdentifier(current)) {
      const declaration = bindingOf(current)
      if (declaration) {
        if (expected === 'primitive' && isRuntimePrimitiveGuarded(current)) {
          result = expected
          publishingRepresentations.delete(current)
          publishedRepresentations.set(current, result)
          return result
        }
        const values = flow
          .writesToDeclaration(declaration)
          .filter((write) => flowSiteIsReachable(write.site) && write.slot === 'whole' && write.value !== null)
          .map((write) => write.value!)
        const valueRepresentations = values.map(publishedRepresentationOf)
        const inferred = valueRepresentations[0] ?? null
        if (
          expected === 'object' &&
          (ts.isFunctionDeclaration(declaration) || ts.isClassDeclaration(declaration) || ts.isEnumDeclaration(declaration))
        ) {
          result = expected
        } else if (expected === 'primitive' && ts.isParameter(declaration) && values.length === 0) result = expected
        else if (values.length > 0 && inferred !== null && valueRepresentations.every((value) => value === inferred)) {
          result = expected === null || expected === inferred ? inferred : null
        } else if (
          expected !== null &&
          values.length === 0 &&
          // `declare const __gea_audioContext: AudioContext` in an ordinary
          // `.ts` file is the same host-supplied cell as one in a `.d.ts`:
          // no initializer, no write this program performs. The file's
          // extension is not the fact; the declaration's ambience is.
          (ts.isParameter(declaration) || (expected !== 'object' && isAmbientDeclaration(declaration as ts.Declaration)))
        ) {
          result = expected
        }
        // MEASURED DEAD END (2026-09-15): a parameter with real callers whose
        // argument values do not all resolve -- a `material`-style parameter
        // forwarded many levels deep through other parameters of
        // the identical shape -- cannot be trusted from `expected` alone by
        // relaxing the branch above to "no resolved value disagreed". Tried
        // exactly that; it broke `new NativeView()` off a REASSIGNED
        // constructor binding (`NativeView = replacement`): that call's own
        // value is genuinely unknown, not merely unresolved, and reads as
        // silence under an absence-based rule, so a rebound constructor
        // silently stopped being tracked -- a correct refusal turned into a
        // wrong answer, worse than refusing. The sound fix is a POSITIVE
        // proof ("every value resolved, and they agree"), but that is exactly
        // what the branch above already computes via `inferred`: tightening
        // to require full resolution makes the extra arm dead code, always
        // shadowed by the existing unanimous-agreement branch. No arm here
        // closes the `material` gap without reopening this hole; refusing
        // (the status quo) is correct.
      }
    } else if (sourceClassThisIsRepresented(current)) {
      result = 'object'
    } else if (ts.isObjectLiteralExpression(current) && process.env['GEA_NO_OBJECT_LITERAL_PUBLICATION'] !== '1') {
      // An object literal IS the allocation. Evaluating it produces a fresh
      // ordinary object this program made, so it can never be `globalThis` or
      // an intrinsic surface -- the entire claim `'object'` makes.
      //
      // The TYPE could not answer this: `representedObjectResult` asks whether
      // the type's symbol is declared by a class, and an object literal's
      // anonymous type is declared by the literal itself. That gap made a whole
      // library written as REVEALING MODULE factories unprovable --
      // `function Properties() { ... return { get, remove, update, dispose } }`
      // -- because the `new Properties()` above reaches
      // `localResultIsPublished` with `localReturns = [ <the literal> ]` and
      // asked this function what that literal publishes. Answering `null` left
      // every slot holding such a record opaque, and every method call on them
      // owed a wildcard.
      //
      // Asking the EXPRESSION rather than its type is what keeps this from
      // laundering an identity: a cast (`globalThis as unknown as typeof lit`)
      // is a different node, and answers here exactly as it did before.
      result = 'object'
    } else if (ts.isConditionalExpression(current)) {
      // `typeof __gea_audioContext !== 'undefined' ? __gea_audioContext :
      // (undefined as unknown as AudioContext)` -- the guard every host global
      // in `runtime/host.ts` is exported through. The value is one arm or the
      // other, so the conditional publishes what its arms agree on. A nullish
      // arm (`undefined`, `null`, `void 0`) is dropped rather than made to
      // agree: it is a primitive, never the global object, and a member
      // operation on it throws before it could reach any host binding.
      const nullish = ts.TypeFlags.Undefined | ts.TypeFlags.Null | ts.TypeFlags.Void
      const arms = [current.whenTrue, current.whenFalse]
        .map(unwrapErasedExpression)
        .filter((arm) => (checker.getTypeAtLocation(arm).flags & nullish) === 0 || (checker.getTypeAtLocation(arm).flags & ~nullish) !== 0)
      if (arms.length === 0) result = 'primitive'
      else {
        const armRepresentations = arms.map(publishedRepresentationOf)
        const agreed = armRepresentations[0] ?? null
        if (agreed !== null && armRepresentations.every((value) => value === agreed)) {
          result = expected === null || expected === agreed ? agreed : null
        }
      }
    } else if (ts.isAwaitExpression(current)) {
      // `await` of a non-thenable is the identity: `const response = await
      // fetch(url)` holds exactly what the call produced, so it publishes what
      // the call publishes. The alias graph already links the two
      // (`valueNodeOf`'s await case); this is the representation half of the
      // same fact. A real promise is left unanswered: its settled value is
      // whatever the executor resolved with, which nothing here has seen.
      const operand = unwrapErasedExpression(current.expression)
      const operandType = checker.getTypeAtLocation(operand)
      if (checker.getAwaitedType(operandType) === operandType) {
        const awaited = publishedRepresentationOf(operand)
        if (awaited !== null) result = expected === null || expected === awaited ? awaited : null
        else if (expected === 'primitive') result = expected
      }
    } else if (ts.isCallExpression(current) || ts.isNewExpression(current)) {
      const call = reachableCallOfNode.get(current)
      const declaration = executableDeclarationOf(callDeclarationAt(current))
      const constructionReturns = ts.isNewExpression(current) ? constructionResultOriginsOf(current) : null
      const sourceFact = ts.isCallExpression(current) && sourceFrameOwnedCalls.has(current) ? sourceInvocationFacts.get(current) : undefined
      const localReturns =
        constructionReturns ??
        (sourceFact
          ? sourceFact.frames.flatMap((frame) => [...frame.completionSummary.values, ...frame.completionSummary.yields])
          : declaration && !declaration.getSourceFile().isDeclarationFile
            ? observableCompletionValuesOf(declaration)
            : [])
      const invokedCallable = call?.callable ?? current.expression
      const explicitReceiverIsValid =
        !call?.explicitThis ||
        (isAuthenticatedInvocationWrapper(current as ts.CallExpression) &&
          call.explicitThis.receiver !== null &&
          receiverHasPublishedRepresentation(call.explicitThis.receiver))
      const freshLocalConstruction =
        ts.isNewExpression(current) &&
        ((!!declaration &&
          (ts.isFunctionDeclaration(declaration) || ts.isFunctionExpression(declaration)) &&
          !declaration.getSourceFile().isDeclarationFile &&
          !!(declaration as ts.FunctionLikeDeclarationBase).body &&
          localReturns.length === 0) ||
          constructionReturns?.length === 0)
      const provenResult = expected ?? (freshLocalConstruction ? 'object' : null)
      const localRepresentations = localReturns.map(publishedRepresentationOf)
      const localRepresentation = localRepresentations[0] ?? null
      const localResultIsPublished =
        (!ts.isNewExpression(current) || !declaration || !ts.isConstructorDeclaration(declaration) || constructionReturns !== null) &&
        localReturns.length > 0 &&
        localRepresentation !== null &&
        localRepresentations.every((value) => value === localRepresentation) &&
        (provenResult === null || provenResult === localRepresentation)
      if (freshLocalConstruction || localResultIsPublished) {
        result = provenResult ?? localRepresentation
      } else if (
        provenResult !== null &&
        ((explicitReceiverIsValid && intrinsicResult(current, declaration, invokedCallable)) ||
          (!!call?.explicitThis &&
            explicitReceiverIsValid &&
            callablePublishesRepresentation(invokedCallable, false, provenResult, new Set(), declaration)) ||
          (explicitReceiverIsValid &&
            callablePublishesRepresentation(invokedCallable, ts.isNewExpression(current), provenResult, new Set(), declaration)))
      ) {
        result = provenResult
      }
    } else if (
      (ts.isPropertyAccessExpression(current) || ts.isElementAccessExpression(current)) &&
      publishedRepresentationOf(current.expression) !== null
    ) {
      // A read off a receiver that ALREADY has provenance publishes what its
      // own type states, whatever that type is. The receiver requirement is
      // what keeps this from being "an annotation manufactures an identity":
      // a field of a value proven not to be the global object is reached
      // through storage this census has already admitted, so the declared
      // shape of that field is the same kind of evidence a parameter's
      // declared shape is above -- and parameters are trusted at `object`,
      // not only at `primitive`.
      //
      // Restricting this arm to primitives was not a rule about evidence, it
      // was the shape the arm happened to be written in. It cost a large share
      // of a program's `opaque or global method receiver` wildcards: every
      // `this.position.copy( v )` or `shape.points.set(...)` -- receivers
      // typed by a program class stored in a field -- read as "this might be
      // the global object", and one such read taints EVERY intrinsic member query in the
      // program, which is what makes `Object.keys` fail authentication in a
      // program that never touches `Object.prototype`.
      result = expected
      if (result === null) {
        // A structural field type alone does not establish identity. For a
        // source data slot, however, the shared family proof excludes getters
        // and its complete write inventory can establish that identity from
        // the actual stored values (for example a freshly allocated Map).
        const key = staticKeyOf(current)
        const plan =
          key === null
            ? null
            : sourceClassDataMemberPlanOf(checker, flow, { kind: 'declared', receiver: publishedTypeAt(current.expression) }, key)
        const writes =
          plan?.declarations.flatMap((declaration) =>
            flow.writesToDeclaration(declaration).filter((write) => flowSiteIsReachable(write.site) && write.slot === 'whole')
          ) ?? []
        const stored = writes.length > 0 ? writes.map((write) => write.value) : sourceRecordSlotValuesOf(flow, current, callableFrames)
        const values = stored?.map((value) => (value === null ? null : publishedRepresentationOf(value))) ?? []
        const first = values[0] ?? null
        if (first !== null && values.every((value) => value === first)) result = first
      }
    } else if (
      ts.isObjectLiteralExpression(current) ||
      ts.isArrayLiteralExpression(current) ||
      ts.isRegularExpressionLiteral(current) ||
      ts.isFunctionExpression(current) ||
      ts.isArrowFunction(current) ||
      ts.isClassExpression(current)
    ) {
      result = 'object'
    } else if (expected === 'primitive') result = expected
    publishingRepresentations.delete(current)
    publishedRepresentations.set(current, result)
    const watchedProvenance = process.env['GEA_DEBUG_GLOBAL_PROVENANCE']
    if (watchedProvenance && current.getText().includes(watchedProvenance))
      debugSite(current, `published=${result} expected=${expected} type=${checker.typeToString(type)}`)
    return result
  }
  // Recursive candidate discovery is not publication. Retain its dependency
  // edges and discharge whole components before a consumer can use a result.
  // In particular, the expected type returned while a query is active is only
  // a constraint variable: an ungrounded cycle cannot certify its own origin.
  //
  // Only an expression that has dependencies holds an entry: one for every
  // expression ever asked was a quarter of a million entries on a 48K-line
  // app, nearly all of them answering "none" -- which a missing entry already
  // says.
  const publicationDependencies = new Map<ts.Expression, SmallSet<ts.Expression>>()
  const publicationStack: ts.Expression[] = []
  const noPublicationDependencies: readonly ts.Expression[] = Object.freeze([])
  const publicationVerdict = seededOriginSolver<ts.Expression>((expression) => {
    const recorded = publicationDependencies.get(expression)
    const dependencies = recorded === undefined ? noPublicationDependencies : [...recorded]
    return {
      admitted: publishedRepresentations.get(expression) != null,
      seed: (dependencies.length === 0 || publicationAllocations.has(expression)) && publishedRepresentations.get(expression) != null,
      dependencies
    }
  })
  publishedRepresentationOf = (expression): PublishedRepresentation | null => {
    const current = unwrapErasedExpression(expression)
    const parent = publicationStack.at(-1)
    publicationStack.push(current)
    let candidate: PublishedRepresentation | null
    try {
      candidate = candidatePublicationOf(current)
    } finally {
      publicationStack.pop()
    }
    if (parent && candidate !== null) {
      let dependencies = publicationDependencies.get(parent)
      if (!dependencies) publicationDependencies.set(parent, (dependencies = new SmallSet()))
      dependencies.add(current)
    }
    if (parent) return candidate
    return candidate !== null && publicationVerdict(current) === 'allocated' ? candidate : null
  }
  receiverHasPublishedRepresentation = (expression): boolean =>
    standardGlobalValue(expression) || publishedRepresentationOf(expression) !== null
  const authenticatedIntrinsicPrototype = (expression: ts.Expression): boolean => {
    const current = unwrapErasedExpression(expression)
    if (
      (!ts.isPropertyAccessExpression(current) && !ts.isElementAccessExpression(current)) ||
      staticKeyOf(current) !== 'prototype' ||
      !standardGlobalValue(current.expression)
    )
      return false
    const symbol = memberSymbolOf(current)
    // Several intrinsic prototypes are declared `any` in lib.es5.d.ts. Their
    // intact constructor/member identities still prove this concrete receiver;
    // losing that proof makes ordinary borrowed intrinsic calls look opaque.
    return !!symbol && hasStandardLibraryDeclaration(symbol) && !allIntrinsicTrustInvalidated && !intrinsicSymbolIsOverwritten(symbol)
  }
  intrinsicResult = (
    expression: ts.CallExpression | ts.NewExpression,
    declaration: ts.SignatureDeclaration | ts.JSDocSignature | undefined,
    callable: ts.Expression = expression.expression
  ): boolean => {
    if (!declaration || !isStandardLibraryDeclaration(declaration) || !authenticatedCallable(callable, declaration)) return false
    return (
      directMutator(expression.expression) === null &&
      publishedCallResultRepresentation(checker.getTypeAtLocation(expression), expression) !== null
    )
  }

  type AliasWrite = { readonly target: ts.Node; readonly value: ts.Expression }
  const aliasWrites: AliasWrite[] = []
  const aliasEdges = new Map<ts.Node, Set<ts.Node>>()
  const reverseAliasEdges = new Map<ts.Node, Set<ts.Node>>()
  const mutatorCandidates = new Set<ts.Node>()
  const connectAlias = (source: ts.Node, target: ts.Node): void => {
    const outgoing = aliasEdges.get(source)
    if (outgoing) outgoing.add(target)
    else aliasEdges.set(source, new Set([target]))
    const incoming = reverseAliasEdges.get(target)
    if (incoming) incoming.add(source)
    else reverseAliasEdges.set(target, new Set([source]))
  }
  for (const node of nodes) {
    let target: ts.Expression | null = null
    let value: ts.Expression | null = null
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
      target = node.name
      value = node.initializer
    } else if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      ts.isIdentifier(unwrapErasedExpression(node.left))
    ) {
      target = unwrapErasedExpression(node.left)
      value = node.right
    }
    if (!target || !value) continue
    const declaration = bindingOf(target)
    if (declaration === null) continue
    aliasWrites.push({ target: declaration, value })
    const sourceExpression = unwrapErasedExpression(value)
    if (ts.isIdentifier(sourceExpression)) {
      const source = bindingOf(sourceExpression)
      if (source !== null) connectAlias(source, declaration)
    }
    if (mutatorSpellingOf(value)) mutatorCandidates.add(declaration)
  }
  const candidateQueue = [...mutatorCandidates]
  for (let index = 0; index < candidateQueue.length; index++) {
    const declaration = candidateQueue[index]!
    const addAdjacent = (adjacent: ts.Node): void => {
      if (mutatorCandidates.has(adjacent)) return
      mutatorCandidates.add(adjacent)
      candidateQueue.push(adjacent)
    }
    for (const adjacent of aliasEdges.get(declaration) ?? []) addAdjacent(adjacent)
    for (const adjacent of reverseAliasEdges.get(declaration) ?? []) addAdjacent(adjacent)
  }

  const mutatorAliases = new Map<ts.Node, Set<MutatorFact>>()
  const mutatorDependents = new Map<ts.Node, Set<ts.Node>>()
  const pendingMutatorFacts: { readonly declaration: ts.Node; readonly fact: MutatorFact }[] = []
  let pendingMutatorIndex = 0
  const addMutatorFact = (declaration: ts.Node, fact: MutatorFact): void => {
    let facts = mutatorAliases.get(declaration)
    if (!facts) {
      facts = new Set<MutatorFact>()
      mutatorAliases.set(declaration, facts)
    }
    if (facts.has(fact)) return
    facts.add(fact)
    pendingMutatorFacts.push({ declaration, fact })
  }
  const assignedMutatorCandidates = new Set<ts.Node>()
  for (const write of aliasWrites) {
    if (!mutatorCandidates.has(write.target)) continue
    assignedMutatorCandidates.add(write.target)
    const intrinsic = intrinsicMutatorOf(write.value)
    if (intrinsic) {
      addMutatorFact(write.target, intrinsic)
      continue
    }
    if (mutatorSpellingOf(write.value)) {
      addMutatorFact(write.target, 'UNKNOWN')
      continue
    }
    const sourceExpression = unwrapErasedExpression(write.value)
    const source = ts.isIdentifier(sourceExpression) ? bindingOf(sourceExpression) : null
    if (source !== null && mutatorCandidates.has(source)) {
      const dependents = mutatorDependents.get(source)
      if (dependents) dependents.add(write.target)
      else mutatorDependents.set(source, new Set([write.target]))
    } else addMutatorFact(write.target, 'UNKNOWN')
  }
  for (const declaration of mutatorCandidates) {
    if (!assignedMutatorCandidates.has(declaration)) addMutatorFact(declaration, 'UNKNOWN')
  }
  const propagateMutatorFacts = (): void => {
    while (pendingMutatorIndex < pendingMutatorFacts.length) {
      const { declaration, fact } = pendingMutatorFacts[pendingMutatorIndex++]!
      for (const dependent of mutatorDependents.get(declaration) ?? []) addMutatorFact(dependent, fact)
    }
  }
  propagateMutatorFacts()
  for (const declaration of mutatorCandidates) {
    if ((mutatorAliases.get(declaration)?.size ?? 0) === 0) addMutatorFact(declaration, 'UNKNOWN')
  }
  propagateMutatorFacts()

  const directMutator = (expression: ts.Expression): MutatorPath | null => {
    const intrinsic = intrinsicMutatorOf(expression)
    if (intrinsic) return intrinsic
    const current = unwrapErasedExpression(expression)
    if (!ts.isIdentifier(current)) return null
    const declaration = bindingOf(current)
    const facts = declaration === null ? undefined : mutatorAliases.get(declaration)
    if (!facts || facts.size !== 1 || facts.has('UNKNOWN')) return null
    for (const fact of facts) if (fact !== 'UNKNOWN') return fact
    return null
  }
  const isUntrustedMutator = (expression: ts.Expression): boolean => {
    if (mutatorSpellingOf(expression) && intrinsicMutatorOf(expression) === null) return true
    const current = unwrapErasedExpression(expression)
    if (!ts.isIdentifier(current)) return false
    const declaration = bindingOf(current)
    const facts = declaration === null ? undefined : mutatorAliases.get(declaration)
    return facts !== undefined && (facts.size !== 1 || facts.has('UNKNOWN'))
  }

  const invalidateIntrinsicMember = (
    target: ts.Expression,
    key: string | null,
    site: ts.CallExpression,
    keyExpression?: ts.Expression
  ): void => {
    if (!isIntrinsicSurface(target) && !standardGlobalValue(target)) return
    if (key === null) {
      const actualKeys = keyExpression === undefined ? [] : keyReader.keysOfKeyExpression(keyExpression)
      if (keyExpression !== undefined && actualKeys.every((one) => one.kind !== 'every')) {
        markIntrinsicPrototypeKeys(target, actualKeys)
        for (const actual of actualKeys) {
          if (actual.kind === 'name') markOverwrittenMember(target, actual.name, site)
          else if (actual.kind === 'prefix') {
            for (const member of checker.getPropertiesOfType(checker.getTypeAtLocation(target))) {
              if (member.name.startsWith(actual.prefix)) markOverwrittenMember(target, member.name, site)
            }
          }
        }
        return
      }
      if (standardGlobalValue(target)) invalidateAllIntrinsicTrust(target)
      else if (!isProgramSymbolKeyExpression(keyExpression)) invalidateForSurfaceWrite(target, target)
      return
    }
    markOverwrittenMember(target, key, site)
  }
  const invalidateBulkSource = (target: ts.Expression, source: ts.Expression, site: ts.CallExpression): void => {
    if (!isIntrinsicSurface(target) && !standardGlobalValue(target)) return
    const current = unwrapErasedExpression(source)
    if (!ts.isObjectLiteralExpression(current)) return
    for (const property of current.properties) {
      if (ts.isSpreadAssignment(property)) continue
      invalidateIntrinsicMember(target, staticPropertyName(property.name), site)
    }
  }
  for (const node of nodes) {
    if (!ts.isCallExpression(node)) continue
    const mutator = directMutator(node.expression)
    const target = node.arguments[0]
    if (mutator && target) {
      if (mutator !== 'Object.assign' && mutator !== 'Object.defineProperties')
        markIntrinsicPrototypeKeys(target, staticMutatorKeys(node, mutator))
      if (
        mutator === 'Object.defineProperty' ||
        mutator === 'Reflect.defineProperty' ||
        mutator === 'Reflect.set' ||
        mutator === 'Reflect.deleteProperty'
      ) {
        invalidateIntrinsicMember(target, node.arguments[1] ? staticKeyExpression(node.arguments[1]) : null, node, node.arguments[1])
      } else if (mutator === 'Object.assign') {
        for (const source of node.arguments.slice(1)) invalidateBulkSource(target, source, node)
      } else if (mutator === 'Object.defineProperties') {
        const source = node.arguments[1]
        if (source) invalidateBulkSource(target, source, node)
        else invalidateIntrinsicMember(target, null, node)
      }
      continue
    }
    if (!isUntrustedMutator(node.expression) && !mutatorSpellingOf(node.expression)) continue
    if (node.arguments.some((argument) => isIntrinsicSurface(argument) || standardGlobalValue(argument))) {
      invalidateAllIntrinsicTrust(node)
    }
  }

  type RestRead = { readonly kind: 'object'; readonly excluded: ReadonlySet<string> } | { readonly kind: 'array'; readonly offset: number }
  type PatternRead = { readonly source: ts.Expression; readonly keys: readonly (string | null)[]; readonly rest: RestRead | null }
  const patternReads = new Map<ts.Node, PatternRead[]>()
  const addPatternRead = (
    target: ts.Expression,
    source: ts.Expression,
    keys: readonly (string | null)[],
    rest: RestRead | null = null
  ): void => {
    const declaration = bindingOf(target)
    if (declaration === null) return
    const reads = patternReads.get(declaration)
    const read = { source, keys, rest }
    if (reads) reads.push(read)
    else patternReads.set(declaration, [read])
  }
  const recordPatternReads = (pattern: ts.Node, source: ts.Expression, keys: readonly (string | null)[] = []): void => {
    if (ts.isIdentifier(pattern)) {
      addPatternRead(pattern, source, keys)
      return
    }
    if (ts.isObjectBindingPattern(pattern)) {
      const excluded = new Set<string>()
      for (const property of pattern.elements) {
        if (property.dotDotDotToken) continue
        const name = property.propertyName ?? property.name
        const key = ts.isObjectBindingPattern(name) || ts.isArrayBindingPattern(name) ? null : staticPropertyName(name)
        if (key !== null) excluded.add(key)
      }
      for (const property of pattern.elements) {
        if (property.dotDotDotToken) {
          if (ts.isIdentifier(property.name)) addPatternRead(property.name, source, keys, { kind: 'object', excluded })
          continue
        }
        const name = property.propertyName ?? property.name
        const key = ts.isObjectBindingPattern(name) || ts.isArrayBindingPattern(name) ? null : staticPropertyName(name)
        recordPatternReads(property.name, source, [...keys, key])
        if (property.initializer) recordPatternReads(property.name, property.initializer)
      }
      return
    }
    if (ts.isObjectLiteralExpression(pattern)) {
      const excluded = new Set<string>()
      for (const property of pattern.properties) {
        if (ts.isSpreadAssignment(property)) continue
        const key = staticPropertyName(property.name)
        if (key !== null) excluded.add(key)
      }
      for (const property of pattern.properties) {
        if (ts.isSpreadAssignment(property)) {
          addPatternRead(property.expression, source, keys, { kind: 'object', excluded })
          continue
        }
        if (ts.isShorthandPropertyAssignment(property)) {
          addPatternRead(property.name, source, [...keys, property.name.text])
          if (property.objectAssignmentInitializer) addPatternRead(property.name, property.objectAssignmentInitializer, [])
          continue
        }
        if (!ts.isPropertyAssignment(property)) continue
        const key = staticPropertyName(property.name)
        recordPatternReads(property.initializer, source, [...keys, key])
      }
      return
    }
    if (!ts.isArrayBindingPattern(pattern) && !ts.isArrayLiteralExpression(pattern)) return
    const elements = pattern.elements
    for (let index = 0; index < elements.length; index++) {
      const element = elements[index]
      if (!element || ts.isOmittedExpression(element)) continue
      if (ts.isBindingElement(element)) {
        if (element.dotDotDotToken) {
          if (ts.isIdentifier(element.name)) addPatternRead(element.name, source, keys, { kind: 'array', offset: index })
        } else {
          recordPatternReads(element.name, source, [...keys, String(index)])
          if (element.initializer) recordPatternReads(element.name, element.initializer)
        }
        continue
      }
      if (ts.isSpreadElement(element)) addPatternRead(element.expression, source, keys, { kind: 'array', offset: index })
      else recordPatternReads(element, source, [...keys, String(index)])
    }
  }
  for (const node of nodes) {
    if (
      ts.isVariableDeclaration(node) &&
      node.initializer &&
      (ts.isObjectBindingPattern(node.name) || ts.isArrayBindingPattern(node.name))
    ) {
      recordPatternReads(node.name, node.initializer)
    } else if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      (ts.isObjectLiteralExpression(unwrapErasedExpression(node.left)) || ts.isArrayLiteralExpression(unwrapErasedExpression(node.left)))
    ) {
      recordPatternReads(unwrapErasedExpression(node.left) as ts.ObjectLiteralExpression | ts.ArrayLiteralExpression, node.right)
    }
  }
  const argumentsUsesByOwner = new Map<ts.SignatureDeclaration, ts.Identifier[]>()
  const argumentsStorageByOwner = new Map<ts.SignatureDeclaration, ts.Identifier>()
  const argumentsStorageOfExpression = new Map<ts.Identifier, ts.Identifier>()
  const argumentsOwnerOf = (identifier: ts.Identifier): ts.SignatureDeclaration | null => {
    for (let current: ts.Node | undefined = identifier.parent; current; current = current.parent) {
      if (ts.isArrowFunction(current)) continue
      if (ts.isFunctionLike(current)) return current
    }
    return null
  }
  for (const node of nodes) {
    if (!ts.isIdentifier(node) || node.text !== 'arguments') continue
    const parent = node.parent
    if (
      (ts.isPropertyAccessExpression(parent) && parent.name === node) ||
      ((ts.isPropertyAssignment(parent) ||
        ts.isMethodDeclaration(parent) ||
        ts.isGetAccessorDeclaration(parent) ||
        ts.isSetAccessorDeclaration(parent)) &&
        parent.name === node)
    ) {
      continue
    }
    const owner = argumentsOwnerOf(node)
    if (!owner) continue
    let storage = argumentsStorageByOwner.get(owner)
    if (!storage) {
      storage = node
      argumentsStorageByOwner.set(owner, storage)
    }
    argumentsStorageOfExpression.set(node, storage)
    const uses = argumentsUsesByOwner.get(owner)
    if (uses) uses.push(node)
    else argumentsUsesByOwner.set(owner, [node])
  }

  type ReachableCall = {
    readonly call: ts.CallExpression | ts.NewExpression
    readonly declaration: ts.SignatureDeclaration | ts.JSDocSignature
    readonly callable: ts.Expression
    readonly arguments: readonly ts.Expression[]
    readonly thisArgument: ts.Expression | null
    readonly explicitThis: ExplicitThisCallFrame | null
    readonly frame: SourceInvocationFrame | null
  }
  const reachableCalls: ReachableCall[] = []
  const reachableCallOfNode = new Map<ts.CallExpression | ts.NewExpression, ReachableCall>()
  const reachableTargetsOfNode = new Map<ts.CallExpression | ts.NewExpression, ReachableCall[]>()
  const overwrittenCalls = new Set<ts.CallExpression | ts.NewExpression>()
  const callDeclarationAt = (call: ts.CallExpression | ts.NewExpression): ts.SignatureDeclaration | ts.JSDocSignature | undefined =>
    overwrittenCalls.has(call) ? undefined : (reachableCallOfNode.get(call)?.declaration ?? checker.getResolvedSignature(call)?.declaration)
  // Receiver, parameter and stored-call closure must consume the same proof
  // context. A private named-function-only enumeration loses stored methods.
  const callableFrames = closedCallableAuthorityOf(
    checker,
    flow,
    publishedTypeAt,
    (owner) => argumentsUsesByOwner.get(owner),
    (call) => {
      if (!isAuthenticatedInvocationWrapper(call)) return false
      const callee = unwrapErasedExpression(call.expression)
      if (!ts.isPropertyAccessExpression(callee) && !ts.isElementAccessExpression(callee)) return false
      const key = staticKeyOf(callee)
      return key !== null && invocationLedger.requirePrototypeKeys('Function', { names: [key] }, call)
    }
  )
  const sourceInvocationFacts = new Map<ts.CallExpression, SourceInvocationFact>()
  const sourceFrameOwnedCalls = new Set<ts.CallExpression>()
  const refusedSourceInvocationCalls = new Set<ts.CallExpression>()
  const sourceJointInvocationIsClosed = (call: ts.CallExpression): boolean => {
    const fact = sourceInvocationFacts.get(call)
    return (
      sourceJointInvocationCalls.has(call) &&
      fact !== undefined &&
      !trustSeed.rejectedCallableProofs.has(call) &&
      !incompleteSourceInvocationCalls.has(call) &&
      !refusedSourceInvocationCalls.has(call) &&
      sourceInvocationFactHasJointTargets(flow, fact)
    )
  }
  /**
   * Source-owned calls whose EVERY candidate callee is a body compiled here.
   *
   * A wildcard exists to cover what this census cannot walk. A call into
   * program text is not that: whatever body it selects, that body's own
   * intrinsic writes are spelled in files this walk visits, and are recorded
   * where they are spelled -- so the argument reaches nothing new. The
   * wildcard is owed only where the callee may be EXTERNAL (an ambient host
   * function, a replaced intrinsic, a value this program never allocated),
   * because external code is not walked and could write any key on anything
   * it is handed. Refusing to tell those two apart is what made hundreds of
   * refused source invocations -- `properties.remove( item )` and its kin --
   * file `*` for the whole program, which in turn refused every
   * `Object.prototype` key obligation and blocked the certificate.
   *
   * `every`, not `some`: one ambient candidate is a possible external callee
   * and the wildcard is owed again. Candidates are the checker's and the
   * inference round's selections plus reachability's discovered bodies, which
   * is the same evidence `sourceOwnedOrdinaryCall` weighs.
   */
  const programBodyOnlyCalls = new Set<ts.CallExpression>()
  const lexicalProgramBodyCalls = new Set<ts.CallExpression>()

  /** `GEA_PROGRAM_BODY_DEBUG=1` attributes every rejected site to the guard that rejected it. */
  const programBodyGuardCounts = {
    seen: 0,
    notCompiled: 0,
    replaced: 0,
    targetExternal: 0,
    closedCalleeRefused: 0,
    admitted: 0,
    receiverSeen: 0,
    receiverTracedGlobal: 0,
    receiverCleared: 0,
    receiverWildcard: 0
  }
  const incompleteSourceInvocationCalls = new Set<ts.CallExpression>()
  // ONE spelling of "no consumer models this frame's forwarding". Two sites
  // asked this and could disagree. `destructured-parameter` is the single
  // unresolved reason this census still models itself, in the binding-pattern
  // walk below; spread arguments and `arguments` reads are not modelled here,
  // so they do leave the call incomplete. Delete this exception together with
  // that walk, once the shared layout grows per-binding-element slots.
  const frameForwardingIsModelled = (frame: SourceInvocationFrame): boolean =>
    frame.forwarding.kind === 'values' || frame.forwarding.reason === 'destructured-parameter'
  const watchedInvocationFact = process.env['GEA_CLOSED_CALLEE_WATCH']
  const watchesInvocationFact = (call: ts.Node): boolean =>
    watchedInvocationFact !== undefined && (watchedInvocationFact === '*' || call.getText().includes(watchedInvocationFact))
  let wipSites = 0 // WIP-SOLVER-TIMING
  let wipClosedMs = 0
  let wipSlowest = 0
  for (const site of reachableFlowCalls) {
    if (++wipSites % 500 === 0)
      progress(
        `host-mutations call sites ${wipSites}/${reachableFlowCalls.length}, closedCalleeBodiesOf ${(wipClosedMs / 1000).toFixed(1)}s, slowest ${(wipSlowest / 1000).toFixed(1)}s`
      )
    const explicitDeclaration = site.explicitThis ? flow.targetOf(site.explicitThis.callee)?.declaration : null
    const staticDeclaration =
      explicitDeclaration && ts.isFunctionLike(explicitDeclaration)
        ? explicitDeclaration
        : (site.inferredDeclaration ?? site.checkerDeclaration ?? checker.getResolvedSignature(site.call)?.declaration)
    const sourceOwnedOrdinaryCall =
      ts.isCallExpression(site.call) &&
      !site.operands.explicitThis &&
      (site.operands.dispatch.kind === 'member' ||
        site.operands.dispatch.kind === 'lexical-super' ||
        site.operands.dispatch.kind === 'super-constructor') &&
      [site.inferredDeclaration, site.checkerDeclaration, ...site.targets].some(
        (declaration) =>
          declaration !== undefined &&
          declaration !== null &&
          isRealCallableDeclaration(declaration) &&
          !declaration.getSourceFile().isDeclarationFile &&
          'body' in declaration &&
          declaration.body !== undefined
      )
    // The population below does NOT reuse `sourceOwnedOrdinaryCall`'s dispatch
    // restriction. That predicate answers a different question (does a source
    // frame own this invocation's argument forwarding), and it excludes
    // `direct` dispatch -- a plain `onLoad( buffer )` or `getDimensions( image )`,
    // which is the shape most likely to name a body compiled here. What this
    // rule needs instead is stated by its own guards below: the checker
    // selected a compiled body, nothing can replace it, and no candidate is
    // external. `explicitThis` stays excluded because `f.call( receiver, ... )`
    // re-points the receiver without renaming the callee.
    if (!site.operands.explicitThis && ts.isCallExpression(site.call) && !trustSeed.rejectedCallableProofs.has(site.call)) {
      const callee = unwrapErasedExpression(site.call.expression)
      if (ts.isIdentifier(callee)) {
        const declaration = flow.targetOf(callee)?.declaration
        const file = callee.getSourceFile()
        // A prototype write cannot replace an unchanged lexical binding.
        // Script globals and dynamic lookup do not have that guarantee.
        if (
          declaration &&
          ts.isFunctionDeclaration(declaration) &&
          (ts.isExternalModule(file) || sourceCommonJsScopeIsClosed(flow, file)) &&
          isStrictContext(callee, flow.buildIsStrict) &&
          !dynamicCodeCalleeExists() &&
          sourceCallableObjectOf(checker, flow, callee) === declaration
        )
          lexicalProgramBodyCalls.add(site.call)
      }
      const compiledBody = (declaration: ts.Node | undefined | null): declaration is ts.SignatureDeclaration =>
        declaration !== undefined &&
        declaration !== null &&
        isRealCallableDeclaration(declaration) &&
        !declaration.getSourceFile().isDeclarationFile &&
        'body' in declaration &&
        (declaration as ts.FunctionLikeDeclarationBase).body !== undefined
      // A body is only what this call reaches while nothing can put a
      // different callable in its place: the member slot that holds it, and
      // the class binding the slot belongs to, must be unwritten. The
      // `Writer.prototype.write = external` and `Light = opaque()` are
      // exactly these two replacements, and both make the callee external
      // again (`global-this-host-bindings.test.ts` states both).
      const selectionIsIntact = (declaration: ts.SignatureDeclaration): boolean => {
        // Only a WHOLE-cell write replaces what a cell holds. A write to a
        // member of it does not: `Node.DEFAULT_AXIS = new Point()` is a
        // static field on the class, and counting it made every
        // `this.root.add( ... )` and `super.copy( ... )` on that class
        // read as a call through a replaceable callable.
        // `isIntrinsicSurface` above already filters writes the same way.
        //
        // A slot's OWN defining write does not replace what it holds either.
        // `Foo.prototype.bar = function () { ... }` -- the whole pre-class
        // library idiom -- writes the slot exactly once, with this very callable;
        // counting that write refused the call for being replaceable by
        // itself. A second write, with anything else, still refuses.
        const replaced = (node: ts.Node): boolean =>
          flow
            .writesToDeclaration(node)
            .some(
              (write) =>
                write.edge !== 'return' &&
                write.edge !== 'yield' &&
                write.slot === 'whole' &&
                (write.value === null || (unwrapErasedExpression(write.value) as ts.Node) !== (declaration as ts.Node))
            )
        // Walk out through the slot that holds the callable (a property
        // whose initializer is an arrow) to the class binding itself; a
        // write to any level puts a different callable in this call's path.
        let node: ts.Node = declaration
        while (true) {
          if (replaced(node)) return false
          const owner = node.parent
          if (
            !owner ||
            !(
              ts.isPropertyDeclaration(owner) ||
              ts.isClassDeclaration(owner) ||
              ts.isClassExpression(owner) ||
              // `export let invoke = (v) => {}; invoke = external` holds the
              // callable in a VARIABLE, and a live export binding is exactly
              // the slot a later write replaces. The callable node itself
              // carries no write; the binding that holds it does.
              ts.isVariableDeclaration(owner) ||
              ts.isPropertyAssignment(owner)
            )
          )
            return true
          node = owner
        }
      }
      // The CHECKER's own static resolution is required -- not a body
      // reachability discovered by name, and not the inference round's
      // attribution. A name match on an opaque receiver is the unsound
      // by-name callee closure this census has already measured and
      // rejected, and the inference round's attribution names the callee a
      // SETTLED call had, which `invoke( opaque(), globalThis )` then widens
      // without renaming it. Only a receiver the checker could type makes
      // the selection a statement about this call.
      const selected = site.checkerDeclaration
      const candidates = [selected, ...site.targets]
      // The checker cannot always NAME a declaration, and its silence is not a
      // statement that the callee is open. The factory-record idiom --
      // `function Properties() { function get( o ) { ... }; return { has,
      // get, ... } }`, then `properties.get( item )` -- types
      // `new Properties()` as `any`, because TS only infers a constructed
      // type from a `this.x = ...` body. `getResolvedSignature` names no
      // declaration for ANY call on that record, so this whole family (most
      // of a program's wildcard sites, where the idiom is pervasive) reached
      // the census as `no-checker-declaration`.
      //
      // `callable-reach.ts` already proves these closed from the ALLOCATION
      // rather than from the checker's type: the record literal is reached from
      // a `new` whose factory is compiled here, and the slot holding each
      // method is unwritten. That proof is strictly stronger than a checker
      // selection -- it refuses when the slot is replaced or the allocation
      // merges with anything opaque -- so it admits the call on its own.
      // `selectionIsIntact` is also a reason to ASK the allocation proof, not only
      // a missing body: `node.onBeforeDraw( ... )` names a compiled
      // `Node.prototype.onBeforeDraw`, but its slot is written elsewhere, so
      // the checker's pick alone is not what this call reaches. The allocation
      // proof answers the stronger question -- every value the slot can hold is a
      // body compiled here -- so a replaced-but-closed slot still admits.
      // `selectionIsIntact` is a syntactic answer: nothing in THIS program
      // writes the slot. It settles the callee only while no instance carrying
      // it has been handed to code this program cannot see -- that code can
      // write the slot itself. Taking it as sufficient skipped the closed-callee
      // authority, which knows about the escape, so `sink( receiver );
      // receiver.run( globalThis )` was admitted as running only program bodies
      // and never asked whether it hands the global object to an open callee.
      if (wipSites >= Number(process.env['GEA_WIP_TRACE_FROM'] ?? Infinity)) {
        const wipFile = site.call.getSourceFile()
        progress(
          `host-mutations site ${wipSites} ${wipFile.fileName.split('/').pop()}:${wipFile.getLineAndCharacterOfPosition(site.call.getStart(wipFile)).line + 1} ${site.call.getText(wipFile).replace(/\s+/g, ' ').slice(0, 100)}`
        )
      }
      const wipAt = performance.now()
      const closedBodies = callableFrames.closedCalleeBodiesOf?.(site.call) ?? null
      const wipTook = performance.now() - wipAt
      wipClosedMs += wipTook
      if (wipTook > wipSlowest) wipSlowest = wipTook
      const allocationProven =
        process.env['GEA_NO_ALLOCATION_PROVEN'] !== '1' &&
        closedBodies !== null &&
        closedBodies.length > 0 &&
        closedBodies.every(compiledBody) &&
        closedBodies.every(selectionIsIntact)
      if (process.env['GEA_PROGRAM_BODY_DEBUG']) {
        programBodyGuardCounts.seen++
        const describe = (declaration: ts.Node | undefined | null): string =>
          declaration === undefined || declaration === null
            ? 'no-checker-declaration'
            : !isRealCallableDeclaration(declaration)
              ? 'not-callable'
              : declaration.getSourceFile().isDeclarationFile
                ? 'ambient'
                : 'bodiless'
        // `closedBodies === null` -- the closed-callee authority refusing --
        // is a rejection reason in its own right, and it was MISSING here:
        // the ladder below reproduced only the checker-selection half of the
        // admission condition, so a call the checker resolved to a compiled,
        // unreplaced body was counted `admitted` and printed no
        // `[PB-REJECT]` line even though the authority had refused it and it
        // never entered `programBodyOnlyCalls`. That is the whole of the
        // `admitted=842 set=281` gap, and it is why every ranking taken off
        // this channel pointed at ambient builtins: on one server program most
        // of the asking sites were in this bucket and NONE of them appeared
        // in the rejection list -- `this.emit( 'error', e )` 39,
        // `outgoing.writeHead` 9, `incoming.on`/`off`, `super.on`/`once`/
        // `emit`, `this.push`. Ranked wrong, they sent two sessions after the
        // wrong lever.
        const why = allocationProven
          ? 'admitted'
          : !compiledBody(selected)
            ? describe(selected)
            : !selectionIsIntact(selected)
              ? 'replaced'
              : !candidates.every(compiledBody)
                ? 'target-external'
                : closedBodies === null
                  ? 'closed-callee-refused'
                  : 'admitted'
        if (why === 'admitted') programBodyGuardCounts.admitted++
        else if (why === 'replaced') programBodyGuardCounts.replaced++
        else if (why === 'target-external') programBodyGuardCounts.targetExternal++
        else if (why === 'closed-callee-refused') programBodyGuardCounts.closedCalleeRefused++
        else programBodyGuardCounts.notCompiled++
        if (why !== 'admitted') {
          const file = site.call.getSourceFile()
          const position = file.getLineAndCharacterOfPosition(site.call.getStart(file))
          const where = `${displayPath(file.fileName)}:${position.line + 1}`
          programBodyRejections.push(`${why} :: ${where} ${site.call.getText(file).slice(0, 80).replace(/\s+/g, ' ')}`)
        }
      }
      // `closedBodies === null` is the closed-callee authority REFUSING, and
      // its refusal covers what `selectionIsIntact` cannot see: an instance of
      // this family handed to code we did not compile, which can install a
      // body no write here would show.
      if (
        allocationProven ||
        (closedBodies !== null && compiledBody(selected) && selectionIsIntact(selected) && candidates.every(compiledBody))
      )
        programBodyOnlyCalls.add(site.call)
    }
    let invocationFact: SourceInvocationFact | null = null
    if (ts.isCallExpression(site.call) && !trustSeed.rejectedCallableProofs.has(site.call)) {
      const call = site.call
      const proof = invocationLedger.capture(() => callableFrames.invocationFactOf(call))
      if (watchesInvocationFact(call)) {
        const fact = proof.value
        debugSite(
          call,
          `[HOST-INVOCATION-FACT] frames=${fact?.frames.length ?? 'open'} joint=${fact !== null && sourceInvocationFactHasJointTargets(flow, fact)} forwarded=${fact?.frames.every(frameForwardingIsModelled) ?? false} receipts=${proof.requirements.length}`
        )
        for (const requirement of proof.requirements.slice(0, 4))
          debugSite(
            requirement.location,
            `[HOST-INVOCATION-RECEIPT] captured ${requirement.intrinsic} ${intrinsicProtocolRequirementKind(requirement) ?? 'whole'}`
          )
      }
      if (proof.value !== null && proof.value.frames.length > 0) {
        invocationFact = proof.value
        sourceInvocationFacts.set(call, proof.value)
        invocationRequirements.set(call, proof.requirements)
      }
    }
    if (sourceOwnedOrdinaryCall) {
      if (invocationFact === null) {
        // A source member call whose shared proof refused has no checker-selected
        // substitute. Keep it opaque so its arguments and result remain guarded.
        // Logged because this is the CAUSE side of the wildcard: a refused
        // invocation's result is opaque, an opaque value handed to any
        // unauthenticated callee is `global contained in unknown call argument`,
        // and that one wildcard blocks every host global in the program. The
        // channel used to print only the effect, so the program that lost its
        // whole host surface named a `String(...)` call and nothing else.
        if (process.env['GEA_DEBUG_GLOBAL_MUTATION']) debugSite(site.call, 'refused source invocation')
        refusedSourceInvocationCalls.add(site.call as ts.CallExpression)
        overwrittenCalls.add(site.call)
        continue
      }
    }
    const frameFact =
      ts.isCallExpression(site.call) && invocationFact !== null && !invocationFact.operands.explicitThis ? invocationFact : null
    if (frameFact !== null && frameFact.frames.every(frameForwardingIsModelled)) {
      if (sourceInvocationFactHasJointTargets(flow, frameFact)) sourceJointInvocationCalls.add(frameFact.call)
      const proof = invocationLedger.capture(() => sourceIntrinsicMemberInvocationOf(checker, flow, frameFact))
      if (proof.value !== null) {
        sourceIntrinsicReplacementCalls.add(frameFact.call)
        sourceIntrinsicInstallations.add(proof.value.installation)
        invocationRequirements.set(frameFact.call, [...(invocationRequirements.get(frameFact.call) ?? []), ...proof.requirements])
      }
    }
    if (
      frameFact !== null &&
      frameFact.operands !== site.operands &&
      frameFact.frames.length > 0 &&
      frameFact.frames.every(frameForwardingIsModelled)
    )
      programBodyOnlyCalls.add(site.call as ts.CallExpression)
    if (frameFact !== null) {
      sourceFrameOwnedCalls.add(site.call as ts.CallExpression)
      if (frameFact.frames.some((frame) => !frameForwardingIsModelled(frame)))
        incompleteSourceInvocationCalls.add(site.call as ts.CallExpression)
      // A base constructor entered through `super( ... )` binds `this` to
      // the object the derived constructor already owns; its `this` uses are
      // attributed below from the base body's own allocation-derived receiver
      // values (`enumeratedThisReceiversOf`), so the frame carries no
      // receiver operand to model and the call is complete without one.
      if (
        frameFact.frames.some(
          (frame) =>
            frame.receiverUses.length > 0 &&
            frame.layout.receiver.kind !== 'expression' &&
            frame.layout.receiver.kind !== 'global-object' &&
            frame.layout.receiver.kind !== 'undefined' &&
            !(frame.layout.receiver.kind === 'lexical' && frame.layout.receiver.source === 'super-constructor')
        )
      )
        incompleteSourceInvocationCalls.add(site.call as ts.CallExpression)
    }
    const targets =
      frameFact !== null
        ? frameFact.frames.map((frame) => ({ declaration: frame.body, frame }))
        : [...new Set([staticDeclaration, ...site.targets])].map((declaration) => ({ declaration, frame: null }))
    for (const { declaration, frame } of targets) {
      if (!declaration || !isRealCallableDeclaration(declaration)) continue
      const declarationName = ts.getNameOfDeclaration(declaration)
      const declarationSymbol = declarationName ? actualSymbol(checker.getSymbolAtLocation(declarationName)) : null
      if (declarationSymbol && intrinsicSymbolIsOverwritten(declarationSymbol)) {
        overwrittenCalls.add(site.call)
        continue
      }
      const actualOperands = frameFact?.operands ?? site.operands
      const argumentsArray = actualOperands.args
      const callable = actualOperands.callee
      const thisArgument = actualOperands.receiver
      const reachableCall = {
        call: site.call,
        declaration,
        callable,
        arguments: argumentsArray,
        thisArgument,
        explicitThis: actualOperands.explicitThis ? site.explicitThis : null,
        frame
      }
      reachableCalls.push(reachableCall)
      if ((frameFact !== null && frame === frameFact.frames[0]) || (frameFact === null && declaration === staticDeclaration))
        reachableCallOfNode.set(site.call, reachableCall)
      const targets = reachableTargetsOfNode.get(site.call)
      if (targets) targets.push(reachableCall)
      else reachableTargetsOfNode.set(site.call, [reachableCall])
      // The shared frame models identifier parameters only: a binding-pattern
      // parameter is published as `forwarding: unresolved/destructured-parameter`.
      // That explicit missing-fact state is not a modelled forwarding, so the
      // pattern-element walk below still owns those reads. Skipping it whenever
      // *any* frame existed read "frame present" as "frame complete" and dropped
      // every binding element and every parameter default with it.
      // The shared frame models identifier parameters only: a binding-pattern
      // parameter is published as `forwarding: unresolved/destructured-parameter`.
      // That explicit missing-fact state is not a modelled forwarding, so the
      // pattern-element walk below still owns those reads. Skipping it whenever
      // *any* frame existed read "frame present" as "frame complete" and dropped
      // every binding element and every parameter default with it.
      if (frame !== null && frame.forwarding.kind === 'values') continue
      const parameters = runtimeParametersOf(declaration)
      for (let index = 0; index < parameters.length; index++) {
        const parameter = parameters[index]!
        const argument = argumentsArray[index]
        if (parameter.dotDotDotToken) {
          if (!ts.isArrayBindingPattern(parameter.name)) continue
          for (let restIndex = 0; restIndex < parameter.name.elements.length; restIndex++) {
            const element = parameter.name.elements[restIndex]
            const restArgument = argumentsArray[index + restIndex]
            if (!element || ts.isOmittedExpression(element) || !restArgument || ts.isSpreadElement(restArgument)) continue
            if (ts.isBindingElement(element)) recordPatternReads(element.name, restArgument)
          }
          continue
        }
        if (ts.isIdentifier(parameter.name)) continue
        if (argument && !ts.isSpreadElement(argument)) recordPatternReads(parameter.name, argument)
        if (parameter.initializer) recordPatternReads(parameter.name, parameter.initializer)
      }
    }
  }

  /**
   * This is a may-alias graph, not a type inference.  It deliberately follows
   * only concrete identity-preserving edges the shared flow index records and
   * source object/array literals spell.
   *
   * The old recursive reader treated every active property read as unknown.
   * That made a closed local SCC look like an escape, and repeated the same
   * traversal once for every candidate mutation.  Here a value node carries
   * identity terms through a condensed copy graph.  A closed SCC has no seed,
   * so it proves neither `globalThis` nor an opaque escape; a sibling edge is
   * still an ordinary union edge and cannot be hidden by the cycle.
   */
  const receiverReferencesOf = (declaration: ts.SignatureDeclaration | ts.JSDocSignature): readonly ReceiverReference[] =>
    flow.receiverReferencesToDeclaration(declaration)

  const enumeratedThisReceiversOf = (thisExpression: ts.Node): readonly ts.Expression[] | null => {
    let enclosing: ts.Node | undefined = thisExpression.parent
    while (enclosing && !(isRealCallableDeclaration(enclosing) && !ts.isArrowFunction(enclosing))) enclosing = enclosing.parent
    if (!enclosing || !isRealCallableDeclaration(enclosing) || trustSeed.rejectedCallableProofs.has(enclosing)) return null
    const declaration = enclosing
    const proof = invocationLedger.capture(() => callableFrames.receiverValuesOf?.(declaration) ?? null)
    if (proof.value !== null) retainRequirements(enclosing, proof.requirements)
    return proof.value
  }

  /**
   * Every value that can reach a PARAMETER through this program's own call
   * sites -- `enumeratedThisReceiversOf`'s own question, asked of an argument
   * instead of a receiver. A parameter nobody reassigns is not "no
   * information": `writesOf` only sees body-local writes, and an unannotated
   * module-private helper (`drawItem( item, view, style, group )`) is never
   * reassigned yet is called from
   * every one of its own call sites with a real, known value. Filing that as
   * "no evidence" and sealing to `OPAQUE_UNKNOWN` is the fail-open half of
   * `containsGlobal` this proof closes: `callableFrames.parameterValuesOf`
   * is the shared closed-caller authority that already enumerates every
   * reachable argument (including defaults) and already fails CLOSED --
   * `null` -- the moment the enclosing function escapes into a slot, is
   * exported, uses `arguments`/spread, or has a rest parameter anywhere in
   * its list. This function does not re-derive any of that; it only asks.
   */
  const executingParameterValues = new Map<ts.ParameterDeclaration, readonly ts.Expression[] | null>()
  const enumeratedParameterValuesOf = (parameter: ts.ParameterDeclaration, use?: ts.Node): readonly ts.Expression[] | null => {
    const owner = parameter.parent
    if (!isRealCallableDeclaration(owner) || trustSeed.rejectedCallableProofs.has(owner)) return null
    try {
      let values = use === undefined ? executingParameterValues.get(parameter) : undefined
      if (values === undefined) {
        // Storage already links every staged input. When the closed-frame
        // authority confirms that set covers the formal, the execution
        // solver can neither add a new origin nor remove a staged edge.
        const staged = use === undefined ? stagedWhole.get(parameter) : undefined
        if (staged?.length) {
          let coverage:
            { readonly value: readonly ts.Expression[] | null; readonly requirements: readonly IntrinsicProtocolRequirement[] } | undefined
          try {
            coverage = invocationLedger.capture(() => callableFrames.parameterValuesOf(parameter))
          } catch {
            // The closed-frame authority can refuse legacy constructor shapes.
          }
          if (coverage?.value?.length && coverage.value.every((value) => staged.includes(value))) {
            retainRequirements(owner, coverage.requirements)
            executingParameterValues.set(parameter, coverage.value)
            return coverage.value
          }
        }
        if (process.env['GEA_DEBUG_PARAMETER_ORIGIN']) debugSite(parameter, 'solving parameter origin')
        const executing = invocationLedger.capture(() => sourceExecutingParameterValuesOf(checker, flow, parameter, use))
        values = executing.value
        if (values !== null) retainRequirements(owner, executing.requirements)
        // Expansion can see one formal through many identifier nodes.
        // Register its requirements on the owner once per census.
        if (use === undefined) executingParameterValues.set(parameter, values)
      }
      if (values !== null) return values
      // `callableFrames.parameterValuesOf` is a live, actively-edited proof
      // (`flow/callable-reach.ts`'s `closedCallerSitesUncached` /
      // `baseMemberOf`); measured against a bare `new`-invoked JS constructor
      // function with nested function-declaration helpers -- the pre-class
      // library constructor shape -- it can throw rather than return `null`
      // (`checker.getBaseTypes` on a non-class constructor type). A caller
      // proof this file cannot evaluate is exactly the "cannot be closed"
      // case the soundness rule already names: catch it and fail CLOSED,
      // the same outcome a clean `null` would have produced, instead of
      // taking the whole compiler down over a question nothing asked before
      // this fix existed.
      const proof = invocationLedger.capture(() => callableFrames.parameterValuesOf(parameter))
      if (proof.value !== null) retainRequirements(owner, proof.requirements)
      return proof.value
    } catch {
      return null
    }
  }

  const writesByDeclaration = new Map<ts.Node, readonly ValueWrite[]>()
  const writesOf = (declaration: ts.Node): readonly ValueWrite[] => {
    const cached = writesByDeclaration.get(declaration)
    if (cached) return cached
    // The flow index's own list when every write is reachable, as nearly all
    // are: a filtered copy per declaration held the same list twice.
    const all = flow.writesToDeclaration(declaration)
    const reachableOnly = all.filter((write) => flowSiteIsReachable(write.site))
    const writes = reachableOnly.length === all.length ? all : reachableOnly
    writesByDeclaration.set(declaration, writes)
    return writes
  }
  type StagedMemberWrite =
    | { readonly key: string | null; readonly kind: 'value'; readonly source: ts.Expression }
    | { readonly key: string | null; readonly kind: 'descriptor'; readonly source: ts.Expression }
  type StagedBulkWrite = { readonly kind: 'assign' | 'descriptors'; readonly source: ts.Expression }
  const stagedWhole = new Map<ts.Node, ts.Expression[]>()
  // A complete source invocation frame decides, per call, whether a
  // parameter's default runs: its `argument-undefined` entry is staged above
  // exactly when the default may activate. The index's `default-parameter`
  // write states only that the initializer exists, so once every reachable
  // call of a body went through such a frame that write would put the default
  // on a cell whose every call supplied a defined value -- `run({})` reading
  // `= globalThis` as a possible global. A body with one call the frame did
  // not fully own keeps the index's conservative write.
  const frameDecidedBodies = new Set<ts.Node>()
  const frameUndecidedBodies = new Set<ts.Node>()
  const stagedMembers = new Map<ts.Node, StagedMemberWrite[]>()
  const stagedBulk = new Map<ts.Node, StagedBulkWrite[]>()
  const pushStagedMemberToDeclaration = (declaration: ts.Node, write: StagedMemberWrite): void => {
    const writes = stagedMembers.get(declaration)
    if (writes) writes.push(write)
    else stagedMembers.set(declaration, [write])
  }
  const pushStagedMember = (target: ts.Expression, write: StagedMemberWrite): void => {
    const declaration = bindingOf(target)
    if (declaration === null) return
    pushStagedMemberToDeclaration(declaration, write)
  }
  const pushStagedBulk = (target: ts.Expression, write: StagedBulkWrite): void => {
    const declaration = bindingOf(target)
    if (declaration === null) return
    const writes = stagedBulk.get(declaration)
    if (writes) writes.push(write)
    else stagedBulk.set(declaration, [write])
  }
  const literalKeyOf = (expression: ts.Expression | undefined): string | null => {
    if (!expression) return null
    const current = unwrapErasedExpression(expression)
    return ts.isStringLiteralLike(current) || ts.isNumericLiteral(current) ? current.text : null
  }
  for (const node of nodes) {
    if (!ts.isCallExpression(node)) continue
    const mutator = directMutator(node.expression)
    const target = node.arguments[0]
    if (!mutator || !target) continue
    if (mutator !== 'Object.assign' && mutator !== 'Object.defineProperties')
      markIntrinsicPrototypeKeys(target, staticMutatorKeys(node, mutator))
    if (mutator === 'Reflect.set') {
      const value = node.arguments[2]
      if (value) {
        const write = { key: literalKeyOf(node.arguments[1]), kind: 'value' as const, source: value }
        pushStagedMember(target, write)
        const receiver = node.arguments[3]
        if (receiver) pushStagedMember(receiver, write)
      }
    } else if (mutator === 'Object.defineProperty' || mutator === 'Reflect.defineProperty') {
      const descriptor = node.arguments[2]
      if (descriptor) pushStagedMember(target, { key: literalKeyOf(node.arguments[1]), kind: 'descriptor', source: descriptor })
    } else if (mutator === 'Object.assign') {
      for (const source of node.arguments.slice(1)) pushStagedBulk(target, { kind: 'assign', source })
    } else if (mutator === 'Object.defineProperties') {
      const descriptors = node.arguments[1]
      if (descriptors) pushStagedBulk(target, { kind: 'descriptors', source: descriptors })
    }
  }
  for (const call of reachableCalls) {
    if (call.frame !== null) {
      const frame = call.frame
      if (frame.forwarding.kind !== 'values') {
        if (!frameForwardingIsModelled(frame)) incompleteSourceInvocationCalls.add(call.call as ts.CallExpression)
        frameUndecidedBodies.add(frame.body)
        continue
      }
      if (frame.layout.arguments.kind !== 'positional') {
        incompleteSourceInvocationCalls.add(call.call as ts.CallExpression)
        frameUndecidedBodies.add(frame.body)
        continue
      }
      frameDecidedBodies.add(frame.body)
      const argumentsStorage = argumentsStorageByOwner.get(frame.body)
      for (const entry of frame.forwarding.entries) {
        const parameter = entry.parameter
        if (entry.argumentPosition !== null && argumentsStorage) {
          pushStagedMemberToDeclaration(argumentsStorage, {
            key: String(entry.argumentPosition),
            kind: 'value',
            source: entry.value
          })
        }
        if (parameter === null || !ts.isIdentifier(parameter.name)) continue
        const slot =
          entry.restElementPosition === null
            ? frame.layout.arguments.slots.find((candidate) => candidate.parameter === parameter)
            : undefined
        if (entry.activation === 'argument-undefined') {
          if (!slot || slot.kind !== 'single') {
            incompleteSourceInvocationCalls.add(call.call as ts.CallExpression)
            continue
          }
          if (slot.defaultActivation === 'never') continue
        } else if (entry.argumentPosition !== null && parameter.initializer) {
          if (slot?.kind === 'single' && slot.defaultActivation === 'always') continue
        }
        if (entry.restElementPosition !== null) {
          pushStagedMemberToDeclaration(parameter, {
            key: String(entry.restElementPosition),
            kind: 'value',
            source: entry.value
          })
        } else {
          const values = stagedWhole.get(parameter) ?? []
          if (!values.includes(entry.value)) values.push(entry.value)
          stagedWhole.set(parameter, values)
        }
      }
      continue
    }
    frameUndecidedBodies.add(call.declaration)
    const parameters = runtimeParametersOf(call.declaration)
    for (let index = 0; index < parameters.length; index++) {
      const parameter = parameters[index]!
      if (!ts.isParameter(parameter)) continue
      if (!parameter.dotDotDotToken && ts.isIdentifier(parameter.name)) {
        const argument = call.arguments[index]
        if (argument && !ts.isSpreadElement(argument)) {
          const values = stagedWhole.get(parameter) ?? []
          values.push(argument)
          stagedWhole.set(parameter, values)
        }
      }
      if (!parameter.dotDotDotToken || !ts.isIdentifier(parameter.name)) continue
      for (let argumentIndex = index; argumentIndex < call.arguments.length; argumentIndex++) {
        const argument = call.arguments[argumentIndex]!
        pushStagedMemberToDeclaration(parameter, {
          key: ts.isSpreadElement(argument) ? null : String(argumentIndex - index),
          kind: 'value',
          source: ts.isSpreadElement(argument) ? argument.expression : argument
        })
      }
    }
    const argumentsStorage = ts.isFunctionLike(call.declaration) ? argumentsStorageByOwner.get(call.declaration) : undefined
    if (!argumentsStorage) continue
    for (let index = 0; index < call.arguments.length; index++) {
      const argument = call.arguments[index]!
      pushStagedMemberToDeclaration(argumentsStorage, {
        key: ts.isSpreadElement(argument) ? null : String(index),
        kind: 'value',
        source: ts.isSpreadElement(argument) ? argument.expression : argument
      })
    }
  }
  type IndexedWrites = {
    readonly whole: readonly ts.Expression[]
    readonly members: ReadonlyMap<string, readonly ts.Expression[]>
    readonly everyMember: readonly ts.Expression[]
    readonly elements: readonly ts.Expression[]
    readonly contained: readonly ts.Expression[]
    readonly bulk: readonly ts.Expression[]
    readonly stagedMembers: readonly StagedMemberWrite[]
    readonly stagedBulk: readonly StagedBulkWrite[]
  }
  const indexedWritesByDeclaration = new Map<ts.Node, IndexedWrites>()
  // Most declarations have none of most write kinds; a kept list is copied at
  // its exact length, since `push` left each with room for seventeen.
  const noExpressions: readonly ts.Expression[] = []
  const noMemberWrites: ReadonlyMap<string, readonly ts.Expression[]> = new Map()
  const keptExpressions = (values: ts.Expression[]): readonly ts.Expression[] => (values.length === 0 ? noExpressions : values.slice())
  const noStagedMembers: readonly StagedMemberWrite[] = []
  const noStagedBulk: readonly StagedBulkWrite[] = []
  // A declaration with no write of any kind -- most of them -- shares one index.
  const noIndexedWrites: IndexedWrites = {
    whole: noExpressions,
    members: noMemberWrites,
    everyMember: noExpressions,
    elements: noExpressions,
    contained: noExpressions,
    bulk: noExpressions,
    stagedMembers: noStagedMembers,
    stagedBulk: noStagedBulk
  }
  const isEmptyIndex = (indexed: IndexedWrites): boolean =>
    indexed.whole.length === 0 &&
    indexed.members.size === 0 &&
    indexed.everyMember.length === 0 &&
    indexed.elements.length === 0 &&
    indexed.contained.length === 0 &&
    indexed.bulk.length === 0 &&
    indexed.stagedMembers.length === 0 &&
    indexed.stagedBulk.length === 0
  const indexedWritesOf = (declaration: ts.Node): IndexedWrites => {
    const cached = indexedWritesByDeclaration.get(declaration)
    if (cached) return cached
    const whole: ts.Expression[] = [...(stagedWhole.get(declaration) ?? [])]
    const everyMember: ts.Expression[] = []
    const elements: ts.Expression[] = []
    const contained: ts.Expression[] = []
    const bulk: ts.Expression[] = []
    const mutableMembers = new Map<string, ts.Expression[]>()
    const defaultDecided =
      ts.isParameter(declaration) && frameDecidedBodies.has(declaration.parent) && !frameUndecidedBodies.has(declaration.parent)
    for (const write of writesOf(declaration)) {
      if (!write.value) continue
      if (write.edge === 'default-parameter' && defaultDecided) continue
      if (write.slot === 'whole') whole.push(write.value)
      else if (write.slot === 'member' && write.member !== null) {
        everyMember.push(write.value)
        const members = mutableMembers.get(write.member)
        if (members) members.push(write.value)
        else mutableMembers.set(write.member, [write.value])
      } else if (write.slot === 'element') elements.push(write.value)
      else if (write.slot === 'collection-key' || write.slot === 'collection-value') contained.push(write.value)
      else if (write.slot === 'bulk') bulk.push(write.value)
    }
    const indexed: IndexedWrites = {
      whole: keptExpressions(whole),
      members: mutableMembers.size === 0 ? noMemberWrites : mutableMembers,
      everyMember: keptExpressions(everyMember),
      elements: keptExpressions(elements),
      contained: keptExpressions(contained),
      bulk: keptExpressions(bulk),
      stagedMembers: stagedMembers.get(declaration) ?? noStagedMembers,
      stagedBulk: stagedBulk.get(declaration) ?? noStagedBulk
    }
    indexedWritesByDeclaration.set(declaration, isEmptyIndex(indexed) ? noIndexedWrites : indexed)
    return indexed
  }
  const wholeValuesOf = (declaration: ts.Node): readonly ts.Expression[] => indexedWritesOf(declaration).whole
  const isFunctionObjectDeclaration = (declaration: ts.Node): boolean =>
    ts.isFunctionDeclaration(declaration) || ts.isMethodDeclaration(declaration) || ts.isFunctionExpression(declaration)

  type IndexedLiteral = {
    readonly valuesByKey: ReadonlyMap<string, readonly ts.Expression[]>
    readonly allValues: readonly ts.Expression[]
    readonly unknownKeyValues: readonly ts.Expression[]
    readonly spreads: readonly ts.Expression[]
  }
  const indexedLiterals = new Map<ts.ObjectLiteralExpression | ts.ArrayLiteralExpression, IndexedLiteral>()
  const indexedLiteralOf = (literal: ts.ObjectLiteralExpression | ts.ArrayLiteralExpression): IndexedLiteral => {
    const cached = indexedLiterals.get(literal)
    if (cached) return cached
    const mutableByKey = new Map<string, ts.Expression[]>()
    const allValues: ts.Expression[] = []
    const unknownKeyValues: ts.Expression[] = []
    const spreads: ts.Expression[] = []
    const add = (key: string | null, value: ts.Expression): void => {
      allValues.push(value)
      if (key === null) {
        unknownKeyValues.push(value)
        return
      }
      const values = mutableByKey.get(key)
      if (values) values.push(value)
      else mutableByKey.set(key, [value])
    }
    if (ts.isArrayLiteralExpression(literal)) {
      for (let index = 0; index < literal.elements.length; index++) {
        const element = literal.elements[index]
        if (!element || ts.isOmittedExpression(element)) continue
        if (ts.isSpreadElement(element)) spreads.push(element.expression)
        else add(String(index), element)
      }
    } else {
      for (const property of literal.properties) {
        if (ts.isSpreadAssignment(property)) {
          spreads.push(property.expression)
          continue
        }
        const key = staticPropertyName(property.name)
        if (ts.isPropertyAssignment(property)) add(key, property.initializer)
        else if (ts.isShorthandPropertyAssignment(property)) add(key, property.name)
        else if (ts.isGetAccessorDeclaration(property)) for (const returned of observableCompletionValuesOf(property)) add(key, returned)
      }
    }
    const indexed: IndexedLiteral = { valuesByKey: mutableByKey, allValues, unknownKeyValues, spreads }
    indexedLiterals.set(literal, indexed)
    return indexed
  }
  type AliasTerm =
    | { readonly kind: 'GLOBAL_TRUE' }
    | { readonly kind: 'INTRINSIC_OBJECT'; readonly declaration: DeclarationId }
    | { readonly kind: 'INHERITED_INTRINSIC_PROTOTYPE'; readonly declaration: DeclarationId }
    | { readonly kind: 'OPAQUE_UNKNOWN' }
    | { readonly kind: 'REPRESENTED_NON_GLOBAL' }
    | {
        readonly kind: 'source-containment'
        readonly values: readonly ValueNode[]
        readonly ownValues: readonly ValueNode[]
        readonly ownKeys: ReadonlySet<string>
        readonly unknownOwnKeys: boolean
      }
    | { readonly kind: 'storage'; readonly declaration: ts.Node }
    | { readonly kind: 'storage-unwritten' }
    | { readonly kind: 'storage-reassigned' }
    | { readonly kind: 'literal'; readonly literal: ts.ObjectLiteralExpression | ts.ArrayLiteralExpression }
    | { readonly kind: 'rest'; readonly source: ValueNode; readonly rest: RestRead }
    /**
     * A `new Proxy( target, handler )` whose handler is a program literal of
     * program traps (`programProxyOf`). The proxy's own identity terms are its
     * target's, linked beside this term; what this term adds is the one thing a
     * key read of a proxy can yield that no selection on the target names --
     * the `get` trap's return values.
     */
    | { readonly kind: 'proxy'; readonly reads: readonly ValueNode[] }

  type ValueNode = {
    readonly expression: ts.Expression | null
    /** Set by condensation: a map from every node to its component was one more entry per node. */
    component: Component | null
    out: SmallSet<ValueNode>
    incoming: SmallSet<ValueNode>
    seeds: SmallSet<AliasTerm>
    expanded: boolean
  }

  // A component's terms live on it: a table beside it was one more entry per
  // component for every component that ever holds a term. It holds nothing
  // else -- its index and member list were read only by diagnostics, which keep
  // their own (`componentNodes`, `components.indexOf`) -- since a large program
  // builds a quarter of a million of them.
  type Component = {
    out: SmallSet<Component>
    terms: TermSet | null
    propagatedTerms: number
  }
  type TermSet = SharedList<AliasTerm> | SmallSet<AliasTerm>
  // Most nodes and components never get an edge, and every node's seeds and
  // edges are spent once the graph is condensed: an empty set is this one
  // frozen instance, which a write would throw on, and a set is built on the
  // first member (`ownSet`).
  const noMembers = Object.freeze(new SmallSet<never>()) as SmallSet<never>
  const ownSet = <T>(set: SmallSet<T>): SmallSet<T> => (set === noMembers ? new SmallSet<T>() : set)
  const addSeed = (node: ValueNode, term: AliasTerm): void => {
    node.seeds = ownSet(node.seeds).add(term)
  }
  // Each short term set is the one shared list of exactly its members in their
  // order, reached from the list one member shorter. A transition is keyed by
  // that list's index and the added term's, both counted up from zero.
  const termIds = new Map<AliasTerm, number>()
  const TERM_ID_LIMIT = 2 ** 26
  const sharedTermLists = new Map<number, SharedList<AliasTerm>>()
  const noTerms = new SharedList<AliasTerm>([], 0)
  let sharedTermListCount = 1
  const ownTerms = (terms: Iterable<AliasTerm>, term: AliasTerm): SmallSet<AliasTerm> => {
    const own = new SmallSet<AliasTerm>()
    for (const member of terms) own.add(member)
    return own.add(term)
  }
  /** `terms` with `term` added, which it does not hold: a long set is private and grows in place. */
  const withTerm = (terms: TermSet | null, term: AliasTerm): TermSet => {
    const base = terms ?? noTerms
    if (base instanceof SmallSet) return base.add(term)
    if (base.size >= SMALL_SET_LIST) return ownTerms(base, term)
    let termId = termIds.get(term)
    if (termId === undefined) termIds.set(term, (termId = termIds.size))
    if (termId >= TERM_ID_LIMIT) return ownTerms(base, term)
    const key = base.id * TERM_ID_LIMIT + termId
    let next = sharedTermLists.get(key)
    if (next === undefined) {
      // At its exact length: a spread left room for growth in every list.
      const members = new Array<AliasTerm>(base.size + 1)
      for (let index = 0; index < base.size; index++) members[index] = base.members[index]!
      members[base.size] = term
      sharedTermLists.set(key, (next = new SharedList(members, sharedTermListCount++)))
    }
    return next
  }
  // Copying selects own values at this level, then exposes each copied value
  // normally. It must neither copy the source prototype nor hide the copied
  // values' prototypes by recursively downgrading them to an own-only query.
  type SelectorMode = 'own' | 'reachable' | 'copied-reachable'
  const childModeOf = (mode: SelectorMode): SelectorMode => (mode === 'copied-reachable' ? 'reachable' : mode)
  const copyModeOf = (mode: SelectorMode): SelectorMode => (mode === 'own' ? 'own' : 'copied-reachable')
  type SelectorSpec = { readonly source: ValueNode; readonly key: string | null; readonly target: ValueNode; readonly mode: SelectorMode }
  type Selector = {
    readonly source: Component
    readonly key: string | null
    readonly target: Component
    readonly mode: SelectorMode
    /** Number of source terms scheduled when this selector was installed. */
    readonly initialTerms: number
  }

  const inheritedPrototypeTerms = new Map<DeclarationId, AliasTerm>()
  const constructorsByPrototype = new Map<DeclarationId, DeclarationId>()
  const prototypesByConstructor = new Map<DeclarationId, DeclarationId>()
  const inheritedPrototypeNames = new WeakMap<ts.Type, ReadonlySet<string>>()
  const prototypeNamesOf = (type: ts.Type): ReadonlySet<string> => {
    const cached = inheritedPrototypeNames.get(type)
    if (cached) return cached
    const names = new Set<string>()
    const visited = new Set<ts.Type>()
    const visit = (candidate: ts.Type): void => {
      if (visited.has(candidate)) return
      visited.add(candidate)
      if (candidate.isUnionOrIntersection()) {
        candidate.types.forEach(visit)
        return
      }
      if ((candidate.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) !== 0) {
        for (const name of ['Object', 'Array', 'Map', 'WeakMap']) names.add(name)
        return
      }
      if (
        (candidate.flags &
          (ts.TypeFlags.StringLike |
            ts.TypeFlags.NumberLike |
            ts.TypeFlags.BooleanLike |
            ts.TypeFlags.BigIntLike |
            ts.TypeFlags.ESSymbolLike)) !==
        0
      ) {
        names.add('Object')
        return
      }
      if ((candidate.flags & ts.TypeFlags.Object) === 0) return
      names.add('Object')
      if (checker.isArrayType(candidate) || checker.isTupleType(candidate)) names.add('Array')
      const symbol = candidate.getSymbol()
      if (symbol && hasStandardLibraryDeclaration(symbol)) {
        if (symbol.name === 'Map' || symbol.name === 'WeakMap') {
          names.add(symbol.name)
          if (((candidate as ts.ObjectType).objectFlags & ts.ObjectFlags.Reference) !== 0)
            checker.getTypeArguments(candidate as ts.TypeReference).forEach(visit)
        }
        for (const name of ['Array', 'Map', 'WeakMap']) if (symbol.name === `${name}Constructor`) names.add(name)
      }
      // A source record/class may contain native objects even when its own
      // carrier has no indexed literal term. An opaque consumer can retrieve
      // those fields. Methods are handled by callable escape/effect evidence.
      for (const property of checker.getPropertiesOfType(candidate)) {
        const declarations = property.declarations ?? []
        if (!declarations.length || declarations.some((declaration) => declaration.getSourceFile().isDeclarationFile)) continue
        if (declarations.some((declaration) => ts.isMethodDeclaration(declaration) || ts.isMethodSignature(declaration))) continue
        visit(checker.getTypeOfSymbolAtLocation(property, declarations[0]!))
      }
    }
    visit(type)
    inheritedPrototypeNames.set(type, names)
    return names
  }
  const inheritedPrototypesOf = (expression: ts.Expression): readonly AliasTerm[] => {
    const terms: AliasTerm[] = []
    const type = checker.getTypeAtLocation(expression)
    // A widened local cell still has complete concrete inbound value edges.
    // Keep unknown seeds at their origins rather than overwriting that flow
    // with every possible intrinsic merely because the checker says `any`.
    if ((type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) !== 0 && ts.isIdentifier(expression)) {
      const declaration = bindingOf(expression)
      if (declaration && writesOf(declaration).some((write) => write.slot === 'whole' && write.value !== null)) return terms
    }
    for (const name of prototypeNamesOf(type)) {
      const constructor = checker.resolveName(name, undefined, ts.SymbolFlags.Value, false)
      if (!constructor || !hasStandardLibraryDeclaration(constructor)) continue
      const prototype = checker.getPropertyOfType(checker.getTypeOfSymbolAtLocation(constructor, expression), 'prototype')
      const declaration = prototype && hasStandardLibraryDeclaration(prototype) ? identities.symbolDeclarationId(prototype) : null
      if (declaration === null) continue
      const constructorId = identities.symbolValueDeclarationId(constructor, expression)
      if (constructorId !== null) {
        constructorsByPrototype.set(declaration, constructorId)
        prototypesByConstructor.set(constructorId, declaration)
      }
      let term = inheritedPrototypeTerms.get(declaration)
      if (!term) {
        term = { kind: 'INHERITED_INTRINSIC_PROTOTYPE', declaration }
        inheritedPrototypeTerms.set(declaration, term)
      }
      terms.push(term)
    }
    return terms
  }
  /** The intrinsic prototypes (and their constructors) a value of primitive `type` reaches. */
  const primitivePrototypeReachOf = (type: ts.Type, at: ts.Node): ReadonlySet<DeclarationId> => {
    const reach = new Set<DeclarationId>()
    for (const name of prototypeNamesOf(type)) {
      const constructor = checker.resolveName(name, undefined, ts.SymbolFlags.Value, false)
      if (!constructor || !hasStandardLibraryDeclaration(constructor)) continue
      const prototype = checker.getPropertyOfType(checker.getTypeOfSymbolAtLocation(constructor, at), 'prototype')
      const declaration = prototype && hasStandardLibraryDeclaration(prototype) ? identities.symbolDeclarationId(prototype) : null
      if (declaration !== null) reach.add(declaration)
      const constructorId = identities.symbolValueDeclarationId(constructor, at)
      if (constructorId !== null) reach.add(constructorId)
    }
    return reach
  }
  const prototypeTerms = new Map<DeclarationId, AliasTerm>()
  const globalTerm: AliasTerm = { kind: 'GLOBAL_TRUE' }
  const opaqueTerm: AliasTerm = { kind: 'OPAQUE_UNKNOWN' }
  const representedNonGlobalTerm: AliasTerm = { kind: 'REPRESENTED_NON_GLOBAL' }
  const storageTerms = new Map<ts.Node, AliasTerm>()
  const literalTerms = new Map<ts.ObjectLiteralExpression | ts.ArrayLiteralExpression, AliasTerm>()
  // A storage term names a cell a value passed through, so a later `x.k`
  // read can be answered from the writes filed against that cell. Every read
  // of a declaration seeds the cell's own term, so a value that crosses calls
  // carries one term per parameter it was ever bound to: on tsc's checker
  // that is every `Type`-typed cell it touched -- 1,001 terms on one
  // component, 169M pending propagations, and V8's array limit before the
  // solve finished. Most of those cells are never written through. A term
  // that cannot contribute to any selection is collapsed into one shared
  // term, so it propagates once per component instead of once per cell:
  // a cell with no writes at all answers a selection with nothing (and an
  // own-key query with "unknown"); a cell that is only ever reassigned
  // whole is already a flow, because storageValueNodeOf links every whole
  // value into the cell, so every term a reassigned value carries is present
  // wherever the cell's term is and re-selecting through it adds nothing.
  // A function object's cell has no such link and keeps its own term.
  const unwrittenStorageTerm: AliasTerm = { kind: 'storage-unwritten' }
  const reassignedStorageTerm: AliasTerm = { kind: 'storage-reassigned' }
  const collapsedStorageTermOf = (declaration: ts.Node): AliasTerm | null => {
    const indexed = indexedWritesOf(declaration)
    if (indexed.stagedMembers.length > 0 || indexed.stagedBulk.length > 0) return null
    const writes = writesOf(declaration)
    if (writes.length === 0) return unwrittenStorageTerm
    if (isFunctionObjectDeclaration(declaration)) return null
    return writes.every((write) => write.slot === 'whole')
      ? indexed.whole.length > 0
        ? reassignedStorageTerm
        : unwrittenStorageTerm
      : null
  }
  const storageTermOf = (declaration: ts.Node): AliasTerm => {
    const existing = storageTerms.get(declaration)
    if (existing) return existing
    const term: AliasTerm = collapsedStorageTermOf(declaration) ?? { kind: 'storage', declaration }
    storageTerms.set(declaration, term)
    return term
  }
  const literalTermOf = (literal: ts.ObjectLiteralExpression | ts.ArrayLiteralExpression): AliasTerm => {
    const existing = literalTerms.get(literal)
    if (existing) return existing
    const term: AliasTerm = { kind: 'literal', literal }
    literalTerms.set(literal, term)
    return term
  }

  const valueNodes = new Map<ts.Expression, ValueNode>()
  const allValueNodes: ValueNode[] = []
  const pendingExpansion: ValueNode[] = []
  const selectors: SelectorSpec[] = []
  const newValueNode = (expression: ts.Expression | null): ValueNode => {
    const node: ValueNode = {
      expression,
      component: null,
      out: noMembers,
      incoming: noMembers,
      seeds: noMembers,
      expanded: expression === null
    }
    allValueNodes.push(node)
    if (expression !== null) pendingExpansion.push(node)
    return node
  }
  const valueNodeOf = (expression: ts.Expression): ValueNode => {
    const current = unwrapErasedExpression(expression)
    const existing = valueNodes.get(current)
    if (existing) return existing
    const node = newValueNode(current)
    valueNodes.set(current, node)
    return node
  }
  const syntheticValueNode = (): ValueNode => newValueNode(null)
  const link = (source: ValueNode, target: ValueNode): void => {
    if (source === target || source.out.has(target)) return
    source.out = ownSet(source.out)
    source.out.add(target)
    target.incoming = ownSet(target.incoming)
    target.incoming.add(source)
  }
  const select = (source: ValueNode, key: string | null, target: ValueNode, mode: SelectorMode = 'own'): void => {
    selectors.push({ source, key, target, mode })
  }
  const selectPath = (source: ts.Expression, keys: readonly (string | null)[], target: ValueNode, mode: SelectorMode = 'own'): void => {
    let current = valueNodeOf(source)
    for (let index = 0; index < keys.length; index++) {
      const next = index === keys.length - 1 ? target : syntheticValueNode()
      select(current, keys[index]!, next, mode)
      current = next
    }
    if (keys.length === 0) link(current, target)
  }
  const storageValueNodes = new Map<ts.Node, ValueNode>()
  const storageValueNodeOf = (declaration: ts.Node): ValueNode => {
    const existing = storageValueNodes.get(declaration)
    if (existing) return existing
    const storage = syntheticValueNode()
    storageValueNodes.set(declaration, storage)
    addSeed(storage, storageTermOf(declaration))
    for (const write of writesOf(declaration)) if (write.value) valueNodeOf(write.value)
    if (!isFunctionObjectDeclaration(declaration)) {
      for (const value of wholeValuesOf(declaration)) link(valueNodeOf(value), storage)
    }
    for (const read of patternReads.get(declaration) ?? []) {
      if (read.rest === null) selectPath(read.source, read.keys, storage)
      else {
        const source = syntheticValueNode()
        selectPath(read.source, read.keys, source)
        addSeed(storage, { kind: 'rest', source, rest: read.rest })
      }
    }
    return storage
  }
  const storageSelectionNodes = new Map<ts.Node, Map<string | null, ValueNode>>()
  const storageSelectionNodeOf = (declaration: ts.Node, key: string | null): ValueNode => {
    let byKey = storageSelectionNodes.get(declaration)
    if (!byKey) {
      byKey = new Map<string | null, ValueNode>()
      storageSelectionNodes.set(declaration, byKey)
    }
    const existing = byKey.get(key)
    if (existing) return existing
    const selected = syntheticValueNode()
    byKey.set(key, selected)
    select(storageValueNodeOf(declaration), key, selected)
    return selected
  }

  const addLiteralChildren = (literal: ts.ObjectLiteralExpression | ts.ArrayLiteralExpression): void => {
    if (ts.isArrayLiteralExpression(literal)) {
      for (const element of literal.elements) {
        if (!ts.isOmittedExpression(element)) valueNodeOf(ts.isSpreadElement(element) ? element.expression : element)
      }
      return
    }
    for (const property of literal.properties) {
      if (ts.isSpreadAssignment(property)) valueNodeOf(property.expression)
      else if (ts.isPropertyAssignment(property)) valueNodeOf(property.initializer)
      else if (ts.isShorthandPropertyAssignment(property)) valueNodeOf(property.name)
      else if (ts.isGetAccessorDeclaration(property)) for (const returned of observableCompletionValuesOf(property)) valueNodeOf(returned)
    }
  }

  // Cast-erased member writes may have no selected property declaration, but
  // the shared write still names its concrete receiver. Retain those values
  // on the receiver's source family for deep opaque-consumer containment.
  const memberContentsBySource = new Map<ts.Symbol, Set<ValueWrite>>()
  const memberReceiverSourceCache = new Map<ts.Expression, readonly ts.Symbol[]>()
  const memberReceiverSources = (expression: ts.Expression): readonly ts.Symbol[] => {
    const root = unwrapErasedExpression(expression)
    const cached = memberReceiverSourceCache.get(root)
    if (cached) return cached
    const sources = new Set<ts.Symbol>()
    const visited = new Set<ts.Node>()
    const pending = [root]
    for (let index = 0; index < pending.length; index++) {
      const current = unwrapErasedExpression(pending[index]!)
      if (visited.has(current)) continue
      visited.add(current)
      const raw = checker.getTypeAtLocation(current)
      const type = checker.getBaseConstraintOfType(raw) ?? raw
      if ((type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) !== 0) {
        const declaration = bindingOf(current)
        if (!declaration || visited.has(declaration)) continue
        visited.add(declaration)
        for (const write of writesOf(declaration)) if (write.slot === 'whole' && write.value !== null) pending.push(write.value)
        continue
      }
      for (const candidate of type.isUnionOrIntersection() ? type.types : [type]) {
        const symbol = candidate.getSymbol()
        if (symbol?.declarations?.some((declaration) => !declaration.getSourceFile().isDeclarationFile)) sources.add(symbol)
      }
    }
    const result = [...sources]
    memberReceiverSourceCache.set(root, result)
    return result
  }
  for (const write of reachableWrites) {
    if (write.slot !== 'member' || write.value === null || write.naming === null) continue
    for (const symbol of memberReceiverSources(write.naming)) {
      let values = memberContentsBySource.get(symbol)
      if (!values) memberContentsBySource.set(symbol, (values = new Set()))
      values.add(write)
    }
  }
  const sourceContainments = new WeakMap<ts.Type, AliasTerm | null>()
  const sourceContainmentOf = (expression: ts.Expression): AliasTerm | null => {
    const type = checker.getTypeAtLocation(expression)
    if (sourceContainments.has(type)) return sourceContainments.get(type)!
    const values = new Set<ValueNode>()
    const ownValues = new Set<ValueNode>()
    const ownKeys = new Set<string>()
    let unknownOwnKeys = false
    const signatures = new Set<ts.SignatureDeclaration | ts.JSDocSignature>()
    const addCallable = (signature: ts.Signature): void => {
      const declaration = signature.getDeclaration()
      if (declaration && !declaration.getSourceFile().isDeclarationFile) signatures.add(declaration)
    }
    const candidates = type.isUnionOrIntersection() ? type.types : [type]
    for (const candidate of candidates) {
      const symbol = candidate.getSymbol()
      if (symbol)
        for (const write of memberContentsBySource.get(symbol) ?? []) {
          if (write.value === null) continue
          values.add(valueNodeOf(write.value))
          ownValues.add(valueNodeOf(write.value))
          if (write.member === null) unknownOwnKeys = true
          else ownKeys.add(write.member)
        }
      candidate.getCallSignatures().forEach(addCallable)
      candidate.getConstructSignatures().forEach(addCallable)
      for (const property of checker.getPropertiesOfType(candidate)) {
        for (const declaration of property.declarations ?? []) {
          if (declaration.getSourceFile().isDeclarationFile) continue
          values.add(storageValueNodeOf(declaration))
          if (ts.isPropertyDeclaration(declaration) && declaration.initializer) values.add(valueNodeOf(declaration.initializer))
          if (ts.isFunctionLike(declaration)) signatures.add(declaration)
          if (!ts.isFunctionLike(declaration) || ts.isObjectLiteralExpression(declaration.parent)) {
            const name = ts.getNameOfDeclaration(declaration)
            if (name && ts.isComputedPropertyName(name) && staticPropertyName(name) === null) unknownOwnKeys = true
            else ownKeys.add(property.name)
            ownValues.add(storageValueNodeOf(declaration))
            if (ts.isPropertyDeclaration(declaration) && declaration.initializer) ownValues.add(valueNodeOf(declaration.initializer))
            if (ts.isFunctionLike(declaration))
              for (const returned of observableCompletionValuesOf(declaration)) ownValues.add(valueNodeOf(returned))
          }
        }
      }
    }
    for (const signature of signatures) for (const returned of observableCompletionValuesOf(signature)) values.add(valueNodeOf(returned))
    const term: AliasTerm | null =
      values.size > 0 ? { kind: 'source-containment', values: [...values], ownValues: [...ownValues], ownKeys, unknownOwnKeys } : null
    sourceContainments.set(type, term)
    return term
  }
  const sourceReceivers = new Map<ReceiverReference, Set<ts.Expression>>()
  const globalObjectReceivers = new Set<ReceiverReference>()
  for (const target of reachableCalls) {
    const declaration = executableDeclarationOf(target.declaration)
    if (!declaration || declaration.getSourceFile().isDeclarationFile) continue
    if (target.frame) {
      const { receiver } = target.frame.layout
      if (receiver.kind === 'global-object') {
        for (const reference of target.frame.receiverUses) globalObjectReceivers.add(reference)
        continue
      }
      if (
        receiver.kind === 'undefined' ||
        receiver.kind === 'lexical' ||
        receiver.kind === 'unsupported' ||
        receiver.kind === 'constructed'
      )
        continue
      const receiverUses = target.frame.receiverUses
      for (const reference of receiverUses) {
        let origins = sourceReceivers.get(reference)
        if (!origins) sourceReceivers.set(reference, (origins = new Set()))
        origins.add(receiver.expression)
      }
      continue
    }
    if (!target.thisArgument) continue
    const receiverUses = receiverReferencesOf(declaration)
    for (const receiver of receiverUses) {
      let origins = sourceReceivers.get(receiver)
      if (!origins) sourceReceivers.set(receiver, (origins = new Set()))
      origins.add(target.thisArgument)
    }
  }

  /**
   * Is every class in a construction's heritage compiled in this program?
   *
   * A base the program does not own runs a constructor this walk never sees,
   * and a constructor may `return someObject` -- so what `new Child()`
   * evaluates to is then whatever that base handed back, not the object the
   * derived body was given. `global-this-host-bindings.test.ts`'s "source
   * subclass construction retains uncertainty from an external base" states
   * it. A fresh-allocation answer is available only when the whole chain is
   * program text, whose returns `observableCompletionValuesOf` enumerates.
   */
  const constructedChainIsSourceOwned = (expression: ts.NewExpression): boolean => {
    const visited = new Set<ts.Node>()
    const walk = (declaration: ts.Node): boolean => {
      if (visited.has(declaration)) return true
      visited.add(declaration)
      if (declaration.getSourceFile().isDeclarationFile) return false
      // A pre-class constructor FUNCTION -- `function Renderer()`,
      // `function Textures()` -- has no implicit base call at all: any
      // `Base.call( this )` in its body is an ordinary call, not a completion
      // this construction takes its value from. So there is no chain to walk,
      // and the only escape is the function's own `return someObject`, which
      // `observableCompletionValuesOf` already enumerates.
      if (ts.isFunctionDeclaration(declaration) || ts.isFunctionExpression(declaration))
        return (declaration as ts.FunctionLikeDeclarationBase).body !== undefined
      if (!ts.isClassLike(declaration)) return false
      for (const clause of declaration.heritageClauses ?? []) {
        if (clause.token !== ts.SyntaxKind.ExtendsKeyword) continue
        for (const base of clause.types) {
          const symbol = actualSymbol(checker.getSymbolAtLocation(unwrapErasedExpression(base.expression)))
          const declarations = symbol?.declarations ?? []
          if (declarations.length === 0 || !declarations.every(walk)) return false
        }
      }
      return true
    }
    const symbol = actualSymbol(checker.getSymbolAtLocation(unwrapErasedExpression(expression.expression)))
    const declarations = symbol?.declarations ?? []
    return declarations.length > 0 && declarations.every(walk)
  }

  const expandValueNode = (node: ValueNode): void => {
    if (node.expanded || node.expression === null) return
    node.expanded = true
    const current = node.expression
    // Known implementations add actual origins independently of the selected
    // signature's carrier. Expand only the queried cone: eagerly materializing
    // every call's returns makes unrelated application bodies graph roots.
    if (ts.isCallExpression(current) || ts.isNewExpression(current)) {
      if (ts.isCallExpression(current) && refusedSourceInvocationCalls.has(current)) {
        // The unmodelled frame is silent on what this call's own result IS,
        // only on how its arguments reached the callee -- `publishedRepresentationOf`
        // now answers a refused call from its checker-resolved type (same
        // rule as every other boundary here), so a call whose declared result
        // is a source class or registered native receiver seeds what it
        // proved instead of the unconditional unknown a frame-proof gap does
        // not, by itself, establish.
        addSeed(node, publishedRepresentationOf(current) !== null ? representedNonGlobalTerm : opaqueTerm)
        return
      }
      const sourceFact = ts.isCallExpression(current) && sourceFrameOwnedCalls.has(current) ? sourceInvocationFacts.get(current) : undefined
      if (sourceFact) {
        for (const frame of sourceFact.frames) {
          for (const returned of frame.completionSummary.values) linkReturnedValue(current, returned, node)
          for (const yielded of frame.completionSummary.yields) link(valueNodeOf(yielded), node)
        }
      } else {
        for (const target of reachableTargetsOfNode.get(current) ?? []) {
          const declaration = executableDeclarationOf(target.declaration)
          if (!declaration || declaration.getSourceFile().isDeclarationFile) continue
          if (!flow.callableBodyIsIndexed(declaration)) addSeed(node, opaqueTerm)
          for (const returned of observableCompletionValuesOf(declaration)) linkReturnedValue(current, returned, node)
        }
      }
    }
    if (current.kind === ts.SyntaxKind.ThisKeyword || current.kind === ts.SyntaxKind.SuperKeyword) {
      // Super performs home-object lookup against the current receiver. It is
      // an alias edge only when an admitted invocation supplies that receiver;
      // a bare `super` token is never evidence of a global object.
      for (const receiver of sourceReceivers.get(current as ReceiverReference) ?? []) link(valueNodeOf(receiver), node)
    }
    const storage = bindingOf(current)
    if (storage !== null) link(storageValueNodeOf(storage), node)
    const sourceContents = sourceContainmentOf(current)
    if (sourceContents) addSeed(node, sourceContents)
    for (const term of inheritedPrototypesOf(current)) addSeed(node, term)
    for (const declaration of intrinsicPrototypesOf(current)) {
      let term = prototypeTerms.get(declaration)
      if (!term) {
        term = { kind: 'INTRINSIC_OBJECT', declaration }
        prototypeTerms.set(declaration, term)
      }
      addSeed(node, term)
    }
    if (isProvenGlobalObject(current)) {
      addSeed(node, globalTerm)
      return
    }
    if (ts.isObjectLiteralExpression(current) || ts.isArrayLiteralExpression(current)) {
      addSeed(node, literalTermOf(current))
      addLiteralChildren(current)
      return
    }
    if (!ts.isCallExpression(current) && !ts.isNewExpression(current)) {
      const representation = publishedRepresentationOf(current)
      if (representation !== null && representation !== 'object') {
        addSeed(node, representedNonGlobalTerm)
        return
      }
    }
    if (ts.isPropertyAccessExpression(current) || ts.isElementAccessExpression(current)) {
      const owner = unwrapErasedExpression(current.expression)
      const argumentsStorage = ts.isIdentifier(owner) ? argumentsStorageOfExpression.get(owner) : undefined
      const declaration = isIntrinsicGlobalThis(owner, names) || !ts.isIdentifier(owner) ? null : (argumentsStorage ?? bindingOf(owner))
      // `globalThis[name]` under a closed key set reads exactly those keys --
      // a `globalField('navigator')`-style helper. An unknown key set still
      // selects every key, the global object itself among them.
      const keys = declaration === null ? globalReadKeysOf(current, owner) : null
      if (keys !== null) for (const key of keys) select(valueNodeOf(current.expression), key, node)
      else if (declaration === null) select(valueNodeOf(current.expression), staticKeyOf(current), node)
      else link(storageSelectionNodeOf(declaration, staticKeyOf(current)), node)
      return
    }
    if (ts.isCallExpression(current)) {
      const mutator = directMutator(current.expression)
      if (
        (mutator === 'Object.assign' ||
          mutator === 'Object.defineProperty' ||
          mutator === 'Object.defineProperties' ||
          mutator === 'Object.setPrototypeOf') &&
        current.arguments[0]
      ) {
        link(valueNodeOf(current.arguments[0]), node)
        return
      }
      if (refusedSourceInvocationCalls.has(current)) {
        addSeed(node, opaqueTerm)
        return
      }
      // `require( 'optional-peer' )` of a package absent from the build never
      // completes normally: the backend throws `MODULE_NOT_FOUND` in its place
      // (`gea::commonjs::absentPackage`). It hands its binding no value at all,
      // so it contributes no origin -- the `catch` arm's value is the only one
      // a `try { return require( 'optional-peer' ) } catch { ... }` loader
      // can return.
      if (staticCommonJsRequireOutcomeOf(current) === 'absent-package') return
      const call = reachableCallOfNode.get(current)
      const declaration = executableDeclarationOf(callDeclarationAt(current))
      const body = declaration && ts.isFunctionLike(declaration) ? (declaration as ts.FunctionLikeDeclarationBase).body : undefined
      const representation = publishedRepresentationOf(current)
      if (representation !== null) {
        // The authenticated callee and receiver prove the call's result
        // carrier. The result is not an identity copy of the property lookup:
        // receiver-sensitive calls were refused before this point unless the
        // receiver itself had non-global provenance.
        //
        // When the call's callee set is CLOSED -- every frame the shared
        // invocation proof admits returns only values it names -- those values
        // are the result's whole origin, so the result carries theirs and
        // nothing else: no represented-but-unplaced marker a consumer would have
        // to read as "possibly anything" (`unknownCalleeStampIsNarrowed`'s
        // receiver rule is one).
        const frames =
          representation === 'object' && sourceFrameOwnedCalls.has(current) ? sourceInvocationFacts.get(current)?.frames : undefined
        if (frames && frames.length > 0 && frames.every((frame) => frame.completions.kind === 'values')) {
          for (const frame of frames)
            if (frame.completions.kind === 'values') for (const value of frame.completions.values) linkReturnedValue(current, value, node)
          return
        }
        addSeed(node, representedNonGlobalTerm)
        if (representation === 'object' && declaration && !declaration.getSourceFile().isDeclarationFile && body) {
          for (const returned of observableCompletionValuesOf(declaration)) linkReturnedValue(current, returned, node)
        }
      } else if (!declaration || declaration.getSourceFile().isDeclarationFile || !body || !flow.callableBodyIsIndexed(declaration)) {
        if (process.env['GEA_DEBUG_GLOBAL_MUTATION']) {
          const file = current.getSourceFile()
          const position = file.getLineAndCharacterOfPosition(current.getStart(file))
          const type = checker.getTypeAtLocation(current)
          process.stderr.write(
            `${file.fileName}:${position.line + 1}:${position.character + 1}: opaque call result: ${current.getText(file).slice(0, 60)} :: ` +
              `type=${checker.typeToString(type)} primitive=${primitiveResult(type)} native=${nativeResult(type, current)} represented=${representedObjectResult(type)}\n`
          )
        }
        addSeed(node, opaqueTerm)
      } else {
        if (call?.thisArgument) {
          for (const thisExpression of receiverReferencesOf(declaration)) link(valueNodeOf(call.thisArgument), valueNodeOf(thisExpression))
        }
        for (const returned of observableCompletionValuesOf(declaration)) linkReturnedValue(current, returned, node)
      }
      return
    }
    if (ts.isNewExpression(current)) {
      const proxy = programProxyOf(current)
      if (proxy !== null) {
        link(valueNodeOf(proxy.target), node)
        addSeed(node, { kind: 'proxy', reads: proxy.reads.map(valueNodeOf) })
        return
      }
      const constructionReturns = constructionResultOriginsOf(current)
      for (const value of constructionReturns ?? []) link(valueNodeOf(value), node)
      const declaration = executableDeclarationOf(callDeclarationAt(current))
      const body = declaration && ts.isFunctionLike(declaration) ? (declaration as ts.FunctionLikeDeclarationBase).body : undefined
      if (publishedRepresentationOf(current) !== null) addSeed(node, representedNonGlobalTerm)
      else if (constructionReturns !== null) {
        // All inherited completion origins were linked above.
      } else if (!declaration || declaration.getSourceFile().isDeclarationFile || !body || !constructedChainIsSourceOwned(current))
        addSeed(node, opaqueTerm)
      // A `new` whose constructor is compiled here evaluates to an object
      // THIS program allocated. That is a statement about provenance, and it
      // does not depend on the representation layer having placed the class:
      // an allocation is never the global object, however boxed its carrier
      // is. The only escape is `return someObject` from the constructor
      // body, which `observableCompletionValuesOf` enumerates and links, and
      // a base whose construction returns, which `sourceConstructionReturnsOf`
      // handled above. Seeding `opaque` here instead made every unrepresented
      // library instance -- every `new Point()`, every `new Node()` --
      // a value that might be `globalThis`, so every method call on one and
      // every key written through one taints the intrinsic surface.
      else for (const returned of observableCompletionValuesOf(declaration)) link(valueNodeOf(returned), node)
      return
    }
    if (ts.isConditionalExpression(current)) {
      link(valueNodeOf(current.whenTrue), node)
      link(valueNodeOf(current.whenFalse), node)
      return
    }
    if (
      ts.isBinaryExpression(current) &&
      (current.operatorToken.kind === ts.SyntaxKind.CommaToken || current.operatorToken.kind === ts.SyntaxKind.EqualsToken)
    ) {
      link(valueNodeOf(current.right), node)
      return
    }
    if (ts.isAwaitExpression(current) || ts.isSpreadElement(current)) {
      link(valueNodeOf(current.expression), node)
      return
    }
    if (ts.isIdentifier(current)) {
      const argumentsStorage = argumentsStorageOfExpression.get(current)
      if (argumentsStorage) {
        link(storageValueNodeOf(argumentsStorage), node)
        return
      }
    }
    // `super` is the identical receiver `this` is, wherever it appears as a
    // value (a method-call receiver, `super.copy(s)`): only the method
    // lookup changes, never the object. `enumeratedThisReceiversOf` already
    // asks by the ENCLOSING DECLARATION, not by which keyword named the
    // receiver, so it (and the two checks beside it) apply unchanged.
    if (current.kind === ts.SyntaxKind.ThisKeyword || current.kind === ts.SyntaxKind.SuperKeyword) {
      if (sourceClassThisIsRepresented(current)) {
        addSeed(node, representedNonGlobalTerm)
        return
      }
      if (globalObjectReceivers.has(current as ReceiverReference)) {
        addSeed(node, globalTerm)
        return
      }
      const receivers = enumeratedThisReceiversOf(current)
      if (receivers === null) {
        // No enumerated caller means this `this` reaches here through a
        // dispatch the census cannot trace -- exactly the
        // `Object.defineProperty(requestPrototype, 'body', { get() { return
        // this[...] } })` shape, where the getter is installed dynamically
        // and never appears as a resolvable call target. The checker types
        // such a `this` `any`, and `globalObjectMayInhabit` reads a top type
        // as "the global object could inhabit this" -- correct for a value
        // whose provenance is unknown, but `this` is not a value with unknown
        // provenance: which OBJECT it names is unknown, but that it is never
        // `globalThis` is a syntactic fact about strict-mode code, independent
        // of the checker's type. A bare (omitted-receiver) call substitutes
        // the global object for `this` ONLY in sloppy mode; strict mode
        // (`ECMAScript Language: Strict Mode Code`) replaces that
        // substitution with `undefined` instead. So a `this` token that
        // lexically sits in provably-strict code can be `undefined`, or
        // whatever the actual (untraceable) receiver is, but it can never be
        // the global object THROUGH an omitted receiver -- and
        // `anyCallSiteMayBindThisToGlobal` (above `type MutatorPath`) rules
        // out the one other way it could be: an EXPLICIT `.call`/`.apply`/
        // `.bind`/`Reflect.apply` receiver argument that names the global
        // object anywhere in the reachable program.
        if (
          current.kind === ts.SyntaxKind.ThisKeyword &&
          !anyCallSiteMayBindThisToGlobal &&
          sourceFileIsProvablyStrict(current.getSourceFile())
        ) {
          addSeed(node, representedNonGlobalTerm)
        } else {
          addSeed(node, opaqueTerm)
        }
      } else for (const receiver of receivers) link(valueNodeOf(receiver), node)
      return
    }
    const declaration = bindingOf(current)
    if (declaration === null) return
    const currentType = checker.getTypeAtLocation(current)
    if (
      (currentType.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) !== 0 &&
      !writesOf(declaration).some((write) => write.slot === 'whole')
    ) {
      // A mutation THROUGH an ambient cell (including Object.assign) does
      // not supply that cell's original identity. Only a whole binding write
      // can replace its externally supplied, otherwise unknown origin.
      // No body write is not "no evidence" for a PARAMETER: its value comes
      // from its callers, never from a write this function's own body makes.
      // `enumeratedParameterValuesOf` is the closed-caller proof for exactly
      // that value -- every reachable argument, or `null` the moment the
      // caller set cannot be closed. A destructured parameter's
      // binding-element name resolves to a `BindingElement`, never a
      // `ParameterDeclaration`, so `ts.isParameter` already keeps this to
      // the identifier-parameter case the census can actually enumerate.
      const isIdentifierParameter = ts.isParameter(declaration) && ts.isIdentifier(declaration.name)
      // TEMPORARY bisect switch, remove before landing.
      const parameterValues = !isIdentifierParameter
        ? null
        : (proxyTrapParameterValuesOf(declaration as ts.ParameterDeclaration) ??
          (process.env['GEA_NO_ENUMERATED_PARAMETER_VALUES'] !== '1'
            ? enumeratedParameterValuesOf(declaration as ts.ParameterDeclaration)
            : null))
      // An EMPTY closed set is not a proof of safety, it is the absence of
      // any runtime data point: a function with zero enumerated callers
      // (dead code, or a call graph this proof cannot yet see) never
      // demonstrably ran with a known value either, so treating "zero
      // callers" the same as "callers enumerated and all safe" would read
      // unreached code as proof rather than as missing evidence. Only a
      // NON-EMPTY caller set is real provenance worth linking; anything
      // else -- `null`, or a closed-but-empty set -- still seals to
      // `OPAQUE_UNKNOWN` exactly as before this fix existed.
      if (parameterValues !== null && parameterValues.length > 0) for (const value of parameterValues) link(valueNodeOf(value), node)
      else addSeed(node, opaqueTerm)
    }
    link(storageValueNodeOf(declaration), node)
  }

  // Seed only queries that can reach the public mutation census. Expansion
  // then discovers their concrete writes, returns, destructuring paths, and
  // object/array fields without walking unrelated syntax.
  const containsRequests = new Map<ts.Expression, ValueNode>()
  for (const node of nodes) {
    if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
      valueNodeOf(node)
      valueNodeOf(node.expression)
    }
    if (!ts.isCallExpression(node) && !ts.isNewExpression(node)) continue
    valueNodeOf(node)
    valueNodeOf(node.expression)
    for (const argument of node.arguments ?? []) {
      const current = unwrapErasedExpression(argument)
      valueNodeOf(current)
      if (!containsRequests.has(current)) containsRequests.set(current, syntheticValueNode())
    }
  }
  // Selector expansion is deliberately forbidden from creating graph nodes.
  // Seed its complete universe up front: every indexed flow value can become
  // a storage member, and every literal child can become a selected field or
  // spread source even when the literal itself was not a census root.
  for (const write of reachableWrites) if (write.value) valueNodeOf(write.value)
  // A staged write's source is selected the same way, and a spread argument
  // into a rest parameter stages the spread's INNER expression: tsc's
  // `createDetachedDiagnostic(..., ...args)` is filed against the callee's
  // rest parameter as `args`, which only the spread element's expansion would
  // otherwise create.
  for (const writes of stagedMembers.values()) for (const write of writes) valueNodeOf(write.source)
  for (const writes of stagedBulk.values()) for (const write of writes) valueNodeOf(write.source)
  for (const node of nodes) {
    if (ts.isObjectLiteralExpression(node) || ts.isArrayLiteralExpression(node)) addLiteralChildren(node)
  }
  let expansionIndex = 0
  while (expansionIndex < pendingExpansion.length) expandValueNode(pendingExpansion[expansionIndex++]!)
  let graphNodeCount = allValueNodes.length
  const assertGraphFrozen = (): void => {
    if (allValueNodes.length !== graphNodeCount) throw new Error('global-host mutation graph grew after discovery')
  }

  // Condense the static copy graph once. Selectors are interpreted by the
  // worklist below; they never recurse and every (selector, identity-term)
  // pair is expanded at most once.
  const finishOrder: ValueNode[] = []
  const visited = new Set<ValueNode>()
  for (const root of allValueNodes) {
    if (visited.has(root)) continue
    visited.add(root)
    const stack: { readonly node: ValueNode; readonly outgoing: Iterator<ValueNode> }[] = [{ node: root, outgoing: root.out.values() }]
    while (stack.length > 0) {
      const frame = stack[stack.length - 1]!
      const next = frame.outgoing.next()
      if (!next.done) {
        const target = next.value
        if (!visited.has(target)) {
          visited.add(target)
          stack.push({ node: target, outgoing: target.out.values() })
        }
      } else {
        finishOrder.push(frame.node)
        stack.pop()
      }
    }
  }
  const components: Component[] = []
  // A component's member list is read only by the scale debug below; without
  // it every component, nearly all of one node, would keep an array.
  const componentNodes = process.env['GEA_HOST_MUTATION_SCALE_DEBUG'] === '1' ? new Map<Component, readonly ValueNode[]>() : null
  // Marks a node the walk below has claimed before its component exists.
  const claimed: Component = { out: noMembers, terms: null, propagatedTerms: 0 }
  for (let finishIndex = finishOrder.length - 1; finishIndex >= 0; finishIndex--) {
    const root = finishOrder[finishIndex]!
    if (root.component !== null) continue
    const members: ValueNode[] = []
    const stack = [root]
    root.component = claimed
    while (stack.length > 0) {
      const node = stack.pop()!
      members.push(node)
      for (const incoming of node.incoming) {
        if (incoming.component !== null) continue
        incoming.component = claimed
        stack.push(incoming)
      }
    }
    const component: Component = { out: noMembers, terms: null, propagatedTerms: 0 }
    components.push(component)
    componentNodes?.set(component, members)
    for (const member of members) member.component = component
  }
  for (const node of allValueNodes) {
    const source = node.component!
    for (const targetNode of node.out) {
      const target = targetNode.component!
      if (source !== target) {
        source.out = ownSet(source.out)
        source.out.add(target)
      }
    }
  }
  // The condensation is done: the node edges, the walk's own state and the
  // expansion queue are spent, and only components carry edges from here.
  for (const node of allValueNodes) {
    node.out = noMembers
    node.incoming = noMembers
  }
  // Every question from here names an expression and wants its component, so
  // the tables answer that directly and the nodes go once they are seeded --
  // a quarter of a million of them on a large program. The few a term holds
  // (a rest source, a proxy's reads, a containment's values) stay with it.
  const componentByExpression = new Map<ts.Expression, Component>()
  for (const [expression, node] of valueNodes) componentByExpression.set(expression, node.component!)
  valueNodes.clear()
  const containsRequestComponents = new Map<ts.Expression, Component>()
  for (const [expression, node] of containsRequests) containsRequestComponents.set(expression, node.component!)
  containsRequests.clear()
  visited.clear()
  finishOrder.length = 0
  pendingExpansion.length = 0
  if (process.env['GEA_HOST_MUTATION_SCALE_DEBUG'] === '1') {
    const sizeOf = (component: Component): number => componentNodes?.get(component)?.length ?? 0
    const biggest = components.reduce((max, candidate) => (sizeOf(candidate) > sizeOf(max) ? candidate : max))
    process.stderr.write(
      `[HOST-MUTATION-SCALE] components=${components.length} allValueNodes=${allValueNodes.length} biggest component id=${components.indexOf(biggest)} nodes=${sizeOf(biggest)}\n`
    )
    let shown = 0
    let total = 0
    for (const [declaration, node] of storageValueNodes) {
      if (node.component !== biggest) continue
      total++
      if (shown >= 20) continue
      shown++
      const file = declaration.getSourceFile()
      const { line, character } = file.getLineAndCharacterOfPosition(declaration.getStart(file))
      process.stderr.write(
        `  storage decl :: ${displayPath(file.fileName)}:${line + 1}:${character + 1} ${ts.SyntaxKind[declaration.kind]} ${declaration.getText(file).slice(0, 70).replace(/\s+/g, ' ')}\n`
      )
    }
    process.stderr.write(`  total storage declarations mapping to biggest component: ${total} of ${storageValueNodes.size}\n`)
  }
  storageValueNodes.clear()
  storageSelectionNodes.clear()

  const selectorTargets = new Map<Component, Selector[]>()
  const dynamicOut = new Map<Component, SmallSet<Component>>()
  // Each worklist is two parallel columns rather than an array of pairs: a
  // pair object per entry was most of a queue's size.
  const pendingTermComponents: Component[] = []
  const pendingTerms: AliasTerm[] = []
  let pendingIndex = 0
  const pendingSelectors: Selector[] = []
  const pendingSelections: AliasTerm[] = []
  let pendingSelectionIndex = 0
  // Per (source, key), the known targets of each mode in a three-slot list --
  // kept only for a source with many selectors. Nearly every source has one
  // or two, and a key map per source was the largest table the census held;
  // a short list is scanned instead, which answers the same question.
  const selectorTargetsByKey = new Map<Component, Map<string | null, (SmallSet<Component> | undefined)[]>>()
  const SELECTOR_SCAN_LIMIT = 16
  const selectorModeSlot = { own: 0, reachable: 1, 'copied-reachable': 2 } as const
  // GEA_HOST_MUTATION_SCALE_DEBUG=1: rank which components are the source of
  // the most SCHEDULED (selector, term) expansions, to find a blowup without
  // guessing. Never gated into the solve loop itself.
  const scaleDebug = process.env['GEA_HOST_MUTATION_SCALE_DEBUG'] === '1'
  const scheduleCountBySource = new Map<Component, number>()
  const functionWalkCounts = new Map<ts.Node, number>()
  const sampleTextOf = (component: Component): string => {
    for (const node of componentNodes?.get(component) ?? []) {
      if (node.expression) {
        const file = node.expression.getSourceFile()
        const { line, character } = file.getLineAndCharacterOfPosition(node.expression.getStart(file))
        return `${displayPath(file.fileName)}:${line + 1}:${character + 1} ${node.expression.getText(file).slice(0, 80)}`
      }
    }
    return `<synthetic component ${components.indexOf(component)}>`
  }
  let scheduleDebugCount = 0
  const reportScaleDebug = (): void => {
    scheduleDebugCount++
    if (scheduleDebugCount % 200000 !== 0) return
    const top = [...scheduleCountBySource.entries()].sort((left, right) => right[1] - left[1]).slice(0, 10)
    process.stderr.write(
      `[HOST-MUTATION-SCALE] scheduled=${scheduleDebugCount} pendingSelections=${pendingSelections.length} distinctSources=${scheduleCountBySource.size}\n`
    )
    for (const [component, count] of top) {
      process.stderr.write(
        `  count=${count} selectors=${selectorTargets.get(component)?.length ?? 0} terms=${component.terms?.size ?? 0} :: ${sampleTextOf(component)}\n`
      )
    }
    if (top[0]) {
      const [worstComponent] = top[0]
      const list = selectorTargets.get(worstComponent) ?? []
      const sample = list.slice(-8)
      for (const selector of sample) {
        process.stderr.write(
          `  [WORST-SAMPLE] key=${JSON.stringify(selector.key)} mode=${selector.mode} target.id=${components.indexOf(selector.target)} targetSample=${sampleTextOf(selector.target)}\n`
        )
      }
    }
    const topWalks = [...functionWalkCounts.entries()].sort((left, right) => right[1] - left[1]).slice(0, 5)
    for (const [declaration, count] of topWalks) {
      const file = declaration.getSourceFile()
      const { line, character } = file.getLineAndCharacterOfPosition(declaration.getStart(file))
      process.stderr.write(
        `  fn-walk count=${count} :: ${displayPath(file.fileName)}:${line + 1}:${character + 1} ${declaration.getText(file).slice(0, 60).replace(/\s+/g, ' ')}\n`
      )
    }
  }
  const componentOfExpression = (expression: ts.Expression): Component => {
    const current = unwrapErasedExpression(expression)
    const component = componentByExpression.get(current)
    if (component === undefined) {
      const file = current.getSourceFile()
      const { line, character } = file.getLineAndCharacterOfPosition(current.getStart())
      throw new Error(
        `global-host mutation graph was not closed for ${ts.SyntaxKind[current.kind]} \`${current.getText()}\` at ${file.fileName}:${line + 1}:${character + 1}`
      )
    }
    return component
  }
  const addTerm = (component: Component, term: AliasTerm): void => {
    const terms = component.terms
    if (terms === null || !terms.has(term)) {
      component.terms = withTerm(terms, term)
      pendingTermComponents.push(component)
      pendingTerms.push(term)
    }
  }
  const addFlow = (source: Component, target: Component): void => {
    if (source === target) return
    let targets = dynamicOut.get(source)
    if (!targets) {
      targets = new SmallSet<Component>()
      dynamicOut.set(source, targets)
    }
    if (targets.has(target)) return
    targets.add(target)
    for (const term of source.terms ?? []) addTerm(target, term)
  }
  const scheduleSelection = (selector: Selector, term: AliasTerm): void => {
    pendingSelectors.push(selector)
    pendingSelections.push(term)
    if (scaleDebug) {
      scheduleCountBySource.set(selector.source, (scheduleCountBySource.get(selector.source) ?? 0) + 1)
      reportScaleDebug()
    }
  }
  // A null-key selection asks what a value transitively CONTAINS. Global,
  // opaque and reachable intrinsic identities cross that selector, so its answer
  // depends on the source alone. Each asker used to walk the member graph
  // again through selectors of its own: tsc's 90,000 call arguments re-walked
  // one Type object graph, 19M selections pending before the queue overflowed.
  // One synthetic component per source holds the answer -- it carries the
  // source's only null selector, and every other null-key selection on that
  // source, an asker's or a containing value's, is a flow out of it.
  // Per source, its deep component for each mode, in a three-slot list.
  const deepComponents = new Map<Component, (Component | undefined)[]>()
  const deepOf = (source: Component, mode: SelectorMode): Component => {
    let modes = deepComponents.get(source)
    if (!modes) deepComponents.set(source, (modes = [undefined, undefined, undefined]))
    const existing = modes[selectorModeSlot[mode]]
    if (existing) return existing
    const deep: Component = { out: noMembers, terms: null, propagatedTerms: 0 }
    components.push(deep)
    modes[selectorModeSlot[mode]] = deep
    addSelector(source, null, deep, mode)
    return deep
  }
  const knownTargetsOf = (
    byKey: Map<string | null, (SmallSet<Component> | undefined)[]>,
    key: string | null,
    mode: SelectorMode
  ): SmallSet<Component> => {
    let byMode = byKey.get(key)
    if (!byMode) {
      byMode = [undefined, undefined, undefined]
      byKey.set(key, byMode)
    }
    let knownTargets = byMode[selectorModeSlot[mode]]
    if (!knownTargets) {
      knownTargets = new SmallSet<Component>()
      byMode[selectorModeSlot[mode]] = knownTargets
    }
    return knownTargets
  }
  const addSelector = (source: Component, key: string | null, target: Component, mode: SelectorMode = 'own'): void => {
    if (key === null && deepComponents.get(source)?.[selectorModeSlot[mode]] !== target) {
      addFlow(deepOf(source, mode), target)
      return
    }
    const targets = selectorTargets.get(source)
    let byKey = selectorTargetsByKey.get(source)
    if (byKey === undefined && targets !== undefined && targets.length >= SELECTOR_SCAN_LIMIT) {
      byKey = new Map<string | null, (SmallSet<Component> | undefined)[]>()
      for (const known of targets) knownTargetsOf(byKey, known.key, known.mode).add(known.target)
      selectorTargetsByKey.set(source, byKey)
    }
    if (byKey !== undefined) {
      const knownTargets = knownTargetsOf(byKey, key, mode)
      if (knownTargets.has(target)) return
      knownTargets.add(target)
    } else if (targets?.some((known) => known.key === key && known.target === target && known.mode === mode)) return
    const selector: Selector = { source, key, target, mode, initialTerms: source.terms?.size ?? 0 }
    if (targets) targets.push(selector)
    else selectorTargets.set(source, [selector])
    for (const term of source.terms ?? []) scheduleSelection(selector, term)
  }
  const addLiteralSelection = (
    literal: ts.ObjectLiteralExpression | ts.ArrayLiteralExpression,
    key: string | null,
    target: Component,
    mode: SelectorMode = 'own'
  ): void => {
    const indexed = indexedLiteralOf(literal)
    const values = key === null ? indexed.allValues : [...(indexed.valuesByKey.get(key) ?? []), ...indexed.unknownKeyValues]
    for (const value of values) {
      if (key === null) addSelector(componentOfExpression(value), null, target, childModeOf(mode))
      else addFlow(componentOfExpression(value), target)
    }
    for (const spread of indexed.spreads) addSelector(componentOfExpression(spread), key, target, key === null ? copyModeOf(mode) : mode)
  }
  const addDescriptorSelection = (descriptor: ts.Expression, deep: boolean, target: Component, mode: SelectorMode = 'own'): void => {
    const current = unwrapErasedExpression(descriptor)
    if (!ts.isObjectLiteralExpression(current)) {
      addTerm(target, opaqueTerm)
      return
    }
    const indexed = indexedLiteralOf(current)
    for (const value of [...(indexed.valuesByKey.get('value') ?? []), ...indexed.unknownKeyValues]) {
      if (deep) addSelector(componentOfExpression(value), null, target, childModeOf(mode))
      else addFlow(componentOfExpression(value), target)
    }
    if (indexed.spreads.length > 0) addTerm(target, opaqueTerm)
  }
  const addStorageSelection = (declaration: ts.Node, key: string | null, target: Component, mode: SelectorMode = 'own'): void => {
    const indexed = indexedWritesOf(declaration)
    for (const value of key === null ? indexed.everyMember : (indexed.members.get(key) ?? [])) {
      if (key === null) addSelector(componentOfExpression(value), null, target, childModeOf(mode))
      else addFlow(componentOfExpression(value), target)
    }
    for (const value of indexed.elements) {
      if (key === null) addSelector(componentOfExpression(value), null, target, childModeOf(mode))
      else addFlow(componentOfExpression(value), target)
    }
    if (key === null && mode !== 'copied-reachable')
      for (const value of indexed.contained) addSelector(componentOfExpression(value), null, target, mode)
    for (const value of indexed.bulk) addSelector(componentOfExpression(value), key, target, key === null ? copyModeOf(mode) : mode)
    // A whole reassignment is already a flow into the cell (storageValueNodeOf
    // links every whole value), so each term the value carries sits on every
    // component this cell's term reaches and the selector there expands it.
    // Re-selecting through the value only multiplied selectors: on tsc every
    // `Type`-valued expression carried 2,000+ of them, one per (key, reader)
    // pair that ever went through a cell it was assigned to, times 345 terms
    // each. A function object's cell has no such link and keeps the walk.
    if (isFunctionObjectDeclaration(declaration)) {
      if (scaleDebug) functionWalkCounts.set(declaration, (functionWalkCounts.get(declaration) ?? 0) + 1)
      for (const value of indexed.whole) addSelector(componentOfExpression(value), key, target, mode)
    }
    for (const write of indexed.stagedMembers) {
      if (key !== null && write.key !== null && write.key !== key) continue
      if (write.kind === 'descriptor') addDescriptorSelection(write.source, key === null, target, mode)
      else if (key === null) addSelector(componentOfExpression(write.source), null, target, childModeOf(mode))
      else addFlow(componentOfExpression(write.source), target)
    }
    for (const write of indexed.stagedBulk) {
      if (write.kind === 'assign') {
        addSelector(componentOfExpression(write.source), key, target, key === null ? copyModeOf(mode) : mode)
        continue
      }
      const source = unwrapErasedExpression(write.source)
      if (!ts.isObjectLiteralExpression(source)) {
        addTerm(target, opaqueTerm)
        continue
      }
      const descriptors = indexedLiteralOf(source)
      const values = key === null ? descriptors.allValues : [...(descriptors.valuesByKey.get(key) ?? []), ...descriptors.unknownKeyValues]
      for (const descriptor of values) addDescriptorSelection(descriptor, key === null, target, mode)
      if (descriptors.spreads.length > 0) addTerm(target, opaqueTerm)
    }
  }
  // What a null-key selection through one source-containment term holds, per
  // mode: one synthetic component that every contained value's deep selection
  // flows into, as `deepOf` holds one per source. A selection crossing the
  // term is then a flow out of it -- the same union of terms the walk over the
  // term's values put on each target, built once rather than per selector.
  const containmentComponents = new Map<AliasTerm, (Component | undefined)[]>()
  const containmentOf = (term: AliasTerm & { readonly kind: 'source-containment' }, mode: SelectorMode): Component => {
    let modes = containmentComponents.get(term)
    if (!modes) containmentComponents.set(term, (modes = [undefined, undefined, undefined]))
    const existing = modes[selectorModeSlot[mode]]
    if (existing) return existing
    const contained: Component = { out: noMembers, terms: null, propagatedTerms: 0 }
    components.push(contained)
    modes[selectorModeSlot[mode]] = contained
    for (const value of mode === 'copied-reachable' ? term.ownValues : term.values) {
      const source = value.component
      if (!source) throw new Error('global-host mutation source containment was not condensed')
      addSelector(source, null, contained, childModeOf(mode))
    }
    return contained
  }
  const expandSelector = (selector: Selector, term: AliasTerm): void => {
    const target = selector.target
    if (term.kind === 'GLOBAL_TRUE') {
      if (selector.key === null || selector.key === 'globalThis' || equivalentGlobalMemberKeys.has(selector.key))
        addTerm(target, globalTerm)
      return
    }
    if (term.kind === 'proxy') {
      // Every key read runs the `get` trap when there is one, so any read
      // (and anything reachable from one) may be a trap result. Without the
      // trap a read forwards to the target, whose terms this proxy's node
      // already carries.
      for (const value of term.reads) {
        const source = value.component
        if (!source) throw new Error('global-host mutation proxy read was not condensed')
        if (selector.key === null) addSelector(source, null, target, childModeOf(selector.mode))
        else addFlow(source, target)
      }
      return
    }
    if (term.kind === 'source-containment') {
      if (selector.key === null) addFlow(containmentOf(term, selector.mode), target)
      return
    }
    if (term.kind === 'INHERITED_INTRINSIC_PROTOTYPE') {
      // This term says the value INHERITS from that prototype, which is not
      // the same fact as the value BEING it. Own-property selectors exclude
      // inherited members; the reachability selector used for opaque call
      // arguments includes the prototype chain because an unknown consumer
      // can observe or mutate it.
      //
      // A value that genuinely IS an intrinsic prototype still escapes by
      // containment: `intrinsicPrototypesOf` states that identity fact from
      // the expression itself and taints it directly. What inheritance alone
      // supports is the retrieval `x.constructor`, which really does hand back
      // the intrinsic constructor object.
      if (selector.mode === 'reachable' && selector.key === null) {
        let prototype = prototypeTerms.get(term.declaration)
        if (!prototype) {
          prototype = { kind: 'INTRINSIC_OBJECT', declaration: term.declaration }
          prototypeTerms.set(term.declaration, prototype)
        }
        addTerm(target, prototype)
        const constructor = constructorsByPrototype.get(term.declaration)
        if (constructor !== undefined) {
          let value = prototypeTerms.get(constructor)
          if (!value) {
            value = { kind: 'INTRINSIC_OBJECT', declaration: constructor }
            prototypeTerms.set(constructor, value)
          }
          addTerm(target, value)
        }
      }
      const declaration = selector.key === 'constructor' ? constructorsByPrototype.get(term.declaration) : undefined
      if (declaration !== undefined) {
        let prototype = prototypeTerms.get(declaration)
        if (!prototype) {
          prototype = { kind: 'INTRINSIC_OBJECT', declaration }
          prototypeTerms.set(declaration, prototype)
        }
        addTerm(target, prototype)
      }
      return
    }
    if (term.kind === 'INTRINSIC_OBJECT') {
      if (selector.mode === 'copied-reachable' && selector.key === null) return
      if (selector.key === null) addTerm(target, term)
      if (selector.mode === 'reachable' && selector.key === null) {
        const constructor = constructorsByPrototype.get(term.declaration)
        if (constructor !== undefined) {
          let value = prototypeTerms.get(constructor)
          if (!value) {
            value = { kind: 'INTRINSIC_OBJECT', declaration: constructor }
            prototypeTerms.set(constructor, value)
          }
          addTerm(target, value)
        }
      }
      const selected =
        selector.key === 'prototype'
          ? prototypesByConstructor.get(term.declaration)
          : selector.key === 'constructor'
            ? constructorsByPrototype.get(term.declaration)
            : undefined
      if (selected !== undefined) {
        let identity = prototypeTerms.get(selected)
        if (!identity) {
          identity = { kind: 'INTRINSIC_OBJECT', declaration: selected }
          prototypeTerms.set(selected, identity)
        }
        addTerm(target, identity)
      }
      return
    }
    if (term.kind === 'OPAQUE_UNKNOWN') {
      addTerm(target, opaqueTerm)
      return
    }
    if (term.kind === 'REPRESENTED_NON_GLOBAL' || term.kind === 'storage-unwritten' || term.kind === 'storage-reassigned') return
    if (term.kind === 'literal') addLiteralSelection(term.literal, selector.key, target, selector.mode)
    else if (term.kind === 'storage') addStorageSelection(term.declaration, selector.key, target, selector.mode)
    else {
      const source = term.source.component
      if (!source) throw new Error('global-host mutation rest source was not condensed')
      if (selector.key === null) addSelector(source, null, target, selector.mode)
      else if (term.rest.kind === 'object') {
        if (!term.rest.excluded.has(selector.key)) addSelector(source, selector.key, target, selector.mode)
      } else {
        const index = Number(selector.key)
        if (Number.isInteger(index) && index >= 0) {
          // A rest whose own source component carries this same term re-enters
          // this rule with a strictly larger key every round: `k -> k + offset`
          // never repeats, so `addSelector`'s (source, key, mode) dedup can
          // never fire and the key space grows without bound -- one library
          // component minted millions of selectors this way, all naming the
          // same target, until the V8 Map hit its 2^24 cap. The unknown-key
          // selector is the terminating answer: it matches EVERY key, so it
          // over-approximates the enumeration it replaces rather than dropping
          // any of it.
          if (term.rest.offset > 0 && source.terms?.has(term)) addSelector(source, null, target, selector.mode)
          else addSelector(source, String(index + term.rest.offset), target, selector.mode)
        }
      }
    }
  }
  // The worklists only ever grow; entries behind the read index are dead.
  // Dropping them once they outnumber the live tail keeps each array within
  // V8's element limit at amortized constant cost.
  const compact = <A, B>(first: A[], second: B[], index: number): number => {
    if (index < 1 << 20 || index * 2 < first.length) return index
    first.splice(0, index)
    second.splice(0, index)
    return 0
  }
  const solve = (): void => {
    while (pendingIndex < pendingTerms.length || pendingSelectionIndex < pendingSelections.length) {
      pendingIndex = compact(pendingTermComponents, pendingTerms, pendingIndex)
      pendingSelectionIndex = compact(pendingSelectors, pendingSelections, pendingSelectionIndex)
      if (pendingIndex < pendingTerms.length) {
        const component = pendingTermComponents[pendingIndex]!
        const term = pendingTerms[pendingIndex++]!
        // addTerm queues distinct terms in insertion order. A newly added
        // selector has already scheduled the prefix it saw at installation,
        // including terms whose propagation is still pending.
        const ordinal = ++component.propagatedTerms
        for (const target of component.out) addTerm(target, term)
        for (const target of dynamicOut.get(component) ?? []) addTerm(target, term)
        for (const selector of selectorTargets.get(component) ?? []) {
          if (ordinal > selector.initialTerms) scheduleSelection(selector, term)
        }
        continue
      }
      const selector = pendingSelectors[pendingSelectionIndex]!
      const term = pendingSelections[pendingSelectionIndex++]!
      expandSelector(selector, term)
    }
    // Every entry is behind its read index now. The census's answers outlive
    // the solve through the closures this function returns, and so would two
    // queues of nothing but spent entries -- most of a million on a large
    // program.
    pendingTermComponents.length = 0
    pendingTerms.length = 0
    pendingIndex = 0
    pendingSelectors.length = 0
    pendingSelections.length = 0
    pendingSelectionIndex = 0
  }
  assertGraphFrozen()
  for (const selector of selectors) addSelector(selector.source.component!, selector.key, selector.target.component!, selector.mode)
  selectors.length = 0
  for (const node of allValueNodes) {
    const component = node.component!
    for (const seed of node.seeds) addTerm(component, seed)
    node.seeds = noMembers
  }
  // Every node is seeded and reached through its expression's entry from
  // here; the list is kept only as the frozen graph's size, which a node
  // minted now would still change.
  allValueNodes.length = 0
  graphNodeCount = 0
  progress(`host-mutations alias graph built; solving ${components.length} components`)
  solve()
  progress('host-mutations initial alias solve finished')
  type AliasFacts = {
    readonly global: boolean
    readonly opaque: boolean
    readonly represented: boolean
    readonly prototypes: ReadonlySet<DeclarationId>
  }
  const factsByComponent = new Map<Component, AliasFacts>()
  // Nearly every component reaches no intrinsic object, and its facts are
  // then one of eight flag combinations: they are shared, with one shared
  // empty prototype set, instead of an object and a `Set` per component.
  const noPrototypes: ReadonlySet<DeclarationId> = new Set()
  const plainFacts: AliasFacts[] = []
  for (let flags = 0; flags < 8; flags++)
    plainFacts.push({ global: (flags & 1) !== 0, opaque: (flags & 2) !== 0, represented: (flags & 4) !== 0, prototypes: noPrototypes })
  // The contains census -- a null-key selection through every member an
  // argument can reach -- answers one question, asked once below at
  // `global contained in unknown call argument`: for a call whose callee this
  // census cannot authenticate. Filing it for every argument of every call
  // walked tsc's whole Type object graph 90,000 times over. It is filed here
  // for exactly the calls that will ask, by the predicate the visit shares,
  // and asking for an argument that was not filed is a defect, not a
  // fallback. The predicate reads state that is complete before the first
  // solve; it is evaluated this late only because its helpers are defined
  // below.
  const containsCensused = new Set<ts.Expression>()
  const finishCensus = (): void => {
    for (const node of nodes) {
      if (!ts.isCallExpression(node) || !callAsksContainsGlobal(node)) continue
      for (const argument of node.arguments) {
        const current = unwrapErasedExpression(argument)
        const target = containsRequestComponents.get(current)
        if (!target) throw new Error(`global-host contains census has no request for ${ts.SyntaxKind[current.kind]}`)
        containsCensused.add(current)
        addSelector(componentOfExpression(current), null, target, 'reachable')
      }
    }
    solve()
    assertGraphFrozen()
    // The census is closed: nothing adds a selector or a flow after this, so
    // the solver's own indexes and the copy graph's edges are spent. Only the
    // terms are read again, through the node-to-component map.
    selectorTargets.clear()
    selectorTargetsByKey.clear()
    dynamicOut.clear()
    for (const component of components) component.out = noMembers
    for (const component of components) {
      let global = false
      let opaque = false
      let represented = false
      let prototypes: Set<DeclarationId> | null = null
      for (const term of component.terms ?? []) {
        opaque ||= term.kind === 'OPAQUE_UNKNOWN'
        global ||= term.kind === 'GLOBAL_TRUE'
        represented ||= term.kind === 'REPRESENTED_NON_GLOBAL'
        if (term.kind === 'INTRINSIC_OBJECT') (prototypes ??= new Set()).add(term.declaration)
      }
      factsByComponent.set(
        component,
        prototypes === null
          ? plainFacts[(global ? 1 : 0) | (opaque ? 2 : 0) | (represented ? 4 : 0)]!
          : { global, opaque, represented, prototypes }
      )
    }
  }
  // `finishCensus` (below) sets `factsByComponent` for every member of
  // `components`, and `componentOfExpression`/`node.component` can only ever
  // hand back a component that is a member of `components` -- both already
  // throw rather than return an unknown component. A missing entry here is
  // therefore not a value this census failed to reach; it is `aliasFacts` or
  // `containsGlobal` being asked before `finishCensus` ran, which is this
  // file's own bug, not the program's. §1's hazard is exactly a fallback that
  // would have hidden that bug behind a "not opaque, not global" answer --
  // silently reading a pending question as a clean one -- so this fails
  // loud, matching `containsGlobal`'s own "not filed is a defect" throw below.
  const aliasFacts = (expression: ts.Expression): AliasFacts => {
    const component = componentOfExpression(expression)
    const facts = factsByComponent.get(component)
    if (!facts) throw new Error(`global-host mutation graph has no alias facts for component ${components.indexOf(component)}`)
    return facts
  }
  /**
   * Whether the global object could actually BE this expression's value.
   *
   * `facts.opaque` is a PROVENANCE answer: this census could not place where
   * the value came from. It says nothing about what the value is, so on its
   * own it reads `header.slice(...)` -- `header: string` -- as a call that
   * might be running host code off the global object, and files a wildcard
   * over every authenticated global for it. On a typical server program that
   * is most of the wildcard: the receivers reaching here are typed `string`,
   * `string[]`, `RegExp`, `Buffer`, `Promise<void>`, `Record<string, string>`
   * and the library's own generic classes -- none of which the global object
   * inhabits.
   *
   * So ask the checker its own question: is the intrinsic global type
   * assignable to this expression's type? Where it is not, the value is not
   * the global object, and a member read off it either names something else
   * entirely or is absent and throws before any body runs -- the same
   * argument the opaque-receiver leg below already makes for its own case.
   * Where it IS assignable (a bare `object`, an empty interface, anything
   * structurally satisfied by `globalThis`), this answers true and the
   * existing fail-closed behaviour stands unchanged.
   *
   * A type the program ASSERTED rather than derived is not evidence:
   * `(globalThis as unknown as Session).save()` types the receiver `Session`
   * while the value is the real global. `receiverTypeIsAssertionSeeded`
   * already traces that through bindings and allocations, and any such
   * receiver keeps the wildcard.
   */
  const globalObjectMayInhabit = (expression: ts.Expression): boolean => {
    if (!intrinsicGlobalType) return true
    const type = checker.getTypeAtLocation(unwrapErasedExpression(expression))
    // A top type is every type: it admits the global object by definition, and
    // the checker would answer `true` anyway -- named here so the reason is the
    // stated one and not an accident of assignability.
    if ((type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown | ts.TypeFlags.TypeParameter)) !== 0) return true
    if (receiverTypeIsAssertionSeeded(expression)) return true
    // A REPLACED intrinsic's declared result type is not evidence about what
    // its call produces. `String.fromCharCode = () => globalThis` still types
    // the call `string`, and reading that as "the global object cannot inhabit
    // this" answers out of the very declaration the program overwrote -- the
    // declared type is exactly as much of a lie as the callable behind it.
    // `authenticatedCallable` is the same authority `intrinsicResult` asks
    // before it will publish a representation for such a call, so the two
    // cannot disagree about which intrinsics are still their declarations.
    const called = unwrapErasedExpression(expression)
    if (ts.isCallExpression(called) || ts.isNewExpression(called)) {
      const declaration = checker.getResolvedSignature(called)?.declaration
      if (declaration && isStandardLibraryDeclaration(declaration) && !authenticatedCallable(called.expression, declaration)) return true
    }
    return checker.isTypeAssignableTo(intrinsicGlobalType, type)
  }
  /**
   * Whether the global object ever enters this program's DATA FLOW -- the
   * whole-program precondition for reading opacity as possible globality at
   * all.
   *
   * `facts.opaque` means this census could not place where a value came from.
   * For such a value to actually BE, or retain, the global object, some
   * expression in the program has to have produced the global object as a
   * VALUE and let it reach a position the alias graph does not follow: an
   * argument, a stored property, a returned result. Where every proven-global
   * expression is only ever a member-access base, a `typeof` operand, an `in`
   * right-hand side, or a `const` binding whose own references are all of
   * those, the global object is never a value anything holds -- and then an
   * unplaced value has nothing global to have come from.
   *
   * This is the common library pattern for runtime detection:
   * `const global = globalThis as any`, read only as `global?.process?.env`,
   * and `const { process, Deno } = globalThis as any`, which binds the
   * members and not the object. The assertion to `any` is why the
   * type question cannot settle these: `globalObjectMayInhabit` has to keep
   * answering yes for a top type. The escape question settles them instead.
   *
   * Fail-closed in every direction it cannot see: an exported binding, whose
   * readers this walk does not own; a reference outside the reachable set,
   * which it deliberately does not trust itself to have pruned correctly; an
   * `eval` or `Function` callee, which mints the global object out of a string
   * with no proven-global expression anywhere to find; and any position not
   * named benign above.
   */
  const benignGlobalPosition = (node: ts.Expression, seen: Set<ts.Symbol>): boolean => {
    const parent = node.parent
    if (ts.isParenthesizedExpression(parent) || ts.isAsExpression(parent)) return benignGlobalPosition(parent, seen)
    if (ts.isNonNullExpression(parent) || ts.isSatisfiesExpression(parent) || ts.isTypeAssertionExpression(parent))
      return benignGlobalPosition(parent, seen)
    // A member read off the global names something else entirely, and a call
    // through one is a receiver, not a copy -- neither hands the object over.
    if ((ts.isPropertyAccessExpression(parent) || ts.isElementAccessExpression(parent)) && parent.expression === node) return true
    if (ts.isTypeOfExpression(parent)) return true
    if (ts.isBinaryExpression(parent) && parent.operatorToken.kind === ts.SyntaxKind.InKeyword && parent.right === node) return true
    if (ts.isVariableDeclaration(parent) && parent.initializer === node) return bindingKeepsGlobalOutOfData(parent, seen)
    // A value in statement position is evaluated and dropped; nothing holds it.
    if (ts.isExpressionStatement(parent)) return true
    // The TARGET of a direct reflection mutator -- `Object.defineProperty(
    // globalThis, 'Request', { value })`, which is how a server adapter
    // installs a lightweight Request/Response -- does not hand the object
    // to code this census cannot see: the mutator branch in `visit` reads
    // exactly that call, stamps its keys on the target and files them through
    // `taintMutationKeys`, so its effect is modelled where it is spelled. What
    // the call RETURNS is the target itself (20.1.2.4 step 4), so the call
    // expression is the global object in whatever position IT occupies, and
    // the answer is that position's. Counting the argument as an escape made
    // every unplaced argument in the program a possible global (`error`,
    // `chunk`, `name`) and stamped a wildcard at each one.
    if (ts.isCallExpression(parent) && parent.arguments[0] === node && directMutator(parent.expression) !== null) {
      return benignGlobalPosition(parent, seen)
    }
    // The TARGET of a reflective reader -- `Reflect.get(globalThis, 'process')`,
    // how a library probes for a host global without naming it -- is read the
    // way `globalThis[key]` reads it (the member position above): the call
    // answers a member or a fact, never the object itself.
    if (ts.isCallExpression(parent) && parent.arguments[0] === node && isIntrinsicReader(parent.expression)) return true
    // An ARGUMENT bound to a source function's own plain parameter, which the
    // body only reads members of (`select(globalThis)` probing
    // `host.process?.argv`), goes no further than that parameter's uses: the
    // object escapes there exactly when one of them is not itself benign.
    if (ts.isCallExpression(parent) && parent.expression !== node) return parameterKeepsGlobalOutOfData(parent, node, seen)
    return false
  }
  const parameterKeepsGlobalOutOfData = (call: ts.CallExpression, argument: ts.Expression, seen: Set<ts.Symbol>): boolean => {
    const index = call.arguments.indexOf(argument)
    if (index < 0 || call.arguments.slice(0, index + 1).some(ts.isSpreadElement)) return false
    const callee = unwrapErasedExpression(call.expression)
    if (!ts.isIdentifier(callee)) return false
    const symbol = checker.getSymbolAtLocation(callee)
    const declaration = symbol?.valueDeclaration
    if (!declaration || !ts.isFunctionDeclaration(declaration) || !declaration.body) return false
    // An overloaded function has no single body this call is known to enter.
    if ((symbol.declarations ?? []).length !== 1) return false
    const parameter = declaration.parameters[index]
    if (!parameter || parameter.dotDotDotToken || !ts.isIdentifier(parameter.name)) return false
    const parameterSymbol = checker.getSymbolAtLocation(parameter.name)
    if (!parameterSymbol) return false
    if (seen.has(parameterSymbol)) return true
    seen.add(parameterSymbol)
    const name = parameter.name.text
    let clean = true
    const visit = (node: ts.Node): void => {
      if (!clean) return
      if (ts.isIdentifier(node) && node.text === name && node !== parameter.name && checker.getSymbolAtLocation(node) === parameterSymbol) {
        // A write rebinds the parameter: what it held afterwards is not the
        // argument, but the read before it was -- refuse rather than order them.
        if (isDirectAssignmentTarget(node) || !benignGlobalPosition(node, seen)) {
          clean = false
          return
        }
      }
      ts.forEachChild(node, visit)
    }
    visit(declaration.body)
    return clean
  }
  const bindingKeepsGlobalOutOfData = (declaration: ts.VariableDeclaration, seen: Set<ts.Symbol>): boolean => {
    // A binding PATTERN extracts members into fresh bindings; the object
    // itself is never named, so there is nothing for it to have escaped into.
    if (!ts.isIdentifier(declaration.name)) return true
    const list = declaration.parent
    if (!ts.isVariableDeclarationList(list) || (list.flags & ts.NodeFlags.Const) === 0) return false
    if ((ts.getCombinedModifierFlags(declaration) & ts.ModifierFlags.Export) !== 0) return false
    const symbol = checker.getSymbolAtLocation(declaration.name)
    if (!symbol) return false
    // A binding already being decided adds no reference this walk has not
    // already taken; answering true here closes the cycle without claiming
    // anything the enclosing decision will not itself have to earn.
    if (seen.has(symbol)) return true
    seen.add(symbol)
    let clean = true
    const visit = (node: ts.Node): void => {
      if (!clean) return
      if (ts.isIdentifier(node) && node.text === declaration.name.getText() && node !== declaration.name) {
        if (checker.getSymbolAtLocation(node) === symbol && !benignGlobalPosition(node, seen)) {
          clean = false
          return
        }
      }
      ts.forEachChild(node, visit)
    }
    visit(declaration.getSourceFile())
    return clean
  }
  const insideTypeContext = (node: ts.Node): boolean => {
    for (let current: ts.Node | undefined = node; current; current = current.parent) {
      if (ts.isTypeNode(current) || ts.isTypeQueryNode(current) || ts.isTypeAliasDeclaration(current)) return true
      // A computed property NAME in a type member is spelled with an
      // expression but is still type-level; a statement never is, so the walk
      // stops there rather than climbing the whole file for every identifier.
      if (ts.isStatement(current)) return false
    }
    return false
  }
  /**
   * The identifier a declaration introduces -- a `declare const X`'s own
   * name, an `import`/`export { X }` specifier, an `interface X` name --
   * rather than a read of it. TypeScript's checker resolves the same symbol
   * and type at either position, so asking `isProvenGlobalObject` about this
   * node answers exactly as it would for a real reference; the position
   * itself is what tells them apart, and no public `ts.isDeclarationName`
   * exists to ask it (the internal one is not in this package's `.d.ts`).
   */
  const isDeclarationNameNode = (node: ts.Identifier): boolean => {
    const parent = node.parent
    // An import/export specifier's `propertyName` -- the external name in
    // `import { Buffer as BufferType }` -- names what is imported, exactly
    // like `name` does for an unaliased specifier; neither position reads a
    // value.
    if ((ts.isImportSpecifier(parent) || ts.isExportSpecifier(parent)) && parent.propertyName === node) return true
    return (
      (ts.isVariableDeclaration(parent) ||
        ts.isImportSpecifier(parent) ||
        ts.isExportSpecifier(parent) ||
        ts.isImportClause(parent) ||
        ts.isNamespaceImport(parent) ||
        ts.isInterfaceDeclaration(parent) ||
        ts.isClassDeclaration(parent) ||
        ts.isClassExpression(parent) ||
        ts.isFunctionDeclaration(parent) ||
        ts.isFunctionExpression(parent) ||
        ts.isEnumDeclaration(parent) ||
        ts.isEnumMember(parent) ||
        ts.isTypeAliasDeclaration(parent) ||
        ts.isModuleDeclaration(parent) ||
        ts.isParameter(parent) ||
        ts.isBindingElement(parent) ||
        ts.isPropertyDeclaration(parent) ||
        ts.isPropertySignature(parent) ||
        ts.isMethodDeclaration(parent) ||
        ts.isMethodSignature(parent) ||
        ts.isGetAccessorDeclaration(parent) ||
        ts.isSetAccessorDeclaration(parent) ||
        ts.isPropertyAssignment(parent) ||
        ts.isShorthandPropertyAssignment(parent) ||
        ts.isTypeParameterDeclaration(parent)) &&
      parent.name === node
    )
  }
  let globalEscapeAnswer: boolean | null = null
  const globalObjectEscapesIntoData = (): boolean => {
    if (globalEscapeAnswer !== null) return globalEscapeAnswer
    globalEscapeAnswer = true
    let escapes = false
    for (const node of nodes) {
      if (escapes && !process.env['GEA_GLOBAL_ESCAPE_DEBUG']) break
      if (!ts.isIdentifier(node)) {
        if (!ts.isPropertyAccessExpression(node) && !ts.isElementAccessExpression(node)) continue
      } else if (ts.isPropertyAccessExpression(node.parent) && node.parent.name === node) {
        continue
      } else if (isDeclarationNameNode(node)) {
        // The identifier BEING DECLARED -- a `declare const Buffer: …` binding
        // name, an `import`/`export { Buffer }` specifier, an `interface
        // Buffer` name -- names a binding without reading or evaluating it:
        // no value flows, so nothing escapes. `isProvenGlobalObject` resolves
        // the same symbol and type here as it would at a real reference, and
        // without this guard it answered every one of a host's global and
        // buffer declaration files' ambient declarations for `Buffer`/`process` as a
        // "may be globalThis" ESCAPE -- not because any code ever handed the
        // global object anywhere, but because declaring the binding's name
        // was mistaken for reading it. That false escape made this
        // whole-program predicate true for EVERY build that reaches these
        // ambient globals, which is effectively every program, and from there
        // `mayAliasGlobal` wildcarded any opaque, ambient-typed method
        // receiver in the program -- the false positive this file's callers
        // were diagnosed against.
        continue
      } else if (node.text === 'eval' || node.text === 'Function') {
        // Only as an actual CALLEE: `Function('return this')()` and `eval`
        // mint the global object out of a string, with no proven-global
        // expression anywhere for the walk below to find. The bare NAME is not
        // that -- `x instanceof Function` and every `Function`-typed
        // annotation mention it without ever running one.
        const invoked = (ts.isCallExpression(node.parent) || ts.isNewExpression(node.parent)) && node.parent.expression === node
        if (invoked) {
          if (process.env['GEA_GLOBAL_ESCAPE_DEBUG']) console.log(`[ESCAPE] ${node.text} called at ${node.getSourceFile().fileName}`)
          escapes = true
          break
        }
        continue
      }
      // A mention inside a TYPE never runs: `typeof globalThis.Response` and
      // `globalThis.Buffer` in a type query name the global object to spell a
      // type, and no value flows. A host's global script may be written almost entirely
      // in those, and library `Response`/`WebSocket` declarations often are too.
      if (insideTypeContext(node)) continue
      if (isProvenGlobalObject(node) && !benignGlobalPosition(node, new Set())) {
        if (process.env['GEA_GLOBAL_ESCAPE_DEBUG']) {
          const file = node.getSourceFile()
          const at = file.getLineAndCharacterOfPosition(node.getStart())
          // eslint-disable-next-line no-console
          console.log(
            `[ESCAPE] ${file.fileName}:${at.line + 1}:${at.character + 1} ${ts.SyntaxKind[node.parent.kind]} ${node.getText().slice(0, 60)}`
          )
        }
        escapes = true
      }
    }
    globalEscapeAnswer = escapes
    if (process.env['GEA_GLOBAL_ESCAPE_DEBUG']) console.log(`[ESCAPE] answer=${escapes} scanned=${nodes.length}`)
    return escapes
  }
  const mayAliasGlobal = (expression: ts.Expression): boolean => {
    const facts = aliasFacts(expression)
    if (facts.global) return true
    if (!facts.opaque || publishedRepresentationOf(expression) !== null) return false
    return globalObjectEscapesIntoData() && globalObjectMayInhabit(expression)
  }
  // A reflective writer can receive an intrinsic/global object from an
  // external producer even when this program never spelled that object as a
  // data value. An unplaced target therefore needs the existing per-key
  // surface stamp, not only the source-global escape test above. A published
  // carrier remains a per-expression proof that excludes this surface.
  const mayMutateReflectedSurface = (expression: ts.Expression): boolean =>
    mayAliasGlobal(expression) || (aliasFacts(expression).opaque && publishedRepresentationOf(expression) === null)
  /**
   * Whether the global object can be REACHED from a value of this type --
   * `globalObjectMayInhabit`'s question asked transitively, because
   * `containsGlobal` below is about retaining the global in a field, not only
   * about being it.
   *
   * Fail-closed in every direction it cannot see: a top type, a type parameter,
   * anything past the budget, and ANY callable all answer true. The callable
   * case is not a formality -- a function value carries its captures, which no
   * type states, so `reader.read().then(flow, ...)` keeps its wildcard here.
   * What this clears is the other half: `router.match(method, path)` and
   * `header.slice(at, end)`, whose arguments are `string` and `number`. A
   * primitive has no fields to retain anything in.
   */
  const globalReachThrough = new Map<ts.Type, boolean>()
  let globalReachBudget = 20000
  const carriesNothing =
    ts.TypeFlags.StringLike |
    ts.TypeFlags.NumberLike |
    ts.TypeFlags.BooleanLike |
    ts.TypeFlags.BigIntLike |
    ts.TypeFlags.ESSymbolLike |
    ts.TypeFlags.Null |
    ts.TypeFlags.Undefined |
    ts.TypeFlags.Void |
    ts.TypeFlags.Never
  const typeMayReachGlobal = (type: ts.Type): boolean => {
    if (!intrinsicGlobalType) return true
    const remembered = globalReachThrough.get(type)
    if (remembered !== undefined) return remembered
    if (globalReachBudget <= 0) return true
    globalReachBudget -= 1
    // Optimistic while it is being decided: a field cycling back to a type
    // already on the path adds no reach this walk has not already counted.
    globalReachThrough.set(type, false)
    const answer = decideGlobalReach(type)
    globalReachThrough.set(type, answer)
    return answer
  }
  const decideGlobalReach = (type: ts.Type): boolean => {
    if (type.isUnionOrIntersection()) return type.types.some(typeMayReachGlobal)
    if ((type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown | ts.TypeFlags.TypeParameter)) !== 0) return true
    if ((type.flags & carriesNothing) !== 0) return false
    if (checker.isTypeAssignableTo(intrinsicGlobalType!, type)) return true
    if (type.getCallSignatures().length > 0 || type.getConstructSignatures().length > 0) return true
    const reference = type as ts.TypeReference
    if ((reference.aliasTypeArguments ?? reference.typeArguments ?? []).some(typeMayReachGlobal)) return true
    for (const info of checker.getIndexInfosOfType(type)) if (typeMayReachGlobal(info.type)) return true
    return checker.getPropertiesOfType(type).some((property) => {
      const declaration = property.valueDeclaration ?? property.declarations?.[0]
      return declaration !== undefined && typeMayReachGlobal(checker.getTypeOfSymbolAtLocation(property, declaration))
    })
  }
  /** Does this value, including concrete object/array fields, retain or obscure the global object? */
  const containsGlobal = (expression: ts.Expression): boolean => {
    const current = unwrapErasedExpression(expression)
    const component = containsRequestComponents.get(current)
    if (!component || !containsCensused.has(current)) {
      throw new Error(`global-host contains census was not filed for ${ts.SyntaxKind[current.kind]}`)
    }
    const facts = factsByComponent.get(component)
    if (!facts) throw new Error(`global-host mutation graph has no alias facts for component ${components.indexOf(component)}`)
    if (facts.global) return true
    if (!facts.opaque || publishedRepresentationOf(current) !== null) return false
    // Same precondition `mayAliasGlobal` states: where the global object never
    // becomes a value this program holds, an unplaced value cannot be holding
    // one, whatever its type says and whatever it was asserted from.
    if (!globalObjectEscapesIntoData()) return false
    // Same guard `globalObjectMayInhabit` states: an ASSERTED type is not
    // evidence about what a value holds, so an assertion-seeded argument keeps
    // the fail-closed answer its provenance already earned.
    return receiverTypeIsAssertionSeeded(current) || typeMayReachGlobal(checker.getTypeAtLocation(current))
  }
  const authenticatedCalleeIdentity = (expression: ts.Expression, seen: Set<ts.Node> = new Set()): boolean => {
    const current = unwrapErasedExpression(expression)
    const bound = boundCallableTarget(current)
    if (bound) return receiverHasPublishedRepresentation(bound.receiver) && authenticatedCalleeIdentity(bound.target, seen)
    if (ts.isPropertyAccessExpression(current) || ts.isElementAccessExpression(current)) {
      const symbol = memberSymbolOf(current)
      if (!symbol || allIntrinsicTrustInvalidated || intrinsicSymbolIsOverwritten(symbol)) return false
      const declarations = symbol.declarations ?? []
      if (hasStandardLibraryDeclaration(symbol)) {
        const key = staticKeyOf(current)
        if (key === 'bind' || key === 'call' || key === 'apply') return authenticatedCalleeIdentity(current.expression, seen)
        return receiverHasPublishedRepresentation(current.expression)
      }
      if (declarations.some((declaration) => ts.isFunctionLike(declaration) && (declaration as ts.FunctionLikeDeclarationBase).body))
        return false
      return (
        declarations.length > 0 &&
        declarations.every((declaration) => isAmbientDeclaration(declaration) || !(declaration as ts.FunctionLikeDeclarationBase).body) &&
        (publishedRepresentationOf(current.expression) === 'native' || standardGlobalValue(current.expression))
      )
    }
    if (!ts.isIdentifier(current)) return ts.isFunctionExpression(current) || ts.isArrowFunction(current)
    const symbol = actualSymbol(checker.getSymbolAtLocation(current))
    if (
      symbol &&
      !allIntrinsicTrustInvalidated &&
      !intrinsicSymbolIsOverwritten(symbol) &&
      (isStandardLibrarySymbol(symbol) || authenticatedNativeConstructorSymbol(symbol))
    ) {
      return true
    }
    const declaration = bindingOf(current) ?? (symbol ? identities.valueDeclarationOfSymbol(symbol) : null)
    if (!declaration || seen.has(declaration)) return false
    if (ts.isFunctionDeclaration(declaration) && declaration.body) return false
    // A bodiless host function whose every declaration states the inert
    // contract (`host-effect-contracts.ts`), still bound to that declaration:
    // nothing in the program writes the binding and no intrinsic patch
    // replaced it -- the same two facts an ambient callee is asked for when
    // it publishes a representation.
    if (
      ts.isFunctionDeclaration(declaration) &&
      !declaration.body &&
      symbolStatesHostInert(symbol ?? undefined) &&
      ambientCallableBindingIsIntact(declaration, symbol)
    )
      return true
    const initializer = immutableAliasInitializer(current)
    if (!initializer) return false
    seen.add(declaration)
    return authenticatedCalleeIdentity(initializer, seen)
  }
  const sourceInvocationIsClosed = (call: ts.CallExpression): boolean => {
    if (trustSeed.rejectedCallableProofs.has(call)) return false
    if (incompleteSourceInvocationCalls.has(call) || refusedSourceInvocationCalls.has(call)) return false
    // Legacy checker selection depends on intact reflection. Exact joint
    // source targets have their own allocation, writer and frame closure;
    // their registered receipt and final ledger discharge survive an unrelated
    // intrinsic member replacement without licensing a stale checker body.
    return (
      sourceInvocationFacts.has(call) &&
      (intrinsicReflectionIsIntact() || sourceIntrinsicReplacementCalls.has(call) || sourceJointInvocationIsClosed(call))
    )
  }
  const callHasAuthenticatedExternalEffect = (call: ts.CallExpression | ts.NewExpression): boolean => {
    if (ts.isCallExpression(call) && (refusedSourceInvocationCalls.has(call) || incompleteSourceInvocationCalls.has(call))) return false
    const reachableCall = reachableCallOfNode.get(call)
    if (
      reachableCall?.explicitThis &&
      (!ts.isCallExpression(call) ||
        !isAuthenticatedInvocationWrapper(call) ||
        reachableCall.explicitThis.receiver === null ||
        !receiverHasPublishedRepresentation(reachableCall.explicitThis.receiver))
    ) {
      return ts.isCallExpression(call) && sourceInvocationIsClosed(call)
    }
    return (
      authenticatedCalleeIdentity(reachableCall?.callable ?? call.expression) ||
      (ts.isCallExpression(call) && sourceInvocationIsClosed(call))
    )
  }

  type OwnKeySet = { readonly keys: ReadonlySet<string>; readonly unknown: boolean }
  const ownKeysByComponent = new Map<Component, OwnKeySet>()
  const ownKeysOf = (expression: ts.Expression): OwnKeySet => {
    const root = componentOfExpression(expression)
    const cached = ownKeysByComponent.get(root)
    if (cached) return cached
    const keys = new Set<string>()
    const pending: AliasTerm[] = [...(root.terms ?? [])]
    const seen = new Set<AliasTerm>()
    let unknown = false
    const addExpression = (value: ts.Expression): void => {
      for (const term of componentOfExpression(value).terms ?? []) pending.push(term)
    }
    while (pending.length > 0) {
      const term = pending.pop()!
      if (seen.has(term)) continue
      seen.add(term)
      if (term.kind === 'GLOBAL_TRUE' || term.kind === 'OPAQUE_UNKNOWN' || term.kind === 'INTRINSIC_OBJECT') {
        unknown = true
        continue
      }
      if (term.kind === 'REPRESENTED_NON_GLOBAL' || term.kind === 'INHERITED_INTRINSIC_PROTOTYPE' || term.kind === 'storage-reassigned')
        continue
      if (term.kind === 'source-containment') {
        for (const key of term.ownKeys) keys.add(key)
        unknown ||= term.unknownOwnKeys
        continue
      }
      if (term.kind === 'storage-unwritten') {
        unknown = true
        continue
      }
      if (term.kind === 'storage') {
        const writes = writesOf(term.declaration)
        const indexed = indexedWritesOf(term.declaration)
        if (writes.length === 0 && indexed.stagedMembers.length === 0 && indexed.stagedBulk.length === 0) unknown = true
        for (const write of writes) {
          if (write.slot === 'member' && write.member !== null) keys.add(write.member)
          // A `spread` edge is the one bulk edge that reads the cell OUT
          // rather than writing anything in: `{ ...patch }` is filed against
          // `patch` so a consumer asking "is every mention of this cell
          // explained" can see it, and it names no value (`value` is null).
          // Counting it as a write made a cell unknowable by being read --
          // `Object.assign( globalThis, { ...patch } )` lost the exact key set
          // the very same census had already proved for `patch`, and answered
          // with a wildcard over every host global.
          else if (write.slot === 'element' || (write.slot === 'bulk' && write.edge !== 'spread')) unknown = true
        }
        for (const value of wholeValuesOf(term.declaration)) addExpression(value)
        for (const write of indexed.stagedMembers) {
          if (write.key === null) unknown = true
          else keys.add(write.key)
        }
        for (const write of indexed.stagedBulk) addExpression(write.source)
        continue
      }
      if (term.kind === 'rest' || term.kind === 'proxy') {
        unknown = true
        continue
      }
      if (ts.isArrayLiteralExpression(term.literal)) {
        for (let index = 0; index < term.literal.elements.length; index++) {
          const element = term.literal.elements[index]
          if (!element || ts.isOmittedExpression(element)) continue
          if (ts.isSpreadElement(element)) unknown = true
          else keys.add(String(index))
        }
        continue
      }
      for (const property of term.literal.properties) {
        if (ts.isSpreadAssignment(property)) {
          addExpression(property.expression)
          continue
        }
        const name = staticPropertyName(property.name)
        if (name === null) unknown = true
        else keys.add(name)
      }
    }
    const result = { keys, unknown }
    ownKeysByComponent.set(root, result)
    return result
  }

  // Every global binding a key names: the global object's own member (a
  // host binding, a constructor, `Math`, a script-level declaration) is
  // replaced whole. A numeric key can name only `NaN` and `Infinity`.
  // A host binding is a property of the global object wherever the host
  // declared it -- a script, `declare global`, or a module-scoped ambient the
  // host binds -- so a key names it by its declared name, not by scope.
  let hostBindingIdsByName: Map<string, DeclarationId[]> | null = null
  const hostBindingsNamed = (name: string): readonly DeclarationId[] => {
    if (!hostBindingIdsByName) {
      const byName = (hostBindingIdsByName = new Map<string, DeclarationId[]>())
      const record = (identifier: ts.Identifier): void => {
        const symbol = checker.getSymbolAtLocation(identifier)
        const id = symbol ? identities.symbolValueDeclarationId(symbol, identifier) : null
        if (id === null || !hostBindings.has(id)) return
        const ids = byName.get(identifier.text)
        if (!ids) byName.set(identifier.text, [id])
        else if (!ids.includes(id)) ids.push(id)
      }
      const visitStatements = (statements: readonly ts.Statement[]): void => {
        for (const statement of statements) {
          if (ts.isVariableStatement(statement)) {
            for (const declaration of statement.declarationList.declarations)
              if (ts.isIdentifier(declaration.name)) record(declaration.name)
          } else if ((ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement)) && statement.name) record(statement.name)
          else if (ts.isModuleDeclaration(statement) && statement.body && ts.isModuleBlock(statement.body))
            visitStatements(statement.body.statements)
        }
      }
      if (hostBindings.size > 0)
        for (const file of [...files, ...declarationFiles]) if (!file.hasNoDefaultLib) visitStatements(file.statements)
    }
    return hostBindingIdsByName.get(name) ?? []
  }
  const globalBindingsNamed = (name: string, location: ts.Node): readonly DeclarationId[] => {
    const ids = new Set<DeclarationId>(hostBindingsNamed(name))
    const member = declarationOfIntrinsicGlobalMember(name, location)
    if (member !== null) ids.add(member)
    const symbol = checker.resolveName(name, undefined, ts.SymbolFlags.Value, false)
    const declaration = symbol ? identities.symbolValueDeclarationId(symbol, location) : null
    if (declaration !== null) ids.add(declaration)
    return [...ids]
  }
  const taintGlobalKey = (key: MutationKey, site: ts.Node, unknownReason: string): void => {
    if (key.kind === 'every') {
      markWildcard(site, unknownReason)
      return
    }
    if (key.kind === 'program-symbol') return
    if (key.kind === 'prefix') {
      noteWritten(key)
      tainted.taintSurface(key)
      for (const symbol of checker.getSymbolsInScope(site, ts.SymbolFlags.Value)) {
        if (!symbol.name.startsWith(key.prefix)) continue
        tainted.writtenGlobalNames.add(symbol.name)
        for (const id of globalBindingsNamed(symbol.name, site)) tainted.taintBinding(id)
      }
      return
    }
    for (const name of key.kind === 'numeric' ? ['NaN', 'Infinity'] : [key.name]) {
      noteWritten(namedKey(name))
      tainted.writtenGlobalNames.add(name)
      for (const id of globalBindingsNamed(name, site)) tainted.taintBinding(id)
    }
  }
  /**
   * A write of a KNOWN key through a receiver that may be the global object
   * or any intrinsic. It can replace the global binding of that name and add
   * or replace that key on any intrinsic object -- and nothing else, unless
   * the key names an accessor some host or library object owns (whose
   * effect no body states), or `globalThis` itself.
   */
  const taintSurfaceKey = (key: MutationKey, site: ts.Node, reason: string, unknownReason: string, receiverMayBeGlobal = true): void => {
    if (key.kind === 'every') {
      if (receiverMayBeGlobal) markWildcard(site, unknownReason)
      else markIntrinsicWildcard(site, unknownReason)
      return
    }
    if (key.kind === 'name' && (key.name === 'globalThis' || hostAccessorNames.has(key.name))) {
      markWildcard(site, `${reason} naming accessor or global object ${key.name}`)
      return
    }
    if (process.env['GEA_DEBUG_GLOBAL_MUTATION'] === 'keys') {
      debugSite(site, `${reason} [key ${key.kind === 'name' ? key.name : key.kind === 'numeric' ? '<numeric>' : '<program-symbol>'}]`)
    }
    if (process.env['GEA_PROGRAM_BODY_DEBUG']) {
      // A numeric key is a failure clause of its own (`surface:|numeric`), so it
      // needs an origin row too; it is spelled the way the clause names it.
      const name = key.kind === 'name' ? key.name : key.kind === 'numeric' ? '|numeric' : '|program-symbols'
      const seen = surfaceKeyOrigins.get(name)
      if (seen) seen.count++
      else {
        const file = site.getSourceFile()
        const position = file.getLineAndCharacterOfPosition(site.getStart(file))
        const where = `${displayPath(file.fileName)}:${position.line + 1}`
        surfaceKeyOrigins.set(name, { count: 1, site: `${where} ${site.getText(file).slice(0, 70).replace(/\s+/g, ' ')}` })
      }
    }
    noteWritten(key)
    tainted.taintSurface(key, site)
    taintGlobalKey(key, site, unknownReason)
  }
  const taintReceiverKeys = (
    receiver: ts.Expression,
    keys: readonly MutationKey[],
    site: ts.Node,
    reason: string,
    unknownReason: string
  ): void => {
    const expression = unwrapErasedExpression(receiver)
    const binding = ts.isIdentifier(expression) ? bindingOf(expression) : null
    if (
      binding &&
      ts.isVariableDeclaration(binding) &&
      ts.isIdentifier(expression) &&
      (freshLocalStoredBefore(expression, binding) || freshAliasCopyBefore(expression, binding))
    )
      return
    const stored =
      binding && ts.isIdentifier(expression) && (ts.isVariableDeclaration(binding) || ts.isParameter(binding)) && !dynamicCodeCalleeExists()
        ? (sequencedBindingValueOf(flow, expression, binding) ?? dominatingBindingValueOf(flow, expression, binding))
        : null
    const actualReceiver = stored ?? receiver
    const facts = aliasFacts(actualReceiver)
    // `facts.opaque` is a per-COMPONENT union: true the moment ANY flow ever
    // merged into this cell (a shared parameter, a pooled array slot, a
    // pre-class constructor function's `this` reached through a different
    // call site) was unplaceable, even when THIS specific receiver
    // expression is, on its own, unambiguous. `mayAliasGlobal`/`containsGlobal`
    // already refuse to trust `facts.opaque` alone for exactly that reason --
    // they ask `publishedRepresentationOf(expression)`, the per-EXPRESSION
    // proof that requires every write reaching this value to agree on one
    // representation, not just this component's coarse term union. Ordinary
    // writes enter through `mayAliasGlobal`; reflected writers additionally
    // admit an externally supplied opaque surface without a source-global
    // data escape. In either case a published nonalias proof must survive:
    // when `facts.global` is ALSO true for this component (a genuinely
    // separate, unrelated merge), the gate passes on that disjunct alone and
    // the surface taint below used to fire from `facts.opaque` unconditionally,
    // ignoring a published proof that this exact receiver cannot be the
    // surface it would taint. Asking the same question here closes that gap;
    // when `published` is null (the receiver is genuinely unplaceable) this
    // reduces to the previous, unconditional check.
    const surfaceIsUnproven = facts.opaque && publishedRepresentationOf(actualReceiver) === null
    for (const key of keys) {
      // A proven `globalThis` alias can add an exact ordinary expando without
      // changing a host binding; replacing `globalThis` itself changes them all.
      if (key.kind === 'name' && key.name === 'globalThis') {
        markWildcard(site, unknownReason)
        continue
      }
      if (facts.global) taintGlobalKey(key, site, unknownReason)
      if (surfaceIsUnproven) taintSurfaceKey(key, site, reason, unknownReason, mayAliasGlobal(actualReceiver))
    }
  }
  const taintAccess = (access: ts.PropertyAccessExpression | ts.ElementAccessExpression): void =>
    taintReceiverKeys(access.expression, keyReader.keysOfAccess(access), access, 'opaque assignment receiver', 'dynamic assignment key')
  const taintMutationKeys = (target: ts.Expression, keys: readonly MutationKey[]): void => {
    if (keys.length === 0) return
    if (aliasFacts(target).opaque) deferReflectiveWrite(target, keys, 'opaque')
    else taintReceiverKeys(target, keys, target, 'opaque mutator receiver', 'dynamic mutator key')
  }
  const recordReflectiveWrite = (target: ts.Expression, write: ReflectiveWrite): void => {
    const bulk = openBulkDestinations.get(target)
    if (bulk) {
      if (mayAliasGlobal(target) || (ts.isParameter(bulk.destination) && write.surface))
        markWildcard(bulk.call, 'unknown bulk-mutator keys')
      else markIntrinsicWildcard(bulk.call, 'unknown bulk-mutator keys')
      return
    }
    if (write.surface)
      for (const key of write.keys) {
        noteWritten(key)
        // The reflective write cannot occur before its target operand is
        // evaluated. Preserve that site when recording an open key range.
        tainted.taintSurface(key, target)
      }
    if (write.surface && process.env['GEA_PROGRAM_BODY_DEBUG']) {
      const names = write.keys.map((key) => (key.kind === 'name' ? key.name : key.kind)).join(',')
      debugSite(target, `[SURFACE-KEY] bulk target: ${names}`)
    }
    if (write.opaque) taintReceiverKeys(target, write.keys, target, 'opaque mutator receiver', 'dynamic mutator key')
  }
  /** The keys a direct intrinsic mutator writes on its target, with sources' own keys from the solved graph. */
  const mutatorTargetKeys = (call: ts.CallExpression, mutator: MutatorPath): readonly MutationKey[] => {
    if (mutator !== 'Object.assign' && mutator !== 'Object.defineProperties') return staticMutatorKeys(call, mutator)
    const keys: MutationKey[] = []
    for (const source of mutator === 'Object.assign' ? call.arguments.slice(1) : call.arguments.slice(1, 2)) {
      if (ts.isSpreadElement(source)) return [everyKey]
      const own = ownKeysOf(source)
      if (process.env['GEA_DEBUG_GLOBAL_MUTATION'] === 'keys')
        debugSite(source, `bulk own keys unknown=${own.unknown} keys=${[...own.keys].join(',')}`)
      if (own.unknown) return [everyKey]
      for (const key of own.keys) keys.push(keyOfName(key))
    }
    return keys
  }

  const hostNoncallableObjectCallHasNoEffects = (call: ts.CallExpression): boolean => {
    if (trustSeed.rejectedCallableProofs.has(call)) return false
    const requirements = hostNoncallableObjectEffectFreeRequirementsOf(checker, flow, call)
    if (!requirements) return false
    retainRequirements(call, requirements)
    return true
  }
  const containsGlobalAsked = new Map<ts.CallExpression, boolean>()
  const lexicalArrayAppendCandidate = (call: ts.CallExpression): boolean => {
    const callee = stockArrayEffectMemberOf(call)
    if (callee?.name.text !== 'push') return false
    return invocationLedger.capture(() => {
      const receiver = unwrapErasedExpression(callee.expression)
      let origins: readonly ts.Expression[] | null = [receiver]
      if (ts.isIdentifier(receiver)) {
        const binding = flow.targetOf(receiver)?.declaration
        if (binding && ts.isParameter(binding)) origins = privateDirectArgumentSourcesOf(checker, flow, binding, receiver)
        else if (binding && ts.isVariableDeclaration(binding)) origins = sourceBindingValuesOf(checker, flow, binding, undefined, receiver)
      }
      return (
        !!origins?.length &&
        origins.every(
          (origin) =>
            ts.isArrayLiteralExpression(origin) || (ts.isCallExpression(origin) && stockLiteralStringSplitOf(checker, origin) !== null)
        )
      )
    }).value
  }
  const nativeDeferredRegistrationHasNoArgumentEffects = (call: ts.CallExpression): boolean => {
    if (trustSeed.rejectedCallableProofs.has(call) || !ts.isIdentifier(unwrapErasedExpression(call.expression))) return false
    const proof = invocationLedger.capture(() => sourceValueSessionOf(checker, flow).nativeDeferredGlobalRegistration(call))
    if (!proof.value || proof.requirements.length === 0) return false
    deferredRegistrationRequirements.set(call, proof.requirements)
    return true
  }
  const callAsksContainsGlobal = (node: ts.CallExpression): boolean => {
    const known = containsGlobalAsked.get(node)
    if (known !== undefined) return known
    // A checker-selected body is a possible target, not a closed target set.
    // Source invocations use the shared proof, including its revocations.
    // A call whose callee cell only ever holds `null`/`undefined` throws
    // before any body runs (an unset `item.onUpdate( item )` hook): nothing
    // receives the arguments, so there is no callee to authenticate.
    // The compiler consumes a static require specifier itself. No callee
    // receives it, and any loaded module body is censused separately.
    const asks =
      trustSeed.startupIntrinsicCalls?.has(node) !== true &&
      trustSeed.ordinaryIntrinsicArgumentEffects?.has(node) !== true &&
      trustSeed.earlyArrayArgumentEffects?.has(node) !== true &&
      staticCommonJsRequireOutcomeOf(node) === null &&
      directMutator(node.expression) === null &&
      (isUntrustedMutator(node.expression) || !callHasAuthenticatedExternalEffect(node)) &&
      !hostNoncallableObjectCallHasNoEffects(node) &&
      !sourceValueSessionOf(checker, flow).directArgumentsCountExcludesCall(node) &&
      callableFrames.callThroughUncallable?.(node) !== true &&
      !callRunsOnlyProgramBodies(node) &&
      !nativeDeferredRegistrationHasNoArgumentEffects(node)
    // TEMPORARY INSTRUMENT -- not for landing. `GEA_DEBUG_GLOBAL_MUTATION=asks`
    // names WHICH of the four disjuncts made a call ask, per call site. The
    // three refusal channels this question has are logged separately and none
    // of them covers `callRunsOnlyProgramBodies` returning false quietly, so a
    // program whose helper stopped being authenticated has no other witness.
    if (asks && process.env['GEA_DEBUG_GLOBAL_MUTATION'] === 'asks')
      debugSite(
        node,
        `asks: directMutator=${directMutator(node.expression) !== null} untrusted=${isUntrustedMutator(node.expression)} ` +
          `externalEffect=${callHasAuthenticatedExternalEffect(node)} uncallable=${callableFrames.callThroughUncallable?.(node) === true} ` +
          `programBodies=${callRunsOnlyProgramBodies(node)}`
      )
    containsGlobalAsked.set(node, asks)
    return asks
  }

  /**
   * The keys an UNAUTHENTICATED CALLEE can put on the intrinsic objects its
   * arguments reach -- narrower than `every`, and why.
   *
   * The stamp below exists because handing a value whose component touches
   * `Array.prototype` to a callee this census cannot name is itself a possible
   * mutation of that prototype. What it stamped was `every`: any key at all.
   * That is the right answer for ONE kind of callee and far too strong for the
   * other, and on a real server program the difference was the whole
   * certificate -- `GEA_NO_WILDCARD=1` cleared both remaining roots and left
   * ZERO named key blocking anything, so every obligation that program failed,
   * failed on this `every` and on nothing else.
   *
   * The argument. Every callee is either a body this compiler compiled or a
   * host native behind a bodiless declaration. A COMPILED body's writes are
   * censused where they are written, not where it is called: a write it makes
   * through a receiver this census can place is already recorded against that
   * object, and a write it makes through a receiver it CANNOT place -- the only
   * kind that could reach an intrinsic unseen -- is already recorded, by key,
   * in `visitWrittenKeys`. So for a compiled callee the argument stamp needs to
   * carry no more than `visitWrittenKeys` holds; `every` was double-counting a
   * write the census had already read, at full strength, against every object
   * the argument could reach. A HOST NATIVE is the case the argument does not
   * cover -- its writes are in no source file -- so it keeps `every` unless its
   * declaration states `@gea-host-inert`, which is the per-declaration contract
   * for exactly this question (`host-effect-contracts.ts`) and is never
   * inferred. A callee this census cannot resolve to a symbol at all may be
   * either, and keeps `every`.
   *
   * Three whole-program facts revoke the argument, and each fails the WHOLE
   * census back to `every` rather than any one call:
   *
   * - `intrinsicReflectionIsIntact()` false. A replaced `Object.keys` /
   *   `getOwnPropertyNames` is all-or-nothing whole-program -- which intrinsic
   *   was replaced does not bound which slot the replacement reaches -- so no
   *   key set this visit read is a bound on anything.
   * - `eval` or `Function` in callee position. Both mint code out of a string,
   *   and that code is in no source file, so `visitWrittenKeys` is not a
   *   superset of what runs.
   * - a reflection mutator (`Object.defineProperty`/`defineProperties`/
   *   `assign`/`setPrototypeOf`, `Reflect.set`/`defineProperty`/
   *   `setPrototypeOf`) whose TARGET this census cannot place. Its keys are
   *   read where they are spelled, but an unplaceable target means the object
   *   they land on is unknown, and the per-object narrowing below would
   *   silently claim otherwise.
   */
  /**
   * A reflection mutator with an unplaceable target was a THIRD whole-program
   * veto on the narrowing, and it was wrong: it double-counted an event the
   * census already models exactly, and on a real server program it alone
   * refused every asking call -- the entire narrowing, on a syntactic
   * property.
   *
   * `Object.defineProperty( t, 'x', … )`, `Reflect.set( t, 'x', v )` and
   * `Object.assign( t, { x } )` are unplaceable-receiver writes with a
   * different spelling, and the mutator branch in `visit` reads them as such:
   * for every intrinsic object the target's component reaches it stamps the
   * key on that object AND calls `noteWritten`, and `taintMutationKeys` files
   * the same keys through `taintSurfaceKey`/`taintGlobalKey` when the target
   * may alias the global. An unknown key -- an open computed key, a spread
   * source, `setPrototypeOf` -- is `everyKey` at `staticMutatorKeys`, which
   * `noteWritten` records as `every` and the narrowed stamp then reads as
   * `every`. So `visitWrittenKeys` is already the one authority for "keys any
   * program body can write through a receiver the census cannot place", and
   * the argument stamp reads it rather than a side-clause that re-asks the
   * same question in a coarser vocabulary. A target reaching no intrinsic
   * object and unable to alias the global records nothing, correctly: that
   * write lands on an ordinary object and can change no intrinsic.
   *
   * The scan survives as an INSTRUMENT only, run when the debug flag is set.
   */
  const unplacedReflectionTargets = (): readonly string[] => {
    const found: string[] = []
    const seen = new Set<string>()
    for (const node of nodes) {
      if (!ts.isCallExpression(node)) continue
      const mutator = directMutator(node.expression)
      if (mutator === null) continue
      const target = node.arguments[0]
      if (!target || publishedRepresentationOf(target) !== null) continue
      const file = node.getSourceFile()
      const at = file.getLineAndCharacterOfPosition(node.getStart(file))
      const row = `${mutator} ${target.getText(file).replace(/\s+/g, ' ').slice(0, 40)} ${file.fileName.split('/').pop()}:${at.line + 1}`
      if (seen.has(row)) continue
      seen.add(row)
      found.push(row)
      if (found.length >= 40) break
    }
    return found
  }
  /**
   * Can an untagged host callable become a VALUE anywhere in this program?
   *
   * Asking the narrowing's host-native question of the CALLEE was the wrong
   * shape and unsound: `declare const external: (value: unknown) => void;
   * export let invoke = (value: unknown) => {}; invoke = external` makes
   * `invoke` a symbol whose every declaration is program text, so a per-symbol
   * test admits it -- while the value it holds is `external`, whose writes are
   * in no source file. `global-this-host-bindings.test.ts`'s live-export case
   * is exactly that program and is the spec. An unknown callee is unknown
   * precisely because the census cannot say which value it holds, so the
   * question cannot be asked of it at all; it is asked of the program.
   *
   * An ambient bodiless callable that only ever appears as the callee of a
   * direct call (`f( x )`, `obj.f( x )`) never becomes a value: no cell can
   * hold it, so no unknown callee can be it. One that appears anywhere else --
   * assigned, passed, returned, stored, exported, `.bind`-ed -- can, and then
   * every unknown callee in the program may be a host native and the stamp
   * stays `every`. A host callable that RETURNS a callable hands one out the
   * same way, so an untagged ambient callable whose return type (or a property
   * one level down) is itself callable counts too. The walk is scoped to the
   * ambient callables this program actually references: an unreferenced
   * declaration hands nothing to anybody.
   */
  interface HostCallableEscape {
    readonly source: ts.Node
    readonly where: string
    readonly name: string
    readonly kind: string
    readonly library: boolean
    /** A library escape that IS one of the spec's own property mutators. */
    readonly mutator: boolean
  }
  const hostCallableEscapes: HostCallableEscape[] = []
  /**
   * Can a CALLABLE VALUE be obtained from this type without the program
   * spelling an ambient callable symbol anywhere?
   *
   * A returned object's METHODS are deliberately not that. Using a method
   * either calls it -- a callee position, which hands out no value -- or names
   * it, and naming it is an occurrence of an ambient callable symbol, which
   * the value-position scan below already catches at the spelling. Counting
   * them made the predicate unconditionally true: `declare function hostFetch(
   * url ): HostResponse` with `interface HostResponse { text(): string }`
   * tripped it, and so does nearly every library function that returns an
   * object.
   *
   * What does count is a callable a program can reach with no such spelling:
   * the return type itself callable, the element type of a returned array or
   * tuple, an index-signature value type, a type argument of a
   * Promise/Map/Set/Iterator-shaped carrier, or a non-method property of
   * function type (`handler: () => void`).
   */
  // A property the checker synthesised (a mapped type, an intersection) has no
  // declaration to read, and "no declaration" must not mean "not a callable
  // this walk has to follow": excluding it would fail OPEN, which is the one
  // direction this predicate may not fail.
  const nonMethodProperty = (property: ts.Symbol): boolean =>
    (property.declarations ?? []).every((declaration) => !ts.isMethodSignature(declaration) && !ts.isMethodDeclaration(declaration))
  const callSignatureIsAmbient = (type: ts.Type): boolean =>
    checker.getSignaturesOfType(type, ts.SignatureKind.Call).some((signature) => {
      const declaration = signature.getDeclaration() as ts.Declaration | undefined
      return declaration === undefined || isAmbientDeclaration(declaration) || declaration.getSourceFile().isDeclarationFile
    })
  const typeYieldsCallable = (type: ts.Type, depth: number, seen: Set<ts.Type>, ambientOnly = false): boolean => {
    if (depth > 3 || seen.has(type)) return false
    seen.add(type)
    // A TYPE PARAMETER is whatever the program handed in, never a host
    // function the host minted: `splice(): T[]` returns the caller's own
    // elements. Reading its constraint instead would count every generic
    // library method that can carry a callable, which is every one of them.
    if ((type.flags & ts.TypeFlags.TypeParameter) !== 0) return false
    // A top type relates to everything and names nothing -- the same reading
    // `familyInstancesEscapeUncached` already gives `any` in the reach proof.
    // `JSON.parse( text ): any` mints no function; a declaration that really
    // hands one back says so in its type.
    if ((type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) !== 0) return false
    if (type.isUnionOrIntersection()) return type.types.some((arm) => typeYieldsCallable(arm, depth, seen, ambientOnly))
    if (ambientOnly ? callSignatureIsAmbient(type) : checker.getSignaturesOfType(type, ts.SignatureKind.Call).length > 0) return true
    for (const index of checker.getIndexInfosOfType(type)) if (typeYieldsCallable(index.type, depth + 1, seen, ambientOnly)) return true
    // Element and carrier payloads are spelled as type arguments -- `T[]`,
    // `Promise< T >`, `Map< K, V >`, `IterableIterator< T >` -- and a tuple's
    // arms are the same list. `getTypeArguments` answers all of them without
    // naming any one carrier, so a host carrier this file has never heard of
    // is read the same way.
    const object = (type.flags & ts.TypeFlags.Object) !== 0 ? (type as ts.ObjectType) : null
    if (object !== null && (object.objectFlags & ts.ObjectFlags.Reference) !== 0)
      for (const argument of checker.getTypeArguments(object as ts.TypeReference))
        if (typeYieldsCallable(argument, depth + 1, seen, ambientOnly)) return true
    for (const property of checker.getPropertiesOfType(type)) {
      if (!nonMethodProperty(property)) continue
      const declaration = property.valueDeclaration ?? property.declarations?.[0]
      if (!declaration) continue
      if (typeYieldsCallable(checker.getTypeOfSymbolAtLocation(property, declaration), depth + 1, seen, ambientOnly)) return true
    }
    return false
  }
  /** An ambient declaration whose value is callable and which states no inert contract. */
  const untaggedAmbientCallableSymbol = (symbol: ts.Symbol | null, at: ts.Node): ts.Symbol | null => {
    const declarations = symbol?.declarations ?? []
    if (!symbol || declarations.length === 0) return null
    if (declarations.some((declaration) => (declaration as ts.NamedDeclaration).name === at)) return null
    // The ARGUMENT STAMP's question is only "which keys can this callee put on
    // the intrinsics its arguments reach", so the narrower contract answers it
    // as completely as the full one. `authenticatedCalleeIdentity` still asks
    // for `@gea-host-inert`, because retention and re-entry matter there.
    // The typed-array-element contract answers it too: a store into a typed
    // array's element storage puts no key on any intrinsic
    // (`host-effect-contracts.ts`).
    if (symbolWritesNoIntrinsicProperty(symbol)) return null
    // A module-scoped `declare const atob: ...` is not a host native of its
    // own: no module binding exists at run time, and its linkage name is the
    // global's (`globalSymbolBehindModuleAmbientConst`). Binding placement
    // resolves that name through the installed host's tables BEFORE the
    // standard-library fallback, and the fallback is gated on the
    // standard-library declaration, so the local declaration reaches either
    // the very host binding the global declaration reaches, or none (an
    // unresolved external, which does not link). So the global's stated
    // contract is exactly the one that covers it. A global stating no
    // contract keeps the refusal: the local is then as unknown as the global.
    //
    // Only when the global SATISFIES the module's declaration -- the one
    // condition under which the declaration is blanked and the name really is
    // the global (`withoutModuleAmbientGlobalRedeclarations`). A module's
    // `declare const external: (value: unknown) => void` is unrelated to
    // lib.dom's `declare var external: External` that merely shares the
    // spelling; borrowing that global's contract made a callable no source
    // file defines look inert.
    const global = globalSymbolBehindModuleAmbientConst(checker, symbol)
    if (global !== null && moduleAmbientGlobalSatisfiesDeclaration(checker, symbol, global) && symbolWritesNoIntrinsicProperty(global))
      return null
    const ambient = declarations.filter((declaration) => isAmbientDeclaration(declaration) || declaration.getSourceFile().isDeclarationFile)
    if (ambient.length === 0 || ambient.length !== declarations.length) return null
    const callable = ambient.some((declaration) => {
      if (ts.isFunctionLike(declaration)) return (declaration as ts.FunctionLikeDeclarationBase).body === undefined
      if (!ts.isVariableDeclaration(declaration) && !ts.isPropertyDeclaration(declaration) && !ts.isPropertySignature(declaration))
        return false
      return checker.getSignaturesOfType(checker.getTypeOfSymbolAtLocation(symbol, declaration), ts.SignatureKind.Call).length > 0
    })
    return callable ? symbol : null
  }
  const ownCallableReadAnswers = new Map<ts.PropertyAccessExpression | ts.ElementAccessExpression, boolean>()
  const sourceOwnCallableReadIsClosed = (read: ts.PropertyAccessExpression | ts.ElementAccessExpression): boolean => {
    if (trustSeed.rejectedCallableProofs.has(read)) return false
    const known = ownCallableReadAnswers.get(read)
    if (known !== undefined) return known
    const proof = invocationLedger.capture(() => {
      const owner = sourceCallableObjectOf(checker, flow, read.expression)
      const key = staticKeyOf(read)
      if (owner === null || key === null || sourceCallableOwnDataWriteOf(checker, flow, owner, key, read) === null) return false
      const values = sourceValueSessionOf(checker, flow).valuesOf(read)
      return (
        values !== null &&
        values.length > 0 &&
        values.every(
          (value) =>
            isRealCallableDeclaration(value) &&
            !value.getSourceFile().isDeclarationFile &&
            (value as ts.FunctionLikeDeclarationBase).body !== undefined &&
            flow.callableBodyIsIndexed(value)
        )
      )
    })
    if (proof.value) invocationRequirements.set(read, proof.requirements)
    ownCallableReadAnswers.set(read, proof.value)
    return proof.value
  }
  const untaggedAmbientCallableSymbolOf = (node: ts.Identifier): ts.Symbol | null => {
    const read = node.parent
    if (ts.isPropertyAccessExpression(read) && read.name === node && sourceOwnCallableReadIsClosed(read)) return null
    const symbol = actualSymbol(checker.getSymbolAtLocation(node))
    const element = constDestructuredElementOf(symbol)
    if (element !== null) return element.name === node ? null : destructuredCallableOf(element)
    return untaggedAmbientCallableSymbol(symbol, node)
  }
  /**
   * `const { initialize } = peer` binds the member once and never again,
   * so every mention of the local IS the member: a bare call of it is a
   * direct call of the ambient callable (stamped as one), and only a mention
   * in a value position hands the callable out. Judged per mention, like a
   * spelled `peer.initialize`, rather than as one escape at the pattern.
   */
  const constDestructuredElementOf = (symbol: ts.Symbol | null): ts.BindingElement | null => {
    const declaration = symbol?.valueDeclaration
    if (!declaration || !ts.isBindingElement(declaration) || !ts.isIdentifier(declaration.name) || declaration.dotDotDotToken) return null
    if (!ts.isObjectBindingPattern(declaration.parent) || !ts.isVariableDeclaration(declaration.parent.parent)) return null
    const list = declaration.parent.parent.parent
    return ts.isVariableDeclarationList(list) && (list.flags & ts.NodeFlags.Const) !== 0 ? declaration : null
  }
  /**
   * `resp[ 'text' ]` names the same member as `resp.text` and resolves to no
   * symbol at the literal, and `const { text } = resp` extracts the member as
   * a VALUE with no member expression at all. Both are spellings the
   * identifier scan cannot see, and both must count, so each resolves the
   * source property by key and fails closed when it cannot.
   */
  /**
   * For a key this walk could not resolve, can the READ yield an ambient
   * callable at all?
   *
   * "Is the receiver declared in ambient text" was the wrong question:
   * `Record< string, HandlerSet >` is an ambient ALIAS over a program value
   * type, so it answered yes for every read of a router's trie nodes and
   * nothing else. The question the position actually asks is what the read
   * can HAND BACK -- the index-signature value types, or, when the type
   * declares none, its properties -- and only an ambient callable there is a
   * host function. `Record< string, ProgramType >` answers no.
   */
  const unresolvedKeyYieldsAmbientCallable = (receiver: ts.Type): boolean => {
    const indexes = checker.getIndexInfosOfType(receiver)
    if (indexes.length > 0) return indexes.some((index) => typeYieldsCallable(index.type, 1, new Set(), true))
    return checker.getPropertiesOfType(receiver).some((property) => {
      const declaration = property.valueDeclaration ?? property.declarations?.[0]
      return declaration !== undefined && typeYieldsCallable(checker.getTypeOfSymbolAtLocation(property, declaration), 1, new Set(), true)
    })
  }
  const literalElementAccessCallableOf = (node: ts.StringLiteralLike): ts.Symbol | null => {
    const access = node.parent
    if (!ts.isElementAccessExpression(access) || access.argumentExpression !== node) return null
    if (onlyProbesCallable(access)) return null
    if (sourceOwnCallableReadIsClosed(access)) return null
    const outer = access.parent
    if ((ts.isCallExpression(outer) || ts.isNewExpression(outer)) && outer.expression === access) return null
    const receiver = checker.getTypeAtLocation(access.expression)
    const property = receiver.getProperty(node.text)
    if (!property) return unresolvedKeyYieldsAmbientCallable(receiver) ? (receiver.getSymbol() ?? null) : null
    return untaggedAmbientCallableSymbol(actualSymbol(property), node)
  }
  const destructuredCallableOf = (element: ts.BindingElement): ts.Symbol | null => {
    const pattern = element.parent
    if (!ts.isObjectBindingPattern(pattern)) return null
    const owner = pattern.parent
    const source = ts.isVariableDeclaration(owner) ? owner.initializer : undefined
    if (!source) return null
    // The receiver rule `unknownCalleeStampIsNarrowed` applies to a spelled
    // `source.member`: a member taken off a value whose provenance is only
    // program allocations is a program value, whatever the declarations say.
    // `const { initialize } = optional`, where `optional` only ever holds the
    // program's own `{ kModuleError }` stub for a types-only peer package.
    // A source the alias graph never modelled proves nothing either way.
    const receiver = componentByExpression.has(unwrapErasedExpression(source)) ? aliasFacts(source) : null
    if (receiver && !receiver.opaque && !receiver.global && !receiver.represented && receiver.prototypes.size === 0) return null
    const name = element.propertyName ?? element.name
    if (!ts.isIdentifier(name) && !ts.isStringLiteralLike(name)) return null
    const property = checker.getTypeAtLocation(source).getProperty(name.text)
    // A destructured member is always extracted as a value; there is no
    // callee position to exempt.
    const sourceType = checker.getTypeAtLocation(source)
    if (!property) return unresolvedKeyYieldsAmbientCallable(sourceType) ? (sourceType.getSymbol() ?? null) : null
    return untaggedAmbientCallableSymbol(actualSymbol(property), name)
  }
  /**
   * Positions where naming an ambient callable hands out no value.
   *
   * The RECEIVER of a member access (`Symbol.iterator`, `Number.isInteger(
   * ... )`, `Object.keys( x )`, `new X.Y( ... )`) is an object to look a
   * member up on; the constructor itself flows nowhere. If the member is
   * itself read as a value, that is the MEMBER's own occurrence and the scan
   * sees it there. The right operand of `instanceof` and a heritage clause
   * (`class A extends Error`) use a constructor as a brand or a base, never as
   * a value handed to code that could call it against a program object --
   * `extends` runs it through `super( ... )`, which is a direct callee.
   *
   * Measured: without these three, a real server program reported over a
   * hundred escapes, every one of them a `Symbol.iterator` / `Number.isInteger` / `Array.isArray` /
   * `Object.keys` receiver or an `x instanceof Error`, and not one of them a
   * callable escaping as a value.
   */
  // `hostFn.bind( o )` / `.call( o )` / `.apply( o )` FORWARD their receiver,
  // so the receiver is a value the call hands on -- the one member access
  // whose object does escape. `Reflect.apply`/`construct` do the same to their
  // first ARGUMENT, which is already an argument position and needs no
  // exemption removed. By the same argument `bind` is not `ReturnsCallable`:
  // the function it returns has its receiver's body, not one the library
  // minted, and the receiver is counted here instead.
  const FORWARDING_MEMBERS: ReadonlySet<string> = new Set(['bind', 'call', 'apply'])
  const onlyProbesCallable = (expression: ts.Expression): boolean => {
    let current = outermostErasureOf(expression)
    let parent = current.parent
    while (
      ts.isBinaryExpression(parent) &&
      (parent.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken ||
        parent.operatorToken.kind === ts.SyntaxKind.BarBarToken ||
        parent.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken)
    ) {
      current = outermostErasureOf(parent)
      parent = current.parent
    }
    return (
      (ts.isTypeOfExpression(parent) && parent.expression === current) ||
      (ts.isPrefixUnaryExpression(parent) && parent.operator === ts.SyntaxKind.ExclamationToken) ||
      ((ts.isIfStatement(parent) || ts.isWhileStatement(parent) || ts.isDoStatement(parent)) && parent.expression === current) ||
      ((ts.isForStatement(parent) || ts.isConditionalExpression(parent)) && parent.condition === current)
    )
  }
  const isNonValuePosition = (node: ts.Identifier): boolean => {
    const parent = node.parent
    if (onlyProbesCallable(ts.isPropertyAccessExpression(parent) && parent.name === node ? parent : node)) return true
    if (ts.isPropertyAccessExpression(parent) && parent.expression === node && FORWARDING_MEMBERS.has(parent.name.text)) return false
    if ((ts.isPropertyAccessExpression(parent) || ts.isElementAccessExpression(parent)) && parent.expression === node) return true
    if (ts.isBinaryExpression(parent) && parent.operatorToken.kind === ts.SyntaxKind.InstanceOfKeyword && parent.right === node) return true
    if (ts.isExpressionWithTypeArguments(parent) && ts.isHeritageClause(parent.parent)) return true
    // `import { CGRectMake } from '...'` and `export { CGRectMake }` bind a
    // name; they read nothing. Every mention of the bound name is a node of
    // its own, judged where it is written.
    if (ts.isImportSpecifier(parent) || ts.isImportClause(parent) || ts.isNamespaceImport(parent) || ts.isExportSpecifier(parent))
      return true
    // `encrypted.sort = sort`: a plain store to (or `delete` of) a member
    // never performs [[Get]] on it, so the library callable that member names
    // on the receiver's type is not read, let alone handed out. A compound or
    // logical assignment reads first, and stays a value position.
    if (ts.isPropertyAccessExpression(parent) && parent.name === node) {
      const outer = parent.parent
      if (ts.isBinaryExpression(outer) && outer.left === parent && outer.operatorToken.kind === ts.SyntaxKind.EqualsToken) return true
      if (ts.isDeleteExpression(outer) && outer.expression === parent) return true
    }
    return false
  }
  /**
   * An ambient declaration whose VALUE is program code.
   *
   * A host's global script may spell the timers as `const setTimeout: typeof
   * import( './timers.js' ).setTimeout` -- an ambient declaration over a
   * PROGRAM function that has a body in a source file. Reading the declaration
   * alone calls that a host native and stamps `every` on every intrinsic its
   * arguments reach; reading what the type resolves to sees the body, and a
   * body is censused like any other code. The signature's own declaration is
   * the fact, so a `declare const` over a compiled function is admitted while
   * an ambient interface method with no implementation anywhere -- `Buffer`'s
   * `toString`/`subarray`, whose implementation is the native carrier -- is
   * not, and keeps needing a stated contract.
   */
  const ambientCallableIsProgramSupplied = (symbol: ts.Symbol, seen: ReadonlySet<ts.Symbol> = new Set()): boolean => {
    const declaration = symbol.declarations?.[0]
    if (!declaration) return false
    const inherited = classChainMemberOfMergedSignature(symbol)
    if (inherited !== undefined)
      return inherited !== null && !seen.has(inherited) && ambientCallableIsProgramSupplied(inherited, new Set([...seen, symbol]))
    const signatures = checker.getSignaturesOfType(checker.getTypeOfSymbolAtLocation(symbol, declaration), ts.SignatureKind.Call)
    return (
      signatures.length > 0 &&
      signatures.every((signature) => {
        const supplied = signature.getDeclaration() as ts.SignatureDeclaration | undefined
        return (
          supplied !== undefined &&
          !supplied.getSourceFile().isDeclarationFile &&
          (supplied as ts.FunctionLikeDeclarationBase).body !== undefined
        )
      })
    )
  }
  /**
   * A library's `export declare interface TypedEventEmitter<E> extends
   * EventEmitter { listeners(...): E[K][] }` merged into `export class
   * TypedEventEmitter<E> extends EventEmitter {}`. A method signature on an
   * interface puts no value anywhere: at run time `emitter.listeners` is
   * whatever the class's prototype chain holds -- the class's own member of
   * that name, else its base class's. So the signature is answered for by
   * that member, and a base whose method has a body in this program is
   * program code like any other.
   *
   * `undefined`: not such a signature, answer for the symbol itself. `null`:
   * it is one, and nothing on the chain names the member -- it is supplied
   * some other way, so it is not program code.
   */
  const classChainMemberOfMergedSignature = (symbol: ts.Symbol): ts.Symbol | null | undefined => {
    const declarations = symbol.declarations ?? []
    if (declarations.length === 0 || !declarations.every((node) => ts.isMethodSignature(node) && ts.isInterfaceDeclaration(node.parent)))
      return undefined
    const owners = new Set(declarations.map((node) => checker.getSymbolAtLocation((node.parent as ts.InterfaceDeclaration).name)))
    const [owner] = owners
    if (owners.size !== 1 || !owner) return undefined
    const classDeclarations = (owner.declarations ?? []).filter(ts.isClassDeclaration)
    const classDeclaration = classDeclarations[0]
    if (classDeclarations.length !== 1 || !classDeclaration || classDeclaration.getSourceFile().isDeclarationFile) return undefined
    const name = symbol.getName()
    const own = classDeclaration.members.find(
      (member) => member.name !== undefined && ts.isIdentifier(member.name) && member.name.text === name
    )
    if (own) return own.name ? (actualSymbol(checker.getSymbolAtLocation(own.name)) ?? null) : null
    const base = classDeclaration.heritageClauses?.find((clause) => clause.token === ts.SyntaxKind.ExtendsKeyword)?.types[0]
    if (!base) return null
    return actualSymbol(checker.getTypeAtLocation(base).getProperty(name)) ?? null
  }
  const forwardingLibraryMember = (node: ts.Identifier, symbol: ts.Symbol): boolean =>
    FORWARDING_MEMBERS.has(node.text) && hasStandardLibraryDeclaration(symbol)
  const returnHandsBackCallable = (declaration: ts.Declaration): boolean => {
    if (!ts.isFunctionLike(declaration)) return false
    const annotation = (declaration as ts.SignatureDeclaration).type
    return annotation !== undefined && typeYieldsCallable(checker.getTypeFromTypeNode(annotation), 1, new Set())
  }
  const isDirectCallee = (node: ts.Identifier): boolean => {
    const parent = node.parent
    if ((ts.isCallExpression(parent) || ts.isNewExpression(parent)) && parent.expression === node) return true
    if (ts.isPropertyAccessExpression(parent) && parent.name === node) {
      const outer = parent.parent
      return (ts.isCallExpression(outer) || ts.isNewExpression(outer)) && outer.expression === parent
    }
    return false
  }
  /**
   * `kind` decides the mutator classification, not just the row's label: the
   * denylist answers "this library callable escaped as a VALUE and can install
   * a key", and a `ReturnsCallable` row is not a value position at all -- it is
   * recorded at a DIRECT CALLEE, whose receiver and result are program code.
   * `programFn.bind( this )` was classified `lib-mutator` and flipped a
   * whole program's verdict on that category error.
   */
  const noteHostCallableEscape = (node: ts.Node, symbol: ts.Symbol, kind: string): void => {
    const file = node.getSourceFile()
    const at = file.getLineAndCharacterOfPosition(node.getStart(file))
    hostCallableEscapes.push({
      source: node,
      where: `${displayPath(file.fileName)}:${at.line + 1}`,
      name: symbol.getName(),
      kind,
      library: (symbol.declarations ?? []).some((declaration) => isStandardLibraryDeclaration(declaration)),
      mutator: kind !== 'ReturnsCallable' && symbolIsStandardLibraryMutator(symbol)
    })
  }
  /**
   * ⛔ UNSOUND MEASUREMENT ARM (`GEA_HOST_ESCAPE_IGNORE_LIB=1`): drops
   * standard-library declarations from the predicate, to price in ONE run what
   * the library half of the offender list is holding open. Whether a
   * spec-defined library callable passed as a value (`.map( String )`) can
   * write a key is a decision to be MADE, not inferred, and it is not made
   * here. Never set it for a kept build.
   */
  const ignoresLibraryEscapes = process.env['GEA_HOST_ESCAPE_IGNORE_LIB'] === '1'
  const retainedLibraryCallableAnswers = new Map<
    ts.Expression,
    { readonly closed: boolean; readonly requirements: readonly IntrinsicProtocolRequirement[] }
  >()
  const retainedLibraryCallablePending = new Set<ts.Expression>()
  const retainLibrarySourceProtocol = (root: ts.Expression): boolean => {
    const method = standardPrototypeMethodSourceOf(checker, root, isStandardLibraryDeclaration)
    if (method !== null) return invocationLedger.requirePrototypeKeys(method.intrinsic, { names: [method.key] }, root)
    if (ts.isCallExpression(root)) {
      const bound = boundCallableTarget(root)
      return (
        bound !== null &&
        root.arguments.length === 1 &&
        !root.arguments.some(ts.isSpreadElement) &&
        retainLibrarySourceProtocol(unwrapErasedExpression(bound.target)) &&
        retainLibrarySourceProtocol(unwrapErasedExpression(bound.receiver)) &&
        invocationLedger.requirePrototypeKeys('Function', { names: ['bind'] }, root)
      )
    }
    if (!ts.isPropertyAccessExpression(root)) return false
    const owner = intrinsicConstructorSeedOf(root.expression)
    const symbol = memberSymbolOf(root)
    const intrinsic = owner?.getName()
    if (intrinsic !== 'Object' && intrinsic !== 'Reflect' && intrinsic !== 'JSON') return false
    return (
      owner !== null &&
      symbol !== null &&
      isStandardLibrarySymbol(symbol) &&
      authenticatedCalleeIdentity(root) &&
      invocationLedger.requireMember(intrinsic, root.name.text, root)
    )
  }
  const retainedLibraryCallableIsClosed = (expression: ts.Expression): boolean => {
    const root = unwrapErasedExpression(expression)
    if (trustSeed.rejectedCallableProofs.has(root) || retainedLibraryCallablePending.has(root)) return false
    const previous = retainedLibraryCallableAnswers.get(root)
    if (previous !== undefined) {
      if (previous.closed) invocationLedger.include(previous.requirements)
      return previous.closed
    }
    retainedLibraryCallablePending.add(root)
    let closed = false
    let requirements: readonly IntrinsicProtocolRequirement[] = []
    try {
      const proof = invocationLedger.capture(() => {
        if (!retainLibrarySourceProtocol(root)) return false
        const terminal = (reference: ts.Expression): boolean | null => {
          const current = outermostErasureOf(reference) as ts.Expression
          const value = unwrapErasedExpression(current)
          const parent = current.parent
          if (ts.isVariableDeclaration(parent) && parent.initializer === current) {
            const values = sourceBindingValuesOf(checker, flow, parent)
            return values?.length === 1 && values[0] === parent.initializer ? null : false
          }
          if (ts.isCallExpression(parent) && parent.expression === current)
            return flow.calls.some((site) => site.call === parent) && authenticatedCalleeIdentity(current)
          // This family is an actual retained Function. A primitive assertion
          // or checker Never cannot turn its opaque publication into an inert
          // use before the shared receiver walk sees that transport edge.
          if (!insideTypeContext(current) && primitiveResult(checker.getTypeAtLocation(current))) return false
          const factory =
            (ts.isPropertyAccessExpression(parent) || ts.isElementAccessExpression(parent)) && parent.expression === current
              ? parent.parent
              : parent
          if (!ts.isCallExpression(factory)) return null
          const bound = boundCallableTarget(factory)
          if (
            bound === null ||
            factory.arguments.length !== 1 ||
            factory.arguments.some(ts.isSpreadElement) ||
            (unwrapErasedExpression(bound.target) !== value && unwrapErasedExpression(bound.receiver) !== value)
          )
            return null
          if (
            !authenticatedCalleeIdentity(bound.target) ||
            !receiverHasPublishedRepresentation(bound.receiver) ||
            !invocationLedger.requirePrototypeKeys('Function', { names: ['bind'] }, factory)
          )
            return false
          return retainedLibraryCallableIsClosed(factory)
        }
        return hasClosedValueUses(checker, flow, [root], terminal, publishedTypeAt, (owner) => argumentsUsesByOwner.get(owner))
      })
      closed = proof.value
      if (closed) {
        requirements = proof.requirements
        retainRequirements(root, proof.requirements)
        invocationLedger.include(proof.requirements)
      }
      return closed
    } finally {
      retainedLibraryCallablePending.delete(root)
      retainedLibraryCallableAnswers.set(root, { closed, requirements })
    }
  }
  const retainedSidecarValueIsClosed = (root: ts.PropertyAccessExpression): boolean => {
    if (ts.isPropertyAccessChain(root) || trustSeed.rejectedCallableProofs.has(root)) return false
    const owner = intrinsicConstructorSeedOf(root.expression)
    const protocol = checker.getTypeAtLocation(root.expression).getSymbol()?.getName()
    const intrinsic = owner?.getName()
    if (!intrinsic || !isStandardGlobalBindingName(intrinsic) || !protocol || !hostSidecarMembers.has(`${protocol}.${root.name.text}`))
      return false
    const saved = outermostErasureOf(root)
    const binding = saved.parent
    if (!ts.isVariableDeclaration(binding) || binding.initializer !== saved || !ts.isIdentifier(binding.name)) return false
    // The target publishes this property as an own data table. A value saved
    // and restored to that exact table can stay private even if its declared
    // type is callable. Use the source publication walk to reject other uses.
    const proof = invocationLedger.capture(() => {
      if (!invocationLedger.requireStandardGlobalBinding(intrinsic, root.expression)) return false
      return hasClosedValueUses(
        checker,
        flow,
        [root],
        (reference) => {
          const value = outermostErasureOf(reference)
          const assignment = value.parent
          if (value === saved || value === binding.name) return value === saved ? null : true
          if (
            ts.isIdentifier(reference) &&
            flow.targetOf(reference)?.declaration === binding &&
            sequencedBindingOverwriteBefore(flow, reference, binding)
          )
            return true
          if (onlyProbesCallable(reference)) return true
          if (!ts.isBinaryExpression(assignment) || assignment.operatorToken.kind !== ts.SyntaxKind.EqualsToken) return false
          if (assignment.left === value && ts.isIdentifier(value)) return null
          if (assignment.right !== value) return false
          const target = unwrapErasedExpression(assignment.left)
          if (!ts.isPropertyAccessExpression(target) || ts.isPropertyAccessChain(target)) return false
          if (target.name.text !== root.name.text || intrinsicConstructorSeedOf(target.expression) !== owner) return false
          return expressionResultIsDiscarded(assignment) && invocationLedger.requireStandardGlobalBinding(intrinsic, target.expression)
        },
        publishedTypeAt,
        (declaration) => argumentsUsesByOwner.get(declaration)
      )
    })
    if (proof.value) {
      retainRequirements(root, proof.requirements)
      invocationLedger.include(proof.requirements)
    }
    return proof.value
  }
  const retainedCallableEscapeIsClosed = (escape: HostCallableEscape): boolean => {
    if (
      !escape.library &&
      ts.isIdentifier(escape.source) &&
      ts.isPropertyAccessExpression(escape.source.parent) &&
      escape.source.parent.name === escape.source &&
      retainedSidecarValueIsClosed(escape.source.parent)
    )
      return true
    if (!escape.library || !escape.mutator || escape.kind === 'ReturnsCallable') return false
    const node = escape.source
    if (ts.isIdentifier(node)) {
      const parent = node.parent
      return retainedLibraryCallableIsClosed(ts.isPropertyAccessExpression(parent) && parent.name === node ? parent : node)
    }
    return ts.isStringLiteralLike(node) && ts.isElementAccessExpression(node.parent) ? retainedLibraryCallableIsClosed(node.parent) : false
  }
  let hostCallableEscapeAnswer: boolean | null = null
  const untaggedHostCallableEscapesAsValue = (): boolean => {
    if (hostCallableEscapeAnswer !== null) return hostCallableEscapeAnswer
    hostCallableEscapeAnswer = true
    const returnsCallable = new Set<ts.Declaration>()
    for (const node of nodes) {
      if (ts.isStringLiteralLike(node) && !insideTypeContext(node)) {
        const keyed = literalElementAccessCallableOf(node)
        if (keyed) noteHostCallableEscape(node, keyed, 'ElementAccess')
        continue
      }
      if (ts.isBindingElement(node)) {
        // A const local's mentions are judged one by one below.
        if (constDestructuredElementOf(actualSymbol(checker.getSymbolAtLocation(node.name))) === node) continue
        const destructured = destructuredCallableOf(node)
        if (destructured) noteHostCallableEscape(node, destructured, 'Destructured')
        continue
      }
      if (!ts.isIdentifier(node) || insideTypeContext(node)) continue
      const symbol = untaggedAmbientCallableSymbolOf(node)
      if (!symbol || ambientCallableIsProgramSupplied(symbol)) continue
      if (!isDirectCallee(node)) {
        if (!isNonValuePosition(node)) noteHostCallableEscape(node, symbol, ts.SyntaxKind[node.parent.kind])
        continue
      }
      // A referenced host callable that can HAND BACK a callable is counted
      // once, at the declaration, not once per call site.
      // The DECLARED return type, read off the declaration's own type node --
      // not the instantiated one at the use site. `handlers.splice( ... )`
      // resolves to a symbol whose type is already `Handler[]`, so asking the
      // use site made `splice(): T[]` look like a library function that hands
      // back whatever `Handler` is; asking the declaration sees `T[]` and the
      // type-parameter rule above answers it.
      // NEVER for `bind`/`call`/`apply`: the function they hand back has their
      // RECEIVER's body, not one the library minted, and rule B already counts
      // that receiver as a value. `CallableFunction.bind`'s later overloads
      // return `( ...args: A ) => R` -- a concrete function type built from
      // type parameters, which no type-parameter or top-type rule can retire
      // -- so `.some( ... )` matched an overload the printed `lib.es5.d.ts:357`
      // row did not even name, and `bind` alone refused every call in a
      // program that binds its handlers.
      if (forwardingLibraryMember(node, symbol)) continue
      const callee = ts.isPropertyAccessExpression(node.parent) && node.parent.name === node ? node.parent : node
      const invocation = callee.parent
      const selected =
        ts.isCallExpression(invocation) || ts.isNewExpression(invocation)
          ? checker.getResolvedSignature(invocation)?.getDeclaration()
          : undefined
      const declarations = symbol.declarations ?? []
      // The declaration of the overload called is enough. Another overload's
      // callable return does not escape through this invocation.
      for (const declaration of selected && declarations.includes(selected) ? [selected] : declarations) {
        if (returnsCallable.has(declaration)) continue
        returnsCallable.add(declaration)
        if (returnHandsBackCallable(declaration)) noteHostCallableEscape(declaration, symbol, 'ReturnsCallable')
      }
    }
    // A STANDARD-LIBRARY callable escaping as a value is inert for this stamp
    // unless it is one of the built-ins ECMA-262 specifies to write a property
    // (`symbolIsStandardLibraryMutator`, beside the host contract it is
    // deliberately NOT a case of). `.filter( Boolean )`, `const decoder =
    // decodeURIComponent`, `emitter.on( 'x', console.error )` hand out
    // spec-defined functions whose most dangerous power is running program
    // code -- censused where that code is written -- not installing a key.
    const counted = hostCallableEscapes.filter(
      (escape) =>
        (!escape.library || escape.mutator) && !(ignoresLibraryEscapes && escape.library) && !retainedCallableEscapeIsClosed(escape)
    )
    hostCallableEscapeAnswer = counted.length > 0
    return hostCallableEscapeAnswer
  }
  /**
   * Which clause refused the narrowing, counted per call. `objects=0` with no
   * per-clause row is unreadable: three whole-program facts and one per-call
   * one can each veto, and on a real server program the first landing of
   * this gate admitted ZERO calls with no way to say which of the four did it.
   */
  const argumentStampRefusals = new Map<string, number>()
  const hostNativeCallees = new Map<string, number>()
  const everyStampOrigins = new Map<DeclarationId, Set<string>>()
  const opaqueArgumentEffectSites = new Set<ts.CallExpression>()
  const opaqueArgumentSurfaceSites = new Set<ts.CallExpression>()
  const narrowedArgumentWildcardSites = new Set<ts.CallExpression>()
  const watchedPassiveEffects = process.env['GEA_DEBUG_PASSIVE_PROTOTYPE_EFFECTS']?.split(',')
  const tracePassiveEffect = watchedPassiveEffects
    ? (call: ts.CallExpression, reason: string, evidence?: HostMutationTaint): void => {
        const callee = unwrapErasedExpression(call.expression)
        if (!ts.isPropertyAccessExpression(callee) || !watchedPassiveEffects.includes(callee.name.text)) return
        debugSite(call, `[PROTOTYPE-ENTRY-EFFECT] ${reason}`)
        if (!evidence) return
        const prototype = objectPrototypeId()
        for (const [source, sites] of [
          ['surface', evidence.surfaceWildcardSites],
          ['Object.prototype', prototype === null ? undefined : evidence.objectWildcardSitesOf(prototype)]
        ] as const) {
          if (sites === null) debugSite(call, `[PROTOTYPE-ENTRY-EFFECT] remaining ${source} wildcard has no source site`)
          else if (sites) {
            debugSite(call, `[PROTOTYPE-ENTRY-EFFECT] remaining ${source} wildcard covers ${sites.size} sites`)
            if (sites.has(call)) debugSite(call, `[PROTOTYPE-ENTRY-EFFECT] retained ${source} wildcard at the nominated call`)
          }
        }
      }
    : undefined
  const stampRefusal = (reason: string): false => {
    argumentStampRefusals.set(reason, (argumentStampRefusals.get(reason) ?? 0) + 1)
    return false
  }
  // A declare field in an implemented class emits no host binding. For a
  // direct this read, check the concrete data slot and its installed bodies.
  // This is only an argument-write bound, after the host escape check below.
  const sourceInstalledCallback = (callee: ts.Expression, symbol: ts.Symbol): boolean => {
    if (!ts.isPropertyAccessExpression(callee) || callee.expression.kind !== ts.SyntaxKind.ThisKeyword) return false
    if (!sourceClassThisIsRepresented(callee.expression) || symbol.declarations?.length !== 1) return false
    const field = symbol.declarations[0]
    if (!field || !ts.isPropertyDeclaration(field) || !ts.isClassLike(field.parent) || isAmbientDeclaration(field.parent)) return false
    if (field.parent.heritageClauses?.some((clause) => clause.token === ts.SyntaxKind.ExtendsKeyword)) return false
    const key = staticKeyOf(callee)
    if (key === null || flow.accessorNames.has(key) || hostAccessorNames.has(key)) return false
    if (ts.findAncestor(callee, ts.isClassLike) !== field.parent || field.initializer) return false
    if ((ts.getCombinedModifierFlags(field) & ts.ModifierFlags.Static) !== 0) return false
    const returns = sourceConstructorReturnValuesOf(checker, flow, field.parent)
    if (!returns || returns.some((result) => unwrapErasedExpression(result).kind !== ts.SyntaxKind.ThisKeyword)) return false
    const writes = flow.writesToDeclaration(field).filter((write) => write.slot === 'whole')
    return (
      writes.length > 0 &&
      writes.every((write) => {
        const value = write.value && unwrapErasedExpression(write.value)
        return value !== null && (ts.isArrowFunction(value) || ts.isFunctionExpression(value)) && flow.callableBodyIsIndexed(value)
      })
    )
  }
  const unknownCalleeStampIsNarrowed = (call: ts.CallExpression): boolean => {
    if (!intrinsicReflectionIsIntact()) return stampRefusal('intrinsic-reflection-broken')
    if (dynamicCodeCalleeExists()) return stampRefusal('eval-or-function-callee')
    if (untaggedHostCallableEscapesAsValue()) return stampRefusal('host-callable-escapes-as-value')
    // A method read off a receiver that is no host object cannot BE an
    // untagged host native. The escape check above already proved no such
    // native is ever held as a value, so the only way to reach one is to read
    // it off a host object -- and every host object enters this graph opaque
    // (a bodiless call or construction, a declaration-file value, a class
    // chain that is not source-owned). A receiver whose provenance is only
    // program allocations reads program values or library members. A
    // `peer.instance( ... )` call is typed by a types-only peer package's
    // declarations, but the value is the program's loader's: the absent
    // package's `require` throws, and the `catch` hands back a program proxy.
    // Represented and intrinsic receivers keep the declaration's answer.
    const calleeRead = unwrapErasedExpression(call.expression)
    if (ts.isPropertyAccessExpression(calleeRead) || ts.isElementAccessExpression(calleeRead)) {
      const receiver = aliasFacts(calleeRead.expression)
      if (!receiver.opaque && !receiver.global && !receiver.represented && receiver.prototypes.size === 0) return true
      if (process.env['GEA_DEBUG_GLOBAL_MUTATION'])
        debugSite(
          call,
          `callee receiver may be a host object: opaque=${receiver.opaque} global=${receiver.global} ` +
            `represented=${receiver.represented} intrinsics=${receiver.prototypes.size}`
        )
    }
    // Kept only as a fast path over the whole-program predicate: a callee
    // spelled as an untagged ambient bodiless declaration is a host native
    // outright, with no cell in between. It must not be the gate -- see
    // `untaggedHostCallableEscapesAsValue` for the program that proves why.
    const callee = unwrapErasedExpression(call.expression)
    const named = ts.isPropertyAccessExpression(callee) ? callee.name : callee
    if (!ts.isIdentifier(named)) return true
    const symbol = untaggedAmbientCallableSymbolOf(named)
    if (symbol === null) return true
    // Classified by the RESOLVED SIGNATURE's declaration, not by the symbol.
    // A host overload merged onto a library symbol -- `declare global {
    // function fetch( url: string, init: HostInit ): HostResponse }` on top of
    // lib.dom's `fetch` -- gives one symbol both kinds of declaration, and
    // `fetch( url, { retries: 1 } )` resolves to the HOST one. Asking the
    // symbol called that call library and narrowed its stamp, which is the
    // merged-overload case `global-this-host-bindings.test.ts` is the spec
    // for. An unresolvable callee keeps `every`: no declaration named, nothing
    // bounding what runs.
    const resolved = checker.getResolvedSignature(call)?.declaration
    const library = resolved !== undefined && resolved.getSourceFile().hasNoDefaultLib
    const supplied = ambientCallableIsProgramSupplied(symbol) || sourceInstalledCallback(callee, symbol)
    const row = `${supplied ? 'program-supplied' : library ? 'lib' : resolved === undefined ? 'unresolved' : 'host'} ${symbol.getName()}`
    hostNativeCallees.set(row, (hostNativeCallees.get(row) ?? 0) + 1)
    // A direct call of a STANDARD-LIBRARY declaration is not a reason to stamp
    // `every`, by decision D's argument applied to the callee position. The
    // library is one fixed, versioned text: outside
    // `symbolIsStandardLibraryMutator` none of it installs a program-visible
    // key on what it is handed -- the most it does is RUN program code, which
    // is censused where that code is written -- and for the mutators that DO,
    // `visit`'s own mutator branch is the one authority, filing their keys (or
    // `every`, for an open key or an unreadable source) into
    // `visitWrittenKeys`, which is exactly what the narrowed stamp then reads.
    // So nothing is lost by narrowing here, and most of a server program's
    // asking calls stop stamping `every` on every intrinsic their arguments reach.
    //
    // An untagged HOST native keeps `every`: its writes are in no source file,
    // so `visitWrittenKeys` bounds nothing about it. That is the whole of the
    // per-declaration contract's job.
    if (library || supplied) return true
    // The site, not only the per-name count: `require` alone is ten calls of
    // two different kinds (static module records and dynamic loads), and
    // only the site says which one is still refusing.
    if (process.env['GEA_DEBUG_GLOBAL_MUTATION']) debugSite(call, `refused callee-is-host-native ${row}`)
    return stampRefusal('callee-is-host-native')
  }
  /**
   * Objects an unauthenticated call reached with a narrowed stamp, held until
   * the visit is over. `visitWrittenKeys` is filled BY that visit, so reading
   * it at the call would stamp only the keys written before this statement --
   * a source-order dependence with no meaning. The flush is beside the visit
   * loop that ends it.
   */
  const narrowedArgumentStamps = new Map<DeclarationId, Set<ts.CallExpression>>()
  const flushNarrowedArgumentStamps = (): void => {
    // A write to a fixed namespace operates on that binding even when the
    // enclosing body is invoked indirectly. Only a possible binding change
    // can redirect the write to an object supplied by the caller.
    for (const [declaration, writes] of fixedNamespaceWrites) {
      if (!tainted.reboundBindings.has(declaration) && !keySetTouches(tainted.surfaceKeys, { names: [writes.name] })) continue
      for (const name of writes.keys) argumentWrittenKeys.taintSurface(namedKey(name))
    }
    const written = argumentWrittenKeys.surfaceKeys
    if (tracePassiveEffect) {
      const description = written.every
        ? 'flushes a located argument wildcard'
        : `flushes finite argument keys names=${[...written.names].join(',') || '-'} numeric=${written.numeric}`
      const traced = new Set<ts.CallExpression>()
      for (const calls of narrowedArgumentStamps.values()) {
        for (const call of calls) {
          if (traced.has(call)) continue
          traced.add(call)
          tracePassiveEffect(call, description)
        }
      }
    }
    for (const [declaration, calls] of narrowedArgumentStamps) {
      if (written.every) {
        for (const call of calls) {
          tainted.taintArgumentWildcard(declaration, call)
          narrowedArgumentWildcardSites.add(call)
        }
        continue
      }
      // These effects reach the prototype through the argument of this call.
      // Narrowing the key set does not lose that earliest observation site.
      for (const name of written.names) {
        const key = namedKey(name)
        for (const call of calls) tainted.taintObject(declaration, key, call)
      }
      if (written.numeric) tainted.taintObject(declaration, numericKeys)
    }
    // Printed AFTER the stamping, so `objects` is what was actually written
    // and not what was queued. `every` means the narrowing bought nothing and
    // the census is about to re-run distrusting everything; an EMPTY name set
    // is the only state in which a `whole`-prototype obligation survives this
    // loop at all, so it is the number that says whether the gate is the thing
    // left to fix.
    if (process.env['GEA_DEBUG_GLOBAL_MUTATION']) {
      process.stderr.write(
        `[ARGUMENT-STAMP] objects=${narrowedArgumentStamps.size} every=${written.every} numeric=${written.numeric} ` +
          `names=${[...written.names].slice(0, 40).join(',')}\n`
      )
      process.stderr.write(
        `[ARGUMENT-STAMP] refused ${[...argumentStampRefusals].map(([reason, count]) => `${reason}:${count}`).join(' ') || '-'}\n`
      )
      const shown = new Set<string>()
      for (const escape of hostCallableEscapes) {
        const row = `${escape.mutator ? 'lib-mutator' : escape.library ? 'lib' : 'host'} ${escape.name} ${escape.kind} ${escape.where}`
        if (shown.has(row)) continue
        shown.add(row)
        if (shown.size > 60) break
        process.stderr.write(`[HOST-CALLABLE-ESCAPE] ${row}\n`)
      }
      process.stderr.write(
        `[HOST-CALLABLE-ESCAPE] verdict=${hostCallableEscapeAnswer} total=${hostCallableEscapes.length} ` +
          `lib=${hostCallableEscapes.filter((escape) => escape.library && !escape.mutator).length} ` +
          `lib-mutator=${hostCallableEscapes.filter((escape) => escape.mutator).length} ` +
          `host=${hostCallableEscapes.filter((escape) => !escape.library).length}\n`
      )
      for (const [declaration, callees] of everyStampOrigins)
        process.stderr.write(`[EVERY-STAMP] ${declaration} <- ${[...callees].slice(0, 12).join(' | ')}\n`)
      for (const [row, count] of [...hostNativeCallees].sort((left, right) => right[1] - left[1]).slice(0, 40))
        process.stderr.write(`[HOST-NATIVE-CALLEE] ${row} ${count}\n`)
      for (const row of unplacedReflectionTargets()) process.stderr.write(`[UNPLACED-REFLECTION] ${row}\n`)
    }
  }

  /**
   * Standard-library member names whose entire ECMAScript specification is
   * "read or mutate the receiver's own elements/internal slot" -- none of
   * them can add, remove or replace a NAMED key on the receiver or on any
   * other object, which is the only effect the receiver-wildcard below
   * guards against. `call`/`apply`/`bind` are deliberately absent: they
   * forward this call's identity to a DIFFERENT, possibly opaque callable
   * (`authenticatedCalleeIdentity` above recurses through them for exactly
   * that reason), so naming them here would clear the wildcard for whatever
   * that other callable turns out to do.
   */
  const keySetInertStandardLibraryMemberNames = new Set(['sort', 'has', 'add', 'slice', 'subarray'])
  /**
   * Does this expression's value pass through a user-written type assertion
   * (`as T` / `<T>x`) whose OPERAND the checker itself could only type
   * `any`/`unknown`? An assertion does not inspect or convert its operand at
   * runtime -- the checker accepts the asserted type on faith -- so a member
   * the checker resolves off a type reached this way is a property of a type
   * the PROGRAMMER wrote, not of anything the checker or this census ever
   * proved about the value that actually reaches the call. `new (construct as
   * new () => Map<string, number>)()` is exactly this: `construct` is `any`,
   * so `entries` is typed `Map<string, number>` by fiat, and `entries.has`
   * resolving to the real `Map.prototype.has` says nothing about what
   * `entries` actually is at runtime -- it could be anything `construct`
   * turns out to return, and THAT callable is the one whose effect this
   * function cannot see.
   *
   * Traced through `immutableAliasInitializer` the same way
   * `authenticatedNativeConstructor`/`standardGlobalValue` above do: a
   * `const` whose only write is its own initializer denotes exactly one
   * value, so walking to it is not a name guess, and a `new`/call
   * expression's identity is its CALLEE (erasure-unwrapped further, the same
   * position `intrinsicConstructorSeedOf` and `authenticatedCalleeIdentity`
   * already treat as where identity is decided), not the expression as a
   * whole.
   */
  const receiverTypeIsAssertionSeeded = (expression: ts.Expression, seen: Set<ts.Node> = new Set()): boolean => {
    let current: ts.Expression = expression
    for (;;) {
      if (ts.isAsExpression(current) || ts.isTypeAssertionExpression(current)) {
        const operandType = checker.getTypeAtLocation(unwrapErasedExpression(current.expression))
        if ((operandType.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) !== 0) return true
        current = current.expression
        continue
      }
      if (ts.isParenthesizedExpression(current) || ts.isNonNullExpression(current) || ts.isSatisfiesExpression(current)) {
        current = current.expression
        continue
      }
      if (ts.isNewExpression(current) || ts.isCallExpression(current)) {
        current = current.expression
        continue
      }
      if (ts.isPropertyAccessExpression(current) || ts.isElementAccessExpression(current)) {
        current = current.expression
        continue
      }
      if (!ts.isIdentifier(current)) return false
      const declaration = bindingOf(current)
      if (!declaration || seen.has(declaration)) return false
      const initializer = immutableAliasInitializer(current)
      if (!initializer) return false
      seen.add(declaration)
      current = initializer
    }
  }
  /**
   * A member call the CHECKER itself resolved -- from the receiver's own
   * static type -- to one of the names above on a standard-library
   * declaration reflection has not since invalidated, where that type was
   * not fabricated by an assertion over an operand the checker could not
   * type. This is NOT a name match on an opaque receiver, the by-name callee
   * closure this census has already measured and rejected
   * (`programBodyOnlyCalls`'s own comment above): it is a name check on a
   * declaration the checker selected, the same authority
   * `programBodyOnlyCalls` requires of a program body -- guarded the same
   * way that authority is, against a selection the program merely ASSERTED
   * rather than one the checker derived from a real declaration.
   * `ranges.sort(...)` (an unannotated JS parameter's field, typed
   * `{start,count}[]` by the checker) and `stages.has/add(...)`
   * (typed `Set<Stage>`) resolve this way without ever getting a
   * `publishedRepresentationOf` proof, which is why they reached this
   * wildcard at all -- and neither passes through an assertion to get there.
   */
  // DISABLED. This rule cleared the receiver wildcard whenever the CHECKER resolved a
  // key-set-inert standard-library method (`sort`/`has`/`add`/`slice`/`subarray`) off the
  // receiver's static type. That type can be fabricated: `new (construct as new () =>
  // Map<string, number>)()` over an `any` makes the checker name `Map.prototype.has` for a
  // receiver that is genuinely unknown at runtime, and the spec test `erased generic
  // constructor assertions retain the intrinsic callable identity` requires that call to
  // stay wildcarded. Guarding it with `receiverTypeIsAssertionSeeded` did not close the
  // hole. Kept here, inert, because the shapes it targeted (`ranges.sort`,
  // `cache.has/add`) are real.
  //
  // MEASURED DEAD END (2026-09-15): the obvious repair -- authenticate this leg on a
  // representation proof instead of a checker type -- is not merely hard, it is
  // STRUCTURALLY INERT, and an earlier version of this comment sent a reader after it.
  // This leg is consulted from exactly one site, under `mayAliasGlobal(callee.expression)
  // && (facts.global || (...))`, and is reached only on the second disjunct, i.e. only
  // when `facts.global` is false. `mayAliasGlobal` is `facts.global || (facts.opaque &&
  // publishedRepresentationOf(expression) === null)`, so by the time this leg is asked
  // `publishedRepresentationOf(callee.expression)` is ALREADY null, unconditionally --
  // that is definitionally why the call reached the wildcard branch. A gate on it asks a
  // question whose answer is always "no", and would clear 0 of the 72 sites it targets.
  //
  // The declared write-set is not a substitute either: using it without first
  // establishing the receiver's own representation assumes the declared shape matches
  // THIS runtime value, which is the same class of error as trusting the fabricated `Map`
  // type in the counter-example above. The real fix is to close the opacity upstream --
  // trace `ranges`/`attribute` to real allocations across all call sites in the
  // parameter-carrier census -- so that `facts.opaque` stops being true here at all.
  const keySetInertEnabled = false
  const calleeHasNoKeySetEffect = (callee: ts.PropertyAccessExpression | ts.ElementAccessExpression): boolean => {
    if (!keySetInertEnabled) return false
    const key = staticKeyOf(callee)
    if (key === null || !keySetInertStandardLibraryMemberNames.has(key)) return false
    const symbol = memberSymbolOf(callee)
    return (
      !!symbol &&
      hasStandardLibraryDeclaration(symbol) &&
      !allIntrinsicTrustInvalidated &&
      !intrinsicSymbolIsOverwritten(symbol) &&
      !receiverTypeIsAssertionSeeded(callee.expression)
    )
  }

  /**
   * `g.fetch(url)` with `g` the global object, where every global binding the
   * key names is a bodiless ambient function declaration: unless the program
   * writes that key, the read yields the host or library function itself, and
   * calling it through the global object is the bare call `fetch(url)`. A
   * global operation receives the global object as `this` either way, and a
   * native host function takes no receiver at all. The arguments were
   * censused above exactly as for the bare call, so the receiver leg adds
   * nothing. Whether the program writes the key is known only once the visit
   * ends (`flushAmbientGlobalFunctionCalls`).
   *
   * Only a PROVEN global receiver: for an opaque one the callee itself is
   * unknown whatever the key names. A key naming anything else -- a `var`, a
   * program binding, no binding at all -- keeps the unconditional wildcard,
   * and so does an `Object.prototype` key: lib.dom declares a global
   * `function toString()`, but the global object inherits that member, and
   * nothing here proves which object along its chain answers the read. A key
   * a host accessor owns may run host code on the read itself.
   */
  let objectPrototypeType: ts.Type | null | undefined
  const ambientGlobalFunctionKeyOf = (callee: ts.PropertyAccessExpression | ts.ElementAccessExpression): string | null => {
    const key = staticKeyOf(callee)
    if (key === null || hostAccessorNames.has(key)) return null
    if (objectPrototypeType === undefined) {
      const object = checker.resolveName('Object', undefined, ts.SymbolFlags.Value, false)
      const prototype = object ? checker.getTypeOfSymbol(object).getProperty('prototype') : undefined
      objectPrototypeType = prototype ? checker.getTypeOfSymbol(prototype) : null
    }
    if (objectPrototypeType === null || checker.getPropertyOfType(objectPrototypeType, key) !== undefined) return null
    const bound = globalBindingsNamed(key, callee)
    const symbols = [
      checker.resolveName(key, undefined, ts.SymbolFlags.Value, false),
      intrinsicGlobalType ? checker.getPropertyOfType(intrinsicGlobalType, key) : undefined
    ].filter((symbol): symbol is ts.Symbol => symbol !== undefined)
    if (symbols.length === 0) return null
    const ids = new Set<DeclarationId>()
    for (const symbol of symbols) {
      const declarations = symbol.declarations ?? []
      if (declarations.length === 0 || !declarations.every(isBodilessAmbientFunction)) return null
      const id = identities.symbolValueDeclarationId(symbol, callee)
      if (id !== null) ids.add(id)
    }
    return bound.every((id) => ids.has(id)) ? key : null
  }
  const ambientGlobalFunctionCalls: { readonly call: ts.CallExpression; readonly key: string }[] = []
  const flushAmbientGlobalFunctionCalls = (): void => {
    const written = visitWrittenKeys.surfaceKeys
    for (const { call, key } of ambientGlobalFunctionCalls)
      if (keySetTouches(written, { names: [key] })) markWildcard(call, 'global method receiver whose key the program writes')
  }

  const visit = (node: ts.Node): void => {
    if (unenteredBlocks.has(node) || reachable.memberIsPruned(node) || absentHostBranch(node)) return
    if ((ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) && isDirectAssignmentTarget(node)) {
      if (abruptHostExcludesEffect(node)) return
      const keys = keyReader.keysOfAccess(node)
      // An authenticated standard own writable data descriptor intercepts
      // this exact store. It changes the namespace's own member, not a key on
      // every prototype reachable from the constructor's public type. All
      // other stores retain the conservative inherited/opaque effect path.
      if (!sourceIntrinsicInstallations.has(node))
        for (const declaration of aliasFacts(node.expression).prototypes)
          for (const key of keys) {
            noteWritten(key, node.expression)
            writeIntrinsicKeyAt(declaration, key, node, 'assignment receiver')
          }
      taintIntrinsicMember(node.expression, keys, node)
    }
    if ((ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) && mayAliasGlobal(node.expression)) {
      if (isDirectAssignmentTarget(node)) taintAccess(node)
    }

    if (ts.isIdentifier(node) && isDirectAssignmentTarget(node)) {
      const symbol = checker.getSymbolAtLocation(node)
      const declaration = symbol ? identities.symbolValueDeclarationId(symbol, node) : null
      if (!symbol) tainted.writtenGlobalNames.add(node.text)
      if (declaration !== null && (hostBindings.has(declaration) || canonicalConstructorIds.has(declaration)))
        tainted.taintBinding(declaration)
    }

    if (ts.isCallExpression(node)) {
      const declaration = callDeclarationAt(node)
      if (
        declaration !== undefined &&
        ts.isMethodSignature(declaration) &&
        ts.isInterfaceDeclaration(declaration.parent) &&
        declaration.parent.name.text === 'ObjectConstructor' &&
        isStandardLibraryDeclaration(declaration) &&
        ts.isIdentifier(declaration.name) &&
        declaration.name.text === 'getOwnPropertyDescriptor' &&
        authenticatedCalleeIdentity(reachableCallOfNode.get(node)?.callable ?? node.expression)
      ) {
        // This intrinsic reads the target's own descriptor without invoking
        // its getter, but an unknown target may itself be a Proxy. Callee
        // integrity does not authenticate the target's operation protocol.
        //
        // The first link of an intrinsic accessor-getter chain is exempt: its
        // target is `Object.getPrototypeOf(<TypedArray>.prototype)`, and the
        // chain's own authentication (`authenticatedIntrinsicAccessorGetterOf`)
        // already refuses unless that prototype's [[Prototype]] was never
        // replaced (`setPrototypeOf` records every key) -- the only way it
        // could become a Proxy.
        const target = node.arguments[0]
        if (target && !isIntrinsicAccessorGetterDescriptorCall(node)) {
          // A formal annotation is not a guard against a caller supplying a Proxy.
          const actual = unwrapErasedExpression(target)
          const binding = ts.isIdentifier(actual) ? bindingOf(actual) : null
          if (aliasFacts(target).opaque || (binding && ts.isParameter(binding))) deferredDescriptorTargets.add(target)
        }
      }
      const mutator = directMutator(node.expression)
      if (mutator) {
        // Reflect.set may define the property on its explicit receiver even
        // when the lookup target is a different object.
        const targets = mutator === 'Reflect.set' ? [node.arguments[0], node.arguments[3]] : [node.arguments[0]]
        const keys = mutatorTargetKeys(node, mutator)
        for (const target of targets) {
          if (target) {
            for (const declaration of aliasFacts(target).prototypes)
              for (const key of keys) {
                noteWritten(key, target)
                writeIntrinsicKeyAt(declaration, key, node, 'reflective receiver')
              }
            taintIntrinsicMember(target, keys, node, mutator === 'Object.assign' || mutator === 'Object.defineProperties')
          }
        }
      }
      if (
        (mutator === 'Object.setPrototypeOf' || mutator === 'Reflect.setPrototypeOf') &&
        node.arguments[0] &&
        mayMutateReflectedSurface(node.arguments[0])
      ) {
        markWildcard(node, 'global or unproven reflected prototype replacement')
      }
      if (
        mutator === 'Object.defineProperty' ||
        mutator === 'Reflect.defineProperty' ||
        mutator === 'Reflect.set' ||
        mutator === 'Reflect.deleteProperty'
      ) {
        const target = node.arguments[0]
        const key = node.arguments[1]
        const receivers = mutator === 'Reflect.set' ? [target, node.arguments[3]] : [target]
        // A value-only redefinition of the program's own script `var` is the
        // plain store the invocation producer lowers it as, so the var has one
        // kind of writer and nothing to taint.
        const storesScriptVar = mutator === 'Object.defineProperty' && scriptGlobalValueRedefinitionOf(checker, names, node) !== null
        for (const receiver of receivers) {
          if (receiver && !storesScriptVar && mayMutateReflectedSurface(receiver))
            taintMutationKeys(receiver, keyReader.keysOfKeyExpression(key))
        }
      } else if ((mutator === 'Object.assign' || mutator === 'Object.defineProperties') && node.arguments[0]) {
        const target = node.arguments[0]!
        // A bulk copy writes exactly its sources' own keys. An unknown source
        // key set is unknown keys; on a target that may be the global object
        // or an intrinsic, that is the wildcard. (A target that cannot alias
        // one is not a surface: its keys are the alias graph's business.)
        if (mayMutateReflectedSurface(target)) {
          const keys = mutatorTargetKeys(node, mutator)
          if (keys.some((key) => key.kind === 'every')) {
            const member = unwrapErasedExpression(target)
            const binding = ts.isIdentifier(member) ? bindingOf(member) : null
            const destination =
              ts.isPropertyAccessExpression(member) && !ts.isPropertyAccessChain(member) && ts.isIdentifier(member.expression)
                ? member
                : binding && ts.isParameter(binding) && ts.isIdentifier(binding.name) && !binding.initializer && !binding.dotDotDotToken
                  ? binding
                  : null
            if (destination && !aliasFacts(target).global && !isIntrinsicSurface(target, false)) {
              // The source's key set is open, but the destination may be
              // a closed own data slot. Defer only this surface question.
              openBulkDestinations.set(target, { destination, call: node })
              deferReflectiveWrite(target, keys, 'opaque')
            } else if (mayAliasGlobal(target)) markWildcard(node, 'unknown bulk-mutator keys')
            else markIntrinsicWildcard(node, 'unknown bulk-mutator keys')
          } else taintMutationKeys(target, keys)
        }
      }
      // Handing the global object to an unknown callable is itself a possible
      // mutation. This is intentionally conservative: a missed write would
      // retain a native singleton after JavaScript replaced it.
      if (callAsksContainsGlobal(node)) {
        const scalarParameters = hostNativeScalarParametersOf(node)
        for (const [position, argument] of node.arguments.entries()) {
          const current = unwrapErasedExpression(argument)
          const target = containsRequestComponents.get(current)
          const component = target ? factsByComponent.get(target) : undefined
          // A scalar host parameter reaches what its primitive reaches, and
          // nothing else of the cell's component (`hostNativeScalarParametersOf`).
          //
          // A primitive argument reaches nothing at all. The wrapper chain is
          // `Object.prototype` and the `Object` constructor, stamped `every`
          // for each uncontracted native taking a `number`, which revoked
          // `Object.assign` and every absent-key read in the program over one
          // `bindBufferBase( target, index, buffer )`. A native that could
          // reach those realm intrinsics through a `double` could reach them
          // with no argument at all, and this stamp has never charged a
          // zero-argument native with anything: what a native does to the
          // realm on its own is its contract's business (`host-effect-contracts.ts`).
          // Only the argument's OWN type answers that: `define as unknown as
          // number` or an `any` cell may still hold an object, and keeps the
          // wrapper chain.
          const scalar = scalarParameters.get(position)
          const primitiveArgumentReachesNothing = scalar !== undefined && primitiveResult(checker.getTypeAtLocation(current))
          const reach =
            scalar === undefined
              ? null
              : primitiveArgumentReachesNothing
                ? new Set<DeclarationId>()
                : primitivePrototypeReachOf(scalar, current)
          const facts =
            component === undefined || reach === null
              ? component
              : { ...component, prototypes: new Set([...component.prototypes].filter((declaration) => reach.has(declaration))) }
          if (process.env['GEA_DEBUG_GLOBAL_MUTATION'] && facts && facts.prototypes.size > 0)
            debugSite(argument, `opaque argument exposes ${facts.prototypes.size} intrinsic objects [${[...facts.prototypes].join(' ')}]`)
          // A fully-settled argument (a known intrinsic like `Math`, a plain
          // string) legitimately reaches this loop too -- its component still
          // carries the `INTRINSIC_OBJECT`/`INHERITED_INTRINSIC_PROTOTYPE`
          // terms its own static type chain touches, `containsGlobal` or not
          // -- and other tests depend on exactly that (`hostFetch(url)`'s
          // opaque result still taints what `url`'s component reaches). A
          // `containsGlobal(current)` gate here was tried and reverted: it
          // also suppresses those. The actual defect this loop was blamed for
          // -- `describe(Math, 'SQRT2')` stamping `every` onto `Object`,
          // breaking `Object.prototype.toString.call(x)`'s ObjectTag proof --
          // was `intrinsicSurfaceMemberReplaced` firing on `delete
          // Math.SQRT2` above, not this loop; see that site's comment.
          //
          // MEASURED DEAD END (2026-09-16): gating this stamp on "the callee
          // is an ambient standard-library member that writes no key on
          // anything its arguments reach" -- a table keyed by declaring
          // interface, `Array.prototype.push`, `String.prototype.split` and
          // their neighbours, with the receiver authenticated by
          // `!mayAliasGlobal` -- works on a fixture and clears NOTHING on
          // a real server program. The rule's whole population there refuses as
          // `not-standard-library`: the calls that actually reach this loop
          // are `this.emit( 'error', e )`, `stream.on( 'data', cb )`,
          // `socket.destroy()` -- the program's OWN class methods, whose
          // bodies are program bodies. The fix for those is
          // `callRunsOnlyProgramBodies` authenticating a closed dispatch
          // family, not a wider builtin table here.
          const narrowed = unknownCalleeStampIsNarrowed(node)
          for (const declaration of facts?.prototypes ?? []) {
            if (narrowed) {
              tracePassiveEffect?.(node, `narrowed argument stamp on ${declaration}`)
              if (watchedMutationKey && !narrowedArgumentStamps.has(declaration))
                debugSite(node, `[INTRINSIC-KEY-WRITE] inferred callee effects on ${declaration}`)
              let calls = narrowedArgumentStamps.get(declaration)
              if (!calls) narrowedArgumentStamps.set(declaration, (calls = new Set()))
              calls.add(node)
            } else if (trustSeed.passivePrototypeArgumentEffects?.has(node) !== true) {
              tainted.taintArgumentWildcard(declaration, node)
              opaqueArgumentEffectSites.add(node)
              tracePassiveEffect?.(node, `opaque argument stamp on ${declaration}`)
              // WHICH call put `every` on WHICH intrinsic. `GEA_WILDCARD_STACK`
              // names the RULE and `[KEY-BLOCK]` names the blocked object, but
              // between them sits the only question left once the rule is known
              // -- which of this loop's refused callees reached that object --
              // and nothing answered it. On a real program a couple of objects
              // are stamped at all, and dozens of refused calls could have
              // done it.
              if (process.env['GEA_DEBUG_GLOBAL_MUTATION']) {
                let callees = everyStampOrigins.get(declaration)
                if (!callees) everyStampOrigins.set(declaration, (callees = new Set()))
                callees.add(unwrapErasedExpression(node.expression).getText().replace(/\s+/g, ' ').slice(0, 40))
              }
            }
          }
          // `GEA_ARGUMENT_WILDCARD_DEBUG=1`: which argument(s) of an
          // unauthenticated call actually tripped `containsGlobal`, and why --
          // the same four facts `[RECEIVER]` above already prints for a method
          // receiver, so the two logs rank by the same vocabulary. Printed for
          // every argument the census reached (not only the ones that trip),
          // so a site with no tripping argument still shows what this call's
          // own arguments resolved to.
          if (process.env['GEA_ARGUMENT_WILDCARD_DEBUG'] && facts) {
            const file = argument.getSourceFile()
            const position = file.getLineAndCharacterOfPosition(argument.getStart(file))
            const where = `${displayPath(file.fileName)}:${position.line + 1}:${position.character + 1}`
            process.stderr.write(
              `[ARGUMENT] ${where} trips=${containsGlobal(current)} global=${facts.global} opaque=${facts.opaque} ` +
                `represented=${facts.represented} published=${publishedRepresentationOf(current)} ` +
                `type=${checker.typeToString(checker.getTypeAtLocation(current))} text=${argument.getText(file).slice(0, 80).replace(/\s+/g, ' ')}\n`
            )
          }
        }
        if (trustSeed.passivePrototypeArgumentEffects?.has(node) !== true && node.arguments.some((argument) => containsGlobal(argument))) {
          // Which of the three reasons this call was not authenticated, since
          // they call for three different fixes: an intrinsic whose binding the
          // program may have replaced, a source call whose shared proof refused,
          // and a source call whose frame forwarding no consumer models.
          if (process.env['GEA_DEBUG_GLOBAL_MUTATION'])
            debugSite(
              node,
              `unauthenticated callee: untrustedMutator=${isUntrustedMutator(node.expression)} ` +
                `refused=${refusedSourceInvocationCalls.has(node)} incomplete=${incompleteSourceInvocationCalls.has(node)} ` +
                `calleeIdentity=${authenticatedCalleeIdentity(reachableCallOfNode.get(node)?.callable ?? node.expression)}`
            )
          markWildcard(node, 'global contained in unknown call argument', node)
          opaqueArgumentSurfaceSites.add(node)
        }
      }
      const callee = unwrapErasedExpression(node.expression)
      if (
        process.env['GEA_PROGRAM_BODY_DEBUG'] &&
        mutator === null &&
        (ts.isPropertyAccessExpression(callee) || ts.isElementAccessExpression(callee)) &&
        mayAliasGlobal(callee.expression)
      ) {
        programBodyGuardCounts.receiverSeen++
        if (aliasFacts(callee.expression).global) programBodyGuardCounts.receiverTracedGlobal++
        else if (callRunsOnlyProgramBodies(node)) programBodyGuardCounts.receiverCleared++
        else programBodyGuardCounts.receiverWildcard++
      }
      if (
        mutator === null &&
        (ts.isPropertyAccessExpression(callee) || ts.isElementAccessExpression(callee)) &&
        mayAliasGlobal(callee.expression) &&
        // A receiver the alias graph traced to the global object itself is
        // fail-closed UNCONDITIONALLY: a local cast from `globalThis` denotes
        // the real global, whose members are host code, and no amount of
        // "every candidate body is compiled here" clears that -- the receiver
        // is what may be attacked, not just the callee. This used to be ANDed
        // with `!callRunsOnlyProgramBodies`, which silently cleared a call
        // whenever its callee also happened to be program-compiled -- exactly
        // backwards from this comment's own stated intent, and the defect
        // behind `window.toString()`, `globalThis as unknown as T`, and a
        // parameter merging a fresh allocation with `globalThis` all going
        // untainted (`global-this-host-bindings.test.ts`: "an equivalent
        // authenticated global remains fail-closed as a method receiver" and
        // its neighbors).
        (aliasFacts(callee.expression).global ||
          // An UNPLACEABLE (opaque, non-global) receiver is not by itself a
          // reason to distrust the CALLEE. Where every candidate body for
          // this key is compiled here, the call runs program text whichever
          // object the receiver turns out to be: if it really were the
          // global object, the key would name a host member -- an ambient
          // declaration, which disqualifies the call from
          // `programBodyOnlyCalls` -- or nothing at all, and the call throws
          // before any body runs. A large library reaches hundreds of methods
          // through receivers this census cannot place (class instances
          // returned by a refused call), and each one was filing `*` for the
          // whole program.
          //
          // A callee the checker resolved to a key-set-inert standard-library
          // method (`calleeHasNoKeySetEffect`) clears this leg the same way:
          // whichever object the receiver turns out to be, the ONLY body this
          // call can run is that fully specified, non-reflective operation --
          // the checker had to type the receiver concretely to select it, so
          // an opaque, unplaceable identity is exactly what the method's own
          // spec makes irrelevant. `facts.global` above still wildcards this
          // call unconditionally when the receiver IS provably the global
          // object, so this never reopens `window.toString()`.
          (!callRunsOnlyProgramBodies(node) && !calleeHasNoKeySetEffect(callee)))
      ) {
        if (process.env['GEA_DEBUG_GLOBAL_MUTATION']) {
          const facts = aliasFacts(callee.expression)
          process.stderr.write(
            `  [RECEIVER] global=${facts.global} opaque=${facts.opaque} represented=${facts.represented} ` +
              `published=${publishedRepresentationOf(callee.expression)} type=${checker.typeToString(checker.getTypeAtLocation(callee.expression))}\n`
          )
        }
        // `GEA_RECEIVER_WILDCARD_DEBUG=1`: attributes each `opaque or global
        // method receiver` wildcard to WHY `callRunsOnlyProgramBodies` came
        // back false, without touching the (reserved) admission loop that
        // decides it. Read-only against `programBodyOnlyCalls` and the
        // checker -- three buckets so far, cross-checked by hand against
        // `[PB-REJECT]` line numbers for the 72-site slice on 2026-09-15:
        // `admitted-but-reflection-not-intact` (the call WAS proven closed,
        // but a global intrinsic replacement elsewhere zeroed trust for the
        // whole program), `no-checker-declaration` (the receiver is `any` --
        // an unannotated JS parameter or a Map/cache `.get()` result the
        // parameter-carrier census and callable-reach's allocation proof own),
        // and `ambient` (the checker resolved a real declaration, but it lives
        // in a `.d.ts` -- a standard-library method with no body to close).
        if (process.env['GEA_RECEIVER_WILDCARD_DEBUG']) {
          const admitted = programBodyOnlyCalls.has(node)
          const resolved = admitted ? null : (checker.getResolvedSignature(node)?.declaration ?? null)
          const bucket = admitted
            ? 'admitted-but-reflection-not-intact'
            : resolved === null
              ? 'no-checker-declaration'
              : !isRealCallableDeclaration(resolved)
                ? 'not-callable'
                : resolved.getSourceFile().isDeclarationFile
                  ? 'ambient'
                  : 'bodiless-or-unclosed'
          const file = node.getSourceFile()
          const position = file.getLineAndCharacterOfPosition(node.getStart(file))
          const where = `${displayPath(file.fileName)}:${position.line + 1}`
          process.stderr.write(`[RECEIVER-WILDCARD] ${bucket} :: ${where} ${node.getText(file).slice(0, 90).replace(/\s+/g, ' ')}\n`)
        }
        const ambientKey = aliasFacts(callee.expression).global ? ambientGlobalFunctionKeyOf(callee) : null
        if (ambientKey !== null) ambientGlobalFunctionCalls.push({ call: node, key: ambientKey })
        else markWildcard(node, 'opaque or global method receiver')
      }
    }

    ts.forEachChild(node, visit)
  }

  /**
   * Can this receiver hold only ordinary objects THIS program allocated, or
   * no object at all? The proof a deferred surface write (see
   * `invalidateForSurfaceWrite`) needs.
   *
   * Soundness. An intrinsic object -- a constructor, a namespace, a
   * prototype, the global object -- and a native (host-carried) instance
   * enter a program only as values: a standard-library binding, a host call
   * result, a native allocation. None of those is a seed below, and every
   * other node must enumerate ALL of its values or refuse:
   *
   * - a literal, and `Object.create(p)`, allocate a fresh ordinary object;
   *   `Object.assign(t, ...)` returns `t`. Both calls are trusted by name
   *   through `intrinsicSymbolIsOverwritten`, so a program that replaces
   *   either is re-run with that name distrusted.
   * - a local binding holds its complete reachable whole writes; `x += y`
   *   always stores a primitive.
   * - a parameter holds its closed caller frame
   *   (`enumeratedParameterValuesOf`, which fails closed for an escaping,
   *   exported or `arguments`-reading callable, and whose intrinsic
   *   requirements join the invocation ledger this census validates).
   * - a source call returns its closed frames' normal completions.
   * - a property read holds its slot's complete stored values
   *   (`closedValueOriginAuthorityOf(...).fieldValuesOf`, the shared
   *   closed-slot proof; its requirements join the same ledger).
   * - a primitive, `null`/`undefined`, or a never-reassigned identifier read
   *   under its own `typeof x === '<primitive>'` guard is no object at all.
   *
   * A write through such a receiver creates or replaces an own property of a
   * program allocation. It cannot replace a member of any intrinsic, so no
   * static intrinsic callee selection depends on it. Everything else --
   * property reads, `this`, host results, casts from `any` -- refuses.
   */
  const objectConstructorSymbol = (() => {
    const anchor = files[0]
    const symbol = anchor ? checker.resolveName('Object', anchor, ts.SymbolFlags.Value, false) : undefined
    return symbol && hasStandardLibraryDeclaration(symbol) ? symbol : null
  })()
  const trustedObjectStatic = (callee: ts.Expression, member: 'create' | 'assign'): boolean => {
    const current = unwrapErasedExpression(callee)
    if (!objectConstructorSymbol || !ts.isPropertyAccessExpression(current)) return false
    if (actualSymbol(checker.getSymbolAtLocation(unwrapErasedExpression(current.expression))) !== objectConstructorSymbol) return false
    const expected = actualSymbol(checker.getTypeOfSymbol(objectConstructorSymbol).getProperty(member))
    const symbol = actualSymbol(checker.getSymbolAtLocation(current.name))
    return !!symbol && symbol === expected && !allIntrinsicTrustInvalidated && !intrinsicSymbolIsOverwritten(symbol)
  }
  const jsonSymbol = (() => {
    const anchor = files[0]
    const symbol = anchor ? checker.resolveName('JSON', anchor, ts.SymbolFlags.Value, false) : undefined
    return symbol && hasStandardLibraryDeclaration(symbol) ? symbol : null
  })()
  /**
   * `JSON.parse(text)` with no reviver: every object it answers is a fresh
   * ordinary object or array built by the parser -- never a Proxy, never an
   * intrinsic, never a value the program held before. A reviver could return
   * anything, so its form is not a seed.
   */
  const trustedJsonParseWithoutReviver = (call: ts.CallExpression): boolean => {
    if (call.arguments.length !== 1 || ts.isSpreadElement(call.arguments[0]!)) return false
    const current = unwrapErasedExpression(call.expression)
    if (!jsonSymbol || !ts.isPropertyAccessExpression(current)) return false
    if (actualSymbol(checker.getSymbolAtLocation(unwrapErasedExpression(current.expression))) !== jsonSymbol) return false
    const expected = actualSymbol(checker.getTypeOfSymbol(jsonSymbol).getProperty('parse'))
    const symbol = actualSymbol(checker.getSymbolAtLocation(current.name))
    return (
      !!symbol &&
      symbol === expected &&
      !allIntrinsicTrustInvalidated &&
      !intrinsicSymbolIsOverwritten(jsonSymbol) &&
      !intrinsicSymbolIsOverwritten(symbol)
    )
  }
  const neverReassigned = (declaration: ts.Node): boolean =>
    writesOf(declaration).every(
      (write) =>
        write.slot !== 'whole' ||
        write.edge === 'declaration-initializer' ||
        write.edge === 'call-argument' ||
        write.edge === 'super-argument' ||
        write.edge === 'default-parameter'
    )
  /**
   * Can a get/set of `key` on an object whose prototype chain holds only this
   * program's class prototypes and `Object.prototype` run an accessor?
   *
   * Class prototypes carry the accessors their class bodies declare (a getter,
   * a setter or an `accessor` field, by any name that can equal `key`), and
   * whatever a decorator or a reflective definition puts there -- which the
   * caller rules out separately with the class family's inventory, and which
   * any decorator anywhere refuses here. `Object.prototype` carries a library
   * accessor (`hostAccessorNames`) or a key this census found written on it.
   * A computed accessor name refuses unless it is a symbol: a well-known one
   * or a program-declared unique one, neither of which is a string key.
   */
  /**
   * The accessor names that can be on an object's prototype chain, as a
   * name set or `every`. `family` null: every accessor this program declares
   * anywhere. `family` a base class: only what can sit between an instance of
   * it and `Object.prototype` -- its own accessors and those of every class
   * that extends it, directly or through a chain -- plus every object-literal
   * accessor (a literal can be spliced into a chain reflectively, which the
   * class family's inventory, not this scan, is what refuses). A class whose
   * `extends` names no class declaration this scan can resolve might extend
   * the base, so it counts as family. A decorator anywhere can install
   * anything, so it is `every` for every family.
   */
  const accessorNamesOnChain = new Map<ts.ClassLikeDeclaration | null, ReadonlySet<string> | 'every'>()
  const classFamilyOf = (base: ts.ClassLikeDeclaration): ReadonlySet<ts.ClassLikeDeclaration> => {
    const family = new Set<ts.ClassLikeDeclaration>([base])
    const classes = nodes.filter((node): node is ts.ClassLikeDeclaration => ts.isClassDeclaration(node) || ts.isClassExpression(node))
    for (let grew = true; grew;) {
      grew = false
      for (const candidate of classes) {
        if (family.has(candidate)) continue
        const heritage = candidate.heritageClauses?.find((clause) => clause.token === ts.SyntaxKind.ExtendsKeyword)?.types[0]
        if (!heritage) continue
        const symbol = actualSymbol(checker.getSymbolAtLocation(unwrapErasedExpression(heritage.expression)))
        // `extends Error`: a standard-library constructor nothing replaced is
        // that intrinsic, never a program class.
        if (symbol && hasStandardLibraryDeclaration(symbol) && !allIntrinsicTrustInvalidated && !intrinsicSymbolIsOverwritten(symbol))
          continue
        const declaration = symbol?.valueDeclaration
        const extended =
          declaration !== undefined && (ts.isClassDeclaration(declaration) || ts.isClassExpression(declaration)) ? declaration : null
        if (extended === null || family.has(extended)) {
          family.add(candidate)
          grew = true
        }
      }
    }
    return family
  }
  const accessorNamesOnChainOf = (family: ts.ClassLikeDeclaration | null): ReadonlySet<string> | 'every' => {
    const known = accessorNamesOnChain.get(family)
    if (known !== undefined) return known
    const members = family === null ? null : classFamilyOf(family)
    const names = new Set<string>()
    let every = false
    for (const node of nodes) {
      if (ts.isDecorator(node)) every = true
      const name =
        ts.isGetAccessorDeclaration(node) || ts.isSetAccessorDeclaration(node)
          ? node.name
          : ts.isPropertyDeclaration(node) && node.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.AccessorKeyword)
            ? node.name
            : null
      if (!name || ts.isPrivateIdentifier(name)) continue
      if (members !== null && ts.isClassLike(node.parent) && !members.has(node.parent)) continue
      if (ts.isIdentifier(name) || ts.isStringLiteralLike(name) || ts.isNumericLiteral(name)) names.add(name.text)
      else if (ts.isComputedPropertyName(name)) {
        const expression = unwrapErasedExpression(name.expression)
        const owner = ts.isPropertyAccessExpression(expression)
          ? actualSymbol(checker.getSymbolAtLocation(unwrapErasedExpression(expression.expression)))
          : undefined
        const wellKnown =
          owner != null &&
          hasStandardLibraryDeclaration(owner) &&
          (checker.getTypeAtLocation(expression).flags & ts.TypeFlags.UniqueESSymbol) !== 0
        if (!wellKnown && !isProgramSymbolKeyExpression(expression)) every = true
      } else every = true
    }
    const answer = every ? 'every' : names
    accessorNamesOnChain.set(family, answer)
    return answer
  }
  /**
   * Can a get/set of `key` on an object whose prototype chain holds only this
   * program's class prototypes and `Object.prototype` run an accessor?
   *
   * Class prototypes carry the accessors their class bodies declare (a getter,
   * a setter or an `accessor` field, by any name that can equal `key`), and
   * whatever a decorator or a reflective definition puts there -- which the
   * caller rules out separately with the class family's inventory, and which
   * any decorator anywhere refuses here. `Object.prototype` carries a library
   * accessor (`hostAccessorNames`) or a key this census found written on it.
   * A computed accessor name refuses unless it is a symbol: a well-known one
   * or a program-declared unique one, neither of which is a string key.
   *
   * `family`, when given, is the base class the object was constructed by:
   * then only that class family's accessors are on the chain
   * (`accessorNamesOnChainOf`), not every class's in the program.
   */
  const accessorMayRunFor = (key: string, family: ts.ClassLikeDeclaration | null = null): boolean => {
    const names = accessorNamesOnChainOf(family)
    if (names === 'every' || names.has(key) || hostAccessorNames.has(key)) return true
    // `flow.accessorNames` is the same program-wide scan, kept as the
    // unfamilied answer only: a family answer has already filtered it.
    if (family === null && flow.accessorNames.has(key)) return true
    const inherited = objectPrototypeKeysOf(tainted)
    return inherited.every || inherited.names.has(key) || (inherited.numeric && String(Number(key)) === key)
  }
  /**
   * Does this base-class constructor keep `this` to itself? Every mention of
   * `this` in its parameters, its body and the class's instance field
   * initializers is a get or set of a named member no accessor can intercept
   * (`accessorMayRunFor`), never a method call, a computed member, a private
   * member or the bare value. Then no code but these member stores and loads
   * ever holds the object while the constructor runs, and nothing can have
   * made one of its own properties an accessor. A parameter property is a
   * store of its own name.
   */
  const constructorKeepsThisLocal = (constructor: ts.ConstructorDeclaration): boolean => {
    for (const parameter of constructor.parameters)
      if (
        ts.canHaveModifiers(parameter) &&
        ts.getModifiers(parameter)?.length &&
        (!ts.isIdentifier(parameter.name) || accessorMayRunFor(parameter.name.text, constructor.parent))
      )
        return false
    let local = true
    const visit = (node: ts.Node): void => {
      if (!local) return
      if (node.kind === ts.SyntaxKind.ThisKeyword) {
        const access = node.parent
        local =
          ts.isPropertyAccessExpression(access) &&
          access.expression === node &&
          ts.isIdentifier(access.name) &&
          !((ts.isCallExpression(access.parent) || ts.isNewExpression(access.parent)) && access.parent.expression === access) &&
          !ts.isTaggedTemplateExpression(access.parent) &&
          !accessorMayRunFor(access.name.text, constructor.parent)
        return
      }
      if (ts.isFunctionLike(node) && !ts.isArrowFunction(node) && node !== constructor) return
      if (ts.isClassLike(node)) return
      ts.forEachChild(node, visit)
    }
    ts.forEachChild(constructor, visit)
    for (const member of constructor.parent.members)
      if (ts.isPropertyDeclaration(member) && !ts.getModifiers(member)?.some((modifier) => modifier.kind === ts.SyntaxKind.StaticKeyword)) {
        if (!ts.isIdentifier(member.name) || accessorMayRunFor(member.name.text, constructor.parent)) return false
        if (member.initializer) visit(member.initializer)
      }
    return local
  }
  /**
   * `this.commandObj = {}; this.commandObj[commandName] = true` in a base
   * class constructor: the receiver of the second statement is the value the
   * first one stored, whatever else the slot holds elsewhere.
   *
   * Control reaches a statement only from the normal completion of the one
   * before it in the same list, and the write's receiver is the first thing
   * its statement evaluates, so no code runs between the [[Set]] and this
   * [[Get]]. In a base class constructor `this` is an ordinary object made by
   * [[Construct]] (never a proxy or exotic object) whose prototype chain is
   * its class family's prototypes and `Object.prototype` -- the family
   * inventory (`sourceClassDataMemberPlanOf`) refuses any reference to one of
   * those constructors or prototypes it cannot explain, which is every way a
   * foreign `newTarget` could reach them, and `reflectiveDefinitionMayInstallGetterOf`
   * refuses a reflective definition or prototype swap of the key on any
   * target not proven a fresh program allocation (which is never a prototype
   * of anything this program constructs). Both statements sit directly in
   * the constructor body, not in a nested function that could run after the
   * object escaped and something defined an own accessor on it. Class
   * code is strict, so a [[Set]] that cannot store throws instead of
   * completing. The [[Get]] then returns the stored value unless an accessor
   * for that key is on the object or its chain: `constructorKeepsThisLocal`
   * rules out an own one, `accessorMayRunFor` an inherited one.
   */
  const valueStoredJustBefore = (read: ts.PropertyAccessExpression): ts.Expression | null => {
    if (read.expression.kind !== ts.SyntaxKind.ThisKeyword || !ts.isIdentifier(read.name)) return null
    const access = read.parent
    if (!(ts.isElementAccessExpression(access) || ts.isPropertyAccessExpression(access)) || access.expression !== read) return null
    const operation = access.parent
    const written =
      (ts.isBinaryExpression(operation) &&
        operation.left === access &&
        operation.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
        operation.operatorToken.kind <= ts.SyntaxKind.LastAssignment) ||
      (ts.isDeleteExpression(operation) && operation.expression === access)
    if (!written || !ts.isExpressionStatement(operation.parent)) return null
    const statement = operation.parent
    const list = statement.parent
    if (!ts.isBlock(list) && !ts.isCaseClause(list) && !ts.isDefaultClause(list)) return null
    const index = list.statements.indexOf(statement)
    const previous = index > 0 ? list.statements[index - 1] : undefined
    if (!previous || !ts.isExpressionStatement(previous)) return null
    const store = previous.expression
    if (!ts.isBinaryExpression(store) || store.operatorToken.kind !== ts.SyntaxKind.EqualsToken) return null
    const target = store.left
    if (
      !ts.isPropertyAccessExpression(target) ||
      target.expression.kind !== ts.SyntaxKind.ThisKeyword ||
      !ts.isIdentifier(target.name) ||
      target.name.text !== read.name.text
    )
      return null
    const owner = ts.findAncestor(list, (node) => ts.isFunctionLike(node) || ts.isClassStaticBlockDeclaration(node))
    if (!owner || !ts.isConstructorDeclaration(owner)) return null
    if (owner.parent.heritageClauses?.some((clause) => clause.token === ts.SyntaxKind.ExtendsKeyword)) return null
    const key = read.name.text
    if (key === '__proto__' || accessorMayRunFor(key, owner.parent) || !constructorKeepsThisLocal(owner)) return null
    if (
      sourceClassDataMemberPlanOf(checker, flow, { kind: 'declared', receiver: checker.getTypeAtLocation(read.expression) }, key) === null
    )
      return null
    if (reflectiveDefinitionMayInstallGetterOf(checker, flow, key, (target) => freshDefinitionTarget(target) !== 'refused')) return null
    return store.right
  }
  /** The incoming alias is replaced on the equality arm. Every other
   * reaching write installs an ordinary object allocated in this function. */
  const freshAliasCopyBefore = (read: ts.Identifier, declaration: ts.VariableDeclaration): ts.Expression | null => {
    if (!declaration.initializer || allIntrinsicTrustInvalidated || dynamicCodeCalleeExists()) return null
    const initial = unwrapErasedExpression(declaration.initializer)
    if (!ts.isIdentifier(initial)) return null
    const original = bindingOf(initial)
    const owner = ts.findAncestor(read.parent, ts.isFunctionLike)
    if (
      !original ||
      !ts.isParameter(original) ||
      !owner ||
      original.parent !== owner ||
      ts.findAncestor(declaration.parent, ts.isFunctionLike) !== owner ||
      !neverReassigned(original)
    )
      return null
    const observesArgumentCells = (node: ts.Node): boolean =>
      ts.isWithStatement(node) ||
      (ts.isIdentifier(node) && node.text === 'arguments') ||
      ts.forEachChild(node, observesArgumentCells) === true
    if (observesArgumentCells(owner)) return null
    for (let child: ts.Node = read; child !== owner; child = child.parent) {
      const block = child.parent
      if (!ts.isBlock(block) || !ts.isStatement(child)) continue
      const previous = block.statements[block.statements.indexOf(child) - 1]
      if (!previous || !ts.isExpressionStatement(previous)) continue
      const sequence = unwrapErasedExpression(previous.expression)
      if (!ts.isBinaryExpression(sequence) || sequence.operatorToken.kind !== ts.SyntaxKind.AmpersandAmpersandToken) continue
      const test = unwrapErasedExpression(sequence.left)
      const assignment = unwrapErasedExpression(sequence.right)
      if (
        !ts.isBinaryExpression(test) ||
        test.operatorToken.kind !== ts.SyntaxKind.EqualsEqualsEqualsToken ||
        !ts.isIdentifier(test.left) ||
        !ts.isIdentifier(test.right) ||
        !ts.isBinaryExpression(assignment) ||
        assignment.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
        !ts.isIdentifier(assignment.left) ||
        bindingOf(assignment.left) !== declaration ||
        !ts.isCallExpression(assignment.right)
      )
        continue
      const pair = [bindingOf(test.left), bindingOf(test.right)]
      if (!pair.includes(declaration) || !pair.includes(original)) continue
      const call = assignment.right
      const target = call.arguments[0]
      if (
        !target ||
        !ts.isObjectLiteralExpression(target) ||
        (!trustedObjectStatic(call.expression, 'assign') && directMutator(call.expression) !== 'Object.assign')
      )
        return null
      if (
        writesOf(declaration).some(
          (write) =>
            write.slot === 'whole' &&
            (ts.findAncestor(write.site, ts.isFunctionLike) !== owner ||
              (write.value !== declaration.initializer &&
                write.value !== call &&
                (write.value === null || !hasFreshLiteralIdentity(write.value))))
        )
      )
        return null
      return target
    }
    return null
  }
  // Two solvers over one rule: the reflective-definition question
  // `valueStoredJustBefore` asks about definition targets must not re-enter
  // the solver that is asking it, so the one answering it proves targets
  // without store-then-read reasoning -- strictly fewer origins, still sound.
  const watchedOrdinaryOrigin = process.env['GEA_DEBUG_ORDINARY_ORIGIN']
  const originRuleOf =
    (storedReads: boolean) =>
    (key: ts.Node): SeededOriginNode<ts.Node> => {
      const refused = { seed: false, admitted: false, dependencies: [] }
      const through = (dependencies: readonly ts.Node[]) => {
        if (storedReads && watchedOrdinaryOrigin && key.getText() === watchedOrdinaryOrigin)
          debugSite(key, `ordinary origin dependencies: ${dependencies.map((value) => value.getText()).join(', ')}`)
        return { seed: false, admitted: true, dependencies }
      }
      if (ts.isParameter(key)) {
        if (key.dotDotDotToken) return refused
        const values = enumeratedParameterValuesOf(key) ?? (storedReads ? directParameterArgumentUpperBoundOf(checker, flow, key) : null)
        if (values !== null) return through(values)
        if (
          storedReads &&
          !dynamicCodeCalleeExists() &&
          !tainted.surfaceKeys.every &&
          ts.isMethodDeclaration(key.parent) &&
          (ts.isIdentifier(key.parent.name) || ts.isStringLiteralLike(key.parent.name))
        ) {
          const methodName = key.parent.name.text
          const hostCallbackMethods = new Set([
            'then',
            'toString',
            'valueOf',
            'toJSON',
            'handleEvent',
            'next',
            'return',
            'throw',
            'get',
            'set'
          ])
          if (!hostCallbackMethods.has(methodName) && !tainted.surfaceKeys.names.has(methodName)) {
            const paramIndex = key.parent.parameters.indexOf(key)
            const methodArgs: ts.Expression[] = []
            let allDirectMethodCalls = true
            const scanMethodCalls = (node: ts.Node): void => {
              if (!allDirectMethodCalls || reachable.memberIsPruned(node)) return
              if (ts.isPropertyAccessExpression(node) && !ts.isPropertyAccessChain(node) && node.name.text === methodName) {
                const p = node.parent
                if (p && ts.isCallExpression(p) && p.expression === node && !p.arguments.some(ts.isSpreadElement)) {
                  const arg = p.arguments[paramIndex]
                  if (arg) methodArgs.push(arg)
                  return
                }
                // Ignore `.bind(...)` only if we also see its args; otherwise fail closed.
                allDirectMethodCalls = false
                return
              }
              ts.forEachChild(node, scanMethodCalls)
            }
            for (const file of files) if (!file.isDeclarationFile) for (const stmt of reachableStatementsOf(file)) scanMethodCalls(stmt)
            if (allDirectMethodCalls) return through(methodArgs)
          }
        }
        if (
          storedReads &&
          !dynamicCodeCalleeExists() &&
          !tainted.surfaceKeys.every &&
          ts.isFunctionDeclaration(key.parent) &&
          key.parent.name
        ) {
          const innerFn = key.parent
          const factoryFn = ts.findAncestor(innerFn.parent, ts.isFunctionLike)
          if (factoryFn && ts.isFunctionDeclaration(factoryFn) && factoryFn.name) {
            const innerRefsOk = flow.referencesToDeclaration(innerFn).every((ref) => {
              if (ref === innerFn.name) return true
              const p = ref.parent
              if (p && ts.isReturnStatement(p) && unwrapErasedExpression(p.expression!) === ref) return true
              if (p && ts.isPropertyAccessExpression(p) && p.expression === ref && p.name.text === 'prototype') return true
              return false
            })
            if (innerRefsOk) {
              const paramIndex = innerFn.parameters.indexOf(key)
              const ctorArgs: ts.Expression[] = []
              const worklist: ts.VariableDeclaration[] = []
              const seenVars = new Set<ts.VariableDeclaration>()
              let factoryOk = true
              for (const fRef of flow.referencesToDeclaration(factoryFn)) {
                if (fRef === factoryFn.name) continue
                const call = fRef.parent
                if (!call || !ts.isCallExpression(call) || call.expression !== fRef) {
                  factoryOk = false
                  break
                }
                const vDecl = call.parent
                if (!vDecl || !ts.isVariableDeclaration(vDecl) || vDecl.initializer !== call || !neverReassigned(vDecl)) {
                  factoryOk = false
                  break
                }
                if (!seenVars.has(vDecl)) {
                  seenVars.add(vDecl)
                  worklist.push(vDecl)
                }
              }
              while (factoryOk && worklist.length > 0) {
                const vDecl = worklist.pop()!
                for (const vRef of flow.referencesToDeclaration(vDecl)) {
                  if (vRef === vDecl.name) continue
                  const p = vRef.parent
                  if (
                    p &&
                    (ts.isNewExpression(p) || ts.isCallExpression(p)) &&
                    p.expression === vRef &&
                    !(p.arguments && p.arguments.some(ts.isSpreadElement))
                  ) {
                    const arg = p.arguments?.[paramIndex]
                    if (arg) ctorArgs.push(arg)
                    continue
                  }
                  if (p && ts.isVariableDeclaration(p) && p.initializer === vRef) {
                    if (!seenVars.has(p)) {
                      seenVars.add(p)
                      worklist.push(p)
                    }
                    continue
                  }
                  if (
                    p &&
                    ts.isBinaryExpression(p) &&
                    p.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
                    unwrapErasedExpression(p.right) === vRef &&
                    ts.isIdentifier(unwrapErasedExpression(p.left))
                  ) {
                    const alias = bindingOf(unwrapErasedExpression(p.left))
                    if (alias && ts.isVariableDeclaration(alias)) {
                      if (!seenVars.has(alias)) {
                        seenVars.add(alias)
                        worklist.push(alias)
                      }
                      continue
                    }
                  }
                  if (
                    p &&
                    ts.isBinaryExpression(p) &&
                    p.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
                    unwrapErasedExpression(p.left) === vRef
                  )
                    continue
                  factoryOk = false
                  break
                }
              }
              if (factoryOk && seenVars.size > 0) return through(ctorArgs)
            }
          }
          // Direct calls and `.bind(thisArg, arg0, ...)` calls that permanently fix `paramIndex`.
          {
            const fn = key.parent
            const paramIndex = fn.parameters.indexOf(key)
            const collectedArgs: ts.Expression[] = []
            const aliasWorklist: ts.VariableDeclaration[] = []
            const seenAliases = new Set<ts.VariableDeclaration>()
            let allBoundOrDirect = true
            let sawAny = false
            const visitRef = (ref: ts.Node): void => {
              const p = ref.parent
              if (p && ts.isCallExpression(p) && p.expression === ref && !p.arguments.some(ts.isSpreadElement)) {
                sawAny = true
                const arg = p.arguments[paramIndex]
                if (arg) collectedArgs.push(arg)
                return
              }
              if (
                p &&
                ts.isPropertyAccessExpression(p) &&
                !ts.isPropertyAccessChain(p) &&
                p.expression === ref &&
                p.name.text === 'bind' &&
                p.parent &&
                ts.isCallExpression(p.parent) &&
                p.parent.expression === p &&
                !p.parent.arguments.some(ts.isSpreadElement) &&
                1 + paramIndex < p.parent.arguments.length
              ) {
                sawAny = true
                collectedArgs.push(p.parent.arguments[1 + paramIndex]!)
                return
              }
              if (p && ts.isVariableDeclaration(p) && p.initializer === ref) {
                if (!seenAliases.has(p)) {
                  seenAliases.add(p)
                  aliasWorklist.push(p)
                }
                return
              }
              if (
                p &&
                ts.isBinaryExpression(p) &&
                p.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
                unwrapErasedExpression(p.right) === ref &&
                ts.isIdentifier(unwrapErasedExpression(p.left))
              ) {
                const alias = bindingOf(unwrapErasedExpression(p.left))
                if (alias && ts.isVariableDeclaration(alias)) {
                  if (!seenAliases.has(alias)) {
                    seenAliases.add(alias)
                    aliasWorklist.push(alias)
                  }
                  return
                }
              }
              if (
                p &&
                ts.isBinaryExpression(p) &&
                p.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
                unwrapErasedExpression(p.left) === ref
              )
                return
              if (
                p &&
                ((ts.isBinaryExpression(p) &&
                  (p.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken ||
                    p.operatorToken.kind === ts.SyntaxKind.BarBarToken ||
                    p.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken ||
                    p.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsEqualsToken ||
                    p.operatorToken.kind === ts.SyntaxKind.EqualsEqualsToken ||
                    p.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsToken) &&
                  unwrapErasedExpression(p.left) === ref) ||
                  (ts.isPrefixUnaryExpression(p) && p.operator === ts.SyntaxKind.ExclamationToken) ||
                  (ts.isIfStatement(p) && unwrapErasedExpression(p.expression) === ref))
              )
                return
              if (
                p &&
                ts.isCallExpression(p) &&
                p.arguments.includes(ref as ts.Expression) &&
                !p.arguments.some(ts.isSpreadElement) &&
                ts.isIdentifier(unwrapErasedExpression(p.expression))
              ) {
                const helperFn = bindingOf(unwrapErasedExpression(p.expression))
                const cbIdx = p.arguments.indexOf(ref as ts.Expression)
                if (
                  helperFn &&
                  ts.isFunctionDeclaration(helperFn) &&
                  cbIdx >= 0 &&
                  cbIdx < helperFn.parameters.length &&
                  !helperFn.parameters[cbIdx]!.dotDotDotToken
                ) {
                  const cbParam = helperFn.parameters[cbIdx]!
                  const forwardedArgs: ts.Expression[] = []
                  let helperOk = true
                  let sawInvoke = false
                  for (const hRef of flow.referencesToDeclaration(cbParam)) {
                    if (hRef === cbParam.name) continue
                    const hp = hRef.parent
                    if (hp && ts.isCallExpression(hp) && hp.expression === hRef && !hp.arguments.some(ts.isSpreadElement)) {
                      sawInvoke = true
                      const fwd = hp.arguments[paramIndex]
                      if (!fwd) continue
                      const fwdInner = unwrapErasedExpression(fwd)
                      if (ts.isIdentifier(fwdInner)) {
                        const fwdDecl = bindingOf(fwdInner)
                        const fwdIdx =
                          fwdDecl && ts.isParameter(fwdDecl) && fwdDecl.parent === helperFn ? helperFn.parameters.indexOf(fwdDecl) : -1
                        if (fwdIdx >= 0 && !helperFn.parameters[fwdIdx]!.dotDotDotToken) {
                          const outerArg = p.arguments[fwdIdx]
                          if (outerArg) forwardedArgs.push(outerArg)
                          continue
                        }
                      }
                      forwardedArgs.push(fwd)
                      continue
                    }
                    // Allow recursive self-forwarding `helperFn(..., cbParam, ...)` preserving `cbIdx` and all other params.
                    if (
                      hp &&
                      ts.isCallExpression(hp) &&
                      hp.arguments[cbIdx] === hRef &&
                      ts.isIdentifier(unwrapErasedExpression(hp.expression)) &&
                      bindingOf(unwrapErasedExpression(hp.expression)) === helperFn
                    )
                      continue
                    helperOk = false
                    break
                  }
                  if (helperOk && sawInvoke) {
                    sawAny = true
                    collectedArgs.push(...forwardedArgs)
                    return
                  }
                }
              }
              allBoundOrDirect = false
            }
            for (const ref of flow.referencesToDeclaration(fn)) {
              if (!allBoundOrDirect) break
              if (ref === fn.name) continue
              visitRef(ref)
            }
            while (allBoundOrDirect && aliasWorklist.length > 0) {
              const alias = aliasWorklist.pop()!
              for (const ref of flow.referencesToDeclaration(alias)) {
                if (!allBoundOrDirect) break
                if (ref === alias.name) continue
                visitRef(ref)
              }
            }
            if (allBoundOrDirect && sawAny) return through(collectedArgs)
          }
        }
        if (
          storedReads &&
          !dynamicCodeCalleeExists() &&
          !tainted.surfaceKeys.every &&
          (ts.isFunctionExpression(key.parent) || ts.isArrowFunction(key.parent)) &&
          key.parent.parameters.indexOf(key) === 0
        ) {
          const cb = key.parent
          const call = cb.parent
          if (
            call &&
            ts.isCallExpression(call) &&
            call.arguments[0] === cb &&
            ts.isPropertyAccessExpression(unwrapErasedExpression(call.expression)) &&
            !ts.isPropertyAccessChain(unwrapErasedExpression(call.expression))
          ) {
            const forEachAccess = unwrapErasedExpression(call.expression) as ts.PropertyAccessExpression
            if (forEachAccess.name.text === 'forEach') {
              const recv = unwrapErasedExpression(forEachAccess.expression)
              if (ts.isIdentifier(recv)) {
                const setDecl = bindingOf(recv)
                if (setDecl && ts.isVariableDeclaration(setDecl) && setDecl.initializer && neverReassigned(setDecl)) {
                  const init = unwrapErasedExpression(setDecl.initializer)
                  if (
                    ts.isNewExpression(init) &&
                    ts.isIdentifier(unwrapErasedExpression(init.expression)) &&
                    (unwrapErasedExpression(init.expression) as ts.Identifier).text === 'Set' &&
                    (!init.arguments || init.arguments.length === 0)
                  ) {
                    const added: ts.Expression[] = []
                    let setOk = true
                    for (const ref of flow.referencesToDeclaration(setDecl)) {
                      if (ref === setDecl.name) continue
                      const p = ref.parent
                      if (
                        p &&
                        ts.isPropertyAccessExpression(p) &&
                        !ts.isPropertyAccessChain(p) &&
                        p.expression === ref &&
                        p.parent &&
                        ts.isCallExpression(p.parent) &&
                        p.parent.expression === p
                      ) {
                        const m = p.name.text
                        if (m === 'add' && p.parent.arguments.length >= 1) {
                          added.push(p.parent.arguments[0]!)
                          continue
                        }
                        if (m === 'has' || m === 'forEach' || m === 'delete' || m === 'clear') continue
                      }
                      if (p && ts.isPropertyAccessExpression(p) && p.expression === ref && p.name.text === 'size') continue
                      setOk = false
                      break
                    }
                    if (setOk) {
                      retainRequirements(call, [{ intrinsic: 'Set', prototypeKeys: { names: ['add', 'forEach'] }, location: call }])
                      return through(added)
                    }
                  }
                }
              }
            }
          }
        }
        if (storedReads && watchedOrdinaryOrigin && key.name.getText() === watchedOrdinaryOrigin)
          debugSite(key, 'ordinary origin refused: callers could not be enumerated')
        return refused
      }
      if (ts.isVariableDeclaration(key)) {
        const values: ts.Expression[] = []
        const writes = writesOf(key).filter((write) => write.slot === 'whole')
        if (writes.length === 0) return refused
        for (const write of writes) {
          if (write.edge === 'compound-assignment') continue
          if (
            write.value === null ||
            (write.edge !== 'declaration-initializer' && write.edge !== 'identifier-assignment' && write.edge !== 'logical-assignment')
          )
            return refused
          values.push(write.value)
        }
        return through(values)
      }
      if (!ts.isExpression(key)) return refused
      const current = unwrapErasedExpression(key)
      if (
        ts.isObjectLiteralExpression(current) ||
        ts.isArrayLiteralExpression(current) ||
        ts.isFunctionExpression(current) ||
        ts.isArrowFunction(current) ||
        ts.isClassExpression(current) ||
        ts.isRegularExpressionLiteral(current)
      )
        return { seed: true, admitted: true, dependencies: [] }
      if (
        isVacuousOrigin(flow, current) ||
        ts.isStringLiteralLike(current) ||
        ts.isTemplateExpression(current) ||
        ts.isNumericLiteral(current) ||
        ts.isBigIntLiteral(current) ||
        ts.isTypeOfExpression(current) ||
        current.kind === ts.SyntaxKind.TrueKeyword ||
        current.kind === ts.SyntaxKind.FalseKeyword ||
        ts.isPrefixUnaryExpression(current) ||
        ts.isTypeOfExpression(current) ||
        ts.isVoidExpression(current)
      )
        return through([])
      if (storedReads) {
        const primitiveFlags =
          ts.TypeFlags.StringLike |
          ts.TypeFlags.NumberLike |
          ts.TypeFlags.BooleanLike |
          ts.TypeFlags.BigIntLike |
          ts.TypeFlags.ESSymbolLike |
          ts.TypeFlags.Null |
          ts.TypeFlags.Undefined |
          ts.TypeFlags.Void |
          ts.TypeFlags.Never
        const isPurePrimitive = (t: ts.Type): boolean =>
          t.isUnion() ? t.types.length > 0 && t.types.every(isPurePrimitive) : (t.flags & primitiveFlags) !== 0
        // A formal's annotation cannot certify an unknown actual argument.
        // Let the parameter origin walk inspect every caller below.
        if (isPurePrimitive(publishedTypeAt(current))) {
          const binding = ts.isIdentifier(current) ? bindingOf(current) : null
          if (!binding || !ts.isParameter(binding)) return through([])
        }
      }
      if (ts.isConditionalExpression(current)) return through([current.whenTrue, current.whenFalse])
      if (ts.isBinaryExpression(current)) {
        const operator = current.operatorToken.kind
        if (
          operator === ts.SyntaxKind.QuestionQuestionToken ||
          operator === ts.SyntaxKind.BarBarToken ||
          operator === ts.SyntaxKind.AmpersandAmpersandToken
        )
          return through([current.left, current.right])
        if (operator === ts.SyntaxKind.CommaToken || operator === ts.SyntaxKind.EqualsToken) return through([current.right])
        // Coercion can execute code, but no normally completed operation in
        // this set forwards its operand's object identity to the result.
        if (primitiveBinaryResults.has(operator)) return through([])
        return refused
      }
      const allOwnReturnExpressionsOf = (fn: ts.FunctionLikeDeclaration): readonly ts.Expression[] | null => {
        if (fn.asteriskToken || fn.modifiers?.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword) || !fn.body) return null
        if (!ts.isBlock(fn.body)) return [fn.body]
        const results: ts.Expression[] = []
        const scan = (node: ts.Node): void => {
          if (ts.isFunctionLike(node) && node !== fn) return
          if (ts.isReturnStatement(node)) {
            if (node.expression) results.push(node.expression)
            return
          }
          ts.forEachChild(node, scan)
        }
        scan(fn.body)
        return results
      }
      const commaAssignedBefore = (ident: ts.Identifier, decl: ts.Node): ts.Expression | null => {
        const owner = ts.findAncestor(ident, ts.isFunctionLike)
        const idStart = ident.getStart()
        const idEnd = ident.getEnd()
        const containsId = (n: ts.Node): boolean => n.getStart() <= idStart && n.getEnd() >= idEnd
        const extractAssignRhs = (expr: ts.Expression): ts.Expression | null => {
          const inner = unwrapErasedExpression(expr)
          if (ts.isBinaryExpression(inner)) {
            if (inner.operatorToken.kind === ts.SyntaxKind.CommaToken) {
              return extractAssignRhs(inner.right) ?? extractAssignRhs(inner.left)
            }
            if (inner.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
              const lhs = unwrapErasedExpression(inner.left)
              if (ts.isIdentifier(lhs) && bindingOf(lhs) === decl) return inner.right
              return extractAssignRhs(inner.right)
            }
          }
          return null
        }
        for (let cursor: ts.Node | undefined = ident.parent; cursor && cursor !== owner; cursor = cursor.parent) {
          if (ts.isBinaryExpression(cursor) && cursor.operatorToken.kind === ts.SyntaxKind.CommaToken && containsId(cursor.right)) {
            const rhs = extractAssignRhs(cursor.left)
            if (rhs !== null && !bindingReassignedBeforeInBranch(cursor.right, decl, ident)) return rhs
          }
        }
        return null
      }
      if (ts.isCallExpression(current)) {
        if (trustedObjectStatic(current.expression, 'create') || trustedJsonParseWithoutReviver(current))
          return { seed: true, admitted: true, dependencies: [] }
        const callee = unwrapErasedExpression(current.expression)
        if (storedReads && !dynamicCodeCalleeExists() && !tainted.surfaceKeys.every) {
          if (
            ts.isIdentifier(callee) &&
            (callee.text === 'Error' ||
              callee.text === 'TypeError' ||
              callee.text === 'RangeError' ||
              callee.text === 'SyntaxError' ||
              callee.text === 'ReferenceError' ||
              callee.text === 'URIError' ||
              callee.text === 'EvalError' ||
              callee.text === 'Array') &&
            !trustSeed.names.has(callee.text)
          ) {
            const sym = checker.getSymbolAtLocation(callee)
            if (sym?.declarations?.every((d) => d.getSourceFile().isDeclarationFile)) {
              return { seed: true, admitted: true, dependencies: [] }
            }
          }
          // A detached read can have no callable source in a closed
          // module inventory. Do not treat ambient members or members
          // recovered by the binding census as absent.
          if (ts.isIdentifier(callee) && statedModuleSetOf(flow)) {
            const local = bindingOf(callee)
            if (local && ts.isVariableDeclaration(local) && local.initializer && neverReassigned(local)) {
              const read = unwrapErasedExpression(local.initializer)
              if (
                ts.isPropertyAccessExpression(read) &&
                !ts.isPropertyAccessChain(read) &&
                !memberSymbolOf(read) &&
                !checker.getPropertyOfType(checker.getNonNullableType(publishedTypeAt(read.expression)), read.name.text) &&
                isGloballyAbsentProperty(read.name.text)
              ) {
                retainRequirements(current, [
                  {
                    intrinsic: 'Object',
                    prototypeKeys: { names: [read.name.text] },
                    prototypeAbsentNames: [read.name.text],
                    location: current
                  }
                ])
                return through([])
              }
            }
          }
          // A method missing from local declarations can still be supplied
          // by an external receiver. Only an authenticated absent callee
          // proves that this call cannot return a value.
          if (ts.isPropertyAccessExpression(callee) && !trustSeed.rejectedCallableProofs.has(current)) {
            const proof = invocationLedger.capture(() => sourceValueSessionOf(checker, flow).absentNativeCallee(callee))
            if (proof.value) {
              retainRequirements(current, proof.requirements)
              return through([])
            }
          }
          if (ts.isPropertyAccessExpression(callee) && !ts.isPropertyAccessChain(callee) && callee.name.text === 'call') {
            const fnExpr = unwrapErasedExpression(callee.expression)
            let fieldRead: ts.PropertyAccessExpression | null = null
            if (ts.isPropertyAccessExpression(fnExpr) && !ts.isPropertyAccessChain(fnExpr)) {
              fieldRead = fnExpr
            } else if (ts.isIdentifier(fnExpr)) {
              const d = bindingOf(fnExpr)
              if (d && (ts.isVariableDeclaration(d) || ts.isParameter(d))) {
                const reach =
                  commaAssignedBefore(fnExpr, d) ??
                  sequencedBindingValueOf(flow, fnExpr, d) ??
                  dominatingBindingValueOf(flow, fnExpr, d) ??
                  (ts.isVariableDeclaration(d) &&
                  d.initializer &&
                  !bindingReassignedBeforeInBranch(ts.findAncestor(fnExpr, ts.isFunctionLike) ?? fnExpr.getSourceFile(), d, fnExpr)
                    ? d.initializer
                    : null)
                if (reach) {
                  const rInner = unwrapErasedExpression(reach)
                  if (ts.isPropertyAccessExpression(rInner) && !ts.isPropertyAccessChain(rInner)) fieldRead = rInner
                }
              }
            }
            if (fieldRead) {
              const fieldKey = fieldRead.name.text
              const fieldWrites = programWideNonAmbientFieldValuesOf(fieldKey, fieldRead)
              if (fieldWrites !== null) {
                const session = sourceValueSessionOf(checker, flow)
                const callReturnExprs: ts.Expression[] = []
                let allCallablesResolved = true
                const callReadTag = switchTagRestrictionOf(fieldRead.expression, fieldRead)
                for (const w of fieldWrites) {
                  if (
                    callReadTag !== null &&
                    w.parent &&
                    ts.isPropertyAssignment(w.parent) &&
                    w.parent.initializer === w &&
                    ts.isObjectLiteralExpression(w.parent.parent)
                  ) {
                    const objLit = w.parent.parent
                    const hasTagProp = objLit.properties.some(
                      (p) =>
                        (ts.isPropertyAssignment(p) || ts.isShorthandPropertyAssignment(p)) &&
                        (ts.isIdentifier(p.name) || ts.isStringLiteralLike(p.name)) &&
                        p.name.text === callReadTag.tagKey
                    )
                    if (!hasTagProp) continue
                  }
                  const wOwner = ts.findAncestor(w, ts.isFunctionLike)
                  if (wOwner && ts.isFunctionExpression(wOwner)) {
                    const unentered = invocationLedger.capture(() => (session.privateCallablePublicationIsUnentered(wOwner) ? true : null))
                    if (unentered.value === true) {
                      retainRequirements(w, unentered.requirements)
                      continue
                    }
                    const deadReqs = methodPropertyIsUnenteredShared(wOwner)
                    if (deadReqs !== null) {
                      if (deadReqs.length > 0)
                        retainRequirements(w, [
                          {
                            intrinsic: 'Object',
                            prototypeKeys: { names: [...new Set(deadReqs)] },
                            prototypeAbsentNames: [...new Set(deadReqs)],
                            location: w
                          }
                        ])
                      continue
                    }
                  }
                  let wExpr = unwrapErasedExpression(w)
                  if (ts.isIdentifier(wExpr)) {
                    const wd = bindingOf(wExpr)
                    if (wd && (ts.isVariableDeclaration(wd) || ts.isParameter(wd))) {
                      const wReach =
                        commaAssignedBefore(wExpr, wd) ??
                        sequencedBindingValueOf(flow, wExpr, wd) ??
                        dominatingBindingValueOf(flow, wExpr, wd) ??
                        (ts.isVariableDeclaration(wd) && wd.initializer && neverReassigned(wd) ? wd.initializer : null)
                      if (wReach) wExpr = unwrapErasedExpression(wReach)
                    }
                  }
                  if (
                    ts.isObjectLiteralExpression(wExpr) ||
                    ts.isArrayLiteralExpression(wExpr) ||
                    ts.isNumericLiteral(wExpr) ||
                    ts.isStringLiteralLike(wExpr) ||
                    wExpr.kind === ts.SyntaxKind.NullKeyword ||
                    wExpr.kind === ts.SyntaxKind.UndefinedKeyword ||
                    wExpr.kind === ts.SyntaxKind.TrueKeyword ||
                    wExpr.kind === ts.SyntaxKind.FalseKeyword ||
                    (ts.isPropertyAccessExpression(wExpr) && !ts.isPropertyAccessChain(wExpr) && wExpr.name.text === fieldKey)
                  )
                    continue
                  if (ts.isFunctionExpression(wExpr) || ts.isArrowFunction(wExpr) || ts.isFunctionDeclaration(wExpr)) {
                    const rets = allOwnReturnExpressionsOf(wExpr)
                    if (rets === null) {
                      allCallablesResolved = false
                      break
                    }
                    callReturnExprs.push(...rets)
                    continue
                  }
                  if (process.env['GEA_DEBUG_ORDINARY_ORIGIN']) {
                    process.stderr.write(`[CALL-FIELD] ${current.getText()} field=${fieldKey} rejected w=${wExpr.getText().slice(0, 80)}\n`)
                  }
                  allCallablesResolved = false
                  break
                }
                if (allCallablesResolved) {
                  retainRequirements(current, [
                    { intrinsic: 'Function', prototypeKeys: { names: ['call'] }, location: current },
                    { intrinsic: 'Object', prototypeKeys: { names: [fieldKey] }, prototypeAbsentNames: [fieldKey], location: current }
                  ])
                  return through(callReturnExprs)
                }
              }
            }
          }
          if (ts.isPropertyAccessExpression(callee) && !ts.isPropertyAccessChain(callee) && callee.name.text === 'get') {
            const resolveMapProp = (expr: ts.Expression): string | null => {
              const inner = unwrapErasedExpression(expr)
              if (ts.isPropertyAccessExpression(inner) && !ts.isPropertyAccessChain(inner)) return inner.name.text
              if (ts.isIdentifier(inner)) {
                const d = bindingOf(inner)
                if (d && (ts.isVariableDeclaration(d) || ts.isParameter(d))) {
                  const reach =
                    commaAssignedBefore(inner, d) ??
                    sequencedBindingValueOf(flow, inner, d) ??
                    dominatingBindingValueOf(flow, inner, d) ??
                    (ts.isVariableDeclaration(d) &&
                    d.initializer &&
                    !bindingReassignedBeforeInBranch(ts.findAncestor(inner, ts.isFunctionLike) ?? inner.getSourceFile(), d, inner)
                      ? d.initializer
                      : null)
                  if (reach) {
                    const rInner = unwrapErasedExpression(reach)
                    if (ts.isPropertyAccessExpression(rInner) && !ts.isPropertyAccessChain(rInner)) return rInner.name.text
                  }
                }
              }
              return null
            }
            const mapProp = resolveMapProp(callee.expression)
            if (mapProp && !tainted.surfaceKeys.names.has(mapProp) && !isDeclaredInDeclarationFiles(mapProp)) {
              ensureProgramFieldWriteValues()
              const mapWrites = programFieldWriteValues.get(mapProp) ?? []
              const allNewMap =
                mapWrites.length > 0 &&
                mapWrites.every((e) => {
                  const v = unwrapErasedExpression(e.value)
                  return (
                    ts.isNewExpression(v) &&
                    ts.isIdentifier(unwrapErasedExpression(v.expression)) &&
                    (unwrapErasedExpression(v.expression) as ts.Identifier).text === 'Map'
                  )
                })
              if (allNewMap) {
                const mapValues: ts.Expression[] = []
                let mapFieldOk = true
                const inspectMapAlias = (aliasDecl: ts.Node): void => {
                  for (const ref of flow.referencesToDeclaration(aliasDecl)) {
                    if (ts.isVariableDeclaration(aliasDecl) && ref === aliasDecl.name) continue
                    const p = ref.parent
                    if (
                      ts.isPropertyAccessExpression(p) &&
                      p.expression === ref &&
                      ts.isCallExpression(p.parent) &&
                      p.parent.expression === p
                    ) {
                      const m = p.name.text
                      if (m === 'set' && p.parent.arguments.length >= 2) {
                        mapValues.push(p.parent.arguments[1]!)
                        continue
                      }
                      if (m === 'get' || m === 'has' || m === 'delete' || m === 'clear') continue
                    }
                    if (
                      ts.isBinaryExpression(p) &&
                      p.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
                      unwrapErasedExpression(p.left) === ref
                    )
                      continue
                    // Ignore uses after `aliasDecl` was reassigned in a different branch/statement (e.g. reused `var currentProps`).
                    if (ts.isPropertyAccessExpression(p) && p.expression === ref) continue
                    if (
                      ts.isBinaryExpression(p) &&
                      (p.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken ||
                        p.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsEqualsToken ||
                        p.operatorToken.kind === ts.SyntaxKind.EqualsEqualsToken ||
                        p.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsToken ||
                        p.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken ||
                        p.operatorToken.kind === ts.SyntaxKind.BarBarToken)
                    )
                      continue
                  }
                }
                const scanMapReads = (node: ts.Node): void => {
                  if (!mapFieldOk || reachable.memberIsPruned(node)) return
                  if (ts.isPropertyAccessExpression(node) && !ts.isPropertyAccessChain(node) && node.name.text === mapProp) {
                    const p = node.parent
                    if (p && ts.isVariableDeclaration(p) && p.initializer === node) {
                      inspectMapAlias(p)
                    } else if (
                      p &&
                      ts.isBinaryExpression(p) &&
                      p.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
                      unwrapErasedExpression(p.right) === node &&
                      ts.isIdentifier(unwrapErasedExpression(p.left))
                    ) {
                      const d = bindingOf(unwrapErasedExpression(p.left))
                      if (d) inspectMapAlias(d)
                      else mapFieldOk = false
                    } else if (
                      p &&
                      ts.isPropertyAccessExpression(p) &&
                      p.expression === node &&
                      ts.isCallExpression(p.parent) &&
                      p.parent.expression === p
                    ) {
                      if (p.name.text === 'set' && p.parent.arguments.length >= 2) mapValues.push(p.parent.arguments[1]!)
                      else if (p.name.text !== 'get' && p.name.text !== 'has' && p.name.text !== 'delete') mapFieldOk = false
                    } else {
                      mapFieldOk = false
                    }
                    return
                  }
                  ts.forEachChild(node, scanMapReads)
                }
                for (const file of files) if (!file.isDeclarationFile) for (const stmt of reachableStatementsOf(file)) scanMapReads(stmt)
                if (mapFieldOk && mapValues.length > 0) {
                  retainRequirements(current, [
                    { intrinsic: 'Map', prototypeKeys: { names: ['get', 'set'] }, location: current },
                    { intrinsic: 'Object', prototypeKeys: { names: [mapProp] }, prototypeAbsentNames: [mapProp], location: current }
                  ])
                  return through(mapValues)
                }
              }
            }
            // Local or factory-returned `new Map()` whose `.set(k, v)` writes are all visible.
            const factoryMapValues = ((): readonly ts.Expression[] | null => {
              const collected: ts.Expression[] = []
              const visitedDecls = new Set<ts.Node>()
              const inspectLocalMapVar = (decl: ts.VariableDeclaration, allowReturn: boolean): boolean => {
                if (!decl.initializer || !neverReassigned(decl)) return false
                const init = unwrapErasedExpression(decl.initializer)
                if (
                  !ts.isNewExpression(init) ||
                  !ts.isIdentifier(unwrapErasedExpression(init.expression)) ||
                  (unwrapErasedExpression(init.expression) as ts.Identifier).text !== 'Map' ||
                  (init.arguments && init.arguments.length > 0)
                )
                  return false
                for (const ref of flow.referencesToDeclaration(decl)) {
                  if (ref === decl.name) continue
                  const p = ref.parent
                  if (
                    ts.isPropertyAccessExpression(p) &&
                    p.expression === ref &&
                    ts.isCallExpression(p.parent) &&
                    p.parent.expression === p
                  ) {
                    const m = p.name.text
                    if (m === 'set' && p.parent.arguments.length >= 2) {
                      collected.push(p.parent.arguments[1]!)
                      continue
                    }
                    if (m === 'get' || m === 'has' || m === 'delete' || m === 'clear' || m === 'forEach') continue
                  }
                  if (allowReturn && ts.isReturnStatement(p) && unwrapErasedExpression(p.expression!) === ref) continue
                  return false
                }
                return true
              }
              const traceMapExpr = (expr: ts.Expression, depth: number): boolean => {
                if (depth > 4) return false
                const inner = unwrapErasedExpression(expr)
                if (ts.isCallExpression(inner) && ts.isIdentifier(unwrapErasedExpression(inner.expression))) {
                  const factory = bindingOf(unwrapErasedExpression(inner.expression))
                  if (!factory || !ts.isFunctionDeclaration(factory)) return false
                  const rets = allOwnReturnExpressionsOf(factory)
                  if (!rets || rets.length === 0) return false
                  for (const ret of rets) {
                    const rInner = unwrapErasedExpression(ret)
                    if (!ts.isIdentifier(rInner)) return false
                    const rDecl = bindingOf(rInner)
                    if (!rDecl || !ts.isVariableDeclaration(rDecl) || !inspectLocalMapVar(rDecl, true)) return false
                  }
                  return true
                }
                if (ts.isIdentifier(inner)) {
                  const decl = bindingOf(inner)
                  if (!decl) return false
                  if (visitedDecls.has(decl)) return true
                  visitedDecls.add(decl)
                  if (ts.isVariableDeclaration(decl) && inspectLocalMapVar(decl, false)) return true
                  if (ts.isVariableDeclaration(decl) || ts.isParameter(decl)) {
                    const reach =
                      commaAssignedBefore(inner, decl) ??
                      sequencedBindingValueOf(flow, inner, decl) ??
                      dominatingBindingValueOf(flow, inner, decl) ??
                      (ts.isVariableDeclaration(decl) && decl.initializer && neverReassigned(decl) ? decl.initializer : null)
                    if (reach) {
                      // Ensure no `.set(...)` on `decl` after `reach` adds unseen values.
                      for (const ref of flow.referencesToDeclaration(decl)) {
                        if (ts.isVariableDeclaration(decl) && ref === decl.name) continue
                        const p = ref.parent
                        if (
                          ts.isPropertyAccessExpression(p) &&
                          p.expression === ref &&
                          p.name.text === 'set' &&
                          ts.isCallExpression(p.parent) &&
                          p.parent.expression === p
                        ) {
                          if (p.parent.arguments.length >= 2) collected.push(p.parent.arguments[1]!)
                          else return false
                        }
                      }
                      return traceMapExpr(reach, depth + 1)
                    }
                    if (ts.isParameter(decl) && !decl.dotDotDotToken && ts.isFunctionDeclaration(decl.parent) && decl.parent.name) {
                      const fn = decl.parent
                      const paramIdx = fn.parameters.indexOf(decl)
                      for (const ref of flow.referencesToDeclaration(decl)) {
                        const p = ref.parent
                        if (
                          ts.isPropertyAccessExpression(p) &&
                          p.expression === ref &&
                          p.name.text === 'set' &&
                          ts.isCallExpression(p.parent) &&
                          p.parent.expression === p
                        ) {
                          if (p.parent.arguments.length >= 2) collected.push(p.parent.arguments[1]!)
                          else return false
                        }
                      }
                      const refs = flow.referencesToDeclaration(fn)
                      let sawNonSelf = false
                      for (const ref of refs) {
                        if (ref === fn.name) continue
                        const p = ref.parent
                        if (!p || !ts.isCallExpression(p) || p.expression !== ref || p.arguments.some(ts.isSpreadElement)) return false
                        const arg = p.arguments[paramIdx]
                        if (!arg) return false
                        const argInner = unwrapErasedExpression(arg)
                        if (ts.isIdentifier(argInner) && bindingOf(argInner) === decl) continue
                        sawNonSelf = true
                        if (!traceMapExpr(arg, depth + 1)) return false
                      }
                      return sawNonSelf
                    }
                  }
                }
                return false
              }
              return traceMapExpr(callee.expression, 0) && collected.length > 0 ? collected : null
            })()
            if (factoryMapValues !== null) {
              retainRequirements(current, [{ intrinsic: 'Map', prototypeKeys: { names: ['get', 'set'] }, location: current }])
              return through(factoryMapValues)
            }
          }
        }
        const symbol = ts.isIdentifier(callee)
          ? actualSymbol(checker.getSymbolAtLocation(callee))
          : ts.isPropertyAccessExpression(callee) || ts.isElementAccessExpression(callee)
            ? (memberSymbolOf(callee) ?? freshNativeMemberOf(callee))
            : null
        if (
          symbolReturnsFreshOrdinaryObject(symbol ?? undefined) &&
          callablePublishesRepresentation(callee, false, 'native', new Set(), checker.getResolvedSignature(current)?.declaration)
        )
          return { seed: true, admitted: true, dependencies: [] }
        // A normal call through an erased receiver can use the closed
        // method inventory only for provider-owned declarations. A spelling
        // in an ambient interface alone supplies no host contract.
        if (
          ts.isPropertyAccessExpression(callee) &&
          !ts.isPropertyAccessChain(callee) &&
          !trustSeed.rejectedCallableProofs.has(current) &&
          !dynamicCodeCalleeExists() &&
          exclusiveFreshNativeMember(callee.name.text, storedReads)
        ) {
          retainRequirements(current, [
            {
              intrinsic: 'Object',
              prototypeKeys: { names: [callee.name.text] },
              prototypeAbsentNames: [callee.name.text],
              location: current
            }
          ])
          return { seed: true, admitted: true, dependencies: [] }
        }
        if (!trustSeed.rejectedCallableProofs.has(current)) {
          const proof = invocationLedger.capture(() => {
            const session = sourceValueSessionOf(checker, flow)
            // Ordinary native lookups provide receiver origin for writes.
            // The definition walk still requires a fresh target.
            return session.nativeFactoryAllocationOf(current) || (storedReads && session.nativeOrdinaryLookupOf(current))
          })
          if (proof.value) {
            retainRequirements(current, proof.requirements)
            return { seed: true, admitted: true, dependencies: [] }
          }
        }
        const target = current.arguments[0]
        if (trustedObjectStatic(current.expression, 'assign') && target && !ts.isSpreadElement(target)) return through([target])
        const fact = sourceFrameOwnedCalls.has(current) ? sourceInvocationFacts.get(current) : undefined
        if (traceOrdinaryOrigin && !fact && (ts.isPropertyAccessExpression(callee) || ts.isElementAccessExpression(callee))) {
          const receiver = unwrapErasedExpression(callee.expression)
          const declaration = ts.isIdentifier(receiver) ? bindingOf(receiver) : null
          const inputs = declaration ? writesOf(declaration).filter((write) => write.slot === 'whole' && write.value !== null) : []
          debugSite(
            callee,
            `ordinary origin call receiver: ${checker.typeToString(checker.getTypeAtLocation(callee.expression))}; ` +
              `census input type ${checker.typeToString(publishedTypeAt(callee.expression))}; ` +
              `member ${symbol?.getName() ?? 'unresolved'}; native result contract ${symbolReturnsFreshOrdinaryObject(symbol ?? undefined)}; ` +
              `inputs ${inputs.map((write) => write.value!.getText().replace(/\s+/g, ' ').slice(0, 140)).join(', ')}`
          )
          if (process.env['GEA_DEBUG_ORDINARY_INPUT_FRAMES']) {
            for (const input of inputs) {
              const value = unwrapErasedExpression(input.value!)
              if (!ts.isCallExpression(value)) continue
              const frameFact = sourceInvocationFacts.get(value)
              const frames = frameFact?.frames ?? []
              debugSite(value, `ordinary origin input has ${frames.length} source frame(s)`)
              for (const argument of value.arguments) {
                debugSite(argument, `ordinary origin census argument type ${checker.typeToString(publishedTypeAt(argument))}`)
                if (process.env['GEA_DEBUG_ORDINARY_INPUT_FRAMES'] === 'values') {
                  const proof = invocationLedger.capture(() => sourceValueSessionOf(checker, flow).valuesOf(argument))
                  debugSite(argument, `ordinary origin argument candidates: ${proof.value?.length ?? 'open'}`)
                }
              }
              for (const frame of frames) {
                if (frame.completions.kind !== 'values') continue
                for (const result of frame.completions.values) {
                  debugSite(result, `ordinary origin census completion type ${checker.typeToString(publishedTypeAt(result))}`)
                }
              }
            }
          }
        }
        if (!fact || fact.frames.length === 0 || fact.frames.some((frame) => frame.completions.kind !== 'values')) {
          if (!storedReads || trustSeed.rejectedCallableProofs.has(current)) return refused
          // The effect census's invocation inventory and the value solver
          // ask different questions. A complete normal-result inventory
          // can prove origins when a census-owned frame has no complete
          // result inventory of its own.
          const proof = invocationLedger.capture(() => sourceValueSessionOf(checker, flow).valuesOf(current))
          if (proof.value?.every((result) => ts.isExpression(result) && unwrapErasedExpression(result) !== current)) {
            retainRequirements(current, proof.requirements)
            return through(proof.value)
          }
          if (lexicalProgramBodyCalls.has(current) && ts.isIdentifier(callee)) {
            const body = sourceCallableObjectOf(checker, flow, callee)
            const values = body && (callableCompletionValuesOf(flow, body) ?? allOwnReturnExpressionsOf(body))
            // Every lexical return is a possible origin. The effect audit
            // already visits the authenticated body separately from this result.
            if (values) return through(values)
          }
          if (!dynamicCodeCalleeExists() && ts.isIdentifier(callee)) {
            const calleeDecl = bindingOf(callee)
            if (calleeDecl && ts.isFunctionDeclaration(calleeDecl)) {
              const directReturns = allOwnReturnExpressionsOf(calleeDecl)
              if (directReturns !== null) return through(directReturns)
            }
            if (calleeDecl && ts.isVariableDeclaration(calleeDecl)) {
              const wholeWrites = writesOf(calleeDecl).filter((w) => w.slot === 'whole')
              if (wholeWrites.length > 0) {
                const fnReturns: ts.Expression[] = []
                let allKnownFns = true
                let sawFn = false
                for (const w of wholeWrites) {
                  if (w.value === null) {
                    allKnownFns = false
                    break
                  }
                  const v = unwrapErasedExpression(w.value)
                  if (v === current) continue
                  if (v.kind === ts.SyntaxKind.NullKeyword || v.kind === ts.SyntaxKind.UndefinedKeyword || ts.isVoidExpression(v)) continue
                  const fnNode = ts.isFunctionExpression(v) || ts.isArrowFunction(v) ? v : ts.isIdentifier(v) ? bindingOf(v) : null
                  if (!fnNode || (!ts.isFunctionDeclaration(fnNode) && !ts.isFunctionExpression(fnNode) && !ts.isArrowFunction(fnNode))) {
                    allKnownFns = false
                    break
                  }
                  const rets = allOwnReturnExpressionsOf(fnNode)
                  if (rets === null) {
                    allKnownFns = false
                    break
                  }
                  sawFn = true
                  fnReturns.push(...rets)
                }
                if (allKnownFns && sawFn) return through(fnReturns)
              }
            }
            if (calleeDecl && ts.isVariableDeclaration(calleeDecl) && calleeDecl.initializer && neverReassigned(calleeDecl)) {
              const init = unwrapErasedExpression(calleeDecl.initializer)
              if (ts.isCallExpression(init) && ts.isIdentifier(unwrapErasedExpression(init.expression))) {
                const factoryDecl = bindingOf(unwrapErasedExpression(init.expression))
                if (factoryDecl && ts.isFunctionDeclaration(factoryDecl)) {
                  const factoryReturns = allOwnReturnExpressionsOf(factoryDecl)
                  if (factoryReturns && factoryReturns.length > 0) {
                    const returnedValues: ts.Expression[] = []
                    let allResolved = true
                    for (const ret of factoryReturns) {
                      const innerRet = unwrapErasedExpression(ret)
                      const fnNode = ts.isFunctionLike(innerRet) ? innerRet : ts.isIdentifier(innerRet) ? bindingOf(innerRet) : null
                      if (
                        !fnNode ||
                        (!ts.isFunctionDeclaration(fnNode) && !ts.isFunctionExpression(fnNode) && !ts.isArrowFunction(fnNode))
                      ) {
                        allResolved = false
                        break
                      }
                      const innerCompletions = allOwnReturnExpressionsOf(fnNode)
                      if (innerCompletions === null) {
                        allResolved = false
                        break
                      }
                      returnedValues.push(...innerCompletions)
                    }
                    if (allResolved) return through(returnedValues)
                  }
                }
              }
            }
          }
          return refused
        }
        const values: ts.Expression[] = []
        for (const frame of fact.frames) {
          if (frame.completions.kind !== 'values') return refused
          values.push(...frame.completions.values)
        }
        return through(values)
      }
      if (ts.isNewExpression(current)) {
        if (!trustSeed.rejectedCallableProofs.has(current)) {
          const proof = invocationLedger.capture(() => sourceValueSessionOf(checker, flow).nativeFactoryAllocationOf(current))
          if (proof.value) {
            retainRequirements(current, proof.requirements)
            return { seed: true, admitted: true, dependencies: [] }
          }
        }
        const replacements = constructionResultOriginsOf(current)
        if (replacements !== null) {
          // An explicit return of the constructor's own receiver preserves the
          // allocation. Any receiver supplied by a base constructor is covered by
          // the same return census. All other return values must close separately.
          const dependencies = replacements.filter((value) => unwrapErasedExpression(value).kind !== ts.SyntaxKind.ThisKeyword)
          return { seed: true, admitted: true, dependencies }
        }
        if (storedReads && !dynamicCodeCalleeExists() && !tainted.surfaceKeys.every) {
          const ctorCallee = unwrapErasedExpression(current.expression)
          if (ts.isIdentifier(ctorCallee)) {
            const standardFreshCtors = new Set(['Set', 'WeakSet', 'Map', 'WeakMap', 'Array', 'Date', 'RegExp', 'Error'])
            const isFreshBuiltinCtor = (expr: ts.Expression): boolean => {
              const inner = unwrapErasedExpression(expr)
              if (ts.isConditionalExpression(inner)) return isFreshBuiltinCtor(inner.whenTrue) && isFreshBuiltinCtor(inner.whenFalse)
              if (ts.isIdentifier(inner) && standardFreshCtors.has(inner.text) && !trustSeed.names.has(inner.text)) {
                const sym = checker.getSymbolAtLocation(inner)
                return Boolean(sym?.declarations?.every((d) => d.getSourceFile().isDeclarationFile))
              }
              return false
            }
            if (isFreshBuiltinCtor(ctorCallee)) {
              return { seed: true, admitted: true, dependencies: [] }
            }
            const ctorBinding = bindingOf(ctorCallee)
            if (ctorBinding && ts.isVariableDeclaration(ctorBinding) && ctorBinding.initializer && neverReassigned(ctorBinding)) {
              if (isFreshBuiltinCtor(ctorBinding.initializer)) {
                return { seed: true, admitted: true, dependencies: [] }
              }
            }
            const ctorParam = ctorBinding
            if (ctorParam && ts.isParameter(ctorParam) && ts.isFunctionDeclaration(ctorParam.parent) && ctorParam.parent.name) {
              const ownerFn = ctorParam.parent
              const paramIndex = ownerFn.parameters.indexOf(ctorParam)
              const prototypeMarkerOfPredicate = (predFn: ts.FunctionDeclaration): string | null => {
                if (predFn.parameters.length < 1 || !predFn.body) return null
                const p0 = predFn.parameters[0]!
                let protoMarker: string | null = null
                const protoBindings = new Set<ts.Node>()
                const scanPred = (node: ts.Node): void => {
                  if (ts.isPropertyAccessExpression(node) && !ts.isPropertyAccessChain(node)) {
                    const base = unwrapErasedExpression(node.expression)
                    if (ts.isIdentifier(base)) {
                      const b = bindingOf(base)
                      if (b === p0 && node.name.text === 'prototype') {
                        protoBindings.add(p0)
                        if (node.parent && ts.isVariableDeclaration(node.parent) && node.parent.initializer === node) {
                          protoBindings.add(node.parent)
                        } else if (
                          node.parent &&
                          ts.isBinaryExpression(node.parent) &&
                          node.parent.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
                          node.parent.right === node &&
                          ts.isIdentifier(unwrapErasedExpression(node.parent.left))
                        ) {
                          const lhsB = bindingOf(unwrapErasedExpression(node.parent.left))
                          if (lhsB) protoBindings.add(lhsB)
                        }
                      } else if (b && protoBindings.has(b) && node.name.text !== 'prototype') {
                        protoMarker = node.name.text
                      }
                    }
                  }
                  ts.forEachChild(node, scanPred)
                }
                scanPred(predFn.body)
                return protoBindings.size > 0 ? protoMarker : null
              }
              const enclosingPredicateMarker = (loc: ts.Node, argBinding: ts.Node): string | null => {
                const fnOwner = ts.findAncestor(loc, ts.isFunctionLike)
                const locStart = loc.getStart()
                const locEnd = loc.getEnd()
                const contains = (n: ts.Node): boolean => n.getStart() <= locStart && n.getEnd() >= locEnd
                for (let cursor: ts.Node | undefined = loc.parent; cursor && cursor !== fnOwner; cursor = cursor.parent) {
                  let cond: ts.Expression | null = null
                  if (ts.isConditionalExpression(cursor) && contains(cursor.whenTrue)) cond = cursor.condition
                  else if (ts.isIfStatement(cursor) && contains(cursor.thenStatement)) cond = cursor.expression
                  else if (
                    ts.isBinaryExpression(cursor) &&
                    cursor.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken &&
                    contains(cursor.right)
                  )
                    cond = cursor.left
                  if (!cond) continue
                  const innerCond = unwrapErasedExpression(cond)
                  if (
                    ts.isCallExpression(innerCond) &&
                    innerCond.arguments.length >= 1 &&
                    ts.isIdentifier(unwrapErasedExpression(innerCond.expression)) &&
                    ts.isIdentifier(unwrapErasedExpression(innerCond.arguments[0]!)) &&
                    bindingOf(unwrapErasedExpression(innerCond.arguments[0]!)) === argBinding
                  ) {
                    const predDecl = bindingOf(unwrapErasedExpression(innerCond.expression))
                    if (predDecl && ts.isFunctionDeclaration(predDecl)) {
                      const marker = prototypeMarkerOfPredicate(predDecl)
                      if (marker) return marker
                    }
                  }
                }
                return null
              }
              const tagCaseGuardedByMarker = (file: ts.SourceFile, tagVal: string | number, marker: string): boolean => {
                let found = false
                const scan = (node: ts.Node): void => {
                  if (found) return
                  if (
                    ts.isBinaryExpression(node) &&
                    node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
                    literalTagValueOf(node.right) === tagVal
                  ) {
                    let anc: ts.Node = node
                    while (anc.parent && ts.isParenthesizedExpression(anc.parent)) anc = anc.parent
                    const parent = anc.parent
                    if (
                      parent &&
                      ts.isBinaryExpression(parent) &&
                      parent.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken &&
                      parent.right === anc
                    ) {
                      const left = unwrapErasedExpression(parent.left)
                      if (ts.isCallExpression(left) && ts.isIdentifier(unwrapErasedExpression(left.expression))) {
                        const predDecl = bindingOf(unwrapErasedExpression(left.expression))
                        if (predDecl && ts.isFunctionDeclaration(predDecl) && prototypeMarkerOfPredicate(predDecl) === marker) {
                          found = true
                          return
                        }
                      }
                    }
                  }
                  ts.forEachChild(node, scan)
                }
                for (const stmt of reachableStatementsOf(file)) {
                  if (found) break
                  scan(stmt)
                }
                return found
              }
              let markerKey: string | null = null
              const unguardedTagCases: (string | number)[] = []
              let callsOk = true
              let callCount = 0
              for (const ref of flow.referencesToDeclaration(ownerFn)) {
                if (ref === ownerFn.name) continue
                const call = ref.parent
                if (!ts.isCallExpression(call) || call.expression !== ref || call.arguments.length <= paramIndex) {
                  callsOk = false
                  break
                }
                callCount++
                const arg = unwrapErasedExpression(call.arguments[paramIndex]!)
                const argBind = ts.isIdentifier(arg) ? bindingOf(arg) : null
                const directMarker = argBind ? enclosingPredicateMarker(call, argBind) : null
                if (directMarker) {
                  if (markerKey === null) markerKey = directMarker
                  else if (markerKey !== directMarker) {
                    callsOk = false
                    break
                  }
                  continue
                }
                // Check if this call is inside a `switch (x.tag)` case whose tag value is set under the same predicate.
                let foundCaseTag = false
                for (const argExpr of call.arguments) {
                  const innerArg = unwrapErasedExpression(argExpr)
                  if (!ts.isIdentifier(innerArg)) continue
                  const tagRest = directSwitchTagRestrictionOf(innerArg, call)
                  if (tagRest && tagRest.values.size === 1) {
                    unguardedTagCases.push([...tagRest.values][0]!)
                    foundCaseTag = true
                    break
                  }
                }
                if (!foundCaseTag) {
                  callsOk = false
                  break
                }
              }
              if (
                callsOk &&
                callCount > 0 &&
                markerKey !== null &&
                !tainted.surfaceKeys.names.has(markerKey) &&
                !isDeclaredInDeclarationFiles(markerKey) &&
                unguardedTagCases.every((t) => tagCaseGuardedByMarker(ownerFn.getSourceFile(), t, markerKey!))
              ) {
                // Verify every constructor with `<markerKey>` on its prototype (and every class extending anything)
                // never explicitly returns a non-`this` expression.
                ensureProgramFieldWriteValues()
                let allCtorsOrdinary = true
                const isOrdinaryCtorDecl = (decl: ts.Node | null): boolean => {
                  if (!decl) return false
                  if (ts.isFunctionDeclaration(decl)) {
                    const rets = allOwnReturnExpressionsOf(decl)
                    return rets !== null && !rets.some((r) => unwrapErasedExpression(r).kind !== ts.SyntaxKind.ThisKeyword)
                  }
                  if (ts.isClassDeclaration(decl) || ts.isClassExpression(decl)) {
                    for (const member of decl.members) {
                      if (ts.isConstructorDeclaration(member)) {
                        const rets = allOwnReturnExpressionsOf(member)
                        if (rets === null || rets.some((r) => unwrapErasedExpression(r).kind !== ts.SyntaxKind.ThisKeyword)) return false
                      }
                    }
                    return true
                  }
                  return false
                }
                for (const entry of programFieldWriteValues.get(markerKey) ?? []) {
                  if (!entry.receiver) {
                    allCtorsOrdinary = false
                    break
                  }
                  const recv = unwrapErasedExpression(entry.receiver)
                  if (
                    !ts.isPropertyAccessExpression(recv) ||
                    recv.name.text !== 'prototype' ||
                    !ts.isIdentifier(unwrapErasedExpression(recv.expression))
                  ) {
                    allCtorsOrdinary = false
                    break
                  }
                  const ctorDecl = bindingOf(unwrapErasedExpression(recv.expression))
                  if (!isOrdinaryCtorDecl(ctorDecl)) {
                    allCtorsOrdinary = false
                    break
                  }
                }
                // Also verify no reachable ES class declaration/expression returns a non-`this` object from its constructor.
                if (allCtorsOrdinary) {
                  const scanClasses = (node: ts.Node): void => {
                    if (!allCtorsOrdinary || reachable.memberIsPruned(node)) return
                    if (ts.isClassDeclaration(node) || ts.isClassExpression(node)) {
                      if (!isOrdinaryCtorDecl(node)) {
                        allCtorsOrdinary = false
                        return
                      }
                    }
                    ts.forEachChild(node, scanClasses)
                  }
                  for (const file of files) if (!file.isDeclarationFile) for (const stmt of reachableStatementsOf(file)) scanClasses(stmt)
                }
                if (process.env['GEA_DEBUG_ORDINARY_ORIGIN']) {
                  process.stderr.write(`[CTOR-MARKER] ${current.getText()} marker=${markerKey} allCtorsOrdinary=${allCtorsOrdinary}\n`)
                }
                if (allCtorsOrdinary) {
                  retainRequirements(current, [
                    { intrinsic: 'Object', prototypeKeys: { names: [markerKey] }, prototypeAbsentNames: [markerKey], location: current }
                  ])
                  return { seed: true, admitted: true, dependencies: [] }
                }
              } else if (process.env['GEA_DEBUG_ORDINARY_ORIGIN']) {
                process.stderr.write(
                  `[CTOR-MARKER] ${current.getText()} skipped callsOk=${callsOk} callCount=${callCount} marker=${markerKey} unguarded=${unguardedTagCases.join(',')}\n`
                )
              }
            }
          }
        }
        return refused
      }
      if (ts.isIdentifier(current)) {
        const declaration = bindingOf(current)
        if (
          declaration &&
          (ts.isFunctionDeclaration(declaration) || ts.isClassDeclaration(declaration)) &&
          !declaration.getSourceFile().isDeclarationFile
        )
          return { seed: true, admitted: true, dependencies: [] }
        if (!declaration || (!ts.isParameter(declaration) && !ts.isVariableDeclaration(declaration))) return refused
        if (isRuntimePrimitiveGuarded(current) && neverReassigned(declaration)) return through([])
        // The closed-origin walk can follow factory results and other
        // nonliteral assignments after the binding proof supplies the value
        // actually read. The earlier quick scan only recognizes literals.
        if (!dynamicCodeCalleeExists()) {
          const ifConditionAssignedBefore = (read: ts.Identifier, decl: ts.Node): ts.Expression | null => {
            const owner = ts.findAncestor(read, ts.isFunctionLike)
            if (!owner) return null
            const extractCondAssign = (expr: ts.Expression): ts.Expression | null => {
              const inner = unwrapErasedExpression(expr)
              if (
                ts.isBinaryExpression(inner) &&
                inner.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
                ts.isIdentifier(unwrapErasedExpression(inner.left)) &&
                bindingOf(unwrapErasedExpression(inner.left)) === decl
              )
                return inner.right
              if (
                ts.isBinaryExpression(inner) &&
                (inner.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken ||
                  inner.operatorToken.kind === ts.SyntaxKind.CommaToken)
              ) {
                return extractCondAssign(inner.right) ?? extractCondAssign(inner.left)
              }
              return null
            }
            for (let cursor: ts.Node | undefined = read.parent; cursor && cursor !== owner; cursor = cursor.parent) {
              if (ts.isIfStatement(cursor) && read.getStart() >= cursor.thenStatement.getStart() && read.end <= cursor.thenStatement.end) {
                const rhs = extractCondAssign(cursor.expression)
                if (rhs) {
                  const hasWriteInThen = writesOf(decl).some(
                    (w) => w.slot === 'whole' && w.site.getStart() >= cursor.thenStatement.getStart() && w.site.getStart() < read.getStart()
                  )
                  if (!hasWriteInThen) return rhs
                }
              }
            }
            return null
          }
          const reaching =
            commaAssignedBefore(current, declaration) ??
            sequencedBindingValueOf(flow, current, declaration) ??
            dominatingBindingValueOf(flow, current, declaration) ??
            ifConditionAssignedBefore(current, declaration)
          if (reaching !== null) return through([reaching])
        }
        if (ts.isParameter(declaration) && ts.findAncestor(current, ts.isDefaultClause)) {
          const values = enumeratedParameterValuesOf(declaration, current)
          if (values !== null) return through(values)
        }
        if (!dynamicCodeCalleeExists()) {
          if (ts.isVariableDeclaration(declaration) || ts.isParameter(declaration)) {
            const owner = ts.findAncestor(current, ts.isFunctionLike)
            if (owner && ts.findAncestor(declaration, ts.isFunctionLike) === owner) {
              const allWrites = writesOf(declaration).filter((w) => w.slot === 'whole')
              const ownerFile = owner.getSourceFile()
              const writtenInNestedFunction = allWrites.some(
                (w) =>
                  w.site.getSourceFile() === ownerFile &&
                  w.site.getStart() >= owner.getStart() &&
                  w.site.end <= owner.end &&
                  ts.findAncestor(w.site, ts.isFunctionLike) !== owner
              )
              if (!writtenInNestedFunction) {
                for (let cursor: ts.Node | undefined = current.parent; cursor && cursor !== owner; cursor = cursor.parent) {
                  if (!ts.isForStatement(cursor) || !cursor.initializer || current.getStart() < cursor.initializer.end) continue
                  const extractInitRhs = (expr: ts.Expression): ts.Expression | null => {
                    const inner = unwrapErasedExpression(expr)
                    if (
                      ts.isBinaryExpression(inner) &&
                      inner.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
                      ts.isIdentifier(unwrapErasedExpression(inner.left)) &&
                      bindingOf(unwrapErasedExpression(inner.left)) === declaration
                    )
                      return inner.right
                    if (ts.isBinaryExpression(inner) && inner.operatorToken.kind === ts.SyntaxKind.CommaToken) {
                      return extractInitRhs(inner.right) ?? extractInitRhs(inner.left)
                    }
                    return null
                  }
                  const initRhs = ts.isExpression(cursor.initializer) ? extractInitRhs(cursor.initializer) : null
                  if (initRhs) {
                    const loopVals: ts.Expression[] = [initRhs]
                    let ok = true
                    for (const w of allWrites) {
                      if (w.site.getStart() < cursor.initializer.end || w.site.end > cursor.end) continue
                      if (w.edge === 'compound-assignment') continue
                      if (w.value === null) {
                        ok = false
                        break
                      }
                      loopVals.push(w.value)
                    }
                    if (ok) return through(loopVals)
                  }
                }
                if (
                  ts.isParameter(declaration) &&
                  !declaration.dotDotDotToken &&
                  !declaration.initializer &&
                  ts.isFunctionDeclaration(owner) &&
                  owner.name
                ) {
                  const localWrites = allWrites.filter((w) => w.edge !== 'call-argument' && w.site !== declaration)
                  if (localWrites.length > 0) {
                    const clause = ts.findAncestor(current, (n) => (n === owner ? 'quit' : ts.isCaseOrDefaultClause(n)))
                    if (clause && ts.isCaseOrDefaultClause(clause) && clause.parent && ts.isCaseBlock(clause.parent)) {
                      const sw = clause.parent.parent
                      if (
                        ts.isSwitchStatement(sw) &&
                        !ts.findAncestor(sw, (n) => (n === owner ? 'quit' : ts.isIterationStatement(n, false)))
                      ) {
                        const enclosingLoopInClause = ts.findAncestor(current, (n) =>
                          n === clause ? 'quit' : ts.isIterationStatement(n, false)
                        )
                        const hasWriteBeforeSwitch = localWrites.some((w) => w.site.getStart() < sw.getStart())
                        const hasReachingWriteInClause = localWrites.some((w) => {
                          if (w.site.getStart() < clause.getStart() || w.site.end > clause.end) return false
                          if (w.site.getStart() < current.getStart()) return true
                          if (
                            !enclosingLoopInClause ||
                            w.site.getStart() < enclosingLoopInClause.getStart() ||
                            w.site.end > enclosingLoopInClause.end
                          )
                            return false
                          // A write strictly after `current` inside an enclosing loop cannot loop back
                          // to `current` if it lies in a block that unconditionally exits the function.
                          const currentBlock = ts.findAncestor(current, (n) => (n === enclosingLoopInClause ? 'quit' : ts.isBlock(n)))
                          if (
                            currentBlock &&
                            ts.isBlock(currentBlock) &&
                            w.site.getStart() >= currentBlock.getStart() &&
                            w.site.end <= currentBlock.end
                          ) {
                            const last = currentBlock.statements[currentBlock.statements.length - 1]
                            if (last && (ts.isReturnStatement(last) || ts.isThrowStatement(last))) return false
                          }
                          return true
                        })
                        let hasFallthroughWrite = false
                        const clauses = clause.parent.clauses
                        for (let ci = clauses.indexOf(clause) - 1; ci >= 0; ci--) {
                          const prevClause = clauses[ci]!
                          const lastStmt = prevClause.statements[prevClause.statements.length - 1]
                          if (
                            lastStmt &&
                            (ts.isReturnStatement(lastStmt) ||
                              ts.isBreakStatement(lastStmt) ||
                              ts.isThrowStatement(lastStmt) ||
                              ts.isContinueStatement(lastStmt))
                          )
                            break
                          if (localWrites.some((w) => w.site.getStart() >= prevClause.getStart() && w.site.end <= prevClause.end)) {
                            hasFallthroughWrite = true
                            break
                          }
                        }
                        if (!hasWriteBeforeSwitch && !hasReachingWriteInClause && !hasFallthroughWrite) {
                          const paramIndex = owner.parameters.indexOf(declaration)
                          const refs = flow.referencesToDeclaration(owner)
                          const callArgs: ts.Expression[] = []
                          let allDirectCalls = true
                          for (const ref of refs) {
                            if (ref === owner.name) continue
                            const p = ref.parent
                            if (!p || !ts.isCallExpression(p) || p.expression !== ref || p.arguments.some(ts.isSpreadElement)) {
                              allDirectCalls = false
                              break
                            }
                            const arg = p.arguments[paramIndex]
                            if (arg) callArgs.push(arg)
                          }
                          if (allDirectCalls && callArgs.length > 0) return through(callArgs)
                        }
                      }
                    }
                  }
                }
              }
            }
          }
        }
        const stored = ts.isVariableDeclaration(declaration)
          ? (freshLocalStoredBefore(current, declaration) ?? freshAliasCopyBefore(current, declaration))
          : null
        if (stored) return through([stored])
        if (ts.isVariableDeclaration(declaration)) {
          const values = !dynamicCodeCalleeExists() ? localBranchOverwriteBefore(flow, current, declaration)?.values : undefined
          if (values !== undefined) return through(values)
          if (!dynamicCodeCalleeExists() && !trustSeed.rejectedCallableProofs.has(current)) {
            const proof = invocationLedger.capture(() => sourceBindingValuesOf(checker, flow, declaration, undefined, current))
            if (proof.value !== null) {
              retainRequirements(current, proof.requirements)
              return through(proof.value)
            }
          }
        }
        return through([declaration])
      }
      // A stock prototype data method is a distinct Function object, not the
      // intrinsic constructor or prototype it was read from. This is the same
      // conditional identity used by authenticated receiver continuations.
      if (standardPrototypeMethodIsDistinct(current)) return { seed: true, admitted: true, dependencies: [] }
      const stored = storedReads && ts.isPropertyAccessExpression(current) ? valueStoredJustBefore(current) : null
      if (stored) return through([stored])
      if (
        (ts.isPropertyAccessExpression(current) || ts.isElementAccessExpression(current)) &&
        !trustSeed.rejectedCallableProofs.has(current)
      ) {
        const isNumericLoopIndex = (access: ts.ElementAccessExpression): boolean => {
          const idx = unwrapErasedExpression(access.argumentExpression)
          if (!ts.isIdentifier(idx)) return false
          const idxBinding = bindingOf(idx)
          if (!idxBinding) return false
          const owner = ts.findAncestor(access, ts.isFunctionLike)
          for (let cursor: ts.Node | undefined = access.parent; cursor && cursor !== owner; cursor = cursor.parent) {
            if (!ts.isForStatement(cursor) || !cursor.initializer || !cursor.incrementor) continue
            const init = cursor.initializer
            let initIsNum = false
            if (ts.isVariableDeclarationList(init)) {
              for (const d of init.declarations) {
                if (d === idxBinding && d.initializer && ts.isNumericLiteral(unwrapErasedExpression(d.initializer))) initIsNum = true
              }
            } else if (
              ts.isBinaryExpression(init) &&
              init.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
              ts.isIdentifier(unwrapErasedExpression(init.left)) &&
              bindingOf(unwrapErasedExpression(init.left)) === idxBinding &&
              ts.isNumericLiteral(unwrapErasedExpression(init.right))
            ) {
              initIsNum = true
            }
            if (!initIsNum) continue
            const inc = unwrapErasedExpression(cursor.incrementor)
            const incMatches =
              (ts.isPostfixUnaryExpression(inc) || ts.isPrefixUnaryExpression(inc)) &&
              (inc.operator === ts.SyntaxKind.PlusPlusToken || inc.operator === ts.SyntaxKind.MinusMinusToken) &&
              ts.isIdentifier(unwrapErasedExpression(inc.operand)) &&
              bindingOf(unwrapErasedExpression(inc.operand)) === idxBinding
            if (incMatches) return true
          }
          return false
        }
        if (
          storedReads &&
          ts.isElementAccessExpression(current) &&
          (isDefinitelyNumericElementKey(current) || isNumericLoopIndex(current)) &&
          !dynamicCodeCalleeExists()
        ) {
          const baseIdent = unwrapErasedExpression(current.expression)
          if (ts.isIdentifier(baseIdent)) {
            const arrDecl = bindingOf(baseIdent)
            if (
              arrDecl &&
              ts.isVariableDeclaration(arrDecl) &&
              arrDecl.initializer &&
              neverReassigned(arrDecl) &&
              ts.isArrayLiteralExpression(unwrapErasedExpression(arrDecl.initializer))
            ) {
              const initArr = unwrapErasedExpression(arrDecl.initializer) as ts.ArrayLiteralExpression
              const elems: ts.Expression[] = []
              let privateArrOk = true
              for (const el of initArr.elements) {
                if (ts.isSpreadElement(el)) {
                  privateArrOk = false
                  break
                }
                elems.push(el)
              }
              if (privateArrOk) {
                for (const ref of flow.referencesToDeclaration(arrDecl)) {
                  if (ref === arrDecl.name) continue
                  const parent = ref.parent
                  if (ts.isElementAccessExpression(parent) && parent.expression === ref) {
                    const assign = parent.parent
                    if (
                      ts.isBinaryExpression(assign) &&
                      assign.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
                      assign.left === parent
                    ) {
                      elems.push(assign.right)
                    }
                    continue
                  }
                  if (ts.isPropertyAccessExpression(parent) && parent.expression === ref) {
                    if (parent.name.text === 'length') continue
                    if (parent.name.text === 'push' && ts.isCallExpression(parent.parent) && parent.parent.expression === parent) {
                      for (const arg of parent.parent.arguments) {
                        if (ts.isSpreadElement(arg)) {
                          privateArrOk = false
                          break
                        }
                        elems.push(arg)
                      }
                      continue
                    }
                    if (parent.name.text === 'pop' && ts.isCallExpression(parent.parent) && parent.parent.expression === parent) continue
                  }
                  privateArrOk = false
                  break
                }
              }
              if (privateArrOk) {
                retainRequirements(current, [{ intrinsic: 'Array', prototypeKeys: { names: ['push', 'pop'] }, location: current }])
                return through(elems)
              }
            }
          }
          const resolveArrayFieldProp = (expr: ts.Expression): string | null => {
            const inner = unwrapErasedExpression(expr)
            if (ts.isPropertyAccessExpression(inner) && !ts.isPropertyAccessChain(inner)) return inner.name.text
            if (ts.isIdentifier(inner)) {
              const d = bindingOf(inner)
              if (d && (ts.isVariableDeclaration(d) || ts.isParameter(d))) {
                const reach =
                  commaAssignedBefore(inner, d) ??
                  sequencedBindingValueOf(flow, inner, d) ??
                  dominatingBindingValueOf(flow, inner, d) ??
                  (ts.isVariableDeclaration(d) && d.initializer && neverReassigned(d) ? d.initializer : null)
                if (reach) {
                  const rInner = unwrapErasedExpression(reach)
                  if (ts.isPropertyAccessExpression(rInner) && !ts.isPropertyAccessChain(rInner)) return rInner.name.text
                }
              }
            }
            return null
          }
          const arrFieldProp = resolveArrayFieldProp(baseIdent)
          if (arrFieldProp && !tainted.surfaceKeys.names.has(arrFieldProp) && !isDeclaredInDeclarationFiles(arrFieldProp)) {
            ensureProgramFieldWriteValues()
            const arrWrites = programFieldWriteValues.get(arrFieldProp) ?? []
            const fieldElems: ts.Expression[] = []
            let arrFieldOk = arrWrites.length > 0
            for (const w of arrWrites) {
              const v = unwrapErasedExpression(w.value)
              if (v.kind === ts.SyntaxKind.NullKeyword || v.kind === ts.SyntaxKind.UndefinedKeyword || ts.isVoidExpression(v)) continue
              if (ts.isArrayLiteralExpression(v)) {
                for (const el of v.elements) {
                  if (ts.isSpreadElement(el)) {
                    arrFieldOk = false
                    break
                  }
                  fieldElems.push(el)
                }
                continue
              }
              arrFieldOk = false
              break
            }
            if (arrFieldOk) {
              const inspectArrAlias = (aliasDecl: ts.Node, assignEnd: number): void => {
                const fnOwner = ts.findAncestor(aliasDecl, ts.isFunctionLike)
                const allRefs = [...flow.referencesToDeclaration(aliasDecl)].sort((a, b) => a.getStart() - b.getStart())
                const isNeverReassigned = ts.isVariableDeclaration(aliasDecl) && neverReassigned(aliasDecl)
                for (const ref of allRefs) {
                  if (ts.isVariableDeclaration(aliasDecl) && ref === aliasDecl.name) continue
                  if (!isNeverReassigned && ref.getStart() < assignEnd) continue
                  if (fnOwner && ts.findAncestor(ref, ts.isFunctionLike) !== fnOwner) {
                    arrFieldOk = false
                    return
                  }
                  const p = ref.parent
                  if (
                    ts.isBinaryExpression(p) &&
                    p.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
                    unwrapErasedExpression(p.left) === ref
                  ) {
                    if (!isNeverReassigned) break
                    continue
                  }
                  if (ts.isPropertyAccessExpression(p) && p.expression === ref) {
                    if (p.name.text === 'length') continue
                    if (p.name.text === 'push' && ts.isCallExpression(p.parent) && p.parent.expression === p) {
                      for (const arg of p.parent.arguments) {
                        if (ts.isSpreadElement(arg)) {
                          arrFieldOk = false
                          return
                        }
                        fieldElems.push(arg)
                      }
                      continue
                    }
                    arrFieldOk = false
                    return
                  }
                  if (ts.isElementAccessExpression(p) && p.expression === ref) {
                    const assign = p.parent
                    if (ts.isBinaryExpression(assign) && assign.operatorToken.kind === ts.SyntaxKind.EqualsToken && assign.left === p) {
                      fieldElems.push(assign.right)
                    }
                    continue
                  }
                  if (
                    ts.isBinaryExpression(p) &&
                    (p.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken ||
                      p.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsEqualsToken ||
                      p.operatorToken.kind === ts.SyntaxKind.EqualsEqualsToken ||
                      p.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsToken ||
                      p.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken ||
                      p.operatorToken.kind === ts.SyntaxKind.BarBarToken)
                  )
                    continue
                  if (ts.isPrefixUnaryExpression(p) && p.operator === ts.SyntaxKind.ExclamationToken) continue
                  if (ts.isIfStatement(p) && p.expression === ref) continue
                  arrFieldOk = false
                  return
                }
              }
              const scanArrFieldReads = (node: ts.Node): void => {
                if (!arrFieldOk || reachable.memberIsPruned(node)) return
                if (ts.isPropertyAccessExpression(node) && !ts.isPropertyAccessChain(node) && node.name.text === arrFieldProp) {
                  const p = node.parent
                  if (
                    p &&
                    ts.isBinaryExpression(p) &&
                    p.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
                    unwrapErasedExpression(p.left) === node
                  )
                    return
                  if (p && ts.isVariableDeclaration(p) && p.initializer === node) {
                    inspectArrAlias(p, p.end)
                    return
                  }
                  if (
                    p &&
                    ts.isBinaryExpression(p) &&
                    p.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
                    unwrapErasedExpression(p.right) === node &&
                    ts.isIdentifier(unwrapErasedExpression(p.left))
                  ) {
                    const d = bindingOf(unwrapErasedExpression(p.left))
                    if (d) inspectArrAlias(d, p.end)
                    else arrFieldOk = false
                    return
                  }
                  if (p && ts.isPropertyAccessExpression(p) && p.expression === node) {
                    if (p.name.text === 'length') return
                    if (p.name.text === 'push' && ts.isCallExpression(p.parent) && p.parent.expression === p) {
                      for (const arg of p.parent.arguments) {
                        if (ts.isSpreadElement(arg)) {
                          arrFieldOk = false
                          return
                        }
                        fieldElems.push(arg)
                      }
                      return
                    }
                  }
                  if (p && ts.isElementAccessExpression(p) && p.expression === node) {
                    const assign = p.parent
                    if (ts.isBinaryExpression(assign) && assign.operatorToken.kind === ts.SyntaxKind.EqualsToken && assign.left === p) {
                      fieldElems.push(assign.right)
                    }
                    return
                  }
                  if (
                    p &&
                    ts.isBinaryExpression(p) &&
                    (p.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken ||
                      p.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsEqualsToken ||
                      p.operatorToken.kind === ts.SyntaxKind.EqualsEqualsToken ||
                      p.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsToken)
                  )
                    return
                  arrFieldOk = false
                  return
                }
                ts.forEachChild(node, scanArrFieldReads)
              }
              for (const file of files) if (!file.isDeclarationFile) for (const stmt of reachableStatementsOf(file)) scanArrFieldReads(stmt)
              if (arrFieldOk && fieldElems.length > 0) {
                retainRequirements(current, [
                  { intrinsic: 'Array', prototypeKeys: { names: ['push'] }, location: current },
                  { intrinsic: 'Object', prototypeKeys: { names: [arrFieldProp] }, prototypeAbsentNames: [arrFieldProp], location: current }
                ])
                return through(fieldElems)
              }
            }
          }
          const resolveIndexedBase = (expr: ts.Expression, depth: number): readonly ts.Expression[] | null => {
            if (depth > 4) return null
            const inner = unwrapErasedExpression(expr)
            if (ts.isCallExpression(inner) || ts.isArrayLiteralExpression(inner)) return [inner]
            if (ts.isIdentifier(inner)) {
              const decl = bindingOf(inner)
              if (!decl || (!ts.isVariableDeclaration(decl) && !ts.isParameter(decl))) return null
              const reaching = sequencedBindingValueOf(flow, inner, decl) ?? dominatingBindingValueOf(flow, inner, decl)
              if (reaching !== null) return resolveIndexedBase(reaching, depth + 1)
              const owner = ts.findAncestor(inner, ts.isFunctionLike)
              for (let cursor: ts.Node | undefined = inner.parent; cursor && cursor !== owner; cursor = cursor.parent) {
                if (ts.isIfStatement(cursor)) {
                  const cond = unwrapErasedExpression(cursor.expression)
                  if (
                    ts.isBinaryExpression(cond) &&
                    cond.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
                    ts.isIdentifier(unwrapErasedExpression(cond.left)) &&
                    bindingOf(unwrapErasedExpression(cond.left)) === decl
                  ) {
                    return resolveIndexedBase(cond.right, depth + 1)
                  }
                }
              }
              if (ts.isVariableDeclaration(decl)) {
                const local = freshLocalStoredBefore(inner, decl) ?? freshAliasCopyBefore(inner, decl)
                if (local !== null) return resolveIndexedBase(local, depth + 1)
                if (decl.initializer && neverReassigned(decl)) return resolveIndexedBase(decl.initializer, depth + 1)
              }
              if (ts.isParameter(decl)) {
                const args = directParameterArgumentUpperBoundOf(checker, flow, decl)
                if (args && args.length > 0) {
                  const out: ts.Expression[] = []
                  for (const arg of args) {
                    const resolved = resolveIndexedBase(arg, depth + 1)
                    if (!resolved) return null
                    out.push(...resolved)
                  }
                  return out
                }
              }
            }
            return null
          }
          const privateMapArrayValuesOf = (getCall: ts.CallExpression): readonly ts.Expression[] | null => {
            const getCallee = unwrapErasedExpression(getCall.expression)
            if (!ts.isPropertyAccessExpression(getCallee) || ts.isPropertyAccessChain(getCallee) || getCallee.name.text !== 'get')
              return null
            const mapCall = unwrapErasedExpression(getCallee.expression)
            if (!ts.isCallExpression(mapCall) || !ts.isIdentifier(unwrapErasedExpression(mapCall.expression))) return null
            const fnDecl = bindingOf(unwrapErasedExpression(mapCall.expression))
            if (
              !fnDecl ||
              !ts.isFunctionDeclaration(fnDecl) ||
              !fnDecl.name ||
              !fnDecl.body ||
              fnDecl.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)
            )
              return null
            // Verify every caller of `fnDecl` only invokes `.get(...)` or `.has(...)` on its return value.
            for (const ref of flow.referencesToDeclaration(fnDecl)) {
              if (ref === fnDecl.name) continue
              const call = ref.parent
              if (!ts.isCallExpression(call) || call.expression !== ref) return null
              const prop = call.parent
              if (
                !ts.isPropertyAccessExpression(prop) ||
                prop.expression !== call ||
                (prop.name.text !== 'get' && prop.name.text !== 'has') ||
                !ts.isCallExpression(prop.parent) ||
                prop.parent.expression !== prop
              )
                return null
            }
            // Find the returned Map identifier inside `fnDecl` and verify all values stored into it are null or arrays.
            let mapBinding: ts.Node | null = null
            let returnsOk = true
            const scanReturns = (node: ts.Node): void => {
              if (!returnsOk || (ts.isFunctionLike(node) && node !== fnDecl)) return
              if (ts.isReturnStatement(node)) {
                if (!node.expression) {
                  returnsOk = false
                  return
                }
                const ret = unwrapErasedExpression(node.expression)
                if (!ts.isIdentifier(ret)) {
                  returnsOk = false
                  return
                }
                const b = bindingOf(ret)
                if (!b || (mapBinding !== null && mapBinding !== b)) {
                  returnsOk = false
                  return
                }
                mapBinding = b
                return
              }
              ts.forEachChild(node, scanReturns)
            }
            scanReturns(fnDecl.body)
            if (!returnsOk || mapBinding === null) return null
            const elemOrigins: ts.Expression[] = []
            const arrayAliases = new Set<ts.Node>()
            let mapOk = true
            let sawNewMap = false
            const scanMapUses = (node: ts.Node): void => {
              if (!mapOk || (ts.isFunctionLike(node) && node !== fnDecl)) return
              if (
                ts.isNewExpression(node) &&
                ts.isIdentifier(unwrapErasedExpression(node.expression)) &&
                (unwrapErasedExpression(node.expression) as ts.Identifier).text === 'Map'
              ) {
                sawNewMap = true
              }
              if (ts.isCallExpression(node)) {
                const callee = unwrapErasedExpression(node.expression)
                if (ts.isPropertyAccessExpression(callee) && !ts.isPropertyAccessChain(callee)) {
                  const recv = unwrapErasedExpression(callee.expression)
                  if (ts.isIdentifier(recv) && bindingOf(recv) === mapBinding) {
                    const m = callee.name.text
                    if (m === 'set' && node.arguments.length >= 2) {
                      const val = unwrapErasedExpression(node.arguments[1]!)
                      if (val.kind === ts.SyntaxKind.NullKeyword || val.kind === ts.SyntaxKind.UndefinedKeyword) {
                        // empty slot
                      } else if (ts.isArrayLiteralExpression(val)) {
                        for (const el of val.elements) {
                          if (ts.isSpreadElement(el)) {
                            mapOk = false
                            return
                          }
                          elemOrigins.push(el)
                        }
                      } else {
                        mapOk = false
                        return
                      }
                    } else if (m === 'get') {
                      if (node.parent && ts.isVariableDeclaration(node.parent) && node.parent.initializer === node) {
                        arrayAliases.add(node.parent)
                      }
                    } else if (m !== 'has') {
                      mapOk = false
                      return
                    }
                  } else if (ts.isIdentifier(recv) && bindingOf(recv) && arrayAliases.has(bindingOf(recv)!)) {
                    if (callee.name.text === 'push') {
                      for (const arg of node.arguments) {
                        if (ts.isSpreadElement(arg)) {
                          mapOk = false
                          return
                        }
                        elemOrigins.push(arg)
                      }
                    } else {
                      mapOk = false
                      return
                    }
                  }
                }
              }
              ts.forEachChild(node, scanMapUses)
            }
            scanMapUses(fnDecl.body)
            if (!mapOk || !sawNewMap || elemOrigins.length === 0) return null
            retainRequirements(getCall, [
              { intrinsic: 'Map', prototypeKeys: { names: ['get', 'set'] }, location: getCall },
              { intrinsic: 'Array', prototypeKeys: { names: ['push'] }, location: getCall }
            ])
            return elemOrigins
          }
          const bases = resolveIndexedBase(current.expression, 0)
          if (bases !== null && bases.length > 0) {
            const deps: ts.Expression[] = []
            let allBasesAdmitted = true
            for (const base of bases) {
              if (ts.isCallExpression(base)) {
                const baseCallee = unwrapErasedExpression(base.expression)
                if (
                  ts.isPropertyAccessExpression(baseCallee) &&
                  !ts.isPropertyAccessChain(baseCallee) &&
                  exclusiveFreshNativeMember(baseCallee.name.text, true, true)
                ) {
                  retainRequirements(current, [
                    {
                      intrinsic: 'Object',
                      prototypeKeys: { names: [baseCallee.name.text] },
                      prototypeAbsentNames: [baseCallee.name.text],
                      location: base
                    }
                  ])
                  continue
                }
                const mapElems = privateMapArrayValuesOf(base)
                if (mapElems !== null) {
                  deps.push(...mapElems)
                  continue
                }
              }
              allBasesAdmitted = false
              break
            }
            if (allBasesAdmitted) return { seed: true, admitted: true, dependencies: deps }
          }
        }
        if (storedReads && ts.isElementAccessExpression(current) && !dynamicCodeCalleeExists() && !tainted.surfaceKeys.every) {
          const keyExpr = unwrapErasedExpression(current.argumentExpression)
          if (ts.isIdentifier(keyExpr)) {
            const keyDecl = bindingOf(keyExpr)
            if (
              keyDecl &&
              ts.isVariableDeclaration(keyDecl) &&
              keyDecl.initializer &&
              neverReassigned(keyDecl) &&
              ts.isBinaryExpression(unwrapErasedExpression(keyDecl.initializer)) &&
              (unwrapErasedExpression(keyDecl.initializer) as ts.BinaryExpression).operatorToken.kind === ts.SyntaxKind.PlusToken &&
              ts.isStringLiteralLike(unwrapErasedExpression((unwrapErasedExpression(keyDecl.initializer) as ts.BinaryExpression).left))
            ) {
              const refs = flow.referencesToDeclaration(keyDecl)
              const writes: ts.Expression[] = []
              let privateKeyOk = true
              for (const ref of refs) {
                if (ref === keyDecl.name) continue
                const elemAccess = ref.parent
                if (!ts.isElementAccessExpression(elemAccess) || elemAccess.argumentExpression !== ref) {
                  privateKeyOk = false
                  break
                }
                const assign = elemAccess.parent
                if (
                  ts.isBinaryExpression(assign) &&
                  assign.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
                  assign.left === elemAccess
                ) {
                  writes.push(assign.right)
                }
              }
              if (privateKeyOk && writes.length > 0) {
                const prefix = (
                  unwrapErasedExpression((unwrapErasedExpression(keyDecl.initializer) as ts.BinaryExpression).left) as ts.StringLiteralLike
                ).text
                retainRequirements(current, [
                  { intrinsic: 'Object', prototypeKeys: { prefix }, prototypeAbsentPrefix: true, location: current }
                ])
                return through(writes)
              }
            }
          }
        }
        try {
          const session = sourceValueSessionOf(checker, flow)
          if (storedReads && ts.isPropertyAccessExpression(current)) {
            const closedAllocations = (sources: readonly ts.Expression[] | null): boolean => {
              if (!sources?.length) return false
              let hasAllocation = false
              for (const source of sources) {
                const origin = unwrapErasedExpression(source)
                if (isVacuousOrigin(flow, origin)) continue
                if (
                  !ts.isObjectLiteralExpression(origin) &&
                  !ts.isArrayLiteralExpression(origin) &&
                  (!(ts.isCallExpression(origin) || ts.isNewExpression(origin)) ||
                    trustSeed.rejectedCallableProofs.has(origin) ||
                    !session.nativeFactoryAllocationOf(origin))
                )
                  return false
                hasAllocation = true
              }
              return hasAllocation
            }
            const projected = invocationLedger.capture(
              () =>
                invocationLedger.guard(
                  () => closedAllocations(session.guardedConstructorWriterSourcesOf(current, 'may-origins-only')),
                  Boolean
                ) || closedAllocations(session.guardedConstructorWriterSourcesOf(current))
            )
            if (projected.value) {
              retainRequirements(current, projected.requirements)
              return { seed: true, admitted: true, dependencies: [] }
            }
          }
          const hostRead = invocationLedger.capture(() => session.nativeOrdinaryPropertyRead(current))
          if (hostRead.value) {
            retainRequirements(current, hostRead.requirements)
            return { seed: true, admitted: true, dependencies: [] }
          }
          if (staticKeyOf(current) === 'prototype') {
            const prototype = invocationLedger.capture(() => session.functionPrototypeIsOrdinaryOrMissing(current.expression))
            if (prototype.value) {
              retainRequirements(current, prototype.requirements)
              return { seed: true, admitted: true, dependencies: [] }
            }
          }
          const proof = invocationLedger.capture(() => closedValueOriginAuthorityOf(checker, flow, current).fieldValuesOf(current))
          if (proof.value !== null) {
            invocationRequirements.set(current, proof.requirements)
            const values =
              storedReads && ts.isPropertyAccessExpression(current) && !ts.isPropertyAccessChain(current)
                ? filterDisjointTagFieldValues(current, proof.value)
                : proof.value
            return through(values)
          }
          if (storedReads && ts.isPropertyAccessExpression(current) && !ts.isPropertyAccessChain(current)) {
            const fieldKey = current.name.text
            if (exclusiveOrdinaryHostProperty(fieldKey)) {
              retainRequirements(current, [
                { intrinsic: 'Object', prototypeKeys: { names: [fieldKey] }, prototypeAbsentNames: [fieldKey], location: current }
              ])
              return { seed: true, admitted: true, dependencies: [] }
            }
            const allValues = programWideNonAmbientFieldValuesOf(fieldKey, current)
            if (allValues !== null && allValues.length > 0) {
              retainRequirements(current, [
                { intrinsic: 'Object', prototypeKeys: { names: [fieldKey] }, prototypeAbsentNames: [fieldKey], location: current }
              ])
              return through(allValues)
            }
          }
          return refused
        } catch {
          // The same live proof `enumeratedParameterValuesOf` guards: a slot
          // this file cannot evaluate is a slot it cannot close.
          return refused
        }
      }
      return refused
    }
  const freshDefinitionTarget = seededOriginSolver(originRuleOf(false))
  const programObjectOriginRule = originRuleOf(true)
  // A dormant case contributes neither a write nor an object origin. Keep
  // the selector proof in the same ledger as any other origin dependency.
  const switchExcludedBodies = new Map<ts.FunctionDeclaration, boolean>()
  const switchExcludesEffect = (expression: ts.Expression, visiting = new Set<ts.FunctionDeclaration>()): boolean => {
    if (trustSeed.rejectedCallableProofs.has(expression)) return false
    const proof = invocationLedger.capture(() => sourceValueSessionOf(checker, flow).switchExcludesExpression(expression))
    if (proof.value) {
      retainRequirements(expression, proof.requirements)
      return true
    }
    const body = ts.findAncestor(expression, ts.isFunctionLike)
    if (!body || !ts.isFunctionDeclaration(body) || !body.name || visiting.has(body)) return false
    if (body.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword)) return false
    const cached = switchExcludedBodies.get(body)
    if (cached !== undefined) return cached
    const symbol = checker.getSymbolAtLocation(body.name)
    if (!symbol || symbol.valueDeclaration !== body) return false
    const references = flow.referencesToDeclaration(body)
    const calls: ts.CallExpression[] = []
    for (const reference of references) {
      if (reference === body.name) continue
      const call = reference.parent
      if (!ts.isCallExpression(call) || call.expression !== reference) {
        switchExcludedBodies.set(body, false)
        return false
      }
      calls.push(call)
    }
    if (calls.length === 0) return false
    visiting.add(body)
    const excluded = calls.every((call) => switchExcludesEffect(call, visiting))
    visiting.delete(body)
    switchExcludedBodies.set(body, excluded)
    return excluded
  }
  const declaredInDeclarationFilesCache = new Map<string, boolean>()
  const isDeclaredInDeclarationFiles = (key: string): boolean => {
    const cached = declaredInDeclarationFilesCache.get(key)
    if (cached !== undefined) return cached
    let found = false
    const scanDecl = (node: ts.Node): void => {
      if (found) return
      if (
        (ts.isPropertySignature(node) || ts.isPropertyDeclaration(node)) &&
        (ts.isIdentifier(node.name) || ts.isStringLiteralLike(node.name)) &&
        node.name.text === key
      ) {
        const symbol = checker.getSymbolAtLocation(node.name)
        if (!symbol || !isOrdinaryHostPropertySymbol(symbol)) {
          found = true
          return
        }
      }
      ts.forEachChild(node, scanDecl)
    }
    for (const file of declarationFiles) {
      if (found) break
      scanDecl(file)
    }
    declaredInDeclarationFilesCache.set(key, found)
    return found
  }
  interface ProgramFieldWriteEntry {
    readonly receiver: ts.Expression | null
    readonly value: ts.Expression
    readonly site: ts.Node
    readonly isInitializer: boolean
  }
  const programFieldWriteValues = new Map<string, readonly ProgramFieldWriteEntry[]>()
  let programFieldWriteValuesBuilt = false
  const ensureProgramFieldWriteValues = (): void => {
    if (programFieldWriteValuesBuilt) return
    programFieldWriteValuesBuilt = true
    const byKey = new Map<string, ProgramFieldWriteEntry[]>()
    const add = (name: string, entry: ProgramFieldWriteEntry): void => {
      let list = byKey.get(name)
      if (!list) byKey.set(name, (list = []))
      list.push(entry)
    }
    const scan = (node: ts.Node): void => {
      if (reachable.memberIsPruned(node)) return
      if (ts.isPropertyAssignment(node) && (ts.isIdentifier(node.name) || ts.isStringLiteralLike(node.name))) {
        add(node.name.text, { receiver: null, value: node.initializer, site: node, isInitializer: true })
      } else if (ts.isShorthandPropertyAssignment(node)) {
        add(node.name.text, { receiver: null, value: node.name, site: node, isInitializer: true })
      } else if (ts.isPropertyDeclaration(node) && node.initializer && (ts.isIdentifier(node.name) || ts.isStringLiteralLike(node.name))) {
        add(node.name.text, { receiver: null, value: node.initializer, site: node, isInitializer: true })
      } else if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
        const left = unwrapErasedExpression(node.left)
        if (ts.isPropertyAccessExpression(left))
          add(left.name.text, { receiver: left.expression, value: node.right, site: node, isInitializer: false })
        else if (ts.isElementAccessExpression(left) && ts.isStringLiteralLike(left.argumentExpression))
          add(left.argumentExpression.text, { receiver: left.expression, value: node.right, site: node, isInitializer: false })
      }
      ts.forEachChild(node, scan)
    }
    for (const file of files) if (!file.isDeclarationFile) for (const statement of reachableStatementsOf(file)) scan(statement)
    for (const [k, v] of byKey) programFieldWriteValues.set(k, v)
  }
  const literalTagValueOf = (expression: ts.Expression): string | number | null => {
    const inner = unwrapErasedExpression(expression)
    if (ts.isNumericLiteral(inner)) return Number(inner.text)
    if (ts.isStringLiteralLike(inner)) return inner.text
    return null
  }
  const extractTagGuard = (
    condition: ts.Expression,
    targetBinding: ts.Node
  ): { readonly tagKey: string; readonly value: string | number } | null => {
    const inner = unwrapErasedExpression(condition)
    if (ts.isBinaryExpression(inner)) {
      if (inner.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) {
        return extractTagGuard(inner.right, targetBinding) ?? extractTagGuard(inner.left, targetBinding)
      }
      if (inner.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken) {
        const left = unwrapErasedExpression(inner.left)
        const right = unwrapErasedExpression(inner.right)
        const check = (prop: ts.Expression, lit: ts.Expression) => {
          if (!ts.isPropertyAccessExpression(prop) || ts.isPropertyAccessChain(prop)) return null
          const obj = unwrapErasedExpression(prop.expression)
          if (!ts.isIdentifier(obj) || bindingOf(obj) !== targetBinding) return null
          const val = literalTagValueOf(lit)
          return val !== null ? { tagKey: prop.name.text, value: val } : null
        }
        return check(left, right) ?? check(right, left)
      }
    }
    return null
  }
  const linkPreservesTag = (linkKey: string, tagKey: string): boolean => {
    if (dynamicCodeCalleeExists() || tainted.surfaceKeys.every || tainted.surfaceKeys.names.has(linkKey)) return false
    ensureProgramFieldWriteValues()
    const entries = programFieldWriteValues.get(linkKey) ?? []
    for (const entry of entries) {
      if (entry.isInitializer) continue
      const rhs = unwrapErasedExpression(entry.value)
      if (rhs.kind === ts.SyntaxKind.NullKeyword) continue
      if (!entry.receiver || !ts.isIdentifier(unwrapErasedExpression(entry.receiver)) || !ts.isIdentifier(rhs)) return false
      const owner = ts.findAncestor(entry.site, ts.isFunctionLike)
      if (!owner) return false
      const lhsBind = bindingOf(unwrapErasedExpression(entry.receiver))
      const rhsBind = bindingOf(rhs)
      if (!lhsBind || !rhsBind) return false
      // Check that `owner` passes `<other>.<tagKey>` when constructing one of the two linked bindings.
      let copiesTag = false
      const scanTagCopy = (node: ts.Node): void => {
        if (copiesTag) return
        if (ts.isPropertyAccessExpression(node) && !ts.isPropertyAccessChain(node) && node.name.text === tagKey) {
          const base = unwrapErasedExpression(node.expression)
          if (ts.isIdentifier(base) && (bindingOf(base) === lhsBind || bindingOf(base) === rhsBind)) {
            copiesTag = true
            return
          }
        }
        ts.forEachChild(node, scanTagCopy)
      }
      scanTagCopy(owner)
      if (!copiesTag) return false
    }
    return true
  }
  const bindingReassignedBeforeInBranch = (container: ts.Node, targetBinding: ts.Node, location: ts.Node): boolean => {
    const locStart = location.getStart()
    const locEnd = location.getEnd()
    let reassigned = false
    const containsLoc = (node: ts.Node): boolean => node.getStart() <= locStart && node.getEnd() >= locEnd
    const scan = (node: ts.Node): void => {
      if (reassigned || node.getStart() >= locStart) return
      if (ts.isIfStatement(node)) {
        scan(node.expression)
        if (containsLoc(node.thenStatement)) scan(node.thenStatement)
        else if (node.elseStatement && containsLoc(node.elseStatement)) scan(node.elseStatement)
        else {
          scan(node.thenStatement)
          if (node.elseStatement) scan(node.elseStatement)
        }
        return
      }
      if (ts.isConditionalExpression(node)) {
        scan(node.condition)
        if (containsLoc(node.whenTrue)) scan(node.whenTrue)
        else if (containsLoc(node.whenFalse)) scan(node.whenFalse)
        else {
          scan(node.whenTrue)
          scan(node.whenFalse)
        }
        return
      }
      if (
        node.getEnd() <= locStart &&
        ts.isBinaryExpression(node) &&
        node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
        ts.isIdentifier(unwrapErasedExpression(node.left)) &&
        bindingOf(unwrapErasedExpression(node.left) as ts.Identifier) === targetBinding
      ) {
        reassigned = true
        return
      }
      ts.forEachChild(node, scan)
    }
    scan(container)
    return reassigned
  }
  const directSwitchTagRestrictionOf = (
    targetIdent: ts.Identifier,
    location: ts.Node
  ): { readonly tagKey: string; readonly values: ReadonlySet<string | number> } | null => {
    const targetBinding = bindingOf(targetIdent)
    if (!targetBinding) return null
    const owner = ts.findAncestor(location, ts.isFunctionLike)
    const locStart = location.getStart()
    const locEnd = location.getEnd()
    const containsLoc = (node: ts.Node): boolean => node.getStart() <= locStart && node.getEnd() >= locEnd
    for (let cursor: ts.Node | undefined = location.parent; cursor && cursor !== owner; cursor = cursor.parent) {
      if (
        ts.isBinaryExpression(cursor) &&
        cursor.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken &&
        containsLoc(cursor.right)
      ) {
        const guard = extractTagGuard(cursor.left, targetBinding)
        if (guard !== null && !bindingReassignedBeforeInBranch(cursor.right, targetBinding, location))
          return { tagKey: guard.tagKey, values: new Set([guard.value]) }
      }
      if (ts.isIfStatement(cursor) && containsLoc(cursor.thenStatement)) {
        const guard = extractTagGuard(cursor.expression, targetBinding)
        if (guard !== null && !bindingReassignedBeforeInBranch(cursor.thenStatement, targetBinding, location))
          return { tagKey: guard.tagKey, values: new Set([guard.value]) }
      }
      if (ts.isConditionalExpression(cursor) && containsLoc(cursor.whenTrue)) {
        const guard = extractTagGuard(cursor.condition, targetBinding)
        if (guard !== null && !bindingReassignedBeforeInBranch(cursor.whenTrue, targetBinding, location))
          return { tagKey: guard.tagKey, values: new Set([guard.value]) }
      }
      if (!ts.isCaseClause(cursor)) continue
      const switchStmt = cursor.parent?.parent
      if (!switchStmt || !ts.isSwitchStatement(switchStmt)) continue
      const disc = unwrapErasedExpression(switchStmt.expression)
      if (!ts.isPropertyAccessExpression(disc) || ts.isPropertyAccessChain(disc)) continue
      const discObj = unwrapErasedExpression(disc.expression)
      if (!ts.isIdentifier(discObj) || bindingOf(discObj) !== targetBinding) continue
      const clauses = switchStmt.caseBlock.clauses
      const idx = clauses.indexOf(cursor)
      if (idx < 0) continue
      const values = new Set<string | number>()
      let ok = true
      for (let i = idx; i >= 0; i--) {
        const clause = clauses[i]!
        if (i < idx && clause.statements.length > 0) break
        if (!ts.isCaseClause(clause)) {
          ok = false
          break
        }
        const tag = literalTagValueOf(clause.expression)
        if (tag === null) {
          ok = false
          break
        }
        values.add(tag)
      }
      if (!ok || values.size === 0) continue
      if (!bindingReassignedBeforeInBranch(cursor, targetBinding, location)) return { tagKey: disc.name.text, values }
    }
    // Check if `targetIdent` is initialized to `<base>.<linkKey>` where `<linkKey>` preserves `<tagKey>`.
    if (ts.isVariableDeclaration(targetBinding) && targetBinding.initializer && owner) {
      const init = unwrapErasedExpression(targetBinding.initializer)
      if (ts.isPropertyAccessExpression(init) && !ts.isPropertyAccessChain(init)) {
        const base = unwrapErasedExpression(init.expression)
        if (ts.isIdentifier(base) && !bindingReassignedBeforeInBranch(owner, targetBinding, location)) {
          const baseTag = directSwitchTagRestrictionOf(base, location)
          if (baseTag !== null && linkPreservesTag(init.name.text, baseTag.tagKey)) return baseTag
        }
      }
    }
    return null
  }
  const switchTagRestrictionOf = (
    receiver: ts.Expression,
    site: ts.Node
  ): { readonly tagKey: string; readonly values: ReadonlySet<string | number> } | null => {
    const ident = unwrapErasedExpression(receiver)
    if (!ts.isIdentifier(ident)) return null
    const direct = directSwitchTagRestrictionOf(ident, site)
    if (direct !== null) return direct
    const binding = bindingOf(ident)
    if (!binding || !ts.isParameter(binding)) return null
    const fn = binding.parent
    if (!ts.isFunctionDeclaration(fn) || !fn.name || fn.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)) return null
    const paramIndex = fn.parameters.indexOf(binding)
    if (paramIndex < 0) return null
    const symbol = checker.getSymbolAtLocation(fn.name)
    if (!symbol || symbol.valueDeclaration !== fn) return null
    const references = flow.referencesToDeclaration(fn)
    const values = new Set<string | number>()
    let tagKey: string | null = null
    let callCount = 0
    for (const ref of references) {
      if (ref === fn.name) continue
      const call = ref.parent
      if (!ts.isCallExpression(call) || call.expression !== ref || call.arguments.length <= paramIndex) return null
      const arg = unwrapErasedExpression(call.arguments[paramIndex]!)
      if (!ts.isIdentifier(arg)) return null
      const callTag = directSwitchTagRestrictionOf(arg, call)
      if (callTag === null) return null
      if (tagKey === null) tagKey = callTag.tagKey
      else if (tagKey !== callTag.tagKey) return null
      for (const v of callTag.values) values.add(v)
      callCount++
    }
    return callCount > 0 && tagKey !== null ? { tagKey, values } : null
  }
  const tagValuesNeverWrittenAfterInit = (tagKey: string, readValues: ReadonlySet<string | number>): boolean => {
    if (dynamicCodeCalleeExists() || tainted.surfaceKeys.every || tainted.surfaceKeys.names.has(tagKey)) return false
    const isFreshPreEscapeTagInit = (receiver: ts.Expression): boolean => {
      const id = unwrapErasedExpression(receiver)
      if (!ts.isIdentifier(id)) return false
      const decl = bindingOf(id)
      if (!decl || (!ts.isVariableDeclaration(decl) && !ts.isParameter(decl))) return false
      const owner = ts.findAncestor(id, ts.isFunctionLike)
      if (!owner) return false
      const stmt = ts.findAncestor(id, (node) => (node === owner ? 'quit' : ts.isStatement(node)))
      if (!stmt || !ts.isStatement(stmt) || !stmt.parent || !ts.isBlock(stmt.parent)) return false
      const block = stmt.parent
      const idx = block.statements.indexOf(stmt)
      if (idx <= 0) return false
      const prev = block.statements[idx - 1]!
      let rhs: ts.Expression | null = null
      if (ts.isVariableStatement(prev)) {
        for (const d of prev.declarationList.declarations) {
          if (d === decl && d.initializer) rhs = d.initializer
        }
      } else if (ts.isExpressionStatement(prev)) {
        const expr = unwrapErasedExpression(prev.expression)
        if (
          ts.isBinaryExpression(expr) &&
          expr.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
          ts.isIdentifier(unwrapErasedExpression(expr.left)) &&
          bindingOf(unwrapErasedExpression(expr.left)) === decl
        ) {
          rhs = expr.right
        }
      }
      if (!rhs) return false
      const inner = unwrapErasedExpression(rhs)
      if (ts.isObjectLiteralExpression(inner)) return true
      if (ts.isCallExpression(inner) && ts.isIdentifier(unwrapErasedExpression(inner.expression))) {
        const factory = bindingOf(unwrapErasedExpression(inner.expression))
        if (factory && ts.isFunctionDeclaration(factory) && factory.body) {
          let sawReturn = false
          let allFreshObj = true
          const scanRet = (n: ts.Node): void => {
            if (!allFreshObj) return
            if (n !== factory.body && ts.isFunctionLike(n)) return
            if (ts.isReturnStatement(n)) {
              sawReturn = true
              if (!n.expression || !ts.isObjectLiteralExpression(unwrapErasedExpression(n.expression))) allFreshObj = false
              return
            }
            ts.forEachChild(n, scanRet)
          }
          scanRet(factory.body)
          if (sawReturn && allFreshObj) return true
        }
      }
      return false
    }
    ensureProgramFieldWriteValues()
    for (const entry of programFieldWriteValues.get(tagKey) ?? []) {
      if (entry.isInitializer) continue
      if (entry.receiver && unwrapErasedExpression(entry.receiver).kind === ts.SyntaxKind.ThisKeyword) continue
      if (entry.receiver && isFreshPreEscapeTagInit(entry.receiver)) continue
      const literal = literalTagValueOf(entry.value)
      if (literal === null || readValues.has(literal)) return false
    }
    return true
  }
  const methodPropertyIsUnenteredCache = new Map<ts.FunctionExpression, readonly string[] | null>()
  const methodPropertyIsUnenteredShared = (fnExpr: ts.FunctionExpression): readonly string[] | null => {
    const cached = methodPropertyIsUnenteredCache.get(fnExpr)
    if (cached !== undefined) return cached
    const pa = fnExpr.parent
    if (!pa || !ts.isPropertyAssignment(pa) || pa.initializer !== fnExpr) {
      methodPropertyIsUnenteredCache.set(fnExpr, null)
      return null
    }
    if (!ts.isIdentifier(pa.name) && !ts.isStringLiteralLike(pa.name)) {
      methodPropertyIsUnenteredCache.set(fnExpr, null)
      return null
    }
    const methodName = pa.name.text
    const isDeclaredInRuntimeHost = (key: string): boolean => {
      let found = false
      const scanDecl = (node: ts.Node): void => {
        if (found) return
        if (
          (ts.isMethodSignature(node) || ts.isPropertySignature(node) || ts.isMethodDeclaration(node) || ts.isPropertyDeclaration(node)) &&
          (ts.isIdentifier(node.name) || ts.isStringLiteralLike(node.name)) &&
          node.name.text === key
        ) {
          found = true
          return
        }
        ts.forEachChild(node, scanDecl)
      }
      for (const file of declarationFiles) {
        if (found) break
        if (file.fileName.includes('/node_modules/@types/')) continue
        scanDecl(file)
      }
      return found
    }
    if (tainted.surfaceKeys.names.has(methodName) || isDeclaredInRuntimeHost(methodName)) {
      methodPropertyIsUnenteredCache.set(fnExpr, null)
      return null
    }
    const isAbsentInSourceAndHost = (key: string): boolean => {
      if (
        dynamicCodeCalleeExists() ||
        unresolvedMemberWrites.has(key) ||
        keySetTouches(tainted.surfaceKeys, { names: [key] }) ||
        keySetTouches(visitWrittenKeys.surfaceKeys, { names: [key] })
      )
        return false
      if (sourceDefinedOrWrittenPropertyNames === null) exclusiveFreshNativeMember(key)
      if (sourceDefinedOrWrittenPropertyNames?.has(key)) return false
      return !isDeclaredInRuntimeHost(key)
    }
    const isAlwaysTruthyAbsentGuard = (expr: ts.Expression, reqs: string[]): boolean => {
      const inner = unwrapErasedExpression(expr)
      if (ts.isBinaryExpression(inner)) {
        if (inner.operatorToken.kind === ts.SyntaxKind.BarBarToken) {
          return isAlwaysTruthyAbsentGuard(inner.left, reqs) || isAlwaysTruthyAbsentGuard(inner.right, reqs)
        }
        if (inner.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) {
          const r1: string[] = []
          const r2: string[] = []
          if (isAlwaysTruthyAbsentGuard(inner.left, r1) && isAlwaysTruthyAbsentGuard(inner.right, r2)) {
            reqs.push(...r1, ...r2)
            return true
          }
          return false
        }
        if (
          inner.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsEqualsToken ||
          inner.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsToken
        ) {
          const check = (lit: ts.Expression, op: ts.Expression): boolean => {
            const l = unwrapErasedExpression(lit)
            const o = unwrapErasedExpression(op)
            if (ts.isStringLiteralLike(l) && l.text === 'function' && ts.isTypeOfExpression(o)) {
              const prop = unwrapErasedExpression(o.expression)
              if (ts.isPropertyAccessExpression(prop) && !ts.isPropertyAccessChain(prop) && isAbsentInSourceAndHost(prop.name.text)) {
                reqs.push(prop.name.text)
                return true
              }
            }
            return false
          }
          return check(inner.left, inner.right) || check(inner.right, inner.left)
        }
      }
      return false
    }
    const isAlwaysFalsyAbsentGuard = (expr: ts.Expression, reqs: string[]): boolean => {
      const inner = unwrapErasedExpression(expr)
      if (ts.isBinaryExpression(inner)) {
        if (inner.operatorToken.kind === ts.SyntaxKind.BarBarToken) {
          const r1: string[] = []
          const r2: string[] = []
          if (isAlwaysFalsyAbsentGuard(inner.left, r1) && isAlwaysFalsyAbsentGuard(inner.right, r2)) {
            reqs.push(...r1, ...r2)
            return true
          }
          return false
        }
        if (inner.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) {
          return isAlwaysFalsyAbsentGuard(inner.left, reqs) || isAlwaysFalsyAbsentGuard(inner.right, reqs)
        }
        if (
          inner.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken ||
          inner.operatorToken.kind === ts.SyntaxKind.EqualsEqualsToken
        ) {
          const check = (lit: ts.Expression, op: ts.Expression): boolean => {
            const l = unwrapErasedExpression(lit)
            const o = unwrapErasedExpression(op)
            if (ts.isStringLiteralLike(l) && l.text === 'function' && ts.isTypeOfExpression(o)) {
              const prop = unwrapErasedExpression(o.expression)
              if (ts.isPropertyAccessExpression(prop) && !ts.isPropertyAccessChain(prop) && isAbsentInSourceAndHost(prop.name.text)) {
                reqs.push(prop.name.text)
                return true
              }
            }
            return false
          }
          return check(inner.left, inner.right) || check(inner.right, inner.left)
        }
      }
      return false
    }
    const hasAnyMemberCallNamed = (mName: string): boolean => {
      let found = false
      const scan = (node: ts.Node): void => {
        if (found || reachable.memberIsPruned(node)) return
        if (ts.isCallExpression(node)) {
          const c = unwrapErasedExpression(node.expression)
          if (ts.isPropertyAccessExpression(c) && !ts.isPropertyAccessChain(c) && c.name.text === mName) {
            found = true
            return
          }
        }
        ts.forEachChild(node, scan)
      }
      for (const file of files) if (!file.isDeclarationFile) for (const stmt of reachableStatementsOf(file)) scan(stmt)
      return found
    }
    const callSiteIsProvablyDead = (callSite: ts.Node, reqs: string[], depth: number): boolean => {
      if (depth > 2) return false
      const ownerFn = ts.findAncestor(callSite, ts.isFunctionLike)
      const cStart = callSite.getStart()
      const cEnd = callSite.getEnd()
      const containsCall = (n: ts.Node): boolean => n.getStart() <= cStart && n.getEnd() >= cEnd
      for (let cursor: ts.Node | undefined = callSite.parent; cursor && cursor !== ownerFn; cursor = cursor.parent) {
        if (
          ts.isBinaryExpression(cursor) &&
          cursor.operatorToken.kind === ts.SyntaxKind.BarBarToken &&
          containsCall(cursor.right) &&
          isAlwaysTruthyAbsentGuard(cursor.left, reqs)
        )
          return true
        if (
          ts.isBinaryExpression(cursor) &&
          cursor.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken &&
          containsCall(cursor.right) &&
          isAlwaysFalsyAbsentGuard(cursor.left, reqs)
        )
          return true
        if (ts.isIfStatement(cursor) && containsCall(cursor.thenStatement) && isAlwaysFalsyAbsentGuard(cursor.expression, reqs)) return true
        if (ts.isConditionalExpression(cursor) && containsCall(cursor.whenTrue) && isAlwaysFalsyAbsentGuard(cursor.condition, reqs))
          return true
      }
      if (ownerFn && ts.isMethodDeclaration(ownerFn) && (ts.isIdentifier(ownerFn.name) || ts.isStringLiteralLike(ownerFn.name))) {
        const mName = ownerFn.name.text
        if (!tainted.surfaceKeys.names.has(mName) && !isDeclaredInRuntimeHost(mName) && !hasAnyMemberCallNamed(mName)) {
          reqs.push(mName)
          return true
        }
      }
      if (ownerFn && ts.isFunctionExpression(ownerFn)) {
        const p = ownerFn.parent
        if (p && ts.isBinaryExpression(p) && p.operatorToken.kind === ts.SyntaxKind.EqualsToken && p.right === ownerFn) {
          const lhs = unwrapErasedExpression(p.left)
          if (
            ts.isPropertyAccessExpression(lhs) &&
            !ts.isPropertyAccessChain(lhs) &&
            !tainted.surfaceKeys.names.has(lhs.name.text) &&
            !isDeclaredInRuntimeHost(lhs.name.text) &&
            !hasAnyMemberCallNamed(lhs.name.text)
          ) {
            reqs.push(lhs.name.text)
            return true
          }
        }
      }
      if (
        ownerFn &&
        ts.isFunctionDeclaration(ownerFn) &&
        ownerFn.name &&
        !ownerFn.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)
      ) {
        const refs = flow.referencesToDeclaration(ownerFn)
        let sawCall = false
        for (const ref of refs) {
          if (ref === ownerFn.name) continue
          const c = ref.parent
          if (!ts.isCallExpression(c) || c.expression !== ref) return false
          sawCall = true
          if (!callSiteIsProvablyDead(c, reqs, depth + 1)) return false
        }
        if (sawCall) return true
      }
      return false
    }
    const reqs: string[] = []
    let allDead = true
    const scanCalls = (node: ts.Node): void => {
      if (!allDead || reachable.memberIsPruned(node)) return
      if (ts.isCallExpression(node)) {
        const c = unwrapErasedExpression(node.expression)
        if (ts.isPropertyAccessExpression(c) && !ts.isPropertyAccessChain(c) && c.name.text === methodName) {
          if (!callSiteIsProvablyDead(node, reqs, 0)) {
            allDead = false
            return
          }
        }
      }
      ts.forEachChild(node, scanCalls)
    }
    for (const file of files) if (!file.isDeclarationFile) for (const stmt of reachableStatementsOf(file)) scanCalls(stmt)
    const result = allDead ? reqs : null
    methodPropertyIsUnenteredCache.set(fnExpr, result)
    return result
  }
  const privateFieldParamAllowedCache = new Map<string, ReadonlySet<ts.Node> | null>()
  const privateNonEscapingFieldContainerParam = (param: ts.ParameterDeclaration, fieldKey: string): ReadonlySet<ts.Node> | null => {
    const cacheKey = `${param.pos}:${fieldKey}`
    if (privateFieldParamAllowedCache.has(cacheKey)) return privateFieldParamAllowedCache.get(cacheKey)!
    const fail = (): null => {
      privateFieldParamAllowedCache.set(cacheKey, null)
      return null
    }
    const fn = param.parent
    if (!ts.isFunctionDeclaration(fn) || !fn.name || param.dotDotDotToken) return fail()
    const paramOnlyUsesField = (pDecl: ts.ParameterDeclaration): boolean => {
      for (const ref of flow.referencesToDeclaration(pDecl)) {
        if (ref === pDecl.name) continue
        const p = ref.parent
        if (ts.isPropertyAccessExpression(p) && !ts.isPropertyAccessChain(p) && p.expression === ref && p.name.text === fieldKey) continue
        return false
      }
      return true
    }
    if (!paramOnlyUsesField(param)) return fail()
    const isFreshObjOrFactory = (expr: ts.Expression): boolean => {
      const inner = unwrapErasedExpression(expr)
      if (ts.isObjectLiteralExpression(inner)) return true
      if (ts.isCallExpression(inner) && ts.isIdentifier(unwrapErasedExpression(inner.expression))) {
        const factory = bindingOf(unwrapErasedExpression(inner.expression))
        if (factory && ts.isFunctionDeclaration(factory) && factory.body) {
          let sawRet = false
          let allFresh = true
          const scan = (n: ts.Node): void => {
            if (!allFresh) return
            if (n !== factory.body && ts.isFunctionLike(n)) return
            if (ts.isReturnStatement(n)) {
              sawRet = true
              if (!n.expression || !ts.isObjectLiteralExpression(unwrapErasedExpression(n.expression))) allFresh = false
              return
            }
            ts.forEachChild(n, scan)
          }
          scan(factory.body)
          return sawRet && allFresh
        }
      }
      return false
    }
    const paramIdx = fn.parameters.indexOf(param)
    const allowed = new Set<ts.Node>([param])
    const checkedVars = new Set<ts.VariableDeclaration>()
    let sawCall = false
    for (const ref of flow.referencesToDeclaration(fn)) {
      if (ref === fn.name) continue
      const call = ref.parent
      if (!call || !ts.isCallExpression(call) || call.expression !== ref || call.arguments.some(ts.isSpreadElement)) return fail()
      sawCall = true
      const arg = call.arguments[paramIdx]
      if (!arg) return fail()
      const argId = unwrapErasedExpression(arg)
      if (!ts.isIdentifier(argId)) return fail()
      const vDecl = bindingOf(argId)
      if (!vDecl || !ts.isVariableDeclaration(vDecl) || !vDecl.initializer || !neverReassigned(vDecl)) return fail()
      if (!isFreshObjOrFactory(vDecl.initializer)) return fail()
      allowed.add(vDecl)
      if (checkedVars.has(vDecl)) continue
      checkedVars.add(vDecl)
      for (const vRef of flow.referencesToDeclaration(vDecl)) {
        if (vRef === vDecl.name) continue
        const vp = vRef.parent
        if (ts.isPropertyAccessExpression(vp) && !ts.isPropertyAccessChain(vp) && vp.expression === vRef && vp.name.text === fieldKey)
          continue
        if (vp && ts.isCallExpression(vp) && vp.arguments.includes(vRef) && !vp.arguments.some(ts.isSpreadElement)) {
          const calleeId = unwrapErasedExpression(vp.expression)
          if (ts.isIdentifier(calleeId)) {
            const calleeFn = bindingOf(calleeId)
            const ai = vp.arguments.indexOf(vRef)
            if (calleeFn && ts.isFunctionDeclaration(calleeFn) && ai >= 0 && ai < calleeFn.parameters.length) {
              const calleeParam = calleeFn.parameters[ai]!
              if (!calleeParam.dotDotDotToken && paramOnlyUsesField(calleeParam)) {
                allowed.add(calleeParam)
                continue
              }
            }
          }
        }
        return fail()
      }
    }
    if (!sawCall) return fail()
    privateFieldParamAllowedCache.set(cacheKey, allowed)
    return allowed
  }
  const filterDisjointTagFieldValues = (
    readAccess: ts.PropertyAccessExpression,
    values: readonly ts.Expression[]
  ): readonly ts.Expression[] => {
    const readTag = switchTagRestrictionOf(readAccess.expression, readAccess)
    const neverWritten = readTag !== null && tagValuesNeverWrittenAfterInit(readTag.tagKey, readTag.values)
    if (process.env['GEA_DEBUG_ORDINARY_ORIGIN'] && readAccess.name.text === 'stateNode') {
      process.stderr.write(
        `[TAG-FILTER] ${readAccess.getText()} readTag=${readTag ? `${readTag.tagKey}:{${[...readTag.values].join(',')}}` : 'null'} neverWritten=${neverWritten} in=${values.length}\n`
      )
    }
    if (readTag !== null && neverWritten) {
      retainRequirements(readAccess, [
        { intrinsic: 'Object', prototypeKeys: { names: [readTag.tagKey] }, prototypeAbsentNames: [readTag.tagKey], location: readAccess }
      ])
    }
    const key = readAccess.name.text
    const readReceiverInner = unwrapErasedExpression(readAccess.expression)
    const readReceiverDecl = ts.isIdentifier(readReceiverInner) ? bindingOf(readReceiverInner) : null
    const filtered: ts.Expression[] = []
    for (const value of values) {
      const parent = value.parent
      if (parent && ts.isBinaryExpression(parent) && parent.operatorToken.kind === ts.SyntaxKind.EqualsToken && parent.right === value) {
        const left = unwrapErasedExpression(parent.left)
        if (ts.isPropertyAccessExpression(left) && !ts.isPropertyAccessChain(left) && left.name.text === key) {
          const wRecv = unwrapErasedExpression(left.expression)
          if (ts.isIdentifier(wRecv)) {
            const wDecl = bindingOf(wRecv)
            if (wDecl && ts.isParameter(wDecl)) {
              const allowed = privateNonEscapingFieldContainerParam(wDecl, key)
              if (allowed !== null && (!readReceiverDecl || !allowed.has(readReceiverDecl))) continue
            }
          }
        }
      }
      if (readTag !== null && neverWritten) {
        if (parent && ts.isBinaryExpression(parent) && parent.operatorToken.kind === ts.SyntaxKind.EqualsToken && parent.right === value) {
          const left = unwrapErasedExpression(parent.left)
          if (ts.isPropertyAccessExpression(left)) {
            const writeTag = switchTagRestrictionOf(left.expression, parent)
            if (writeTag !== null && writeTag.tagKey === readTag.tagKey && [...writeTag.values].every((v) => !readTag.values.has(v)))
              continue
          }
        }
        const rhs = unwrapErasedExpression(value)
        if (ts.isPropertyAccessExpression(rhs) && !ts.isPropertyAccessChain(rhs) && rhs.name.text === key) {
          const rhsTag = switchTagRestrictionOf(rhs.expression, rhs)
          if (rhsTag === null) continue
        }
      }
      if (
        readTag !== null &&
        parent &&
        ts.isPropertyAssignment(parent) &&
        parent.initializer === value &&
        ts.isObjectLiteralExpression(parent.parent)
      ) {
        const objLit = parent.parent
        const hasTagProp = objLit.properties.some(
          (p) =>
            (ts.isPropertyAssignment(p) || ts.isShorthandPropertyAssignment(p)) &&
            (ts.isIdentifier(p.name) || ts.isStringLiteralLike(p.name)) &&
            p.name.text === readTag.tagKey
        )
        if (!hasTagProp) continue
      }
      const wOwner = ts.findAncestor(value, ts.isFunctionLike)
      if (wOwner && ts.isFunctionExpression(wOwner)) {
        const deadReqs = methodPropertyIsUnenteredShared(wOwner)
        if (deadReqs !== null) {
          if (deadReqs.length > 0)
            retainRequirements(value, [
              {
                intrinsic: 'Object',
                prototypeKeys: { names: [...new Set(deadReqs)] },
                prototypeAbsentNames: [...new Set(deadReqs)],
                location: value
              }
            ])
          continue
        }
      }
      filtered.push(value)
    }
    if (process.env['GEA_DEBUG_ORDINARY_ORIGIN'] && readAccess.name.text === 'stateNode') {
      process.stderr.write(`[TAG-FILTER] ${readAccess.getText()} out=${filtered.length}\n`)
    }
    return filtered
  }
  const programWideNonAmbientFieldValuesOf = (key: string, readAccess?: ts.PropertyAccessExpression): readonly ts.Expression[] | null => {
    if (dynamicCodeCalleeExists() || tainted.surfaceKeys.every || tainted.surfaceKeys.names.has(key) || isDeclaredInDeclarationFiles(key))
      return null
    ensureProgramFieldWriteValues()
    const entries = programFieldWriteValues.get(key) ?? []
    const values = entries.map((entry) => entry.value)
    return readAccess ? filterDisjointTagFieldValues(readAccess, values) : values
  }
  const globallyAbsentProperties = new Map<string, boolean>()
  const isGloballyAbsentProperty = (key: string): boolean => {
    if (
      dynamicCodeCalleeExists() ||
      unresolvedMemberWrites.has(key) ||
      keySetTouches(tainted.surfaceKeys, { names: [key] }) ||
      keySetTouches(visitWrittenKeys.surfaceKeys, { names: [key] })
    )
      return false
    const cached = globallyAbsentProperties.get(key)
    if (cached !== undefined) return cached
    if (sourceDefinedOrWrittenPropertyNames === null) {
      exclusiveFreshNativeMember(key)
    }
    if (sourceDefinedOrWrittenPropertyNames?.has(key)) {
      globallyAbsentProperties.set(key, false)
      return false
    }
    let foundInDecl = false
    const scanDecl = (node: ts.Node): void => {
      if (foundInDecl) return
      if (
        (ts.isMethodSignature(node) || ts.isPropertySignature(node) || ts.isMethodDeclaration(node) || ts.isPropertyDeclaration(node)) &&
        (ts.isIdentifier(node.name) || ts.isStringLiteralLike(node.name)) &&
        node.name.text === key
      ) {
        foundInDecl = true
        return
      }
      ts.forEachChild(node, scanDecl)
    }
    for (const file of declarationFiles) {
      if (foundInDecl) break
      scanDecl(file)
    }
    globallyAbsentProperties.set(key, !foundInDecl)
    return !foundInDecl
  }
  const absentPropertyPredecessorExcludes = (expression: ts.Expression): boolean => {
    if (trustSeed.rejectedCallableProofs.has(expression)) return false
    let current: ts.Node | undefined = expression
    while (current && !ts.isFunctionLike(current) && !ts.isSourceFile(current)) {
      const parent: ts.Node | undefined = current.parent
      if (parent && ts.isBlock(parent)) {
        const index = parent.statements.indexOf(current as ts.Statement)
        for (let i = 0; i < index; i++) {
          const stmt = parent.statements[i]!
          if (!ts.isForStatement(stmt) || !stmt.initializer || !ts.isVariableDeclarationList(stmt.initializer) || !stmt.condition) continue
          const cond = unwrapErasedExpression(stmt.condition)
          if (!ts.isPropertyAccessExpression(cond) || !ts.isIdentifier(cond.expression)) continue
          const targetName = cond.expression.text
          for (const decl of stmt.initializer.declarations) {
            if (!ts.isIdentifier(decl.name) || decl.name.text !== targetName || !decl.initializer) continue
            const init = unwrapErasedExpression(decl.initializer)
            if (!ts.isPropertyAccessExpression(init) || ts.isPropertyAccessChain(init)) continue
            const prop = init.name.text
            if (isGloballyAbsentProperty(prop)) {
              retainRequirements(expression, [
                { intrinsic: 'Object', prototypeKeys: { names: [prop] }, prototypeAbsentNames: [prop], location: init }
              ])
              return true
            }
          }
        }
      }
      current = parent
    }
    return false
  }
  let traceOrdinaryOrigin = false
  const traceOrdinaryParent = new Map<ts.Node, ts.Node>()
  const freshProgramObjectOrigin = seededOriginSolver((key: ts.Node) => {
    if (ts.isExpression(key) && (switchExcludesEffect(key) || absentPropertyPredecessorExcludes(key)))
      return { seed: false, admitted: true, dependencies: [] }
    const answer = programObjectOriginRule(key)
    if (traceOrdinaryOrigin) {
      for (const dep of answer.dependencies) {
        if (!traceOrdinaryParent.has(dep)) traceOrdinaryParent.set(dep, key)
      }
      if (!answer.admitted) {
        debugSite(key, 'ordinary origin reached an unproved value')
        const chain: string[] = []
        let cur: ts.Node | undefined = key
        for (let step = 0; step < 15 && cur; step++) {
          const sf = cur.getSourceFile()
          const pos = sf.getLineAndCharacterOfPosition(cur.getStart(sf))
          chain.push(`  #${step} ${pos.line + 1}:${pos.character + 1} ${cur.getText(sf).replace(/\s+/g, ' ').slice(0, 90)}`)
          cur = traceOrdinaryParent.get(cur)
        }
        process.stderr.write(`[ORIGIN-CHAIN]\n${chain.join('\n')}\n`)
      }
    }
    return answer
  }, true)
  // Reading an own descriptor cannot enter a proxy trap on a stock
  // intrinsic. This does not make the intrinsic fresh or safe to mutate.
  const descriptorReceiverOrigin = seededOriginSolver((key: ts.Node) => {
    if (ts.isExpression(key) && !allIntrinsicTrustInvalidated && !dynamicCodeCalleeExists()) {
      const value = unwrapErasedExpression(key)
      const prototype = ts.isPropertyAccessExpression(value) && value.name.text === 'prototype'
      const owner = prototype ? value.expression : value
      const symbol = ts.isIdentifier(owner) && intrinsicConstructorSeedOf(owner)
      if (
        symbol &&
        !intrinsicSymbolIsOverwritten(symbol) &&
        !keySetTouches(tainted.surfaceKeys, { names: [symbol.name] }) &&
        (!prototype || intrinsicPrototypeDeclarationOf(value) !== null)
      )
        return { seed: true, admitted: true, dependencies: [] }
    }
    return programObjectOriginRule(key)
  }, true)
  const reflectiveReceiverIsFreshConstruction = (receiver: ts.Expression): boolean => {
    const reference = unwrapErasedExpression(receiver)
    if (!ts.isIdentifier(reference) || trustSeed.rejectedCallableProofs.has(receiver) || dynamicCodeCalleeExists()) return false
    const binding = bindingOf(reference)
    if (!binding || !ts.isVariableDeclaration(binding) || !binding.initializer) return false
    const initial = binding.initializer
    const initializer = unwrapErasedExpression(initial)
    const origin =
      ts.isBinaryExpression(initializer) && initializer.operatorToken.kind === ts.SyntaxKind.EqualsToken
        ? unwrapErasedExpression(initializer.right)
        : initializer
    if (!ts.isNewExpression(origin) || !ts.isIdentifier(origin.expression) || trustSeed.rejectedCallableProofs.has(origin)) return false
    const proof = invocationLedger.capture(() => {
      const inputs = sourceBindingValuesOf(checker, flow, binding, undefined, reference)
      if (!inputs?.includes(initial)) return false
      if (inputs.length !== 1) {
        const operand = outermostErasureOf(reference)
        const call = operand.parent
        const statement = call.parent
        const file = reference.getSourceFile()
        if (
          !ts.isCallExpression(call) ||
          !ts.isExpressionStatement(statement) ||
          statement.expression !== call ||
          statement.parent !== file ||
          !ts.isVariableDeclarationList(binding.parent) ||
          !ts.isVariableStatement(binding.parent.parent) ||
          binding.parent.parent.parent !== file ||
          binding.parent.parent.end > statement.pos ||
          !flow.writesToDeclaration(binding).every((write) => {
            if (write.slot !== 'whole' || write.site === binding) return true
            const store = write.site.parent
            return ts.isExpressionStatement(store) && store.parent === file && statement.end <= store.pos
          })
        )
          return false
      }
      return sourceValueSessionOf(checker, flow).sourceFunctionConstructionReturnsOf(origin)?.length === 0
    })
    if (proof.value) retainRequirements(receiver, proof.requirements)
    return proof.value
  }

  progress('host-mutations closing alias census for opaque arguments')
  finishCensus()
  progress('host-mutations alias census finished; inspecting reachable statements')
  for (const file of files) {
    if (file.isDeclarationFile) continue
    for (const statement of reachableStatementsOf(file)) visit(statement)
  }
  progress(`host-mutations statement scan finished; checking ${deferredSurfaceWrites.size} deferred surface receivers`)
  let unprovenSurfaceWrite: ts.Expression | undefined
  const unenteredWriteBodies = new Map<ts.FunctionDeclaration, readonly IntrinsicProtocolRequirement[] | null>()
  // With '*' every consumer refuses already. Otherwise: no name this run
  // trusted may have been written by its own visit; a `for-in` key set holds
  // every key Object.prototype may carry; and a key set's intrinsic
  // assumptions hold against this very result. See `CensusSeed`.
  if (!tainted.has('*') && !allIntrinsicTrustInvalidated) {
    // Evaluated before the ledger checks below: the parameter proofs it asks
    // file their intrinsic requirements with `invocationRequirements`.
    const traceAllSurfaceWrites = process.env['GEA_DEBUG_GLOBAL_MUTATION'] === 'surface-writes'
    for (const receiver of new Set([...deferredSurfaceWrites.keys(), ...deferredDescriptorTargets, ...deferredReflectiveWrites.keys()])) {
      const reportSite = process.env['GEA_PROGRESS'] === '1' ? receiver.getSourceFile() : null
      const sourceLabel =
        reportSite === null
          ? ''
          : `${displayPath(reportSite.fileName)}:${reportSite.getLineAndCharacterOfPosition(receiver.getStart(reportSite)).line + 1}`
      const reflective = deferredReflectiveWrites.get(receiver)
      deferredReflectiveWrites.delete(receiver)
      const bulk = openBulkDestinations.get(receiver)
      if (reflective && bulk) {
        // Only this member's complete writer set can exempt an open-key
        // copy. A program-wide list of initializers sharing the same name
        // would also clear unrelated, externally supplied receivers.
        const proof = invocationLedger.capture(() => {
          if (trustSeed.rejectedCallableProofs.has(receiver) || dynamicCodeCalleeExists()) return false
          // A forwarding parameter has no allocation of its own. Its
          // complete, unchanged entry set must consist solely of members
          // that pass the same check as an inline target.
          const inputs = ts.isParameter(bulk.destination)
            ? sourceValueSessionOf(checker, flow).closedParameterEntrySourcesOf(bulk.destination)
            : [bulk.destination]
          if (!inputs?.length) return false
          return inputs.every((input) => {
            const member = unwrapErasedExpression(input)
            if (!ts.isPropertyAccessExpression(member) || ts.isPropertyAccessChain(member) || !ts.isIdentifier(member.expression))
              return false
            const sources =
              closedValueOriginAuthorityOf(checker, flow, member).fieldValuesOf(member) ??
              sourceValueSessionOf(checker, flow).guardedConstructorWriterSourcesOf(member, 'all-origins')
            if (!sources?.length) return false
            let allocated = false
            for (const source of sources) {
              const origin = unwrapErasedExpression(source)
              if (isVacuousOrigin(flow, origin)) continue
              if (!ts.isObjectLiteralExpression(origin) && !ts.isArrayLiteralExpression(origin)) return false
              allocated = true
            }
            return allocated
          })
        })
        if (proof.value) retainRequirements(receiver, proof.requirements)
        else recordReflectiveWrite(receiver, reflective)
        continue
      }
      if ((reflective || deferredDescriptorTargets.has(receiver)) && !trustSeed.rejectedCallableProofs.has(receiver)) {
        const guard = stockReflectFallbackGuardOf(checker, receiver)
        const symbol = guard && checker.getSymbolAtLocation(guard.expression)
        const binding = symbol && identities.symbolValueDeclarationId(symbol, guard.expression)
        const requirement: IntrinsicProtocolRequirement | null = guard && { intrinsic: 'Reflect', member: 'construct', location: guard }
        // The stock Reflect object has a truthy construct method. An
        // effect confined to the fallback cannot be its first replacement.
        if (
          requirement &&
          binding &&
          !tainted.reboundBindings.has(binding) &&
          !keySetTouches(tainted.surfaceKeys, { names: ['Reflect'] }) &&
          failedIntrinsicProtocolRequirements({ checker, identities, globalHostMutationTaint: tainted, isStandardLibraryDeclaration }, [
            requirement
          ]).length === 0
        ) {
          retainRequirements(receiver, [requirement])
          continue
        }
      }
      if (
        deferredDescriptorTargets.has(receiver) &&
        !reflective &&
        !deferredSurfaceWrites.has(receiver) &&
        descriptorReceiverOrigin(receiver) !== 'refused'
      )
        continue
      // For a read of an ordinary instance's constructor prototype,
      // check the instance origin rather than treating an opaque external
      // constructor as a safe descriptor target.
      if (
        deferredDescriptorTargets.has(receiver) &&
        !reflective &&
        !deferredSurfaceWrites.has(receiver) &&
        ts.isPropertyAccessExpression(receiver) &&
        receiver.name.text === 'prototype' &&
        ts.isPropertyAccessExpression(receiver.expression) &&
        receiver.expression.name.text === 'constructor' &&
        statedModuleSetOf(flow) &&
        !nodes.some((node) => ts.isIdentifier(node) && node.text === 'Proxy') &&
        !dynamicCodeCalleeExists() &&
        !flow.accessorNames.has('constructor') &&
        !unresolvedMemberWrites.has('constructor') &&
        !unresolvedMemberWrites.has('prototype') &&
        !keySetTouches(tainted.surfaceKeys, { names: ['constructor', 'prototype'] }) &&
        freshProgramObjectOrigin(receiver.expression.expression) !== 'refused'
      )
        continue
      // An opaque target can arrive from outside the program, including
      // a Proxy whose descriptor trap mutates the intrinsic surface.
      traceOrdinaryOrigin = !!watchedOrdinaryOrigin && (watchedOrdinaryOrigin === '*' || receiver.getText() === watchedOrdinaryOrigin)
      try {
        if (switchExcludesEffect(receiver)) {
          debugSite(receiver, 'switch excludes surface write')
          continue
        }
        // The receiver origin directly answers the mutation question.
        // A reachability proof can depend on unrelated arguments of every
        // caller, so ask it only when the receiver can still be a surface.
        if (progressed(`host-mutations ordinary receiver at ${sourceLabel}`, () => freshProgramObjectOrigin(receiver)) !== 'refused') {
          if (traceAllSurfaceWrites || traceOrdinaryOrigin) debugSite(receiver, 'ordinary receiver excludes surface write')
          continue
        }
        if (abruptHostExcludesEffect(receiver)) continue
        const body = ts.findAncestor(receiver, ts.isFunctionLike)
        if (body && ts.isFunctionDeclaration(body) && !trustSeed.rejectedUnenteredBodyProofs.has(body)) {
          let unentered = unenteredWriteBodies.get(body)
          if (unentered === undefined) {
            const proof = progressed(`host-mutations enclosing predicate at ${sourceLabel}`, () =>
              invocationLedger.capture(() => sourceValueSessionOf(checker, flow).predicateExcludesAllCalls(body))
            )
            unentered = proof.value ? proof.requirements : null
            unenteredWriteBodies.set(body, unentered)
          }
          if (unentered !== null) {
            debugSite(receiver, 'predicate excludes surface write')
            continue
          }
        }
        const access = deferredSurfaceWrites.get(receiver)
        if (reflective && !access && !deferredDescriptorTargets.has(receiver)) {
          recordReflectiveWrite(receiver, reflective)
          continue
        }
        if (
          access &&
          ts.isElementAccessExpression(access) &&
          !deferredDescriptorTargets.has(receiver) &&
          !trustSeed.rejectedComputedKeyProofs.has(access.argumentExpression) &&
          !dynamicCodeCalleeExists()
        ) {
          const key = access.argumentExpression
          const sources = sourceValueSessionOf(checker, flow)
          const proof = invocationLedger.capture(() => {
            const exact = invocationLedger.guard(
              () => {
                const values = progressed(`host-mutations exact write keys at ${sourceLabel}`, () => sources.valuesOf(key))
                return values !== null && values.every(ts.isStringLiteralLike)
                  ? { names: [...new Set(values.map((value) => value.text))], numeric: false }
                  : null
              },
              (domain) => domain !== null
            )
            return (
              exact ??
              (flow.hasComputedAccessorName
                ? null
                : progressed(`host-mutations guarded write keys at ${sourceLabel}`, () => sources.guardedEnumerationWriteKeysOf(key)))
            )
          })
          if (proof.value !== null) {
            const { names, numeric } = proof.value
            // Finite keys can limit a write to an unknown surface only
            // when assigning them cannot invoke a setter with wider effects.
            if (
              (!numeric || (![...hostAccessorNames].some(isCanonicalNumericKey) && ![...flow.accessorNames].some(isCanonicalNumericKey))) &&
              names.every(
                (name) =>
                  name !== '__proto__' &&
                  name !== 'prototype' &&
                  name !== 'globalThis' &&
                  !hostAccessorNames.has(name) &&
                  !flow.accessorNames.has(name)
              )
            ) {
              retainComputedKeyRequirements(key, proof.requirements)
              for (const name of names) taintSurfaceKey(keyOfName(name), access, 'deferred assignment receiver', 'dynamic assignment key')
              if (numeric) taintSurfaceKey(numericKeys, access, 'deferred assignment receiver', 'dynamic assignment key')
              continue
            }
          }
        }
        unprovenSurfaceWrite ??= receiver
        if (!traceAllSurfaceWrites) break
        debugSite(receiver.parent, `unproved surface write receiver ${receiver.getText().replace(/\s+/g, ' ')}`)
      } finally {
        traceOrdinaryOrigin = false
      }
    }
  }
  for (const [receiver, write] of deferredReflectiveWrites) {
    // Only the possible surface identity of this receiver was deferred.
    // Exact fresh construction can exclude it even when unrelated effects
    // stopped the ordinary origin pass. Any independent stamps remain.
    if (reflectiveReceiverIsFreshConstruction(receiver)) {
      if (watchedOrdinaryOrigin === receiver.getText()) debugSite(receiver, 'fresh construction excludes deferred reflective receiver')
      continue
    }
    recordReflectiveWrite(receiver, write)
  }
  flushNarrowedArgumentStamps()
  flushAmbientGlobalFunctionCalls()
  progress('host-mutations deferred effects resolved; validating dependencies')
  const replay = (reason: string, seed: CensusSeed): HostMutationTaint => {
    progress(`host-mutations replay: ${reason} (all=${seed.all}, distrusted names=${seed.names.size})`)
    return censusGlobalHostMutations(
      checker,
      identities,
      files,
      names,
      hostBindings,
      flow,
      reachable,
      nativeReceiverDeclarations,
      nativeReceiverSymbols,
      nativeConstructorSymbols,
      publishedTypeAt,
      declarationFiles,
      computedKeysOf,
      staticCommonJsRequireOutcomeOf,
      hostSidecarMembers,
      seed
    )
  }
  const protocolContext = { checker, identities, globalHostMutationTaint: tainted, isStandardLibraryDeclaration }
  const failuresOf = intrinsicProtocolValidator(protocolContext, true)
  // The host schedules the callback and writes no argument properties. The
  // statement scan still visits the operands and the authored callback body.
  // Validate this separately even when another effect taints the whole realm.
  if (deferredRegistrationRequirements.size > 0) {
    const rejectedCallableProofs = new Set(trustSeed.rejectedCallableProofs)
    for (const [call, requirements] of deferredRegistrationRequirements) {
      if (failuresOf(requirements).length > 0) rejectedCallableProofs.add(call)
    }
    if (rejectedCallableProofs.size > trustSeed.rejectedCallableProofs.size)
      return replay('restore revoked deferred native registration effects', { ...trustSeed, rejectedCallableProofs })
  }
  const unenteredBodies = new Map(trustSeed.unenteredBodies)
  const rejectedUnenteredBodyProofs = new Set(trustSeed.rejectedUnenteredBodyProofs)
  // Before any of these private bodies can cause its first effect, one of
  // their entries must run. Validate the complete entry proofs against all
  // effects that can precede that first entry. If a body is restored, the
  // next census rechecks the survivors with its effects present again.
  for (const [body, requirements] of unenteredBodies) {
    if (failuresOf(requirements).length === 0) continue
    unenteredBodies.delete(body)
    rejectedUnenteredBodyProofs.add(body)
  }
  if (unenteredBodies.size !== (trustSeed.unenteredBodies?.size ?? 0))
    return replay('restore private body effects', { ...trustSeed, unenteredBodies, rejectedUnenteredBodyProofs })

  const hasLocatedBodyEffect = (body: ts.FunctionDeclaration): boolean => {
    const inside = (site: ts.Node): boolean => ts.findAncestor(site, (node) => node === body.body) !== undefined
    const touches = (sites: ReadonlySet<ts.Node> | null | undefined): boolean => !!sites && [...sites].some(inside)
    if (touches(tainted.surfaceWildcardSites)) return true
    for (const name of tainted.surfaceKeys.names) if (touches(tainted.surfaceNamedSitesOf(name))) return true
    for (const sites of tainted.unresolvedMemberWriteSites.values()) if (touches(sites)) return true
    for (const id of tainted.taintedObjects()) {
      if (touches(tainted.objectWildcardSitesOf(id))) return true
      for (const name of tainted.keysOf(id)?.names ?? []) if (touches(tainted.objectNamedSitesOf(id, name))) return true
    }
    return false
  }
  for (const [body, requirements] of unenteredWriteBodies) {
    if (requirements !== null && hasLocatedBodyEffect(body)) unenteredBodies.set(body, requirements)
  }
  if (unenteredBodies.size !== (trustSeed.unenteredBodies?.size ?? 0)) {
    if (process.env['GEA_DEBUG_GLOBAL_MUTATION'])
      process.stderr.write(`[UNENTERED-EFFECT] replaying with ${unenteredBodies.size} private bodies provisionally omitted\n`)
    return replay('omit unentered private body effects', { ...trustSeed, unenteredBodies })
  }
  let passiveArgumentCandidates: ReadonlyMap<ts.CallExpression, readonly IntrinsicProtocolRequirement[]> | undefined
  const nominatePassiveArgumentEffects = (): ReadonlyMap<ts.CallExpression, readonly IntrinsicProtocolRequirement[]> => {
    if (passiveArgumentCandidates) return passiveArgumentCandidates
    const surviving = new Map<ts.CallExpression, readonly IntrinsicProtocolRequirement[]>()
    const candidates = new Map<ts.FunctionExpression, readonly IntrinsicProtocolRequirement[] | null>()
    const unreadWrappers = new Map<ts.BinaryExpression, readonly IntrinsicProtocolRequirement[] | null>()
    const unreadStoreProofs = new WeakMap<IntrinsicProtocolRequirement, readonly IntrinsicProtocolRequirement[]>()
    for (const call of new Set([...opaqueArgumentEffectSites, ...opaqueArgumentSurfaceSites])) {
      // Creating the inline export does not execute its body. If the exact
      // store has no readers, any callbacks created inside that body also
      // have no entry through it. Keep the store itself in the census and
      // validate its inherited-setter receipt with the other effect proofs.
      const topLevelStatement = ts.findAncestor(
        call,
        (node): node is ts.ExpressionStatement => ts.isExpressionStatement(node) && ts.isSourceFile(node.parent)
      )
      const store = topLevelStatement?.expression
      if (topLevelStatement && store && ts.isBinaryExpression(store) && store.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
        const outer = unwrapErasedExpression(store.right)
        if ((ts.isFunctionExpression(outer) || ts.isArrowFunction(outer)) && ts.findAncestor(call, (node) => node === outer.body)) {
          const requirement = sourceCommonJsUnreadCallableStoreOf(flow, topLevelStatement)
          if (requirement) {
            let proof = unreadStoreProofs.get(requirement)
            if (!proof) unreadStoreProofs.set(requirement, (proof = [requirement]))
            surviving.set(call, proof)
            tracePassiveEffect?.(call, 'unread inline CommonJS callable nominated')
            continue
          }
          let requirements = unreadWrappers.get(store)
          if (requirements === undefined) {
            const installation = sourceCommonJsCallableInstallationOf(flow, store)
            requirements = null
            if (installation?.callable === outer && installation.reads.length === 0) {
              const proof = invocationLedger.capture(
                () =>
                  commonJsExportPublicationReads(flow, installation, (statement, read) =>
                    statementCompletionPrecedesRead(checker, flow, statement, read)
                  )?.length === 0
              )
              if (proof.value && proof.requirements.length) requirements = proof.requirements
            }
            unreadWrappers.set(store, requirements)
            reportCommonJsActivation(store, requirements ? 'closed unread inline callable' : 'no closed unread inline callable')
          }
          if (requirements) {
            surviving.set(call, requirements)
            tracePassiveEffect?.(call, 'structurally unread inline CommonJS callable nominated')
            continue
          }
        }
      }
      const owner = ts.findAncestor(call, ts.isFunctionLike)
      if (!owner || !ts.isFunctionExpression(owner) || !ts.findAncestor(call, (node) => node === owner.body)) continue
      let requirements = candidates.get(owner)
      if (requirements === undefined) {
        const statement = ts.findAncestor(owner, ts.isExpressionStatement)
        requirements = null
        if (
          ts.isConditionalExpression(outermostErasureOf(owner).parent) &&
          sourceValueSessionOf(checker, flow).unreadPrivateCallableInitializerIsUnentered(owner)
        )
          requirements = []
        else if (statement && prototypeFunctionInstallOf(statement)?.value === owner) {
          const proof = invocationLedger.capture(
            () => sourceValueSessionOf(checker, flow).privateCallableExecutionOf(owner) === 'unentered'
          )
          if (proof.value && proof.requirements.some((requirement) => requirement.passivePrototypeFirstEntry?.includes(owner)))
            requirements = proof.requirements
        }
        candidates.set(owner, requirements)
      }
      if (requirements === null) tracePassiveEffect?.(call, 'dormant entry proof unavailable')
      else {
        surviving.set(call, requirements)
        tracePassiveEffect?.(call, `dormant entry nominated with ${requirements.length} requirements`)
      }
    }
    passiveArgumentCandidates = surviving
    return surviving
  }
  const earlyArrayEffects = trustSeed.earlyArrayArgumentEffects
  if ([...(earlyArrayEffects?.values() ?? [])].some((requirements) => failuresOf(requirements).length > 0)) {
    const restored = new Map(earlyArrayEffects)
    for (const [call, requirements] of restored) if (failuresOf(requirements).length > 0) restored.delete(call)
    return replay('restore revoked early array argument effects', { ...trustSeed, earlyArrayArgumentEffects: restored })
  }
  let earlyArrayCohort:
    | {
        readonly receipts: ReadonlyMap<ts.CallExpression, readonly IntrinsicProtocolRequirement[]>
        readonly passive: ReadonlyMap<ts.CallExpression, readonly IntrinsicProtocolRequirement[]>
        readonly scalar: ReadonlySet<ts.CallExpression>
        readonly validate: ReturnType<typeof intrinsicProtocolValidator>
      }
    | null
    | undefined
  const earlyArrayArgumentCohort = () => {
    if (earlyArrayCohort !== undefined) return earlyArrayCohort
    earlyArrayCohort = null
    // Admit only the same lexical candidates used by the normal array
    // cohort. The cheap bound merely nominates; it never waives a lookup.
    const candidates = new Set([...opaqueArgumentEffectSites, ...opaqueArgumentSurfaceSites])
    const pending = new Set([...candidates].filter(lexicalArrayAppendCandidate))
    const selector = process.env.GEA_DEBUG_EARLY_ARRAY_COHORT
    const watched = selector && [...containsGlobalAsked.keys()].find((call) => call.getText() === selector)
    const report = (stage: string) => {
      if (watched) debugSite(watched, `[EARLY-ARRAY-COHORT] ${stage}`)
    }
    if (watched) {
      if (!candidates.has(watched)) {
        report(
          `no direct provisional argument stamp: asks=${containsGlobalAsked.get(watched)} narrowedWildcard=${narrowedArgumentWildcardSites.has(watched)}`
        )
      } else if (!pending.has(watched)) report('lexical Array candidate declined')
      else report(`lexical candidate selected: cohort=${pending.size}`)
    } else if (selector) process.stderr.write(`[EARLY-ARRAY-COHORT] ${selector}: call was not visited by the argument census\n`)
    if (pending.size > 32) report(`candidate cap exceeded: ${pending.size} > 32`)
    if (pending.size === 0 || pending.size > 32) return null
    const passive = new Map(nominatePassiveArgumentEffects())
    const scalar = new Set([...candidates].filter((call) => literalScalarStaticMemberOf(call) !== null))
    if (watched) report(`related candidates: passive=${passive.size} literal static=${scalar.size}`)
    const source = sourceValueSessionOf(checker, flow)
    const receipts = new Map<ts.CallExpression, readonly IntrinsicProtocolRequirement[]>()
    while (pending.size > 0) {
      const observed = new HostMutationTaint()
      // Only provisional argument publications are removed. A hook body or
      // a replacement at this very call site still contributes its effects.
      const cohort = new Set([...pending, ...passive.keys(), ...scalar])
      observed.absorb(tainted, cohort, cohort)
      const observedContext = { ...protocolContext, globalHostMutationTaint: observed }
      const validate = intrinsicProtocolValidator(observedContext, true)
      const reportFailures = (stage: string, failures: readonly IntrinsicProtocolRequirement[]) => {
        for (const failure of failures.slice(0, 4)) {
          const query = failure.prototypeKeys ?? 'all'
          const why = explainIntrinsicProtocolFailure(observedContext, failure.intrinsic, failure.location, query)
          report(`${stage}: ${failure.intrinsic} ${intrinsicProtocolRequirementKind(failure) ?? 'whole'} (${why})`)
          const symbol = checker.resolveName(failure.intrinsic, failure.location, ts.SymbolFlags.Value, false)
          const prototype = symbol && checker.getTypeOfSymbolAtLocation(symbol, failure.location).getProperty('prototype')
          const prototypeId = prototype && identities.symbolDeclarationId(prototype)
          const sites =
            why === '*' || why.startsWith('surface:')
              ? observed.surfaceWildcardSites
              : prototypeId && why.startsWith('object:prototype:')
                ? observed.objectWildcardSitesOf(prototypeId)
                : undefined
          if (sites) for (const site of [...sites].slice(0, 3)) debugSite(site, '[EARLY-ARRAY-COHORT] retained wildcard witness')
        }
      }
      let changed = false
      for (const [call, requirements] of passive) {
        if (validate(requirements).length === 0) continue
        passive.delete(call)
        changed = true
      }
      for (const call of scalar) {
        if (startupIntrinsicCallHasNoUserEffects(observedContext, flow, call)) continue
        scalar.delete(call)
        changed = true
      }
      for (const call of pending) {
        const realm = stockArrayEffectRealmRequirements(checker, flow, call, 'push')
        const realmFailures = validate(realm)
        if (realmFailures.length !== 0) {
          if (watched === call) reportFailures('filtered inherited realm refused', realmFailures)
        } else {
          let known = receipts.get(call)
          if (!known) {
            const proof = invocationLedger.capture(
              () => source.stockArrayOperationEffectOf(call),
              (requirement) => validate([requirement]).length === 0
            )
            if (proof.value && proof.requirements.length) known = [...realm, ...proof.requirements]
            else if (watched === call)
              report(`closed receiver source proof declined: result=${proof.value} receipts=${proof.requirements.length}`)
          }
          if (known) {
            const effectFailures = validate(known)
            if (effectFailures.length === 0) {
              receipts.set(call, known)
              if (watched === call) report('full Array effect authenticated in filtered cohort')
              continue
            }
            if (watched === call) reportFailures('filtered receiver receipts refused', effectFailures)
          }
        }
        receipts.delete(call)
        pending.delete(call)
        changed = true
      }
      if (!changed) return (earlyArrayCohort = { receipts, passive, scalar, validate })
    }
    return null
  }
  let preserveEarlyArrays = false
  const rejectedInvocationProofs = (): Set<ts.Node> => {
    const rejectedCallableProofs = new Set(trustSeed.rejectedCallableProofs)
    for (const [call, requirements] of invocationRequirements) {
      const fact = ts.isCallExpression(call) ? sourceInvocationFacts.get(call) : undefined
      // A Script Function is also a property of the actual global object.
      // Binding integrity does not close its callers once that object enters
      // argument storage: the source reference inventory does not count
      // calls obtained from those implicit properties. Reject the conditional
      // frame using the same finalized identity graph that follows arguments
      // actual arguments, including aliases forwarded through source parameters.
      // A logical receiver has its own complete receiverUses continuation above;
      // binding it to a known body is not an argument-storage publication. Its
      // writes, returns and opaque escapes remain in the receiver alias census.
      const publishesGlobalCallable =
        fact !== undefined &&
        requirements.some((requirement) => requirement.sourceGlobalBinding !== undefined) &&
        fact.operands.args.some((operand) => aliasFacts(unwrapErasedExpression(operand)).global)
      const failures = publishesGlobalCallable ? [] : failuresOf(requirements)
      if (
        failures.length > 0 &&
        earlyArrayEffects === undefined &&
        process.env.GEA_EARLY_ARRAY_INVOCATION_COHORT === '1' &&
        ts.isCallExpression(call) &&
        sourceJointInvocationIsClosed(call)
      ) {
        const cohort = earlyArrayArgumentCohort()
        const preserved = cohort !== null && cohort.validate(requirements).length === 0
        if (watchesInvocationFact(call))
          debugSite(call, `[HOST-INVOCATION-RECEIPT] early array cohort=${cohort?.receipts.size ?? 0} preserved=${preserved}`)
        if (preserved) {
          preserveEarlyArrays = true
          continue
        }
      }
      if (publishesGlobalCallable || failures.length > 0) {
        rejectedCallableProofs.add(call)
        if (watchesInvocationFact(call)) {
          debugSite(call, `[HOST-INVOCATION-FACT] rejected global-publication=${publishesGlobalCallable} failures=${failures.length}`)
          for (const failure of failures.slice(0, 4)) {
            const reason = explainIntrinsicProtocolFailure(
              protocolContext,
              failure.intrinsic,
              failure.location,
              failure.prototypeKeys ?? 'all'
            )
            debugSite(
              failure.location,
              `[HOST-INVOCATION-RECEIPT] rejected ${failure.intrinsic} ${intrinsicProtocolRequirementKind(failure) ?? 'whole'} (${reason})`
            )
          }
        }
      }
    }
    return rejectedCallableProofs
  }
  if (!tainted.has('*')) {
    if (unprovenSurfaceWrite && process.env['GEA_DEBUG_GLOBAL_MUTATION']) {
      const access = unprovenSurfaceWrite.parent
      const site =
        (ts.isPropertyAccessExpression(access) || ts.isElementAccessExpression(access)) &&
        access.expression === unprovenSurfaceWrite &&
        isDirectAssignmentTarget(access)
          ? access.parent
          : unprovenSurfaceWrite
      debugSite(site, 'intrinsic effect receiver has no complete ordinary origin; invalidates all intrinsic trust')
    }
    const written = visitWrittenKeys.surfaceKeys
    const distrusted = [...trustedIntrinsicNames].filter((name) => !trustSeed.names.has(name) && keySetTouches(written, { names: [name] }))
    const objectPrototypeKeys = inheritedObjectPrototypeKeys ? objectPrototypeKeysOf(tainted) : trustSeed.objectPrototypeKeys
    const inheritedGrew =
      inheritedObjectPrototypeKeys &&
      (objectPrototypeKeys.every ||
        (objectPrototypeKeys.numeric && !trustSeed.objectPrototypeKeys.numeric) ||
        (objectPrototypeKeys.programSymbols === true && trustSeed.objectPrototypeKeys.programSymbols !== true) ||
        [...objectPrototypeKeys.names].some((name) => !trustSeed.objectPrototypeKeys.names.has(name)))
    const rejectedComputedKeyProofs = new Set(trustSeed.rejectedComputedKeyProofs)
    for (const [key, requirements] of computedKeyRequirements) {
      if (failuresOf([...requirements]).length > 0) rejectedComputedKeyProofs.add(key)
    }
    const assumptionFailed = rejectedComputedKeyProofs.size > trustSeed.rejectedComputedKeyProofs.size
    const rejectedCallableProofs = rejectedInvocationProofs()
    if (preserveEarlyArrays) {
      const cohort = earlyArrayArgumentCohort()
      if (cohort)
        return replay('joint array argument effects and exact source invocations', {
          ...trustSeed,
          earlyArrayArgumentEffects: cohort.receipts,
          ...(cohort.passive.size
            ? { passivePrototypeArgumentEffects: new Map([...(trustSeed.passivePrototypeArgumentEffects ?? []), ...cohort.passive]) }
            : {}),
          ...(cohort.scalar.size ? { startupIntrinsicCalls: new Set([...(trustSeed.startupIntrinsicCalls ?? []), ...cohort.scalar]) } : {})
        })
    }
    const invocationFailed = rejectedCallableProofs.size > trustSeed.rejectedCallableProofs.size
    // Producing a parameter value and ruling out entry to an entire body
    // are independent claims. Either may succeed when the other is revoked.
    for (const [body, requirements] of unenteredWriteBodies) {
      if (requirements === null) continue
      const failures = failuresOf(requirements)
      if (failures.length === 0) continue
      if (process.env['GEA_DEBUG_PREDICATE_BODY'] === body.name?.text) {
        for (const failure of failures.slice(0, 8)) {
          const reason =
            failure.member === undefined && failure.hostGlobalBinding === undefined
              ? explainIntrinsicProtocolFailure(protocolContext, failure.intrinsic, failure.location, failure.prototypeKeys ?? 'all')
              : 'member'
          debugSite(
            failure.location,
            `[PREDICATE-PROOF] ${body.name?.text} lost reachability proof: ${failure.intrinsic} ${intrinsicProtocolRequirementKind(failure) ?? 'whole'} (${reason})`
          )
        }
      }
      rejectedUnenteredBodyProofs.add(body)
    }
    const reachabilityFailed = rejectedUnenteredBodyProofs.size > trustSeed.rejectedUnenteredBodyProofs.size
    const distrustAll = written.every || unprovenSurfaceWrite !== undefined
    if (
      distrusted.length > 0 ||
      (distrustAll && !trustSeed.all) ||
      inheritedGrew ||
      assumptionFailed ||
      invocationFailed ||
      reachabilityFailed
    ) {
      if (process.env['GEA_DEBUG_GLOBAL_MUTATION'])
        process.stderr.write(
          `global host census re-run: distrusting ${distrustAll ? '<all>' : distrusted.join(', ') || '-'}` +
            `${inheritedGrew ? '; Object.prototype keys grew' : ''}${assumptionFailed ? '; computed-key assumption failed' : ''}\n`
        )
      const changed = [
        (distrusted.length > 0 || (distrustAll && !trustSeed.all)) && 'global bindings',
        inheritedGrew && 'inherited keys',
        assumptionFailed && 'computed keys',
        invocationFailed && 'call effects',
        reachabilityFailed && 'private body reachability'
      ].filter(Boolean)
      return replay(changed.join(', '), {
        ...trustSeed,
        names: new Set([...trustSeed.names, ...distrusted]),
        all: trustSeed.all || distrustAll,
        objectPrototypeKeys: {
          names: new Set([...trustSeed.objectPrototypeKeys.names, ...objectPrototypeKeys.names]),
          numeric: trustSeed.objectPrototypeKeys.numeric || objectPrototypeKeys.numeric,
          programSymbols: trustSeed.objectPrototypeKeys.programSymbols === true || objectPrototypeKeys.programSymbols === true,
          every: trustSeed.objectPrototypeKeys.every || objectPrototypeKeys.every
        },
        rejectedComputedKeyProofs,
        rejectedCallableProofs,
        rejectedUnenteredBodyProofs
      })
    }
  }
  const startup = trustSeed.startupIntrinsicCalls
  const registryCandidates = new Set<ts.CallExpression>()
  const traceRegistry = process.env.GEA_DEBUG_SYMBOL_STARTUP
  const registryExperiment = process.env.GEA_EXPERIMENT_JOINT_SYMBOL_STARTUP === '1'
  if (startup === undefined && (registryExperiment || traceRegistry))
    for (const sites of [opaqueArgumentEffectSites, opaqueArgumentSurfaceSites])
      for (const call of sites) if (literalSymbolRegistryMemberOf(call)) registryCandidates.add(call)
  if (traceRegistry) {
    const call = [...containsGlobalAsked.keys()].find((site) => site.getText() === traceRegistry)
    if (call)
      debugSite(
        call,
        `[SYMBOL-STARTUP] opaque=${containsGlobalAsked.get(call)} argument=${opaqueArgumentEffectSites.has(call)} surface=${opaqueArgumentSurfaceSites.has(call)} all=${allIntrinsicTrustInvalidated} nominated=${registryCandidates.has(call)} prior=${startup?.has(call) ?? 'none'}`
      )
  }
  if ((startup === undefined && (allIntrinsicTrustInvalidated || (registryExperiment && registryCandidates.size > 0))) || startup?.size) {
    const protocolContext = { checker, identities, globalHostMutationTaint: tainted, isStandardLibraryDeclaration }
    const surviving = new Set<ts.CallExpression>()
    if (startup) {
      for (const call of startup) if (startupIntrinsicCallHasNoUserEffects(protocolContext, flow, call)) surviving.add(call)
    } else {
      if (allIntrinsicTrustInvalidated)
        for (const [call, opaque] of containsGlobalAsked)
          if (opaque && startupIntrinsicCallHasNoUserEffects(protocolContext, flow, call)) surviving.add(call)
      if (registryExperiment && registryCandidates.size > 0) {
        // The first execution of a candidate cannot be preceded by any
        // candidate's own opaque argument effect. Check the entire cohort
        // with only those provisional argument stamps removed. An authored
        // replacement, argument evaluation, or unrelated effect remains.
        const independent = new HostMutationTaint()
        independent.absorb(tainted, registryCandidates, registryCandidates)
        const context = { ...protocolContext, globalHostMutationTaint: independent }
        if ([...registryCandidates].every((call) => startupIntrinsicCallHasNoUserEffects(context, flow, call)))
          for (const call of registryCandidates) surviving.add(call)
      }
    }
    // Admission starts with the complete opaque census. Run the existing
    // transfers again with those exact effects discharged, and only retract
    // admissions if the rebuilt census discovers a competing earlier effect.
    if (surviving.size !== (startup?.size ?? 0)) {
      if (process.env['GEA_DEBUG_GLOBAL_MUTATION'])
        process.stderr.write(`[STARTUP-EFFECT] replaying with ${surviving.size} authenticated calls\n`)
      return replay('startup intrinsic calls', { ...trustSeed, startupIntrinsicCalls: surviving })
    }
  }
  const intrinsicEffects = trustSeed.ordinaryIntrinsicArgumentEffects
  const passiveEffects = trustSeed.passivePrototypeArgumentEffects
  const validatePassiveEffectCohort = (
    candidates: Map<ts.CallExpression, readonly IntrinsicProtocolRequirement[]>,
    validate: ReturnType<typeof intrinsicProtocolValidator>,
    report: (call: ts.CallExpression, first?: IntrinsicProtocolRequirement) => void
  ): boolean => {
    // Calls nominated from the same dormant body share one entry proof. Its
    // verdict belongs to that proof and this immutable census, not to the
    // individual argument effects the proof lets us omit.
    const verdicts = new Map<
      readonly IntrinsicProtocolRequirement[],
      { readonly failure: IntrinsicProtocolRequirement | null; readonly verifiedCount: number }
    >()
    const trace = process.env.GEA_DEBUG_JOINT_STARTUP_TIMING === '1'
    const count = candidates.size
    let validations = 0
    let changed = false
    for (const [call, requirements] of candidates) {
      const verifiedCount = validate.verifiedCount()
      let verdict = verdicts.get(requirements)
      if (!verdict || (verdict.failure !== null && verdict.verifiedCount !== verifiedCount)) {
        // A newly verified receipt can make an earlier failure provable.
        if (trace) validations++
        verdict = { failure: validate(requirements)[0] ?? null, verifiedCount }
        verdicts.set(requirements, verdict)
      }
      report(call, verdict.failure ?? undefined)
      if (verdict.failure === null) continue
      candidates.delete(call)
      changed = true
    }
    if (trace && count > 0)
      process.stderr.write(`[JOINT-STARTUP-BATCH] effects=${count} proofs=${verdicts.size} validations=${validations}\n`)
    return changed
  }
  const intrinsicArgumentEffectSites = new Set([...opaqueArgumentEffectSites, ...opaqueArgumentSurfaceSites])
  if ((!intrinsicEffects && (intrinsicArgumentEffectSites.size > 0 || narrowedArgumentWildcardSites.size > 0)) || intrinsicEffects?.size) {
    const protocolContext = { checker, identities, globalHostMutationTaint: tainted, isStandardLibraryDeclaration }
    const surviving = new Map(intrinsicEffects)
    let jointlySurvivingPassive: Map<ts.CallExpression, readonly IntrinsicProtocolRequirement[]> | undefined
    const watch = process.env['GEA_DEBUG_ARRAY_APPEND']
    const watched =
      watch === undefined
        ? undefined
        : [...intrinsicArgumentEffectSites, ...narrowedArgumentWildcardSites, ...(intrinsicEffects?.keys() ?? [])].find(
            (call) => call.getText() === watch
          )
    if (watched)
      debugSite(
        watched,
        `[ARRAY-EFFECT] candidate census: direct=${intrinsicArgumentEffectSites.has(watched)} narrowed=${narrowedArgumentWildcardSites.has(watched)} admitted=${intrinsicEffects?.has(watched) === true} replay=${intrinsicEffects !== undefined}`
      )
    const reportArrayFailures = (
      phase: string,
      call: ts.CallExpression,
      failures: readonly IntrinsicProtocolRequirement[],
      context: typeof protocolContext
    ): void => {
      if (watched !== call) return
      for (const failure of failures.slice(0, 4)) {
        const reason = explainIntrinsicProtocolFailure(context, failure.intrinsic, failure.location, failure.prototypeKeys ?? 'all')
        debugSite(
          failure.location,
          `[ARRAY-EFFECT] ${phase}: ${failure.intrinsic} ${intrinsicProtocolRequirementKind(failure) ?? 'whole'} (${reason})`
        )
        const realmTaint = context.globalHostMutationTaint
        let sites = reason === '*' || reason.startsWith('surface:') ? realmTaint.surfaceWildcardSites : undefined
        if (reason.startsWith('object:prototype:')) {
          const binding = checker.resolveName(failure.intrinsic, failure.location, ts.SymbolFlags.Value, false)
          const prototype = binding && checker.getTypeOfSymbolAtLocation(binding, failure.location).getProperty('prototype')
          const id = prototype && identities.symbolDeclarationId(prototype)
          if (id) sites = realmTaint.objectWildcardSitesOf(id)
        }
        let count = 0
        for (const site of sites ?? []) {
          debugSite(site, '[ARRAY-EFFECT] competing wildcard site')
          if (++count === 3) break
        }
      }
    }
    if (!intrinsicEffects) {
      const candidates = new Set<ts.CallExpression>()
      const literalSplits = new Map<ts.CallExpression, readonly IntrinsicProtocolRequirement[]>()
      const ownMembershipCalls = new Set<ts.CallExpression>()
      for (const call of new Set([...intrinsicArgumentEffectSites, ...narrowedArgumentWildcardSites])) {
        const split = intrinsicArgumentEffectSites.has(call) ? stockLiteralStringSplitOf(checker, call, flow) : null
        if (split) {
          candidates.add(call)
          literalSplits.set(call, split.requirements)
          continue
        }
        const method = unwrapErasedExpression(call.expression)
        if (
          ts.isPropertyAccessExpression(method) &&
          method.name.text === 'hasOwnProperty' &&
          ts.isIdentifier(method.expression) &&
          call.arguments.length === 1 &&
          ts.isIdentifier(call.arguments[0]!)
        ) {
          const receiver = flow.targetOf(method.expression)?.declaration
          const owner = ts.findAncestor(call, ts.isFunctionLike)
          const loop = ts.findAncestor(call, (node) => (node === owner ? 'quit' : ts.isForInStatement(node)))
          const capturedReceiver = receiver && ts.isParameter(receiver) && owner !== receiver.parent
          const localReceiver =
            receiver &&
            owner &&
            ts.isVariableDeclaration(receiver) &&
            receiver.initializer &&
            ts.findAncestor(receiver, ts.isFunctionLike) === owner
          if (
            receiver &&
            (capturedReceiver || localReceiver) &&
            loop &&
            ts.isForInStatement(loop) &&
            flow.targetOf(unwrapErasedExpression(loop.expression))?.declaration === receiver
          ) {
            const key = flow.targetOf(call.arguments[0]!)?.declaration
            const head = loop.initializer
            const ownsKey =
              key &&
              (ts.isVariableDeclarationList(head)
                ? head.declarations.some((declaration) => declaration === key)
                : flow.targetOf(unwrapErasedExpression(head))?.declaration === key)
            if (capturedReceiver || ownsKey) {
              candidates.add(call)
              ownMembershipCalls.add(call)
              continue
            }
          }
          if (watched === call) debugSite(call, '[ARRAY-EFFECT] for-in receiver nomination declined')
        }
        if (!intrinsicArgumentEffectSites.has(call)) continue
        if (stockArrayEffectMemberOf(call)?.name.text !== 'push') continue
        if (lexicalArrayAppendCandidate(call)) candidates.add(call)
        else if (watched === call) debugSite(call, '[ARRAY-EFFECT] private lexical array origins declined')
      }
      // Check the cheap inherited lookup first. Apart from ordinary native
      // effects, a dormant body can also be the only competition for that
      // lookup, while the lookup's effect keeps the dormant body observable.
      // Nominate both groups before validating either side of that cycle.
      if (candidates.size > 0 && !passiveEffects) jointlySurvivingPassive = new Map(nominatePassiveArgumentEffects())
      // An unrelated competing
      // effect that can replace it would make a joint receiver proof moot.
      const optimistic = new HostMutationTaint()
      const optimisticCalls = jointlySurvivingPassive?.size ? new Set([...candidates, ...jointlySurvivingPassive.keys()]) : candidates
      optimistic.absorb(tainted, optimisticCalls, optimisticCalls)
      const inheritedContext = { ...protocolContext, globalHostMutationTaint: optimistic }
      const inheritedFailuresOf = intrinsicProtocolValidator(inheritedContext)
      for (const call of candidates) {
        const literalSplit = literalSplits.get(call)
        const ownMembership = ownMembershipCalls.has(call)
        const requirements: readonly IntrinsicProtocolRequirement[] =
          literalSplit ??
          (ownMembership
            ? [{ intrinsic: 'Object', implicitObjectPrototype: true, prototypeKeys: { names: ['hasOwnProperty'] }, location: call }]
            : stockArrayEffectRealmRequirements(checker, flow, call, 'push'))
        const inheritedFailures = inheritedFailuresOf(requirements)
        if (inheritedFailures.length) {
          reportArrayFailures('inherited lookup', call, inheritedFailures, inheritedContext)
          continue
        }
        if (literalSplit) {
          surviving.set(call, literalSplit)
          continue
        }
        const source = sourceValueSessionOf(checker, flow)
        const proof = invocationLedger.capture(() =>
          ownMembership ? source.stockOwnPropertyOperationEffectOf(call) : source.stockArrayOperationEffectOf(call)
        )
        if (proof.value && proof.requirements.length) surviving.set(call, proof.requirements)
        else if (watched === call) debugSite(call, '[ARRAY-EFFECT] closed receiver effect declined')
      }
    }
    // At the first execution of a member of this group, no member has
    // changed the realm. Removing only its opaque argument stamps, including
    // publication of a global capability, must prove every selected operation
    // uses ordinary data and realm members. Argument evaluation and any
    // receiver effects stay in the census.
    // Each admitted operation then leaves that evidence true for the next.
    for (let changed = true; changed && (surviving.size > 0 || jointlySurvivingPassive?.size);) {
      changed = false
      const observed = new HostMutationTaint()
      if (!intrinsicEffects) {
        const calls = new Set([...surviving.keys(), ...(jointlySurvivingPassive?.keys() ?? [])])
        observed.absorb(tainted, calls, calls)
      }
      const evidence = intrinsicEffects ? protocolContext : { ...protocolContext, globalHostMutationTaint: observed }
      const effectFailuresOf = intrinsicEffects ? failuresOf : intrinsicProtocolValidator(evidence, true)
      for (const [call, requirements] of surviving) {
        const failures = effectFailuresOf(requirements)
        if (failures.length === 0) continue
        reportArrayFailures('effect replay', call, failures, evidence)
        surviving.delete(call)
        changed = true
      }
      if (jointlySurvivingPassive) {
        const passiveChanged = validatePassiveEffectCohort(jointlySurvivingPassive, effectFailuresOf, (call, first) => {
          if (first)
            tracePassiveEffect?.(
              call,
              `joint dormant entry refused by ${first.intrinsic} ${intrinsicProtocolRequirementKind(first) ?? 'whole'}`,
              evidence.globalHostMutationTaint
            )
        })
        changed = changed || passiveChanged
      }
    }
    if (jointlySurvivingPassive?.size) {
      return replay('joint ordinary intrinsic and dormant prototype argument effects', {
        ...trustSeed,
        ...(surviving.size ? { ordinaryIntrinsicArgumentEffects: surviving } : {}),
        passivePrototypeArgumentEffects: jointlySurvivingPassive
      })
    }
    if (surviving.size !== (intrinsicEffects?.size ?? 0)) {
      if (process.env['GEA_DEBUG_GLOBAL_MUTATION'])
        process.stderr.write(`[ARRAY-EFFECT] replaying with ${surviving.size} authenticated calls\n`)
      return replay('ordinary intrinsic argument effects', { ...trustSeed, ordinaryIntrinsicArgumentEffects: surviving })
    }
  }
  if ((!passiveEffects && (opaqueArgumentEffectSites.size > 0 || opaqueArgumentSurfaceSites.size > 0)) || passiveEffects?.size) {
    const surviving = new Map(passiveEffects)
    if (!passiveEffects) {
      for (const [call, requirements] of nominatePassiveArgumentEffects()) surviving.set(call, requirements)
    }
    // At the first call in this set, none of its exact argument stamps can
    // have changed the realm. Each call is inside a body whose independent
    // publication proof must exclude even that first entry. Keep every
    // other stamp, including effects from the argument evaluations.
    for (let changed = true; changed && surviving.size > 0;) {
      changed = false
      const evidence = passiveEffects ? tainted : new HostMutationTaint()
      if (!passiveEffects) {
        const calls = new Set(surviving.keys())
        evidence.absorb(tainted, calls, calls)
      }
      const failuresOf = intrinsicProtocolValidator({ ...protocolContext, globalHostMutationTaint: evidence }, true)
      changed = validatePassiveEffectCohort(surviving, failuresOf, (call, first) => {
        if (!first) {
          tracePassiveEffect?.(call, 'dormant entry validated')
          return
        }
        tracePassiveEffect?.(
          call,
          `dormant entry refused by ${first.intrinsic} ${intrinsicProtocolRequirementKind(first) ?? 'whole'} at ` +
            ((first.location.flags & ts.NodeFlags.Synthesized) === 0
              ? first.location.getText().replace(/\s+/g, ' ').slice(0, 100)
              : '<synthetic>'),
          evidence
        )
      })
    }
    if (surviving.size !== (passiveEffects?.size ?? 0)) {
      if (process.env['GEA_DEBUG_GLOBAL_MUTATION']) {
        process.stderr.write(`[PROTOTYPE-ENTRY-EFFECT] replaying with ${surviving.size} dormant argument effects\n`)
      }
      // A newly excluded effect may have blocked the argument-effect group's first admission.
      // Later revocations are checked by that group's normal validation.
      const { ordinaryIntrinsicArgumentEffects: _previousIntrinsicEffects, ...withoutIntrinsicEffects } = trustSeed
      return replay('dormant prototype argument effects', {
        ...(passiveEffects === undefined ? withoutIntrinsicEffects : trustSeed),
        passivePrototypeArgumentEffects: surviving
      })
    }
  }
  if (process.env['GEA_PROGRAM_BODY_DEBUG'])
    process.stderr.write(
      `[PROGRAM-BODY] seen=${programBodyGuardCounts.seen} notCompiled=${programBodyGuardCounts.notCompiled} ` +
        `replaced=${programBodyGuardCounts.replaced} targetExternal=${programBodyGuardCounts.targetExternal} ` +
        `closedCalleeRefused=${programBodyGuardCounts.closedCalleeRefused} ` +
        `admitted=${programBodyGuardCounts.admitted} set=${programBodyOnlyCalls.size} ` +
        `intrinsicIntact=${intrinsicReflectionIsIntact()} trustAll=${allIntrinsicTrustInvalidated} ` +
        `overwritten=${overwrittenIntrinsicSymbols.size} rejectedProofs=${trustSeed.rejectedCallableProofs.size} ` +
        `receiverSeen=${programBodyGuardCounts.receiverSeen} receiverTracedGlobal=${programBodyGuardCounts.receiverTracedGlobal} ` +
        `receiverCleared=${programBodyGuardCounts.receiverCleared} receiverWildcard=${programBodyGuardCounts.receiverWildcard}\n`
    )
  if (process.env['GEA_PROGRAM_BODY_DEBUG']) {
    const reasons = [...wildcardReasonCounts].map(([reason, count]) => `${count} ${reason}`).join(' | ')
    const surface = tainted.surfaceKeys
    process.stderr.write(
      `[WILDCARD] star=${tainted.has('*')} every=${surface.every} numeric=${surface.numeric} ` +
        `namedSurfaceKeys=${surface.names.size} || ${reasons || '<none>'}\n`
    )
    // Every key, never a top slice: the keys that break certification are the
    // RAREST ones (`z`, `geometry`, `far` fire once each), so a ranked cut hides
    // exactly the rows worth reading.
    for (const [name, origin] of [...surfaceKeyOrigins].sort((left, right) => right[1].count - left[1].count))
      process.stderr.write(`[SURFACE-KEY] ${origin.count} ${name} :: ${origin.site}\n`)
    for (const site of wildcardSites) process.stderr.write(`[WILDCARD-SITE] ${site}\n`)
    for (const rejection of programBodyRejections) process.stderr.write(`[PB-REJECT] ${rejection}\n`)
  }
  const watchedObjectEffects = process.env['GEA_DEBUG_OBJECT_EFFECT_SITES']
  if (watchedObjectEffects) {
    const watched = new Set(watchedObjectEffects.split(','))
    for (const object of tainted.taintedObjects()) {
      if (!watched.has(object) || tainted.keysOf(object)?.every !== true) continue
      const sites = tainted.objectWildcardSitesOf(object)
      if (!sites?.size) {
        process.stderr.write(`[OBJECT-EFFECT] ${object}: at least one effect has no source site\n`)
        continue
      }
      const perFile = new Map<ts.SourceFile, ts.Node[]>()
      for (const site of sites) {
        const file = site.getSourceFile()
        const entries = perFile.get(file)
        if (entries) entries.push(site)
        else perFile.set(file, [site])
      }
      for (const [file, entries] of perFile) {
        const first = entries.reduce((earlier, site) => (site.pos < earlier.pos ? site : earlier))
        debugSite(first, `[OBJECT-EFFECT] ${object}: earliest of ${entries.length} sites in ${displayPath(file.fileName)}`)
      }
    }
  }
  return tainted
}
