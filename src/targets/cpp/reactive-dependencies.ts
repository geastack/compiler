import { isRegionId, type DeclarationId, type FunctionId, type IrValueId, type RegionId } from '../../identity/ids.js'
import type { ClassLayout } from '../../projection/classes.js'
import type { BindingPlacement } from '../../projection/bindings.js'
import { allOperationsOf, type AllocateCallableOperation, type IrBody, type IrOperand, type IrOperation } from '../../ir/model.js'
import { classMemberOf } from '../../projection/fields.js'
import { operandsOfIrOperation } from '../../ir/queries.js'
import { representationKey, type Representation } from '../../representation/model.js'
import { fieldDeclaringStructOf, structNameOfReceiver } from './class-layout.js'
import type { ReactiveCellPlan } from './host/host-members.js'

/**
 * Which reactive fields one body READS, and through which receiver.
 *
 * A JSX slot whose value is computed -- `class={done ? 'a' : 'b'}` -- reaches
 * the emitter as a call of a thunk (`plugins/gea/reactive-slots.ts`), and the
 * caller has to subscribe that thunk to every field the expression depends on.
 * The caller cannot see inside the callee's body, and the two are emitted
 * independently and in no guaranteed order, so the answer is computed here,
 * once, over the whole IR before any body is rendered.
 *
 * `source` is what the caller needs in order to NAME the owning object, and
 * there are exactly two shapes a slot expression uses:
 *
 *   - `binding` -- a module-scope store (`todo.done1`). Its cell is a global
 *     with a stable C++ name, reachable from any body, which is what makes
 *     subscribing from the caller possible at all.
 *   - `receiver` -- the component's own field (`this.count`). The thunk's
 *     receiver and the enclosing template's receiver are the same object, so
 *     the caller subscribes through its own.
 *
 * Two more shapes reach a component's own slots, because a function component
 * is handed its state through a PROPS RECORD rather than reading it from a
 * module-scope store:
 *
 *   - `path` -- an object reached from a binding through record fields:
 *     `<Files store={recorder}/>` and, inside `Files`, `{props.store.listed}`.
 *     The props record is built once per invocation and never written, so
 *     `props.store` names the same object for as long as the nodes this
 *     invocation built exist, and the frame that builds them can spell it.
 *     Only RECORD steps are followed: a step through a class field could be
 *     reassigned while the subscription still held the old owner.
 *   - `parameter` -- the same, rooted at one of the body's own parameters
 *     (`note(store)` reading `store.listed`). No frame can subscribe through
 *     it as it stands; it exists to be re-pointed through the ARGUMENT a
 *     caller passed (`note(props.store)`), exactly as a `receiver` source is
 *     re-pointed through the receiver a caller passed.
 *
 * Any other receiver -- a local, a field of a class field -- is NOT recorded.
 * The caller has no expression for such an object, and inventing one would
 * subscribe the wrong instance; the slot keeps its once-only behaviour and is
 * a stated gap rather than a binding to the wrong owner.
 *
 * TRANSITIVE through a call whose callee this IR closed (`CallOperation.
 * closedCallee`), and it has to be. A GETTER is spelled exactly like a field --
 * `{view.pageLabel}` beside `{view.titleLabel}` -- but lowers to a
 * call, so a body-only reading found no dependency, `emit-jsx.ts` fell through
 * to the once-only `leafText`, and the slot froze at whatever it read on the
 * first render: a page counter read "1 / 1" for a fourteen-hundred page
 * document, for the life of the program.
 *
 * What made the old reading "honest" was NAMEABILITY, not locality, and that is
 * preserved: a callee dependency on a module-scope store is kept as it stands
 * (a global cell is reachable from any frame), while one on the callee's own
 * `this` is re-pointed through the receiver THIS call passes -- and dropped
 * when that receiver is not a shape the caller can name, which is the same test
 * the direct pass applies to its own reads. So the widening still never
 * subscribes to the wrong object; it only stops missing the right one.
 *
 * Over-subscribing is the failure this trades INTO, and for a VALUE slot it is
 * benign: a slot that re-renders when a field its callee read changes without
 * changing the slot's value re-renders to the same text, and every apply there
 * is idempotent. For a NODE slot it is not -- re-running takes the subtree
 * down and builds it again, which repaints -- so that census is narrowed; see
 * `ReactiveDependencyCensus` below.
 */
export interface ReactiveDependency {
  /** The struct that DECLARES the field, which is what a member pointer must name. */
  readonly struct: string
  readonly key: string
  /**
   * `true` when the subscription goes through the field's COMPANION revision
   * cell rather than the field itself -- an array field, whose own carrier
   * cannot be a cell. See `records.ts`'s `cppReactiveRevisionFieldName`.
   */
  readonly revision: boolean
  readonly source: ReactiveDependencySource
}

/** One record field on the way from a binding to the object that owns a cell. */
export interface ReactiveOwnerStep {
  /** The record struct the field is read from. */
  readonly struct: string
  readonly key: string
  /** `true` when the record is held by shared pointer (`->`), `false` when by value (`.`). */
  readonly arrow: boolean
}

export type ReactiveDependencySource =
  | { readonly kind: 'receiver' }
  | { readonly kind: 'binding'; readonly declaration: DeclarationId }
  | { readonly kind: 'path'; readonly declaration: DeclarationId; readonly steps: readonly ReactiveOwnerStep[] }
  | { readonly kind: 'parameter'; readonly ordinal: number; readonly steps: readonly ReactiveOwnerStep[] }

const stepsToken = (steps: readonly ReactiveOwnerStep[]): string => steps.map((step) => `${step.struct}.${step.key}`).join('/')

const sourceToken = (source: ReactiveDependencySource): string => {
  switch (source.kind) {
    case 'receiver':
      return 'receiver'
    case 'binding':
      return `binding|${source.declaration}`
    case 'path':
      return `path|${source.declaration}|${stepsToken(source.steps)}`
    case 'parameter':
      return `parameter|${source.ordinal}|${stepsToken(source.steps)}`
  }
}

/**
 * What the census reads out of one body: its operations by result, and which
 * of its cells are a parameter it was handed.
 *
 * A parameter's cell is seeded by one `binding-write` of the `parameter`
 * operation itself (`emit-bindings.ts`'s `collectFormalCells` reads the same
 * shape). Where nothing else in the program writes that cell, a read of it IS
 * the argument the caller passed, so a dependency through it can be re-pointed
 * through that argument. A cell written again is a different value from the
 * argument, and stays an ordinary binding.
 */
interface BodyReading {
  readonly byResult: ReadonlyMap<IrValueId, IrOperation>
  readonly parameterCells: ReadonlyMap<DeclarationId, number>
}

const writeCountsOf = (bodies: readonly IrBody[]): ReadonlyMap<DeclarationId, number> => {
  const counts = new Map<DeclarationId, number>()
  for (const body of bodies) {
    for (const block of body.blocks.values()) {
      for (const operation of block.operations) {
        if (operation.kind === 'binding-write') counts.set(operation.declaration, (counts.get(operation.declaration) ?? 0) + 1)
      }
    }
  }
  return counts
}

const readingOf = (body: IrBody, writeCounts: ReadonlyMap<DeclarationId, number>): BodyReading => {
  const byResult = operationsByResult(body)
  const parameterCells = new Map<DeclarationId, number>()
  for (const block of body.blocks.values()) {
    for (const operation of block.operations) {
      if (operation.kind !== 'binding-write' || writeCounts.get(operation.declaration) !== 1) continue
      const seed = byResult.get(operation.value.value)
      if (seed?.kind === 'parameter') parameterCells.set(operation.declaration, seed.ordinal)
    }
  }
  return { byResult, parameterCells }
}

/**
 * The owner of the object `value` holds, as a source a caller can re-point or a
 * frame can name, or `null` when it is none of the recorded shapes.
 *
 * A record step is followed only when the field is a plain member: a celled
 * record field is a `Signal`, not the object, and naming it as an owner would
 * hand `subscribeSignal` the wrong type.
 */
