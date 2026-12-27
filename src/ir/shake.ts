import type { DeclarationId, FunctionId, IrValueId, PhysicalBodyId, RegionId, SemanticResultId, StructuralTypeId } from '../identity/ids.js'
import { isRegionId } from '../identity/ids.js'
import type { BindingPlacement } from '../projection/bindings.js'
import type { ClassField, ClassLayout } from '../projection/classes.js'
import type { RepresentationDeriver } from '../representation/derive.js'
import {
  bodiesOfRecordAccessor,
  isOpenDocument,
  representationKey,
  walkRepresentation,
  type CallableAbi,
  type Representation
} from '../representation/model.js'
import { restForwards } from '../conversion/record-view.js'
import type { ConversionCensus } from '../conversion/nodes.js'
import { recipeClosureOf } from '../conversion/recipe-closure.js'
import { classAllocationDomainOf } from './class-allocation-domain.js'
import { nativeCallableFlowOf } from './callable-class-flow.js'
import { nativeFieldViewCitationsOf } from './native-field-view-facts.js'
import {
  allOperationsOf,
  type AllocateRecordOperation,
  type IrBlock,
  type IrBlockId,
  type IrBody,
  type IrNonTerminatorOperation,
  type IrOperation
} from './model.js'
import { arrayAllocationDrainsDynamicIterator, operandsOfIrOperation, resultOfIrOperation } from './queries.js'
import { verifyIrBody, type IrViolation } from './verify.js'
import { hostTemplateMemberOf } from './host-template-conversions.js'
import { jsonMayAskToJsonOf } from './json-to-json-census.js'

/**
 * Whole-program reachability over the lowered IR.
 *
 * The program a translation unit must contain is the program its entry can
 * reach, and nothing before this stage ever asks that question: the ABI table
 * is the authority on which functions the program *has* (`lower.ts`), and every
 * one of them is lowered and emitted whether or not any execution reaches it.
 * For a program that imports a library whose module body builds an object graph
 * of callables -- a namespace of wrappers, most of which the importing program
 * never names -- that is the whole library in every unit, and each wrapper drags
 * in whatever host symbol it calls. A binary that never mentions a capability
 * then fails to link without it, and on a flash-limited target the same bytes
 * are dead flash.
 *
 * This is a generic compiler pass. It knows nothing about any framework, host,
 * library or capability: it knows that a cell nothing reads is dead, that a
 * store into an object nothing can observe is dead, and that a body nothing
 * reaches is dead. Every rule below is stated over the IR alone.
 *
 * ## Where the cut is, and why
 *
 * After lowering, before emission. Two consequences, both deliberate:
 *
 * - Every body still lowers, so `IrLoweringBlocker`s are reported exactly as
 *   before. Pruning earlier -- over the semantic graph -- would additionally
 *   stop a refusal inside dead code from blocking the program, which is a real
 *   benefit and a change to what the compiler *reports*: a program would start
 *   compiling because a gap moved out of the reachable set rather than because
 *   it was closed. That is a decision for the campaign, not a side effect of a
 *   size pass.
 * - A dead body is not emitted, so it also cannot raise an emission refusal.
 *   That is the one report this pass does change, and it is the honest
 *   direction: a refusal is a claim about the program that gets emitted.
 *
 * ## What it proves before dropping anything
 *
 * The analysis is a backward slice with three conservative admissions:
 *
 * 1. A *pure* operation -- one with no observable effect of its own -- is kept
 *    only if some kept operation reads its result. Everything else is kept
 *    unconditionally unless a rule below says otherwise.
 * 2. A *store* (`set`, `delete`, `define-own-property`) is kept unless its
 *    receiver is an object THIS body allocated with a plain allocation and
 *    nothing kept can observe. A store into anything else -- a value from a
 *    parameter, a cell, a host, a proxy, a call -- is kept.
 * 3. A *binding write* is kept unless its cell is a run-once region cell that
 *    no kept operation anywhere in the program reads.
 *
 * And with these roots, each an over-approximation on purpose:
 *
 * - every region-owned body (module body, field initializer, static block):
 *   the entry calls the module bodies in order and a construction calls the
 *   initializers, neither through an operation this pass can see;
 * - every method, accessor and static member any class layout names whose key
 *   a kept operation or its structural method adapter still spells, because a
 *   member is reached by dispatch through a receiver rather than by an
 *   allocation citing it;
 * - the constructor and instance field initializers of every class something
 *   can still CONSTRUCT -- see `ConstructionDemand`, which is also what decides
 *   whether the class gets a `[[Construct]]` rendered at all;
 * - every body a record accessor names, for the same reason: an accessor-backed
 *   member is read by CALLING a body the carrier names, and the call site
 *   spells it from the shape rather than from an operation.
 *
 * A plain function body is therefore reachable through exactly one thing: a
 * kept `allocate-callable` citing it. That is the only edge this pass relies on
 * being complete, and it is: nothing else in the backend spells a
 * non-class, non-accessor body's symbol.
 *
 * ## Fail-closed
 *
 * A pruned body is re-verified with the same guards `lower.ts` sealed it under.
 * A single violation anywhere abandons the whole pass and hands back the
 * program untouched -- a half-shaken program is one where a live symbol may
 * already be gone, which is a link error at best and a wrong binary at worst.
 */

/** What one operation costs to remove: nothing, or something only a rule can decide. */
export type OperationEffect =
  /** No observable effect. Kept only when something kept reads its result. */
  | 'pure'
  /** An effect this pass cannot rule out. Always kept. */
  | 'always'
  /** A mutation observable only through its receiver. Kept when the receiver is. */
  | 'store'
  /** A write to a binding cell. Kept when the cell is read anywhere. */
  | 'cell-store'

/**
 * Whether a carrier can put user code on the path of an otherwise arithmetic
 * operation.
 *
 * `a + b` over two numbers is a machine instruction; over a boxed carrier it is
 * `ToPrimitive`, which calls `valueOf`/`toString` and can run anything. So a
 * `compute` is pure exactly when no carrier it touches is dynamic. The walk is
 * total rather than top-level-only: a carrier that merely *contains* a box is
 * rare here, and answering "no" for one would be the cheap kind of wrong.
 */
const carriesDynamic = (representation: Representation): boolean => {
  switch (representation.kind) {
    case 'dynamic':
      return true
    case 'record':
      return representation.fields.some((field) => carriesDynamic(field.value))
    case 'record-with-index':
      return (
        representation.fields.some((field) => carriesDynamic(field.value)) ||
        representation.indexes.some((index) => carriesDynamic(index.value))
      )
    case 'proxy-object':
      return true
    case 'borrowed-ref':
      return carriesDynamic(representation.referent)
    // One arm per case: a property read across several narrowed arms has no single native layout to load it from.
    case 'array-object':
      return carriesDynamic(representation.element)
    case 'dense-buffer':
      return carriesDynamic(representation.element)
    case 'native-sequence':
      return carriesDynamic(representation.element)
    case 'iterator':
      return carriesDynamic(representation.element)
    case 'async-generator':
      return carriesDynamic(representation.element) || carriesDynamic(representation.completion) || carriesDynamic(representation.resume)
    case 'promise':
      return carriesDynamic(representation.value)
    case 'keyed-collection':
      return carriesDynamic(representation.key) || (representation.value !== null && carriesDynamic(representation.value))
    case 'dictionary':
      return carriesDynamic(representation.value)
    case 'optional':
      return carriesDynamic(representation.payload)
    case 'tagged-union':
      return representation.arms.some((arm) => carriesDynamic(arm.value))
    default:
      return false
  }
}

/**
 * The effect class of one operation.
 *
 * Exhaustive over the operation union on purpose: a kind added later reaches
 * the `always` default and is kept, which is the safe direction for a pass
 * whose mistakes are silent.
 */
export const effectOf = (operation: IrNonTerminatorOperation): OperationEffect => {
  switch (operation.kind) {
    // A `gather` element drains a genuinely dynamic iterator -- see
    // `queries.ts`'s `arrayAllocationDrainsDynamicIterator` -- so an
    // allocation with one is not "a fresh object with no user code run" the
    // way an ordinary literal or a native range-copy (`spread`) is.
    case 'allocate-array-object':
      return arrayAllocationDrainsDynamicIterator(operation) ? 'always' : 'pure'
    // Allocation observes nothing and runs no user code: a fresh object, a
    // callable carrier, a record, a compiled pattern. What is done to the
    // object afterwards is separate operations, judged separately.
    case 'allocate-ordinary-object':
    case 'allocate-callable':
    case 'allocate-constructor':
    case 'allocate-proxy':
    // Reading a proxy's own internal slot runs nothing: ECMA-262 10.5's
    // `[[ProxyTarget]]`/`[[ProxyHandler]]` are slots, not properties.
    case 'proxy-part':
    case 'proxy-arm-test':
    case 'allocate-record':
    case 'allocate-template-object':
    case 'allocate-regexp':
    // Values that come from the frame, the environment, or a literal.
    case 'constant':
    case 'parameter':
    case 'receiver':
    case 'phi':
    // A cell READ has no effect of its own; what it does is make the cell live,
    // which the caller records separately.
    case 'binding-read':
    // Reading a wrapper parameter only exposes the current module record; it
    // does not initialize, mutate, or invoke it.  Keep it when its result is
    // used, exactly like an ordinary binding read.
    case 'commonjs-binding':
    // Both predicates are total functions of a stated carrier: `ToBoolean` has
    // no user-visible hook in the language (ECMA-262 7.1.2), and a nullish test
    // reads a discriminant.
    case 'test':
    // A conversion-use application is a total function of its source under the
    // conversion algebra: identity, an installed materializer, a field-wise
    // product copy, an optional wrap, an element-wise collection map, or a
    // tagged dispatch (`conversion/algebra.ts`). None of them invoke program
    // code, so a conversion whose result nothing reads is not doing anything.
    case 'convert':
    // Same reasoning as `convert` immediately above, one arm narrower: this
    // tests a proven-live subset of a tagged union's arms and applies the
    // identical conversion algebra to whichever one holds, or reads the
    // result's absent value when the source itself is absent. No arm of that
    // is program code either.
    case 'merge-live-arm-rebuild':
    case 'dead-logical-merge-value':
      return 'pure'
    case 'compute':
      if (
        operation.form === 'require-object-coercible' ||
        operation.form === 'require-iterable-present' ||
        operation.form === 'require-tagged-union-arm'
      )
        return 'always'
      return operation.operands.some((operand) => carriesDynamic(operand.representation)) || carriesDynamic(operation.result.representation)
        ? 'always'
        : 'pure'
    case 'set':
    case 'delete':
    case 'define-own-property':
    case 'spread-copy':
      return 'store'
    case 'binding-write':
      return 'cell-store'
    // A require can synchronously initialize a target and throw; replacing
    // `module.exports` mutates the record cell.  Neither is removable even
    // when its immediate result is unused.
    case 'commonjs-require':
    case 'commonjs-binding-set':
      return 'always'
    // Only the realm's namespace slot changes, and an unread namespace makes
    // that first-object identity unobservable.
    case 'module-namespace':
      return 'pure'
    // Everything else is kept: a property read may run an accessor or reach a
    // host, an iterator step runs the protocol, an element operation mutates a
    // host tree, a call runs the program, and a catch binding is the shape of
    // the clause the emitter renders rather than a value it may drop.
    default:
      return 'always'
  }
}

