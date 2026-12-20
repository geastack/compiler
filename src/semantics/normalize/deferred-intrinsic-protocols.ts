import ts from '#typescript'
import { intrinsicStaticMemberIsIntact, literalScalarStaticMemberOf } from './intrinsic-static-member.js'
import type { ValueFlowIndex } from './flow/model.js'
import type { ProducerContext } from './producer-context.js'
import {
  intactIntrinsicPrototypeKeysType,
  intactIntrinsicPrototypeType,
  intactImplicitObjectPrototypeKeysType,
  intrinsicPrototypeKeyIsAbsent,
  intrinsicPrototypePrefixIsAbsent,
  supportsIntrinsicPrototypePrefix
} from './intrinsic-prototype.js'
import { intrinsicObjectKeysIntact, keySetTouches, prototypeKeyQuerySignature, type PrototypeKeyQuery } from './host-mutation-keys.js'
import {
  sourceNativeConstructionInitiallyLacksMember,
  sourceNativeCallbackArgumentVoidMethod,
  sourceNativeGlobalInitiallyLacksMember,
  sourceNativeGlobalInitiallyLacksPrefix,
  sourceNativeGlobalMember,
  sourceNativeGlobalResultInitiallyLacksMember,
  sourceNativeGlobalResultInitiallyLacksPrefix,
  sourceNativeGlobalResultMember,
  sourceNativeGlobalSymbol,
  sourceNativeResultAbsentMemberSymbols
} from '../host-declaration-provenance.js'
import type { HostOwnedDeclaration } from '../../plugins/model.js'
import { fixedNativeResultPropertyMode } from './host-effect-contracts.js'
import { outermostErasureOf, unwrapErasedExpression } from './producers/erasure.js'
import {
  confirmsOrdinaryPrototypeAssignment,
  privateCollectionInsertObserversOf,
  privateStartupConstructorPrototypeSetupOf,
  privateStartupObservationBoundary,
  statementCompletionPrecedesRead,
  variableInitializationPrecedesRead
} from './property-key-domain.js'
import {
  isRecordedCommonJsObserverReceipt,
  sourceCommonJsExportInstallationOf,
  sourceCommonJsScopeIsClosed,
  sourceModuleInitializationIsAcyclic,
  sourceModuleInitializationPrecedesSite
} from './flow/source-commonjs-exports.js'
import {
  transformedAssignmentCaptureOf,
  transformedAssignmentCaptureRequirement,
  transformedAssignmentReplayTextOf,
  transformedOwnKeyCaptureIsOrdered
} from '../source-transform-capture.js'
import { hostDeferredChannelSendSites } from './host-deferred-channel.js'
import { prototypeFunctionInstallOf } from '../constructor-function-class-source-transform.js'
import { isPassivePrototypeDataValue, passiveSourcePrototypeObservers } from './passive-source-prototype.js'
import { stockLiteralStringSplitOf } from './stock-array-operation.js'

const watchedCommonJsStore = process.env['GEA_DEBUG_CJS_ACTIVATION']
  ?.split(',')
  .map((selector) => selector.trim())
  .filter(Boolean)
const reportedCommonJsStore = new WeakMap<ts.Node, Set<string>>()
const watchesCommonJsStore = (location: ts.Node): boolean =>
  !!watchedCommonJsStore?.length &&
  ts.isBinaryExpression(location) &&
  (location.left.flags & ts.NodeFlags.Synthesized) === 0 &&
  !!location.getSourceFile() &&
  watchedCommonJsStore.some((selector) => location.left.getText().includes(selector))

const traceCommonJsStore = (location: ts.Node, reason: string, witness?: ts.Node, effect?: ts.Node, passive = false): void => {
  const describe = (node: ts.Node): string => {
    const source = node.getSourceFile()
    if (!source || (node.flags & ts.NodeFlags.Synthesized) !== 0) return `<synthetic ${ts.SyntaxKind[node.kind]}>`
    const { line, character } = source.getLineAndCharacterOfPosition(node.getStart(source))
    return `${source.fileName}:${line + 1}:${character + 1} ${node.getText(source).replace(/\s+/g, ' ').slice(0, 100)}`
  }
  const witnessText = witness ? ` at ${describe(witness)}` : ''
  const effectText = effect ? ` while ordering effect ${describe(effect)}` : ''
  // A speculative failure at one effect must not hide a different effect
  // that subsequently rejects the same receipt during sealed validation.
  const diagnostic = `${reason}${witnessText}${effectText}`
  let reported = reportedCommonJsStore.get(location)
  if (!reported) reportedCommonJsStore.set(location, (reported = new Set()))
  if (reported.has(diagnostic)) return
  if (passive) {
    // Keep room for the reason a cohort failed, even when it nominated
    // several independent copy receipts before reaching that failure.
    const nomination = diagnostic.startsWith('joint startup nominated')
    const sameKind = [...reported].filter((entry) => entry.startsWith('joint startup nominated') === nomination)
    if (sameKind.length >= 8) return
  }
  reported.add(diagnostic)
  process.stderr.write(`[${passive ? 'PASSIVE-STARTUP' : 'CJS-STORE'}] ${describe(location)} ${diagnostic}\n`)
}

const standardGlobalBindingNames = [
  'Proxy',
  'Promise',
  'Error',
  'RegExp',
  'Array',
  'Map',
  'Set',
  'WeakMap',
  'WeakSet',
  'Number',
  'String',
  'Reflect',
  'Math',
  'JSON',
  'encodeURIComponent',
  'isNaN'
] as const
type StandardGlobalBinding = (typeof standardGlobalBindingNames)[number]
const standardGlobalBindings: ReadonlySet<string> = new Set(standardGlobalBindingNames)
export const isStandardGlobalBindingName = (name: string): name is StandardGlobalBinding => standardGlobalBindings.has(name)

/** Interface merges cannot supply or replace the runtime binding. */
export const isStandardLibraryRuntimeBinding = (
  symbol: ts.Symbol | undefined,
  isStandard: (declaration: ts.Declaration) => boolean
): boolean =>
  !!symbol?.valueDeclaration &&
  isStandard(symbol.valueDeclaration) &&
  symbol.declarations?.every((declaration) => ts.isInterfaceDeclaration(declaration) || isStandard(declaration)) === true

/** @semanticCategory generic-primitive */
export interface IntrinsicProtocolRequirement {
  readonly intrinsic:
    | 'Array'
    | 'Object'
    | 'Map'
    | 'Set'
    | 'WeakMap'
    | 'WeakSet'
    | 'Reflect'
    | 'Function'
    | 'Symbol'
    | 'JSON'
    | 'Date'
    | 'Math'
    | 'Number'
    | 'String'
    | 'Boolean'
    | 'BigInt'
    | 'Proxy'
    | 'Promise'
    | 'Error'
    | 'RegExp'
    | 'encodeURIComponent'
    | 'isNaN'
    | 'HostGlobal'
    | 'AbsentHostGlobal'
  readonly hostGlobalBinding?: HostOwnedDeclaration
  /** One authenticated native channel construction and callback installation. */
  readonly hostDeferredChannelCapture?: { readonly flow: ValueFlowIndex; readonly callback: ts.Expression }
  /** Source flow for an immutable module initializer that captures this static member. */
  readonly capturedStaticMemberFlow?: ValueFlowIndex
  readonly transformedCaptureMarker?: string
  readonly transformedOwnKeyCapture?: { readonly flow: ValueFlowIndex | undefined }
  /** Module-body statements containing stores of a closed CommonJS exports wrapper. */
  readonly commonJsOwnStore?: { readonly flow: ValueFlowIndex; readonly statements: readonly ts.Statement[] }
  /** A closed-wrapper prototype read may occur during one module-body statement. */
  readonly commonJsObserverProbe?: { readonly flow: ValueFlowIndex; readonly statement: ts.Statement }
  readonly hostResultMember?: string
  readonly hostEventRegistrationRealm?: { readonly flow: ValueFlowIndex; readonly setter: string }
  readonly hostCallbackArgumentMethod?: { readonly registration: string; readonly argument: number; readonly key: string }
  readonly hostConstructionAbsentMember?: string
  readonly hostAbsentMember?: string
  /** One literal membership observation on the exact closed host singleton. */
  readonly hostSingletonAbsenceObservation?: { readonly flow: ValueFlowIndex; readonly test: ts.BinaryExpression }
  /** Source write sites proved unable to introduce the absent key on this native owner. */
  readonly hostAbsentMemberDisjointWrites?: ReadonlySet<ts.Node>
  readonly hostDataPrefix?: string
  /** Plain source accesses already inventoried as stores/deletes for one named sidecar slot. */
  readonly hostDataWriteSites?: ReadonlySet<ts.Node>
  /** Standard global identity only; Proxy has no prototype to authenticate. */
  readonly standardGlobalBinding?: true
  readonly member?: string
  /**
   * Without `sourceGlobalBinding` or `member`: the prototype keys the obligation depends on. Absent,
   * the obligation is the whole prototype -- which any single key write the
   * census cannot attribute fails. See `intactIntrinsicPrototypeKeysType`.
   */
  readonly prototypeKeys?: PrototypeKeyQuery
  /** The operation already selected the realm's ordinary Object prototype. */
  readonly implicitObjectPrototype?: true
  /** Source graph of an exact operation that may be confined to module initialization. */
  readonly implicitObjectPrototypeObserverFlow?: ValueFlowIndex
  /** Source graph for a keyed intrinsic observation at a closed startup point. */
  readonly prototypeStartupObserverFlow?: ValueFlowIndex
  /** Prototype assembly before the first entry into any method in the same closed publication graph. */
  readonly passivePrototypeFirstEntry?: readonly ts.FunctionExpression[]
  /** Exact keys proven absent, in addition to preserving their declared state. */
  readonly prototypeAbsentNames?: readonly string[]
  readonly prototypeAbsentPrefix?: true
  /** Own lookup slots on an exact primordial prototype method. These are
   * separate from inherited Function.prototype forwarding entries. */
  readonly callableOwnKeys?: { readonly prototypeMember: string; readonly keys: PrototypeKeyQuery }
  /** An exact source global binding, distinct from the intrinsic prototype.
   * Its consumer separately proves complete Script scope and all value uses.
   */
  readonly sourceGlobalBinding?: ts.FunctionDeclaration | ts.VariableDeclaration
  readonly location: ts.Node
}

/** @semanticCategory generic-primitive */
export interface DeferredIntrinsicProtocolLedger {
  readonly accepts: (requirement: IntrinsicProtocolRequirement) => boolean
  readonly captureRequirements: (work: () => void) => readonly IntrinsicProtocolRequirement[]
  readonly capture: <T>(
    work: () => T,
    sealedAcceptance?: (requirement: IntrinsicProtocolRequirement) => boolean
  ) => { readonly value: T; readonly requirements: readonly IntrinsicProtocolRequirement[] }
  /** Active only for a consumer already checking against sealed mutation facts. */
  readonly sealedQueryAcceptance: () => ((requirement: IntrinsicProtocolRequirement) => boolean) | undefined
  readonly guard: <T>(work: () => T, accepts: (value: T) => boolean) => T
  readonly require: (intrinsic: IntrinsicProtocolRequirement['intrinsic'], location: ts.Node) => boolean
  readonly requireStandardGlobalBinding: (intrinsic: StandardGlobalBinding, location: ts.Node) => boolean
  readonly requireMember: (
    intrinsic: 'Object' | 'Reflect' | 'JSON' | 'Symbol' | 'Array' | 'Math' | 'Date',
    member: string,
    location: ts.Node
  ) => boolean
  readonly requireSourceGlobalBinding: (declaration: ts.FunctionDeclaration | ts.VariableDeclaration) => boolean
  /** The per-key prototype obligation: only `keys` of the intrinsic's prototype must be as declared. */
  readonly requirePrototypeKeys: (
    intrinsic: IntrinsicProtocolRequirement['intrinsic'],
    keys: PrototypeKeyQuery,
    location: ts.Node
  ) => boolean
  readonly requireImplicitObjectPrototypeKeys: (keys: PrototypeKeyQuery, location: ts.Node, flow: ValueFlowIndex) => boolean
  readonly include: (requirements: readonly IntrinsicProtocolRequirement[]) => boolean
  /** A later inference round replaces its scope, including with no surviving requirements. */
  readonly replace: (scope: object | string, requirements: readonly IntrinsicProtocolRequirement[]) => void
  readonly requirements: () => readonly IntrinsicProtocolRequirement[]
}

/** Closure can depend on an intrinsic whose mutation census runs after type
 * inference. Capture obligations while exploring evidence; only surviving
 * published inference replaces a ledger scope. Failed alternatives and
 * withdrawn bindings never become compiler-wide assumptions.
 */