const ownerSourceOf = (
  value: IrValueId,
  reading: BodyReading,
  reactive: ReactiveCellPlan,
  seen: Set<IrValueId> = new Set()
): ReactiveDependencySource | null => {
  if (seen.has(value)) return null
  seen.add(value)
  const byResult = reading.byResult
  const operation = byResult.get(value)
  if (!operation) return null
  switch (operation.kind) {
    case 'receiver':
      return { kind: 'receiver' }
    case 'binding-read': {
      const ordinal = reading.parameterCells.get(operation.declaration)
      return ordinal === undefined ? { kind: 'binding', declaration: operation.declaration } : { kind: 'parameter', ordinal, steps: [] }
    }
    case 'parameter':
      return { kind: 'parameter', ordinal: operation.ordinal, steps: [] }
    case 'convert':
      return ownerSourceOf(operation.source.value, reading, reactive, seen)
    case 'get': {
      const holder = operation.receiver.representation
      if (holder.kind !== 'record' && holder.kind !== 'native-record-ref') return null
      const struct = structNameOfReceiver(holder)
      const keyOperation = byResult.get(operation.key.value)
      if (struct === null || !keyOperation || keyOperation.kind !== 'constant') return null
      const key = keyOperation.text
      if (reactive.celled.get(struct)?.has(key) === true) return null
      const base = ownerSourceOf(operation.receiver.value, reading, reactive, seen)
      if (base === null || base.kind === 'receiver') return null
      const step: ReactiveOwnerStep = { struct, key, arrow: holder.ownership === 'shared-refcount' }
      if (base.kind === 'binding') return { kind: 'path', declaration: base.declaration, steps: [step] }
      return { ...base, steps: [...base.steps, step] }
    }
    default:
      return null
  }
}

/** `source` with `steps` appended after whatever path it already names. */
const extendedBy = (source: ReactiveDependencySource, steps: readonly ReactiveOwnerStep[]): ReactiveDependencySource | null => {
  if (steps.length === 0) return source
  switch (source.kind) {
    case 'receiver':
      return null
    case 'binding':
      return { kind: 'path', declaration: source.declaration, steps }
    case 'path':
    case 'parameter':
      return { ...source, steps: [...source.steps, ...steps] }
  }
}

const operationsByResult = (body: IrBody): ReadonlyMap<IrValueId, IrOperation> => {
  const byResult = new Map<IrValueId, IrOperation>()
  for (const block of body.blocks.values()) {
    for (const operation of block.operations) {
      const result = 'result' in operation ? operation.result : null
      if (result) byResult.set(result.id, operation)
    }
  }
  return byResult
}

/**
 * Every value in this body that can reach a BRANCH condition.
 *
 * The backward slice a node child's dependency narrowing is cut along. A read
 * that reaches a branch selects which subtree the body produces; a read that
 * only flows into a value the body hands onward does not, and -- when the body
 * is a component whose own JSX binds that value -- the caller re-running is
 * the one thing that cannot be justified by it. Conservative in the safe
 * direction: a `get`'s receiver is walked too, and an argument of a call whose
 * result reaches a branch counts as reaching it.
 */
const branchInfluencedValues = (body: IrBody): ReadonlySet<IrValueId> => {
  const byResult = operationsByResult(body)
  const reached = new Set<IrValueId>()
  const pending: IrValueId[] = []
  const visit = (operand: IrOperand): void => {
    if (reached.has(operand.value)) return
    reached.add(operand.value)
    pending.push(operand.value)
  }
  for (const block of body.blocks.values()) {
    const terminator = block.terminator
    if (terminator.kind === 'branch') visit(terminator.condition)
    else if (terminator.kind === 'switch') {
      visit(terminator.discriminant)
      for (const branch of terminator.cases) visit(branch.test)
    }
  }
  while (pending.length > 0) {
    const value = pending.pop()!
    const operation = byResult.get(value)
    if (!operation) continue
    for (const operand of operandsOfIrOperation(operation)) visit(operand)
  }
  return reached
}

/**
 * One dependency as this body states it, plus whether the read that found it
 * selects control flow here (`branchInfluencedValues`).
 */
interface FoundDependency {
  readonly dependency: ReactiveDependency
  readonly structural: boolean
}

const dependenciesOfBody = (
  body: IrBody,
  reading: BodyReading,
  classes: ReadonlyMap<DeclarationId, ClassLayout>,
  reactive: ReactiveCellPlan
): readonly FoundDependency[] => {
  const byResult = reading.byResult
  const influenced = branchInfluencedValues(body)
  const found: FoundDependency[] = []
  const at = new Map<string, number>()
  for (const block of body.blocks.values()) {
    for (const operation of block.operations) {
      if (operation.kind !== 'get') continue
      const receiver = operation.receiver.representation
      const keyOperation = byResult.get(operation.key.value)
      if (!keyOperation || keyOperation.kind !== 'constant') continue
      const key = keyOperation.text
      // A class resolves the DECLARING struct along its inheritance chain; a
      // record -- an element of a reactive array -- is its own declaring
      // struct. Both end at the struct name a member pointer must name, which
      // is what the reactive plan is keyed by, and both are one function.
      const declaring = fieldDeclaringStructOf(classes, receiver, key)
      if (declaring === null) continue
      const revision = reactive.revisions.get(declaring)?.has(key) === true
      if (!revision && reactive.celled.get(declaring)?.has(key) !== true) continue
      const source = ownerSourceOf(operation.receiver.value, reading, reactive)
      if (!source) continue
      const structural = influenced.has(operation.result.id)
      const token = `${declaring}|${key}|${sourceToken(source)}`
      const existing = at.get(token)
      if (existing !== undefined) {
        // The same field read twice: structural if EITHER read is. One read
        // that steers a branch is enough to make the field select structure.
        if (structural && !found[existing]!.structural) found[existing] = { ...found[existing]!, structural: true }
        continue
      }
      at.set(token, found.length)
      found.push({ dependency: { struct: declaring, key, revision, source }, structural })
    }
  }
  return found
}

const tokenOf = (dependency: ReactiveDependency): string => `${dependency.struct}|${dependency.key}|${sourceToken(dependency.source)}`

/**
 * One callee dependency as the CALLER owns it, or `null` when the caller has no
 * expression for its owner.
 *
 * A `binding` source survives unchanged: it names a module-scope cell by a
 * global C++ name, and that name is the same one in every frame. A `receiver`
 * source is the callee's `this`, which the caller knows only as whatever it
 * passed -- so it is re-pointed through that operand under the SAME shapes
 * `dependenciesOfBody` accepts for a read of its own, and refused otherwise.
 * A `parameter` source is re-pointed the same way through the ARGUMENT at its
 * ordinal, which is how `{note(props.store)}` comes to subscribe `listed`
 * through `props.store` when only `note`'s body reads it. A `path` source is a
 * binding with steps, and survives exactly when its binding would.
 */
const throughCall = (
  dependency: ReactiveDependency,
  call: CallEdge,
  reading: BodyReading,
  reactive: ReactiveCellPlan,
  nameable: (declaration: DeclarationId) => boolean
): ReactiveDependency | null => {
  const source = dependency.source
  const admitted = (carried: ReactiveDependencySource | null): ReactiveDependency | null => {
    if (carried === null) return null
    if ((carried.kind === 'binding' || carried.kind === 'path') && !nameable(carried.declaration)) return null
    return { ...dependency, source: carried }
  }
  switch (source.kind) {
    case 'binding':
    case 'path':
      return admitted(source)
    case 'receiver': {
      if (!call.receiver) return null
      return admitted(ownerSourceOf(call.receiver.value, reading, reactive))
    }
    case 'parameter': {
      const argument = call.arguments[source.ordinal]
      if (!argument) return null
      const base = ownerSourceOf(argument.value, reading, reactive)
      return admitted(base === null ? null : extendedBy(base, source.steps))
    }
  }
}

/** Which closures run while the body allocating them runs, as `closureRunsOf` reports it. */
export interface ClosureRuns {
  /** The body that allocates each closure. */
  readonly allocatorOf: ReadonlyMap<FunctionId, FunctionId | RegionId>
  /** The closures whose allocating body runs them on the spot, or may. */
  readonly onTheSpot: ReadonlySet<FunctionId>
  /** The body whose parameter each binding holds. */
  readonly parameterOwners: ReadonlyMap<DeclarationId, FunctionId | RegionId>
}

/**
 * A closure's allocating body runs it on the spot -- an array method's callback, a helper's argument, a function
 * called where it is made -- unless all it does with it is store it: a handler on an element, a callback prop, an
 * object's member, which run later and read what they capture as it is then. Any other use, a call's argument above
 * all, is taken to run now. When it does not (`setTimeout`), the cost is that what it reads rebuilds where a refresh
 * would have done; the opposite guess leaves what it decided showing the value it was built with.
 */