/** An allocation whose result is a fresh object no one else can hold yet, so a store into it is observable only through it. */
const isPlainAllocation = (operation: IrOperation): boolean =>
  operation.kind === 'allocate-record' || operation.kind === 'allocate-ordinary-object' || operation.kind === 'allocate-array-object'

/** The receiver a store mutates, or `null` for an operation that is not one. */
const storeReceiverOf = (operation: IrNonTerminatorOperation): IrValueId | null => {
  switch (operation.kind) {
    case 'set':
    case 'delete':
    case 'define-own-property':
    case 'spread-copy':
      return operation.receiver.value
    default:
      return null
  }
}

/** What one body's backward slice concluded. */
interface BodySlice {
  /** Every operation kept, by identity. */
  readonly kept: ReadonlySet<IrOperation>
  /** Cells a kept `binding-read` loads. */
  readonly readCells: ReadonlySet<DeclarationId>
  /** Functions a kept `allocate-callable` cites. */
  readonly citedFunctions: ReadonlySet<FunctionId>
  /** Every carrier a kept operation touches, for the accessor roots the caller derives from them. */
  readonly carriers: readonly Representation[]
  /** Every member name a kept operation spells as a constant key, scoped by the receiver's class. See `MemberReach`. */
  readonly spelledKeys: ReadonlySet<string>
  /** Class scopes whose FIELDS a kept operation can reach without naming one. See `fieldIsReachable`. */
  readonly fieldHazardScopes: ReadonlySet<string>
  /** Class scopes and callable carriers a kept computed `get` can select by runtime name. */
  readonly computedMemberHazards: readonly ComputedMemberHazard[]
  /** The carriers a kept `JSON.stringify` serializes -- expanded into field hazards by `jsonSerializedClassScopes`, which needs the class layouts this slice does not hold. */
  readonly jsonSerialized: readonly Representation[]
  /** What a kept operation can instantiate. See `ConstructionDemand`. */
  readonly construction: ConstructionDemand
}

/**
 * Which classes a body can bring into existence.
 *
 * A construction is the only thing that runs a constructor and the only thing
 * that runs a field initializer, so a class no execution constructs needs
 * neither -- and needs no `[[Construct]]` rendered for it either. That is a
 * large answer for a program that imports a library of classes and instantiates
 * three of them: `TextEncoderStream`'s constructor was a root purely because the
 * class existed, and its `super(...)` rooted `TransformStream`'s, and so on
 * through a stream library nothing in the program ever touches.
 *
 * Two distinct demands, because they arrive by different routes:
 *
 * - `constructors` / `classes` are what a `construct` NAMES, via the target
 *   proof normalization already authenticated. A written constructor is a
 *   `FunctionId`; a class that relies on the implicit one has no source
 *   function to name, so the proof carries the declaration instead.
 * - `evaluated` is a class object with a reachable construct entry. A
 *   definition-only allocation carries the semantic construction deferral
 *   through IR certification; it retains static state and evaluation identity
 *   without demanding a constructor body or thunk.
 *
 * `open` is the fail-open arm: a `new` whose target proof is open reaches
 * whatever the callee turns out to hold, so every constructor in the program
 * stays rooted, exactly as before this demand existed.
 */
interface ConstructionDemand {
  readonly constructors: ReadonlySet<FunctionId>
  readonly classes: ReadonlySet<DeclarationId>
  readonly evaluated: ReadonlySet<DeclarationId>
  readonly open: boolean
}

interface ComputedMemberHazard {
  readonly scope: string
  readonly target: Representation
}

/**
 * The cell a read of a generic class's bare name actually stands for.
 *
 * Such a read has no cell of its own (`classObjectReadsOf`), but a write that stores it
 * (`const Alias = Generic`) is spelled by the emitter as the first placed copy's cell
 * (`emitBindingWrite`'s `classObjectCopy`). That cell is therefore read -- it must stay
 * initialized and defined -- though no operation names it.
 */
const classObjectCopyOf = (
  placements: ReadonlyMap<DeclarationId, BindingPlacement>,
  operation: Extract<IrOperation, { readonly kind: 'binding-read' }>
): DeclarationId | undefined => {
  if (placements.has(operation.declaration)) return undefined
  const carrier = operation.result.representation
  return carrier.kind === 'constructor-family' ? carrier.members.find((member) => placements.has(member)) : undefined
}

/**
 * The backward slice of one body, given what the program already knows is
 * live.
 *
 * Monotone in `liveCells`: a cell becoming live can only add operations, never
 * remove one, which is what lets the caller re-run this as the program's own
 * fixpoint widens without ever having to undo a conclusion.
 */
/** A `MemberReach` key, `${scope}#${member}`. */
type MemberKeyOf = (scope: string, member: string) => string

/**
 * Interns `MemberReach` keys for one shake. Every slice of every body spells
 * the same few scopes and members again, and each re-slice after a cell goes
 * live spells them once more; a fresh concatenation per operation, hashed
 * into the set anew, was most of what a slice cost.
 */
const memberKeyInterner = (): MemberKeyOf => {
  const byScope = new Map<string, Map<string, string>>()
  return (scope, member) => {
    let members = byScope.get(scope)
    if (members === undefined) {
      members = new Map()
      byScope.set(scope, members)
    }
    let key = members.get(member)
    if (key === undefined) {
      key = `${scope}#${member}`
      members.set(member, key)
    }
    return key
  }
}