export const createDeferredIntrinsicProtocolLedger = (
  accepts?: (requirement: IntrinsicProtocolRequirement) => boolean
): DeferredIntrinsicProtocolLedger => {
  const captures: IntrinsicProtocolRequirement[][] = []
  let sealedQueryAcceptance: ((requirement: IntrinsicProtocolRequirement) => boolean) | undefined
  const scopes = new Map<object | string, readonly IntrinsicProtocolRequirement[]>()
  const kinds = new WeakMap<IntrinsicProtocolRequirement, string | null>()
  const writeSiteIds = new WeakMap<ts.Node, number>()
  let nextWriteSiteId = 0
  const kindOf = (requirement: IntrinsicProtocolRequirement): string | null => {
    let kind = kinds.get(requirement)
    if (kind === undefined) {
      kind = intrinsicProtocolRequirementKind(requirement) ?? null
      if (requirement.hostAbsentMemberDisjointWrites) {
        const ids = [...requirement.hostAbsentMemberDisjointWrites].map((site) => {
          let id = writeSiteIds.get(site)
          if (id === undefined) writeSiteIds.set(site, (id = nextWriteSiteId++))
          return id
        })
        kind = `${kind}:${ids.sort((a, b) => a - b).join(',')}`
      }
      kinds.set(requirement, kind)
    }
    return kind
  }
  const unique = (requirements: readonly IntrinsicProtocolRequirement[]): readonly IntrinsicProtocolRequirement[] => {
    if (requirements.length < 2) return requirements
    if (requirements.length === 2) {
      const first = requirements[0]!
      const second = requirements[1]!
      return first === second ||
        (first.location === second.location && first.intrinsic === second.intrinsic && kindOf(first) === kindOf(second))
        ? [first]
        : requirements
    }
    if (requirements.length <= 8) {
      let kept: IntrinsicProtocolRequirement[] | undefined
      for (let index = 1; index < requirements.length; index++) {
        const current = requirements[index]!
        let duplicate = false
        for (let previous = 0; previous < index; previous++) {
          const earlier = requirements[previous]!
          if (
            earlier === current ||
            (earlier.location === current.location && earlier.intrinsic === current.intrinsic && kindOf(earlier) === kindOf(current))
          ) {
            duplicate = true
            break
          }
        }
        if (duplicate) kept ??= requirements.slice(0, index)
        else kept?.push(current)
      }
      return kept ?? requirements
    }
    const receipts = new Set<IntrinsicProtocolRequirement>()
    const seen = new Map<ts.Node, Map<IntrinsicProtocolRequirement['intrinsic'], IntrinsicProtocolRequirement | Set<string | null>>>()
    return requirements.filter((requirement) => {
      // Prototype evidence is interned at its source. The same receipt can
      // arrive through several paths of a copy or property proof.
      if (receipts.has(requirement)) return false
      receipts.add(requirement)
      let protocols = seen.get(requirement.location)
      if (!protocols) seen.set(requirement.location, (protocols = new Map()))
      const prior = protocols.get(requirement.intrinsic)
      if (prior === undefined) {
        // Most locations carry one receipt for an intrinsic. A structural
        // kind is needed only on a collision at the same location.
        protocols.set(requirement.intrinsic, requirement)
        return true
      }
      const kind = kindOf(requirement)
      if (prior instanceof Set) {
        if (prior.has(kind)) return false
        prior.add(kind)
      } else {
        const first = kindOf(prior)
        if (first === kind) return false
        protocols.set(requirement.intrinsic, new Set([first, kind]))
      }
      return true
    })
  }
  const collect = <T>(work: () => T): { readonly value: T; readonly requirements: readonly IntrinsicProtocolRequirement[] } => {
    const requirements: IntrinsicProtocolRequirement[] = []
    captures.push(requirements)
    try {
      return { value: work(), requirements }
    } finally {
      captures.pop()
    }
  }
  const include = (requirements: readonly IntrinsicProtocolRequirement[]): boolean => {
    const active = captures.at(-1)
    if (!active) return false
    active.push(...requirements)
    // Keep rejected receipts in the capture if a consumer cannot fall back.
    // Certification still has to reject any fact published by that consumer.
    return accepts === undefined || requirements.every(accepts)
  }
  const memberReceipts = new WeakMap<ts.Node, Map<string, readonly IntrinsicProtocolRequirement[]>>()
  const includeMember: DeferredIntrinsicProtocolLedger['requireMember'] = (intrinsic, member, location) => {
    if (captures.length === 0) return false
    let at = memberReceipts.get(location)
    if (at === undefined) memberReceipts.set(location, (at = new Map()))
    const key = `${intrinsic}:${member}`
    let receipt = at.get(key)
    if (receipt === undefined) {
      receipt = [{ intrinsic, member, location }]
      at.set(key, receipt)
    }
    // Repeated reads of one member at one source site contribute the same
    // obligation. Acceptance still runs in each capture.
    return include(receipt)
  }
  return {
    accepts: (requirement) => accepts?.(requirement) ?? true,
    captureRequirements: (work) => unique(collect(work).requirements),
    capture: (work, sealedAcceptance) => {
      const previous = sealedQueryAcceptance
      sealedQueryAcceptance = sealedAcceptance
      try {
        const { value, requirements } = collect(work)
        return { value, requirements: unique(requirements) }
      } finally {
        sealedQueryAcceptance = previous
      }
    },
    sealedQueryAcceptance: () => sealedQueryAcceptance,
    guard: (work, accepts) => {
      if (captures.length === 0) return work()
      const result = collect(work)
      // Capture deduplicates the published proof. Keep small guard results
      // as-is and compact larger lists before they reach the parent.
      if (accepts(result.value)) include(result.requirements.length <= 2 ? result.requirements : unique(result.requirements))
      return result.value
    },
    require: (intrinsic, location) => include([{ intrinsic, location }]),
    requireStandardGlobalBinding: (intrinsic, location) => include([{ intrinsic, standardGlobalBinding: true, location }]),
    requireMember: includeMember,
    requireSourceGlobalBinding: (declaration) =>
      include([{ intrinsic: 'Function', sourceGlobalBinding: declaration, location: declaration }]),
    requirePrototypeKeys: (intrinsic, prototypeKeys, location) => include([{ intrinsic, prototypeKeys, location }]),
    requireImplicitObjectPrototypeKeys: (prototypeKeys, location, flow) =>
      include([{ intrinsic: 'Object', implicitObjectPrototype: true, implicitObjectPrototypeObserverFlow: flow, prototypeKeys, location }]),
    include,
    replace: (scope, requirements) => {
      const kept = unique(requirements)
      // `GEA_LEDGER_DEBUG=1` names the scope that publishes each Object
      // prototype obligation: a failed one at certification says only where
      // the proof read, never which inference published it.
      if (process.env['GEA_LEDGER_DEBUG'] !== undefined)
        for (const requirement of kept) {
          if (requirement.member !== undefined) continue
          const file = requirement.location.getSourceFile()
          const line = file.getLineAndCharacterOfPosition(requirement.location.getStart(file)).line + 1
          console.error(
            `[LEDGER] ${String(scope)} ${intrinsicProtocolRequirementKind(requirement) ?? 'whole'} ${file.fileName.split('/').pop()}:${line}`
          )
        }
      scopes.set(scope, kept)
    },
    requirements: () => unique([...scopes.values()].flat())
  }
}

/** What distinguishes two obligations on one intrinsic at one location: a static member, a key set, or the whole prototype. */
/**
 * `ledger.capture(work)` for one caller. The ledger's `capture` is a generic
 * function stored on an interface, which a native build lays out once for
 * every caller, so its `value` merged every caller's answer type; here the
 * answer stays in a list of `work`'s own type and only the requirements cross
 * the ledger. `work` runs exactly once, inside the ledger's capture.
 */
export const captureAnswer = <T>(
  ledger: DeferredIntrinsicProtocolLedger,
  work: () => T
): { readonly value: T; readonly requirements: readonly IntrinsicProtocolRequirement[] } => {
  const answers: T[] = []
  const requirements = ledger.captureRequirements(() => {
    answers.push(work())
  })
  return { value: answers[0]!, requirements }
}

const prototypeRequirementKind = (requirement: IntrinsicProtocolRequirement, keys: PrototypeKeyQuery): string => {
  const implicit = requirement.implicitObjectPrototype ? 'implicit:' : ''
  const observer = requirement.implicitObjectPrototypeObserverFlow || requirement.prototypeStartupObserverFlow ? 'startup-observer:' : ''
  const commonJs = requirement.commonJsOwnStore ? 'commonjs-store:' : requirement.commonJsObserverProbe ? 'commonjs-probe:' : ''
  const names = requirement.prototypeAbsentNames === undefined ? '' : `:absent:${[...requirement.prototypeAbsentNames].sort().join(',')}`
  const prefix = requirement.prototypeAbsentPrefix ? ':absent-prefix' : ''
  const firstEntry = requirement.passivePrototypeFirstEntry
    ? `:first-entry:${requirement.passivePrototypeFirstEntry.map((method) => method.pos).join(',')}`
    : ''
  return `${implicit}${observer}${commonJs}keys:${prototypeKeyQuerySignature(keys)}${names}${prefix}${firstEntry}`
}

export const intrinsicProtocolRequirementKind = (requirement: IntrinsicProtocolRequirement): string | undefined =>
  requirement.hostDeferredChannelCapture !== undefined
    ? 'host-deferred-channel-capture'
    : requirement.hostEventRegistrationRealm !== undefined
      ? `host-event-registration-realm:${requirement.hostEventRegistrationRealm.setter}`
      : requirement.hostGlobalBinding !== undefined
        ? requirement.hostCallbackArgumentMethod !== undefined
          ? `host-callback-argument-method:${requirement.hostCallbackArgumentMethod.registration}:${requirement.hostCallbackArgumentMethod.argument}:${requirement.hostCallbackArgumentMethod.key}`
          : requirement.hostConstructionAbsentMember !== undefined
            ? `host-construction-absent:${requirement.hostConstructionAbsentMember}`
            : requirement.hostDataPrefix !== undefined
              ? `host-global-data-prefix:${requirement.member ?? ''}${requirement.hostResultMember === undefined ? '' : `.${requirement.hostResultMember}`}:${requirement.hostDataPrefix}:${requirement.hostDataWriteSites ? 'indexed' : ''}`
              : requirement.hostAbsentMember !== undefined
                ? `host-global-absent:${requirement.member ?? ''}:${requirement.hostResultMember ?? ''}:${requirement.hostAbsentMember}${requirement.hostSingletonAbsenceObservation ? ':startup-observer' : ''}`
                : requirement.member === undefined
                  ? 'host-global-binding'
                  : `host-global-member:${requirement.member}${requirement.hostResultMember === undefined ? '' : `:${requirement.hostResultMember}`}`
        : requirement.standardGlobalBinding === true
          ? 'standard-global-binding'
          : requirement.sourceGlobalBinding !== undefined
            ? 'source-global-binding'
            : requirement.callableOwnKeys !== undefined
              ? `callable-own:${requirement.callableOwnKeys.prototypeMember}:${prototypeKeyQuerySignature(requirement.callableOwnKeys.keys)}`
              : requirement.member !== undefined
                ? requirement.transformedCaptureMarker !== undefined
                  ? `transformed-capture:${requirement.member}:${requirement.transformedCaptureMarker}`
                  : requirement.capturedStaticMemberFlow === undefined
                    ? requirement.member
                    : `captured:${requirement.member}`
                : requirement.prototypeKeys
                  ? prototypeRequirementKind(requirement, requirement.prototypeKeys)
                  : undefined

export type IntrinsicReplayAcceptance = (requirement: IntrinsicProtocolRequirement) => boolean