export const closureRunsOf = (bodies: readonly IrBody[]): ClosureRuns => {
  type Use = { readonly value: IrValueId; readonly users: ReadonlyMap<IrValueId, readonly IrOperation[]> }
  const parameterOwners = new Map<DeclarationId, FunctionId | RegionId>()
  const allocatorOf = new Map<FunctionId, FunctionId | RegionId>()
  const allocations = new Map<FunctionId, Use>()
  const readsOf = new Map<DeclarationId, Use[]>()
  for (const body of bodies) {
    const byResult = operationsByResult(body)
    const users = new Map<IrValueId, IrOperation[]>()
    for (const block of body.blocks.values()) {
      for (const operation of block.operations) {
        for (const operand of operandsOfIrOperation(operation)) {
          const list = users.get(operand.value) ?? []
          list.push(operation)
          users.set(operand.value, list)
        }
      }
    }
    for (const block of body.blocks.values()) {
      for (const operation of block.operations) {
        if (operation.kind === 'allocate-callable') {
          allocatorOf.set(operation.functionId, body.sourceOwner)
          allocations.set(operation.functionId, { value: operation.result.id, users })
        } else if (operation.kind === 'binding-read') {
          const reads = readsOf.get(operation.declaration) ?? []
          reads.push({ value: operation.result.id, users })
          readsOf.set(operation.declaration, reads)
        } else if (operation.kind === 'binding-write') {
          let source = byResult.get(operation.value.value)
          while (source?.kind === 'convert') source = byResult.get(source.source.value)
          if (source?.kind === 'parameter') parameterOwners.set(operation.declaration, body.sourceOwner)
        }
      }
    }
  }
  const runsNow = (
    value: IrValueId,
    users: ReadonlyMap<IrValueId, readonly IrOperation[]>,
    seen: Set<IrValueId | DeclarationId>
  ): boolean => {
    if (seen.has(value)) return false
    seen.add(value)
    for (const user of users.get(value) ?? []) {
      if (user.kind === 'element-prop') continue
      if (user.kind === 'allocate-record') continue
      if ((user.kind === 'set' || user.kind === 'define-own-property') && user.value.value === value) continue
      if (user.kind === 'convert') {
        if (runsNow(user.result.id, users, seen)) return true
        continue
      }
      if (user.kind === 'binding-write') {
        if (seen.has(user.declaration)) continue
        seen.add(user.declaration)
        for (const read of readsOf.get(user.declaration) ?? []) if (runsNow(read.value, read.users, seen)) return true
        continue
      }
      return true
    }
    return false
  }
  const onTheSpot = new Set<FunctionId>()
  for (const [closure, allocation] of allocations) if (runsNow(allocation.value, allocation.users, new Set())) onTheSpot.add(closure)
  return { allocatorOf, onTheSpot, parameterOwners }
}

/**
 * Every body this one enters with a receiver it names, as (callee, receiver)
 * edges for the closure below.
 *
 * TWO shapes, and the second is the one that matters here. A `call` whose
 * callee this IR closed is the obvious edge. An ACCESSOR read is not a call in
 * the IR at all -- `{reader.pageNumberLabel}` is a `get`, and it is
 * `emit-class-properties.ts` that renders it as a call of the getter's body
 * (`site.accessor.getter`) -- so a walk that looked only for `call` would miss
 * every getter in the program, which is exactly the shape a computed JSX slot
 * takes. The resolution asked here is `classMemberOf`, the same authority that
 * emitter uses, rather than a second reading of the layout.
 */
const receiverEdgesOf = (
  body: IrBody,
  classes: ReadonlyMap<DeclarationId, ClassLayout>,
  onTheSpot: ReadonlySet<FunctionId>
): readonly CallEdge[] => {
  const edges: CallEdge[] = []
  const byResult = operationsByResult(body)
  const influenced = branchInfluencedValues(body)
  // Which values are stored into a field of a record handed to a call -- a
  // component's props record -- and which field: a lifted prop. A record that
  // is not an argument (a `style={{...}}` object) is no props record.
  const unconverted = (value: IrValueId): IrValueId => {
    for (let source = byResult.get(value); source?.kind === 'convert'; source = byResult.get(value)) value = source.source.value
    return value
  }
  const handed = new Set<IrValueId>()
  for (const block of body.blocks.values()) {
    for (const operation of block.operations) {
      if (operation.kind === 'call') for (const argument of operation.arguments) handed.add(unconverted(argument.value))
    }
  }
  const storedAs = new Map<IrValueId, { readonly struct: string; readonly key: string }>()
  for (const block of body.blocks.values()) {
    for (const operation of block.operations) {
      if (operation.kind !== 'allocate-record' || !handed.has(operation.result.id)) continue
      const struct = structNameOfReceiver(operation.result.representation)
      if (struct === null) continue
      for (const field of operation.fields) {
        storedAs.set(unconverted(field.value.value), { struct, key: field.key })
      }
    }
  }
  for (const block of body.blocks.values()) {
    for (const operation of block.operations) {
      if (operation.kind === 'call') {
        const closed = operation.closedCallee
        if (closed && closed.kind === 'exact')
          edges.push({
            callee: closed.functionId,
            receiver: operation.receiver,
            arguments: operation.arguments,
            selectsBranch: operation.result !== null && influenced.has(operation.result.id),
            lifted: byResult.get(operation.callee.value)?.kind === 'allocate-callable',
            prop: operation.result === null ? null : (storedAs.get(operation.result.id) ?? null)
          })
        continue
      }
      if (operation.kind !== 'get') continue
      const receiver = operation.receiver.representation
      if (receiver.kind !== 'class-ref') continue
      const keyOperation = byResult.get(operation.key.value)
      if (!keyOperation || keyOperation.kind !== 'constant') continue
      const site = classMemberOf(classes, receiver.declaration, keyOperation.text)
      if (site === null || site.kind !== 'accessor' || site.accessor.getter === null) continue
      edges.push({
        callee: site.accessor.getter,
        receiver: operation.receiver,
        arguments: [],
        lifted: false,
        prop: null,
        selectsBranch: influenced.has(operation.result.id)
      })
    }
  }
  // A closure this body runs without calling it itself -- `legs.filter((leg) => leg.mode === props.mode)` -- reads
  // what it captures while this body runs, so its reads are this body's: a slot showing the count re-runs when
  // `mode` does. One it calls itself is an edge above already.
  const called = new Set(edges.map((edge) => edge.callee))
  for (const block of body.blocks.values()) {
    for (const operation of block.operations) {
      if (operation.kind !== 'allocate-callable' || !onTheSpot.has(operation.functionId) || called.has(operation.functionId)) continue
      called.add(operation.functionId)
      edges.push({ callee: operation.functionId, receiver: null, arguments: [], selectsBranch: false, lifted: false, prop: null })
    }
  }
  return edges
}

/**
 * The two dependency censuses, one per kind of thing a subscription re-runs.
 *
 * `all` is the whole-program reading described at the top of this file: every
 * cell a body reads, transitively through the calls it closed. It is what a
 * VALUE slot wants -- a text, a prop, a style member, a class entry -- because
 * re-running one of those writes the same value again when nothing moved, and
 * over-subscribing there costs a comparison.
 *
 * `node` is the same census with one term narrowed, and it exists because for
 * a NODE child the trade `all` makes is not benign. Re-running a node binding
 * takes the subtree down and builds it again, which is a structural change to
 * the tree, which repaints the viewport. An App whose single ternary child
 * picks one of seven screens subscribes, under `all`, to every cell every
 * screen reads -- so tapping a footswitch inside the chain screen rebuilt all
 * 44 of its nodes and repainted 502x410 pixels, although the condition that
 * selects the screen never moved.
 *
 * The narrowing is two rules, and both are about what is ALREADY bound
 * somewhere else.
 *
 *   - A body's OWN reads are all kept. A component invocation's props record is
 *     built in the thunk, so `<Row value={store.x}/>` reads `x` here, and a
 *     prop that changes really does mean a different subtree.
 *   - A dependency carried in FROM a callee is kept only when it selects
 *     control flow in that callee -- it reaches a branch condition there, so it
 *     can change which node the callee returns -- and only when the callee is
 *     not itself a lifted JSX slot (`CallEdge.lifted`). A read that merely
 *     flows into the callee's own JSX is dropped, and so is a branch inside a
 *     slot the callee binds on its own node: in both cases the position that
 *     changes has a subscription of its own, and re-running the outer binding
 *     rebuilds everything above it to reach a node that would have updated
 *     itself.
 *
 * What survives the second rule is the one shape with no binding of its own: a
 * component whose BODY branches on a cell to choose which root it returns.
 */
export interface ReactiveDependencyCensus {
  readonly all: ReadonlyMap<FunctionId | RegionId, readonly ReactiveDependency[]>
  readonly node: ReadonlyMap<FunctionId | RegionId, readonly ReactiveDependency[]>
  /** The bodies that are nothing but a read of one cell -- see `projectionOfBody`. */
  readonly projections: ReadonlyMap<FunctionId | RegionId, ReactiveDependency>
  /** The bodies that are nothing but one array field mapped by one row function -- see `listOfBody`. */
  readonly lists: ReadonlyMap<FunctionId | RegionId, ReactiveList>
}

/** A list slot over one reactive array field: the field's revision dependency and the row function. */
export interface ReactiveList {
  readonly dependency: ReactiveDependency
  readonly row: AllocateCallableOperation
}

const isNumberScalar = (operand: IrOperand): boolean =>
  operand.representation.kind === 'scalar' && operand.representation.domain === 'number'