const sliceBody = (
  body: IrBody,
  placements: ReadonlyMap<DeclarationId, BindingPlacement>,
  liveCells: ReadonlySet<DeclarationId>,
  structuralViewScopes: ReadonlyMap<string, readonly string[]>,
  memberKey: MemberKeyOf
): BodySlice => {
  const definitions = new Map<IrValueId, IrOperation>()
  const blocks: IrBlock[] = []
  for (const blockId of body.blockOrder) {
    const block = body.blocks.get(blockId)
    if (!block) continue
    blocks.push(block)
    for (const operation of allOperationsOf(block)) {
      const result = resultOfIrOperation(operation)
      if (result) definitions.set(result.id, operation)
    }
  }

  const kept = new Set<IrOperation>()
  const keptValues = new Set<IrValueId>()
  const pending: IrOperation[] = []
  const keep = (operation: IrOperation): void => {
    if (kept.has(operation)) return
    kept.add(operation)
    pending.push(operation)
  }
  const drain = (): void => {
    for (let operation = pending.pop(); operation !== undefined; operation = pending.pop()) {
      for (const operand of operandsOfIrOperation(operation)) {
        keptValues.add(operand.value)
        const definition = definitions.get(operand.value)
        if (definition) keep(definition)
      }
    }
  }

  // A terminator is the block's control transfer; there is no such thing as a
  // dead one in a body whose CFG this pass does not touch.
  for (const block of blocks) keep(block.terminator)
  drain()

  /** Whether an operation not yet kept has become one under what is now known. */
  const activated = (operation: IrNonTerminatorOperation): boolean => {
    const result = resultOfIrOperation(operation)
    if (result && keptValues.has(result.id)) return true
    const effect = effectOf(operation)
    if (effect === 'always') return true
    if (effect === 'pure') return false
    if (effect === 'cell-store') {
      if (operation.kind !== 'binding-write') return true
      const placement = placements.get(operation.declaration)
      // A cell this projection does not place, or one that is not a run-once
      // region's, is not this pass's to reason about: a local frame slot, a
      // host-defined external, a name with no placement at all. Keep the write.
      if (!placement || placement.storage.kind !== 'region') return true
      return liveCells.has(operation.declaration)
    }
    const receiver = storeReceiverOf(operation)
    if (receiver === null) return true
    const allocation = definitions.get(receiver)
    // A receiver this body did not freshly allocate may be reachable from
    // anywhere -- a parameter, a global, a host object, a proxy whose traps run
    // program code. The mutation stays.
    if (!allocation || !isPlainAllocation(allocation)) return true
    return keptValues.has(receiver)
  }

  for (let changed = true; changed;) {
    changed = false
    for (const block of blocks) {
      for (const operation of block.operations) {
        if (kept.has(operation) || !activated(operation)) continue
        keep(operation)
        changed = true
      }
    }
    if (changed) drain()
  }

  const readCells = new Set<DeclarationId>()
  const citedFunctions = new Set<FunctionId>()
  const carriers: Representation[] = []
  const spelledKeys = new Set<string>()
  // Array.prototype.toString delegates to join. Its element conversions are
  // implicit even when the array itself is a branch of a union.
  const retainArrayCoercion = (value: Representation): void => {
    if (value.kind === 'optional') retainArrayCoercion(value.payload)
    if (value.kind === 'tagged-union') for (const arm of value.arms) retainArrayCoercion(arm.value)
    if (value.kind !== 'array-object') return
    const element = value.element
    if (element.kind !== 'class-ref' && element.kind !== 'record' && element.kind !== 'record-with-index') return
    for (const scope of receiverClassScopes(element, structuralViewScopes)) {
      spelledKeys.add(memberKey(scope, 'toString'))
      spelledKeys.add(memberKey(scope, 'valueOf'))
    }
  }
  const fieldHazardScopes = new Set<string>()
  const computedMemberHazards: ComputedMemberHazard[] = []
  const constructors = new Set<FunctionId>()
  const constructedClasses = new Set<DeclarationId>()
  const evaluatedClasses = new Set<DeclarationId>()
  let openConstruction = false
  const constants = new Map<IrValueId, string>()
  for (const operation of kept) if (operation.kind === 'constant') constants.set(operation.result.id, operation.text)
  // `JSON.stringify` read off the `JSON` handle: SerializeJSONProperty
  // (25.5.2.2 step 2) invokes `toJSON` on the value it is handed without the
  // program naming it, so the call below roots that member on its argument's
  // class the way a coercion roots `toString`.
  const jsonStringifyCallees = new Set<IrValueId>()
  const jsonSerialized: Representation[] = []
  for (const operation of kept) {
    if (operation.kind !== 'get') continue
    const receiver = operation.receiver.representation
    if (receiver.kind === 'native-handle' && receiver.protocol === 'JSON' && constants.get(operation.key.value) === 'stringify') {
      jsonStringifyCallees.add(operation.result.id)
    }
  }
  for (const operation of kept) {
    if (operation.kind === 'binding-read') {
      readCells.add(operation.declaration)
      const copy = classObjectCopyOf(placements, operation)
      if (copy !== undefined) readCells.add(copy)
    }
    if (operation.kind === 'allocate-callable') citedFunctions.add(operation.functionId)
    if (operation.kind === 'allocate-constructor' && !operation.constructionDeferred) evaluatedClasses.add(operation.declaration)
    if (operation.kind === 'construct') {
      const targets =
        operation.target.kind === 'exact'
          ? [operation.target.target]
          : operation.target.kind === 'closed-family'
            ? operation.target.targets
            : null
      if (targets !== null)
        for (const target of targets) {
          if (target.kind === 'function') constructors.add(target.functionId)
          else constructedClasses.add(target.classDeclaration)
        }
      // An open proof is a complete answer -- the callee is whatever the
      // carrier holds -- and the carrier is what says what that can be. A
      // `native-handle` holds a HOST constructor and nothing else: `new
      // Error(...)`, `new Promise(...)`, `new Map()` all land here, and none of
      // them can reach a class this program projects. They are the overwhelming
      // majority of open constructions in a Node-API server program (176 of
      // them in a minimal HTTP server), so reading the carrier here is the difference
      // between this demand answering something and answering nothing at all.
      // A `constructor-family` names its class objects exactly. Anything else
      // -- a dynamic carrier, a callable dispatch -- really can be any of them.
      else if (operation.callee.representation.kind === 'constructor-family')
        for (const member of operation.callee.representation.members) constructedClasses.add(member)
      else if (operation.callee.representation.kind !== 'native-handle') {
        if (process.env['GEA_SHAKE_DEBUG'])
          console.log(
            `[SHAKE] open construction in ${String(body.sourceOwner)}: ${representationKey(operation.callee.representation)} -> ${representationKey(operation.result.representation)}`
          )
        openConstruction = true
      }
    }
    if (operation.kind === 'own-property-keys' || operation.kind === 'spread-copy') {
      // An enumeration names no key, so every field of whatever it walks is
      // reached without being spelled. Both operands: `spread-copy`'s
      // `receiver` is the destination and its `source` is what gets read out,
      // and a destination can be read back through the same walk.
      for (const scope of receiverClassScopes(operation.receiver.representation, structuralViewScopes)) fieldHazardScopes.add(scope)
      if (operation.kind === 'spread-copy')
        for (const scope of receiverClassScopes(operation.source.representation, structuralViewScopes)) fieldHazardScopes.add(scope)
    } else if (
      operation.kind === 'get' ||
      operation.kind === 'set' ||
      operation.kind === 'delete' ||
      operation.kind === 'has-property' ||
      operation.kind === 'define-own-property'
    ) {
      const text = constants.get(operation.key.value)
      const scopes = receiverClassScopes(operation.receiver.representation, structuralViewScopes)
      // A computed key the semantic graph proved to a finite name set
      // (`GetOperation.provenKeyTexts`) names exactly those members, the same
      // fact `reflection-demand.ts` demands fields by. An HTTP framework's
      // `bodyCache[key]` for `key: keyof Body` reads a cache boxed because
      // `Body` states `json: any`; filed as an unknown key on an unknown
      // receiver, it kept every method of every class -- `HonoRequest#query`
      // and the query-string parser nothing calls among them.
      const proven =
        text === undefined && (operation.kind === 'get' || operation.kind === 'set') && operation.provenKeyTexts?.length
          ? operation.provenKeyTexts
          : undefined
      if (proven !== undefined) for (const scope of scopes) for (const key of proven) spelledKeys.add(memberKey(scope, key))
      else if (text !== undefined) for (const scope of scopes) spelledKeys.add(memberKey(scope, text))
      // A dynamic key is a hazard only where it READS. `fieldInitializerRuns`
      // asks one question -- can anything observe the value this initializer
      // would leave in the field -- and a store answers no: whatever key it
      // lands on, it overwrites rather than reads. A constructor doing
      // `allMethods.forEach((method) => { this[method] = ... })`, and
      // treating that store as a read kept the initializer of every field the
      // class declares, `fire = (event: FetchEventLike) => ...` among them.
      //
      // The field itself is untouched by this: pruning drops the initializer
      // CALL, never the struct member, so the dispatcher a dynamic store goes
      // through still has the slot to write.
      else if (operation.kind !== 'set' && operation.kind !== 'define-own-property') {
        for (const scope of scopes) fieldHazardScopes.add(scope)
        // A computed class `[[Get]]` can now select a generated prototype
        // method (emit-dynamic-properties.ts).  Keep every method in that
        // receiver's inheritance scope: the string carrier intentionally
        // erases a finite literal union, so pruning cannot recover a smaller
        // key set here without inventing a second type analysis.
        if (operation.kind === 'get') {
          for (const scope of scopes) computedMemberHazards.push({ scope, target: operation.result.representation })
        }
      }
    } else if (operation.kind === 'call' && operation.intrinsicReflection) {
      // Reflect's authenticated native call still observes the same member as
      // an ordinary property operation. Its native ABI does not make an
      // otherwise-unreferenced field initializer dead.
      const receiver = operation.arguments[0]
      const key = operation.arguments[1]
      if (operation.argumentsAreSpread || !receiver || !key) {
        fieldHazardScopes.add(anyClassScope)
      } else {
        const text = constants.get(key.value)
        const scopes = receiverClassScopes(receiver.representation, structuralViewScopes)
        if (text !== undefined) for (const scope of scopes) spelledKeys.add(memberKey(scope, text))
        else if (operation.intrinsicReflection !== 'set') {
          for (const scope of scopes) fieldHazardScopes.add(scope)
          if (operation.intrinsicReflection === 'get' && operation.result)
            for (const scope of scopes) computedMemberHazards.push({ scope, target: operation.result.representation })
        }
      }
    }
    // `Object.values(x)`, `Object.entries(x)` and `Object.assign(t, x)` read
    // every own field of `x` without spelling a key and without lowering to
    // `own-property-keys`: they are host calls. Missed here, a field only
    // ever observed through one of them had its initializer pruned, and the
    // walk read the struct's default-constructed slot (`''`, `0`) instead.
    if (operation.kind === 'call') {
      const host = hostTemplateMemberOf(operation, (value) => definitions.get(value) ?? null)
      if (host?.protocol === 'ObjectConstructor') {
        const walked =
          host.member === 'values' || host.member === 'entries' || host.member === 'getOwnPropertyDescriptors'
            ? operation.arguments.slice(0, 1)
            : host.member === 'assign'
              ? operation.arguments.slice(1)
              : []
        if (operation.argumentsAreSpread && walked.length > 0) fieldHazardScopes.add(anyClassScope)
        for (const argument of walked)
          for (const scope of receiverClassScopes(argument.representation, structuralViewScopes)) fieldHazardScopes.add(scope)
      }
    }
    // OrdinaryToPrimitive invokes `toString`/`valueOf` without an explicit
    // property operation. Root those protocol members on the carrier being
    // coerced, rather than keeping same-named methods on every class in the
    // compilation. A primitive computation is included conservatively because
    // `+` and relational comparison may perform the same coercion.
    if (operation.kind === 'convert' || operation.kind === 'compute') {
      const operands = operation.kind === 'convert' ? [operation.source] : operation.operands
      for (const operand of operands) {
        retainArrayCoercion(operand.representation)
        for (const scope of receiverClassScopes(operand.representation, structuralViewScopes)) {
          spelledKeys.add(memberKey(scope, 'toString'))
          spelledKeys.add(memberKey(scope, 'valueOf'))
        }
      }
    }
    // `String(x)`, `Number(x)`, `BigInt(x)` and `Boolean(x)` run the same OrdinaryToPrimitive
    // on their argument, and they are CALLS -- a `native-handle` callee named by
    // the host -- not the `convert`/`compute` the clause above sees. Without
    // this the method a class declares was shaken away while the printer's own
    // ToString table still asked whether the class has one, and got "no": a
    // `class Bag { toString() {...} }` whose only use was `String(bag)` printed
    // the "[object Object]" tag, silently, with nothing refused anywhere.
    // Three protocols by name rather than every native-handle call, so an
    // unrelated host construction does not retain conversion members across
    // the compilation -- the same narrowness the clause above is written for.
    if (operation.kind === 'call' && operation.callee.representation.kind === 'native-handle') {
      const protocol = operation.callee.representation.protocol
      if (
        protocol === 'StringConstructor' ||
        protocol === 'NumberConstructor' ||
        protocol === 'BigIntConstructor' ||
        protocol === 'BooleanConstructor'
      ) {
        for (const argument of operation.arguments) {
          retainArrayCoercion(argument.representation)
          for (const scope of receiverClassScopes(argument.representation, structuralViewScopes)) {
            spelledKeys.add(memberKey(scope, 'toString'))
            spelledKeys.add(memberKey(scope, 'valueOf'))
          }
        }
      }
    }
    if (operation.kind === 'call' && jsonStringifyCallees.has(operation.callee.value)) {
      const argument = operation.arguments[0]
      if (argument)
        for (const scope of receiverClassScopes(argument.representation, structuralViewScopes)) spelledKeys.add(memberKey(scope, 'toJSON'))
      if (argument) jsonSerialized.push(argument.representation)
    }
    for (const operand of operandsOfIrOperation(operation)) carriers.push(operand.representation)
    const result = resultOfIrOperation(operation)
    if (result) carriers.push(result.representation)
  }
  return {
    kept,
    readCells,
    citedFunctions,
    carriers,
    spelledKeys,
    fieldHazardScopes,
    computedMemberHazards,
    jsonSerialized,
    construction: { constructors, classes: constructedClasses, evaluated: evaluatedClasses, open: openConstruction }
  }
}