export const intrinsicReplayAcceptance = (failed: readonly IntrinsicProtocolRequirement[]): IntrinsicReplayAcceptance | undefined => {
  type AtSite = Map<IntrinsicProtocolRequirement['intrinsic'], Set<string | undefined>>
  type SiteIndex = Map<string | null, AtSite>
  type ReplayText = NonNullable<ReturnType<typeof transformedAssignmentReplayTextOf>>
  type ReversibleSites = { readonly index: SiteIndex; readonly changed: ReplayText['changed'][number][] }
  type FileSites = {
    readonly fallback: SiteIndex
    readonly byText: Map<string, SiteIndex>
    readonly reversibleByText: Map<string, ReversibleSites>
  }
  // TypeScript parses a SourceFile with forward slashes, then installs the
  // resolver's file name on the checked file. A retry asks about the parsed
  // file before that step, including when a Windows resolver used backslashes.
  const replayFileKey = (file: ts.SourceFile): string => file.fileName.replaceAll('\\', '/')
  const rejectedByFile = new Map<string, FileSites>()
  const replayTextByFile = new WeakMap<ts.SourceFile, ReplayText | null>()
  const indexedReplayFiles = new WeakSet<ts.SourceFile>()
  const replayTextOf = (file: ts.SourceFile): ReplayText | null => {
    let text = replayTextByFile.get(file)
    if (text === undefined) {
      text = transformedAssignmentReplayTextOf(file)
      replayTextByFile.set(file, text)
    }
    return text
  }
  const comparable = ({
    location,
    sourceGlobalBinding,
    hostDataWriteSites,
    hostAbsentMemberDisjointWrites
  }: IntrinsicProtocolRequirement): boolean =>
    (location.flags & ts.NodeFlags.Synthesized) === 0 &&
    sourceGlobalBinding === undefined &&
    hostDataWriteSites === undefined &&
    hostAbsentMemberDisjointWrites === undefined
  const kindOf = (requirement: IntrinsicProtocolRequirement): string | undefined => {
    const kind = intrinsicProtocolRequirementKind(requirement)
    const host = requirement.hostGlobalBinding
    // Host protocols at an alias may name different configured declarations.
    return host === undefined ? kind : JSON.stringify([host.declarationFileName, host.declarationName, kind])
  }
  const fallbackKey = (requirement: IntrinsicProtocolRequirement, file: ts.SourceFile): string | null =>
    requirement.transformedCaptureMarker !== undefined
      ? `marker:${requirement.transformedCaptureMarker}`
      : ts.isSourceFile(requirement.location)
        ? null
        : `spelling:${requirement.location.getText(file)}`
  const rangeKey = (node: ts.Node): string => `${node.kind}:${node.pos}:${node.end}`
  const remember = (index: SiteIndex, key: string | null, requirement: IntrinsicProtocolRequirement, kind: string | undefined): void => {
    let protocols = index.get(key)
    if (!protocols) index.set(key, (protocols = new Map()))
    let kinds = protocols.get(requirement.intrinsic)
    if (!kinds) protocols.set(requirement.intrinsic, (kinds = new Set()))
    kinds.add(kind)
  }
  for (const requirement of failed) {
    if (!comparable(requirement)) continue
    const file = requirement.location.getSourceFile()
    const key = replayFileKey(file)
    let sites = rejectedByFile.get(key)
    if (!sites) rejectedByFile.set(key, (sites = { fallback: new Map(), byText: new Map(), reversibleByText: new Map() }))
    const kind = kindOf(requirement)
    remember(sites.fallback, fallbackKey(requirement, file), requirement, kind)
    if (requirement.transformedCaptureMarker !== undefined || ts.isSourceFile(requirement.location)) continue
    let exact = sites.byText.get(file.text)
    if (!exact) sites.byText.set(file.text, (exact = new Map()))
    remember(exact, rangeKey(requirement.location), requirement, kind)
    const replayText = replayTextOf(file)
    if (!replayText) continue
    let replay = sites.reversibleByText.get(replayText.text)
    if (!replay) sites.reversibleByText.set(replayText.text, (replay = { index: new Map(), changed: [] }))
    if (!indexedReplayFiles.has(file)) {
      indexedReplayFiles.add(file)
      replay.changed.push(...replayText.changed)
    }
    const node = requirement.location
    const range = replayText.mapRange(node.getStart(file), node.end)
    if (range) remember(replay.index, `${node.kind}:${range.start}:${range.end}`, requirement, kind)
  }
  if (rejectedByFile.size === 0) return undefined

  const exactByFile = new WeakMap<ts.SourceFile, SiteIndex | null>()
  const reversibleByFile = new WeakMap<ts.SourceFile, ReversibleSites | null>()
  const sitesByNode = new WeakMap<ts.Node, AtSite | null>()
  return (requirement) => {
    if (!comparable(requirement)) return true
    const node = requirement.location
    if (requirement.transformedCaptureMarker !== undefined) {
      const file = node.getSourceFile()
      const kinds = rejectedByFile.get(replayFileKey(file))?.fallback.get(fallbackKey(requirement, file))?.get(requirement.intrinsic)
      return kinds === undefined || !kinds.has(kindOf(requirement))
    }
    let protocols = sitesByNode.get(node)
    if (protocols === undefined) {
      const file = node.getSourceFile()
      const sites = rejectedByFile.get(replayFileKey(file))
      let exact = exactByFile.get(file)
      if (exact === undefined) {
        exact = sites?.byText.get(file.text) ?? null
        exactByFile.set(file, exact)
      }
      if (exact && !ts.isSourceFile(node)) protocols = exact.get(rangeKey(node)) ?? null
      else {
        let reversible = reversibleByFile.get(file)
        if (reversible === undefined) {
          reversible = sites?.reversibleByText.size ? (sites.reversibleByText.get(replayTextOf(file)?.text ?? file.text) ?? null) : null
          reversibleByFile.set(file, reversible)
        }
        // Full text equality authenticates the unchanged coordinates. A
        // receipt touching either version's edits still uses the conservative
        // spelling rule, unless it has an explicit capture marker above.
        let replayKey: string | null = null
        if (reversible && !ts.isSourceFile(node)) {
          const start = node.getStart(file)
          const replayText = replayTextOf(file)
          const range = replayText ? replayText.mapRange(start, node.end) : { start, end: node.end }
          if (range && !reversible.changed.some((edit) => range.start < edit.end && edit.start < range.end))
            replayKey = `${node.kind}:${range.start}:${range.end}`
        }
        protocols =
          (reversible && replayKey !== null ? reversible.index.get(replayKey) : sites?.fallback.get(fallbackKey(requirement, file))) ?? null
      }
      sitesByNode.set(node, protocols)
    }
    const kinds = protocols?.get(requirement.intrinsic)
    return kinds === undefined || !kinds.has(kindOf(requirement))
  }
}

const ledgers = new WeakMap<ValueFlowIndex, DeferredIntrinsicProtocolLedger>()
export const attachDeferredIntrinsicProtocolLedger = (flow: ValueFlowIndex, ledger: DeferredIntrinsicProtocolLedger): void => {
  ledgers.set(flow, ledger)
}
export const deferredIntrinsicProtocolLedgerOf = (flow: ValueFlowIndex): DeferredIntrinsicProtocolLedger | null => ledgers.get(flow) ?? null

const sealedSourceEventRegistrationRealms = new WeakMap<ValueFlowIndex, symbol>()
export const sealSourceEventRegistrationRealm = (flow: ValueFlowIndex, domain: symbol): void => {
  sealedSourceEventRegistrationRealms.set(flow, domain)
}

type IntrinsicContext = Pick<ProducerContext, 'checker' | 'identities' | 'globalHostMutationTaint' | 'isStandardLibraryDeclaration'>
const reportedAbsenceWriterDiagnostics = new WeakMap<ts.TypeChecker, Set<string>>()

/** The binding receipt names one source-owned global property. Scope and
 * complete indexed writers are the source query's separate obligations.
 * @semanticCategory generic-primitive
 */
export const sourceGlobalBindingSymbolOf = (
  checker: ts.TypeChecker,
  declaration: ts.FunctionDeclaration | ts.VariableDeclaration
): ts.Symbol | null => {
  const file = declaration.getSourceFile()
  if (file.isDeclarationFile || ts.isExternalModule(file) || !declaration.name || !ts.isIdentifier(declaration.name)) return null
  if (ts.isFunctionDeclaration(declaration)) {
    if (declaration.parent !== file || declaration.body === undefined) return null
  } else {
    const list = declaration.parent
    if (
      declaration.initializer === undefined ||
      !ts.isVariableDeclarationList(list) ||
      (ts.getCombinedNodeFlags(list) & ts.NodeFlags.BlockScoped) !== 0 ||
      !ts.isVariableStatement(list.parent) ||
      list.parent.parent !== file ||
      (ts.getCombinedModifierFlags(declaration) & ts.ModifierFlags.Ambient) !== 0
    )
      return null
  }
  const symbol = checker.getSymbolAtLocation(declaration.name)
  return symbol !== undefined &&
    symbol.valueDeclaration === declaration &&
    symbol.declarations?.length === 1 &&
    checker.resolveName(declaration.name.text, undefined, ts.SymbolFlags.Value, false) === symbol
    ? symbol
    : null
}

/** Discharge solely against the final shared mutation census. No preliminary
 * spelling scan or root inventory substitutes for the sealed host evidence.
 * The returned validator can share successful proofs across batches while
 * the evidence is unchanged. A recursive refusal is local to its active walk.
 */