/**
 * The one cell this body returns, when returning it is ALL the body does.
 *
 * `{this.count}` reaches the emitter as a thunk: `plugins/gea/reactive-slots.ts`
 * claims every property read, because before the checker runs it cannot tell a
 * field from a getter. For a field the thunk is an identity, and calling it is
 * worse than a detour. Its callable carrier is spelled from the checker's
 * signature -- `CallableObject<double()>` -- while the integer census narrows
 * the body and the cell to `long long`, so every render converted the integer
 * to a double and formatted it with the shortest-round-trip double printer.
 * On Pebble that one slot linked the double formatter, soft-float arithmetic,
 * `floor`/`ceil` and 64-bit division: about 6 KB of a 43 KB counter.
 *
 * So the body is recognised here and the emitter reads the cell itself. The
 * shape is strict: one block; nothing but the receiver or binding, the
 * constant key, the one `get`, and numeric widenings of its result; and a
 * `return` of that result. Anything else -- a second read, a call, a string
 * conversion -- is a computation, and stays a thunk.
 */
const projectionOfBody = (body: IrBody, found: readonly FoundDependency[]): ReactiveDependency | null => {
  if (body.blocks.size !== 1 || found.length !== 1) return null
  const dependency = found[0]!.dependency
  if (dependency.revision) return null
  const block = [...body.blocks.values()][0]!
  const terminator = block.terminator
  if (terminator.kind !== 'return' || terminator.value === null) return null
  const byResult = operationsByResult(body)
  let read: IrOperation | undefined
  for (const operation of block.operations) {
    if (operation.kind === 'get') {
      if (read) return null
      read = operation
    } else if (operation.kind === 'convert') {
      if (
        !isNumberScalar(operation.source) ||
        !(operation.result.representation.kind === 'scalar' && operation.result.representation.domain === 'number')
      )
        return null
    } else if (operation.kind !== 'receiver' && operation.kind !== 'binding-read' && operation.kind !== 'constant') return null
  }
  if (!read || read.kind !== 'get') return null
  let returned: IrValueId = terminator.value.value
  for (let operation = byResult.get(returned); operation?.kind === 'convert'; operation = byResult.get(returned))
    returned = operation.source.value
  return returned === read.result.id ? dependency : null
}

/**
 * The array field this body maps, and the function it maps it with, when that
 * is ALL the body does: `{live.turns.map(turn => <Row/>)}`.
 *
 * Such a list can follow the array itself. A push or a splice on the field
 * says which elements it added and removed (`notifyListChange` in the
 * runtime), so the slot creates rows for exactly those and leaves every other
 * row standing; it needs the field to read the elements from and the row
 * function to build each one, which is what this hands the emitter.
 *
 * The shape is strict, like `projectionOfBody`'s: one block; the field read is
 * the body's only dependency; the map's receiver is that read; its one
 * argument is a callable the body allocates. Anything else -- a sorted or
 * filtered copy, a second dependency -- is a derived list with no mutation of
 * its own to follow, and stays a rebuild.
 */
const listOfBody = (
  body: IrBody,
  found: readonly FoundDependency[],
  classes: ReadonlyMap<DeclarationId, ClassLayout>
): ReactiveList | null => {
  if (body.blocks.size !== 1 || found.length !== 1) return null
  const dependency = found[0]!.dependency
  if (!dependency.revision) return null
  const block = [...body.blocks.values()][0]!
  const terminator = block.terminator
  if (terminator.kind !== 'return' || terminator.value === null) return null
  const byResult = operationsByResult(body)
  const through = (value: IrValueId): IrOperation | undefined => {
    let operation = byResult.get(value)
    while (operation?.kind === 'convert') operation = byResult.get(operation.source.value)
    return operation
  }
  const constantText = (value: IrValueId): string | null => {
    const operation = byResult.get(value)
    return operation?.kind === 'constant' ? operation.text : null
  }
  const call = through(terminator.value.value)
  if (call?.kind !== 'call' || call.arguments.length !== 1) return null
  const method = byResult.get(call.callee.value)
  if (method?.kind !== 'get' || constantText(method.key.value) !== 'map') return null
  if (method.receiver.representation.kind !== 'array-object') return null
  const field = through(method.receiver.value)
  if (field?.kind !== 'get' || constantText(field.key.value) !== dependency.key) return null
  if (fieldDeclaringStructOf(classes, field.receiver.representation, dependency.key) !== dependency.struct) return null
  const row = byResult.get(call.arguments[0]!.value)
  if (row?.kind !== 'allocate-callable') return null
  return { dependency, row }
}

/** One (callee, receiver) edge, as `receiverEdgesOf` reports it. */
type CallEdge = {
  readonly callee: FunctionId
  readonly receiver: IrOperand | null
  /** The evaluated arguments, by position; a `parameter` source is re-pointed through the one at its ordinal. */
  readonly arguments: readonly IrOperand[]
  /** A computed predicate can select this body's branch without branching in its own body. */
  readonly selectsBranch: boolean
  /**
   * True when the callee is a callable this body ALLOCATED and immediately
   * called -- the shape only a lifted JSX slot has (`plugins/gea/
   * reactive-slots.ts` rewrites `{expr}` to `(() => (expr))()`).
   *
   * It matters to the node census and to nothing else. Such a thunk is a slot,
   * and a slot is BOUND at its own position: whatever it branches on is
   * already subscribed there, so carrying it further out buys nothing and
   * costs a rebuild of everything above it. The editor's
   * `{store.enabled[store.selected] && <span/>}` is the case -- its branch
   * over the enabled array is bound on the editor's own node, and carrying it
   * up made one footswitch tap rebuild the whole app.
   */
  readonly lifted: boolean
  /**
   * The component props record field this lifted call's result is stored
   * into, when it is one -- `<Row picked={store.picked}/>` with the attribute
   * lifted on its own. Such a prop reaches the component through the props
   * record's cell when that field is held (`componentPropsRefresh` in
   * `emit-jsx.ts`), and only then is excluding the edge from the node census
   * sound: a prop whose field is NOT held still has no way to arrive except
   * the invocation running again, so its reads stay on the node.
   */
  readonly prop: { readonly struct: string; readonly key: string } | null
}

/**
 * A seed grown to a fixed point over the call graph.
 *
 * Two passes rather than one recursion: a call graph with a cycle (a getter
 * reading another getter that reads it back) has no bottom to recurse from,
 * and a monotone worklist over a finite set of (owner, dependency) pairs simply
 * terminates.
 */
const closeOverCalls = (
  seed: ReadonlyMap<FunctionId | RegionId, readonly ReactiveDependency[]>,
  calls: ReadonlyMap<FunctionId | RegionId, readonly CallEdge[]>,
  results: ReadonlyMap<FunctionId | RegionId, BodyReading>,
  callers: ReadonlyMap<FunctionId, ReadonlySet<FunctionId | RegionId>>,
  admits: (edge: CallEdge) => boolean,
  nameable: (owner: FunctionId | RegionId, declaration: DeclarationId) => boolean,
  reactive: ReactiveCellPlan
): ReadonlyMap<FunctionId | RegionId, readonly ReactiveDependency[]> => {
  const grown = new Map<FunctionId | RegionId, ReactiveDependency[]>()
  const tokens = new Map<FunctionId | RegionId, Set<string>>()
  for (const [owner, dependencies] of seed) {
    grown.set(owner, [...dependencies])
    tokens.set(owner, new Set(dependencies.map(tokenOf)))
  }

  const pending: (FunctionId | RegionId)[] = [...grown.keys()]
  while (pending.length > 0) {
    const callee = pending.pop()!
    const calleeDependencies = grown.get(callee)
    if (!calleeDependencies || calleeDependencies.length === 0) continue
    for (const caller of callers.get(callee as FunctionId) ?? []) {
      const own = grown.get(caller)
      const seen = tokens.get(caller)
      const reading = results.get(caller)
      if (!own || !seen || !reading) continue
      let grew = false
      for (const call of calls.get(caller) ?? []) {
        if (call.callee !== callee || !admits(call)) continue
        for (const dependency of calleeDependencies) {
          const carried = throughCall(dependency, call, reading, reactive, (declaration) => nameable(caller, declaration))
          if (!carried) continue
          const token = tokenOf(carried)
          if (seen.has(token)) continue
          seen.add(token)
          own.push(carried)
          grew = true
        }
      }
      if (grew) pending.push(caller)
    }
  }
  return grown
}

/**
 * Whether a value of this carrier is, or can be, rendered nodes: a node, a
 * list of them, or a choice that may be one. A boxed value may be anything,
 * so it counts as nodes and keeps the narrowing below.
 */
const carriesNodes = (representation: Representation): boolean => {
  switch (representation.kind) {
    case 'native-handle':
    case 'dynamic':
      return true
    case 'native-record-ref':
      return representation.native === 'gea::embedded::ui::NodeHandle'
    case 'array-object':
      return carriesNodes(representation.element)
    case 'optional':
      return carriesNodes(representation.payload)
    case 'tagged-union':
      return representation.arms.some((arm) => carriesNodes(arm.value))
    default:
      return false
  }
}