/**
 * Carriers a `[[Get]]` on which can never name a class-layout member.
 *
 * The point of the list is that a key spelled on one of these roots NOTHING:
 * `text` read off a `string`, an `array-object`, a `dictionary` or a callable
 * is a prototype member or an element, never a member some class declares. A
 * kind NOT listed here is treated as possibly-a-class and roots the key
 * globally. `constructor-family` is handled explicitly below: its member list
 * names the exact class objects a static access can reach.
 *
 * The record kinds are neither: a class instance CAN be carried by value as a
 * record (`representation/value-records.ts`), so a record receiver may well
 * name a class member -- but only of the class whose instance carrier IS that
 * record, which its `shapeId` identifies exactly. They get a shape scope
 * instead, so a spread of a plain `Record<string, string>` stops rooting every
 * field of every class in the program.
 *
 * The default is deliberately the conservative side: a kind added to the
 * representation model later roots keys globally until someone states
 * otherwise, which costs precision and never correctness.
 */
const nonClassReceiverKinds: ReadonlySet<Representation['kind']> = new Set([
  'array-buffer',
  'array-object',
  'data-view',
  'dense-buffer',
  'dictionary',
  'function',
  'function-family',
  'function-value-dispatch',
  'function-value-family',
  'iterator',
  'keyed-collection',
  'native-sequence',
  'null',
  'promise',
  'scalar',
  'string',
  'symbol',
  'typed-array',
  'undefined',
  'void'
])

/** The scope a globally-spelled key is filed under: one that could name a member of any class. */
const anyClassScope = '*'

/**
 * The scope a key spelled on a record receiver is filed under.
 *
 * Namespaced away from `DeclarationId` so a shape can never collide with a
 * declaration: the two are matched up in `inheritanceScopesOf`, which files a
 * class under the shape of its own instance carrier as well as its declaration.
 */
const shapeScope = (shapeId: string): string => `shape#${shapeId}`

/**
 * The scope of a native layout a class can extend (`gea::runtime::Error`).
 *
 * A `native-record-ref` over that layout holds the intrinsic object OR any
 * compiled class built on it: `err: Error | HTTPResponseError` is one
 * `Ref<gea::runtime::Error>` whatever `new` made it. A key spelled on it
 * therefore reaches every such class's members -- `err.getResponse()` reads
 * the field an `extends Error` class initializes -- and filing the key under
 * the carrier's own shape alone shook that initializer away, leaving the slot
 * a null callable that the dynamic read then called.
 */
const nativeLayoutScope = (native: string): string => `native#${native}`

/** The `structuralViewScopes` entry for an open `any` document: the classes some Document views. Never a shape id. */
const documentViewScope = 'document-view'

/**
 * Which classes a key spelled on this receiver can name a member of.
 *
 * `c.text('hi')` and `response.text()` spell one key and mean two members of
 * two unrelated classes, and filing the key without its receiver made either
 * one keep the other. A web framework is where that stops being academic:
 * `Response#text` is reached on the app's own reply path, and filing `text`
 * globally kept the request wrapper's `text` -- and with it its body cache, `JSON.stringify` of a
 * `BodyInit`, and a refusal in a body nothing runs.
 *
 * A `class-ref` names its class exactly, and a record names whichever class
 * that shape is the instance carrier of. A wrapper is walked through. Anything
 * else is `anyClassScope` unless `nonClassReceiverKinds` says it can name no
 * class member at all -- see that set's own doc for why the default is the
 * conservative one.
 */
const receiverClassScopes = (
  representation: Representation,
  structuralViewScopes: ReadonlyMap<string, readonly string[]>
): readonly string[] => {
  switch (representation.kind) {
    case 'class-ref':
      return [representation.declaration, shapeScope(representation.shapeId)]
    case 'constructor-family':
      return representation.members
    case 'record':
    case 'record-with-index':
      return [shapeScope(representation.shapeId), ...(structuralViewScopes.get(representation.shapeId) ?? [])]
    case 'native-record-ref':
      return [
        shapeScope(representation.shapeId),
        ...(representation.native === null ? [] : [nativeLayoutScope(representation.native)]),
        ...(structuralViewScopes.get(representation.shapeId) ?? [])
      ]
    case 'native-handle':
      // The exact host ABI cannot dispatch a same-named method on an unrelated
      // source layout. Preserve observers of classes sharing its native base.
      return representation.native === null ? [anyClassScope] : [representation.native, ...representation.bases].map(nativeLayoutScope)
    case 'dictionary':
      return isOpenDocument(representation) ? (structuralViewScopes.get(documentViewScope) ?? []) : []
    case 'borrowed-ref':
      return receiverClassScopes(representation.referent, structuralViewScopes)
    case 'optional':
      return receiverClassScopes(representation.payload, structuralViewScopes)
    case 'tagged-union':
      return representation.arms.flatMap((arm) => receiverClassScopes(arm.value, structuralViewScopes))
    default:
      return nonClassReceiverKinds.has(representation.kind) ? [] : [anyClassScope]
  }
}

/**
 * The class scopes whose fields a `JSON.stringify` of `roots` reads.
 *
 * SerializeJSONObject (ECMA-262 25.5.2.5) is an enumeration: it reads every
 * own field of a class instance without spelling one, exactly like a spread,
 * and then serializes each field's value the same way -- so a class held in a
 * field, an array element or an optional is walked too. Each class reached is
 * a field hazard, or an elided initializer would leave the writer printing a
 * default the program never stored. A field whose carrier was not published
 * could hold anything, so it answers every class. A class's `toJSON` result
 * is serialized in its place, so that carrier is walked as well, whether the
 * `toJSON` is a method, a function-valued field or a getter's result.
 *
 * In a program whose writer asks every object for `toJSON`
 * (`jsonMayAskToJsonOf`), a dynamic carrier may hold an instance of any class,
 * whose fields the writer enumerates and whose `toJSON` it calls, so it
 * answers every class; `asking` is the deriver that walk needs, or null.
 */
const jsonSerializedClassScopes = (
  roots: readonly Representation[],
  classes: ReadonlyMap<DeclarationId, ClassLayout>,
  structuralViewScopes: ReadonlyMap<string, readonly string[]>,
  asking: RepresentationDeriver | null
): readonly string[] => {
  const scopes: string[] = []
  const seenClasses = new Set<DeclarationId>()
  const seenCarriers = new Set<string>()
  const resultOf = (callable: Representation | null | undefined): Representation | null =>
    callable?.kind === 'function' || callable?.kind === 'function-value-dispatch' || callable?.kind === 'function-value-family'
      ? callable.abi.result
      : null
  // A `toJSON` whose result carrier is unknown may return an instance of any class.
  const visitResult = (result: Representation | null): void => (result === null ? void scopes.push(anyClassScope) : visit(result))
  const visit = (representation: Representation): void => {
    const key = representationKey(representation)
    if (seenCarriers.has(key)) return
    seenCarriers.add(key)
    switch (representation.kind) {
      case 'class-ref': {
        scopes.push(...receiverClassScopes(representation, structuralViewScopes))
        for (let current: DeclarationId | null = representation.declaration; current !== null && !seenClasses.has(current);) {
          seenClasses.add(current)
          const layout = classes.get(current)
          if (layout === undefined) break
          for (const field of layout.fields) {
            if (field.representation === null) scopes.push(anyClassScope)
            else visit(field.representation)
          }
          // The writer serializes what `toJSON` returns in place of the instance.
          for (const method of layout.methods) if (method.key === 'toJSON') visitResult(resultOf(method.representation))
          for (const field of layout.fields) if (field.key === 'toJSON') visitResult(resultOf(field.representation))
          for (const accessor of layout.accessors) if (accessor.key === 'toJSON') visitResult(resultOf(resultOf(accessor.representation)))
          current = layout.base
        }
        return
      }
      case 'optional':
        return visit(representation.payload)
      case 'borrowed-ref':
        return visit(representation.referent)
      case 'tagged-union':
        for (const arm of representation.arms) visit(arm.value)
        return
      case 'array-object':
        return visit(representation.element)
      case 'dictionary':
        return visit(representation.value)
      case 'record':
      case 'record-with-index':
        for (const field of representation.fields) {
          visit(field.value)
          if (field.key === 'toJSON') visitResult(resultOf(field.value))
        }
        if (representation.kind === 'record')
          for (const accessor of representation.accessors) if (accessor.key === 'toJSON') visitResult(resultOf(accessor.value))
        return
      case 'native-record-ref':
        if (asking !== null) visit(asking.layoutOf(representation.shapeId as StructuralTypeId))
        return
      case 'dynamic':
        if (asking !== null) scopes.push(anyClassScope)
        return
      default:
        return
    }
  }
  for (const root of roots) visit(root)
  return scopes
}