export const intrinsicProtocolValidator = (context: IntrinsicContext, reuseStableFailures = false) => {
  const plainCommonJsStore = (requirement: IntrinsicProtocolRequirement) => {
    const { intrinsic, location, commonJsOwnStore, implicitObjectPrototype, prototypeKeys, prototypeAbsentNames, ...decorations } =
      requirement
    // Ordering through one export may consult a sibling's store. This cut
    // applies only to original wrapper stores with no extra proof to discharge.
    if (
      intrinsic !== 'Object' ||
      implicitObjectPrototype !== true ||
      !commonJsOwnStore?.statements.length ||
      !prototypeKeys?.names?.length ||
      !prototypeAbsentNames?.length ||
      Object.keys(decorations).length !== 0 ||
      prototypeKeys.prefix !== undefined ||
      prototypeKeys.arrayIndices === true ||
      prototypeKeys.numeric === true ||
      prototypeKeys.programSymbols === true
    )
      return null
    const owner = context.checker.resolveName('Object', location, ts.SymbolFlags.Value, false)
    if (!owner?.valueDeclaration || !context.isStandardLibraryDeclaration?.(owner.valueDeclaration)) return null
    return {
      ...commonJsOwnStore,
      file: location.getSourceFile(),
      owner,
      keys: prototypeKeys.names,
      absent: prototypeAbsentNames
    }
  }
  const sameNames = (left: readonly string[], right: readonly string[]): boolean =>
    left === right ||
    (left.length === right.length && left.every((name) => right.includes(name)) && right.every((name) => left.includes(name)))
  type CommonJsStoreCohort = NonNullable<ReturnType<typeof plainCommonJsStore>>
  const sameStoreCohort = (left: CommonJsStoreCohort, right: CommonJsStoreCohort): boolean =>
    left.file === right.file &&
    left.owner === right.owner &&
    left.flow === right.flow &&
    (left.statements === right.statements ||
      (left.statements.length === right.statements.length &&
        left.statements.every((statement, index) => statement === right.statements[index]))) &&
    sameNames(left.keys, right.keys) &&
    sameNames(left.absent, right.absent)
  const active = new Map<ts.Node, Set<string>>()
  const verified = new WeakSet<IntrinsicProtocolRequirement>()
  const stableFailures = reuseStableFailures ? new WeakMap<IntrinsicProtocolRequirement, number>() : undefined
  let verifiedCount = 0
  const recordVerified = (requirement: IntrinsicProtocolRequirement): void => {
    if (verified.has(requirement)) return
    verified.add(requirement)
    verifiedCount++
  }
  const holds = (requirement: IntrinsicProtocolRequirement): boolean => {
    if (verified.has(requirement)) return true
    // Only the owner of a completed census can opt in. A recursive miss has
    // an extra dependency on its caller's active validation stack.
    const rootGeneration = stableFailures && active.size === 0 ? verifiedCount : undefined
    if (rootGeneration !== undefined && stableFailures?.get(requirement) === rootGeneration) return false
    const location = requirement.location
    const kind = `${requirement.intrinsic}:${intrinsicProtocolRequirementKind(requirement) ?? ''}`
    let activeKinds = active.get(location)
    if (!activeKinds) active.set(location, (activeKinds = new Set()))
    if (activeKinds.has(kind)) return false
    activeKinds.add(kind)
    try {
      if (fails(requirement) && !jointStartupHolds(requirement)) {
        if (rootGeneration === verifiedCount) stableFailures?.set(requirement, rootGeneration)
        return false
      }
      recordVerified(requirement)
      return true
    } finally {
      activeKinds.delete(kind)
      if (activeKinds.size === 0) active.delete(location)
    }
  }
  const sealedOrder = (
    flow: ValueFlowIndex,
    compute: () => boolean,
    accepts = holds,
    rejected?: (requirement: IntrinsicProtocolRequirement) => void
  ): boolean => {
    const ledger = deferredIntrinsicProtocolLedgerOf(flow)
    if (!ledger) return compute()
    // Ordering can rely on another intrinsic receipt (a callback install,
    // native delivery, or earlier namespace probe). Give source analysis a
    // local capture and validate the selected dependencies in this census.
    const order = ledger.capture(compute, accepts)
    return (
      order.value &&
      order.requirements.every((requirement) => {
        if (accepts(requirement)) return true
        rejected?.(requirement)
        return false
      })
    )
  }
  const startupObservationPrecedesEffect = (flow: ValueFlowIndex, boundary: ts.Statement, site: ts.Expression): boolean => {
    const file = boundary.getSourceFile()
    if (site.getSourceFile() !== file) {
      if (!sourceModuleInitializationIsAcyclic(flow, file)) return false
      if (sourceModuleInitializationPrecedesSite(flow, file, site)) return true
    }
    return statementCompletionPrecedesRead(context.checker, flow, boundary, site)
  }
  const watchedStartupOrder = process.env.GEA_DEBUG_STARTUP_ORDER
  const watchedPassiveOrder = process.env.GEA_DEBUG_PASSIVE_STARTUP_ORDER
  const traceJointStartupTiming = process.env.GEA_DEBUG_JOINT_STARTUP_TIMING === '1'
  const reportedStartupOrder = new WeakSet<ts.Node>()
  const reportedCollectionOrder = new WeakMap<ts.Node, Set<string>>()
  const startupNodeLocation = (node: ts.Node): string => {
    const file = node.getSourceFile()
    const start = file.getLineAndCharacterOfPosition(node.getStart(file))
    return `${file.fileName}:${start.line + 1}:${start.character + 1}`
  }
  const traceStartupCollectionOrder = (observation: ts.Node, site: ts.CallExpression, outcome: string): void => {
    if (!watchedStartupOrder || !observation.getText().includes(watchedStartupOrder)) return
    const callee = unwrapErasedExpression(site.expression)
    if (!ts.isPropertyAccessExpression(callee) || (callee.name.text !== 'add' && callee.name.text !== 'set')) return
    const location = startupNodeLocation(site)
    const key = `${location} ${outcome}`
    let reported = reportedCollectionOrder.get(observation)
    if (!reported) reportedCollectionOrder.set(observation, (reported = new Set()))
    if (reported.has(key)) return
    reported.add(key)
    const text = site.getText().replace(/\s+/g, ' ').slice(0, 180)
    console.error(`[STARTUP-COLLECTION-ORDER] ${startupNodeLocation(observation)} ${outcome} ${location} ${text}`)
  }
  const effectFollowsStartupObservation = (flow: ValueFlowIndex, observation: ts.Node, site: ts.Node): boolean => {
    if (!ts.isExpression(site)) return false
    const boundary = privateStartupObservationBoundary(context.checker, flow, observation)
    const later = boundary !== null && sealedOrder(flow, () => startupObservationPrecedesEffect(flow, boundary, site))
    if (!later && watchedStartupOrder && !reportedStartupOrder.has(observation) && observation.getText().includes(watchedStartupOrder)) {
      reportedStartupOrder.add(observation)
      console.error(
        `[STARTUP-ORDER] ${startupNodeLocation(observation)} ${boundary ? 'unordered' : 'no startup boundary'} ${startupNodeLocation(site)} ${site.getText().replace(/\s+/g, ' ').slice(0, 180)}`
      )
    }
    return later
  }
  const authenticStoreCohort = (receipt: IntrinsicProtocolRequirement): CommonJsStoreCohort | null => {
    const cohort = plainCommonJsStore(receipt)
    if (!cohort || !ts.isBinaryExpression(receipt.location) || !sourceModuleInitializationIsAcyclic(cohort.flow, cohort.file)) return null
    const installation = sourceCommonJsExportInstallationOf(cohort.flow, receipt.location)
    if (!installation) return null
    const installed = plainCommonJsStore(installation.requirement)
    return installed && sameStoreCohort(cohort, installed) ? cohort : null
  }
  const authenticObserverProbe = (receipt: IntrinsicProtocolRequirement) => {
    const probe = receipt.commonJsObserverProbe
    const { intrinsic, location, prototypeKeys, prototypeAbsentNames } = receipt
    if (
      !probe ||
      !isRecordedCommonJsObserverReceipt(probe.flow, receipt) ||
      intrinsic !== 'Object' ||
      receipt.implicitObjectPrototype !== true ||
      !prototypeKeys?.names?.length ||
      !prototypeAbsentNames?.length ||
      !sameNames(prototypeKeys.names, prototypeAbsentNames)
    )
      return null
    const file = location.getSourceFile()
    if (
      probe.statement.parent !== file ||
      !ts.findAncestor(location, (node) => node === probe.statement) ||
      !sourceModuleInitializationIsAcyclic(probe.flow, file)
    )
      return null
    const owner = context.checker.resolveName('Object', location, ts.SymbolFlags.Value, false)
    return owner?.valueDeclaration && context.isStandardLibraryDeclaration?.(owner.valueDeclaration)
      ? { ...probe, owner, keys: prototypeKeys, absent: prototypeAbsentNames }
      : null
  }
  const taint = context.globalHostMutationTaint
  const authenticDeferredChannel = (receipt: IntrinsicProtocolRequirement) => {
    const { intrinsic, hostDeferredChannelCapture: channel, hostGlobalBinding: configured, location, ...decorations } = receipt
    if (intrinsic !== 'HostGlobal' || !channel || !configured || !ts.isIdentifier(location) || Object.keys(decorations).length !== 0)
      return null
    const symbol = sourceNativeGlobalSymbol(context.checker, location, configured)
    const id = symbol && context.identities.symbolValueDeclarationId(symbol, location)
    if (id === null || taint.reboundBindings.has(id) || taint.writtenGlobalNames.has(configured.declarationName)) return null
    const replay = hostDeferredChannelSendSites(context.checker, channel.flow, channel.callback)
    if (replay?.requirement.location !== location || replay.requirement.hostGlobalBinding !== configured) return null
    return { ...channel, configured, location }
  }
  const deferredChannelStartup = (capture: NonNullable<ReturnType<typeof authenticDeferredChannel>>) => {
    const { flow, location } = capture
    const allocation = location.parent
    const initializer = ts.isNewExpression(allocation) ? outermostErasureOf(allocation) : null
    const binding = initializer?.parent
    const file = location.getSourceFile()
    if (!binding || !ts.isVariableDeclaration(binding) || binding.initializer !== initializer) return null
    const boundary = ts.findAncestor(binding, (node) => node.parent === file)
    if (!boundary || !ts.isStatement(boundary) || ts.findAncestor(binding, ts.isFunctionLike)) return null
    const standaloneModule =
      ts.isExternalModule(file) &&
      !sourceCommonJsScopeIsClosed(flow, file) &&
      file.statements.every(
        (statement) =>
          !ts.isImportDeclaration(statement) &&
          !ts.isImportEqualsDeclaration(statement) &&
          (!ts.isExportDeclaration(statement) || statement.moduleSpecifier === undefined)
      )
    if (!standaloneModule && !sourceModuleInitializationIsAcyclic(flow, file)) return null
    const registration = outermostErasureOf(capture.callback).parent
    const registrationStatement = ts.isExpressionStatement(registration.parent) ? registration.parent : null
    const registrationBoundary = registrationStatement && ts.findAncestor(registrationStatement, (node) => node.parent === file)
    return {
      ...capture,
      precedes(site: ts.Expression, requireRegistration = false): boolean {
        const initializedByDependency = site.getSourceFile() !== file && sourceModuleInitializationPrecedesSite(flow, file, site)
        if (requireRegistration) {
          if (
            !registrationStatement ||
            !registrationBoundary ||
            !ts.isStatement(registrationBoundary) ||
            ts.findAncestor(registration, ts.isFunctionLike) ||
            (!initializedByDependency &&
              !statementCompletionPrecedesRead(context.checker, flow, registrationStatement, site) &&
              !statementCompletionPrecedesRead(context.checker, flow, registrationBoundary, site))
          )
            return false
        }
        return (
          initializedByDependency ||
          variableInitializationPrecedesRead(context.checker, flow, binding, site) ||
          statementCompletionPrecedesRead(context.checker, flow, boundary, site)
        )
      }
    }
  }
  const deferredChannelEffectsAreOrdered = (key: string, siteIsLater: (site: ts.Node) => boolean): boolean => {
    const { surfaceKeys, surfaceWildcardSites: surface } = taint
    if ((taint.has('*') || surfaceKeys.every) && (!surface?.size || ![...surface].every(siteIsLater))) return false
    if (surfaceKeys.names.has(key)) {
      const sites = taint.surfaceNamedSitesOf?.(key)
      if (!sites?.size || ![...sites].every(siteIsLater)) return false
    }
    return !keySetTouches({ ...surfaceKeys, every: false, names: new Set<string>() }, { names: [key] })
  }
  const reconstructedPrototypeEntries = new WeakMap<
    ValueFlowIndex,
    WeakMap<
      ts.FunctionExpression,
      { ledger: DeferredIntrinsicProtocolLedger; requirements: readonly IntrinsicProtocolRequirement[] | null }
    >
  >()
  const reconstructedPrototypeRequirementsOf = (
    flow: ValueFlowIndex,
    method: ts.FunctionExpression
  ): readonly IntrinsicProtocolRequirement[] | null => {
    const ledger = deferredIntrinsicProtocolLedgerOf(flow)
    if (!ledger) return null
    let byMethod = reconstructedPrototypeEntries.get(flow)
    if (!byMethod) reconstructedPrototypeEntries.set(flow, (byMethod = new WeakMap()))
    const cached = byMethod.get(method)
    if (cached?.ledger === ledger) return cached.requirements
    // Break reconstruction cycles without retaining an exploratory miss.
    byMethod.set(method, { ledger, requirements: null })
    try {
      const proof = ledger.capture(
        () =>
          passiveSourcePrototypeObservers(context.checker, flow, method, (store, read) =>
            statementCompletionPrecedesRead(context.checker, flow, store, read)
          ),
        () => true
      )
      if (proof.value === null) return null
      byMethod.set(method, { ledger, requirements: proof.requirements })
      return proof.requirements
    } finally {
      if (byMethod.get(method)?.requirements === null) byMethod.delete(method)
    }
  }
  const samePrototypeEntries = (a: readonly ts.FunctionExpression[], b: readonly ts.FunctionExpression[] | undefined): boolean =>
    b?.length === a.length && a.every((entry, index) => entry === b[index])
  const prototypeMethodStartup = (receipt: IntrinsicProtocolRequirement) => {
    const {
      intrinsic,
      location,
      implicitObjectPrototype,
      implicitObjectPrototypeObserverFlow: flow,
      prototypeKeys,
      prototypeAbsentNames,
      passivePrototypeFirstEntry: firstEntries,
      ...decorations
    } = receipt
    if (
      intrinsic !== 'Object' ||
      implicitObjectPrototype !== true ||
      !flow ||
      !firstEntries?.length ||
      Object.keys(decorations).length !== 0 ||
      !ts.isPropertyAccessExpression(location) ||
      ts.isPropertyAccessChain(location) ||
      prototypeKeys?.names?.length !== 1 ||
      prototypeKeys.names[0] !== location.name.text ||
      Object.keys(prototypeKeys).length !== 1 ||
      prototypeAbsentNames?.length !== 1 ||
      prototypeAbsentNames[0] !== location.name.text
    )
      return null
    const store = location.parent
    if (!ts.isBinaryExpression(store) || store.left !== location || store.operatorToken.kind !== ts.SyntaxKind.EqualsToken) return null
    const boundary = privateStartupObservationBoundary(context.checker, flow, location)
    const file = location.getSourceFile()
    if (!boundary || !ts.isExpressionStatement(boundary) || boundary.parent !== file || !sourceModuleInitializationIsAcyclic(flow, file))
      return null
    const method = prototypeFunctionInstallOf(boundary)?.value
    if (!ts.findAncestor(store, (node) => node === boundary)) return null
    const direct = ts.isPropertyAccessExpression(location.expression) && location.expression.name.text === 'prototype'
    let dependencies: readonly IntrinsicProtocolRequirement[] | undefined
    if (!direct) {
      const entry = firstEntries[0]!
      if (entry.getSourceFile() !== file || boundary.expression !== store || !isPassivePrototypeDataValue(store.right)) return null
      const requirements = reconstructedPrototypeRequirementsOf(flow, entry)
      const matches = (candidate: IntrinsicProtocolRequirement): boolean =>
        candidate.location === location &&
        candidate.intrinsic === 'Object' &&
        candidate.implicitObjectPrototype === true &&
        candidate.implicitObjectPrototypeObserverFlow === flow &&
        candidate.prototypeKeys?.names?.length === 1 &&
        candidate.prototypeKeys.names[0] === location.name.text &&
        candidate.prototypeAbsentNames?.length === 1 &&
        candidate.prototypeAbsentNames[0] === location.name.text &&
        samePrototypeEntries(firstEntries, candidate.passivePrototypeFirstEntry)
      if (!requirements?.some(matches)) return null
      dependencies = requirements.filter((candidate) => !matches(candidate))
    } else if (method) {
      if (!firstEntries.includes(method)) return null
    } else {
      // A passive data marker can precede the methods whose first entry
      // observes it. Match the exact prototype binding of a method in the
      // same inventory before letting this earlier Set have its own phase.
      const prototypeOwner = unwrapErasedExpression(location.expression.expression)
      if (
        boundary.expression !== store ||
        !ts.isIdentifier(prototypeOwner) ||
        location.name.text === '__proto__' ||
        location.name.text === 'constructor' ||
        !isPassivePrototypeDataValue(store.right)
      )
        return null
      const binding = context.checker.getSymbolAtLocation(prototypeOwner)
      if (
        !binding ||
        !firstEntries.some((entry) => {
          const installation = ts.findAncestor(entry, ts.isExpressionStatement)
          return (
            installation?.parent === file &&
            prototypeFunctionInstallOf(installation)?.value === entry &&
            ts.isBinaryExpression(installation.expression) &&
            ts.isPropertyAccessExpression(installation.expression.left) &&
            ts.isPropertyAccessExpression(installation.expression.left.expression) &&
            installation.expression.left.expression.name.text === 'prototype' &&
            context.checker.getSymbolAtLocation(installation.expression.left.expression.expression) === binding
          )
        })
      )
        return null
    }
    const owner = context.checker.resolveName('Object', location, ts.SymbolFlags.Value, false)
    if (!owner?.valueDeclaration || !context.isStandardLibraryDeclaration?.(owner.valueDeclaration)) return null
    return { flow, boundary, owner, key: location.name.text, firstEntries, dependencies }
  }
  const staticCaptureStartup = (receipt: IntrinsicProtocolRequirement) => {
    const { intrinsic, member, location, capturedStaticMemberFlow: flow, transformedCaptureMarker: marker, ...decorations } = receipt
    if (intrinsic !== 'Object' || member !== 'assign' || !flow || Object.keys(decorations).length !== 0) return null
    const file = location.getSourceFile()
    const owner = context.checker.resolveName(intrinsic, location, ts.SymbolFlags.Value, false)
    if (!owner?.valueDeclaration || !context.isStandardLibraryDeclaration?.(owner.valueDeclaration)) return null
    let declaration: ts.VariableDeclaration
    if (marker !== undefined) {
      if (!ts.isVariableDeclaration(location) || transformedAssignmentCaptureOf(file, marker)?.declaration !== location) return null
      declaration = location
    } else {
      if (
        !ts.isPropertyAccessExpression(location) ||
        ts.isPropertyAccessChain(location) ||
        !ts.isIdentifier(location.expression) ||
        location.name.text !== member ||
        context.checker.getSymbolAtLocation(location.expression) !== owner
      )
        return null
      const initializer = outermostErasureOf(location)
      const variable = initializer.parent
      if (!ts.isVariableDeclaration(variable) || variable.initializer !== initializer || !ts.isIdentifier(variable.name)) return null
      declaration = variable
    }
    const list = declaration.parent
    if (!ts.isVariableDeclarationList(list) || !ts.isVariableStatement(list.parent) || list.parent.parent !== file) return null
    const identity = context.identities.symbolValueDeclarationId(owner, location)
    if (identity === null || taint.reboundBindings.has(identity) || taint.writtenGlobalNames.has(intrinsic)) return null
    return { flow, file, owner, declaration, member }
  }
  const prototypeAssignmentStartup = (receipt: IntrinsicProtocolRequirement, rejected?: (reason: string, witness?: ts.Node) => void) => {
    const reject = (reason: string): null => {
      rejected?.(reason)
      return null
    }
    const {
      intrinsic,
      location,
      implicitObjectPrototype,
      implicitObjectPrototypeObserverFlow: flow,
      prototypeKeys,
      prototypeAbsentNames,
      ...decorations
    } = receipt
    if (
      intrinsic !== 'Object' ||
      implicitObjectPrototype !== true ||
      !flow ||
      !ts.isCallExpression(location) ||
      Object.keys(decorations).length !== 0 ||
      !prototypeKeys?.names?.length ||
      Object.keys(prototypeKeys).length !== 1 ||
      !prototypeAbsentNames?.length
    )
      return reject('requirement is not an exact implicit Object key absence')
    // The source copy proof supplies the closed donor keys. Authenticate
    // this exact fresh destination, captured assign, and startup boundary
    // before admitting its inherited-setter receipt to the joint proof.
    const assignCapture = transformedAssignmentCaptureRequirement(context.checker, flow, location)
    const target = location.arguments[0]
    const ordinaryCopyBoundary =
      assignCapture &&
      target &&
      ts.isObjectLiteralExpression(target) &&
      target.properties.every(
        (entry) =>
          (ts.isPropertyAssignment(entry) || ts.isShorthandPropertyAssignment(entry)) &&
          (ts.isIdentifier(entry.name) || ts.isStringLiteralLike(entry.name) || ts.isNumericLiteral(entry.name)) &&
          entry.name.text !== '__proto__'
      )
        ? privateStartupObservationBoundary(context.checker, flow, location)
        : null
    const setup = ordinaryCopyBoundary
      ? { boundary: ordinaryCopyBoundary, keys: prototypeKeys.names }
      : privateStartupConstructorPrototypeSetupOf(context.checker, flow, location, rejected)
    if (!setup) return null
    if (!sameNames(setup.keys, prototypeKeys.names) || !sameNames(setup.keys, prototypeAbsentNames))
      return reject('source keys differ from the requirement')
    if (!sourceModuleInitializationIsAcyclic(flow, location.getSourceFile())) return reject('module initialization is open or cyclic')
    const owner = context.checker.resolveName('Object', location, ts.SymbolFlags.Value, false)
    if (!owner?.valueDeclaration || !context.isStandardLibraryDeclaration?.(owner.valueDeclaration))
      return reject('Object binding is not standard')
    return { ...setup, flow, owner, call: location, assignCapture: ordinaryCopyBoundary ? assignCapture : null }
  }
  type StartupPhase =
    | {
        readonly kind: 'wrapper'
        readonly cohort: CommonJsStoreCohort
        readonly receipt: IntrinsicProtocolRequirement
        readonly firstEntries?: readonly ts.FunctionExpression[]
        readonly dependencies?: readonly IntrinsicProtocolRequirement[]
      }
    | {
        readonly kind: 'wrapper-probe'
        readonly probe: NonNullable<ReturnType<typeof authenticObserverProbe>>
        readonly receipt: IntrinsicProtocolRequirement
      }
    | {
        readonly kind: 'channel'
        readonly channel: NonNullable<ReturnType<typeof deferredChannelStartup>>
        readonly receipt: IntrinsicProtocolRequirement
      }
    | {
        readonly kind: 'prototype-method'
        readonly observation: NonNullable<ReturnType<typeof prototypeMethodStartup>>
        readonly receipt: IntrinsicProtocolRequirement
      }
    | {
        readonly kind: 'static-capture'
        readonly capture: NonNullable<ReturnType<typeof staticCaptureStartup>>
        readonly receipt: IntrinsicProtocolRequirement
      }
    | {
        readonly kind: 'prototype-setup'
        readonly setup: NonNullable<ReturnType<typeof prototypeAssignmentStartup>>
        readonly receipt: IntrinsicProtocolRequirement
      }
    | {
        readonly kind: 'literal-split'
        readonly flow: ValueFlowIndex
        readonly boundary: ts.Statement
        readonly requirements: readonly IntrinsicProtocolRequirement[]
        readonly receipt: IntrinsicProtocolRequirement
      }
    | {
        readonly kind: 'literal-static'
        readonly flow: ValueFlowIndex
        readonly boundary: ts.Statement
        readonly member: ts.PropertyAccessExpression
        readonly receipt: IntrinsicProtocolRequirement
      }
  const startupPhaseOf = (
    receipt: IntrinsicProtocolRequirement,
    setupRejected?: (reason: string, witness?: ts.Node) => void
  ): StartupPhase | null => {
    if (receipt.commonJsOwnStore !== undefined) {
      const { passivePrototypeFirstEntry: firstEntries, ...plain } = receipt
      const cohort = authenticStoreCohort(plain)
      if (!cohort) return null
      if (firstEntries === undefined) return { kind: 'wrapper', cohort, receipt }
      const method = firstEntries[0]
      if (!method || method.getSourceFile() !== cohort.file) return null
      // Reconstruct the original observer graph to authenticate the exact
      // method group and wrapper installation. The joint phase validates
      // its dependencies below and still orders effects for the wrapper.
      const requirements = reconstructedPrototypeRequirementsOf(cohort.flow, method)
      if (!requirements) return null
      const matches = (dependency: IntrinsicProtocolRequirement): boolean => {
        const { passivePrototypeFirstEntry: entries, ...store } = dependency
        if (
          dependency.location !== receipt.location ||
          entries?.length !== firstEntries.length ||
          !entries.every((entry, index) => entry === firstEntries[index])
        )
          return false
        const replayed = authenticStoreCohort(store)
        return replayed !== null && sameStoreCohort(replayed, cohort)
      }
      if (!requirements.some(matches)) return null
      return { kind: 'wrapper', cohort, receipt, firstEntries, dependencies: requirements.filter((entry) => !matches(entry)) }
    }
    if (receipt.commonJsObserverProbe !== undefined) {
      const probe = authenticObserverProbe(receipt)
      return probe && { kind: 'wrapper-probe', probe, receipt }
    }
    if (receipt.hostDeferredChannelCapture !== undefined) {
      const capture = authenticDeferredChannel(receipt)
      const channel = capture && deferredChannelStartup(capture)
      return channel && { kind: 'channel', channel, receipt }
    }
    if (receipt.passivePrototypeFirstEntry !== undefined) {
      const observation = prototypeMethodStartup(receipt)
      return observation && { kind: 'prototype-method', observation, receipt }
    }
    if (receipt.capturedStaticMemberFlow !== undefined) {
      const capture = staticCaptureStartup(receipt)
      return capture && sourceModuleInitializationIsAcyclic(capture.flow, capture.file)
        ? { kind: 'static-capture', capture, receipt }
        : null
    }
    if (receipt.implicitObjectPrototypeObserverFlow !== undefined) {
      const setup = prototypeAssignmentStartup(receipt, setupRejected)
      return setup && { kind: 'prototype-setup', setup, receipt }
    }
    if (setupRejected && receipt.implicitObjectPrototype && ts.isCallExpression(receipt.location))
      setupRejected('requirement has no startup observer flow')
    return null
  }
  const sameChannelCapture = (
    left: NonNullable<ReturnType<typeof authenticDeferredChannel>>,
    right: IntrinsicProtocolRequirement
  ): boolean =>
    right.intrinsic === 'HostGlobal' &&
    right.hostGlobalBinding === left.configured &&
    right.location === left.location &&
    right.hostDeferredChannelCapture?.flow === left.flow &&
    right.hostDeferredChannelCapture.callback === left.callback &&
    Object.keys(right).length === 4

  let checkingJointStartup = false
  const jointStartupHolds = (requirement: IntrinsicProtocolRequirement): boolean => {
    if (checkingJointStartup) return false
    const watchPassive =
      !!watchedPassiveOrder &&
      requirement.passivePrototypeFirstEntry !== undefined &&
      (requirement.location.flags & ts.NodeFlags.Synthesized) === 0 &&
      requirement.location.getText().includes(watchedPassiveOrder)
    const initial = startupPhaseOf(requirement)
    if (!initial) {
      if (watchPassive) traceCommonJsStore(requirement.location, 'no authenticated joint startup phase', undefined, undefined, true)
      return false
    }
    const watch = watchPassive || watchesCommonJsStore(requirement.location)
    const phases = [initial]
    const phaseOwner = (phase: StartupPhase): ts.Symbol | undefined =>
      phase.kind === 'wrapper'
        ? phase.cohort.owner
        : phase.kind === 'wrapper-probe'
          ? phase.probe.owner
          : phase.kind === 'prototype-method'
            ? phase.observation.owner
            : phase.kind === 'static-capture'
              ? phase.capture.owner
              : phase.kind === 'prototype-setup'
                ? phase.setup.owner
                : undefined
    let objectOwner = phaseOwner(initial)
    const effects = new Map<ts.Node, boolean>()
    const literalCalls = new Set<ts.CallExpression>()
    const nominateLiteralCall = (flow: ValueFlowIndex, site: ts.CallExpression): boolean => {
      if (literalCalls.has(site)) return true
      const split = stockLiteralStringSplitOf(context.checker, site, flow)
      const member = split ? null : literalScalarStaticMemberOf(site)
      if (!split && !member) return false
      const boundary = privateStartupObservationBoundary(context.checker, flow, site)
      if (!boundary || !sourceModuleInitializationIsAcyclic(flow, boundary.getSourceFile())) return false
      // Only a located argument stamp can reach this path. Its absence is
      // provisional until the new phase validates every lookup at the call.
      literalCalls.add(site)
      if (split) {
        phases.push({ kind: 'literal-split', flow, boundary, requirements: split.requirements, receipt: split.requirements[0]! })
        if (watch) traceCommonJsStore(requirement.location, 'joint startup nominated literal split', site, undefined, watchPassive)
      } else if (member) {
        const intrinsic = member.name.text === 'for' ? 'Symbol' : 'String'
        const receipt: IntrinsicProtocolRequirement = { intrinsic, member: member.name.text, location: member }
        phases.push({ kind: 'literal-static', flow, boundary, member, receipt })
        if (watch) traceCommonJsStore(requirement.location, 'joint startup nominated literal static call', site, undefined, watchPassive)
      }
      return true
    }
    const surface = taint.surfaceWildcardSites
    if (taint.hasEntry('*') || taint.surfaceKeys.every) {
      if (!surface?.size) return false
      for (const site of surface) effects.set(site, false)
    }
    const collectEffect = (site: ts.Node, argumentOnly?: true): boolean => {
      // If any phase must account for another effect at the same source
      // site, require ordering of the original site for every phase.
      effects.set(site, effects.get(site) !== false && argumentOnly === true)
      return true
    }
    const accepts = (receipt: IntrinsicProtocolRequirement): boolean => {
      if (verified.has(receipt)) return true
      const phase = startupPhaseOf(
        receipt,
        watchPassive && ts.isCallExpression(receipt.location)
          ? (reason, witness) =>
              traceCommonJsStore(requirement.location, `joint startup prototype setup declined: ${reason}`, receipt.location, witness, true)
          : undefined
      )
      if (!phase) return holds(receipt)
      if (phase.kind === 'static-capture' && holds(receipt)) return true
      const owner = phaseOwner(phase)
      if (owner !== undefined) {
        if (objectOwner && owner !== objectOwner) return holds(receipt)
        objectOwner = owner
      }
      const present = phases.some((entry) => {
        if (entry.kind === 'channel') return sameChannelCapture(entry.channel, receipt)
        if (entry.kind === 'literal-split' || entry.kind === 'literal-static') return false
        if (entry.kind === 'wrapper-probe') return entry.receipt === receipt
        if (entry.kind === 'prototype-setup')
          return (
            phase.kind === 'prototype-setup' &&
            entry.setup.call === phase.setup.call &&
            entry.setup.flow === phase.setup.flow &&
            sameNames(entry.setup.keys, phase.setup.keys)
          )
        if (entry.kind === 'static-capture')
          return (
            phase.kind === 'static-capture' &&
            entry.capture.declaration === phase.capture.declaration &&
            entry.capture.flow === phase.capture.flow
          )
        if (entry.kind === 'prototype-method') {
          if (phase.kind !== 'prototype-method' || entry.receipt.location !== receipt.location) return false
          const previous = entry.observation
          const next = phase.observation
          return (
            previous.flow === next.flow &&
            previous.firstEntries.length === next.firstEntries.length &&
            previous.firstEntries.every((method, index) => method === next.firstEntries[index])
          )
        }
        return (
          phase.kind === 'wrapper' &&
          sameStoreCohort(entry.cohort, phase.cohort) &&
          entry.firstEntries?.length === phase.firstEntries?.length &&
          (entry.firstEntries === undefined || entry.firstEntries.every((method, index) => method === phase.firstEntries?.[index]))
        )
      })
      if (!present) {
        phases.push(phase)
        if (watchPassive && phase.kind === 'static-capture')
          traceCommonJsStore(requirement.location, 'joint startup nominated static capture', receipt.location, undefined, true)
        if (watchPassive && phase.kind === 'prototype-setup')
          traceCommonJsStore(requirement.location, 'joint startup nominated prototype setup', receipt.location, undefined, true)
      }
      return true
    }
    checkingJointStartup = true
    const started = traceJointStartupTiming ? performance.now() : 0
    let orderChecks = 0
    let boundaryReuses = 0
    try {
      // The first overlapping effect sees the original layout of every
      // startup phase. A new phase or effect adds its entire row or column
      // to the ordering proof before anything is published.
      const seen = new Map<StartupPhase, Map<ts.Node, boolean>>()
      const seenAtBoundary = new WeakMap<ValueFlowIndex, WeakMap<ts.Statement, Map<ts.Node, boolean>>>()
      for (let collected = 0; collected < phases.length;) {
        while (collected < phases.length) {
          const phase = phases[collected++]!
          if (phase.kind === 'literal-split') {
            for (const receipt of phase.requirements) {
              const keys = receipt.prototypeKeys
              if (!keys || receipt.prototypeStartupObserverFlow !== phase.flow) return false
              const prototype = intactIntrinsicPrototypeKeysType(
                context,
                receipt.intrinsic,
                keys,
                receipt.location,
                !!surface?.size,
                collectEffect,
                true
              )
              if (
                !prototype ||
                !(receipt.prototypeAbsentNames ?? []).every((key) =>
                  intrinsicPrototypeKeyIsAbsent(context.checker, receipt.intrinsic, prototype, key)
                )
              )
                return false
            }
            continue
          }
          if (phase.kind === 'literal-static') {
            const { checker } = context
            const { member } = phase
            const owner = checker.getSymbolAtLocation(member.expression)
            if (!intrinsicStaticMemberIsIntact(context, owner, checker.getSymbolAtLocation(member.name), member, undefined, collectEffect))
              return false
            continue
          }
          if (phase.kind === 'channel') {
            if (!deferredChannelEffectsAreOrdered(phase.channel.configured.declarationName, collectEffect)) return false
            continue
          }
          if (phase.kind === 'static-capture') {
            const { owner, member, declaration } = phase.capture
            if (
              !deferredChannelEffectsAreOrdered(owner.getName(), collectEffect) ||
              !intrinsicStaticMemberIsIntact(context, owner, member, declaration, undefined, collectEffect)
            ) {
              if (watchPassive)
                traceCommonJsStore(requirement.location, 'joint startup static capture effects are open', declaration, undefined, true)
              return false
            }
            continue
          }
          if (phase.kind === 'prototype-method') {
            const { observation, receipt } = phase
            if (observation.dependencies && !observation.dependencies.every(accepts)) return false
            const keys = { names: [observation.key] }
            const prototype = intactImplicitObjectPrototypeKeysType(context, keys, receipt.location, !!surface?.size, collectEffect)
            if (!prototype || !intrinsicPrototypeKeyIsAbsent(context.checker, 'Object', prototype, observation.key)) return false
            continue
          }
          if (phase.kind === 'prototype-setup') {
            const { setup } = phase
            if (
              setup.assignCapture
                ? !accepts(setup.assignCapture)
                : !sealedOrder(setup.flow, () => confirmsOrdinaryPrototypeAssignment(context.checker, setup.flow, setup.call), accepts)
            )
              return false
            const prototype = intactImplicitObjectPrototypeKeysType(
              context,
              { names: setup.keys },
              setup.call,
              !!surface?.size,
              collectEffect
            )
            if (!prototype || !setup.keys.every((key) => intrinsicPrototypeKeyIsAbsent(context.checker, 'Object', prototype, key)))
              return false
            continue
          }
          if (phase.kind === 'wrapper-probe') {
            const { receipt, probe } = phase
            const prototype = intactImplicitObjectPrototypeKeysType(context, probe.keys, receipt.location, !!surface?.size, collectEffect)
            if (!prototype || !probe.absent.every((key) => intrinsicPrototypeKeyIsAbsent(context.checker, 'Object', prototype, key)))
              return false
            continue
          }
          const { cohort, receipt } = phase
          if (phase.dependencies && !phase.dependencies.every(accepts)) return false
          const keys = { names: cohort.keys }
          const prototype = intactImplicitObjectPrototypeKeysType(context, keys, receipt.location, !!surface?.size, collectEffect)
          if (
            !prototype ||
            !cohort.absent.every(
              (name) => cohort.keys.includes(name) && intrinsicPrototypeKeyIsAbsent(context.checker, 'Object', prototype, name)
            )
          )
            return false
        }
        for (let index = 0; index < collected; index++) {
          const phase = phases[index]!
          const flow =
            phase.kind === 'wrapper'
              ? phase.cohort.flow
              : phase.kind === 'literal-split' || phase.kind === 'literal-static'
                ? phase.flow
                : phase.kind === 'wrapper-probe'
                  ? phase.probe.flow
                  : phase.kind === 'channel'
                    ? phase.channel.flow
                    : phase.kind === 'static-capture'
                      ? phase.capture.flow
                      : phase.kind === 'prototype-setup'
                        ? phase.setup.flow
                        : phase.observation.flow
          const boundary =
            phase.kind === 'literal-split' || phase.kind === 'literal-static'
              ? phase.boundary
              : phase.kind === 'wrapper-probe'
                ? phase.probe.statement
                : phase.kind === 'prototype-method'
                  ? phase.observation.boundary
                  : phase.kind === 'prototype-setup'
                    ? phase.setup.boundary
                    : undefined
          // Each receipt still contributes its own effects. Copies in the
          // same statement share the exact same ordering obligation.
          let ordered: Map<ts.Node, boolean>
          if (boundary) {
            let byStatement = seenAtBoundary.get(flow)
            if (!byStatement) seenAtBoundary.set(flow, (byStatement = new WeakMap()))
            ordered = byStatement.get(boundary) ?? new Map()
            byStatement.set(boundary, ordered)
          } else {
            ordered = seen.get(phase) ?? new Map()
            seen.set(phase, ordered)
          }
          const effectFollowsPhase = (site: ts.Expression): boolean => {
            if (phase.kind === 'channel') return phase.channel.precedes(site, true)
            if (boundary) return startupObservationPrecedesEffect(flow, boundary, site)
            if (phase.kind === 'static-capture') {
              const { declaration, file } = phase.capture
              return (
                (site.getSourceFile() !== file && sourceModuleInitializationPrecedesSite(flow, file, site)) ||
                variableInitializationPrecedesRead(context.checker, flow, declaration, site)
              )
            }
            if (phase.kind !== 'wrapper') return false
            const { cohort } = phase
            return (
              (site.getSourceFile() !== cohort.file && sourceModuleInitializationPrecedesSite(flow, cohort.file, site)) ||
              cohort.statements.every((statement) => statementCompletionPrecedesRead(context.checker, flow, statement, site))
            )
          }
          for (const [site, argumentOnly] of effects) {
            if (ordered.get(site) === argumentOnly) {
              if (traceJointStartupTiming && boundary) boundaryReuses++
              continue
            }
            if (traceJointStartupTiming) orderChecks++
            const rejected = watch
              ? (dependency: IntrinsicProtocolRequirement) =>
                  traceCommonJsStore(
                    requirement.location,
                    `joint startup dependency refused ${dependency.intrinsic} ${intrinsicProtocolRequirementKind(dependency) ?? 'whole'}`,
                    dependency.location,
                    site,
                    watchPassive
                  )
              : undefined
            // Validate each ordering alternative in its own capture. A late
            // invocation needs no evidence about the collection it calls.
            const follows =
              ts.isExpression(site) &&
              (sealedOrder(flow, () => effectFollowsPhase(site), accepts, rejected) ||
                (argumentOnly &&
                  ts.isCallExpression(site) &&
                  sealedOrder(
                    flow,
                    () => {
                      const observers = privateCollectionInsertObserversOf(context.checker, flow, site)
                      return observers !== null && observers.every(effectFollowsPhase)
                    },
                    accepts,
                    rejected
                  )) ||
                (argumentOnly && ts.isCallExpression(site) && nominateLiteralCall(flow, site)))
            if (!follows) {
              if (watch)
                traceCommonJsStore(
                  requirement.location,
                  `joint startup phase could not order effect (${argumentOnly ? 'argument publication only' : 'ordinary or mixed'})`,
                  phase.receipt.location,
                  site,
                  watchPassive
                )
              return false
            }
            ordered.set(site, argumentOnly)
          }
        }
      }
      const firstWrapper = phases.find((phase) => phase.kind === 'wrapper')
      if (
        !firstWrapper ||
        !phases.some(
          (phase) => phase.kind !== 'wrapper' || phase.cohort.file !== firstWrapper.cohort.file || phase.firstEntries !== undefined
        )
      )
        return false
      for (const { receipt } of phases) recordVerified(receipt)
      return true
    } finally {
      checkingJointStartup = false
      if (traceJointStartupTiming) {
        const elapsed = performance.now() - started
        if (elapsed >= 100) {
          const file = requirement.location.getSourceFile()
          const { line } = file.getLineAndCharacterOfPosition(requirement.location.getStart(file))
          process.stderr.write(
            `[JOINT-STARTUP] ${file.fileName}:${line + 1} ${initial.kind} ${elapsed.toFixed(1)}ms phases=${phases.length} effects=${effects.size} checks=${orderChecks} reused=${boundaryReuses}\n`
          )
        }
      }
    }
  }
  const fails = (requirement: IntrinsicProtocolRequirement): boolean => {
    const { intrinsic } = requirement
    if (requirement.transformedOwnKeyCapture) {
      const flow = requirement.transformedOwnKeyCapture.flow
      const marker = requirement.transformedCaptureMarker
      const file = requirement.location.getSourceFile()
      if (!flow || !marker || !sealedOrder(flow, () => transformedOwnKeyCaptureIsOrdered(file, marker, context.checker, flow))) return true
    }
    if (intrinsic === 'AbsentHostGlobal') {
      const location = requirement.location
      if (!ts.isIdentifier(location)) return true
      const taint = context.globalHostMutationTaint
      const symbol = context.checker.getSymbolAtLocation(location)
      const id = symbol ? context.identities.symbolValueDeclarationId(symbol, location) : null
      return (
        taint.has('*') ||
        taint.unresolvedMemberWrites?.has(location.text) === true ||
        (id !== null && taint.reboundBindings.has(id)) ||
        keySetTouches(taint.surfaceKeys, { names: [location.text] })
      )
    }
    if (
      requirement.prototypeAbsentPrefix &&
      (!supportsIntrinsicPrototypePrefix(intrinsic) ||
        requirement.prototypeKeys?.prefix === undefined ||
        requirement.member !== undefined ||
        requirement.callableOwnKeys !== undefined ||
        requirement.standardGlobalBinding ||
        requirement.sourceGlobalBinding ||
        requirement.hostGlobalBinding)
    )
      return true
    if (requirement.intrinsic === 'HostGlobal' || requirement.hostGlobalBinding !== undefined) {
      const configured = requirement.hostGlobalBinding
      if (requirement.intrinsic !== 'HostGlobal' || !configured || !ts.isIdentifier(requirement.location)) return true
      const location = requirement.location
      const symbol = sourceNativeGlobalSymbol(context.checker, location, configured)
      if (symbol === null) return true
      const id = context.identities.symbolValueDeclarationId(symbol, requirement.location)
      const taint = context.globalHostMutationTaint
      const observation = requirement.hostSingletonAbsenceObservation
      if (observation) {
        const key = unwrapErasedExpression(observation.test.left)
        if (
          !configured.nativeSingletonHasNoSidecar ||
          requirement.member !== undefined ||
          requirement.hostResultMember !== undefined ||
          requirement.hostAbsentMember === undefined ||
          observation.test.operatorToken.kind !== ts.SyntaxKind.InKeyword ||
          unwrapErasedExpression(observation.test.right) !== location ||
          !ts.isStringLiteralLike(key) ||
          key.text !== requirement.hostAbsentMember
        )
          return true
      }
      const siteIsLater = observation
        ? (site: ts.Node) => effectFollowsStartupObservation(observation.flow, observation.test, site)
        : undefined
      const surfaceSites = observation ? taint.surfaceWildcardSites : undefined
      const wildcardProvenLater = !!siteIsLater && !!surfaceSites?.size && [...surfaceSites].every(siteIsLater)
      if (requirement.hostDeferredChannelCapture) {
        const capture = authenticDeferredChannel(requirement)
        if (!capture) return true
        const key = capture.configured.declarationName
        if (!taint.has('*') && !keySetTouches(taint.surfaceKeys, { names: [key] })) return false
        const channel = deferredChannelStartup(capture)
        if (!channel) return true
        // This channel cannot cause the first mutation of its own constructor
        // before construction. Other activations still need independent proof.
        return !deferredChannelEffectsAreOrdered(
          key,
          (site) =>
            ts.isExpression(site) &&
            sealedOrder(
              channel.flow,
              () => channel.precedes(site),
              (candidate) => sameChannelCapture(channel, candidate) || holds(candidate)
            )
        )
      }
      const callbackMethod = requirement.hostCallbackArgumentMethod
      if (callbackMethod) {
        const { registration, argument, key } = callbackMethod
        const method = sourceNativeCallbackArgumentVoidMethod(
          context.checker,
          requirement.location,
          configured,
          registration,
          argument,
          key
        )
        const methodId = method ? context.identities.symbolDeclarationId(method) : null
        const keys = { names: [key, '__proto__'] }
        return (
          id === null ||
          methodId === null ||
          taint.has('*') ||
          taint.reboundBindings.has(id) ||
          !intrinsicObjectKeysIntact(taint, id, { names: [registration, '__proto__'] }) ||
          taint.has(methodId) ||
          taint.unresolvedMemberWrites?.has(key) === true ||
          taint.unresolvedMemberWrites?.has('__proto__') === true ||
          keySetTouches(taint.surfaceKeys, keys)
        )
      }
      const realm = requirement.hostEventRegistrationRealm
      if (realm)
        return (
          !configured.resultEventPublications?.[realm.setter] ||
          configured.sourceEventRegistryDomain === undefined ||
          sealedSourceEventRegistrationRealms.get(realm.flow) !== configured.sourceEventRegistryDomain ||
          id === null ||
          taint.reboundBindings.has(id) ||
          taint.has('*')
        )
      if (requirement.hostAbsentMemberDisjointWrites && requirement.hostAbsentMember === undefined) return true
      if (
        requirement.hostConstructionAbsentMember !== undefined &&
        (id === null ||
          requirement.member !== undefined ||
          requirement.hostAbsentMember !== undefined ||
          requirement.hostDataPrefix !== undefined ||
          requirement.hostResultMember !== undefined ||
          !sourceNativeConstructionInitiallyLacksMember(
            context.checker,
            requirement.location,
            configured,
            requirement.hostConstructionAbsentMember
          ) ||
          taint.unresolvedMemberWrites?.has(requirement.hostConstructionAbsentMember) ||
          taint.unresolvedMemberWrites?.has('prototype') ||
          taint.has(id) ||
          !intrinsicObjectKeysIntact(taint, id, { names: ['prototype', '__proto__', requirement.hostConstructionAbsentMember] }))
      )
        return true
      if (requirement.hostAbsentMember !== undefined) {
        const key = requirement.hostAbsentMember
        const disjointWrites = requirement.hostAbsentMemberDisjointWrites
        const unresolved = taint.unresolvedMemberWriteSites?.get(key)
        const unmatchedWriter = (site: ts.Node): boolean => {
          if (
            (!disjointWrites?.has(site) && !taint.absentReceiverWriteSites?.has(site)) ||
            (!ts.isPropertyAccessExpression(site) && !ts.isElementAccessExpression(site))
          )
            return true
          const target = outermostErasureOf(site)
          const assignment = target.parent
          return (
            !ts.isBinaryExpression(assignment) || assignment.left !== target || assignment.operatorToken.kind !== ts.SyntaxKind.EqualsToken
          )
        }
        const declaredAbsent =
          requirement.member !== undefined && requirement.hostResultMember === undefined
            ? sourceNativeResultAbsentMemberSymbols(context.checker, requirement.location, configured, requirement.member, key)
            : null
        const initiallyAbsent =
          requirement.member === undefined
            ? sourceNativeGlobalInitiallyLacksMember(context.checker, requirement.location, configured, key)
            : declaredAbsent !== null ||
              sourceNativeGlobalResultInitiallyLacksMember(
                context.checker,
                requirement.location,
                configured,
                requirement.member,
                key,
                requirement.hostResultMember
              )
        if (
          id === null ||
          (requirement.hostResultMember !== undefined && requirement.member === undefined) ||
          !initiallyAbsent ||
          declaredAbsent?.some((member) => {
            const declaration = context.identities.symbolDeclarationId(member)
            return declaration === null || taint.has(declaration)
          }) ||
          (taint.unresolvedMemberWrites?.has(key) && (!unresolved?.size || [...unresolved].some(unmatchedWriter))) ||
          taint.unresolvedMemberWrites?.has('__proto__') ||
          !intrinsicObjectKeysIntact(taint, id, { names: [key, '__proto__'] }, wildcardProvenLater, siteIsLater, !!observation)
        ) {
          if (process.env['GEA_DEBUG_SEALED_ROOT']?.split('|').includes(key)) {
            const sites = [...(unresolved ?? [])]
              .filter(unmatchedWriter)
              .slice(0, 12)
              .map((site) => {
                const file = site.getSourceFile()
                const line = file.getLineAndCharacterOfPosition(site.getStart(file)).line + 1
                return `${file.fileName}:${line} ${site.getText().replace(/\s+/g, ' ')}`
              })
            const message =
              `[HOST-ABSENCE-WRITERS] ${configured.declarationName}.${key} ` +
              JSON.stringify({
                member: requirement.member,
                link: requirement.hostResultMember,
                initiallyAbsent,
                unresolved: taint.unresolvedMemberWrites?.has(key) === true,
                surfaceIntact: id !== null && intrinsicObjectKeysIntact(taint, id, { names: [key, '__proto__'] }),
                protoWrite: taint.unresolvedMemberWrites?.has('__proto__') === true,
                matched: disjointWrites?.size ?? 0,
                sites
              })
            let reported = reportedAbsenceWriterDiagnostics.get(context.checker)
            if (!reported) reportedAbsenceWriterDiagnostics.set(context.checker, (reported = new Set()))
            if (!reported.has(message)) {
              reported.add(message)
              console.error(message)
            }
          }
          return true
        }
      }
      if (requirement.hostDataPrefix !== undefined) {
        const prefix = requirement.hostDataPrefix
        const indexed = requirement.hostDataWriteSites
        const initiallyAbsent = indexed
          ? requirement.member === undefined
            ? sourceNativeGlobalInitiallyLacksMember(context.checker, requirement.location, configured, prefix)
            : sourceNativeGlobalResultInitiallyLacksMember(
                context.checker,
                requirement.location,
                configured,
                requirement.member,
                prefix,
                requirement.hostResultMember
              )
          : requirement.member === undefined
            ? sourceNativeGlobalInitiallyLacksPrefix(context.checker, requirement.location, configured, prefix)
            : sourceNativeGlobalResultInitiallyLacksPrefix(
                context.checker,
                requirement.location,
                configured,
                requirement.member,
                prefix,
                requirement.hostResultMember
              )
        const keys = indexed ? { names: [prefix] } : { prefix }
        if (
          id === null ||
          (requirement.hostResultMember !== undefined && requirement.member === undefined) ||
          requirement.hostAbsentMember !== undefined ||
          !initiallyAbsent ||
          [...(taint.unresolvedMemberWrites ?? [])].some((key) => {
            if (key === '__proto__') return true
            if (!(indexed ? key === prefix : key.startsWith(prefix))) return false
            const observed = taint.unresolvedMemberWriteSites?.get(key)
            return key !== prefix || !indexed || !observed?.size || [...observed].some((site) => !indexed.has(site))
          }) ||
          !intrinsicObjectKeysIntact(taint, id, keys) ||
          !intrinsicObjectKeysIntact(taint, id, { names: ['__proto__'] })
        )
          return true
      }
      if (requirement.member !== undefined) {
        const member = sourceNativeGlobalMember(context.checker, requirement.location, configured, requirement.member)
        const memberId = member ? context.identities.symbolDeclarationId(member) : null
        if (id === null || memberId === null || taint.has(memberId) || taint.unresolvedMemberWrites?.has(requirement.member)) return true
        if (!intrinsicObjectKeysIntact(taint, id, { names: [requirement.member] })) return true
        if (
          requirement.hostDataPrefix !== undefined &&
          (!intrinsicObjectKeysIntact(
            taint,
            memberId,
            requirement.hostDataWriteSites ? { names: [requirement.hostDataPrefix] } : { prefix: requirement.hostDataPrefix }
          ) ||
            !intrinsicObjectKeysIntact(taint, memberId, { names: ['__proto__'] }))
        )
          return true
        if (
          requirement.hostAbsentMember !== undefined &&
          !intrinsicObjectKeysIntact(taint, memberId, { names: [requirement.hostAbsentMember, '__proto__'] })
        )
          return true
      }
      if (requirement.hostResultMember !== undefined) {
        if (requirement.member === undefined) return true
        const resultMember = sourceNativeGlobalResultMember(
          context.checker,
          requirement.location,
          configured,
          requirement.member,
          requirement.hostResultMember
        )
        const memberId = resultMember ? context.identities.symbolDeclarationId(resultMember) : null
        if (resultMember === null || memberId === null || taint.has(memberId)) return true
        const key = requirement.hostResultMember
        if (taint.unresolvedMemberWrites?.has(key)) {
          const mode = configured.resultBooleanAccessors?.[requirement.member]?.includes(key)
            ? 'writable'
            : fixedNativeResultPropertyMode(resultMember)
          const storesPreserveDescriptor =
            mode === 'readonly' ||
            (mode === 'writable' &&
              (configured.resultScalarSetters?.includes(key) || configured.resultDescriptorPreservingSetters?.includes(key)))
          const writes = taint.unresolvedMemberWriteSites?.get(key)
          if (!storesPreserveDescriptor || !writes?.size) return true
          for (const write of writes) {
            // The mutation census already filed this computed write under
            // its potentially selected property name.
            if (!(ts.isPropertyAccessExpression(write) && write.name.text === key) && !ts.isElementAccessExpression(write)) return true
            const target = outermostErasureOf(write)
            const assignment = target.parent
            if (
              !ts.isBinaryExpression(assignment) ||
              assignment.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
              assignment.left !== target
            )
              return true
          }
        }
        if (
          requirement.hostDataPrefix !== undefined &&
          (!intrinsicObjectKeysIntact(
            taint,
            memberId,
            requirement.hostDataWriteSites ? { names: [requirement.hostDataPrefix] } : { prefix: requirement.hostDataPrefix }
          ) ||
            !intrinsicObjectKeysIntact(taint, memberId, { names: ['__proto__'] }))
        )
          return true
      }
      if (observation)
        return (
          id === null ||
          taint.reboundBindings.has(id) ||
          !intrinsicObjectKeysIntact(taint, id, { names: [configured.declarationName] }, wildcardProvenLater, siteIsLater, true)
        )
      return (
        id === null ||
        taint.has('*') ||
        taint.reboundBindings.has(id) ||
        keySetTouches(taint.surfaceKeys, { names: [configured.declarationName] })
      )
    }
    if (requirement.standardGlobalBinding === true) {
      // This says nothing about prototype/member slots or the values passed
      // through a construction. The operation producer proves those separately.
      if (
        !isStandardGlobalBindingName(requirement.intrinsic) ||
        requirement.sourceGlobalBinding !== undefined ||
        requirement.member !== undefined ||
        requirement.prototypeKeys !== undefined ||
        requirement.prototypeAbsentNames !== undefined ||
        requirement.callableOwnKeys !== undefined
      )
        return true
      const symbol = context.checker.resolveName(requirement.intrinsic, requirement.location, ts.SymbolFlags.Value, false)
      const standard = context.isStandardLibraryDeclaration
      if (
        !symbol?.valueDeclaration ||
        !standard ||
        (requirement.intrinsic === 'Proxy' ? !standard(symbol.valueDeclaration) : !isStandardLibraryRuntimeBinding(symbol, standard))
      )
        return true
      const id = context.identities.symbolValueDeclarationId(symbol, requirement.location)
      const taint = context.globalHostMutationTaint
      if (id === null || taint.has('*') || keySetTouches(taint.surfaceKeys, { names: [requirement.intrinsic] })) return true
      return requirement.intrinsic === 'Proxy' ? taint.keysOf(id)?.every === true : taint.reboundBindings.has(id)
    }
    if (requirement.sourceGlobalBinding !== undefined) {
      const declaration = requirement.sourceGlobalBinding
      if (
        requirement.location !== declaration ||
        requirement.intrinsic !== 'Function' ||
        requirement.member !== undefined ||
        requirement.prototypeKeys !== undefined ||
        requirement.prototypeAbsentNames !== undefined ||
        requirement.callableOwnKeys !== undefined
      )
        return true
      const symbol = sourceGlobalBindingSymbolOf(context.checker, declaration)
      if (symbol === null || declaration.name === undefined || !ts.isIdentifier(declaration.name)) return true
      const id = context.identities.symbolValueDeclarationId(symbol, declaration)
      const taint = context.globalHostMutationTaint
      // Global replacement stamps the whole binding's identity. A named
      // property write on the Function itself does not replace that binding;
      // its callable/descriptor effects are the consumer's separate closure.
      return (
        id === null ||
        taint.hasEntry('*') ||
        taint.keysOf(id)?.every === true ||
        keySetTouches(taint.surfaceKeys, { names: [declaration.name.text] })
      )
    }
    if (requirement.callableOwnKeys !== undefined) {
      if (requirement.member !== undefined || requirement.prototypeKeys !== undefined || requirement.prototypeAbsentNames !== undefined)
        return true
      const own = requirement.callableOwnKeys
      const prototype = intactIntrinsicPrototypeKeysType(
        context,
        requirement.intrinsic,
        { names: [own.prototypeMember] },
        requirement.location
      )
      const member = prototype === null ? undefined : context.checker.getPropertyOfType(prototype, own.prototypeMember)
      const id = member ? context.identities.symbolDeclarationId(member) : null
      return (
        member === undefined ||
        !member.declarations?.some((declaration) => context.isStandardLibraryDeclaration?.(declaration) === true) ||
        context.checker.getTypeOfSymbolAtLocation(member, requirement.location).getCallSignatures().length === 0 ||
        id === null ||
        !intrinsicObjectKeysIntact(context.globalHostMutationTaint, id, own.keys)
      )
    }
    if (requirement.member === undefined) {
      const store = requirement.commonJsOwnStore
      const probe = requirement.commonJsObserverProbe
      const ordered = store ?? (probe ? { flow: probe.flow, statements: [probe.statement] } : undefined)
      const sites = context.globalHostMutationTaint.surfaceWildcardSites
      const file = requirement.location.getSourceFile()
      const watchStore = store && watchesCommonJsStore(requirement.location)
      const traceStore = (reason: string, witness?: ts.Node, effect?: ts.Node): void => {
        if (watchStore) traceCommonJsStore(requirement.location, reason, witness, effect)
      }
      const prototypeStartup = requirement.prototypeStartupObserverFlow
      const observerFlow =
        prototypeStartup ?? (requirement.implicitObjectPrototype === true ? requirement.implicitObjectPrototypeObserverFlow : undefined)
      const firstEntry = requirement.passivePrototypeFirstEntry
      if (
        firstEntry &&
        ((observerFlow && ordered) ||
          intrinsic !== 'Object' ||
          !requirement.implicitObjectPrototype ||
          !requirement.prototypeKeys ||
          !requirement.prototypeAbsentNames?.length)
      )
        return true
      const storePrecedesEffect = (site: ts.Node, accepts?: (requirement: IntrinsicProtocolRequirement) => boolean): boolean => {
        if (!ordered || !ts.isExpression(site) || !sourceModuleInitializationIsAcyclic(ordered.flow, file)) {
          traceStore('no closed initialization order', site)
          return false
        }
        return sealedOrder(
          ordered.flow,
          () =>
            (site.getSourceFile() !== file && sourceModuleInitializationPrecedesSite(ordered.flow, file, site)) ||
            ordered.statements.every((statement) => {
              if (statementCompletionPrecedesRead(context.checker, ordered.flow, statement, site)) return true
              traceStore('mutation order refused', site)
              traceStore('first store not proved before mutation', statement)
              return false
            }),
          accepts,
          watchStore
            ? (dependency) =>
                traceStore(
                  `rejected ordering dependency ${dependency.intrinsic}:${intrinsicProtocolRequirementKind(dependency) ?? 'whole'}`,
                  dependency.location,
                  site
                )
            : undefined
        )
      }
      // Pruning depends on the entire wrapper staying private. A setter at
      // any sibling store could expose the wrapper, including this export.
      // When tracing an effect back through this wrapper, allow the same
      // store premise provisionally even if it is carried by a sibling's
      // receipt. Every effect that touches its keys must still be ordered
      // after the exact same stores. The first such effect cannot have
      // caused its own earlier entry.
      const wrapper = store && plainCommonJsStore(requirement)
      const beforeFirstStoreEffect = (dependency: IntrinsicProtocolRequirement): boolean => {
        if (ordered !== undefined && dependency === requirement) return true
        if (wrapper && dependency.commonJsOwnStore?.flow === wrapper.flow) {
          const sibling = plainCommonJsStore(dependency)
          if (sibling && sameStoreCohort(sibling, wrapper)) return true
        }
        if (watchStore) {
          const kind = `${dependency.intrinsic}:${intrinsicProtocolRequirementKind(dependency) ?? ''}`
          if (active.get(dependency.location)?.has(kind)) traceStore(`recursive ordering dependency ${kind}`, dependency.location)
        }
        return holds(dependency)
      }
      const sourceSiteIsLater =
        ordered !== undefined && intrinsic === 'Object' && requirement.prototypeAbsentNames !== undefined && ordered.statements.length !== 0
          ? (site: ts.Node): boolean => storePrecedesEffect(site, beforeFirstStoreEffect)
          : observerFlow && (intrinsic === 'Object' || prototypeStartup)
            ? (site: ts.Node, argumentOnly?: true): boolean => {
                if (effectFollowsStartupObservation(observerFlow, requirement.location, site)) return true
                // A stock private collection insert delays exposure of an
                // argument until an observer can reach the stored value.
                // Ordinary effects and operand evaluation keep their order.
                if (!ts.isCallExpression(site)) return false
                if (!prototypeStartup || !argumentOnly) {
                  traceStartupCollectionOrder(
                    requirement.location,
                    site,
                    !prototypeStartup ? 'implicit observer' : 'ordinary or mixed effect'
                  )
                  return false
                }
                const boundary = privateStartupObservationBoundary(context.checker, observerFlow, requirement.location)
                let unorderedObserver: ts.Expression | undefined
                let rejected: IntrinsicProtocolRequirement | undefined
                const later =
                  boundary !== null &&
                  sealedOrder(
                    observerFlow,
                    () => {
                      const observers = privateCollectionInsertObserversOf(context.checker, observerFlow, site)
                      unorderedObserver = observers?.find((observer) => !startupObservationPrecedesEffect(observerFlow, boundary, observer))
                      return observers !== null && unorderedObserver === undefined
                    },
                    holds,
                    watchedStartupOrder
                      ? (dependency) => {
                          rejected = dependency
                        }
                      : undefined
                  )
                if (watchedStartupOrder) {
                  const outcome = later
                    ? 'argument publication ordered'
                    : rejected
                      ? `dependency refused ${rejected.intrinsic} ${intrinsicProtocolRequirementKind(rejected) ?? 'whole'}`
                      : unorderedObserver
                        ? `observer unordered at ${startupNodeLocation(unorderedObserver)}`
                        : boundary
                          ? 'collection lookup or custody refused'
                          : 'no startup boundary'
                  traceStartupCollectionOrder(requirement.location, site, outcome)
                }
                return later
              }
            : undefined
      // The first entry cannot have produced an inherited setter that
      // caused that very entry. This filters only located effects of its
      // body from the passive assembly's own key proof.
      const objectSiteIsLater = firstEntry
        ? (site: ts.Node): boolean => {
            const method = ts.findAncestor(site, ts.isFunctionLike)
            return (
              (!!method &&
                ts.isFunctionExpression(method) &&
                firstEntry.includes(method) &&
                ts.findAncestor(site, (node) => node === method.body) !== undefined) ||
              sourceSiteIsLater?.(site) === true
            )
          }
        : sourceSiteIsLater
      // The same located first-entry effect may be recorded on both the
      // Object prototype and the global surface. The implicit prototype
      // premise depends on when it can run, regardless of that bucket.
      let wildcardProvenLater = !!objectSiteIsLater && !!sites?.size && [...sites].every((site) => objectSiteIsLater(site))
      if (
        !wildcardProvenLater &&
        store &&
        objectSiteIsLater &&
        sites?.size &&
        [...sites].every((site) => {
          if (!ts.isExpression(site)) return false
          const source = unwrapErasedExpression(site)
          const access = outermostErasureOf(source)
          const assignment = ts.isBinaryExpression(source) ? source : access.parent
          return (
            assignment !== undefined &&
            ts.isBinaryExpression(assignment) &&
            assignment.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
            (assignment === source || assignment.left === access) &&
            (ts.isPropertyAccessExpression(assignment.left) || ts.isElementAccessExpression(assignment.left))
          )
        })
      ) {
        // A setter installed by one of these assignments cannot make its
        // first early execution possible. Check every candidate first
        // assignment against the original data slots and retain all other
        // effects. These receipts are local to the ordering proof.
        const beforeFirstAssignment = (dependency: IntrinsicProtocolRequirement): boolean => {
          if (holds(dependency)) return true
          const keys = dependency.prototypeKeys
          const names = dependency.prototypeAbsentNames
          if (dependency.intrinsic !== 'Object' || !dependency.implicitObjectPrototype || !keys || !names?.length) return false
          const prototype = intactImplicitObjectPrototypeKeysType(context, keys, dependency.location, true)
          return (
            prototype !== null &&
            names.every(
              (name) => keys.names?.includes(name) === true && intrinsicPrototypeKeyIsAbsent(context.checker, 'Object', prototype, name)
            )
          )
        }
        wildcardProvenLater = [...sites].every((site) => storePrecedesEffect(site, beforeFirstAssignment))
      }
      const prototype = requirement.implicitObjectPrototype
        ? intrinsic === 'Object' && requirement.prototypeKeys
          ? intactImplicitObjectPrototypeKeysType(
              context,
              requirement.prototypeKeys,
              requirement.location,
              wildcardProvenLater,
              objectSiteIsLater
            )
          : null
        : requirement.prototypeKeys
          ? intactIntrinsicPrototypeKeysType(
              context,
              requirement.intrinsic,
              requirement.prototypeKeys,
              requirement.location,
              wildcardProvenLater,
              objectSiteIsLater,
              prototypeStartup !== undefined
            )
          : intactIntrinsicPrototypeType(context, requirement.intrinsic, requirement.location)
      if (prototype === null && watchStore) {
        const taint = context.globalHostMutationTaint
        const owner = context.checker.resolveName('Object', requirement.location, ts.SymbolFlags.Value, false)
        const symbol = owner && context.checker.getTypeOfSymbolAtLocation(owner, requirement.location).getProperty('prototype')
        const id = symbol ? context.identities.symbolDeclarationId(symbol) : null
        if (taint.hasEntry('*') && !sites?.size) traceStore('surface wildcard has no source location')
        if (id !== null && taint.keysOf(id)?.every && !taint.objectWildcardSitesOf?.(id)?.size)
          traceStore('Object.prototype wildcard has no source location')
        for (const key of requirement.prototypeAbsentNames ?? []) {
          if (taint.surfaceKeys.names.has(key) && !taint.surfaceNamedSitesOf?.(key)?.size)
            traceStore(`surface key ${key} has no source location`)
          if (id !== null && taint.keysOf(id)?.names.has(key) && !taint.objectNamedSitesOf?.(id, key)?.size)
            traceStore(`Object.prototype key ${key} has no source location`)
        }
        traceStore('Object prototype keys unavailable')
      }
      return (
        prototype === null ||
        (requirement.prototypeAbsentPrefix === true &&
          (requirement.prototypeKeys?.prefix === undefined ||
            !intrinsicPrototypePrefixIsAbsent(context.checker, intrinsic, prototype, requirement.prototypeKeys.prefix))) ||
        (requirement.prototypeAbsentNames ?? []).some(
          (name) =>
            !requirement.prototypeKeys?.names?.includes(name) ||
            !intrinsicPrototypeKeyIsAbsent(context.checker, requirement.intrinsic, prototype, name)
        )
      )
    }
    const owner = context.checker.resolveName(requirement.intrinsic, requirement.location, ts.SymbolFlags.Value, false)
    const flow = requirement.capturedStaticMemberFlow
    if (flow && requirement.transformedCaptureMarker !== undefined && !staticCaptureStartup(requirement)) return true
    return !intrinsicStaticMemberIsIntact(
      context,
      owner,
      requirement.member,
      requirement.location,
      flow,
      undefined,
      flow ? (compute) => sealedOrder(flow, compute) : undefined
    )
  }
  const failuresOf = (requirements: readonly IntrinsicProtocolRequirement[]): readonly IntrinsicProtocolRequirement[] =>
    requirements.filter((requirement) => !holds(requirement))
  return Object.assign(failuresOf, { verifiedCount: () => verifiedCount })
}

export const failedIntrinsicProtocolRequirements = (
  context: IntrinsicContext,
  requirements: readonly IntrinsicProtocolRequirement[]
): readonly IntrinsicProtocolRequirement[] => intrinsicProtocolValidator(context)(requirements)