/**
 * The bodies that compute DATA: every `return` carries a value and none of
 * them carries nodes. A getter such as `get pinViews() { return this.pins.map(
 * ...) }` is one; a component body or a JSX helper is not.
 */
const dataBodiesOf = (bodies: readonly IrBody[]): ReadonlySet<FunctionId | RegionId> => {
  const data = new Set<FunctionId | RegionId>()
  for (const body of bodies) {
    let returns = 0
    let nodes = false
    for (const block of body.blocks.values()) {
      const terminator = block.terminator
      if (terminator.kind !== 'return') continue
      if (terminator.value === null || carriesNodes(terminator.value.representation)) nodes = true
      returns += 1
    }
    if (returns > 0 && !nodes) data.add(body.sourceOwner)
  }
  return data
}

export const reactiveDependenciesOfBodies = (
  bodies: readonly IrBody[],
  classes: ReadonlyMap<DeclarationId, ClassLayout>,
  reactive: ReactiveCellPlan,
  placements: ReadonlyMap<DeclarationId, BindingPlacement>
): ReactiveDependencyCensus => {
  const empty = new Map<FunctionId | RegionId, readonly ReactiveDependency[]>()
  if (reactive.cell === null || (reactive.celled.size === 0 && reactive.revisions.size === 0))
    return {
      all: empty,
      node: empty,
      projections: new Map<FunctionId | RegionId, ReactiveDependency>(),
      lists: new Map<FunctionId | RegionId, ReactiveList>()
    }

  const captures = new Map<FunctionId | RegionId, Set<DeclarationId>>()
  for (const body of bodies) {
    let declarations = captures.get(body.sourceOwner)
    if (!declarations) captures.set(body.sourceOwner, (declarations = new Set()))
    for (const declaration of body.facts?.capturedDeclarations ?? []) declarations.add(declaration)
  }
  // A getter's temporary is a binding read too, but its frame has ended when
  // the caller subscribes. Use the physical placement and published capture
  // facts rather than treating every declaration as a globally nameable cell.
  const nameable = (owner: FunctionId | RegionId, declaration: DeclarationId): boolean => {
    const storage = placements.get(declaration)?.storage
    return storage !== undefined && (storage.kind !== 'local' || storage.owner === owner || captures.get(owner)?.has(declaration) === true)
  }
  const direct = new Map<FunctionId | RegionId, readonly ReactiveDependency[]>()
  const projections = new Map<FunctionId | RegionId, ReactiveDependency>()
  const lists = new Map<FunctionId | RegionId, ReactiveList>()
  const directStructural = new Map<FunctionId | RegionId, readonly ReactiveDependency[]>()
  const calls = new Map<FunctionId | RegionId, readonly CallEdge[]>()
  const results = new Map<FunctionId | RegionId, BodyReading>()
  const writeCounts = writeCountsOf(bodies)
  const { onTheSpot } = closureRunsOf(bodies)
  const callers = new Map<FunctionId, Set<FunctionId | RegionId>>()
  for (const body of bodies) {
    const owner = body.sourceOwner
    const reading = readingOf(body, writeCounts)
    const found = dependenciesOfBody(body, reading, classes, reactive)
    const projection = projectionOfBody(body, found)
    if (projection) projections.set(owner, projection)
    const list = listOfBody(body, found, classes)
    if (list) lists.set(owner, list)
    direct.set(
      owner,
      found.map((entry) => entry.dependency)
    )
    directStructural.set(
      owner,
      found.filter((entry) => entry.structural).map((entry) => entry.dependency)
    )
    results.set(owner, reading)
    const bodyCalls = receiverEdgesOf(body, classes, onTheSpot)
    calls.set(owner, bodyCalls)
    for (const call of bodyCalls) {
      const existing = callers.get(call.callee)
      if (existing) existing.add(owner)
      else callers.set(call.callee, new Set([owner]))
    }
  }

  const bound = (edge: CallEdge): boolean => !edge.lifted
  const dataBodies = dataBodiesOf(bodies)
  const all = closeOverCalls(direct, calls, results, callers, () => true, nameable, reactive)
  // `get speaking() { return this.phase === 'speaking' }` has no branch of
  // its own. When its result selects a subtree here, its reads are structural
  // in THIS body. Seed them before closing over calls so outer components
  // inherit the same fact without inheriting independently bound text slots.
  for (const [owner, edges] of calls) {
    const merged = [...(directStructural.get(owner) ?? [])]
    const seen = new Set(merged.map(tokenOf))
    const reading = results.get(owner)!
    for (const edge of edges) {
      if (!edge.selectsBranch) continue
      for (const dependency of all.get(edge.callee) ?? []) {
        const carried = throughCall(dependency, edge, reading, reactive, (declaration) => nameable(owner, declaration))
        if (!carried || seen.has(tokenOf(carried))) continue
        seen.add(tokenOf(carried))
        merged.push(carried)
      }
    }
    directStructural.set(owner, merged)
  }
  const structural = closeOverCalls(directStructural, calls, results, callers, bound, nameable, reactive)

  // The node census: this body's own reads, plus only what its callees BRANCH
  // on. Assembled here rather than by a third closure because it is not a
  // fixed point -- it is one step out of `structural`, which already is one.
  const node = new Map<FunctionId | RegionId, readonly ReactiveDependency[]>()
  for (const [owner, own] of direct) {
    const merged = [...own]
    const seen = new Set(merged.map(tokenOf))
    for (const dependency of directStructural.get(owner) ?? []) {
      if (seen.has(tokenOf(dependency))) continue
      seen.add(tokenOf(dependency))
      merged.push(dependency)
    }
    const reading = results.get(owner)
    if (!reading) continue
    for (const call of calls.get(owner) ?? []) {
      // A lifted prop whose field the props record does not hold still
      // arrives only by the invocation running again: everything it reads
      // stays on this node. A held one arrives through its cell instead.
      const held = (prop: { readonly struct: string; readonly key: string }): boolean =>
        reactive.mountedProps?.get(prop.struct)?.has(prop.key) !== true &&
        (reactive.celled.get(prop.struct)?.has(prop.key) === true || reactive.revisions.get(prop.struct)?.has(prop.key) === true)
      if (call.lifted && call.prop !== null && !held(call.prop)) {
        for (const dependency of all.get(call.callee) ?? []) {
          const carried = throughCall(dependency, call, reading, reactive, (declaration) => nameable(owner, declaration))
          if (!carried || seen.has(tokenOf(carried))) continue
          seen.add(tokenOf(carried))
          merged.push(carried)
        }
        continue
      }
      if (!bound(call)) continue
      // A callee that computes data, not nodes, has no binding of its own
      // downstream: what it returns is consumed HERE, so every read behind it
      // stays on this node. `{store.pinViews.map(pin => <Pin .../>)}`, where
      // `get pinViews()` maps a store array into row records: the rows read
      // fresh records, so with only branch reads kept the list subscribed to
      // nothing and rendered once.
      const carriedFrom = dataBodies.has(call.callee) ? all : structural
      for (const dependency of carriedFrom.get(call.callee) ?? []) {
        const carried = throughCall(dependency, call, reading, reactive, (declaration) => nameable(owner, declaration))
        if (!carried) continue
        const token = tokenOf(carried)
        if (seen.has(token)) continue
        seen.add(token)
        merged.push(carried)
      }
    }
    if (merged.length > 0) node.set(owner, merged)
  }

  const allByOwner = new Map<FunctionId | RegionId, readonly ReactiveDependency[]>()
  for (const [owner, dependencies] of all) {
    if (dependencies.length > 0) allByOwner.set(owner, dependencies)
  }
  return { all: allByOwner, node, projections, lists }
}

/**
 * Which RECORD fields a JSX site actually binds, keyed by struct name.
 *
 * The elements of a reactive array are only worth celling when a rendered row
 * reads them -- `records.ts` cells exactly this set. Celling every element
 * record of every array field instead is not merely wasteful, it is wrong:
 * `Signal<T>` is not the field's declared carrier, so a struct that is also
 * read by something carrier-sensitive stops compiling. One program held both
 * `rows` (rendered) and `items` (parsed out of JSON), and celling `Item.id`
 * made `gea_json_read(reader, out.id)` an error -- a real defect found by the
 * corpus, not a hypothetical.
 *
 * Two shapes reach a JSX slot, and both are recorded:
 *
 *   - a DIRECT read -- `id={cell.id}` -- whose `get` result is the operand of
 *     an `element-prop`/`element-child`, possibly through the record that a
 *     `style={{...}}` object is built up as.
 *   - a THUNK read -- `width={cell.filled ? a : b}`, which
 *     `plugins/gea/reactive-slots.ts` rewrites to an immediately-called arrow.
 *     The operand is then the CALL, and the fields live in the callee's own
 *     body, which is a separate `IrBody`. The callee is recognised by its
 *     `allocate-callable` defining the callee operand -- the shape only an
 *     IIFE has -- and its body is swept in a second pass.
 *
 * Deliberately computed WITHOUT consulting `ReactiveCellPlan.celled`: that map
 * is derived from this one, so asking it here would be a cycle. This answers
 * the prior question -- what does the program bind -- and celling follows.
 */