/**
 * Class scopes whose methods can back each record-shaped interface carrier.
 *
 * A structural view stores receiver-bound class methods in a record. Calls
 * through that record spell the INTERFACE shape, so ordinary receiver-scoped
 * liveness cannot otherwise connect `Router#match` back to `SmartRouter`'s
 * method body. Compute the connection from the same sealed class layouts and
 * record carriers the pass already receives. Optional interface fields may be
 * absent; every required data field or callable method must exist. This is a
 * conservative reachability relation only: a false positive retains a body,
 * while a missing relation would delete code the emitter is about to bind.
 */
const structuralViewScopesOf = (
  classes: ReadonlyMap<DeclarationId, ClassLayout>,
  deriver: RepresentationDeriver,
  bodies: Iterable<IrBody>
): ReadonlyMap<string, readonly string[]> => {
  const targetShapes = new Set<string>()
  const documentViewers = new Set<string>()
  for (const body of bodies) {
    // `receiverClassScopes` looks a record up through the optionals, unions
    // and borrows that hold it, so a record reached only as an arm (a
    // `parent?: { bsonOptions? } | Db` formal) is a target too: missing it
    // left that arm's reads naming no class, and the getter a view of a
    // class into it calls was pruned.
    const addShapes = (carrier: Representation): void => {
      if (carrier.kind === 'record' || carrier.kind === 'record-with-index' || carrier.kind === 'native-record-ref')
        targetShapes.add(carrier.shapeId)
      else if (carrier.kind === 'optional') addShapes(carrier.payload)
      else if (carrier.kind === 'borrowed-ref') addShapes(carrier.referent)
      else if (carrier.kind === 'tagged-union') for (const arm of carrier.arms) addShapes(arm.value)
    }
    for (const carrier of body.values.values()) addShapes(carrier)
    // A class instance converted into an open `any` document is that document
    // (`gea::dictionary::aliasOf`), so a key read through the document names
    // that class's member -- a prototype getter included.
    for (const block of body.blocks.values())
      for (const operation of block.operations) {
        if (operation.kind !== 'convert' || ![...walkRepresentation(operation.result.representation)].some(isOpenDocument)) continue
        for (const carrier of walkRepresentation(operation.source.representation))
          if (carrier.kind === 'class-ref') documentViewers.add(carrier.declaration)
      }
  }

  const inheritedKeys = (declaration: DeclarationId): { fields: ReadonlySet<string>; methods: ReadonlySet<string> } => {
    const fields = new Set<string>()
    const methods = new Set<string>()
    const seen = new Set<DeclarationId>()
    let current: DeclarationId | null = declaration
    while (current !== null && !seen.has(current)) {
      seen.add(current)
      const layout = classes.get(current)
      if (!layout) break
      for (const field of layout.fields) fields.add(field.key)
      // An accessor satisfies a plain data field on the target exactly as
      // storage does -- the view reads it by CALLING the getter
      // (`conversion/record-view.ts`'s `class-accessor` read) -- so it belongs
      // in the same set. Without it the only thing that reaches such a getter
      // is a direct `obj.member` somewhere in the program, and a class whose
      // members are read only through a structural view lost every one of
      // them: `IncomingMessage.rawHeaders` is a getter, and pruning it left
      // the view the emitter was about to build with no body to call.
      for (const accessor of layout.accessors) if (accessor.getter !== null) fields.add(accessor.key)
      for (const method of layout.methods) if (method.callable !== null) methods.add(method.key)
      current = layout.base
    }
    return { fields, methods }
  }

  const inheritedMethodAbi = (declaration: DeclarationId, key: string): CallableAbi | null => {
    const seen = new Set<DeclarationId>()
    for (
      let current: DeclarationId | null = declaration;
      current !== null && !seen.has(current);
      current = classes.get(current)?.base ?? null
    ) {
      seen.add(current)
      const method = classes.get(current)?.methods.find((candidate) => candidate.key === key && candidate.callable !== null)
      if (method === undefined) continue
      const carrier = method.representation
      return carrier !== undefined && 'abi' in carrier && carrier.abi !== null ? (carrier.abi as CallableAbi) : null
    }
    return null
  }

  const result = new Map<string, readonly string[]>()
  for (const shapeId of targetShapes) {
    const target = deriver.layoutOf(shapeId as StructuralTypeId)
    if (target.kind !== 'record' || target.accessors.length > 0) continue
    const scopes: string[] = []
    for (const [declaration, layout] of classes) {
      if (layout.instance?.kind !== 'class-ref' || layout.instance.ownership !== 'shared-refcount') continue
      const keys = inheritedKeys(declaration)
      const satisfied = target.fields.every(
        (field) =>
          !field.required ||
          keys.fields.has(field.key) ||
          // A member typed by the method's own type (`{ write: Stream['write'] }`)
          // keeps its class receiver a formal and holds the unbound method
          // (`conversion/record-view.ts`'s `method-value` read).
          //
          // A rest member binds only a method packing the same rest
          // (`conversion/record-view.ts`'s `restForwards`): `EventEmitter.emit`
          // behind a `{ emit(name, ...args) }` member.
          (keys.methods.has(field.key) &&
            'abi' in field.value &&
            (field.value.abi.receiver === null || field.value.abi.receiver.kind === 'class-ref') &&
            (field.value.abi.restFrom === null ||
              (field.value.abi.receiver === null && restForwards(field.value.abi, inheritedMethodAbi(declaration, field.key)))))
      )
      if (satisfied) scopes.push(declaration)
    }
    if (scopes.length > 0) result.set(shapeId, scopes)
  }
  if (documentViewers.size > 0) result.set(documentViewScope, [...documentViewers])
  return result
}

/**
 * The member names the LANGUAGE can invoke without the program spelling one.
 *
 * `MemberReach` below decides a method is dead when nothing the program still
 * runs names its key. That is only sound for keys a *program* has to write
 * down, and the specification reserves a few it invokes itself:
 *
 *  - `then`, which 27.2.5.4 makes the whole of what `await` and
 *    `PromiseResolve` do with a thenable.
 *  - `next`, `return` and `throw`, the iterator protocol's own methods
 *    (27.1.2), which `get-iterator`/`iterator-next`/`iterator-close` reach
 *    through a carrier rather than through a key operand.
 *
 * `toString` and `valueOf` are also language-invoked, but their receiver is
 * present on the `convert`/`compute` operation that triggers coercion, so
 * `sliceBody` roots them in that receiver's class scope. Keeping them here
 * would retain those methods on every unrelated imported class.
 *
 * A SYMBOL-keyed member is not in this set and does not need to be: its
 * layout key is `sym(<declaration>)` rather than a name, and
 * `memberIsReachable` keeps every one of those unconditionally, because a
 * well-known symbol member is reached through its protocol and never by a
 * written name.
 */
const specificationInvokedKeys: ReadonlySet<string> = new Set(['then', 'next', 'return', 'throw'])

/**
 * Which class members the program can still reach.
 *
 * A method is reached by dispatch through a receiver, so this pass used to
 * root every body a class layout names -- an over-approximation it took
 * deliberately, because it had nothing to compare a dispatch against. But a
 * dispatch still has to NAME the member, and after lowering that name is a
 * constant key operand on a `get`/`set`/`delete`/`has-property`/
 * `define-own-property`. Those names are the comparison the pass was missing.
 *
 * Grown BY the fixpoint, never precomputed over every body: a key becoming
 * live roots the member that answers it, whose own slice can name more keys.
 * That is the same fixpoint-from-below the cell liveness above already is, and
 * it terminates for the same reason -- nothing is ever removed.
 *
 * A computed read is tracked separately from an own-key enumeration. The
 * former can select a generated prototype method by runtime name; the latter
 * cannot, because class methods are non-enumerable and live on the prototype.
 * `computedMemberHazardScopes` below is the fail-closed reachability half of
 * that dynamic dispatch.
 */
type MemberReach = ReadonlySet<string>

/**
 * Whether a member with this layout key survives.
 *
 * The key comes from the class projection, where a symbol-named member is
 * spelled `sym(<declaration>)` (`semantics/model/structural-types.ts`'s
 * `symbolPropertyKeyText`). Anything that is not a plain written name is kept:
 * this pass compares against NAMES the program wrote, and a member with no
 * name to compare is one it cannot rule out.
 */
const memberIsReachable = (reach: MemberReach, scopes: readonly string[], key: string): boolean =>
  specificationInvokedKeys.has(key) ||
  key.startsWith('sym(') ||
  reach.has(`${anyClassScope}#${key}`) ||
  scopes.some((scope) => reach.has(`${scope}#${key}`))

/**
 * The classes a member key has to be rooted across together.
 *
 * A key spelled on a receiver of class `D` cannot be answered by `D` alone.
 * An INHERITED member is declared on a base, so the key has to reach upward;
 * and a virtual dispatch through a base-typed receiver runs a DERIVED
 * override, so it has to reach downward too. Those are two directed walks,
 * not an undirected component: sibling classes cannot answer one another's
 * dispatch. A value hierarchy with many siblings below one base, treated as
 * one component, made using one sibling's `toString` retain another sibling's
 * whole conversion implementation as though a runtime instance could be both.
 */
const inheritanceScopesOf = (classes: ReadonlyMap<DeclarationId, ClassLayout>): ReadonlyMap<DeclarationId, readonly string[]> => {
  const children = new Map<DeclarationId, DeclarationId[]>()
  for (const [declaration, layout] of classes) {
    if (layout.base === null) continue
    children.set(layout.base, [...(children.get(layout.base) ?? []), declaration])
  }
  const scopes = new Map<DeclarationId, readonly string[]>()
  for (const declaration of classes.keys()) {
    const related = new Set<DeclarationId>([declaration])
    let base = classes.get(declaration)?.base ?? null
    while (base !== null && !related.has(base)) {
      related.add(base)
      base = classes.get(base)?.base ?? null
    }
    const pending = [...(children.get(declaration) ?? [])]
    for (let child = pending.pop(); child !== undefined; child = pending.pop()) {
      if (related.has(child)) continue
      related.add(child)
      pending.push(...(children.get(child) ?? []))
    }
    // A class is filed under its own instance shape too, so a key spelled on a
    // by-value copy of it reaches the same layout the `class-ref` spelling does.
    const members = [...related]
    const shapes = members.flatMap((member) => {
      const instance = classes.get(member)?.instance
      return instance !== null && instance !== undefined && 'shapeId' in instance ? [shapeScope(instance.shapeId)] : []
    })
    // Filed under the native layout its chain extends, so a key spelled on
    // that native carrier reaches it (`nativeLayoutScope`).
    const natives = members.flatMap((member) => {
      const native = classes.get(member)?.nativeBase?.instance
      return native?.kind === 'native-record-ref' && native.native !== null ? [nativeLayoutScope(native.native)] : []
    })
    scopes.set(declaration, [...members, ...shapes, ...new Set(natives)])
  }
  return scopes
}

/**
 * Whether a FIELD's initializer still has to run.
 *
 * A field is harder to rule out than a method, because a method is only ever
 * reached by a key and a field is not. The struct's own field dispatcher
 * (`records.ts`'s `renderFieldDispatcher`) addresses `layout.fields` by
 * RUNTIME key, and `gea_ownFieldKeys` hands the same list to a spread or a
 * `for`-`in`, so a computed access or an enumeration reaches a field nothing
 * ever spelled. Those are the two hazards, and they are recorded per receiver
 * scope by `sliceBody` -- so an enumeration of one class does not pin the
 * fields of an unrelated one.
 *
 * The other half is EFFECTS. Eliding a method body elides a call nothing
 * makes; eliding a field initializer elides work a construction performs
 * unconditionally, so it is only sound for an initializer that does nothing
 * but produce a value. `effectFree` is that: every operation in its body is
 * `pure` -- an allocation, a constant, a read, a conversion -- with no store,
 * no call, and no cell write. Arrow-function field initializers are exactly
 * this shape: `#cached = (key) => { ... }` and `html = (c, ...) => ...`
 * allocate a closure and return it.
 *
 * What an elided initializer leaves behind is a member C++ default-constructs,
 * because the struct member itself is rendered from the class's SHAPE and not
 * from this layout (`records.ts`'s `recordLayoutOfShape`). That is the same
 * state a field declared with no initializer at all is already in today, which
 * is why it is acceptable here: nothing spells the key, and the two hazards
 * that could reach it without spelling it are what this predicate rules out.
 */
const fieldInitializerRuns = (
  field: ClassField,
  scopes: readonly string[],
  reach: MemberReach,
  hazards: ReadonlySet<string>,
  effectFree: ReadonlySet<FunctionId | RegionId>
): boolean => {
  if (field.initializer === null) return false
  if (memberIsReachable(reach, scopes, field.key)) return true
  if (hazards.has(anyClassScope) || scopes.some((scope) => hazards.has(scope))) return true
  return !effectFree.has(field.initializer)
}

/**
 * Every body a class layout names that the program can still reach.
 *
 * The constructor and the INSTANCE field initializers are the construction's
 * own work, so they are rooted exactly when something constructs this class --
 * see `ConstructionDemand` for what counts as something. They used to be
 * unconditional, on the reasoning that "a construction runs the constructor";
 * that is true and was never checked, and a class the program only declares
 * kept its whole constructor, its `super(...)` chain, and everything those
 * reach. The STATIC field initializers are not construction work at all: they
 * run at class evaluation, so they keep the older, observability-only rule.
 *
 * Methods and accessors are the members a dispatch has to name, and
 * `MemberReach` is what says whether anything does. Fields are the third case
 * and the hardest -- see `fieldInitializerRuns`.
 */
/** An accessor whose every body is already live has nothing left to root. */
const accessorLive = (
  accessor: { readonly getter?: FunctionId | null | undefined; readonly setter?: FunctionId | null | undefined },
  live: ReadonlySet<FunctionId | RegionId>
): boolean => (!accessor.getter || live.has(accessor.getter)) && (!accessor.setter || live.has(accessor.setter))

const bodiesOfClass = (
  layout: ClassLayout,
  scopes: readonly string[],
  reach: MemberReach,
  hazards: ReadonlySet<string>,
  computedMemberHazards: ReadonlyMap<string, readonly Representation[]>,
  computedMethodCanFill: (callable: FunctionId, target: Representation) => boolean,
  effectFree: ReadonlySet<FunctionId | RegionId>,
  constructed: boolean,
  live: ReadonlySet<FunctionId | RegionId>
): readonly FunctionId[] => [
  ...(constructed && layout.constructor ? [layout.constructor] : []),
  ...layout.fields.flatMap((field) =>
    constructed && field.initializer && fieldInitializerRuns(field, scopes, reach, hazards, effectFree) ? [field.initializer] : []
  ),
  ...layout.staticFields.flatMap((field) =>
    field.initializer !== null && fieldInitializerRuns(field, scopes, reach, hazards, effectFree) ? [field.initializer] : []
  ),
  ...layout.methods.flatMap((method) =>
    method.callable &&
    !live.has(method.callable) &&
    (memberIsReachable(reach, scopes, method.key) ||
      [anyClassScope, ...scopes]
        .flatMap((scope) => computedMemberHazards.get(scope) ?? [])
        .some((target) => computedMethodCanFill(method.callable!, target)))
      ? [method.callable]
      : []
  ),
  // A computed `[[Get]]` on the constructor object (`C[String(k)]`) is a
  // dispatch over every static member the class declares
  // (`emit-dynamic-properties.ts`'s `constructorFamilyComputedGetText`), so
  // the same hazard that keeps instance methods keeps the static ones -- and
  // the static accessors, whose getter that dispatch calls by name.
  ...layout.staticMethods.flatMap((method) =>
    method.callable &&
    !live.has(method.callable) &&
    (memberIsReachable(reach, scopes, method.key) ||
      [anyClassScope, ...scopes]
        .flatMap((scope) => computedMemberHazards.get(scope) ?? [])
        .some((target) => computedMethodCanFill(method.callable!, target)))
      ? [method.callable]
      : []
  ),
  ...layout.accessors.flatMap((accessor) =>
    !accessorLive(accessor, live) && memberIsReachable(reach, scopes, accessor.key)
      ? [...(accessor.getter ? [accessor.getter] : []), ...(accessor.setter ? [accessor.setter] : [])]
      : []
  ),
  ...layout.staticAccessors.flatMap((accessor) =>
    !accessorLive(accessor, live) &&
    (memberIsReachable(reach, scopes, accessor.key) ||
      [anyClassScope, ...scopes].some((scope) => (computedMemberHazards.get(scope) ?? []).length > 0))
      ? [...(accessor.getter ? [accessor.getter] : []), ...(accessor.setter ? [accessor.setter] : [])]
      : []
  )
]

/**
 * The layout with the members this pass dropped taken out of it.
 *
 * Emission renders a class's methods and accessors from its LAYOUT, not from
 * the surviving body list (`targets/cpp/translation-unit.ts`,
 * `virtual-methods.ts`, `emit-tostring.ts`), so a layout that still declares a
 * member whose body is gone is a declaration with no definition -- the one
 * failure mode this pass promises never to produce.
 *
 * So the layout is pruned against LIVENESS, not against the name set that
 * roots it. `memberIsReachable` is one of several things that make a member's
 * body live -- a bound-method reference reaches it as a cited callable, an
 * accessor is reached through its carrier by `accessorBodiesOf` -- and a
 * member kept by any of those has to stay declared. Asking `liveOwners` is
 * asking the union of all of them, which is exactly the question "does this
 * member still have a definition". A member with no callable at all is kept:
 * there is no body to have dropped.
 */
const prunedClass = (layout: ClassLayout, live: ReadonlySet<FunctionId | RegionId>, constructed: boolean): ClassLayout => {
  const bodyLives = (callable: FunctionId | null | undefined): boolean => callable === null || callable === undefined || live.has(callable)
  const field = (entry: ClassField): ClassField => (bodyLives(entry.initializer) ? entry : { ...entry, initializer: null })
  return {
    ...layout,
    // `layoutOnly` is the target's existing word for "this class is a type here,
    // not a thing anything makes" (`projection/classes.ts`), and it is what
    // `runtimeClassLayoutsOf` filters `[[Construct]]` rendering by. Saying it
    // here is not a second mechanism: dropping the constructor body while the
    // layout still named it would leave `translation-unit.ts`'s construct
    // function calling a definition this pass deleted -- the one failure mode
    // this pass promises never to produce -- and refusing that construction
    // would report a diagnostic for a class nothing constructs. Both halves of
    // the answer have to be the same fact, stated once.
    ...(constructed ? {} : { layoutOnly: true as const }),
    fields: layout.fields.map(field),
    staticFields: layout.staticFields.map(field),
    methods: layout.methods.filter((method) => bodyLives(method.callable)),
    accessors: layout.accessors.filter((accessor) => bodyLives(accessor.getter) && bodyLives(accessor.setter)),
    staticMethods: layout.staticMethods.filter((method) => bodyLives(method.callable)),
    staticAccessors: layout.staticAccessors.filter((accessor) => bodyLives(accessor.getter) && bodyLives(accessor.setter))
  }
}