export interface ReactiveRecordBindings {
  readonly bound: ReadonlyMap<string, ReadonlySet<string>>
  readonly element: ReadonlyMap<string, ReadonlySet<string>>
  readonly revision: ReadonlyMap<string, ReadonlySet<string>>
  /**
   * The PROPS record fields a component binds whose value its caller computes
   * reactively -- `<Files confirming={dash.confirming}/>`, with `Files`
   * rendering `props.confirming`. The record copies the value once, so the
   * callee has nothing to subscribe to and the caller nothing to write into.
   * Celling the field gives both a target: the caller re-evaluates the prop
   * into the cell when its own inputs move (`emit-jsx.ts`'s
   * `componentPropsRefresh`), and the callee's slots bind the cell like any
   * other -- so one prop changing updates the nodes that read it, and the
   * invocation is never re-run to deliver it.
   */
  readonly props: ReadonlyMap<string, ReadonlySet<string>>
  /**
   * The record fields a body reads off its OWN parameter outside every slot -- `if (props.row.done) return
   * <Done/>`, `const { row } = props`, `<Inner row={props.row}/>` as the returned root. Such a read happens once,
   * when the component is built, so writing a new value into the props record leaves it stale: a component
   * that reads a prop this way gets it only by being built again. `props` leaves these out, the node census
   * keeps their reads on the node that builds the component, and a keyed conditional arm resets its key when
   * one changes (`componentArmReset` in `emit-jsx.ts`). A read in a closure the body runs on the spot -- a filter's
   * callback -- is one (`closureRunsOf`). A handler's or a slot's read is not: those run in their own bodies and
   * read the record as it is when they run.
   */
  readonly mounted: ReadonlyMap<string, ReadonlySet<string>>
}

/** Whether `value` is the call of a callable this body allocated -- the shape a lifted JSX slot or prop has. */
export const isLiftedThunkCall = (value: IrValueId, byResult: ReadonlyMap<IrValueId, IrOperation>): boolean => {
  let operation = byResult.get(value)
  while (operation?.kind === 'convert') operation = byResult.get(operation.source.value)
  return operation?.kind === 'call' && byResult.get(operation.callee.value)?.kind === 'allocate-callable'
}