/**
 * Every body an accessor-backed member of one carrier names.
 *
 * A `record` carries its accessors inline; a `native-record-ref` names a shape
 * whose carrier the deriver resolves -- the same two answers `records.ts` asks
 * for at the call site, asked here through the same deriver so the two cannot
 * disagree about what a shape's members are.
 */
const accessorBodiesOf = (representation: Representation, deriver: RepresentationDeriver): readonly FunctionId[] => {
  const resolved =
    representation.kind === 'native-record-ref' ? deriver.layoutOf(representation.shapeId as StructuralTypeId) : representation
  if (resolved.kind !== 'record') return []
  return resolved.accessors.flatMap(bodiesOfRecordAccessor)
}

/** Rebuild one body from the operations its slice kept. Blocks and terminators are untouched; only the sequences shrink. */
const prunedBody = (body: IrBody, slice: BodySlice): IrBody => {
  const blocks = new Map<IrBlockId, IrBlock>()
  const values = new Map<IrValueId, Representation>()
  for (const blockId of body.blockOrder) {
    const block = body.blocks.get(blockId)
    if (!block) continue
    const operations = block.operations.filter((operation) => slice.kept.has(operation))
    blocks.set(blockId, { id: block.id, operations, terminator: block.terminator })
    for (const operation of [...operations, block.terminator]) {
      const result = resultOfIrOperation(operation)
      // The index is derived from the definitions that survive: an entry for a
      // value nothing defines any more is exactly what `valuesIndexGuard`
      // refuses, and rightly.
      if (result) values.set(result.id, result.representation)
    }
  }
  return { ...body, blocks, values }
}

export interface IrShakeInput {
  readonly bodies: ReadonlyMap<PhysicalBodyId, IrBody>
  readonly placements: ReadonlyMap<DeclarationId, BindingPlacement>
  readonly classes: ReadonlyMap<DeclarationId, ClassLayout>
  /** Private class identities with no source publication or construction after proven control. */
  readonly unobservedClasses?: ReadonlySet<DeclarationId>
  /** The deriver the plan was built with, for the accessor list behind a shape reference. */
  readonly deriver: RepresentationDeriver
  /** Whether one method body can fill the callable carrier published by a computed class read. */
  readonly computedMethodCanFill: (callable: FunctionId, target: Representation) => boolean
  /** Admitted receiver transports used by the exact allocation census. Missing authority publishes no exclusion. */
  readonly conversions?: Pick<ConversionCensus, 'nodeById'>
  /** Source allocation identities named by a sealed ordinary field read. */
  readonly trackedRecordAllocations?: ReadonlySet<SemanticResultId>
  /** The plan's carriers, which `jsonMayAskToJsonOf` reads beside the operations. */
  readonly representations?: Iterable<Representation>
}

export type RetiredRecordAllocations = ReadonlyMap<SemanticResultId, readonly AllocateRecordOperation[]>

export interface IrShakeResult {
  readonly bodies: ReadonlyMap<PhysicalBodyId, IrBody>
  /**
   * The class layouts with unreachable members removed, which is what emission
   * must render from -- see `prunedClass`. The input layouts, untouched,
   * whenever the pass declines.
   */
  readonly classes: ReadonlyMap<DeclarationId, ClassLayout>
  /** Run-once region cells no surviving operation names, so the unit need not define them. */
  readonly unreferencedCells: ReadonlySet<DeclarationId>
  /**
   * Whether the JSON writer asks every object for `toJSON`
   * (`jsonMayAskToJsonOf`). Retention was decided with this answer, so the
   * unit selects its writer from it rather than asking again.
   */
  readonly jsonAsksToJson: boolean
  readonly droppedBodies: number
  readonly droppedOperations: number
  /** Exact native variants removed by this verified shake, with no live variant of the source allocation. */
  readonly retiredRecordAllocations?: RetiredRecordAllocations
  /**
   * Why the pass declined to shake anything, or `null` when it ran.
   *
   * A guard firing here means this pass produced a body the IR's own
   * verification refuses, which is a defect in the pass -- so the answer is the
   * unshaken program plus the reason, never a partially shaken one.
   */
  readonly refused: string | null
}