export const reactiveRecordBindingsOfBodies = (bodies: readonly IrBody[]): ReactiveRecordBindings => {
  const bound = new Map<string, Set<string>>()
  const element = new Map<string, Set<string>>()
  const revision = new Map<string, Set<string>>()
  const props = new Map<string, Set<string>>()
  const mounted = new Map<string, Set<string>>()
  const thunks = new Set<FunctionId | RegionId>()
  const closureRuns = closureRunsOf(bodies)
  // The closures the sweep took in because a swept body runs them on the spot, not because a slot calls them.
  const runBySwept = new Set<FunctionId | RegionId>()

  const indexedReceiver = (value: IrValueId, byResult: ReadonlyMap<IrValueId, IrOperation>, seen = new Set<IrValueId>()): boolean => {
    if (seen.has(value)) return false
    seen.add(value)
    const source = byResult.get(value)
    if (source?.kind === 'convert') return indexedReceiver(source.source.value, byResult, seen)
    if (source?.kind === 'get') {
      let receiver = source.receiver.representation
      while (receiver.kind === 'optional') receiver = receiver.payload
      return receiver.kind === 'array-object' || indexedReceiver(source.receiver.value, byResult, seen)
    }
    return false
  }

  const noteRead = (operation: IrOperation, byResult: ReadonlyMap<IrValueId, IrOperation>, forced?: Map<string, Set<string>>): void => {
    if (operation.kind !== 'get') return
    // Only RECORD receivers. A class field is celled by the plugin's own
    // `ReactiveCellPlan.fields`, which states the component's reactive members
    // directly; this map exists solely to narrow the ELEMENT records derived
    // from those fields.
    // An indexed access carries an optional element even when a checked read
    // proves presence. Its member still names the underlying record field.
    let representation = operation.receiver.representation
    while (representation.kind === 'optional') representation = representation.payload
    if (representation.kind !== 'record' && representation.kind !== 'native-record-ref') return
    const struct = structNameOfReceiver(representation)
    const keyOperation = byResult.get(operation.key.value)
    if (struct === null || !keyOperation || keyOperation.kind !== 'constant') return
    const keys = bound.get(struct) ?? new Set<string>()
    keys.add(keyOperation.text)
    bound.set(struct, keys)
    // Indexed receivers are re-read by a slot subscribed to the owning array
    // revision, with or without an optional carrier. A row's record has its own
    // member subscription. A field can require both channels.
    const channel = forced ?? (indexedReceiver(operation.receiver.value, byResult) ? revision : element)
    const subscribed = channel.get(struct) ?? new Set<string>()
    subscribed.add(keyOperation.text)
    channel.set(struct, subscribed)
  }

  const noteThunk = (operation: IrOperation, byResult: ReadonlyMap<IrValueId, IrOperation>, into = thunks): void => {
    if (operation.kind !== 'call') return
    const callee = byResult.get(operation.callee.value)
    if (callee && callee.kind === 'allocate-callable') into.add(callee.functionId)
    // Slots also read through typed helpers. Their subscription census already
    // follows closed calls; the record-field census must follow the same edge
    // or it mistakes a subscribed field for an unrendered one at write time.
    if (operation.closedCallee?.kind === 'exact') into.add(operation.closedCallee.functionId)
  }

  // Which values a `style={{...}}` record is built out of. The members of an
  // object literal in a JSX attribute do not arrive as `allocate-record`
  // fields -- they are installed as separate stores onto the allocated result
  // -- so reaching them means following the receiver, not the constructor.
  const storedInto = (body: IrBody): ReadonlyMap<IrValueId, readonly IrValueId[]> => {
    const byReceiver = new Map<IrValueId, IrValueId[]>()
    for (const block of body.blocks.values()) {
      for (const operation of block.operations) {
        if (operation.kind !== 'set' && operation.kind !== 'define-own-property') continue
        const target = byReceiver.get(operation.receiver.value) ?? []
        target.push(operation.value.value)
        byReceiver.set(operation.receiver.value, target)
      }
    }
    return byReceiver
  }

  // Walks back from slot operands to the record reads and thunk calls that
  // produce them. `forced` names the channel for reads that only a whole
  // invocation re-run can refresh (see pass three); `into` collects the thunks.
  const trace = (
    byResult: ReadonlyMap<IrValueId, IrOperation>,
    stores: ReadonlyMap<IrValueId, readonly IrValueId[]>,
    queue: IrValueId[],
    into: Set<FunctionId | RegionId>,
    forced?: Map<string, Set<string>>,
    reached?: Set<IrValueId>
  ): void => {
    const seen = new Set<IrValueId>()
    while (queue.length > 0) {
      const value = queue.pop()
      if (value === undefined || seen.has(value)) continue
      seen.add(value)
      reached?.add(value)
      for (const stored of stores.get(value) ?? []) queue.push(stored)
      const operation = byResult.get(value)
      if (!operation) continue
      noteRead(operation, byResult, forced)
      noteThunk(operation, byResult, into)
      if (operation.kind === 'allocate-record') for (const field of operation.fields) queue.push(field.value.value)
      // A store THREADS its receiver: `style={{a, b}}` is
      // `allocate-record -> v29`, `set(v29,'a') -> v30`, `set(v30,'b') -> v31`,
      // and the attribute's operand is v31. Reaching the members means walking
      // back down that chain -- taking each store's own value AND its receiver
      // -- not looking up v31 as a receiver, which it never is.
      if (operation.kind === 'set' || operation.kind === 'define-own-property') {
        queue.push(operation.value.value)
        queue.push(operation.receiver.value)
      }
      // A carrier change is not a new value. Since lowering owns conversions,
      // a thunk call whose `double` lands in a style member's
      // `Optional<double>` is a `convert` between the call and the store, and
      // stopping here left the call unseen: the thunk was never swept, the
      // fields it reads were never bound, and so never celled -- every row of
      // a falling-block game's settled stack rendered once and a locked piece
      // vanished, while the `key={cell.id}` read beside it, which needs no
      // conversion, was celled as before.
      if (operation.kind === 'convert') queue.push(operation.source.value)
    }
  }

  /**
   * Whether a value this body computes can change the tree the body builds -- the question `mounted` is asking of a
   * read: a read whose value cannot is delivered by nothing, and building the component again to deliver it only
   * tears the mounted nodes down and puts identical ones up. The gea web compiler runs such statements once, too:
   * `this.currentValue = props.value` keeps the first value and `const deg = ...` that only feeds slots is dead.
   *
   * Followed forward, a value decides the tree when it can reach a branch or switch condition, a `return`, a throw,
   * a call any of whose operands or whose result holds a node (creating, configuring or invoking one), a store into
   * anything but this frame's receiver, or a binding another body reads (a closure's capture). It does not when every
   * path ends in a store into the receiver's own field, or in nothing. Any operation this does not name with no
   * result to follow is taken to decide it: the answer may over-approximate a mount read, never miss one.
   */
  const decidesTheTreeOf = (body: IrBody, unconverted: (value: IrValueId) => IrOperation | undefined): ((value: IrValueId) => boolean) => {
    const holdsANode = (representation: Representation, seen = new Set<Representation>()): boolean => {
      if (seen.has(representation)) return false
      seen.add(representation)
      if (representation.kind === 'native-handle') return true
      if (representation.kind === 'optional') return holdsANode(representation.payload, seen)
      if (representation.kind === 'tagged-union') return representation.arms.some((arm) => holdsANode(arm.value, seen))
      return false
    }
    const isPlainValue = (representation: Representation): boolean => {
      let plain = representation
      while (plain.kind === 'optional') plain = plain.payload
      return (
        plain.kind === 'scalar' || plain.kind === 'string' || plain.kind === 'void' || plain.kind === 'null' || plain.kind === 'undefined'
      )
    }
    const uses = new Map<IrValueId, IrOperation[]>()
    const bindingReads = new Map<DeclarationId, IrValueId[]>()
    for (const block of body.blocks.values()) {
      for (const operation of allOperationsOf(block)) {
        for (const operand of operandsOfIrOperation(operation)) {
          const list = uses.get(operand.value) ?? []
          list.push(operation)
          uses.set(operand.value, list)
        }
        if (operation.kind === 'binding-read') {
          const list = bindingReads.get(operation.declaration) ?? []
          list.push(operation.result.id)
          bindingReads.set(operation.declaration, list)
        }
      }
    }
    const verdicts = new Map<IrValueId, boolean>()
    return (start: IrValueId): boolean => {
      const known = verdicts.get(start)
      if (known !== undefined) return known
      const queue = [start]
      const seen = new Set<IrValueId>()
      let decided = false
      while (queue.length > 0 && !decided) {
        const value = queue.pop()
        if (value === undefined || seen.has(value)) continue
        seen.add(value)
        for (const use of uses.get(value) ?? []) {
          const result = 'result' in use && use.result ? use.result : null
          if (use.kind === 'return' || use.kind === 'branch' || use.kind === 'switch' || use.kind === 'throw') decided = true
          else if (use.kind === 'set') {
            const intoOwnField =
              use.value.value === value &&
              use.receiver.value !== value &&
              use.key.value !== value &&
              unconverted(use.receiver.value)?.kind === 'receiver'
            if (intoOwnField) continue
            decided = true
          } else if (use.kind === 'binding-write') {
            if (readElsewhere(body, use.declaration)) decided = true
            else queue.push(...(bindingReads.get(use.declaration) ?? []))
          } else if (use.kind === 'call') {
            // A call passes the value through only as a computation over plain values -- `Math.min(1, x)`,
            // `x.toFixed(1)`. One handed an object besides its callee (`rows.push(x)`, `register(x)` into a
            // store) may keep the value where the tree reads it later.
            const operands = operandsOfIrOperation(use).filter((operand) => operand.value !== use.callee.value)
            if (operands.some((operand) => holdsANode(operand.representation) || !isPlainValue(operand.representation))) decided = true
            else if (result !== null && holdsANode(result.representation)) decided = true
            else if (result !== null) queue.push(result.id)
          } else if (result !== null && use.kind !== 'allocate-callable') queue.push(result.id)
          else decided = true
          if (decided) break
        }
      }
      verdicts.set(start, decided)
      return decided
    }
  }

  // The declarations some body reads that another body writes: a closure's captures. A value written into one
  // leaves the body that computed it, so where it goes from there is not this body's to follow.
  const readsByBody = new Map<IrBody, Set<DeclarationId>>()
  const readAnywhere = new Map<DeclarationId, number>()
  for (const body of bodies) {
    const reads = new Set<DeclarationId>()
    for (const block of body.blocks.values())
      for (const operation of block.operations) if (operation.kind === 'binding-read') reads.add(operation.declaration)
    readsByBody.set(body, reads)
    for (const declaration of reads) readAnywhere.set(declaration, (readAnywhere.get(declaration) ?? 0) + 1)
  }
  const readElsewhere = (body: IrBody, declaration: DeclarationId): boolean =>
    (readAnywhere.get(declaration) ?? 0) > (readsByBody.get(body)?.has(declaration) === true ? 1 : 0)

  // A read of a record field off this body's own parameter that no slot of the body reaches -- see `mounted`.
  const noteMountedReads = (body: IrBody, byResult: ReadonlyMap<IrValueId, IrOperation>, reached: ReadonlySet<IrValueId>): void => {
    const unconverted = (value: IrValueId): IrOperation | undefined => {
      let operation = byResult.get(value)
      while (operation?.kind === 'convert') operation = byResult.get(operation.source.value)
      return operation
    }
    const decides = decidesTheTreeOf(body, unconverted)
    // A parameter is read through the binding its entry writes it into, so the binding's reads are its reads.
    const parameters = new Set<DeclarationId>()
    for (const block of body.blocks.values()) {
      for (const operation of block.operations) {
        if (operation.kind === 'binding-write' && unconverted(operation.value.value)?.kind === 'parameter')
          parameters.add(operation.declaration)
      }
    }
    for (const block of body.blocks.values()) {
      for (const operation of block.operations) {
        if (operation.kind !== 'get' || reached.has(operation.result.id)) continue
        const receiver = unconverted(operation.receiver.value)
        if (receiver?.kind !== 'parameter' && !(receiver?.kind === 'binding-read' && parameters.has(receiver.declaration))) continue
        if (!decides(operation.result.id)) continue
        let representation = operation.receiver.representation
        while (representation.kind === 'optional') representation = representation.payload
        if (representation.kind !== 'record' && representation.kind !== 'native-record-ref') continue
        const struct = structNameOfReceiver(representation)
        const key = byResult.get(operation.key.value)
        if (struct === null || key?.kind !== 'constant') continue
        const keys = mounted.get(struct) ?? new Set<string>()
        keys.add(key.text)
        mounted.set(struct, keys)
      }
    }
  }

  // A closure a body runs while it runs reads what it captures off that body's parameter at mount, exactly as the
  // body does (`closureRunsOf`): `props.legs.filter((leg) => leg.mode === props.mode)` decides the list once, so
  // `mode` is a mount read even when a slot shows it too. A slot's thunk is the exception -- it re-runs.
  const noteClosureMountedReads = (): void => {
    const { allocatorOf, onTheSpot, parameterOwners } = closureRuns
    const immediate = new Map<FunctionId | RegionId, boolean>()
    const runsImmediately = (closure: FunctionId | RegionId): boolean => {
      const known = immediate.get(closure)
      if (known !== undefined) return known
      // A slot's thunk re-runs, and so does what it runs; a swept component body runs its closures once.
      const verdict = onTheSpot.has(closure as FunctionId) && (!thunks.has(closure) || runBySwept.has(closure))
      immediate.set(closure, verdict)
      return verdict
    }
    // Every closure from the reading one out to the body that owns the parameter has to run on the spot: a filter's
    // callback inside a click handler reads the record when the click comes.
    const runsWhile = (closure: FunctionId | RegionId, owner: FunctionId | RegionId): boolean => {
      const visited = new Set<FunctionId | RegionId>()
      let current: FunctionId | RegionId | undefined = closure
      while (current !== undefined && current !== owner) {
        if (visited.has(current) || !runsImmediately(current)) return false
        visited.add(current)
        current = allocatorOf.get(current as FunctionId)
      }
      return current === owner
    }
    for (const body of bodies) {
      if (!allocatorOf.has(body.sourceOwner as FunctionId)) continue
      const byResult = operationsByResult(body)
      for (const block of body.blocks.values()) {
        for (const operation of block.operations) {
          if (operation.kind !== 'get') continue
          let receiver = byResult.get(operation.receiver.value)
          while (receiver?.kind === 'convert') receiver = byResult.get(receiver.source.value)
          if (receiver?.kind !== 'binding-read') continue
          const owner = parameterOwners.get(receiver.declaration)
          if (owner === undefined || owner === body.sourceOwner || !runsWhile(body.sourceOwner, owner)) continue
          let representation = operation.receiver.representation
          while (representation.kind === 'optional') representation = representation.payload
          if (representation.kind !== 'record' && representation.kind !== 'native-record-ref') continue
          const struct = structNameOfReceiver(representation)
          const key = byResult.get(operation.key.value)
          if (struct === null || key?.kind !== 'constant') continue
          const keys = mounted.get(struct) ?? new Set<string>()
          keys.add(key.text)
          mounted.set(struct, keys)
        }
      }
    }
  }

  // Pass one: what each body binds DIRECTLY into a JSX slot, and which thunks
  // those slots call.
  for (const body of bodies) {
    const queue: IrValueId[] = []
    for (const block of body.blocks.values()) {
      for (const operation of block.operations) {
        if (operation.kind === 'element-prop') queue.push(operation.value.value)
        else if (operation.kind === 'element-child') queue.push(operation.child.value)
      }
    }
    const byResult = operationsByResult(body)
    const reached = new Set<IrValueId>()
    trace(byResult, storedInto(body), queue, thunks, undefined, reached)
    noteMountedReads(body, byResult, reached)
  }

  // Pass two: a thunk's whole body is its dependency set -- every field it
  // reads is one the slot re-reads when it re-runs -- so there is nothing to
  // trace inside it. Repeated to a fixpoint because a thunk can call another
  // (a style member's slot inside a row's slot), and a callee's body may sit
  // anywhere in `bodies` relative to its caller's.
  const sweep = (pending: Set<FunctionId | RegionId>, swept: Set<FunctionId | RegionId>, forced?: Map<string, Set<string>>): void => {
    for (;;) {
      let grew = false
      for (const body of bodies) {
        if (!pending.has(body.sourceOwner) || swept.has(body.sourceOwner)) continue
        swept.add(body.sourceOwner)
        grew = true
        const byResult = operationsByResult(body)
        for (const block of body.blocks.values()) {
          for (const operation of block.operations) {
            noteRead(operation, byResult, forced)
            noteThunk(operation, byResult, pending)
            // A closure the thunk runs on the spot -- a filter's callback -- re-runs with it, so its reads are the slot's.
            if (
              operation.kind === 'allocate-callable' &&
              closureRuns.onTheSpot.has(operation.functionId) &&
              !pending.has(operation.functionId)
            ) {
              pending.add(operation.functionId)
              runBySwept.add(operation.functionId)
            }
          }
        }
      }
      if (!grew) break
    }
  }
  sweep(thunks, new Set())
  noteClosureMountedReads()

  // Pass three: a COMPONENT element is a props record and a call
  // (`plugins/gea/lower.ts`), not a JSX slot of this body. `<Row
  // checked={notice.checked}/>` as a list row reads `notice.checked` ONCE into
  // the record, and the row's own body binds `props.checked` -- a field of the
  // PROPS struct, never of `Notice`. So a write to `notice.checked` looked
  // unrendered and ticked nothing: the row kept the value it was built with.
  //
  // A props field the callee binds makes the value stored into it bound too.
  // Only a re-run of the whole invocation can deliver a new value through the
  // record, which for a list row is the list's revision -- hence `revision`,
  // never `element`: celling the source field would notify a cell no slot
  // subscribes to. Repeated to a fixpoint because the callee may hand its own
  // prop to a further component.
  const carriers = new Set<string>()
  for (const body of bodies) {
    for (const block of body.blocks.values()) {
      for (const operation of block.operations) {
        if (operation.kind === 'element') carriers.add(representationKey(operation.result.representation))
      }
    }
  }
  const propThunks = new Set<FunctionId | RegionId>()
  const propSwept = new Set<FunctionId | RegionId>()
  const traced = new Set<string>()
  for (;;) {
    let grew = false
    for (const body of bodies) {
      const byResult = operationsByResult(body)
      const queue: IrValueId[] = []
      for (const block of body.blocks.values()) {
        for (const operation of block.operations) {
          if (operation.kind !== 'call' || operation.result === null) continue
          if (!carriers.has(representationKey(operation.result.representation))) continue
          for (const argument of operation.arguments) {
            let record = byResult.get(argument.value)
            while (record?.kind === 'convert') record = byResult.get(record.source.value)
            if (record?.kind !== 'allocate-record') continue
            const struct = structNameOfReceiver(record.result.representation)
            const rendered = struct === null ? undefined : bound.get(struct)
            if (rendered === undefined) continue
            for (const field of record.fields) {
              const token = `${field.value.value}`
              if (
                rendered.has(field.key) &&
                isLiftedThunkCall(field.value.value, byResult) &&
                struct !== null &&
                mounted.get(struct)?.has(field.key) !== true
              ) {
                const keys = props.get(struct) ?? new Set<string>()
                if (!keys.has(field.key)) {
                  keys.add(field.key)
                  props.set(struct, keys)
                  grew = true
                }
              }
              if (!rendered.has(field.key) || traced.has(token)) continue
              traced.add(token)
              queue.push(field.value.value)
            }
          }
        }
      }
      if (queue.length === 0) continue
      grew = true
      trace(byResult, storedInto(body), queue, propThunks, revision)
    }
    sweep(propThunks, propSwept, revision)
    if (!grew) break
  }
  return { bound, element, revision, props, mounted }
}