export const shakeProgram = (input: IrShakeInput): IrShakeResult => {
  const structuralViewScopes = structuralViewScopesOf(input.classes, input.deriver, input.bodies.values())
  const bodiesByOwner = new Map<FunctionId | RegionId, IrBody[]>()
  const writersOfCell = new Map<DeclarationId, Set<FunctionId | RegionId>>()
  for (const body of input.bodies.values()) {
    const existing = bodiesByOwner.get(body.sourceOwner)
    if (existing) existing.push(body)
    else bodiesByOwner.set(body.sourceOwner, [body])
    for (const blockId of body.blockOrder) {
      const block = body.blocks.get(blockId)
      if (!block) continue
      for (const operation of block.operations) {
        if (operation.kind !== 'binding-write') continue
        const writers = writersOfCell.get(operation.declaration)
        if (writers) writers.add(body.sourceOwner)
        else writersOfCell.set(operation.declaration, new Set([body.sourceOwner]))
      }
    }
  }

  const liveOwners = new Set<FunctionId | RegionId>()
  const queue: (FunctionId | RegionId)[] = []
  const reach = (owner: FunctionId | RegionId): void => {
    if (liveOwners.has(owner)) return
    liveOwners.add(owner)
    queue.push(owner)
  }

  // A region runs because something structural runs it -- the entry calls each
  // module body in the frontend's order, a construction calls each field
  // initializer -- and neither is an operation in any body. So every region is
  // a root, and only functions are subject to reachability.
  for (const body of input.bodies.values()) if (isRegionId(body.sourceOwner)) reach(body.sourceOwner)
  // The member names the program still spells, grown by the walk below. A
  // class member is rooted the moment its key enters this set, and never
  // before -- see `MemberReach`.
  const liveKeys = new Set<string>()
  // A construction runs a class's constructor and its field initializers
  // whatever else the program does, so those are roots on the same footing as
  // a region. The MEMBERS are not, and `rootReachableMembers` is what admits
  // them as their keys become live.
  const scopesOfClass = inheritanceScopesOf(input.classes)
  // The scopes whose fields something reaches without naming them, grown by the
  // walk below exactly as `liveKeys` is -- and read off KEPT operations for the
  // same reason: an enumeration inside a body this pass goes on to drop is not
  // a fact about the program that runs.
  const fieldHazards = new Set<string>()
  const computedMemberHazards = new Map<string, Representation[]>()
  // Which bodies do nothing but produce a value. Computed once over every body
  // rather than per lookup: it is a property of the body alone, not of what is
  // live, so it cannot change as the fixpoint widens.
  const effectFree = new Set<FunctionId | RegionId>()
  for (const [owner, bodies] of bodiesByOwner) {
    const pure = bodies.every((body) =>
      body.blockOrder.every((blockId) => (body.blocks.get(blockId)?.operations ?? []).every((operation) => effectOf(operation) === 'pure'))
    )
    if (pure) effectFree.add(owner)
  }
  // Which classes something can construct, grown by the walk below exactly as
  // `liveKeys` is. `constructorOwners` inverts the layouts once so a target
  // proof naming a written constructor's `FunctionId` lands on the class that
  // owns it.
  const constructorOwners = new Map<FunctionId, DeclarationId>()
  for (const [declaration, layout] of input.classes) if (layout.constructor !== null) constructorOwners.set(layout.constructor, declaration)
  const constructible = new Set<DeclarationId>()
  let anyConstruction = false
  // `super(...)` runs the base's initialization, and so does the implicit
  // constructor of a class that writes none, so constructing a class demands
  // its whole base chain. Downward is NOT implied: a base being constructed
  // says nothing about its subclasses.
  const demandConstruction = (declaration: DeclarationId): boolean => {
    let fresh = false
    for (let current: DeclarationId | null = declaration; current !== null && !constructible.has(current);) {
      constructible.add(current)
      fresh = true
      current = input.classes.get(current)?.base ?? null
    }
    return fresh
  }
  const admitConstruction = (demand: ConstructionDemand): boolean => {
    let fresh = false
    if (demand.open && !anyConstruction) {
      anyConstruction = true
      fresh = true
    }
    for (const constructorId of demand.constructors) {
      const owner = constructorOwners.get(constructorId)
      // A constructable target that owns no class layout is an ordinary
      // function used with `new`, which this demand has no say over: its body
      // is reached as a callee like any other.
      if (owner !== undefined && demandConstruction(owner)) fresh = true
    }
    for (const declaration of [...demand.classes, ...demand.evaluated]) if (demandConstruction(declaration)) fresh = true
    return fresh
  }
  const isConstructible = (declaration: DeclarationId): boolean =>
    !input.unobservedClasses?.has(declaration) && (anyConstruction || constructible.has(declaration))
  const rootReachableMembers = (): void => {
    for (const [declaration, layout] of input.classes) {
      if (input.unobservedClasses?.has(declaration)) continue
      const scopes = scopesOfClass.get(declaration) ?? [declaration]
      for (const owner of bodiesOfClass(
        layout,
        scopes,
        liveKeys,
        fieldHazards,
        computedMemberHazards,
        input.computedMethodCanFill,
        effectFree,
        isConstructible(declaration),
        liveOwners
      ))
        reach(owner)
    }
  }
  rootReachableMembers()

  const liveCells = new Set<DeclarationId>()
  const slices = new Map<PhysicalBodyId, BodySlice>()

  // A writer is queued once per cell it writes, so one pass can pop the same
  // owner several times with no new cell between. `sliceBody` reads nothing
  // that moves but `liveCells`, which only grows, so an owner last sliced at
  // this many live cells has the same answer and every set it feeds already
  // holds it.
  const slicedAtCells = new Map<FunctionId | RegionId, number>()
  const memberKey = memberKeyInterner()
  // A class-to-record view reads each bound method when it builds the
  // adapter, even an optional method the consumer never calls. Its name is
  // spelled by the conversion recipe alone. Follow only kept citations and
  // use the same receiver scope as a direct read, including derived overrides.
  const citedConversions = new Set<string>()
  const admitViewMethods = (operations: ReadonlySet<IrOperation>): void => {
    const conversions = input.conversions
    if (!conversions) return
    for (const operation of operations) {
      for (const id of nativeFieldViewCitationsOf(operation)) {
        if (citedConversions.has(id)) continue
        const node = conversions.nodeById(id)
        if (!node) continue
        for (const child of recipeClosureOf([node], conversions.nodeById).values()) {
          if (citedConversions.has(child.id)) continue
          citedConversions.add(child.id)
          if (!('materializer' in child.capability)) continue
          const view = child.capability.materializer.recordView
          if (view) for (const method of view.methods) liveKeys.add(memberKey(method.declaration, method.key))
        }
      }
    }
  }
  const asksToJson = jsonMayAskToJsonOf({
    bodies: input.bodies.values(),
    classes: input.classes.values(),
    dynamicFallback: input.deriver.dynamicFallback === true,
    ...(input.representations ? { representations: input.representations } : {})
  })
  for (let owner = queue.pop(); owner !== undefined; owner = queue.pop()) {
    if (slicedAtCells.get(owner) === liveCells.size) continue
    slicedAtCells.set(owner, liveCells.size)
    const freshCells: DeclarationId[] = []
    let freshKeys = false
    for (const body of bodiesByOwner.get(owner) ?? []) {
      const slice = sliceBody(body, input.placements, liveCells, structuralViewScopes, memberKey)
      slices.set(body.owner, slice)
      for (const cell of slice.readCells) {
        if (liveCells.has(cell)) continue
        liveCells.add(cell)
        freshCells.push(cell)
      }
      const priorKeys = liveKeys.size
      for (const key of slice.spelledKeys) liveKeys.add(key)
      admitViewMethods(slice.kept)
      if (liveKeys.size !== priorKeys) freshKeys = true
      const json = jsonSerializedClassScopes(slice.jsonSerialized, input.classes, structuralViewScopes, asksToJson ? input.deriver : null)
      for (const scope of [...slice.fieldHazardScopes, ...json]) {
        if (fieldHazards.has(scope)) continue
        fieldHazards.add(scope)
        freshKeys = true
      }
      // SerializeJSONProperty asks every object it reaches for `toJSON`, not
      // only the root `sliceBody` spells it on, so a class held in an array or
      // a field keeps the method its writer is about to call.
      for (const scope of asksToJson ? json : []) {
        const key = memberKey(scope, 'toJSON')
        if (liveKeys.has(key)) continue
        liveKeys.add(key)
        freshKeys = true
      }
      for (const hazard of slice.computedMemberHazards) {
        const targets = computedMemberHazards.get(hazard.scope) ?? []
        if (targets.some((target) => representationKey(target) === representationKey(hazard.target))) continue
        computedMemberHazards.set(hazard.scope, [...targets, hazard.target])
        freshKeys = true
      }
      if (admitConstruction(slice.construction)) freshKeys = true
      for (const cited of slice.citedFunctions) {
        reach(cited)
      }
      for (const carrier of slice.carriers) for (const accessor of accessorBodiesOf(carrier, input.deriver)) reach(accessor)
    }
    // A cell that has just become live turns every kept write to it live too,
    // so each body that writes one is sliced again. Each cell crosses this line
    // once, so the re-slicing is bounded by the number of writes in the program.
    for (const cell of freshCells) for (const writer of writersOfCell.get(cell) ?? []) if (liveOwners.has(writer)) queue.push(writer)
    // And a member name that has just become live turns the member that
    // answers it live -- as does a class that has just become constructible,
    // which is why `admitConstruction` reports into the same flag. Bounded the
    // same way: a key, and a class, crosses this line once.
    if (freshKeys) rootReachableMembers()
  }

  // A body already sliced before a later slice made another cell live has a
  // stale answer: `sliceBody` reads `liveCells` to decide whether a write to a
  // cell survives. The loop above re-queues a writer when its cell becomes
  // live, so every such body is sliced again -- but only if it was already a
  // live owner at that moment. A body that became live afterwards is sliced
  // once, with the final cell set, so it needs nothing. The keys are not
  // subject to this at all: `spelledKeys` is read off the kept set, and
  // keeping more can only add keys, never remove one.
  const shaken = new Map<PhysicalBodyId, IrBody>()
  const violations: IrViolation[] = []
  const retired = new Map<SemanticResultId, AllocateRecordOperation[]>()
  const retainedOrNonRecord = new Set<SemanticResultId>()
  const recordAllocationRetirements = (body: IrBody, slice?: BodySlice): void => {
    if (!input.trackedRecordAllocations?.size) return
    for (const block of body.blocks.values())
      for (const operation of block.operations) {
        if (
          (operation.kind !== 'allocate-record' && operation.kind !== 'allocate-ordinary-object') ||
          !input.trackedRecordAllocations.has(operation.lineage)
        )
          continue
        if (operation.kind !== 'allocate-record' || slice?.kept.has(operation)) {
          retainedOrNonRecord.add(operation.lineage)
          continue
        }
        let variants = retired.get(operation.lineage)
        if (variants === undefined) retired.set(operation.lineage, (variants = []))
        variants.push(operation)
      }
  }
  let droppedBodies = 0
  let droppedOperations = 0
  for (const [id, body] of input.bodies) {
    if (!liveOwners.has(body.sourceOwner)) {
      recordAllocationRetirements(body)
      droppedBodies += 1
      for (const blockId of body.blockOrder) droppedOperations += body.blocks.get(blockId)?.operations.length ?? 0
      continue
    }
    const slice = slices.get(id)
    // A live owner always has a slice: `reach` is the only thing that makes an
    // owner live, and the loop above slices every body of every owner it makes
    // live before it can finish. An absent one means this pass lost a body it
    // is about to prune around, so the whole shake is abandoned rather than
    // guessed at -- keeping this body whole would leave it citing callables the
    // rest of the pass has already decided to drop.
    if (!slice) {
      return {
        bodies: input.bodies,
        classes: input.classes,
        unreferencedCells: new Set(),
        jsonAsksToJson: asksToJson,
        droppedBodies: 0,
        droppedOperations: 0,
        refused: `body ${id} belongs to a reachable owner but was never sliced`
      }
    }
    recordAllocationRetirements(body, slice)
    const pruned = prunedBody(body, slice)
    for (const blockId of body.blockOrder) {
      const before = body.blocks.get(blockId)?.operations.length ?? 0
      droppedOperations += before - (pruned.blocks.get(blockId)?.operations.length ?? before)
    }
    violations.push(...verifyIrBody(pruned))
    shaken.set(id, pruned)
  }

  if (violations.length > 0) {
    const first = violations[0]
    return {
      bodies: input.bodies,
      classes: input.classes,
      unreferencedCells: new Set(),
      jsonAsksToJson: asksToJson,
      droppedBodies: 0,
      droppedOperations: 0,
      refused: `shaken IR failed verification (${violations.length} violation(s)); first: ${first ? `${first.guard}: ${first.message}` : 'unknown'}`
    }
  }

  // A region cell the shaken program never names needs no file-scope variable.
  // Decided from the SURVIVING operations rather than from `liveCells`, so a
  // cell a kept write still targets keeps its storage whatever the liveness
  // fixpoint concluded about reads.
  const named = new Set<DeclarationId>()
  for (const body of shaken.values()) {
    for (const blockId of body.blockOrder) {
      const block = body.blocks.get(blockId)
      if (!block) continue
      for (const operation of allOperationsOf(block)) {
        if (operation.kind === 'binding-read' || operation.kind === 'binding-write') named.add(operation.declaration)
        if (operation.kind === 'binding-read') {
          const copy = classObjectCopyOf(input.placements, operation)
          if (copy !== undefined) named.add(copy)
        }
      }
    }
  }
  const unreferencedCells = new Set<DeclarationId>()
  for (const [declaration, placement] of input.placements) {
    if (placement.storage.kind !== 'region' || named.has(declaration)) continue
    unreferencedCells.add(declaration)
  }

  const prunedClasses = new Map<DeclarationId, ClassLayout>()
  const allocationDomain = input.conversions
    ? classAllocationDomainOf(
        [...shaken.values()],
        input.classes,
        input.placements,
        input.deriver,
        nativeCallableFlowOf([...shaken.values()], input.placements, input.classes, input.conversions, undefined, input.deriver)
      )
    : null
  // Which classes survived as constructible, and how many did not. The answer
  // is one line per class and the question is only asked while sizing a binary,
  // so it is env-gated rather than carried in the result.
  if (process.env['GEA_SHAKE_DEBUG'])
    console.log(`[SHAKE] construction open=${anyConstruction} constructible=${constructible.size}/${input.classes.size}`)
  for (const [declaration, layout] of input.classes) {
    if (process.env['GEA_SHAKE_DEBUG'] && !isConstructible(declaration)) console.log(`[SHAKE] not constructed: ${declaration}`)
    const { allocationAbsent, ...unclassified } = prunedClass(layout, liveOwners, isConstructible(declaration))
    prunedClasses.set(declaration, {
      ...unclassified,
      ...(input.unobservedClasses?.has(declaration) || (allocationDomain !== null && !allocationDomain.has(declaration))
        ? { allocationAbsent: true as const }
        : {})
    })
  }
  for (const lineage of retainedOrNonRecord) retired.delete(lineage)
  return {
    bodies: shaken,
    classes: prunedClasses,
    unreferencedCells,
    jsonAsksToJson: asksToJson,
    droppedBodies,
    droppedOperations,
    ...(retired.size > 0 && { retiredRecordAllocations: retired }),
    refused: null
  }
}