/**
 * The revision-backed fields of its own receiver a getter can return, by the
 * getter's body: `get curGen() { return this.activeGen === 1 ? this.w1 : this.w2 }`
 * answers `w1` and `w2`.
 *
 * A write THROUGH such a getter's result (`this.curGen.amplitudeV = v`) changes
 * the object one of those fields holds, so it owes the same revision ticks a
 * write through `this.w1` owes. The per-body origin walk (`reactive-origins.ts`)
 * follows values only inside one body; the getter's result arrives from another
 * one, so the answer is decided here, over every body, and handed to that walk.
 *
 * Every returned value has to be such a field read (through conversions and
 * through a local the body writes only with such reads); one return that is
 * anything else -- a fresh object, a parameter, a field with a cell of its own
 * -- and the getter answers nothing, so no store ticks a cell on a guess.
 */
export const accessorRevisionFieldsOf = (
  bodies: readonly IrBody[],
  classes: ReadonlyMap<DeclarationId, ClassLayout>,
  revisions: ReadonlyMap<string, ReadonlySet<string>>
): ReadonlyMap<FunctionId, readonly { readonly struct: string; readonly key: string }[]> => {
  const answers = new Map<FunctionId, readonly { readonly struct: string; readonly key: string }[]>()
  for (const body of bodies) {
    const owner = body.sourceOwner
    if (isRegionId(owner)) continue
    const byResult = operationsByResult(body)
    const receivers = new Set<IrValueId>()
    const writes = new Map<DeclarationId, IrValueId[]>()
    for (const block of body.blocks.values()) {
      for (const operation of block.operations) {
        if (operation.kind === 'receiver') receivers.add(operation.result.id)
        if (operation.kind === 'binding-write') {
          const values = writes.get(operation.declaration) ?? []
          values.push(operation.value.value)
          writes.set(operation.declaration, values)
        }
      }
    }
    if (receivers.size === 0) continue
    const fields = new Map<string, { readonly struct: string; readonly key: string }>()
    // Settled per value; a value still being decided (a loop through a phi or a
    // local) answers no, which can only make the getter answer nothing.
    const settled = new Map<IrValueId, boolean>()
    const fieldRead = (value: IrValueId): boolean => {
      const known = settled.get(value)
      if (known !== undefined) return known
      settled.set(value, false)
      const answer = fieldReadOf(value)
      settled.set(value, answer)
      return answer
    }
    const fieldReadOf = (value: IrValueId): boolean => {
      const operation = byResult.get(value)
      if (operation === undefined) return false
      if (operation.kind === 'convert') return fieldRead(operation.source.value)
      if (operation.kind === 'phi') return operation.incoming.length > 0 && operation.incoming.every((edge) => fieldRead(edge.value.value))
      if (operation.kind === 'binding-read') {
        const written = writes.get(operation.declaration)
        return written !== undefined && written.length > 0 && written.every(fieldRead)
      }
      if (operation.kind !== 'get' || !receivers.has(operation.receiver.value)) return false
      const keyOperation = byResult.get(operation.key.value)
      if (keyOperation?.kind !== 'constant') return false
      const key = keyOperation.text
      const struct = fieldDeclaringStructOf(classes, operation.receiver.representation, key)
      if (struct === null || revisions.get(struct)?.has(key) !== true) return false
      fields.set(`${struct}\u0000${key}`, { struct, key })
      return true
    }
    let returns = 0
    let all = true
    for (const block of body.blocks.values()) {
      const terminator = block.terminator
      if (terminator.kind !== 'return') continue
      returns += 1
      if (terminator.value === null || !fieldRead(terminator.value.value)) {
        all = false
        break
      }
    }
    if (returns > 0 && all && fields.size > 0) answers.set(owner, [...fields.values()])
  }
  return answers
}
