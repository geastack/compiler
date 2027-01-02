import { propagateIgnoredReceivers } from './callable-receiver-flow.js'
import { classFamilyLacksKey } from './absent-class-arm.js'
import { EXACT_ARM_MATERIALIZER } from '../conversion/nodes.js'
import { getHeapStatistics } from 'node:v8'
import { nativeBodyIgnoresLogicalReceiver } from './native-logical-receiver-body.js'
import {
  nativeConstructorMethodBodiesOf,
  nativeConstructorMutationsOf,
  type NativeConstructorMutations
} from './native-constructor-reads.js'
import type { DeclarationId, FunctionId, IrValueId, PhysicalBodyId, StructuralTypeId } from '../identity/ids.js'
import type { RepresentationDeriver } from '../representation/derive.js'
import type { BindingPlacement } from '../projection/bindings.js'
import { classLayoutOfCopy, classLayoutsConstructedBy, type ClassLayout } from '../projection/classes.js'
import { classEffectsOf } from './callable-class-effects.js'
import { abiOfCallee } from '../projection/callee.js'
import { classMemberOf, classMethodOverrideOf, classPrototypeMethodMutableOf } from '../projection/fields.js'
import type { ConversionCensus } from '../conversion/nodes.js'
import type { ConversionNode, ConversionNodeId } from '../conversion/algebra.js'
import { nativeDocumentEntryViewOf } from '../conversion/document-record-view.js'
import { nativeDocumentArrayEntryOf, type NativeDocumentArrayEntry } from './native-document-array-entries.js'
import { nativeArrayViewIdentityTransportOf, nativeArrayRootViewPlansOf } from '../conversion/array-view.js'
import { nativeClassReferenceTransportMatches } from '../conversion/native-class-reference.js'
import {
  nativeCallableEntryReceiverOf,
  nativeCallableDynamicIdentityTransportMatches,
  nativeCallableIdentityTransportMatches,
  type NativeCallableEntryReceiver
} from '../conversion/native-callable-adapter.js'
import { nativePayloadTransportMatches } from '../conversion/native-payload-transport.js'
import { dynamicResultCarriersOf } from '../conversion/dynamic-result-carriers.js'
import { nativeMergePayloadTransportMatches } from './native-merge-transport.js'
import { nativeArrayTransportOf } from './native-array-transport.js'
import { nativeArrayInsertionOf, type NativeArrayInsertion } from './native-array-insertion.js'
import { nativeCallableAwaitSourceOf } from './native-callable-await.js'
import { nativeCallableMapAccessOf, nativeCallableMapValueOf, type NativeCallableMapAccess } from './native-callable-map.js'
import { nativeHostConstructionOf } from './native-host-construction.js'
import { nativeDictionaryTransportOf } from './native-dictionary-transport.js'
import {
  nativeFieldViewIdentityTransportOf,
  nativeFieldViewLiveLeavesOf,
  nativeFieldViewPlansOf,
  nativeFieldViewInstalledPlansOf,
  type NativeFieldViewPlan
} from '../conversion/native-field-view.js'
import { nativeRecordProductsOf } from '../conversion/native-record-products.js'
import {
  nativeFieldViewCarrierNeedsReceipt,
  nativeFieldViewBodyCitationsOf,
  nativeFieldViewCitationsOf
} from './native-field-view-facts.js'
import {
  nativeFieldViewDomainsOf,
  type NativeFieldViewDomains,
  nativeFieldViewOpenWriteHomesOf,
  nativeFieldViewForwardedWriteKey,
  nativeFieldViewPlansByTargetOf,
  type NativeFieldStorageDomain
} from './native-field-view-domains.js'
import { NATIVE_SUM_MATERIALIZER } from '../conversion/native-sum.js'
import { recipeClosureOf } from '../conversion/recipe-closure.js'
import { structuralConversionKey } from '../conversion/structural-plan.js'
import { nativeSequenceTransportOf } from './native-sequence-transport.js'
import { nativeClassInitializationOf, nativeSuperInitializationOf } from './native-class-initialization.js'
import { nativeClassConstructionOf } from './native-class-construction.js'
import { nativeOrdinaryPropertyPreservesPresence } from './native-property-presence-effects.js'
import { nativeClassAccessorEntryOf } from './native-class-accessor.js'
import { nativeConstructorAccessorEntryOf, nativeConstructorStaticCellOf } from './native-constructor-static.js'
import { censusClassStaticFieldSlots, staticStorageOwnerOf } from './class-static-fields.js'
import { hasNativePropertyLayout } from './native-fixed-layout.js'
import { nativeKeyQueryOf } from './native-key-query.js'
import { nativeCarrierPredicateOf } from './native-carrier-predicate.js'
import {
  nativePropertyPresenceAuthorityOf,
  nativePropertyPresenceStorageCandidatesOf,
  type NativePropertyPresenceGuard
} from './native-property-presence.js'
import { abiKey, representationKey, walkRepresentation, type CallableAbi, type Representation } from '../representation/model.js'
import { allOperationsOf, type CallCalleeIdentity, type IrBlockId, type IrBody, type IrOperand, type IrOperation } from './model.js'
import { nativeArgumentsMatch, receivedCallArguments } from './call-entry.js'
import { nativeGenericCallEntriesOf, nativeGenericSelectorMatches } from './generic-call-entry.js'
import {
  classConstructorBodyMatches,
  constructMatchesAbi,
  explicitObjectConstructEntryOf,
  ordinaryConstructBodyMatches
} from './construct-entry.js'
import { observesNativeCarrierOnly, operandsOfIrOperation, resultOfIrOperation, successorsOfTerminator } from './queries.js'
import type { ProgramConversionRecipe } from './program-conversions.js'
import { dataEqualFlowReuse, dataEqualValueAnswer } from './callable-flow-reuse.js'
import { nativeCallablePrimitiveDataWritePreservesOwner } from './native-callable-data-flow.js'
import { isNativeCallableCarrier } from '../representation/callable-object.js'

/**
 * The collections an origin cell starts with. There is one cell per IR value
 * and binding, and most of their eleven collections never receive an entry:
 * allocating them eagerly held gigabytes of empty `Set`s and `Map`s on a large
 * program and ran it out of memory. Every cell shares these until its first
 * write installs its own (`ownSet`/`ownMap`, and `ownCellSet`/`ownCellMap`/
 * `ownSourceSet` for the frozen empties below). Every write goes through an
 * installer, which knows a shared empty by identity: a plain `Set` or `Map`,
 * not a subclass that throws on mutation, because a native build lays out a
 * `Set<T>` field for a `Set` alone and has no conversion from a subclass
 * instance into it.
 */
// One empty per element type, not one `Set<never>` shared by all: a native
// layout is per element type, and a single sentinel read back as five
// different collections has none.
const emptyHeaps = new Set<NativeHeap>()
const emptyDocuments = new Map<string, Representation>()
const emptyArrayViews = new Set<string>()
const emptyDescriptorSnapshots = new Set<IrValueId>()
const emptyFieldViews = new Set<ConversionNodeId>()
const ownSet = <T>(current: Set<T>, empty: Set<T>, install: (own: Set<T>) => void): Set<T> => {
  if (current !== empty) return current
  const own = new Set<T>()
  install(own)
  return own
}
const ownMap = <K, V>(current: Map<K, V>, empty: Map<K, V>, install: (own: Map<K, V>) => void): Map<K, V> => {
  if (current !== empty) return current
  const own = new Map<K, V>()
  install(own)
  return own
}

const absent: unique symbol = Symbol('absent')
/**
 * An origin cell's hot sets. Four in five of the incoming, heap, function and
 * escape-source sets that get a member never get a second, and a one-member
 * `Set` costs several times the inline slot that holds it here; a `Set` is
 * built only for a second member. Iteration is insertion order and visits a
 * member added while it runs, exactly as a `Set`'s does, so no visit order --
 * and no answer -- depends on which form a cell holds.
 */
class CellSet<T> implements Iterable<T> {
  first: T | typeof absent = absent
  members: Set<T> | null = null
  /**
   * `members` in insertion order, built the first time a member is asked for
   * by index (`at`) and kept in step from then on. Only a set the solve
   * propagates by index holds one (`settle`'s edge progress).
   */
  order: T[] | null = null
  /** Held by more than one cell (`shareHeaps`): the next write copies it first. */
  shared = false
  get size(): number {
    return this.members !== null ? this.members.size : this.first === absent ? 0 : 1
  }
  has(member: T): boolean {
    return this.members !== null ? this.members.has(member) : this.first === member
  }
  /** The member at this insertion index, below `size`. */
  at(index: number): T {
    if (this.members === null) return this.first as T
    if (this.order === null) this.order = [...this.members]
    return this.order[index]!
  }
  add(member: T): this {
    if (this.members !== null) {
      if (this.order === null) this.members.add(member)
      else if (!this.members.has(member)) {
        this.members.add(member)
        this.order.push(member)
      }
    } else if (this.first === absent) this.first = member
    else if (this.first !== member) this.members = new Set([this.first, member])
    return this
  }
  /**
   * The members as a plain array, in iteration order. A native build has a
   * range copy for an Array or a Set but not for a user iterable, so callers
   * that want a list ask for one instead of spreading the cell.
   */
  toArray(): T[] {
    if (this.members !== null) return [...this.members]
    return this.first === absent ? [] : [this.first]
  }
  /** `members` as it is now: a yield may have grown it since a check narrowed it. */
  membersNow(): Set<T> | null {
    return this.members
  }
  *[Symbol.iterator](): Generator<T> {
    if (this.members === null) {
      if (this.first === absent) return
      yield this.first
      const grown = this.membersNow()
      if (grown === null) return
      let skipped = false
      for (const member of grown) {
        if (skipped) yield member
        skipped = true
      }
      return
    }
    for (const delegated of this.members) yield delegated
  }
}
/** `CellSet` for the edge map: one target inline, a `Map` from the second. */
class CellMap<K, V> implements Iterable<[K, V]> {
  key: K | typeof absent = absent
  value: V | undefined = undefined
  entries: Map<K, V> | null = null
  get size(): number {
    return this.entries !== null ? this.entries.size : this.key === absent ? 0 : 1
  }
  get(key: K): V | undefined {
    return this.entries !== null ? this.entries.get(key) : this.key === key ? this.value : undefined
  }
  has(key: K): boolean {
    return this.entries !== null ? this.entries.has(key) : this.key === key
  }
  set(key: K, value: V): this {
    if (this.entries !== null) this.entries.set(key, value)
    else if (this.key === absent || this.key === key) {
      this.key = key
      this.value = value
    } else
      this.entries = new Map<K, V>([
        [this.key, this.value as V],
        [key, value]
      ])
    return this
  }
  /** `entries` as it is now: a yield may have grown it since a check narrowed it. */
  entriesNow(): Map<K, V> | null {
    return this.entries
  }
  *[Symbol.iterator](): Generator<[K, V]> {
    if (this.entries === null) {
      if (this.key === absent) return
      yield [this.key, this.value as V]
      const grown = this.entriesNow()
      if (grown === null) return
      let skipped = false
      for (const entry of grown) {
        if (skipped) yield entry
        skipped = true
      }
      return
    }
    for (const delegated of this.entries) yield delegated
  }
}
/** The members of every `SourceSet` reading one list: appended only, never twice. */
/** Members a list scans before it keeps a position index (`SourceList.positionOf`). */
const SOURCE_LIST_SCAN = 16
class SourceList<T> {
  readonly items: T[] = []
  /**
   * Member positions, only once the list is longer than a scan: most lists
   * stay a handful long, and an index per list was the larger half of a
   * whole-program solution's memory.
   */
  index: Map<T, number> | null = null
  positionOf(member: T): number {
    if (this.index !== null) return this.index.get(member) ?? -1
    return this.items.indexOf(member)
  }
  push(member: T): void {
    if (this.index !== null) this.index.set(member, this.items.length)
    else if (this.items.length >= SOURCE_LIST_SCAN) {
      const index = new Map<T, number>()
      for (let at = 0; at < this.items.length; at++) index.set(this.items[at]!, at)
      index.set(member, this.items.length)
      this.index = index
    }
    this.items.push(member)
  }
}
/**
 * Escape sources: the first `limit` members of a shared `SourceList`, in
 * insertion order, answering by index too (an absorber resumes from one,
 * `escapeAbsorbed`). Only the set that made a list appends to it; any other
 * set reading it is a view of the members it had when made or extended, so
 * a later append to the list is not in it, exactly as a copy taken then
 * would not hold it. Every aliasing cell copied its target's whole list,
 * member by member, and on a program whose publications escape widely that
 * copying was most of a solve. A view becomes a set of its own on its first
 * write that does not extend it (`ownSourceSet`).
 */
class SourceSet<T> implements Iterable<T> {
  constructor(
    readonly list: SourceList<T> | null,
    public limit: number,
    /** The cell that made `list` and alone appends to it; null for a view. */
    readonly owner: object | null
  ) {}
  get size(): number {
    return this.limit
  }
  has(member: T): boolean {
    if (this.list === null) return false
    const at = this.list.positionOf(member)
    return at >= 0 && at < this.limit
  }
  at(index: number): T {
    return this.list!.items[index]!
  }
  /** Only for the set's owner, whose members are the whole list. */
  add(member: T): this {
    const list = this.list!
    if (list.positionOf(member) >= 0) return this
    list.push(member)
    this.limit = list.items.length
    return this
  }
  /** A view of this set's members now. */
  view(): SourceSet<T> {
    return new SourceSet<T>(this.list, this.limit, null)
  }
  *[Symbol.iterator](): Generator<T> {
    for (let index = 0; index < this.limit; index++) yield this.list!.items[index]!
  }
}
// One frozen empty per element type: a native build specializes each cell
// class per element type, and a `CellSet<never>` is none of them.
const emptyFunctionCells: CellSet<FunctionId> = Object.freeze(new CellSet<FunctionId>())
const emptyHeapCells: CellSet<NativeHeap> = Object.freeze(new CellSet<NativeHeap>())
const emptyCellMap: CellMap<OriginCell, readonly NativeHeap[] | null> = Object.freeze(
  new CellMap<OriginCell, readonly NativeHeap[] | null>()
)
const emptySourceSet: SourceSet<IrOperation | null> = Object.freeze(new SourceSet<IrOperation | null>(null, 0, null))
const ownCellSet = <T>(current: CellSet<T>, empty: CellSet<T>, install: (own: CellSet<T>) => void): CellSet<T> => {
  if (current !== empty && !current.shared) return current
  const own = new CellSet<T>()
  if (current !== empty) {
    own.first = current.first
    own.members = current.members === null ? null : new Set(current.members)
  }
  install(own)
  return own
}
const ownSourceSet = <T>(current: SourceSet<T>, empty: SourceSet<T>, owner: object, install: (own: SourceSet<T>) => void): SourceSet<T> => {
  if (current !== empty && current.owner === owner) return current
  const own = new SourceSet<T>(new SourceList<T>(), 0, owner)
  for (let index = 0; index < current.limit; index++) own.add(current.at(index))
  install(own)
  return own
}

/**
 * A table keyed by SSA value id. `irValueId` spells a value as its defining
 * body and an ordinal, so the table keeps one array per body, indexed by the
 * ordinal: a `Map` over the program's every value costs about forty bytes an
 * entry, and the solve held two of them through its peak. An id of any other
 * spelling goes to a `Map`. Iteration is insertion order and visits an entry
 * added while it runs, as a `Map`'s does.
 */
class ValueTable<T extends object> implements Iterable<[IrValueId, T]> {
  private readonly byBody = new Map<string, (T | undefined)[]>()
  private readonly other = new Map<IrValueId, T>()
  private readonly order: IrValueId[] = []
  private lastBody = ''
  private lastSlots: (T | undefined)[] | null = null
  private ordinal = 0
  /** `order` is kept only for a table that is iterated. */
  constructor(private readonly ordered: boolean) {}
  /** The body's slots with `ordinal` set; undefined for an id of another spelling, null for an unknown body. */
  private slotsOf(id: IrValueId, create: boolean): (T | undefined)[] | null | undefined {
    const bar = id.lastIndexOf('|')
    const end = id.length
    if (bar <= 4 || end - bar - 1 > 9 || bar + 1 === end || (id.charCodeAt(bar + 1) === 48 && end > bar + 2) || !id.startsWith('ssa|'))
      return undefined
    let ordinal = 0
    for (let at = bar + 1; at < end; at++) {
      const digit = id.charCodeAt(at) - 48
      if (digit < 0 || digit > 9) return undefined
      ordinal = ordinal * 10 + digit
    }
    this.ordinal = ordinal
    // The body spelled out and compared whole: `id.startsWith(this.lastBody, 4)`
    // asks the same, but took about eight times as long on these long ids, and
    // this is asked millions of times a solve.
    const body = id.slice(4, bar)
    if (this.lastSlots !== null && body === this.lastBody) return this.lastSlots
    let slots = this.byBody.get(body)
    if (slots === undefined) {
      if (!create) return null
      slots = []
      this.byBody.set(body, slots)
    }
    this.lastBody = body
    this.lastSlots = slots
    return slots
  }
  get(id: IrValueId): T | undefined {
    const slots = this.slotsOf(id, false)
    return slots === undefined ? this.other.get(id) : slots === null ? undefined : slots[this.ordinal]
  }
  has(id: IrValueId): boolean {
    return this.get(id) !== undefined
  }
  set(id: IrValueId, entry: T): void {
    const slots = this.slotsOf(id, true)
    if (slots === undefined) {
      if (this.ordered && !this.other.has(id)) this.order.push(id)
      this.other.set(id, entry)
      return
    }
    if (this.ordered && slots![this.ordinal] === undefined) this.order.push(id)
    slots![this.ordinal] = entry
  }
  clear(): void {
    this.byBody.clear()
    this.other.clear()
    this.order.length = 0
    this.lastBody = ''
    this.lastSlots = null
  }
  *[Symbol.iterator](): Generator<[IrValueId, T]> {
    for (let at = 0; at < this.order.length; at++) yield [this.order[at]!, this.get(this.order[at]!)!]
  }
}

/**
 * Indices of a sweep's list to revisit, visited in increasing order. A sweep
 * over the whole list skips every entry whose inputs did not change, and
 * repeating it on every pass of the solve visited the program's every call
 * and heap effect once per pass -- most of a late solve. Marking an entry when
 * an input changes and visiting only the marked ones, in the same order, does
 * the same work. An entry marked at or before the one being visited waits for
 * the next sweep, as it would have in the full sweep's next pass; one after it
 * is visited in this one. Visiting an unchanged entry is harmless: each
 * checks its own inputs first.
 */
class DirtyQueue {
  private readonly heap: number[] = []
  private readonly queued: boolean[] = []
  private later: number[] = []
  private readonly laterQueued: boolean[] = []
  private cursor = -1
  mark(index: number): void {
    if (index <= this.cursor) {
      if (this.laterQueued[index] === true) return
      this.laterQueued[index] = true
      this.later.push(index)
      return
    }
    if (this.queued[index] === true) return
    this.queued[index] = true
    const heap = this.heap
    let at = heap.length
    heap.push(index)
    while (at > 0) {
      const parent = (at - 1) >>> 1
      if (heap[parent]! <= index) break
      heap[at] = heap[parent]!
      at = parent
    }
    heap[at] = index
  }
  private pop(): number {
    const heap = this.heap
    const first = heap[0]!
    const last = heap.pop()!
    if (heap.length > 0) {
      let at = 0
      for (;;) {
        const left = at * 2 + 1
        if (left >= heap.length) break
        const right = left + 1
        const child = right < heap.length && heap[right]! < heap[left]! ? right : left
        if (last <= heap[child]!) break
        heap[at] = heap[child]!
        at = child
      }
      heap[at] = last
    }
    this.queued[first] = false
    return first
  }
  /**
   * Visits the marked indices in increasing order while `visit` answers true;
   * the rest are dropped, for a caller that visits every later index itself.
   */
  sweep(visit: (index: number) => boolean): void {
    while (this.heap.length > 0) {
      const index = this.pop()
      this.cursor = index
      if (!visit(index)) {
        while (this.heap.length > 0) this.pop()
        break
      }
    }
    this.cursor = -1
    const later = this.later
    this.later = []
    for (const index of later) {
      this.laterQueued[index] = false
      this.mark(index)
    }
  }
  /** Marks made while the caller visits every index itself, from `from` on. */
  sweeping(from: number): void {
    this.cursor = from
  }
  /** Ends `sweeping`: the marks it deferred wait, unvisited, for the next sweep. */
  done(): void {
    this.cursor = -1
    const later = this.later
    this.later = []
    for (const index of later) {
      this.laterQueued[index] = false
      this.mark(index)
    }
  }
}

const QUEUED = 1
const DOCUMENT_INSTALLED = 2
const DOCUMENT_BLOCKED = 4
const UNKNOWN = 8
const ESCAPED = 16
const LOGICAL_RECEIVER = 32
const DYNAMIC_RECEIVER = 64
const IGNORES_LOGICAL_RECEIVER = 128
const UNRESTRICTED_UNKNOWN_HEAPS = 256
/** A call site or heap effect is revisited when this cell changes (`DirtyQueue`). */
const WATCHED = 512
// Backward publication can queue a cell without changing its forward facts.
const FORWARD_PENDING = 1024
/** `OriginCell.state` keeps the flags below this and the version above it. */
const FLAG_SPAN = 2048

/** What few cells ever hold: under one cell in thirty gets any of these. */
interface OriginCellRare {
  unknownHeaps: Set<NativeHeap> | undefined
  documents: Map<string, Representation>
  arrayViews: Set<string>
  descriptorSnapshots: Set<IrValueId>
  fieldViews: Set<ConversionNodeId>
  escapeAbsorbed: Map<OriginCell, number> | undefined
  unknownReason: string | undefined
  escapeReason: string | undefined
}

/**
 * One per IR value and binding, so the solve holds hundreds of thousands at
 * once, at the peak of a large program's compile. The cell keeps its eight
 * flags in one word and moves what few cells ever hold to `rare`, behind the
 * same property names, so every reader and writer below is unchanged: a
 * plain object of twenty-one properties was twice the size.
 */
class OriginCell {
  /** The cells with an edge into this one (`incomingAdd`, `incomingEach`). */
  incoming: IncomingCells = null
  functions: CellSet<FunctionId> = emptyFunctionCells
  heaps: CellSet<NativeHeap> = emptyHeapCells
  /**
   * Null transfers every origin; native selection can exclude incompatible
   * heaps. A lone unrestricted edge is the target cell itself (`edgeGet`,
   * `edgeSet`, `edgesOf`): most cells with an edge have just that one.
   */
  edges: CellMap<OriginCell, readonly NativeHeap[] | null> | OriginCell = emptyCellMap
  escapeSources: SourceSet<IrOperation | null> = emptySourceSet
  /** The flags, and above `FLAG_SPAN` the version bumped by every `changed(cell)` (see `heapEffect`). */
  private state = 0
  private rare: OriginCellRare | null = null
  constructor(readonly index: number) {}
  get version(): number {
    return Math.floor(this.state / FLAG_SPAN)
  }
  set version(version: number) {
    this.state = version * FLAG_SPAN + (this.state % FLAG_SPAN)
  }
  private flag(bit: number): boolean {
    return ((this.state % FLAG_SPAN) & bit) !== 0
  }
  private setFlag(bit: number, on: boolean): void {
    const flags = this.state % FLAG_SPAN
    this.state += (on ? flags | bit : flags & ~bit) - flags
  }
  /**
   * Null is unrestricted; a canonical checked sum can bound its unknown normal
   * destinations. Under one cell in three hundred bounds them, so the set
   * lives in `rare` and unrestricted is a flag.
   */
  get unknownHeaps(): Set<NativeHeap> | null {
    return this.flag(UNRESTRICTED_UNKNOWN_HEAPS) ? null : (this.rare?.unknownHeaps ?? emptyHeaps)
  }
  set unknownHeaps(own: Set<NativeHeap> | null) {
    this.setFlag(UNRESTRICTED_UNKNOWN_HEAPS, own === null)
    if (own !== null && (own !== emptyHeaps || this.rare !== null)) this.own().unknownHeaps = own
  }
  private own(): OriginCellRare {
    return (this.rare ??= {
      unknownHeaps: undefined,
      documents: emptyDocuments,
      arrayViews: emptyArrayViews,
      descriptorSnapshots: emptyDescriptorSnapshots,
      fieldViews: emptyFieldViews,
      escapeAbsorbed: undefined,
      unknownReason: undefined,
      escapeReason: undefined
    })
  }
  /** Whether any rare part was ever made: without one, every rare set reads empty. */
  hasRare(): boolean {
    return this.rare !== null
  }
  get watched(): boolean {
    return this.flag(WATCHED)
  }
  set watched(on: boolean) {
    this.setFlag(WATCHED, on)
  }
  get queued(): boolean {
    return this.flag(QUEUED)
  }
  set queued(on: boolean) {
    this.setFlag(QUEUED, on)
  }
  get forwardPending(): boolean {
    return this.flag(FORWARD_PENDING)
  }
  set forwardPending(on: boolean) {
    this.setFlag(FORWARD_PENDING, on)
  }
  get documentInstalled(): boolean {
    return this.flag(DOCUMENT_INSTALLED)
  }
  set documentInstalled(on: boolean) {
    this.setFlag(DOCUMENT_INSTALLED, on)
  }
  get documentBlocked(): boolean {
    return this.flag(DOCUMENT_BLOCKED)
  }
  set documentBlocked(on: boolean) {
    this.setFlag(DOCUMENT_BLOCKED, on)
  }
  get unknown(): boolean {
    return this.flag(UNKNOWN)
  }
  set unknown(on: boolean) {
    this.setFlag(UNKNOWN, on)
  }
  get escaped(): boolean {
    return this.flag(ESCAPED)
  }
  set escaped(on: boolean) {
    this.setFlag(ESCAPED, on)
  }
  get logicalReceiver(): boolean {
    return this.flag(LOGICAL_RECEIVER)
  }
  set logicalReceiver(on: boolean) {
    this.setFlag(LOGICAL_RECEIVER, on)
  }
  get dynamicReceiver(): boolean {
    return this.flag(DYNAMIC_RECEIVER)
  }
  set dynamicReceiver(on: boolean) {
    this.setFlag(DYNAMIC_RECEIVER, on)
  }
  get ignoresLogicalReceiver(): boolean {
    return this.flag(IGNORES_LOGICAL_RECEIVER)
  }
  set ignoresLogicalReceiver(on: boolean) {
    this.setFlag(IGNORES_LOGICAL_RECEIVER, on)
  }
  get documents(): Map<string, Representation> {
    return this.rare?.documents ?? emptyDocuments
  }
  installDocuments(own: Map<string, Representation>): void {
    this.own().documents = own
  }
  /** Possible installed array callbacks survive unknown/mixed aliases too. */
  get arrayViews(): Set<string> {
    return this.rare?.arrayViews ?? emptyArrayViews
  }
  installArrayViews(own: Set<string>): void {
    this.own().arrayViews = own
  }
  get descriptorSnapshots(): Set<IrValueId> {
    return this.rare?.descriptorSnapshots ?? emptyDescriptorSnapshots
  }
  installDescriptorSnapshots(own: Set<IrValueId>): void {
    this.own().descriptorSnapshots = own
  }
  /** Installed readers can retain an allocation while changing its access protocol. */
  get fieldViews(): Set<ConversionNodeId> {
    return this.rare?.fieldViews ?? emptyFieldViews
  }
  installFieldViews(own: Set<ConversionNodeId>): void {
    this.own().fieldViews = own
  }
  /**
   * How many of each escaped alias target's `escapeSources` this cell has
   * already absorbed. The set only grows, so an unchanged size means nothing
   * new to absorb: re-walking every target's whole set on every pop was nearly a
   * third of a large program's compile time.
   */
  get escapeAbsorbed(): Map<OriginCell, number> | undefined {
    return this.rare?.escapeAbsorbed
  }
  set escapeAbsorbed(own: Map<OriginCell, number> | undefined) {
    this.own().escapeAbsorbed = own
  }
  get unknownReason(): string | undefined {
    return this.rare?.unknownReason
  }
  set unknownReason(reason: string | undefined) {
    this.own().unknownReason = reason
  }
  get escapeReason(): string | undefined {
    return this.rare?.escapeReason
  }
  set escapeReason(reason: string | undefined) {
    this.own().escapeReason = reason
  }
}

/**
 * The cells with an edge into one cell: none, the one cell itself, a list of
 * up to eight in insertion order, or a `Set` from the ninth. Most cells with
 * an incoming edge have one and nearly all the rest two to four, where a
 * `Set` cost several times its members.
 */
type IncomingCells = OriginCell | OriginCell[] | Set<OriginCell> | null
const incomingListLimit = 8
const incomingAdd = (to: OriginCell, from: OriginCell): void => {
  const current = to.incoming
  if (current === null) to.incoming = from
  else if (current instanceof OriginCell) {
    if (current !== from) to.incoming = [current, from]
  } else if (current instanceof Set) current.add(from)
  else {
    // The Set arm is tested first: `Array.isArray` narrows this union to
    // `any[]`, and a Set built from those elements was a keyed collection
    // recovered from untyped values.
    const list: readonly OriginCell[] = current
    if (list.includes(from)) return
    if (list.length < incomingListLimit) {
      const next = new Array<OriginCell>(list.length + 1)
      for (let at = 0; at < list.length; at++) next[at] = list[at]!
      next[list.length] = from
      to.incoming = next
    } else to.incoming = new Set<OriginCell>([...list, from])
  }
}
const incomingEach = (cell: OriginCell, visit: (incoming: OriginCell) => void): void => {
  const current = cell.incoming
  if (current === null) return
  if (current instanceof OriginCell) visit(current)
  else if (current instanceof Set) for (const incoming of current) visit(incoming)
  else for (const incoming of current) visit(incoming)
}
const edgeGet = (from: OriginCell, to: OriginCell): readonly NativeHeap[] | null | undefined => {
  const edges = from.edges
  return edges instanceof OriginCell ? (edges === to ? null : undefined) : edges.get(to)
}
const edgeHas = (from: OriginCell, to: OriginCell): boolean => {
  const edges = from.edges
  return edges instanceof OriginCell ? edges === to : edges.has(to)
}
const edgeSet = (from: OriginCell, to: OriginCell, allowed: readonly NativeHeap[] | null): void => {
  const edges = from.edges
  if (edges instanceof OriginCell) {
    if (edges === to && allowed === null) return
    const own = new CellMap<OriginCell, readonly NativeHeap[] | null>()
    own.set(edges, null)
    own.set(to, allowed)
    from.edges = own
  } else if (edges === emptyCellMap) {
    if (allowed === null) from.edges = to
    else from.edges = new CellMap<OriginCell, readonly NativeHeap[] | null>().set(to, allowed)
  } else edges.set(to, allowed)
}
/** `CellMap`'s iteration without a generator, its first `skip` entries left out (`CellSet`'s own iteration, as `forEachEdge` does). */
const forEachCellMapEntry = <K, V>(map: CellMap<K, V>, visit: (key: K, value: V) => void, skip: number): void => {
  const entries = map.entries
  if (entries !== null) {
    let index = 0
    for (const [key, value] of entries) if (index++ >= skip) visit(key, value)
    return
  }
  if (map.key === absent) return
  if (skip === 0) visit(map.key, map.value as V)
  const grown = map.entriesNow()
  if (grown === null) return
  let skipped = false
  for (const [key, value] of grown) {
    if (skipped) visit(key, value)
    skipped = true
  }
}
/** `edgesOf` without a generator: the same edges, in the same order, an edge added while this runs visited too. */
const forEachEdge = (cell: OriginCell, visit: (target: OriginCell, allowed: readonly NativeHeap[] | null) => void): void => {
  const edges = cell.edges
  if (!(edges instanceof OriginCell)) {
    forEachCellMapEntry(edges, visit, 0)
    return
  }
  visit(edges, null)
  const grown = cell.edges
  if (grown instanceof OriginCell || grown === emptyCellMap) return
  forEachCellMapEntry(grown, visit, 1)
}

interface NativeHeap {
  /** Internal proxy slots are not ordinary source property names. */
  readonly proxy?: true
  readonly declaration: DeclarationId | null
  readonly fields: Map<string, { readonly cell: OriginCell; readonly representation: Representation }>
  /**
   * The `heapEpoch` at this heap's last change of what a slot effect can
   * answer; absent while it never changed (`resumedHeapLinkFrom`).
   */
  stamp?: number
  readonly layoutKey: string | null
  /** Absent on the external summary; local allocations share only its layout. */
  readonly template?: NativeHeap
  valid: boolean
}

export interface NativeCallableFlow {
  /** Complete identity families, independent of whether a composed adapter is
   * executable as the original physical frame. No unknown arm is omitted. */
  readonly callableIdentityOrigins: ReadonlyMap<IrValueId, readonly FunctionId[]>
  /** Actual publications of each native Function identity, including through
   * containers. Null denotes an external or implicit entry without a source operation. */
  readonly callablePublications: ReadonlyMap<FunctionId, ReadonlySet<IrOperation | null>>
  /** Returns in bodies whose complete entry domain stays native and closed. */
  readonly closedCallableReturns: ReadonlySet<IrOperation>
  /** Own definitions that transport a Function into a tracked native record slot. */
  readonly closedCallableFieldInstallations?: ReadonlySet<IrOperation>
  /** Every normal source installs the same original declared-any Document entry protocol. */
  readonly nativeDocumentEntryValues?: ReadonlyMap<IrValueId, { readonly entry: Representation; readonly views: readonly string[] }>
  readonly nativeDocumentArrayEntryValues?: ReadonlyMap<IrValueId, NativeDocumentArrayEntry>
  /** Potential live storage, not a proof that every source has that protocol. */
  readonly nativeArrayViewValues?: ReadonlySet<IrValueId>
  /** Exact installed root recipes, retained for original storage consumers. */
  readonly nativeArrayViewOrigins?: ReadonlyMap<IrValueId, readonly ConversionNode[]>
  readonly nativeDescriptorSnapshotValues?: ReadonlyMap<IrValueId, readonly IrValueId[]>
  readonly nativeDescriptorSnapshotOpenValues?: ReadonlySet<IrValueId>
  readonly nativeFieldViewOrigins?: ReadonlyMap<IrValueId, readonly ConversionNodeId[]>
  /** A guarded property observation selects original allocation descriptors,
   * rather than changing the carrier-wide mutable storage bound. */
  readonly nativeFieldOperationStorageValues?: ReadonlyMap<IrOperation, ReadonlyMap<string, readonly NativeFieldStorageDomain[]>>
  /** Installed physical descriptors; independent of mutable Function implementation provenance. */
  readonly nativeFieldViewStorageValues: ReadonlyMap<IrValueId, ReadonlyMap<string, readonly NativeFieldStorageDomain[]>>
  /** Receivers of a runtime-keyed store whose every allocation has a certified home for an undeclared key (`nativeFieldViewOpenWriteHomesOf`). */
  readonly nativeFieldViewOpenWriteValues?: ReadonlySet<IrValueId>
  /** Stores of a named key a view forwards to a source that does not declare it (`nativeFieldViewForwardedWriteKey`). */
  readonly nativeFieldViewForwardedWrites?: ReadonlySet<string>
  /** A static key no installed descriptor of the value's live carrier names (`NativeFieldViewDomains.absentRoutesOf`). */
  readonly nativeFieldViewAbsentRoutesOf?: (receiver: IrValueId, key: string | null) => readonly NativeFieldStorageDomain[] | null
  /** Complete physical data-slot carriers of the same native allocation/alias census. */
  readonly nativeFieldStorageValues: ReadonlyMap<IrValueId, ReadonlyMap<string, readonly Representation[]>>
  readonly nativeFieldMethodValues: ReadonlyMap<IrValueId, ReadonlyMap<string, Representation>>
  readonly nativeAccessorStorageValues: ReadonlyMap<
    IrValueId,
    ReadonlyMap<string, readonly { readonly read: Representation; readonly write: Representation | null }[]>
  >
  readonly callables: ReadonlyMap<IrValueId, CallCalleeIdentity>
  /** Includes every implicit or unmodeled entry; only closed, uninvoked allocations are absent. */
  readonly enteredBodies: ReadonlySet<PhysicalBodyId>
  /** Positive invocation-protocol provenance, transported through the same native SSA and heap edges as function identity. */
  readonly logicalReceiverValues: ReadonlySet<IrValueId>
  readonly dynamicReceiverValues: ReadonlySet<IrValueId>
  /** Exact source bodies and admitted adapters whose complete receiver origin family ignores logical this. */
  readonly ignoredLogicalReceiverValues: ReadonlySet<IrValueId>
}

/**
 * Flow-insensitive native field provenance. A field write contributes
 * every implementation it can store; it never establishes an immutable-field
 * fact. Unknown calls and publications poison the affected heap, including
 * functions written there in a later solver round. Calls are resolved from
 * allocator identities before treating still-unresolved entries as external.
 *
 * This authority does not consume reflection demand: it proves the origins
 * which that demand needs. Unsupported transports fail closed. In particular,
 * an arbitrary matching callable signature is never an implementation source.
 */
const ownedOperationKinds: ReadonlySet<IrOperation['kind']> = new Set<IrOperation['kind']>([
  'get',
  'set',
  'define-own-property',
  'receiver',
  'return',
  'super-initialize'
])

type EntryWrites = Map<IrBlockId, Map<DeclarationId, readonly IrValueId[] | null>>
interface BindingRevision {
  entry: IrBlockId
  inputs: (DeclarationId | IrBlockId | IrValueId | boolean | number)[]
  reads: Map<IrValueId, readonly IrValueId[]>
  predecessors: Map<IrBlockId, IrBlockId[]>
  stores: Map<IrBlockId, Map<DeclarationId, IrValueId>>
  answers: EntryWrites
}
const bindingRevisions = new WeakMap<ReadonlyMap<DeclarationId, BindingPlacement>, Map<PhysicalBodyId, BindingRevision>>()

// An unchanged entry and successor sequence imply the same reachable blocks
// in the same order. Boolean operation tags and numeric successor counts
// delimit the ID stream, including blocks with no tracked operations.
const sameBindingInputs = (body: IrBody, prior: BindingRevision, tracked: (id: DeclarationId) => boolean): boolean => {
  const { inputs } = prior
  let index = 0
  for (const id of prior.stores.keys()) {
    const block = body.blocks.get(id)
    if (!block) return false
    for (const op of block.operations) {
      if ((op.kind !== 'binding-read' && op.kind !== 'binding-write') || !tracked(op.declaration)) continue
      if (inputs[index++] !== (op.kind === 'binding-read') || inputs[index++] !== op.declaration) return false
      if (inputs[index++] !== (op.kind === 'binding-read' ? op.result.id : op.value.value)) return false
    }
    const next = successorsOfTerminator(block.terminator)
    if (inputs[index++] !== next.length) return false
    for (const successor of next) if (inputs[index++] !== successor) return false
  }
  return index === inputs.length
}

// Only the ordered incoming edges and last store on each path can affect
// an entry query. Keep IDs only, and publish just the queries still in use.
const invalidateBindingEntries = (body: IrBody, prior: BindingRevision, next: BindingRevision): void => {
  const changedEdges = new Set<IrBlockId>()
  const changedStores = new Map<DeclarationId, Set<IrBlockId>>()
  const change = (block: IrBlockId, declaration: DeclarationId): void => {
    let pending = changedStores.get(declaration)
    if (!pending) changedStores.set(declaration, (pending = new Set()))
    for (const id of successorsOfTerminator(body.blocks.get(block)!.terminator)) pending.add(id)
  }
  for (const [id, stores] of next.stores) {
    const before = prior.predecessors.get(id) ?? []
    const after = next.predecessors.get(id) ?? []
    if (before.length !== after.length || before.some((p, i) => p !== after[i])) changedEdges.add(id)
    const old = prior.stores.get(id)
    for (const [key, value] of stores) if (old?.get(key) !== value) change(id, key)
    if (old) for (const key of old.keys()) if (!stores.has(key)) change(id, key)
  }
  for (const id of changedEdges) {
    prior.answers.delete(id)
    for (const child of successorsOfTerminator(body.blocks.get(id)!.terminator)) changedEdges.add(child)
  }
  for (const [key, pending] of changedStores) {
    for (const id of pending) {
      prior.answers.get(id)?.delete(key)
      // The entry can change even when a write kills the change on exit.
      if (next.stores.get(id)?.has(key) || id === body.entry || changedEdges.has(id)) continue
      for (const child of successorsOfTerminator(body.blocks.get(id)!.terminator)) pending.add(child)
    }
  }
}

/**
 * Reaching definitions for private lexical cells, keyed by the read result.
 * An ordinary CFG edge carries the current store around a loop just as it
 * does through a branch. A path reaching entry without a store keeps that
 * read open, as do shared cells and bodies with implicit resume edges.
 */
export const exactReachingBindingWritesOf = (
  bodies: readonly IrBody[],
  placements: ReadonlyMap<DeclarationId, BindingPlacement>
): ReadonlyMap<IrValueId, readonly IrValueId[]> => {
  const owners = new Map<DeclarationId, IrBody | null>()
  const shared = new Set<DeclarationId>()
  for (const body of bodies) {
    for (const declaration of body.facts?.capturedDeclarations ?? []) shared.add(declaration)
    for (const declaration of body.facts?.boxed ?? []) shared.add(declaration)
    for (const block of body.blocks.values())
      for (const operation of block.operations) {
        if (operation.kind !== 'binding-read' && operation.kind !== 'binding-write' && operation.kind !== 'binding-renew') continue
        if (operation.kind === 'binding-renew') shared.add(operation.declaration)
        const owner = owners.get(operation.declaration)
        if (owner === undefined) owners.set(operation.declaration, body)
        else if (owner !== body) owners.set(operation.declaration, null)
      }
  }
  const previous = bindingRevisions.get(placements)
  const revisions = new Map<PhysicalBodyId, BindingRevision>()
  bindingRevisions.set(placements, revisions)
  const exact = new Map<IrValueId, readonly IrValueId[]>()
  bodyLoop: for (const body of bodies) {
    if (body.tryRegions.length > 0 || (body.iteratorCloseRegions?.length ?? 0) > 0) continue
    if (body.generator || body.async || body.generatorPrologueBoundary) continue
    const tracked = (declaration: DeclarationId): boolean => {
      const storage = placements.get(declaration)?.storage.kind
      return (storage === 'local' || storage === 'region') && owners.get(declaration) === body && !shared.has(declaration)
    }
    const prior = previous?.get(body.owner)
    const reusable = prior?.entry === body.entry ? prior : undefined
    if (reusable && sameBindingInputs(body, reusable, tracked)) {
      revisions.set(body.owner, reusable)
      for (const [id, writes] of reusable.reads) exact.set(id, writes)
      continue
    }
    const inputs: BindingRevision['inputs'] = []
    const reachable = new Set([body.entry])
    const predecessors = new Map<IrBlockId, IrBlockId[]>()
    const stores = new Map<IrBlockId, Map<DeclarationId, IrValueId>>()
    for (const id of reachable) {
      const block = body.blocks.get(id)
      if (!block) continue bodyLoop
      const last = new Map<DeclarationId, IrValueId>()
      for (const operation of block.operations) {
        if (operation.kind === 'binding-write' && tracked(operation.declaration)) {
          last.set(operation.declaration, operation.value.value)
          inputs.push(false, operation.declaration, operation.value.value)
        } else if (operation.kind === 'binding-read' && tracked(operation.declaration))
          inputs.push(true, operation.declaration, operation.result.id)
      }
      stores.set(id, last)
      const successors = successorsOfTerminator(block.terminator)
      inputs.push(successors.length)
      for (const next of successors) {
        inputs.push(next)
        reachable.add(next)
        const incoming = predecessors.get(next)
        if (incoming) incoming.push(id)
        else predecessors.set(next, [id])
      }
    }
    const revision: BindingRevision = { entry: body.entry, inputs, reads: new Map(), predecessors, stores, answers: new Map() }
    revisions.set(body.owner, revision)
    const solveReachingWrites = (block: IrBlockId, declaration: DeclarationId): readonly IrValueId[] | null => {
      const pending = new Set(predecessors.get(block))
      const writes = new Set<IrValueId>()
      for (const predecessor of pending) {
        const held = stores.get(predecessor)?.get(declaration)
        if (held !== undefined) writes.add(held)
        else if (predecessor === body.entry) return null
        else {
          for (const previous of predecessors.get(predecessor) ?? []) pending.add(previous)
        }
      }
      return writes.size === 0 ? null : [...writes]
    }
    const reachingAtEntry = (block: IrBlockId, declaration: DeclarationId): readonly IrValueId[] | null => {
      if (block === body.entry) return null
      if (!revision.answers.size && reusable) invalidateBindingEntries(body, reusable, revision)
      let cache = revision.answers.get(block)
      if (!cache) revision.answers.set(block, (cache = new Map()))
      if (cache.has(declaration)) return cache.get(declaration) ?? null
      const saved = reusable?.answers.get(block)?.get(declaration)
      const result = saved === undefined ? solveReachingWrites(block, declaration) : saved
      cache.set(declaration, result)
      return result
    }
    for (const id of reachable) {
      const latest = new Map<DeclarationId, IrValueId>()
      for (const operation of body.blocks.get(id)!.operations) {
        if (operation.kind === 'binding-write' && tracked(operation.declaration)) latest.set(operation.declaration, operation.value.value)
        else if (operation.kind === 'binding-read' && tracked(operation.declaration)) {
          const local = latest.get(operation.declaration)
          const reaching = local === undefined ? reachingAtEntry(id, operation.declaration) : [local]
          if (reaching !== null) {
            revision.reads.set(operation.result.id, reaching)
            exact.set(operation.result.id, reaching)
          }
        }
      }
    }
  }
  return exact
}

/** The cited field-view conversions and every recipe they depend on. */
const flowViewNodesOf = (
  bodies: readonly IrBody[],
  conversions: (Pick<ConversionCensus, 'nodeById'> & Partial<Pick<ConversionCensus, 'nodeFor'>>) | undefined,
  programConversions: readonly ProgramConversionRecipe[] | undefined
): readonly ConversionNode[] => {
  const citedViewNodes = bodies
    .flatMap((body) => nativeFieldViewBodyCitationsOf(body).map((id) => conversions?.nodeById(id)))
    .filter((node): node is ConversionNode => node !== null && node !== undefined)
  for (const recipe of programConversions ?? [])
    if (conversions?.nodeById(recipe.conversion.id) === recipe.conversion) citedViewNodes.push(recipe.conversion)
  return [...recipeClosureOf(citedViewNodes, conversions?.nodeById).values()]
}

type FieldFlowDeriver = Pick<RepresentationDeriver, 'layoutOf'> & Partial<Pick<RepresentationDeriver, 'derive'>>

const computeNativeCallableFlow = (
  bodies: readonly IrBody[],
  placements: ReadonlyMap<DeclarationId, BindingPlacement>,
  classes: ReadonlyMap<DeclarationId, ClassLayout>,
  conversions?: Pick<ConversionCensus, 'nodeById'> & Partial<Pick<ConversionCensus, 'nodeFor'>>,
  trace?: (read: Extract<IrOperation, { kind: 'get' }>, reason: string) => void,
  deriver?: FieldFlowDeriver | null,
  programConversions?: readonly ProgramConversionRecipe[],
  constructionTopology?: readonly IrBody[]
): NativeCallableFlow =>
  solveNativeCallableFlow(
    flowViewNodesOf(bodies, conversions, programConversions),
    bodies,
    placements,
    classes,
    conversions,
    trace,
    deriver,
    constructionTopology
  )

/** The set size from which `settle` resumes an edge's propagation instead of repeating it. */
const PROGRESS_FROM = 8
/** How far one edge has handed on its source cell's sets, and the filter it did so under. */
/** How far a slot effect has linked its receiver's slots, and the heap epoch it did so under (`resumedLinkFrom`). */
interface SlotLinkProgress {
  done: number
  epoch: number
}
interface EdgeProgress {
  functions: number
  heaps: number
  allowed: readonly NativeHeap[] | null
  viewed: boolean
}

const solveNativeCallableFlow = (
  viewNodes: readonly ConversionNode[],
  bodies: readonly IrBody[],
  placements: ReadonlyMap<DeclarationId, BindingPlacement>,
  classes: ReadonlyMap<DeclarationId, ClassLayout>,
  conversions?: Pick<ConversionCensus, 'nodeById'> & Partial<Pick<ConversionCensus, 'nodeFor'>>,
  trace?: (read: Extract<IrOperation, { kind: 'get' }>, reason: string) => void,
  deriver?: FieldFlowDeriver | null,
  constructionTopology?: readonly IrBody[]
): NativeCallableFlow => {
  const propertyLayoutCache = new Map<string, boolean>()
  const nativePropertyLayoutOf = (representation: Representation): boolean =>
    hasNativePropertyLayout(representation, deriver ?? null, classes, new Set<string>(), propertyLayoutCache)
  const cells: OriginCell[] = []
  const pendingCells: OriginCell[] = []
  const nextSweep: OriginCell[] = []
  let sweepIndex: number | null = null
  let revision = 0
  // Bumped whenever an existing heap changes what `slotsOf` can answer: it
  // loses validity, gains a field, or becomes an ordinary allocation.
  let heapEpoch = 0
  // Set when a heap selection consulted a presence guard, which reads cells
  // other than the receiver; see `heapEffect`.
  let presenceConsulted = false
  // Set when an effect read what no version tracks (`escapedHeaps`) or must
  // see cells that do not exist yet: such a run is never replayed from memory.
  let replayUnsafe = false
  // While an effect runs, the cells its presence guards read and the version
  // each was read at (`heapEffect`); null outside an effect.
  let presenceReads: OriginCell[] | null = null
  const presenceReadVersions: number[] = []
  const presenceRead = (cell: OriginCell): void => {
    if (presenceReads === null) return
    presenceReads.push(cell)
    presenceReadVersions.push(cell.version)
  }
  // Preserve the old sweep's cell order, including its backwards edges, while
  // visiting only changed cells. This also preserves closed-family ordering.
  const pushCell = (cell: OriginCell): void => {
    let index = pendingCells.length
    pendingCells.push(cell)
    while (index > 0) {
      const parent = (index - 1) >>> 1
      if (pendingCells[parent]!.index <= cell.index) break
      pendingCells[index] = pendingCells[parent]!
      index = parent
    }
    pendingCells[index] = cell
  }
  const popCell = (): OriginCell => {
    const first = pendingCells[0]!
    const last = pendingCells.pop()!
    if (pendingCells.length > 0) {
      let index = 0
      for (;;) {
        const left = index * 2 + 1
        if (left >= pendingCells.length) break
        const right = left + 1
        const child = right < pendingCells.length && pendingCells[right]!.index < pendingCells[left]!.index ? right : left
        if (last.index <= pendingCells[child]!.index) break
        pendingCells[index] = pendingCells[child]!
        index = child
      }
      pendingCells[index] = last
    }
    first.queued = false
    return first
  }
  const schedule = (cell: OriginCell): void => {
    if (cell.queued) return
    cell.queued = true
    if (sweepIndex !== null && cell.index <= sweepIndex) nextSweep.push(cell)
    else pushCell(cell)
  }
  const callQueue = new DirtyQueue()
  const effectQueue = new DirtyQueue()
  const cellWatchers = new Map<OriginCell, { readonly calls: Set<number>; readonly effects: Set<number> }>()
  const watchersOf = (cell: OriginCell): { readonly calls: Set<number>; readonly effects: Set<number> } => {
    let watchers = cellWatchers.get(cell)
    if (watchers === undefined) {
      cellWatchers.set(cell, (watchers = { calls: new Set<number>(), effects: new Set<number>() }))
      cell.watched = true
    }
    return watchers
  }
  const changed = (cell: OriginCell, change: 'payload' | 'callee' | 'escape' = 'payload'): void => {
    revision++
    cell.version++
    if (change !== 'escape') cell.forwardPending = true
    schedule(cell)
    if (cell.watched) {
      const watchers = cellWatchers.get(cell)!
      // Invocations observe only the function set and the first unknown
      // origin. Heap stores and publications travel over installed links.
      if (change === 'callee') for (const index of watchers.calls) callQueue.mark(index)
      for (const index of watchers.effects) effectQueue.mark(index)
    }
  }
  const blockDocument = (cell: OriginCell): void => {
    if (!cell.documentInstalled && !cell.documentBlocked) {
      cell.documentBlocked = true
      changed(cell)
    }
  }
  const addFunction = (cell: OriginCell, id: FunctionId): void => {
    blockDocument(cell)
    if (cell.functions.has(id)) return
    ownCellSet(cell.functions, emptyFunctionCells, (own) => (cell.functions = own)).add(id)
    changed(cell, 'callee')
  }
  // How many of a cell's functions and heaps each of its edges has already
  // handed on (`settle`), kept only for a cell whose sets reach
  // `PROGRESS_FROM`: below that a full pass costs less than the entry.
  const edgeProgress = new Map<OriginCell, Map<OriginCell, EdgeProgress>>()
  const edgeProgressOf = (cell: OriginCell, target: OriginCell, allowed: readonly NativeHeap[] | null, viewed: boolean): EdgeProgress => {
    let byTarget = edgeProgress.get(cell)
    if (byTarget === undefined) edgeProgress.set(cell, (byTarget = new Map<OriginCell, EdgeProgress>()))
    let progress = byTarget.get(target)
    if (progress === undefined) byTarget.set(target, (progress = { functions: 0, heaps: 0, allowed, viewed }))
    else if (progress.allowed !== allowed || progress.viewed !== viewed) {
      // A widened filter or a newly viewed cell admits heaps it refused.
      progress.heaps = 0
      progress.allowed = allowed
      progress.viewed = viewed
    }
    return progress
  }
  const addHeap = (cell: OriginCell, heap: NativeHeap): void => {
    if (cell.heaps.has(heap)) return
    ownCellSet(cell.heaps, emptyHeapCells, (own) => (cell.heaps = own)).add(heap)
    changed(cell)
  }
  const markUnknown = (cell: OriginCell, reason?: string, admitted?: readonly NativeHeap[], installedDocumentSource = false): void => {
    if (!installedDocumentSource && !cell.documentInstalled && !cell.documentBlocked) {
      cell.documentBlocked = true
      changed(cell)
    }
    if (!cell.unknown) {
      cell.unknown = true
      cell.unknownHeaps = admitted === undefined ? null : new Set(admitted)
      changed(cell, 'callee')
    } else if (cell.unknownHeaps !== null) {
      if (admitted === undefined) {
        cell.unknownHeaps = null
        changed(cell)
      } else
        for (const heap of admitted)
          if (!cell.unknownHeaps.has(heap)) {
            cell.unknownHeaps.add(heap)
            changed(cell)
          }
    }
    if (trace && reason !== undefined) cell.unknownReason ??= reason
  }
  const markEscaped = (cell: OriginCell, reason?: string, sources: Iterable<IrOperation | null> = [null]): void => {
    // One reschedule per call, not one per new source: nothing pops between
    // them, so every repeat was already a no-op on a queued cell.
    let grew = !cell.escaped
    cell.escaped = true
    for (const source of sources)
      if (!cell.escapeSources.has(source)) {
        ownSourceSet(cell.escapeSources, emptySourceSet, cell, (own) => (cell.escapeSources = own)).add(source)
        grew = true
      }
    if (grew) {
      changed(cell, 'escape')
      incomingEach(cell, schedule)
    }
    if (trace && reason !== undefined) cell.escapeReason ??= reason
  }
  const absorbEscape = (cell: OriginCell, target: OriginCell): void => {
    // The absorbed sources are read for one thing: `callablePublications`,
    // the publications of the FUNCTIONS a cell holds. A cell holding none needs
    // only the flag. Copying every escaped target's whole source list into
    // every aliasing cell regardless kept a set of publication sites per cell
    // per program -- gigabytes on a large program, and its out-of-memory. A
    // cell that later gains a function is `changed` (`addFunction`), so it is
    // processed again and absorbs from the start (`escapeAbsorbed` is only
    // recorded below, once it has).
    if (cell.functions.size === 0) {
      if (!cell.escaped) {
        cell.escaped = true
        changed(cell, 'escape')
        incomingEach(cell, schedule)
      }
      if (trace && target.escapeReason !== undefined) cell.escapeReason ??= target.escapeReason
      return
    }
    const list = target.escapeSources
    const from = cell.escapeAbsorbed?.get(target) ?? 0
    if (from === list.size && cell.escaped) {
      if (trace && target.escapeReason !== undefined) cell.escapeReason ??= target.escapeReason
      return
    }
    // Exactly `markEscaped(cell, reason, target.escapeSources)`: every source
    // before `from` is already in this cell, so only the tail can add one,
    // and it adds them in the same order.
    let grew = !cell.escaped
    cell.escaped = true
    const held = cell.escapeSources
    if (list.size > from && held === emptySourceSet && from === 0) {
      // Nothing of its own yet: the target's members now, as a view.
      cell.escapeSources = list.view()
      grew = true
    } else if (list.size > from && held.owner === null && held.list !== null && held.list === list.list && held.limit === from) {
      // A view holding exactly the list's first `from` members takes the
      // next ones: the list holds each once, so none of them is in it yet.
      held.limit = list.size
      grew = true
    } else
      for (let at = from; at < list.size; at++) {
        const source = list.at(at)
        if (!cell.escapeSources.has(source)) {
          ownSourceSet(cell.escapeSources, emptySourceSet, cell, (own) => (cell.escapeSources = own)).add(source)
          grew = true
        }
      }
    if (grew) {
      changed(cell, 'escape')
      incomingEach(cell, schedule)
    }
    if (trace && target.escapeReason !== undefined) cell.escapeReason ??= target.escapeReason
    ;(cell.escapeAbsorbed ??= new Map<OriginCell, number>()).set(target, list.size)
  }
  const markLogicalReceiver = (cell: OriginCell, dynamic = false): void => {
    if (!cell.logicalReceiver) {
      cell.logicalReceiver = true
      changed(cell)
    }
    if (dynamic && !cell.dynamicReceiver) {
      cell.dynamicReceiver = true
      changed(cell)
    }
  }
  const markIgnoredLogicalReceiver = (cell: OriginCell): void => {
    if (!cell.ignoresLogicalReceiver) {
      cell.ignoresLogicalReceiver = true
      changed(cell)
    }
  }
  const fresh = (): OriginCell => {
    const cell = new OriginCell(cells.length)
    cells.push(cell)
    return cell
  }
  const values = new ValueTable<OriginCell>(true)
  const value = (id: IrValueId): OriginCell => {
    const found = values.get(id)
    if (found) return found
    const cell = fresh()
    values.set(id, cell)
    return cell
  }
  const bindings = new Map<DeclarationId, OriginCell>()
  const binding = (id: DeclarationId): OriginCell => {
    const found = bindings.get(id)
    if (found) return found
    const cell = fresh()
    bindings.set(id, cell)
    return cell
  }
  const classHeaps = new Map<DeclarationId, NativeHeap>()
  const recordHeaps = new Map<string, NativeHeap>()
  const arrayHeaps = new Map<string, NativeHeap>()
  const dictionaryHeaps = new Map<string, NativeHeap>()
  const callableMapHeaps = new Map<string, NativeHeap>()
  const proxyHeaps = new Map<string, NativeHeap>()
  // Every compiled allocation of each proxy carrier, keyed by the carrier's summary heap.
  const proxyAllocations = new Map<NativeHeap, NativeHeap[]>()
  let proxyHoldersSettled = false
  const recordViews = new WeakMap<Representation, NativeHeap>()
  const adaptedFrames = new Map<string, Map<string, NativeCallableEntryReceiver>>()
  const transportsCallablePrefix = (from: Representation, to: Representation, node: ConversionNode | null | undefined): boolean => {
    const receiver = nativeCallableEntryReceiverOf(from, to, node)
    if (receiver === null) return false
    const source = abiKey(abiOfCallee(from)!)
    const target = abiKey(abiOfCallee(to)!)
    const targets = adaptedFrames.get(source) ?? new Map<string, NativeCallableEntryReceiver>()
    targets.set(target, receiver === 'logical' || targets.get(target) === 'logical' ? 'logical' : 'physical')
    adaptedFrames.set(source, targets)
    return true
  }
  const adaptedReceiverOf = (source: CallableAbi, target: CallableAbi): NativeCallableEntryReceiver | null => {
    const destination = abiKey(target)
    const pending: [string, NativeCallableEntryReceiver][] = [[abiKey(source), 'physical']]
    const visited = new Set<string>()
    for (let index = 0; index < pending.length; index++) {
      const [current, receiver] = pending[index]!
      if (visited.has(current)) continue
      visited.add(current)
      const frames = adaptedFrames.get(current)
      if (frames !== undefined)
        for (const [next, entry] of frames) {
          const forwarded = receiver === 'logical' || entry === 'logical' ? 'logical' : 'physical'
          if (next === destination) return forwarded
          pending.push([next, forwarded])
        }
    }
    return null
  }
  const methodFallback = (declaration: DeclarationId, key: string): FunctionId | null => {
    if (!classMethodOverrideOf(classes, declaration, key) || classPrototypeMethodMutableOf(classes, declaration, key)) return null
    const member = classMemberOf(classes, declaration, key)
    return member?.kind === 'method' ? member.method.callable : null
  }
  for (const layout of classes.values()) {
    const slots = new Map<string, { readonly cell: OriginCell; readonly representation: Representation }>()
    for (const field of layout.nativeStorage?.fields ?? []) {
      const cell = fresh()
      const fallback = methodFallback(layout.declaration, field.key)
      if (fallback) {
        addFunction(cell, fallback)
        const member = classMemberOf(classes, layout.declaration, field.key)
        const source = member?.kind === 'method' ? member.method.representation : undefined
        if (source && conversions?.nodeFor) transportsCallablePrefix(source, field.value, conversions.nodeFor(source, field.value))
      }
      slots.set(field.key, { cell, representation: field.value })
    }
    classHeaps.set(layout.declaration, { declaration: layout.declaration, fields: slots, layoutKey: null, valid: true })
  }
  const operations = bodies.flatMap((body) => [...body.blocks.values()].flatMap((block) => [...block.operations, block.terminator]))
  const reachingBindingWrites = exactReachingBindingWritesOf(bodies, placements)
  let constructorMutations: NativeConstructorMutations | null = null
  const constructorMutationsOf = (): NativeConstructorMutations => (constructorMutations ??= nativeConstructorMutationsOf(operations))
  const staticSlots = censusClassStaticFieldSlots(bodies, classes)
  const staticHeaps = new Map<DeclarationId, NativeHeap>(
    [...staticSlots.slots].map(([declaration, slots]) => [
      declaration,
      {
        declaration: null,
        layoutKey: `constructor-static:${declaration}`,
        valid: true,
        fields: new Map([...slots].map(([key, representation]) => [key, { cell: fresh(), representation }]))
      }
    ])
  )
  const constructorHeapsOf = (declaration: DeclarationId): readonly NativeHeap[] => {
    const found = new Set<NativeHeap>()
    const walked = new Set<DeclarationId>()
    let current: DeclarationId | null = declaration
    while (current !== null && !walked.has(current)) {
      walked.add(current)
      const heap = staticHeaps.get(staticStorageOwnerOf(classes, current))
      if (heap) found.add(heap)
      current = classes.get(current)?.base ?? null
    }
    return [...found]
  }
  const viewShapes = new Set(nativeFieldViewPlansOf(viewNodes).map((plan) => plan.target.shapeId))
  const viewMethodFields = new Map<string, Map<string, Representation>>()
  for (const node of viewNodes) {
    if (!nativeFieldViewIdentityTransportOf(node) || !('materializer' in node.capability)) continue
    const recordViews = node.capability.materializer.recordView?.fieldViews
    if (recordViews !== undefined)
      for (const [plan, fields] of recordViews) {
        if (plan.kind !== 'fields') continue
        const methods = viewMethodFields.get(fields.target.shapeId) ?? new Map<string, Representation>()
        for (const { field, read } of plan.fields)
          if (read.kind === 'bound-method' || read.kind === 'method-value') methods.set(field.key, field.value)
        viewMethodFields.set(fields.target.shapeId, methods)
      }
  }
  const optionalDataField = (carrier: Representation, key: string): boolean => {
    const layout =
      carrier.kind === 'native-record-ref' && carrier.native === null ? deriver?.layoutOf(carrier.shapeId as StructuralTypeId) : carrier
    return layout?.kind === 'record' && layout.accessors.length === 0 && layout.fields.some((field) => field.key === key && !field.required)
  }
  const optionalClassExtension = (cell: OriginCell, declaration: DeclarationId, shape: string, key: string): boolean => {
    for (const id of cell.fieldViews) {
      const node = conversions?.nodeById(id)
      if (!node || !nativeFieldViewIdentityTransportOf(node) || !('materializer' in node.capability)) continue
      const views = node.capability.materializer.recordView?.fieldViews
      if (!views) continue
      for (const [plan, fields] of views)
        if (
          fields.target.shapeId === shape &&
          plan.kind === 'fields' &&
          plan.source.kind === 'class-ref' &&
          plan.source.declaration === declaration &&
          plan.fields.some(({ field, read }) => field.key === key && !field.required && read.kind === 'absent')
        )
          return true
    }
    return false
  }
  const producers = new ValueTable<IrOperation>(false)
  const bodyById = new Map<FunctionId, IrBody | null>()
  const physicalBodiesBySource = new Map<FunctionId, IrBody[]>()
  const returns = new Map<FunctionId, OriginCell>()
  // super() consumes the frame receiver even when the body never spells this
  // and lowering therefore produces no receiver SSA operation.
  const frameReceivers = new Map<FunctionId, OriginCell>()
  const allocatingBodies = new Map<FunctionId, IrBody | null>()
  const parameters = new Map<FunctionId, Extract<IrOperation, { kind: 'parameter' | 'receiver' }>[]>()
  // An operation's source owner is its physical body's: one table, not a
  // second of the same half million operations. Only the kinds asked about
  // are entered -- reads, writes and definitions for their presence guards, and frame
  // entries and returns -- about one operation in nine; asking about any
  // other kind is a defect here, not an absent owner.
  const physicalOwner = new Map<IrOperation, IrBody>()
  const physicalOwnerOf = (operation: IrOperation): IrBody | undefined => {
    if (!ownedOperationKinds.has(operation.kind)) throw new Error(`callable flow: no owner is recorded for a ${operation.kind} operation`)
    return physicalOwner.get(operation)
  }
  const owner = {
    get: (operation: IrOperation): FunctionId | undefined => physicalOwnerOf(operation)?.sourceOwner as FunctionId | undefined
  }
  for (const body of bodies) {
    const id = body.sourceOwner as FunctionId
    const physicalBodies = physicalBodiesBySource.get(id) ?? []
    physicalBodies.push(body)
    physicalBodiesBySource.set(id, physicalBodies)
    bodyById.set(id, bodyById.has(id) ? null : body)
    returns.set(id, fresh())
    if (body.abi?.receiver) frameReceivers.set(id, fresh())
    const inputs: Extract<IrOperation, { kind: 'parameter' | 'receiver' }>[] = []
    for (const block of body.blocks.values())
      for (const operation of [...block.operations, block.terminator]) {
        if (ownedOperationKinds.has(operation.kind)) physicalOwner.set(operation, body)
        if (operation.kind === 'allocate-callable') {
          const previous = allocatingBodies.get(operation.functionId)
          allocatingBodies.set(operation.functionId, previous === undefined || previous === body ? body : null)
        }
        if (operation.kind === 'parameter' || operation.kind === 'receiver') inputs.push(operation)
      }
    parameters.set(id, inputs)
  }
  // An arrow's lexical receiver is installed at allocation, not supplied
  // by a later invocation. An external callback entry must still open every
  // argument and the result, but cannot overwrite that captured receiver.
  // Require one precise allocating frame and matching physical capture.
  const lexicalReceivers = new Map<FunctionId, OriginCell>()
  const capturedFrame = (parent: IrBody, captured: Representation): OriginCell | undefined => {
    // An arrow may allocate another arrow. Follow the actual closure
    // allocations back through every forwarded capture, including a parent
    // that never itself reads this. Never infer the allocation from its type.
    const seen = new Set<IrBody>()
    let enclosing: IrBody | null | undefined = parent
    while (enclosing && !seen.has(enclosing)) {
      seen.add(enclosing)
      const owner = enclosing.sourceOwner as FunctionId
      if (bodyById.get(owner) !== enclosing || !enclosing.abi) return undefined
      const source = enclosing.abi.receiver ?? enclosing.facts?.capturedReceiver
      if (!source || representationKey(source) !== representationKey(captured)) return undefined
      if (enclosing.abi.receiver !== null) return frameReceivers.get(owner)
      enclosing = allocatingBodies.get(owner)
    }
    return undefined
  }
  for (const [id, parent] of allocatingBodies) {
    const body = bodyById.get(id)
    const captured = body?.facts?.capturedReceiver
    if (!parent || !body || captured?.kind !== 'class-ref' || body.abi?.receiver !== null) continue
    const frame = capturedFrame(parent, captured)
    const inputs = parameters.get(id)
    if (!frame || !inputs) continue
    const receivers = inputs.filter((input) => input.kind === 'receiver')
    if (
      !receivers.length ||
      !receivers.every(
        (input) => input.origin === 'lexical' && representationKey(input.result.representation) === representationKey(captured)
      )
    )
      continue
    lexicalReceivers.set(id, frame)
    parameters.set(
      id,
      inputs.filter((input) => input.kind !== 'receiver')
    )
  }
  for (const operation of operations) {
    const result = resultOfIrOperation(operation)
    if (result) producers.set(result.id, operation)
    // These immutable recipes describe entry points even in dormant bodies.
    // Collect them before solving calls so a later body visit cannot change
    // whether an earlier call's frame has an admitted adapter path.
    if (operation.kind === 'convert')
      transportsCallablePrefix(
        operation.source.representation,
        operation.result.representation,
        conversions?.nodeById(operation.conversionUse)
      )
    if (operation.kind === 'get') {
      for (const recipe of operation.conversionRecipes ?? [])
        if (recipe.role === 'method-frame') transportsCallablePrefix(recipe.source, recipe.target, conversions?.nodeById(recipe.conversion))
      for (const recipe of operation.methodValueRecipes ?? [])
        transportsCallablePrefix(recipe.source, recipe.target, conversions?.nodeById(recipe.conversion))
    }
  }
  const arrayInsertions = new Map<IrOperation, NativeArrayInsertion>()
  const callableMapAccesses = new Map<IrOperation, NativeCallableMapAccess>()
  const fusedReads = new Set<IrOperation>()
  const forwardedReads = new Set<Extract<IrOperation, { kind: 'get' }>>()
  for (const operation of operations) {
    if (operation.kind !== 'call') continue
    // The forwarded call enters the original callable directly. A retained,
    // unused Get of that same builtin is not a second external publication.
    // The runtime own-shadow guard, where required, stays on the call.
    if (operation.forwardedBuiltin && operation.forwardedBuiltinRead) {
      const read = producers.get(operation.forwardedBuiltinRead)
      if (
        read?.kind === 'get' &&
        read.receiver.value === operation.callee.value &&
        read.receiver.representation.kind === 'function-value-dispatch'
      ) {
        const key = producers.get(read.key.value)
        if (key?.kind === 'constant' && key.literal === 'string' && key.text === operation.forwardedBuiltin) forwardedReads.add(read)
      }
    }
    const insertion = nativeArrayInsertionOf(operation, (id) => producers.get(id) ?? null, classes, conversions)
    if (insertion !== null) arrayInsertions.set(operation, insertion)
    else {
      const access = nativeCallableMapAccessOf(operation, (id) => producers.get(id) ?? null, classes)
      if (access !== null) callableMapAccesses.set(operation, access)
    }
  }
  const accesses = [...arrayInsertions.values(), ...callableMapAccesses.values()]
  // Only the users of a collection's extracted read are asked about: a table
  // of every value's users was a `Set` per value of the program, held through
  // the whole solve.
  const uses = new Map<IrValueId, Set<IrOperation>>()
  for (const read of forwardedReads) uses.set(read.result.id, new Set<IrOperation>())
  for (const access of accesses) uses.set(access.read.result.id, new Set<IrOperation>())
  if (uses.size > 0)
    for (const operation of operations) for (const operand of operandsOfIrOperation(operation)) uses.get(operand.value)?.add(operation)
  for (const read of forwardedReads) if (!uses.get(read.result.id)?.size) fusedReads.add(read)
  // An extracted method can be published or rebound. Only the exact fused
  // uses above can keep its receiver's allocation closed.
  for (const access of accesses) {
    const users = uses.get(access.read.result.id)!
    if (
      users.size > 0 &&
      [...users].every(
        (user) =>
          user.kind === 'call' &&
          user.callee.value === access.read.result.id &&
          (arrayInsertions.has(user) || callableMapAccesses.has(user))
      )
    )
      fusedReads.add(access.read)
  }
  const recordHeapOf = (representation: Representation): NativeHeap | null => {
    if (representation.kind !== 'record' && representation.kind !== 'record-with-index' && representation.kind !== 'native-record-ref')
      return null
    const known = recordViews.get(representation)
    if (known) return known
    const layout =
      representation.kind === 'native-record-ref'
        ? representation.native === null
          ? deriver?.layoutOf(representation.shapeId as StructuralTypeId)
          : null
        : representation
    const fields = layout?.kind === 'record' || layout?.kind === 'record-with-index' ? layout.fields : []
    const valid = layout?.kind === 'record' && layout.accessors.length === 0
    const layoutKey = layout ? representationKey(layout) : null
    let heap = recordHeaps.get(representation.shapeId)
    if (!heap) {
      heap = {
        declaration: null,
        fields: new Map<string, { readonly cell: OriginCell; readonly representation: Representation }>(),
        layoutKey,
        valid
      }
      recordHeaps.set(representation.shapeId, heap)
    } else if (heap.valid && (!valid || heap.layoutKey !== layoutKey)) {
      heap.valid = false
      heap.stamp = ++heapEpoch
      slotCache.clear()
    }
    for (const field of fields)
      if (!heap.fields.has(field.key)) {
        heap.fields.set(field.key, { cell: fresh(), representation: field.value })
        heap.stamp = ++heapEpoch
      }
    recordViews.set(representation, heap)
    return heap
  }
  const arrayHeapOf = (representation: Extract<Representation, { kind: 'array-object' }>): NativeHeap => {
    // Extension views share element storage. Indexing by the whole array
    // representation would let writes through one view evade another's proof.
    const key = representationKey(representation.element)
    let heap = arrayHeaps.get(key)
    if (!heap) {
      heap = {
        declaration: null,
        fields: new Map([['', { cell: fresh(), representation: representation.element }]]),
        layoutKey: null,
        valid: representation.ownership === 'shared-refcount'
      }
      arrayHeaps.set(key, heap)
    } else if (representation.ownership !== 'shared-refcount' && heap.valid) {
      heap.valid = false
      heap.stamp = ++heapEpoch
    }
    return heap
  }
  const nativeReferences = (representation: Representation): { readonly heaps: readonly NativeHeap[]; readonly complete: boolean } => {
    if (representation.kind === 'constructor-family')
      return {
        heaps: representation.members.flatMap((id) => [...constructorHeapsOf(id), ...(classHeaps.has(id) ? [classHeaps.get(id)!] : [])]),
        complete: representation.members.length > 0 && representation.members.every((id) => classes.get(id)?.nativeBase === null)
      }
    if (representation.kind === 'proxy-object') {
      const key = representationKey(representation)
      let heap = proxyHeaps.get(key)
      if (!heap) {
        heap = {
          proxy: true,
          declaration: null,
          fields: new Map([
            ['target', { cell: fresh(), representation: representation.target }],
            ['handler', { cell: fresh(), representation: representation.handler }]
          ]),
          layoutKey: key,
          valid: true
        }
        proxyHeaps.set(key, heap)
      }
      return { heaps: [heap], complete: true }
    }
    if (representation.kind === 'class-ref') {
      const heap = classHeaps.get(representation.declaration)
      return { heaps: heap ? [heap] : [], complete: heap !== undefined }
    }
    if (representation.kind === 'optional') return nativeReferences(representation.payload)
    if (representation.kind === 'borrowed-ref') return nativeReferences(representation.referent)
    if (representation.kind === 'tagged-union') {
      const arms = representation.arms.map((arm) => nativeReferences(arm.value))
      return { heaps: arms.flatMap((arm) => arm.heaps), complete: arms.every((arm) => arm.complete) }
    }
    const entry = representation.kind === 'dictionary' ? representation.value : nativeCallableMapValueOf(representation)
    if (entry && (representation.kind === 'dictionary' || representation.kind === 'keyed-collection')) {
      const heaps = representation.kind === 'dictionary' ? dictionaryHeaps : callableMapHeaps
      const key = representationKey(entry)
      let heap = heaps.get(key)
      if (!heap) {
        heap = {
          declaration: null,
          fields: new Map([['', { cell: fresh(), representation: entry }]]),
          layoutKey: null,
          valid: representation.ownership === 'shared-refcount'
        }
        heaps.set(key, heap)
      } else if (representation.ownership !== 'shared-refcount' && heap.valid) {
        heap.valid = false
        heap.stamp = ++heapEpoch
      }
      return { heaps: [heap], complete: heap.valid }
    }
    if (representation.kind === 'array-object') {
      const heap = arrayHeapOf(representation)
      return { heaps: [heap], complete: heap.valid }
    }
    const heap = recordHeapOf(representation)
    return heap
      ? { heaps: [heap], complete: heap.valid }
      : { heaps: [], complete: representation.kind === 'null' || representation.kind === 'undefined' }
  }
  const effects = classEffectsOf(placements, classes)
  const families = new WeakMap<NativeHeap, readonly NativeHeap[]>()
  const familyOf = (heap: NativeHeap): readonly NativeHeap[] => {
    const known = families.get(heap)
    if (known) return known
    // Each solve binds stable declaration IDs to this generation's cells.
    const family =
      heap.template !== undefined || heap.declaration === null
        ? [heap]
        : effects.get(heap.declaration)!.family.map((id) => classHeaps.get(id)!)
    families.set(heap, family)
    return family
  }
  const keyOf = (operand: IrOperand): string | null => {
    const producer = producers.get(operand.value)
    return producer?.kind === 'constant' && producer.literal === 'string' ? producer.text : null
  }
  const propertyPresence = new Map(
    conversions === undefined ? [] : bodies.map((body) => [body, nativePropertyPresenceAuthorityOf(body, conversions)] as const)
  )
  const ordinaryAllocated = (heap: NativeHeap): boolean =>
    ordinaryObjectAllocations.has(heap) &&
    heap.template !== undefined &&
    heap.declaration === null &&
    heap.valid &&
    heap.template.valid &&
    !heap.proxy &&
    heap.layoutKey !== null &&
    !heap.fields.has('__proto__')
  const originalDescriptorAbsent = (operation: Extract<IrOperation, { kind: 'get' }>, key: string, heap: NativeHeap): boolean => {
    // `escapedHeaps` grows without moving the receiver's version or the heap
    // epoch, so an effect that asked this may not replay a remembered answer.
    presenceConsulted = true
    replayUnsafe = true
    const receiver = value(operation.receiver.value)
    return (
      operation.ordinaryObjectPrototypeKeyAbsent === true &&
      !receiver.unknown &&
      !receiver.escaped &&
      !escapedHeaps.has(heap) &&
      ordinaryAllocated(heap) &&
      !heap.fields.has(key)
    )
  }
  const preservesPresence = (operation: IrOperation, key: string, guard: NativePropertyPresenceGuard): boolean => {
    if (operation.kind === 'get') {
      const name = keyOf(operation.key)
      const receiver = value(operation.receiver.value)
      presenceRead(receiver)
      return (
        name !== null &&
        nativeOrdinaryPropertyPreservesPresence(operation, name, guard) &&
        !receiver.unknown &&
        receiver.heaps.size > 0 &&
        receiver.heaps.toArray().every((heap) => ordinaryAllocated(heap) && (name === key ? guard.present : heap.fields.has(name)))
      )
    }
    if (operation.kind === 'set' || operation.kind === 'define-own-property') {
      const name = keyOf(operation.key)
      const receiver = value(operation.receiver.value)
      presenceRead(receiver)
      return (
        name !== null &&
        operation.kind === 'set' &&
        nativeOrdinaryPropertyPreservesPresence(operation, name, guard) &&
        !receiver.unknown &&
        receiver.heaps.size > 0 &&
        receiver.heaps.toArray().every((heap) => ordinaryAllocated(heap) && (name === key ? guard.present : heap.fields.has(name)))
      )
    }
    if (operation.kind === 'convert') {
      const node = conversions?.nodeById(operation.conversionUse)
      return (
        node?.capability.kind === 'identity' ||
        nativeFieldViewIdentityTransportOf(node) ||
        nativePayloadTransportMatches(operation.source.representation, operation.result.representation, node)
      )
    }
    // Arithmetic over native primitive carriers cannot call a user coercion.
    if (operation.kind === 'compute')
      return operandsOfIrOperation(operation).every((operand) =>
        ['scalar', 'string', 'symbol', 'null', 'undefined'].includes(operand.representation.kind)
      )
    return false
  }
  const heapSelectionAt = (
    receiver: IrOperand,
    key: string,
    at?: IrOperation
  ): { readonly heaps: readonly NativeHeap[] | null; readonly present: boolean } => {
    const cell = value(receiver.value)
    const heaps = cell.heaps.toArray()
    if (at === undefined || cell.unknown || cell.escaped || heaps.length === 0 || !heaps.every(ordinaryAllocated))
      return { heaps, present: false }
    presenceConsulted = true
    presenceRead(cell)
    const guard = propertyPresence.get(physicalOwnerOf(at)!)?.(receiver, key, at, (operation, guard) =>
      preservesPresence(operation, key, guard)
    )
    if (guard === undefined || guard === null) return { heaps, present: false }
    // The sealed standard-prototype absence fact plus this complete ordinary
    // allocation domain turns full Has into an own-descriptor selection.
    const selected = nativePropertyPresenceStorageCandidatesOf(guard, heaps, (heap, key) => heap.fields.has(key))
    return { heaps: selected.length > 0 ? selected : null, present: guard.present }
  }
  const heapsAt = (receiver: IrOperand, key: string, at?: IrOperation): readonly NativeHeap[] | null =>
    heapSelectionAt(receiver, key, at).heaps
  const slotCache = new Map<string, Map<string, readonly OriginCell[] | null>>()
  const slotTemplatesOf = (receiver: Representation, key: string): readonly OriginCell[] | null => {
    // Carrier keys can be large. Nest the property map instead of serializing
    // the complete carrier into a new JSON string on every solver visit.
    const receiverKey = representationKey(receiver)
    const cached = slotCache.get(receiverKey)
    if (cached?.has(key)) return cached.get(key)!
    const remember = (answer: readonly OriginCell[] | null): readonly OriginCell[] | null => {
      let slots = slotCache.get(receiverKey)
      if (!slots) slotCache.set(receiverKey, (slots = new Map<string, readonly OriginCell[] | null>()))
      slots.set(key, answer)
      return answer
    }
    const { heaps, complete } = nativeReferences(receiver)
    const family = [...new Set(heaps.flatMap(familyOf))]
    if (
      !complete ||
      heaps.length === 0 ||
      heaps.some((heap) => heap.proxy === true || !heap.valid || !heap.fields.has(key)) ||
      family.some((heap) => {
        if (heap.declaration === null) return !heap.valid
        const layout = classes.get(heap.declaration)!
        const member = classMemberOf(classes, layout.declaration, key)
        return (
          layout.nativeStorage === undefined ||
          layout.nativeBase !== null ||
          (member !== null && member.kind !== 'field' && methodFallback(layout.declaration, key) === null)
        )
      })
    ) {
      return remember(null)
    }
    const sources = family.flatMap((heap) => {
      const slot = heap.fields.get(key)
      return slot ? [slot.cell] : []
    })
    return remember(sources)
  }
  const seedHeaps = (cell: OriginCell, representation: Representation): void => {
    for (const heap of nativeReferences(representation).heaps) addHeap(cell, heap)
  }
  // An allocated dictionary retains its all-entries cell for unknown reads.
  // A constant string read can use just that key's stores until an unknown
  // store, an external observer or a different storage protocol reaches it.
  // Reconnect even earlier readers on loss of precision, since the solve is
  // monotone and a newly discovered writer may run before those readers.
  const keyedEntries = new WeakMap<OriginCell, Map<string, OriginCell>>()
  const dictionaryEntryOf = (entries: OriginCell, key: string | null): OriginCell => {
    if (key === null) return entries
    const fields = keyedEntries.get(entries)
    if (!fields) return entries
    let field = fields.get(key)
    if (!field) fields.set(key, (field = fresh()))
    return field
  }
  const linkUnrestricted = (from: OriginCell, to: OriginCell): void => {
    if (edgeGet(from, to) === null) return
    edgeSet(from, to, null)
    incomingAdd(to, from)
    changed(from)
  }
  const mergeDictionaryEntries = (entries: OriginCell): void => {
    const fields = keyedEntries.get(entries)
    if (!fields) return
    keyedEntries.delete(entries)
    for (const field of fields.values()) linkUnrestricted(entries, field)
  }
  const external = (cell: OriginCell, representation: Representation, reason = 'unattributed-input'): void => {
    mergeDictionaryEntries(cell)
    markUnknown(cell, reason)
    seedHeaps(cell, representation)
  }
  const escape = (cell: OriginCell, reason: string, operation?: IrOperation): void => {
    markEscaped(cell, reason, [operation ?? null])
  }
  const link = (from: OriginCell, to: OriginCell): void => {
    mergeDictionaryEntries(to)
    linkUnrestricted(from, to)
  }
  const storeDictionaryEntry = (entries: OriginCell, key: string | null, source: OriginCell): void => {
    const field = dictionaryEntryOf(entries, key)
    if (field !== entries) linkUnrestricted(source, entries)
    link(source, field)
  }
  const linkPayload = (from: OriginCell, to: OriginCell, representations: readonly Representation[]): void => {
    mergeDictionaryEntries(to)
    const references = representations.map(nativeReferences)
    // Only a sealed payload-preserving conversion calls this. Layouts bound
    // which input allocations can survive its native tag/identity selection;
    // they never create an origin for an allocation not present in the input.
    if (references.some((reference) => !reference.complete) || edgeHas(from, to)) link(from, to)
    else {
      edgeSet(
        from,
        to,
        references.flatMap((reference) => reference.heaps)
      )
      incomingAdd(to, from)
      changed(from)
    }
  }
  const heapAdmitted = (heap: NativeHeap, allowed: readonly NativeHeap[]): boolean => {
    const template = heap.template ?? heap
    return allowed.some(
      (target) =>
        template === target ||
        (heap.declaration !== null && target.declaration !== null && effects.get(heap.declaration)!.ancestors.includes(target.declaration))
    )
  }
  const allocations = new Map<IrValueId, readonly NativeHeap[]>()
  const ordinaryObjectAllocations = new WeakSet<NativeHeap>()
  const seedAllocation = (
    id: IrValueId,
    representation: Representation,
    selected?: readonly Representation[],
    ordinaryObject = false
  ): readonly NativeHeap[] => {
    const allocated = value(id)
    if (!allocated.documentBlocked) {
      allocated.documentBlocked = true
      changed(allocated)
    }
    const known = allocations.get(id)
    if (known) return known
    const templatesOfAllocation =
      selected === undefined ? nativeReferences(representation).heaps : selected.flatMap((item) => nativeReferences(item).heaps)
    const heaps = [...new Set(templatesOfAllocation)].map((template): NativeHeap => {
      const fields = new Map<string, { readonly cell: OriginCell; readonly representation: Representation }>()
      const templates =
        template.declaration === null ? [template] : effects.get(template.declaration)!.ancestors.map((id) => classHeaps.get(id)!)
      for (const parent of [...templates].reverse())
        for (const [key, slot] of parent.fields) fields.set(key, { cell: fresh(), representation: slot.representation })
      for (const [key, slot] of template.fields) fields.set(key, { cell: fresh(), representation: slot.representation })
      const heap: NativeHeap = {
        declaration: template.declaration,
        layoutKey: template.layoutKey,
        valid: template.valid,
        template,
        fields,
        ...(template.proxy === true ? { proxy: true as const } : {})
      }
      if (
        representation.kind === 'dictionary' &&
        representation.key === 'string' &&
        nativeFieldViewCarrierNeedsReceipt(representation.value, viewShapes)
      ) {
        const entries = fields.get('')?.cell
        if (entries) keyedEntries.set(entries, new Map<string, OriginCell>())
      }
      // A fresh instance owns no override yet. Seed its prototype alternative
      // before stores add replacement bodies; otherwise a later assignment
      // would falsely prove that all reads, including earlier ones, name it.
      if (heap.declaration !== null)
        for (const [key, slot] of fields) {
          const fallback = methodFallback(heap.declaration, key)
          if (fallback) addFunction(slot.cell, fallback)
        }
      if (heap.declaration !== null)
        for (const parent of templates)
          for (const field of classes.get(parent.declaration!)!.fields) {
            const returned = field.initializer === null ? undefined : returns.get(field.initializer)
            const slot = fields.get(field.key)
            if (returned && slot) link(returned, slot.cell)
          }
      return heap
    })
    allocations.set(id, heaps)
    for (const heap of heaps) {
      // Only a heap's first marking changes what a slot effect answers
      // (`heapEpoch`); every later allocation of it restarted them all.
      if (ordinaryObject && !ordinaryObjectAllocations.has(heap)) {
        ordinaryObjectAllocations.add(heap)
        heap.stamp = ++heapEpoch
      }
      addHeap(value(id), heap)
    }
    return heaps
  }
  const slotsOf = (receiver: IrOperand, key: string, at?: IrOperation): readonly OriginCell[] | null => {
    if (slotTemplatesOf(receiver.representation, key) === null) return null
    const slots: OriginCell[] = []
    const heaps = heapsAt(receiver, key, at)
    if (heaps === null) return null
    for (const heap of heaps) {
      if (!heap.valid || heap.template?.valid === false || !heap.fields.has(key)) return null
      slots.push(heap.fields.get(key)!.cell)
    }
    return slots
  }
  /**
   * The live views a field read through a live view hands its result. The
   * view's descriptor offers the source's own carrier (a `Rep` union under a
   * `{ representation: { kind; domain? } }` view), and the read converts it
   * with the view's exact sealed leaf for that pair, which is itself a live
   * view. The slot edge carries only the allocation behind it, so without
   * this the result looked like that plain allocation read through a carrier
   * it can only reach by a view, and a key that allocation never declares
   * (`.domain` off the union's array arm) had no route, though the view's own
   * descriptor answers it from the source's expando.
   */
  const fieldReadViewsMemo = new Map<string, readonly ConversionNodeId[]>()
  // The same answer, found by the result carrier's identity first: spelling the
  // data key serializes the carrier's whole key, and a replayed read asks for
  // the same carrier object every time.
  const fieldReadViewsByResult = new WeakMap<Representation, Map<ConversionNodeId, Map<string, readonly ConversionNodeId[]>>>()
  const fieldReadViewsOf = (view: ConversionNodeId, key: string, result: Representation): readonly ConversionNodeId[] => {
    let byView = fieldReadViewsByResult.get(result)
    if (byView === undefined)
      fieldReadViewsByResult.set(result, (byView = new Map<ConversionNodeId, Map<string, readonly ConversionNodeId[]>>()))
    let byKey = byView.get(view)
    if (byKey === undefined) byView.set(view, (byKey = new Map<string, readonly ConversionNodeId[]>()))
    const held = byKey.get(key)
    if (held !== undefined) return held
    const answer = fieldReadViewsOfData(view, key, result)
    byKey.set(key, answer)
    return answer
  }
  const fieldReadViewsOfData = (view: ConversionNodeId, key: string, result: Representation): readonly ConversionNodeId[] => {
    const memo = JSON.stringify([view, key, representationKey(result)])
    const known = fieldReadViewsMemo.get(memo)
    if (known) return known
    const found = new Set<ConversionNodeId>()
    const node = conversions?.nodeById(view)
    const payload = result.kind === 'optional' ? result.payload : result.kind === 'borrowed-ref' ? result.referent : null
    if (node)
      for (const live of nativeFieldViewLiveLeavesOf([node])) {
        if (!('materializer' in live.capability)) continue
        const leaves = live.capability.materializer.recordView?.leaves
        if (!leaves) continue
        for (const plan of nativeFieldViewPlansOf([live]))
          for (const route of plan.fields) {
            if (route.key !== key) continue
            const leaf = leaves.get(structuralConversionKey(route.read, result))
            if (!leaf) continue
            if (nativeFieldViewIdentityTransportOf(leaf) && representationKey(leaf.target) === representationKey(result)) {
              found.add(leaf.id)
              continue
            }
            // An optional field's view is the child of its optional wrapper, as at a `convert`.
            if (payload === null) continue
            for (const child of recipeClosureOf([leaf], conversions?.nodeById).values())
              if (
                nativeFieldViewIdentityTransportOf(child) &&
                representationKey(child.target) === representationKey(payload) &&
                (representationKey(child.source) === representationKey(route.read) ||
                  (route.read.kind === 'optional' && representationKey(child.source) === representationKey(route.read.payload)))
              )
                found.add(child.id)
          }
      }
    const answer = [...found]
    fieldReadViewsMemo.set(memo, answer)
    return answer
  }
  // Field edges wait for receiver origins. A type supplies a layout, never an
  // alias to every allocation of that type. The same worklist handles stores,
  // loads and array copies as new call/return origins arrive.
  const heapEffects: { readonly operation: IrOperation; readonly apply: () => boolean; readonly reject?: () => void }[] = []
  /**
   * `receiver` names the one cell an effect reads, when that is all it reads:
   * its `slotsOf` answer is then a function of that cell and of the heaps'
   * state, and every write it makes (`link`, `untrusted`) is idempotent. Such
   * an effect is replayed only after its receiver or a heap changed. Re-running
   * every effect on every settle round was most of what this solver cost on
   * a large program. A selection that consulted a presence guard also read
   * other cells, so it is replayed after any of those changed too: the guard
   * reads them through `preservesPresence` alone, and the heaps it reads move
   * the epoch. Re-running every such effect on every settle round was most of
   * the replays left. An effect whose receiver cell does not exist yet is
   * always re-run (creating it early would renumber the cells), as is one that
   * read what no version tracks (`replayUnsafe`).
   */
  const heapEffect = (operation: IrOperation, apply: () => boolean, reject?: () => void, receiver?: IrValueId): void => {
    if (receiver === undefined) {
      // Reads what no version tracks: visited on every sweep, as before.
      const index = heapEffects.length
      const always = (): boolean => {
        const answer = apply()
        effectQueue.mark(index)
        return answer
      }
      heapEffects.push({ operation, apply: always, ...(reject ? { reject } : {}) })
      effectQueue.mark(index)
      return
    }
    const index = heapEffects.length
    let seenVersion = -1
    let seenEpoch = -1
    let answer = false
    // A value's cell, once made, is its cell for the rest of the solve: held
    // here so the check that skips nearly every replay does not parse the id.
    let known: OriginCell | undefined
    let reads: readonly OriginCell[] | null = null
    let readVersions: readonly number[] | null = null
    const readsCurrent = (): boolean => {
      if (reads === null) return true
      for (let at = 0; at < reads.length; at++) if (reads[at]!.version !== readVersions![at]) return false
      return true
    }
    const replayed = (): boolean => {
      const cell = (known ??= values.get(receiver))
      if (cell !== undefined && cell.version === seenVersion && heapEpoch === seenEpoch && readsCurrent()) return answer
      const version = cell?.version ?? -1
      const epoch = heapEpoch
      presenceConsulted = false
      replayUnsafe = false
      const collected: OriginCell[] = []
      presenceReads = collected
      presenceReadVersions.length = 0
      answer = apply()
      presenceReads = null
      seenVersion = cell === undefined || replayUnsafe ? -1 : version
      seenEpoch = epoch
      if (collected.length === 0) {
        reads = null
        readVersions = null
      } else {
        reads = collected
        readVersions = presenceReadVersions.slice()
      }
      // What decides the next replay: the receiver's cell and every cell a
      // presence guard read. A run that cannot be replayed, or a receiver
      // with no cell yet, is visited on every sweep.
      if (seenVersion === -1) effectQueue.mark(index)
      else {
        watchersOf(cell!).effects.add(index)
        for (const read of collected) watchersOf(read).effects.add(index)
      }
      return answer
    }
    heapEffects.push({ operation, apply: replayed, ...(reject ? { reject } : {}) })
    effectQueue.mark(index)
  }
  /**
   * Where a slot effect's replay resumes linking. Its slots come one per
   * receiver heap, in the receiver's insertion order, so while no heap
   * changed (`heapEpoch`) and no presence guard was read they extend the
   * last complete run's, and every edge that run linked is still linked: an
   * unrestricted edge is never narrowed again. Re-linking them on every replay
   * repeated an edge lookup per slot each time the receiver changed.
   */
  const resumedLinkFrom = (progress: SlotLinkProgress, length: number): number =>
    !presenceConsulted && progress.epoch === heapEpoch && progress.done <= length ? progress.done : 0
  /**
   * `resumedLinkFrom` for an effect walking the receiver's heaps themselves:
   * a heap's answer depends on that heap alone, so a change to another heap
   * of the program -- any of which moved the epoch -- leaves the walked prefix
   * linked. Walking the receiver's every heap again for each was most of a
   * solve's edge lookups. The list is the receiver's own heaps in insertion
   * order (a presence-selected one sets `presenceConsulted`), so it only grows.
   */
  const resumedHeapLinkFrom = (progress: SlotLinkProgress, heaps: readonly NativeHeap[]): number => {
    if (presenceConsulted || progress.epoch < 0 || progress.done > heaps.length) return 0
    if (progress.epoch === heapEpoch) return progress.done
    for (let at = 0; at < progress.done; at++) if ((heaps[at]!.stamp ?? 0) > progress.epoch) return 0
    return progress.done
  }
  const linkedThrough = (progress: SlotLinkProgress, length: number, startEpoch: number): void => {
    if (presenceConsulted) progress.epoch = -1
    else {
      progress.done = length
      progress.epoch = startEpoch
    }
  }
  const citedEntriesOf = (operation: Extract<IrOperation, { kind: 'call' }>): ReadonlySet<FunctionId> =>
    new Set([
      ...(operation.family ?? []).map((member) => member.functionId),
      ...(operation.target?.kind === 'direct' ? [operation.target.functionId] : []),
      ...(operation.closedCallee === undefined
        ? []
        : operation.closedCallee.kind === 'exact'
          ? [operation.closedCallee.functionId]
          : operation.closedCallee.functionIds)
    ])
  const constructionEntriesOf = (layout: ClassLayout): readonly FunctionId[] => effects.get(layout.declaration)!.construction
  const externalEntries = new Set<FunctionId>()
  const externalEntry = (id: FunctionId, reason: string): void => {
    // The entire frame (including dormant bodies) was installed before
    // propagation. Once opened, future origins flow through its live cells.
    if (externalEntries.has(id)) return
    externalEntries.add(id)
    enter(id)
    const receiver = frameReceivers.get(id)
    const representation = bodyById.get(id)?.abi?.receiver
    if (receiver && representation) external(receiver, representation, reason)
    for (const input of parameters.get(id) ?? []) external(value(input.result.id), input.result.representation, reason)
    const returned = returns.get(id)
    if (returned) escape(returned, reason)
  }
  // Convert results holding only a Value injected into a union's own `dynamic`
  // arm (see the `convert` case): their unknown origin is that arm's, never
  // an uninstalled source of the union's Document arm.
  const documentNeutralCells = new Set<OriginCell>()
  const untrusted = (
    operation: IrOperation,
    normalCarriers?: readonly Representation[],
    identityResult?: IrOperand,
    documentNeutral = false
  ): void => {
    const reason = `${operation.kind}:${operation.lineage}`
    const operands =
      operation.kind === 'call'
        ? [operation.callee, ...(operation.receiver ? [operation.receiver] : []), ...receivedCallArguments(operation)]
        : operandsOfIrOperation(operation)
    for (const operand of operands) escape(value(operand.value), reason, operation)
    // super() also receives this even though the IR operation lists only
    // explicit arguments. An unmodeled base entry may publish that receiver.
    if (operation.kind === 'super-initialize') {
      const receiver = frameReceivers.get(owner.get(operation)!)
      if (receiver) escape(receiver, reason, operation)
      for (const input of parameters.get(owner.get(operation)!) ?? [])
        if (input.kind === 'receiver') escape(value(input.result.id), reason, operation)
      for (const layout of classes.values())
        if (layout.constructor === owner.get(operation)) for (const id of constructionEntriesOf(layout)) externalEntry(id, reason)
    }
    if (operation.kind === 'construct') {
      const targets =
        operation.target.kind === 'exact'
          ? [operation.target.target]
          : operation.target.kind === 'closed-family'
            ? operation.target.targets
            : []
      for (const target of targets) {
        const layouts = [...classes.values()].filter((layout) =>
          target.kind === 'function' ? layout.constructor === target.functionId : layout.declaration === target.classDeclaration
        )
        for (const layout of layouts) for (const id of constructionEntriesOf(layout)) externalEntry(id, reason)
      }
    }
    const result = resultOfIrOperation(operation)
    if (result && identityResult !== undefined) link(value(identityResult.value), value(result.id))
    else if (result) {
      const destinations = normalCarriers?.map(nativeReferences)
      if (destinations !== undefined && destinations.every((destination) => destination.complete)) {
        const heaps = destinations.flatMap((destination) => destination.heaps.flatMap(familyOf))
        markUnknown(value(result.id), reason, heaps, documentNeutral)
        for (const heap of heaps) addHeap(value(result.id), heap)
      } else if (documentNeutral) {
        markUnknown(value(result.id), reason, undefined, true)
        seedHeaps(value(result.id), result.representation)
      } else external(value(result.id), result.representation, reason)
    }
    // A physical/semantic citation can enter a body even when its callable SSA
    // value has no modeled provenance. Preserve that entry without pretending
    // the unknown caller's arguments were part of a closed native frame.
    if (operation.kind === 'call') for (const id of citedEntriesOf(operation)) externalEntry(id, reason)
  }
  const called = new Set<FunctionId>()
  // Retaining an allocation or native prototype method does not execute it.
  // Calls and publications open those bodies through the same provenance
  // lattice. Implicit accessors, host entries and ambiguous variants remain
  // roots; an unentered recursive cycle stays dormant.
  const allocated = new Set(operations.flatMap((operation) => (operation.kind === 'allocate-callable' ? [operation.functionId] : [])))
  const instanceMethods = new Set<FunctionId>()
  const instanceAccessors = new Set<FunctionId>()
  for (const layout of classes.values()) {
    const family = familyOf(classHeaps.get(layout.declaration)!)
    if (family.some((heap) => heap.declaration !== null && classes.get(heap.declaration)?.nativeBase !== null)) continue
    for (const method of layout.methods) if (method.callable !== null) instanceMethods.add(method.callable)
    for (const accessor of layout.accessors) for (const id of [accessor.getter, accessor.setter]) if (id !== null) instanceAccessors.add(id)
  }
  const implicitEntries = new Set<FunctionId>()
  const constructionBodies = new Set<FunctionId>()
  // A prefix can omit a later class allocation without turning its retained
  // initializer into an unknown external entry. Recover only the allocation
  // topology from the complete program; calls and effects still come from
  // the bodies being solved. An actual publication opens these entries below.
  const allocatedClasses = new Set(
    (constructionTopology === undefined
      ? operations
      : constructionTopology.flatMap((body) => [...body.blocks.values()].flatMap(allOperationsOf))
    ).flatMap((operation) => (operation.kind === 'allocate-constructor' ? [operation.declaration] : []))
  )
  for (const layout of classes.values()) {
    if (!allocatedClasses.has(layout.declaration) || layout.nativeBase !== null || layout.instance === null) continue
    const constructor = layout.constructor === null ? null : bodyById.get(layout.constructor)
    if (layout.constructor !== null && (!constructor || !classConstructorBodyMatches(layout, constructor))) continue
    for (const id of [layout.constructor, ...layout.fields.map((field) => field.initializer)])
      if (id !== null && bodyById.get(id)?.abi) constructionBodies.add(id)
  }
  const implicitAccessorEntries = new Set<FunctionId>()
  const implicitEntry = (id: FunctionId | null): void => {
    if (id !== null) implicitEntries.add(id)
  }
  const representations: Representation[] = []
  for (const layout of classes.values()) {
    if (layout.constructor !== null && !constructionBodies.has(layout.constructor)) implicitEntry(layout.constructor)
    for (const field of layout.fields)
      if (field.initializer !== null && !constructionBodies.has(field.initializer)) implicitEntry(field.initializer)
    for (const field of layout.staticFields) implicitEntry(field.initializer)
    for (const method of layout.methods)
      if (method.callable === null || !instanceMethods.has(method.callable)) implicitEntry(method.callable)
    for (const method of layout.staticMethods) implicitEntry(method.callable)
    for (const accessor of layout.accessors)
      for (const id of [accessor.getter, accessor.setter])
        if (id !== null && !instanceAccessors.has(id)) {
          implicitEntry(id)
          implicitAccessorEntries.add(id)
        }
    for (const accessor of layout.staticAccessors)
      for (const id of [accessor.getter, accessor.setter])
        if (id !== null) {
          implicitEntry(id)
          implicitAccessorEntries.add(id)
        }
    if (layout.instance) representations.push(layout.instance)
    for (const field of layout.nativeStorage?.fields ?? []) representations.push(field.value)
  }
  for (const operation of operations) {
    for (const operand of operandsOfIrOperation(operation)) representations.push(operand.representation)
    const result = resultOfIrOperation(operation)
    if (result) representations.push(result.representation)
  }
  const visited = new Set<Representation>()
  let implicitEntriesComplete = true
  for (const representation of representations)
    for (const carrier of walkRepresentation(representation, visited)) {
      if (
        carrier.kind === 'function' &&
        !instanceMethods.has(carrier.functionId) &&
        !instanceAccessors.has(carrier.functionId) &&
        !constructionBodies.has(carrier.functionId)
      )
        implicitEntry(carrier.functionId)
      if (carrier.kind === 'function-family' || carrier.kind === 'function-value-family')
        for (const id of carrier.members)
          if (!instanceMethods.has(id) && !instanceAccessors.has(id) && !constructionBodies.has(id)) implicitEntry(id)
      const layout = carrier.kind === 'native-record-ref' ? deriver?.layoutOf(carrier.shapeId as StructuralTypeId) : carrier
      if (carrier.kind === 'native-record-ref') {
        if (layout) representations.push(layout)
        else implicitEntriesComplete = false
      }
      if (layout?.kind !== 'record') continue
      for (const accessor of layout.accessors) {
        implicitEntry(accessor.getter)
        implicitEntry(accessor.setter)
        if (accessor.getter) implicitAccessorEntries.add(accessor.getter)
        if (accessor.setter) implicitAccessorEntries.add(accessor.setter)
      }
    }
  const deferred = new Set(
    [...new Set([...allocated, ...instanceMethods, ...instanceAccessors, ...constructionBodies])].filter((id) => {
      const body = bodyById.get(id)
      return implicitEntriesComplete && body?.abi != null && body.construct === null && !implicitEntries.has(id)
    })
  )
  // A conversion the census does not vouch for may build a proxy carrier
  // itself, with parts no compiled allocation describes, so an unknown holder
  // of that carrier cannot be narrowed to the compiled allocations.
  const foreignProxyCarriers = new Set<NativeHeap>()
  const proxyCarriersOf = (representation: Representation): Representation[] =>
    representation.kind === 'proxy-object'
      ? [representation]
      : representation.kind === 'optional'
        ? proxyCarriersOf(representation.payload)
        : representation.kind === 'borrowed-ref'
          ? proxyCarriersOf(representation.referent)
          : representation.kind === 'tagged-union'
            ? representation.arms.flatMap((arm) => proxyCarriersOf(arm.value))
            : []
  for (const operation of operations) {
    if (operation.kind !== 'convert') continue
    const node = conversions?.nodeById(operation.conversionUse)
    if (
      node &&
      representationKey(node.source) === representationKey(operation.source.representation) &&
      representationKey(node.target) === representationKey(operation.result.representation)
    )
      continue
    for (const carrier of proxyCarriersOf(operation.result.representation))
      for (const heap of nativeReferences(carrier).heaps) foreignProxyCarriers.add(heap)
  }
  // The compiled allocations are the ones this flow's bodies hold. A function
  // the program can enter whose body the flow lacks (a class member, or a
  // closure allocated here) may allocate proxies of its own, so then no
  // unknown holder of a proxy carrier is narrowed to the listed allocations.
  const enterableFunctions: (FunctionId | null)[] = []
  for (const layout of classes.values()) {
    enterableFunctions.push(layout.constructor)
    for (const method of [...layout.methods, ...layout.staticMethods]) enterableFunctions.push(method.callable)
    for (const accessor of [...layout.accessors, ...layout.staticAccessors]) enterableFunctions.push(accessor.getter, accessor.setter)
  }
  for (const operation of operations) if (operation.kind === 'allocate-callable') enterableFunctions.push(operation.functionId)
  const proxyAllocationsComplete = enterableFunctions.every((id) => id === null || bodyById.has(id))
  const entered = new Set<IrBody>()
  const pendingBodies: IrBody[] = []
  const enter = (id: FunctionId): void => {
    const body = bodyById.get(id)
    if (!body || entered.has(body)) return
    entered.add(body)
    revision++
    pendingBodies.push(body)
  }
  for (const body of bodies) {
    if (deferred.has(body.sourceOwner as FunctionId)) continue
    entered.add(body)
    pendingBodies.push(body)
  }
  const invoke = (id: FunctionId, args: readonly IrOperand[], receiver: OriginCell | null, result: OriginCell | null): void => {
    if (!called.has(id)) revision++
    called.add(id)
    enter(id)
    const frameReceiver = frameReceivers.get(id)
    if (receiver && frameReceiver) link(receiver, frameReceiver)
    for (const parameter of parameters.get(id) ?? []) {
      const incoming = parameter.kind === 'receiver' ? receiver : args[parameter.ordinal] ? value(args[parameter.ordinal]!.value) : null
      if (incoming) link(incoming, value(parameter.result.id))
    }
    const returned = returns.get(id)
    if (result && returned) link(returned, result)
  }
  // Receiverless structural members still receive the original instance on a
  // direct call. Require an actual native method view and identical receiver,
  // so this does not authorize detached functions or arbitrary ABI changes.
  const directViewMethod = (
    operation: Extract<IrOperation, { kind: 'call' }>,
    id: FunctionId,
    held: CallableAbi,
    own: CallableAbi
  ): boolean => {
    const read = producers.get(operation.callee.value)
    if (read?.kind !== 'get' || read.receiver.value !== operation.thisArgument?.value) return false
    const receiver = read.receiver.representation
    if (receiver.kind !== 'record' && receiver.kind !== 'native-record-ref') return false
    const key = keyOf(read.key)
    if (key === null) return false
    // A bound-method adapter may also change parameter or result carriers.
    // Only propagate origins directly when the actual body and the held
    // frame agree on every transported value. A void caller drops the result.
    const result = held.result
    if (
      held.restFrom !== own.restFrom ||
      held.argumentsFrame !== own.argumentsFrame ||
      held.parameters.length !== own.parameters.length ||
      (result.kind !== 'void' && representationKey(result) !== representationKey(own.result)) ||
      !held.parameters.every((parameter, index) => {
        const actual = own.parameters[index]
        return actual !== undefined && representationKey(actual.value) === representationKey(parameter.value)
      })
    )
      return false
    for (const view of value(read.receiver.value).fieldViews) {
      const node = conversions?.nodeById(view)
      if (!node || !nativeFieldViewIdentityTransportOf(node) || !('materializer' in node.capability)) continue
      for (const [plan, fields] of node.capability.materializer.recordView?.fieldViews ?? []) {
        if (plan.kind !== 'fields' || plan.source.kind !== 'class-ref' || fields.target.shapeId !== receiver.shapeId) continue
        const member = classMemberOf(classes, plan.source.declaration, key)
        if (
          member?.kind !== 'method' ||
          member.method.callable !== id ||
          classPrototypeMethodMutableOf(classes, plan.source.declaration, key)
        )
          continue
        if (
          plan.fields.some(
            ({ field, read }) =>
              field.key === key &&
              read.kind === 'bound-method' &&
              representationKey(field.value) === representationKey(operation.callee.representation)
          )
        )
          return true
      }
    }
    return false
  }
  const pendingCalls: Extract<IrOperation, { kind: 'call' }>[] = []
  const fieldReads: Extract<IrOperation, { kind: 'get' }>[] = []
  const seedMethodValue = (cell: OriginCell, representation: Representation): void => {
    if (representation.kind === 'optional') seedMethodValue(cell, representation.payload)
    else if (representation.kind === 'borrowed-ref') seedMethodValue(cell, representation.referent)
    else if (representation.kind === 'tagged-union') for (const arm of representation.arms) seedMethodValue(cell, arm.value)
    else if (representation.kind === 'function') {
      if (instanceMethods.has(representation.functionId)) addFunction(cell, representation.functionId)
    } else if (representation.kind === 'function-family' || representation.kind === 'function-value-family')
      for (const id of representation.members) if (instanceMethods.has(id)) addFunction(cell, id)
  }
  // The live views a `convert` installs over the converted value itself: the
  // conversion when it is the view, or else each identity-transporting node
  // of its recipe from a part of the operand to a part of the result -- an
  // optional's payload, a borrowed referent, a union's arm. `options = {}`
  // parameters receive their argument as `optional(view target)`, and a
  // record passed where a union is declared becomes a view in one arm: the
  // value can still be that view, and a reader must see its routes.
  const convertViews = new Map<IrOperation, readonly ConversionNode[]>()
  const valuePartsOf = (representation: Representation, into: Set<string>): Set<string> => {
    const key = representationKey(representation)
    if (into.has(key)) return into
    into.add(key)
    if (representation.kind === 'optional') valuePartsOf(representation.payload, into)
    else if (representation.kind === 'borrowed-ref') valuePartsOf(representation.referent, into)
    else if (representation.kind === 'tagged-union') for (const arm of representation.arms) valuePartsOf(arm.value, into)
    return into
  }
  // The views a convert installs over the whole converted value (or the
  // payload an optional or borrow wraps). Only these mark a cell as holding a
  // view whose origin may be an allocation of another layout; a view over one
  // arm of a union, or one a field access adapts, does not widen which heaps
  // the cell's transports carry.
  const wholeValueViews = new Set<ConversionNodeId>()
  const convertViewsOf = (operation: Extract<IrOperation, { kind: 'convert' }>): readonly ConversionNode[] => {
    let held = convertViews.get(operation)
    if (held !== undefined) return held
    const found: ConversionNode[] = []
    const node = conversions?.nodeById(operation.conversionUse)
    const from = operation.source.representation
    const to = operation.result.representation
    if (node && conversions) {
      if (
        nativeFieldViewIdentityTransportOf(node) &&
        representationKey(node.source) === representationKey(from) &&
        representationKey(node.target) === representationKey(to)
      )
        wholeValueViews.add(node.id)
      // An exact transport into a union still installs each arm's view as its
      // own node (`WriteConcern.fromOptions(client.s.options)` lands the
      // options record as the union's record arm): that child is installed over
      // this operand too, not somewhere this solve does not track.
      const sources = valuePartsOf(from, new Set())
      const targets = valuePartsOf(to, new Set())
      const payload = to.kind === 'optional' ? to.payload : to.kind === 'borrowed-ref' ? to.referent : null
      const unwrapped = from.kind === 'optional' ? from.payload : from.kind === 'borrowed-ref' ? from.referent : null
      for (const child of recipeClosureOf([node], conversions.nodeById).values())
        if (
          nativeFieldViewIdentityTransportOf(child) &&
          sources.has(representationKey(child.source)) &&
          targets.has(representationKey(child.target))
        ) {
          found.push(child)
          const source = representationKey(child.source)
          if (
            payload !== null &&
            representationKey(child.target) === representationKey(payload) &&
            (source === representationKey(from) || (unwrapped !== null && source === representationKey(unwrapped)))
          )
            wholeValueViews.add(child.id)
        }
    }
    convertViews.set(operation, (held = found))
    return held
  }
  // The live views an access's own adaptation installs, by the value each is
  // installed over: an identity-transporting node, in the closure of a read's
  // field- or index-read recipe or a store's field- or dynamic-write recipe,
  // that installs a plan over the converted value itself. A recipe from the
  // receiver's carrier adapts the receiver for this access alone -- the view
  // is consumed by the access and never stored; one from a store's value
  // carrier is what lands in the slot; one into a read's result carrier is
  // the read's result. A recipe matching none of those is not classified.
  type AccessView = { readonly node: ConversionNode; readonly over: 'receiver' | 'stored' | 'result' | 'unclassified' }
  const accessViews = new Map<IrOperation, readonly AccessView[]>()
  const accessValueViewsOf = (
    node: ConversionNode,
    source: Representation,
    target: Representation,
    resolve: (id: ConversionNodeId) => ConversionNode | null
  ): readonly ConversionNode[] => {
    let sources: ReadonlySet<string> | undefined
    let targets: ReadonlySet<string> | undefined
    // Field callbacks own their conversions. A nested reader attaches when
    // its field is read, and is not an installed view over the enclosing value.
    return [...recipeClosureOf([node], resolve).values()].filter(
      (child) =>
        nativeFieldViewInstalledPlansOf(child).length > 0 &&
        (sources ??= valuePartsOf(source, new Set())).has(representationKey(child.source)) &&
        (targets ??= valuePartsOf(target, new Set())).has(representationKey(child.target))
    )
  }
  const accessRecipeViewsOf = (operation: IrOperation): readonly AccessView[] => {
    let held = accessViews.get(operation)
    if (held !== undefined) return held
    const found: AccessView[] = []
    if (conversions && (operation.kind === 'get' || operation.kind === 'set'))
      for (const recipe of operation.conversionRecipes ?? []) {
        const roles = operation.kind === 'get' ? ['field-read', 'index-read'] : ['field-write', 'dynamic-write']
        if (!roles.includes(recipe.role)) continue
        const node = conversions.nodeById(recipe.conversion)
        if (!node) continue
        const source = representationKey(recipe.source)
        const overs: AccessView['over'][] = []
        if (source === representationKey(operation.receiver.representation)) overs.push('receiver')
        if (operation.kind === 'set' && source === representationKey(operation.value.representation)) overs.push('stored')
        if (operation.kind === 'get' && representationKey(recipe.target) === representationKey(operation.result.representation))
          overs.push('result')
        if (overs.length === 0) overs.push('unclassified')
        for (const child of accessValueViewsOf(node, recipe.source, recipe.target, conversions.nodeById))
          for (const over of overs)
            if (!found.some((entry) => entry.node === child && entry.over === over)) found.push({ node: child, over })
      }
    if (conversions && operation.kind === 'get' && operation.nativeCallableDataSlot) {
      const slot = operation.nativeCallableDataSlot
      const conversion = slot.optionalRead?.present ?? slot.presentRead?.conversion
      const node = conversion && conversions.nodeById(conversion)
      if (node) {
        const source = slot.optionalRead ? slot.storage : slot.value.representation
        for (const child of accessValueViewsOf(node, source, operation.result.representation, conversions.nodeById))
          if (!found.some((entry) => entry.node === child && entry.over === 'result')) found.push({ node: child, over: 'result' })
      }
    }
    // A store through a live view converts the value into each slot carrier
    // it may land in: those views are stored, exactly as a recipe's.
    if (conversions && operation.kind === 'set')
      for (const target of operation.nativeFieldViewWrite?.targets ?? []) {
        const node = target.conversion === null ? null : conversions.nodeById(target.conversion)
        if (!node || target.target === null) continue
        for (const child of accessValueViewsOf(node, operation.value.representation, target.target, conversions.nodeById))
          if (!found.some((entry) => entry.node === child && entry.over === 'stored')) found.push({ node: child, over: 'stored' })
      }
    accessViews.set(operation, (held = found))
    return held
  }
  // The stores whose stored views the solve placed on every slot they
  // reached, or whose value escaped to storage no reader follows.
  const coveredStores = new Set<IrOperation>()
  const callableFieldInstallations = new Map<IrOperation, readonly OriginCell[]>()
  const watchedViewOrigins = process.env['GEA_NATIVE_FIELD_VIEW_ORIGIN_DEBUG']?.split(',').filter(Boolean)
  const reportedViewOrigins = new Set<string>()
  const reportViewOrigin = (id: ConversionNodeId, operation: IrOperation, route: string, upstream?: ConversionNodeId): void => {
    if (!watchedViewOrigins?.some((pattern) => id.includes(pattern))) return
    const fingerprint = `${operation.lineage}:${id}:${route}:${upstream ?? ''}`
    if (reportedViewOrigins.has(fingerprint) || reportedViewOrigins.size >= 40) return
    reportedViewOrigins.add(fingerprint)
    console.error('[NATIVE-FIELD-VIEW-ORIGIN]', JSON.stringify({ at: operation.lineage, route, id, upstream }))
  }
  const storeViews = (operation: IrOperation, targets: readonly OriginCell[], from = 0): void => {
    coveredStores.add(operation)
    for (const { node, over } of accessRecipeViewsOf(operation))
      if (over === 'stored')
        for (let at = from; at < targets.length; at++) {
          const cell = targets[at]!
          if (!cell.fieldViews.has(node.id)) {
            reportViewOrigin(node.id, operation, 'stored field')
            ownSet(cell.fieldViews, emptyFieldViews, (own) => cell.installFieldViews(own)).add(node.id)
            changed(cell)
          }
        }
  }
  const processOperation = (operation: IrOperation): void => {
    const result = resultOfIrOperation(operation)
    // A read whose result adaptation installs a live view (a class instance
    // read into a union's `{}` arm) produces that view, exactly as a
    // `convert` does: its node rides the result's cell, on every path, so a
    // later view over the value sees it among its possible sources.
    if (operation.kind === 'get')
      for (const { node, over } of accessRecipeViewsOf(operation)) {
        if (over !== 'result') continue
        const cell = value(operation.result.id)
        if (!cell.fieldViews.has(node.id)) {
          reportViewOrigin(node.id, operation, 'field read result')
          ownSet(cell.fieldViews, emptyFieldViews, (own) => cell.installFieldViews(own)).add(node.id)
          changed(cell)
        }
      }
    // A method identity in a carrier describes the value, not an invocation.
    // Publish it when that value is produced/used so ordinary escape edges also
    // cover detached methods without rooting every method in every layout.
    for (const operand of operandsOfIrOperation(operation)) seedMethodValue(value(operand.value), operand.representation)
    if (result) seedMethodValue(value(result.id), result.representation)
    if (operation.kind === 'call' && operation.fixedDataDefinition?.nativeFieldProtocol === 'unused') {
      const recipe = operation.fixedDataDefinition
      const target = operation.arguments[0]
      const descriptor = operation.arguments[2]
      const node = recipe.conversion === null ? null : conversions?.nodeById(recipe.conversion)
      if (
        !target ||
        !descriptor ||
        representationKey(target.representation) !== recipe.target ||
        representationKey(descriptor.representation) !== recipe.descriptor ||
        (recipe.value === null
          ? recipe.attributesOnly === undefined ||
            recipe.conversion !== null ||
            (recipe.attributesOnly.absence === null && recipe.attributesOnly.initialized === null)
          : !node ||
            representationKey(node.source) !== representationKey(recipe.value.value) ||
            representationKey(node.target) !== representationKey(recipe.held))
      ) {
        untrusted(operation)
        return
      }
      if (recipe.value === null) {
        // Attribute changes neither observe nor replace the payload. The
        // independently replayed recipe owns initial presence/Undefined
        // creation, so a field implementation origin is retained as-is.
        if (operation.result) link(value(target.value), value(operation.result.id))
        return
      }
      // This is the same sealed native update reflection and emission consume,
      // not a call to an unknown implementation of Object.defineProperty.
      heapEffect(operation, () => {
        const targets = slotsOf(target, recipe.field.key)
        const sources = slotsOf(descriptor, recipe.value!.key)
        if (targets === null || sources === null) {
          untrusted(operation)
          return true
        }
        for (const destination of targets)
          if (nativePayloadTransportMatches(node!.source, node!.target, node!))
            for (const source of sources) linkPayload(source, destination, [node!.target])
          else if (
            representationKey(node!.source) === representationKey(node!.target) ||
            nativeClassReferenceTransportMatches(node!.source, node!.target, node!) ||
            transportsCallablePrefix(node!.source, node!.target, node!) ||
            nativeCallableIdentityTransportMatches(node!.source, node!.target, node!)
          )
            for (const source of sources) link(source, destination)
          else external(destination, recipe.held, 'unmodeled-native-definition-value')
        return targets.length > 0 && sources.length > 0
      })
      if (operation.result) link(value(target.value), value(operation.result.id))
      for (const operand of operandsOfIrOperation(operation))
        if (!producers.has(operand.value)) external(value(operand.value), operand.representation)
      return
    }
    if (nativeDictionaryTransportOf(operation)) {
      if (operation.kind === 'allocate-record' || operation.kind === 'allocate-ordinary-object') {
        const heap = seedAllocation(operation.result.id, operation.result.representation)[0]
        const entries = heap?.fields.get('')?.cell
        if (!entries) untrusted(operation)
        else if (operation.kind === 'allocate-record')
          for (const field of operation.fields) storeDictionaryEntry(entries, field.key, value(field.value.value))
      } else if (operation.kind === 'get' || operation.kind === 'set' || operation.kind === 'define-own-property') {
        if (operation.kind === 'get') fieldReads.push(operation)
        const key = keyOf(operation.key)
        const progress: SlotLinkProgress = { done: 0, epoch: -1 }
        heapEffect(
          operation,
          () => {
            const startEpoch = heapEpoch
            const slots = slotsOf(operation.receiver, '')
            if (slots === null) {
              untrusted(operation)
              return true
            }
            for (let at = resumedLinkFrom(progress, slots.length); at < slots.length; at++)
              if (operation.kind === 'get') link(dictionaryEntryOf(slots[at]!, key), value(operation.result.id))
              else storeDictionaryEntry(slots[at]!, key, value(operation.value.value))
            linkedThrough(progress, slots.length, startEpoch)
            return slots.length > 0
          },
          undefined,
          operation.receiver.value
        )
        // Stores thread the container onward. The assignment expression's RHS
        // already has its own SSA value, as for native class accessor stores.
        if (operation.kind !== 'get' && operation.result)
          if (representationKey(operation.result.representation) === representationKey(operation.receiver.representation))
            link(value(operation.receiver.value), value(operation.result.id))
          else external(value(operation.result.id), operation.result.representation, 'unmodeled-dictionary-store-result')
      }
      // Deletion and existence queries only inspect native entry metadata.
      for (const operand of operandsOfIrOperation(operation))
        if (!producers.has(operand.value)) external(value(operand.value), operand.representation)
      return
    }
    if (operation.kind === 'get' || operation.kind === 'set') {
      const receiver = operation.receiver.representation
      const viewKey = keyOf(operation.key)
      // The representation of a structural parameter can retain the
      // concrete class beside the declared record. Follow both arms to
      // the original heap, as for an explicit live projection.
      // Specialization can eliminate the structural arm entirely, leaving
      // a read of an optional unknown member on a concrete class. Retain the
      // source prototype proof and reject inherited or subclass members.
      const specializedExtension =
        operation.kind === 'get' &&
        receiver.kind === 'class-ref' &&
        operation.result.representation.kind === 'dynamic' &&
        viewKey !== null &&
        operation.ordinaryObjectPrototypeKeyAbsent === true &&
        classFamilyLacksKey(classes, receiver.declaration, viewKey)
      const missingClassSlots =
        specializedExtension && receiver.kind === 'class-ref'
          ? [receiver.declaration]
          : operation.kind === 'get' &&
              receiver.kind === 'tagged-union' &&
              viewKey !== null &&
              operation.ordinaryObjectPrototypeKeyAbsent === true &&
              receiver.arms.some(({ value }) => optionalDataField(value, viewKey)) &&
              receiver.arms.every(({ value }) => value.kind === 'class-ref' || optionalDataField(value, viewKey))
            ? // A guarded second read can have a narrowed, present-only result.
              // This effect proves no getter on the class, never an undefined
              // result. The result origin stays open regardless of its carrier.
              receiver.arms.flatMap(({ value }) =>
                value.kind === 'class-ref' && classFamilyLacksKey(classes, value.declaration, viewKey) ? [value.declaration] : []
              )
            : null
      if ((missingClassSlots?.length || nativeFieldViewCarrierNeedsReceipt(receiver, viewShapes)) && viewKey !== null) {
        if (operation.kind === 'get') fieldReads.push(operation)
        // Keyed by the receiver, like every other slot effect: it reads only the
        // receiver's own cell and the heap layouts (`heapEpoch`), and replaying
        // it on every settle pass re-linked every edge it had already linked --
        // a fifth of a whole-compiler solve.
        //
        // A replay resumes where the last complete run stopped: over the
        // heaps as every slot effect does (`resumedLinkFrom`), whose writes
        // here -- an edge, a method fallback -- are as permanent, and over the
        // receiver's views, which only grow and whose answers are fixed.
        let doneViews = 0
        const progress: SlotLinkProgress = { done: 0, epoch: -1 }
        // Created on first use, exactly when `value` first created them before.
        let original: OriginCell | undefined
        let resultCell: OriginCell | undefined
        heapEffect(
          operation,
          () => {
            const startEpoch = heapEpoch
            original ??= value(operation.receiver.value)
            if (
              operation.kind === 'get' &&
              !original.unknown &&
              original.descriptorSnapshots.size > 0 &&
              ['value', 'writable', 'enumerable', 'configurable'].includes(viewKey)
            ) {
              // A captured descriptor owns a fresh native field table, rather
              // than an ordinary record heap. Losing a field value's identity
              // cannot publish that snapshot or execute the source accessor.
              external(value(operation.result.id), operation.result.representation, 'native-descriptor-snapshot-field')
              return true
            }
            if (operation.kind === 'get' && original.fieldViews.size > doneViews) {
              const result = (resultCell ??= value(operation.result.id))
              let at = 0
              for (const view of original.fieldViews) {
                if (at++ < doneViews) continue
                for (const id of fieldReadViewsOf(view, viewKey, operation.result.representation))
                  if (!result.fieldViews.has(id)) {
                    reportViewOrigin(id, operation, 'read through installed view', view)
                    ownSet(result.fieldViews, emptyFieldViews, (own) => result.installFieldViews(own)).add(id)
                    changed(result)
                  }
              }
              doneViews = at
            }
            const heaps = heapsAt(operation.receiver, viewKey, operation)
            if (heaps === null) return true
            if (heaps.length === 0) return false
            for (let index = resumedHeapLinkFrom(progress, heaps); index < heaps.length; index++) {
              const heap = heaps[index]!
              const member = heap.declaration === null ? null : classMemberOf(classes, heap.declaration, viewKey)
              if (member?.kind === 'accessor') {
                const callable = operation.kind === 'get' ? member.accessor.getter : member.accessor.setter
                // Missing [[Set]] is an ordinary false result (and strict-mode
                // TypeError); it invokes neither half of this accessor.
                if (callable === null && operation.kind === 'set') continue
                if (callable === null || !bodyById.has(callable)) {
                  untrusted(operation)
                  return true
                }
                // The accessor's parameter and return cells appear only once its
                // body is processed, so this run may not be replayed from memory.
                presenceConsulted = true
                replayUnsafe = true
                invoke(
                  callable,
                  operation.kind === 'get' ? [] : [operation.value],
                  value(operation.receiver.value),
                  operation.kind === 'get' ? value(operation.result.id) : null
                )
              } else if (member?.kind === 'method' && !heap.fields.has(viewKey) && operation.kind === 'get') {
                if (member.method.callable === null || classPrototypeMethodMutableOf(classes, heap.declaration!, viewKey)) {
                  untrusted(operation)
                  return true
                }
                addFunction(value(operation.result.id), member.method.callable)
              } else {
                const slot = heap.fields.get(viewKey)
                if (!heap.valid || !slot) {
                  if (operation.kind === 'get' && originalDescriptorAbsent(operation, viewKey, heap)) continue
                  // A live class projection can supply an optional data
                  // extension with no physical field on the instance.
                  // Reading the extension does not expose the instance.
                  // Later writes can change the result, so give the result
                  // an unknown origin rather than assuming it is absent.
                  if (
                    operation.kind === 'get' &&
                    operation.ordinaryObjectPrototypeKeyAbsent === true &&
                    !original.unknown &&
                    heap.valid &&
                    heap.declaration !== null &&
                    member === null &&
                    (missingClassSlots?.includes(heap.declaration) ||
                      ((receiver.kind === 'record' || receiver.kind === 'native-record-ref') &&
                        optionalClassExtension(original, heap.declaration, receiver.shapeId, viewKey)))
                  ) {
                    external(value(operation.result.id), operation.result.representation, 'native-optional-class-extension')
                    continue
                  }
                  // A read cannot reject its own missing-slot proof before
                  // allocation and alias origins have reached the fixed point.
                  // Unresolved effects are rejected by the final worklist.
                  if (operation.kind === 'get') return false
                  untrusted(operation)
                  return true
                }
                if (operation.kind === 'get') link(slot.cell, (resultCell ??= value(operation.result.id)))
                else link(value(operation.value.value), slot.cell)
              }
            }
            linkedThrough(progress, heaps.length, startEpoch)
            return true
          },
          undefined,
          operation.receiver.value
        )
        if (operation.kind === 'set' && operation.result) link(value(operation.receiver.value), value(operation.result.id))
        return
      }
      const staticCell = nativeConstructorStaticCellOf(operation, keyOf(operation.key), classes, staticSlots, conversions)
      if (staticCell !== null) {
        const slot = staticHeaps.get(staticCell.owner)!.fields.get(staticCell.key)!
        if (operation.kind === 'get') {
          fieldReads.push(operation)
          linkPayload(slot.cell, value(operation.result.id), [operation.result.representation])
        } else {
          linkPayload(value(operation.value.value), slot.cell, [slot.representation])
          storeViews(operation, [slot.cell])
          if (operation.result) link(value(operation.receiver.value), value(operation.result.id))
        }
        for (const operand of operandsOfIrOperation(operation))
          if (!producers.has(operand.value)) external(value(operand.value), operand.representation)
        return
      }
      const staticEntry = nativeConstructorAccessorEntryOf(operation, keyOf(operation.key), classes, (id) => bodyById.get(id), conversions)
      if (staticEntry !== null) {
        if (operation.kind === 'get') fieldReads.push(operation)
        heapEffect(operation, () => {
          const constructor = value(operation.receiver.value)
          if (constructor.unknown || constructor.escaped) {
            untrusted(operation)
            return true
          }
          if (constructor.heaps.size === 0) return false
          invoke(
            staticEntry.functionId,
            staticEntry.arguments,
            staticEntry.receiver === null ? null : value(staticEntry.receiver.value),
            null
          )
          if (operation.kind === 'get') {
            const returned = returns.get(staticEntry.functionId)
            if (returned) linkPayload(returned, value(operation.result.id), [operation.result.representation])
          } else if (operation.result) link(value(operation.receiver.value), value(operation.result.id))
          return true
        })
        for (const operand of operandsOfIrOperation(operation))
          if (!producers.has(operand.value)) external(value(operand.value), operand.representation)
        return
      }
      const entry = nativeClassAccessorEntryOf(operation, keyOf(operation.key), classes, (id) => bodyById.get(id), conversions)
      if (entry) {
        if (operation.kind === 'get') fieldReads.push(operation)
        invoke(
          entry.functionId,
          entry.arguments,
          value(operation.receiver.value),
          operation.kind === 'get' ? value(operation.result.id) : null
        )
        if (operation.kind === 'set' && operation.result) {
          // A lowered property store threads the receiver onward; the source
          // assignment expression already retains its RHS in a separate SSA.
          const source =
            representationKey(operation.result.representation) === representationKey(operation.receiver.representation)
              ? operation.receiver
              : null
          if (source) link(value(source.value), value(operation.result.id))
          else external(value(operation.result.id), operation.result.representation, 'unmodeled-setter-result')
        }
        for (const operand of operandsOfIrOperation(operation))
          if (!producers.has(operand.value)) external(value(operand.value), operand.representation)
        return
      }
    }
    if (nativeSequenceTransportOf(operation)) {
      if (operation.kind === 'get-iterator') {
        const carried = operation.receiver.representation
        const source = carried.kind === 'optional' ? carried.payload : carried
        if (source.kind === 'array-object' || source.kind === 'iterator' || source.kind === 'record')
          // The cursor retains this allocation's storage, not every container
          // with the same element type. Publication of the cursor still flows
          // back to its source, just as publication of an ordinary alias does.
          link(value(operation.receiver.value), value(operation.result.id))
        else external(value(operation.result.id), operation.result.representation, 'unmodeled-native-sequence-storage')
      } else if (operation.kind === 'iterator-next') {
        const output = value(operation.result.id)
        const unknownResult = (): void => external(output, operation.result.representation, 'unmodeled-native-sequence-element')
        heapEffect(
          operation,
          () => {
            const cursor = value(operation.iterator.value)
            if (cursor.unknown) unknownResult()
            for (const heap of cursor.heaps) {
              if (!heap.valid) {
                unknownResult()
                continue
              }
              const elements = heap.fields.has('') ? [heap.fields.get('')!] : [...heap.fields.values()]
              for (const element of elements) link(element.cell, output)
            }
            return cursor.unknown || cursor.heaps.size > 0
          },
          unknownResult
        )
      }
      // Native stepping/metadata inspection cannot invoke an unknown getter.
      // A missing element origin loses only the result's identity, not the
      // identities of every method stored on the source's objects.
      return
    }
    switch (operation.kind) {
      case 'bind-callable':
        if (operation.sourceFunctionId !== null) addFunction(value(operation.source.value), operation.sourceFunctionId)
        untrusted(operation)
        break
      case 'allocate-callable':
        addFunction(value(operation.result.id), operation.functionId)
        // An ordinary constructor's implicit receiver is not its void return
        // cell. Publication still exposes instances created by external callers.
        if (bodyById.get(operation.functionId)?.construct)
          seedHeaps(value(operation.result.id), bodyById.get(operation.functionId)!.construct!.result)
        break
      case 'allocate-proxy': {
        const heap = seedAllocation(operation.result.id, operation.result.representation)[0]
        if (operation.result.representation.kind !== 'proxy-object' || heap?.proxy !== true) {
          untrusted(operation)
          break
        }
        link(value(operation.target.value), heap.fields.get('target')!.cell)
        link(value(operation.handler.value), heap.fields.get('handler')!.cell)
        if (heap.template !== undefined) {
          const allocated = proxyAllocations.get(heap.template) ?? []
          if (!allocated.includes(heap)) allocated.push(heap)
          proxyAllocations.set(heap.template, allocated)
        }
        break
      }
      case 'proxy-part': {
        // A proxy's carrier is a native type only compiled code allocates,
        // so a holder of that carrier the solve cannot name -- unknown, or
        // still empty once every origin has settled -- holds one of the
        // carrier's compiled allocations, each with its own parts. An empty
        // holder is not rejected: rejecting it publishes the trap calls its
        // parts feed before their callees can arrive.
        const compiledAllocations = (): NativeHeap[] | null => {
          const carrier = operation.proxy.representation.kind === 'proxy-object' ? nativeReferences(operation.proxy.representation) : null
          return proxyAllocationsComplete && carrier?.complete === true && !carrier.heaps.some((heap) => foreignProxyCarriers.has(heap))
            ? carrier.heaps.flatMap((summary) => proxyAllocations.get(summary) ?? [])
            : null
        }
        // [[ProxyTarget]] and [[ProxyHandler]] are internal slots that no
        // holder can replace (`observeProxy`), so their parts stay exact.
        const linkParts = (heaps: readonly NativeHeap[]): boolean => {
          for (const heap of heaps) {
            const part = heap.fields.get(operation.part)
            if (
              !heap.valid ||
              heap.proxy !== true ||
              !part ||
              representationKey(part.representation) !== representationKey(operation.result.representation)
            ) {
              untrusted(operation)
              return false
            }
            link(part.cell, value(operation.result.id))
          }
          return true
        }
        heapEffect(operation, () => {
          const proxy = value(operation.proxy.value)
          const allocations = proxy.unknown || (proxyHoldersSettled && proxy.heaps.size === 0) ? compiledAllocations() : []
          if (allocations === null) {
            untrusted(operation)
            return true
          }
          const heaps = [...new Set([...proxy.heaps, ...allocations])]
          return !linkParts(heaps) || heaps.length > 0 || proxyHoldersSettled
        })
        break
      }
      case 'allocate-constructor': {
        const callable = value(operation.result.id)
        if (!callable.documentBlocked) {
          callable.documentBlocked = true
          changed(callable)
        }
        // Publishing the constructor publishes its future instances too.
        // Its ordinary return cell is void, so that escape cannot be found by
        // following constructor-body returns like an ordinary factory's.
        const heap = classHeaps.get(operation.declaration)
        if (heap) addHeap(value(operation.result.id), heap)
        for (const heap of constructorHeapsOf(operation.declaration)) addHeap(value(operation.result.id), heap)
        const layout = classLayoutOfCopy(classes, operation.declaration)
        if (layout) for (const id of constructionEntriesOf(layout)) addFunction(value(operation.result.id), id)
        break
      }
      case 'constant':
        if (operation.literal !== 'undefined' && operation.literal !== 'null') {
          const cell = value(operation.result.id)
          if (!cell.documentBlocked) {
            cell.documentBlocked = true
            changed(cell)
          }
        }
        break
      case 'parameter':
      case 'jump':
      case 'branch':
      case 'switch':
      case 'test':
      case 'proxy-arm-test':
      case 'proxy-trap-check':
        break
      case 'receiver': {
        const id = owner.get(operation)!
        const receiver = lexicalReceivers.get(id) ?? frameReceivers.get(id)
        if (receiver) link(receiver, value(operation.result.id))
        break
      }
      case 'allocate-ordinary-object':
      case 'allocate-record': {
        const references = nativeReferences(operation.result.representation)
        seedAllocation(operation.result.id, operation.result.representation, undefined, operation.ordinaryObjectPrototype === true)
        if (!references.complete || references.heaps.length !== 1 || !references.heaps[0]!.valid) {
          untrusted(operation)
          break
        }
        for (const field of operation.kind === 'allocate-record' ? operation.fields : []) {
          const slots = slotsOf({ value: operation.result.id, representation: operation.result.representation }, field.key)
          if (slots) for (const slot of slots) link(value(field.value.value), slot)
          else untrusted(operation)
        }
        break
      }
      case 'allocate-array-object': {
        const heap = seedAllocation(operation.result.id, operation.result.representation)[0]
        const elements = heap?.fields.get('')?.cell
        if (!elements || !nativeArrayTransportOf(operation, null)) {
          untrusted(operation)
          break
        }
        for (const slot of operation.elements) {
          if (slot.kind === 'element') link(value(slot.value.value), elements)
          else if (slot.kind === 'spread') {
            heapEffect(
              operation,
              () => {
                const sources = slotsOf(slot.value, '')
                if (sources === null) {
                  untrusted(operation)
                  return true
                }
                for (const source of sources) link(source, elements)
                return sources.length > 0
              },
              undefined,
              slot.value.value
            )
          }
        }
        break
      }
      case 'binding-write':
        link(value(operation.value.value), binding(operation.declaration))
        if (!['local', 'region'].includes(placements.get(operation.declaration)?.storage.kind ?? ''))
          markEscaped(value(operation.value.value), undefined, [operation])
        break
      case 'binding-read': {
        const reaching = reachingBindingWrites.get(operation.result.id)
        if (reaching) for (const write of reaching) link(value(write), value(operation.result.id))
        else link(binding(operation.declaration), value(operation.result.id))
        if (!['local', 'region'].includes(placements.get(operation.declaration)?.storage.kind ?? ''))
          external(value(operation.result.id), operation.result.representation)
        if (operation.closedCallable)
          for (const id of operation.closedCallable.kind === 'exact'
            ? [operation.closedCallable.functionId]
            : operation.closedCallable.functionIds)
            addFunction(value(operation.result.id), id)
        break
      }
      case 'phi':
        for (const incoming of operation.incoming) link(value(incoming.value.value), value(operation.result.id))
        break
      case 'return':
        if (operation.value) link(value(operation.value.value), returns.get(owner.get(operation)!)!)
        break
      case 'get': {
        const privateSlot = operation.privateNativeCallableSlot
        if (privateSlot && representationKey(privateSlot.value.representation) === representationKey(operation.result.representation)) {
          link(value(privateSlot.value.value), value(operation.result.id))
          break
        }
        if (fusedReads.has(operation)) break
        if (operation.logicalReceiver === 'ignored') {
          markIgnoredLogicalReceiver(value(operation.result.id))
          break
        }
        if (operation.logicalReceiver === 'native' || operation.logicalReceiver === 'dynamic')
          markLogicalReceiver(value(operation.result.id), operation.logicalReceiver === 'dynamic')
        if ((operation.methodValueRecipes?.length ?? 0) > 0)
          markLogicalReceiver(
            value(operation.result.id),
            operation.methodValueRecipes!.some((recipe) => {
              const node = conversions?.nodeById(recipe.conversion)
              return (
                node !== undefined &&
                node !== null &&
                'materializer' in node.capability &&
                node.capability.materializer.nativeMethod?.receiver.kind === 'dynamic'
              )
            })
          )
        const key = keyOf(operation.key)
        const staticMethods = nativeConstructorMethodBodiesOf(operation, key, classes, operations, placements, constructorMutationsOf)
        if (staticMethods !== null) {
          for (const callable of staticMethods) addFunction(value(operation.result.id), callable)
          break
        }
        if (nativeArrayTransportOf(operation, key)) {
          if (key !== 'length') {
            fieldReads.push(operation)
            const progress: SlotLinkProgress = { done: 0, epoch: -1 }
            heapEffect(
              operation,
              () => {
                const startEpoch = heapEpoch
                const sources = slotsOf(operation.receiver, '')
                if (sources === null) {
                  untrusted(operation)
                  return true
                }
                for (let at = resumedLinkFrom(progress, sources.length); at < sources.length; at++)
                  link(sources[at]!, value(operation.result.id))
                linkedThrough(progress, sources.length, startEpoch)
                return sources.length > 0
              },
              undefined,
              operation.receiver.value
            )
          }
          break
        }
        if (key !== null && slotTemplatesOf(operation.receiver.representation, key) !== null) {
          fieldReads.push(operation)
          // A checked record-arm projection may have no surviving heap
          // when every caller supplied a class without this optional key.
          // The record's own data load has no accessor or prototype effect.
          // Losing its result origin must not publish the discarded arms.
          const projected = producers.get(operation.receiver.value)
          const selection = projected?.kind === 'convert' ? conversions?.nodeById(projected.conversionUse) : null
          const projectedData =
            operation.ordinaryObjectPrototypeKeyAbsent === true &&
            selection?.capability.kind === 'static' &&
            selection.capability.materializer.id === EXACT_ARM_MATERIALIZER &&
            representationKey(selection.target) === representationKey(operation.receiver.representation) &&
            optionalDataField(selection.target, key)
          const progress: SlotLinkProgress = { done: 0, epoch: -1 }
          heapEffect(
            operation,
            () => {
              const startEpoch = heapEpoch
              const receiver = value(operation.receiver.value)
              if (
                !receiver.unknown &&
                receiver.descriptorSnapshots.size > 0 &&
                ['value', 'writable', 'enumerable', 'configurable'].includes(key)
              ) {
                // Captured descriptor fields are native data on a new object.
                // Their value's identity may be unknown without exposing the
                // snapshot owner or invoking the original accessor.
                external(value(operation.result.id), operation.result.representation, 'native-descriptor-snapshot-field')
                return true
              }
              const sources = slotsOf(operation.receiver, key, operation)
              if (sources === null) {
                untrusted(operation)
                return true
              }
              for (let at = resumedLinkFrom(progress, sources.length); at < sources.length; at++)
                link(sources[at]!, value(operation.result.id))
              linkedThrough(progress, sources.length, startEpoch)
              return sources.length > 0
            },
            projectedData ? () => external(value(operation.result.id), operation.result.representation, 'empty-record-arm') : undefined,
            operation.receiver.value
          )
        } else if (operation.closedCallable) {
          for (const id of operation.closedCallable.kind === 'exact'
            ? [operation.closedCallable.functionId]
            : operation.closedCallable.functionIds)
            addFunction(value(operation.result.id), id)
        } else untrusted(operation)
        break
      }
      case 'set':
      case 'define-own-property': {
        if (
          operation.kind === 'set' &&
          conversions !== undefined &&
          nativeCallablePrimitiveDataWritePreservesOwner(operation, conversions, (id) => producers.get(id))
        ) {
          // The receipt models a data-only primitive store, not a call or an
          // owner publication. Retain the incoming identity without creating
          // one or clearing an earlier unknown/publication edge.
          if (operation.result) {
            const returned =
              representationKey(operation.result.representation) === representationKey(operation.receiver.representation)
                ? operation.receiver
                : representationKey(operation.result.representation) === representationKey(operation.value.representation)
                  ? operation.value
                  : null
            if (returned) link(value(returned.value), value(operation.result.id))
            else untrusted(operation)
          }
          break
        }
        if (operation.kind === 'set' && operation.privateNativeCallableSlot) {
          if (operation.result) link(value(operation.receiver.value), value(operation.result.id))
          break
        }
        const key = keyOf(operation.key)
        const staticCell = nativeConstructorStaticCellOf(operation, key, classes, staticSlots, conversions)
        if (staticCell !== null) {
          const slot = staticHeaps.get(staticCell.owner)!.fields.get(staticCell.key)!
          linkPayload(value(operation.value.value), slot.cell, [slot.representation])
          if (operation.result) link(value(operation.receiver.value), value(operation.result.id))
          break
        }
        if (operation.kind === 'set' && nativeArrayTransportOf(operation, key)) {
          const progress: SlotLinkProgress = { done: 0, epoch: -1 }
          if (key !== 'length')
            heapEffect(
              operation,
              () => {
                const startEpoch = heapEpoch
                const targets = slotsOf(operation.receiver, '')
                if (targets === null) {
                  untrusted(operation)
                  storeViews(operation, [])
                  return true
                }
                const from = resumedLinkFrom(progress, targets.length)
                for (let at = from; at < targets.length; at++) link(value(operation.value.value), targets[at]!)
                storeViews(operation, targets, from)
                linkedThrough(progress, targets.length, startEpoch)
                return targets.length > 0
              },
              undefined,
              operation.receiver.value
            )
          if (operation.result && representationKey(operation.result.representation) === representationKey(operation.value.representation))
            link(value(operation.value.value), value(operation.result.id))
          break
        }
        if (key !== null && slotTemplatesOf(operation.receiver.representation, key) !== null) {
          const progress: SlotLinkProgress = { done: 0, epoch: -1 }
          heapEffect(
            operation,
            () => {
              const startEpoch = heapEpoch
              const targets = slotsOf(operation.receiver, key, operation)
              if (targets === null) {
                callableFieldInstallations.delete(operation)
                untrusted(operation)
                storeViews(operation, [])
                return true
              }
              const from = resumedLinkFrom(progress, targets.length)
              for (let at = from; at < targets.length; at++) link(value(operation.value.value), targets[at]!)
              storeViews(operation, targets, from)
              linkedThrough(progress, targets.length, startEpoch)
              if (
                operation.kind === 'define-own-property' &&
                // A named record literal flows through the same heap slots
                // as an anonymous record. Exclude native-backed layouts and
                // recursive references without a complete field inventory.
                (operation.receiver.representation.kind === 'record' ||
                  (operation.receiver.representation.kind === 'native-record-ref' &&
                    operation.receiver.representation.native === null &&
                    operation.receiver.representation.ownership === 'shared-refcount' &&
                    operation.receiver.representation.recursive === undefined)) &&
                isNativeCallableCarrier(operation.value.representation.kind)
              )
                callableFieldInstallations.set(operation, targets)
              return targets.length > 0
            },
            undefined,
            operation.receiver.value
          )
          if (
            operation.result &&
            representationKey(operation.result.representation) ===
              representationKey(operation.kind === 'set' ? operation.value.representation : operation.receiver.representation)
          )
            link(value(operation.kind === 'set' ? operation.value.value : operation.receiver.value), value(operation.result.id))
        } else {
          untrusted(operation)
          storeViews(operation, [])
        }
        break
      }
      case 'dead-logical-merge-value':
        // It has no normal value or observation. Certification authenticates
        // its exact impossible falsy edge; prior evaluation remains in IR.
        break
      case 'merge-live-arm-rebuild': {
        const source = operation.source.representation
        const payload = source.kind === 'optional' ? source.payload : source
        if (!conversions || payload.kind !== 'tagged-union' || !nativeMergePayloadTransportMatches(operation, conversions)) {
          untrusted(operation)
          break
        }
        // A live source arm and the destination must both admit an allocation.
        // Neither a discarded arm nor a type alone supplies a new origin.
        const live = fresh()
        linkPayload(
          value(operation.source.value),
          live,
          operation.liveArms.map((index) => payload.arms[index]!.value)
        )
        linkPayload(live, value(operation.result.id), [operation.result.representation])
        break
      }
      case 'convert': {
        const node = conversions?.nodeById(operation.conversionUse)
        const from = operation.source.representation
        const to = operation.result.representation
        // A conversion that never completes normally (`unreachable-value` out
        // of a never-produced `undefined`: the dead `return peer` after an
        // absent package's `require`) yields no value, so it carries no
        // identity. Linking its source made that dead value's unknown origin
        // the function's return, and the proxy it really returns lost the
        // handler provenance its trap calls are resolved by.
        if (
          node !== null &&
          node !== undefined &&
          'materializer' in node.capability &&
          node.capability.materializer.normalCompletion === 'never' &&
          representationKey(node.source) === representationKey(from) &&
          representationKey(node.target) === representationKey(to)
        )
          break
        // A Value injected into a union's own `dynamic` arm stays in that arm:
        // it is dispatched by its own [[Get]], never through an installed
        // Document entry protocol, so it does not withdraw the protocol every
        // value reaching the union's Document arm still carries.
        const dynamicArm =
          from.kind === 'dynamic' &&
          to.kind === 'tagged-union' &&
          node?.capability.kind === 'atom' &&
          node.capability.materializer.id === NATIVE_SUM_MATERIALIZER &&
          to.arms.some((arm) => representationKey(arm.value) === representationKey(from))
        if (dynamicArm) documentNeutralCells.add(value(operation.result.id))
        for (const view of convertViewsOf(operation)) {
          const cell = value(operation.result.id)
          if (!cell.fieldViews.has(view.id)) {
            reportViewOrigin(view.id, operation, 'explicit conversion')
            ownSet(cell.fieldViews, emptyFieldViews, (own) => cell.installFieldViews(own)).add(view.id)
            changed(cell)
          }
        }
        const document = node === null || node === undefined ? null : nativeDocumentEntryViewOf(node, conversions?.nodeById)
        if (
          document !== null &&
          node !== null &&
          node !== undefined &&
          representationKey(node.source) === representationKey(from) &&
          representationKey(node.target) === representationKey(to)
        ) {
          const cell = value(operation.result.id)
          cell.documentInstalled = true
          cell.documentBlocked = false
          if (!cell.documents.has(node.id)) {
            ownMap(cell.documents, emptyDocuments, (own) => cell.installDocuments(own)).set(node.id, document)
            changed(cell)
          }
        }
        if (
          node !== undefined &&
          node !== null &&
          node.capability.kind !== 'never' &&
          representationKey(node.source) === representationKey(from) &&
          representationKey(node.target) === representationKey(to)
        ) {
          if (conversions && nativeArrayRootViewPlansOf(node, conversions.nodeById).length > 0) {
            const cell = value(operation.result.id)
            if (!cell.arrayViews.has(node.id)) {
              ownSet(cell.arrayViews, emptyArrayViews, (own) => cell.installArrayViews(own)).add(node.id)
              changed(cell)
            }
          }
          const materializer = 'materializer' in node.capability ? node.capability.materializer : null
          if (materializer?.nativeMethod !== undefined)
            markLogicalReceiver(value(operation.result.id), materializer.nativeMethod.receiver.kind === 'dynamic')
          const callable = to.kind === 'optional' ? abiOfCallee(to.payload) : abiOfCallee(to)
          if (from.kind === 'dynamic' && callable?.receiver === null) markLogicalReceiver(value(operation.result.id), true)
          // A checked dynamic record product builds its callable members with
          // DynamicCarrier::in. Exact native class projections do not rebuild
          // their fields and therefore introduce no adapter provenance.
          if (
            from.kind === 'dynamic' &&
            (to.kind === 'record' || to.kind === 'record-with-index' || (to.kind === 'native-record-ref' && to.native === null))
          ) {
            for (const heap of nativeReferences(to).heaps)
              for (const slot of heap.fields.values()) {
                const field = slot.representation.kind === 'optional' ? slot.representation.payload : slot.representation
                if (abiOfCallee(field)?.receiver === null) markLogicalReceiver(slot.cell, true)
              }
          }
        }
        const native =
          node?.capability.kind === 'identity' ||
          ((node?.capability.kind === 'atom' || node?.capability.kind === 'static') &&
            node.capability.materializer.nativeFieldProtocol === 'unused')
        // Payload identity and the executable entry frame are independent proofs.
        // Register the frame even when native payload transfer wins below.
        const callableEntry = transportsCallablePrefix(from, to, node)
        const products = nativeRecordProductsOf(node).filter((product) => representationKey(product.source) === representationKey(from))
        if (
          products.length > 0 &&
          node &&
          representationKey(node.source) === representationKey(from) &&
          representationKey(node.target) === representationKey(to) &&
          (from.kind === 'record' || from.kind === 'native-record-ref') &&
          from.ownership === 'owned'
        ) {
          const heaps = seedAllocation(
            operation.result.id,
            to,
            products.map((plan) => plan.target),
            true
          )
          for (const product of products)
            for (const field of product.fields) {
              if (!field.identity) continue
              heapEffect(operation, () => {
                const inputs = slotsOf(operation.source, field.key)
                if (inputs === null) return true
                for (const heap of heaps)
                  if (heap.template === recordHeapOf(product.target)) {
                    const slot = heap.fields.get(field.key)
                    if (slot) for (const input of inputs) link(input, slot.cell)
                  }
                return inputs.length > 0
              })
            }
        } else if (nativePayloadTransportMatches(from, to, node)) {
          // Removing just an absence tag or a borrow cannot discard a heap.
          // A field read may have installed a structural view over a class;
          // filtering by the view's record layout loses that class instance.
          const payload = from.kind === 'optional' ? from.payload : from.kind === 'borrowed-ref' ? from.referent : null
          if (payload && representationKey(payload) === representationKey(to))
            link(value(operation.source.value), value(operation.result.id))
          else linkPayload(value(operation.source.value), value(operation.result.id), [to])
        } else if (
          representationKey(from) === representationKey(to) ||
          nativeClassReferenceTransportMatches(from, to, node) ||
          nativeFieldViewIdentityTransportOf(node) ||
          (conversions !== undefined && nativeArrayViewIdentityTransportOf(node, conversions.nodeById)) ||
          callableEntry ||
          nativeGenericSelectorMatches(from, to, node) ||
          nativeCallableIdentityTransportMatches(from, to, node) ||
          nativeCallableDynamicIdentityTransportMatches(from, to, node) ||
          (native && (from.kind === 'undefined' || from.kind === 'null') && to.kind === 'dynamic') ||
          (native && abiOfCallee(from) !== null && abiOfCallee(to) !== null && abiKey(abiOfCallee(from)!) === abiKey(abiOfCallee(to)!))
        )
          link(value(operation.source.value), value(operation.result.id))
        else {
          const destinations =
            conversions === undefined ||
            node === null ||
            node === undefined ||
            representationKey(node.source) !== representationKey(from) ||
            representationKey(node.target) !== representationKey(to)
              ? null
              : dynamicResultCarriersOf(node, conversions.nodeById)
          untrusted(operation, destinations ?? undefined, undefined, dynamicArm)
        }
        break
      }
      case 'construct': {
        if (
          operation.arguments.length === 0 &&
          nativeCallableMapValueOf(operation.result.representation) &&
          nativeHostConstructionOf(operation, conversions)
        ) {
          seedAllocation(operation.result.id, operation.result.representation)
          break
        }
        const branches = nativeClassConstructionOf(operation, classes, (id) => bodyById.get(id), conversions)
        if (branches !== null) {
          const heaps = seedAllocation(operation.result.id, operation.result.representation)
          for (const branch of branches) {
            const receiver = fresh()
            for (const heap of heaps) if (heap.declaration === branch.declaration) addHeap(receiver, heap)
            for (const entry of branch.entries) invoke(entry.functionId, entry.arguments, receiver, null)
          }
          break
        }
        const target = operation.target
        const constructor = target.kind === 'exact' && target.target.kind === 'function' ? target.target.functionId : null
        const layout =
          constructor !== null
            ? classLayoutsConstructedBy(classes, constructor)[0]
            : target.kind === 'exact' && target.target.kind === 'implicit-source-constructor'
              ? classLayoutOfCopy(classes, target.target.classDeclaration)
              : undefined
        const ordinaryBody = constructor === null ? null : bodyById.get(constructor)
        const ordinaryEntry =
          layout === undefined ? (operation.entry ?? explicitObjectConstructEntryOf(operation, ordinaryBody?.abi ?? null)) : undefined
        if (ordinaryEntry && constructMatchesAbi(operation, ordinaryEntry.abi, conversions)) {
          invoke(
            ordinaryEntry.functionId,
            operation.arguments,
            null,
            ordinaryEntry.kind === 'discarded-ordinary-reflect' ? null : value(operation.result.id)
          )
          break
        }
        if (layout === undefined && ordinaryBody && ordinaryConstructBodyMatches(operation, ordinaryBody, conversions)) {
          seedAllocation(operation.result.id, operation.result.representation)
          invoke(constructor!, operation.arguments, ordinaryBody.abi!.receiver === null ? null : value(operation.result.id), null)
          break
        }
        const entries =
          layout?.construct &&
          operation.callee.value === operation.newTarget.value &&
          constructMatchesAbi(operation, layout.construct, conversions)
            ? nativeClassInitializationOf(layout, operation.arguments, classes, (id) => bodyById.get(id), conversions)
            : null
        if (entries !== null) {
          seedAllocation(operation.result.id, operation.result.representation)
          for (const entry of entries) invoke(entry.functionId, entry.arguments, value(operation.result.id), null)
        } else untrusted(operation)
        break
      }
      case 'super-initialize': {
        const id = owner.get(operation)!
        const entries = nativeSuperInitializationOf(operation, bodyById.get(id), classes, (entry) => bodyById.get(entry), conversions)
        const receiver = frameReceivers.get(id)
        if (entries === null || !receiver) untrusted(operation)
        else for (const entry of entries) invoke(entry.functionId, entry.arguments, receiver, null)
        break
      }
      case 'await':
        if (
          operation.result &&
          nativeCallableAwaitSourceOf(
            operation,
            (value) => producers.get(value),
            (id) => bodyById.get(id)
          )
        )
          link(value(operation.operand.value), value(operation.result.id))
        else untrusted(operation)
        break
      case 'has-property':
      case 'own-property-keys':
      case 'get-iterator':
        if (!nativeKeyQueryOf(operation, nativePropertyLayoutOf)) untrusted(operation)
        break
      case 'call':
        if (operation.nativeArrayDescriptorReinstallation) {
          if (operation.result) link(value(operation.nativeArrayDescriptorReinstallation.receiver.value), value(operation.result.id))
          break
        }
        if (operation.nativeArrayDescriptorSnapshot && operation.result) {
          const node = conversions?.nodeById(operation.nativeArrayDescriptorSnapshot.conversion)
          if (
            node &&
            'materializer' in node.capability &&
            node.capability.materializer.nativeDescriptorSnapshot &&
            representationKey(node.target) === representationKey(operation.result.representation)
          ) {
            const snapshot = value(operation.result.id)
            ownSet(snapshot.descriptorSnapshots, emptyDescriptorSnapshots, (own) => snapshot.installDescriptorSnapshots(own)).add(
              operation.result.id
            )
            changed(snapshot)
            break
          }
        }
        if (nativeCarrierPredicateOf(operation)) break
        if (operation.intrinsicReturnIdentity === 'argument0' && operation.result && !operation.argumentsAreSpread) {
          const original = operation.arguments[0]
          if (original !== undefined && representationKey(original.representation) === representationKey(operation.result.representation)) {
            if (
              operation.intrinsicIntegrity !== undefined &&
              ![...walkRepresentation(original.representation)].some((value) => value.kind === 'proxy-object') &&
              (abiOfCallee(original.representation) !== null || nativeReferences(original.representation).complete)
            )
              link(value(original.value), value(operation.result.id))
            else untrusted(operation, undefined, original)
            break
          }
        }
        const mapAccess = callableMapAccesses.get(operation)
        if (mapAccess && fusedReads.has(mapAccess.read)) {
          if (mapAccess.stored || mapAccess.readsValue)
            heapEffect(
              operation,
              () => {
                const entries = slotsOf(mapAccess.read.receiver, '')
                if (entries === null) {
                  untrusted(operation)
                  return true
                }
                for (const cell of entries) {
                  if (mapAccess.stored) link(value(mapAccess.stored.value), cell)
                  else if (operation.result) link(cell, value(operation.result.id))
                }
                return entries.length > 0
              },
              undefined,
              mapAccess.read.receiver.value
            )
          break
        }
        if (arrayInsertions.has(operation) && fusedReads.has(arrayInsertions.get(operation)!.read)) {
          const insertion = arrayInsertions.get(operation)!
          if (insertion.conversion) transportsCallablePrefix(insertion.source, insertion.target, insertion.conversion)
          heapEffect(operation, () => {
            const sources = slotsOf(insertion.packed, '')
            const targets = slotsOf(insertion.receiver, '')
            if (sources === null || targets === null) {
              untrusted(operation)
              return true
            }
            for (const source of sources)
              for (const target of targets)
                if (insertion.conversion && nativePayloadTransportMatches(insertion.source, insertion.target, insertion.conversion))
                  linkPayload(source, target, [insertion.target])
                else link(source, target)
            return sources.length > 0 && targets.length > 0
          })
          break
        }
        if (!nativeKeyQueryOf(operation, nativePropertyLayoutOf)) {
          // A call's citation is an execution edge of its containing body,
          // not a root. Opening it before frame matching is conservative;
          // failed matching subsequently publishes unknown inputs above.
          for (const id of citedEntriesOf(operation)) enter(id)
          if (operation.closedCallee)
            for (const id of operation.closedCallee.kind === 'exact'
              ? [operation.closedCallee.functionId]
              : operation.closedCallee.functionIds)
              addFunction(value(operation.callee.value), id)
          pendingCalls.push(operation)
          callQueue.mark(pendingCalls.length - 1)
        }
        break
      case 'compute':
        if (observesNativeCarrierOnly(operation)) {
          if (
            operation.form === 'require-object-coercible' ||
            operation.form === 'require-iterable-present' ||
            operation.form === 'require-tagged-union-arm'
          ) {
            const source = operation.operands[0]
            if (source) link(value(source.value), value(operation.result.id))
          }
          break
        }
        untrusted(operation)
        break
      default:
        untrusted(operation)
    }
    // An SSA operand without a producer cannot be invented by this analysis.
    for (const operand of operandsOfIrOperation(operation)) {
      if (!producers.has(operand.value)) external(value(operand.value), operand.representation)
    }
  }
  const escapedFunctions = new Set<FunctionId>()
  const escapedHeaps = new Set<NativeHeap>()
  // An escaped instance exposes its own fields, but its class surface is
  // shared with every other instance and every derived layout.
  const exposedLayouts = new Set<ClassLayout>()
  // Invalid summaries can still acquire fields through a later view. Only
  // that suffix needs external origins. Iterating the live map also covers
  // fields discovered recursively while seeding one of its slots.
  const openedSlots = new Map<NativeHeap, number>()
  const exposeInvalidSlots = (heap: NativeHeap, reason: string): void => {
    const done = openedSlots.get(heap) ?? 0
    if (done === heap.fields.size) return
    let index = 0
    for (const slot of heap.fields.values()) if (index++ >= done) external(slot.cell, slot.representation, reason)
    openedSlots.set(heap, index)
  }
  // How far into an escaped cell's large function and heap sets the escape
  // pass has reached (`settle`).
  const escapedFunctionsDone = new Map<OriginCell, number>()
  const escapedHeapsDone = new Map<OriginCell, number>()
  const observedProxies = new Map<NativeHeap, string>()
  const observeProxy = (heap: NativeHeap, reason: string): void => {
    const target = heap.fields.get('target')
    const handler = heap.fields.get('handler')
    if (!target || !handler) return
    // [[ProxyHandler]] is an internal slot. Observing the Proxy can execute
    // its traps and expose their answers, but cannot replace handler fields.
    // A returned `this` or captured handler still exposes that ordinary heap
    // through the source body's return edges below.
    escape(target.cell, reason)
    for (const origin of handler.cell.heaps) {
      if (!origin.valid || origin.template?.valid === false) {
        external(handler.cell, handler.representation, reason)
        continue
      }
      // Open every callable field conservatively: an external observation may
      // invoke a trap outside the fixed native Get/Set/Has/Delete lowering.
      for (const trap of origin.fields.values()) {
        for (const id of trap.cell.functions) {
          const body = bodyById.get(id)
          if (!body?.abi) continue
          if (!called.has(id)) revision++
          called.add(id)
          enter(id)
          const receiver = frameReceivers.get(id)
          if (body.abi.receiver !== null) {
            if (receiver && representationKey(body.abi.receiver) === representationKey(handler.representation)) link(handler.cell, receiver)
            else external(handler.cell, handler.representation, reason)
          }
          for (const parameter of parameters.get(id) ?? [])
            if (parameter.kind !== 'receiver') external(value(parameter.result.id), parameter.result.representation, reason)
          const returned = returns.get(id)
          if (returned) escape(returned, reason)
        }
      }
    }
  }
  let fullEffectSweep = true
  let sweptEpoch = -1
  const matchedCalls = new Set<IrOperation>()
  const visitedCallTargets = new Map<IrOperation, Set<FunctionId>>()
  const unknownCalls = new Set<IrOperation>()
  const calleeCells = new Map<IrOperation, OriginCell>()
  const calleeVersions = new Map<IrOperation, number>()
  // The cell `settle` is handing its edges on, read by the one visitor
  // made for the solve: a visitor made per popped cell was an allocation for
  // every cell visit.
  let edgeCell: OriginCell | null = null
  const visitPublication = (target: OriginCell): void => {
    if (target.escaped) absorbEscape(edgeCell!, target)
  }
  const visitEdge = (target: OriginCell, allowed: readonly NativeHeap[] | null): void => {
    const cell = edgeCell!
    // A cell with no rare part holds no views, snapshots or documents
    // (each reads empty): most cells, whose every edge walked all four.
    const rare = cell.hasRare()
    if (rare) {
      for (const id of cell.fieldViews)
        if (!target.fieldViews.has(id)) {
          ownSet(target.fieldViews, emptyFieldViews, (own) => target.installFieldViews(own)).add(id)
          changed(target)
        }
      for (const id of cell.descriptorSnapshots)
        if (!target.descriptorSnapshots.has(id)) {
          ownSet(target.descriptorSnapshots, emptyDescriptorSnapshots, (own) => target.installDescriptorSnapshots(own)).add(id)
          changed(target)
        }
      for (const id of cell.arrayViews)
        if (!target.arrayViews.has(id)) {
          ownSet(target.arrayViews, emptyArrayViews, (own) => target.installArrayViews(own)).add(id)
          changed(target)
        }
    }
    if (!target.documentInstalled) {
      if (cell.documentBlocked && !target.documentBlocked && !documentNeutralCells.has(target)) {
        target.documentBlocked = true
        changed(target)
      }
      if (rare)
        for (const [id, entry] of cell.documents)
          if (!target.documents.has(id)) {
            ownMap(target.documents, emptyDocuments, (own) => target.installDocuments(own)).set(id, entry)
            changed(target)
          }
    }
    // Only a view a convert installs over the whole value (`wholeValueViews`)
    // lets a filtered edge carry heaps of another layout.
    let viewed = false
    if (rare && allowed !== null)
      for (const id of cell.fieldViews)
        if (wholeValueViews.has(id)) {
          viewed = true
          break
        }
    // A cell is processed again every time it changes, and handing each
    // edge its whole function and heap sets again made a cell that grows
    // to n members cost n^2 membership tests per edge -- most of the
    // solve on a large program. A large set resumes where the edge last
    // stopped: every member before that is already in the target, which
    // only grows, so re-adding it was a no-op.
    const functions = cell.functions
    const progress =
      functions.size >= PROGRESS_FROM || cell.heaps.size >= PROGRESS_FROM ? edgeProgressOf(cell, target, allowed, viewed) : null
    if (progress === null) {
      // `CellSet`'s iteration, inlined: a closure per edge was most of
      // what the edge loop allocated.
      const members = functions.members
      if (members !== null) for (const id of members) addFunction(target, id)
      else if (functions.first !== absent) {
        addFunction(target, functions.first)
        const grown = functions.membersNow()
        if (grown !== null) {
          let skipped = false
          for (const id of grown) {
            if (skipped) addFunction(target, id)
            skipped = true
          }
        }
      }
    } else {
      // What `addFunction` does for a member the target already holds.
      if (progress.functions > 0) blockDocument(target)
      for (let at = progress.functions; at < functions.size; at++) addFunction(target, functions.at(at))
      progress.functions = functions.size
    }
    // A layout filter bounds which allocations a payload transport can
    // carry, but a value an installed live view produced is a view whose
    // origin is any allocation of another layout: `ContextLike | null`
    // holding a class instance behind a record view. Dropping that origin
    // left the record arm the sole implementation of a field it never held.
    // A target with no allocation of its own that takes every one of
    // this cell's holds the very same set until either writes it: most
    // multi-allocation cells hold exactly the set of a cell before them.
    if (target.heaps === emptyHeapCells && target !== cell && cell.heaps.size > 0 && (allowed === null || viewed)) {
      cell.heaps.shared = true
      target.heaps = cell.heaps
      changed(target)
    } else if (progress === null) {
      const heaps = cell.heaps
      const members = heaps.members
      if (members !== null) {
        for (const heap of members) if (allowed === null || viewed || heapAdmitted(heap, allowed)) addHeap(target, heap)
      } else if (heaps.first !== absent) {
        const first = heaps.first
        if (allowed === null || viewed || heapAdmitted(first, allowed)) addHeap(target, first)
        const grown = heaps.membersNow()
        if (grown !== null) {
          let skipped = false
          for (const heap of grown) {
            if (skipped && (allowed === null || viewed || heapAdmitted(heap, allowed))) addHeap(target, heap)
            skipped = true
          }
        }
      }
    } else {
      // A heap the layout filter refused stays refused while the edge's
      // filter and the cell's views are the ones it was refused under
      // (`edgeProgressOf` starts over when either changes).
      const heaps = cell.heaps
      for (let at = progress.heaps; at < heaps.size; at++) {
        const heap = heaps.at(at)
        if (allowed === null || viewed || heapAdmitted(heap, allowed)) addHeap(target, heap)
      }
      progress.heaps = heaps.size
    }
    if (cell.unknown) {
      const admitted =
        cell.unknownHeaps === null ? undefined : [...cell.unknownHeaps].filter((heap) => allowed === null || heapAdmitted(heap, allowed))
      // Unknown allocation origins survive a checked Document view, but
      // its exact installed entry protocol still follows every alias.
      // An independent uninstalled incoming source blocks it above.
      if (allowed === null || admitted === undefined || admitted.length > 0)
        markUnknown(
          target,
          cell.unknownReason,
          admitted,
          (!cell.documentBlocked && cell.documents.size > 0) || documentNeutralCells.has(cell) || documentNeutralCells.has(target)
        )
    }
    if (cell.logicalReceiver) markLogicalReceiver(target, cell.dynamicReceiver)
    if (cell.ignoresLogicalReceiver) markIgnoredLogicalReceiver(target)
    // Publication of an alias is publication of its sources too.
    if (target.escaped) absorbEscape(cell, target)
  }
  const settle = (): void => {
    for (;;) {
      const before = revision
      while (pendingBodies.length > 0) {
        const body = pendingBodies.pop()!
        for (const block of body.blocks.values())
          for (const operation of [...block.operations, block.terminator]) processOperation(operation)
      }
      for (const [heap, reason] of observedProxies) observeProxy(heap, reason)
      // Every effect when the heap epoch moved since the last sweep (each
      // replay reads it); otherwise the marked ones, until an effect moves the
      // epoch, from where every later one is visited and the next sweep is
      // whole again.
      if (fullEffectSweep || heapEpoch !== sweptEpoch) {
        const startEpoch = heapEpoch
        effectQueue.sweeping(heapEffects.length)
        for (let index = 0; index < heapEffects.length; index++) heapEffects[index]!.apply()
        effectQueue.done()
        fullEffectSweep = heapEpoch !== startEpoch
      } else {
        const startEpoch = heapEpoch
        let tailFrom = -1
        effectQueue.sweep((index) => {
          heapEffects[index]!.apply()
          if (heapEpoch === startEpoch) return true
          tailFrom = index + 1
          return false
        })
        if (tailFrom !== -1) {
          effectQueue.sweeping(heapEffects.length)
          for (let index = tailFrom; index < heapEffects.length; index++) heapEffects[index]!.apply()
          effectQueue.done()
          fullEffectSweep = true
        }
      }
      sweptEpoch = heapEpoch
      // Conflicting physical views and unsupported record protocols cannot
      // retain facts inferred through an earlier plain view of the same shape.
      for (const heap of recordHeaps.values()) if (!heap.valid) exposeInvalidSlots(heap, 'unproven-record-layout')
      for (const heap of arrayHeaps.values()) if (!heap.valid) exposeInvalidSlots(heap, 'unproven-array-storage')
      while (pendingCells.length > 0) {
        const cell = popCell()
        sweepIndex = cell.index
        edgeCell = cell
        // A newly linked edge or any new forward origin marks the cell
        // even if it is already queued for a backward visit. Clear before
        // visiting so a self-edge can schedule the next delta.
        // A later conversion can widen a field view outside this cell.
        if (cell.forwardPending || (cell.hasRare() && cell.fieldViews.size > 0)) {
          cell.forwardPending = false
          forEachEdge(cell, visitEdge)
        } else forEachEdge(cell, visitPublication)
        if (!cell.unknown && !cell.escaped) continue
        // An escaped cell is processed again every time it changes, and its
        // sets only grow (a shared set is copied, in order, before a write):
        // every member before where the last pass stopped is already escaped.
        // Walking a large set from its start on every pass was a fifth of a
        // whole-compiler solve. A small set is walked whole, as before.
        const functions = cell.functions
        const resumeFunctions = functions.size >= PROGRESS_FROM
        let functionAt = resumeFunctions ? (escapedFunctionsDone.get(cell) ?? 0) : 0
        const functionIterator = resumeFunctions ? null : functions[Symbol.iterator]()
        for (;;) {
          let id: FunctionId
          if (functionIterator !== null) {
            const next = functionIterator.next()
            if (next.done === true) break
            id = next.value
          } else {
            if (functionAt >= functions.size) break
            id = functions.at(functionAt++)
          }
          if (escapedFunctions.has(id)) continue
          escapedFunctions.add(id)
          enter(id)
          const reason = `external-entry:${id}:${cell.unknownReason ?? cell.escapeReason ?? 'publication'}`
          externalEntry(id, reason)
          for (const layout of classLayoutsConstructedBy(classes, id))
            for (const entry of constructionEntriesOf(layout)) externalEntry(entry, reason)
        }
        if (resumeFunctions) escapedFunctionsDone.set(cell, functions.size)
        const heaps = cell.heaps
        const resumeHeaps = heaps.size >= PROGRESS_FROM
        let heapAt = resumeHeaps ? (escapedHeapsDone.get(cell) ?? 0) : 0
        const heapIterator = resumeHeaps ? null : heaps[Symbol.iterator]()
        for (;;) {
          let heap: NativeHeap
          if (heapIterator !== null) {
            const next = heapIterator.next()
            if (next.done === true) break
            heap = next.value
          } else {
            if (heapAt >= heaps.size) break
            heap = heaps.at(heapAt++)
          }
          if (escapedHeaps.has(heap)) continue
          escapedHeaps.add(heap)
          if (heap.proxy === true) {
            const reason = cell.unknownReason ?? cell.escapeReason ?? 'external-proxy'
            observedProxies.set(heap, reason)
            observeProxy(heap, reason)
            continue
          }
          if (heap.template !== undefined)
            for (const summary of familyOf(heap.template))
              for (const [key, slot] of heap.fields) {
                const externalSlot = summary.fields.get(key)
                if (!externalSlot) continue
                // Once published, an external return/parameter may alias this
                // allocation. Writes through either view must reach the other.
                link(slot.cell, externalSlot.cell)
                link(externalSlot.cell, slot.cell)
              }
          for (const candidate of familyOf(heap)) {
            // Unknown observers can call prototype methods as well as values
            // stored in own fields. Opening these entries is what makes method
            // deferral safe after publication, including base-typed aliases.
            const ancestors = candidate.declaration === null ? [] : effects.get(candidate.declaration)!.ancestors
            for (const declaration of ancestors) {
              const layout = classes.get(declaration)!
              if (exposedLayouts.has(layout)) continue
              exposedLayouts.add(layout)
              // An instance observer can recover its constructor and mutate the same static cells.
              for (const heap of constructorHeapsOf(layout.declaration))
                for (const slot of heap.fields.values()) external(slot.cell, slot.representation, 'external-instance-constructor-static')
              // An observer can recover a native instance's constructor from
              // its prototype and create another instance. Deferring the
              // constructor must not hide those future initializer effects.
              for (const id of constructionEntriesOf(layout))
                externalEntry(id, cell.unknownReason ?? cell.escapeReason ?? 'external-instance-constructor')
              for (const accessor of layout.accessors)
                for (const id of [accessor.getter, accessor.setter])
                  if (id !== null) externalEntry(id, cell.unknownReason ?? cell.escapeReason ?? 'external-instance-accessor')
              for (const method of layout.methods) {
                if (method.callable === null) continue
                const reason = cell.unknownReason ?? cell.escapeReason ?? 'external-method-receiver'
                externalEntry(method.callable, reason)
              }
            }
            for (const slot of candidate.fields.values())
              external(slot.cell, slot.representation, cell.unknownReason ?? cell.escapeReason ?? 'external-heap')
          }
        }
        if (resumeHeaps) escapedHeapsDone.set(cell, heaps.size)
      }
      sweepIndex = null
      for (const cell of nextSweep) pushCell(cell)
      nextSweep.length = 0
      callQueue.sweep((index) => {
        const operation = pendingCalls[index]!
        let callee = calleeCells.get(operation)
        if (callee === undefined) {
          calleeCells.set(operation, (callee = value(operation.callee.value)))
          watchersOf(callee).calls.add(index)
        }
        // A site reads nothing but its callee cell (and its own visited set):
        // revisited with the cell at the version it last saw, every step
        // below is a no-op. Recorded before the visit, which can itself move
        // the callee (a callable passed to itself), so such a move is seen.
        if (calleeVersions.get(operation) === callee.version) return true
        calleeVersions.set(operation, callee.version)
        if (callee.unknown) {
          if (operation.callee.representation.kind === 'generic-function-set') matchedCalls.delete(operation)
          if (!unknownCalls.has(operation)) {
            unknownCalls.add(operation)
            untrusted(operation)
          }
          return true
        }
        let visited = visitedCallTargets.get(operation)
        if (!visited) visitedCallTargets.set(operation, (visited = new Set<FunctionId>()))
        if (operation.callee.representation.kind === 'generic-function-set') {
          const entries = nativeGenericCallEntriesOf(operation, callee.functions.toArray(), (id) => bodyById.get(id), conversions)
          if (entries === null) {
            matchedCalls.delete(operation)
            return true
          }
          matchedCalls.add(operation)
          for (const entry of entries) {
            if (visited.has(entry.functionId)) continue
            visited.add(entry.functionId)
            invoke(entry.functionId, entry.arguments, null, operation.result ? value(operation.result.id) : null)
          }
          return true
        }
        for (const id of callee.functions) {
          // Frame compatibility is immutable. Once linked, argument and
          // return edges carry future origins without re-invoking the site.
          if (visited.has(id)) continue
          visited.add(id)
          const abi = bodyById.get(id)?.abi
          const held = abiOfCallee(operation.callee.representation)
          // Only an observed, certified native adapter can enter the original
          // body through its public held frame. All
          // identity propagation into this cell already crossed proven edges.
          const adaptedReceiver =
            abi?.receiver && held?.receiver === null && directViewMethod(operation, id, held, abi)
              ? 'logical'
              : abi && held
                ? adaptedReceiverOf(abi, held)
                : null
          const adaptsFrame = adaptedReceiver !== null
          const argumentsForBody = adaptsFrame && abi ? operation.arguments.slice(0, abi.parameters.length) : operation.arguments
          if (
            !abi ||
            !held ||
            operation.argumentsAreSpread ||
            (abiKey(held) !== abiKey(abi) && !adaptsFrame) ||
            !nativeArgumentsMatch(abi, argumentsForBody, conversions) ||
            (held.receiver === null
              ? operation.receiver !== null
              : operation.receiver === null || representationKey(held.receiver) !== representationKey(operation.receiver.representation))
          ) {
            // A replacement body can have a different argument convention,
            // but a receiverless arrow cannot publish the method receiver.
            // Open its arguments, result and body independently of the other
            // targets. Unknown callees still open the entire call above.
            const variants = physicalBodiesBySource.get(id)
            if (
              operation.forwardedBuiltin &&
              operation.thisArgument &&
              abi?.receiver &&
              held?.receiver === null &&
              held.restFrom === 0 &&
              !operation.argumentsAreSpread &&
              representationKey(abi.receiver) === representationKey(operation.thisArgument.representation) &&
              nativeArgumentsMatch(held, operation.arguments, conversions)
            ) {
              const reason = 'call:' + operation.lineage
              for (const arg of operation.arguments) escape(value(arg.value), reason, operation)
              for (const parameter of parameters.get(id) ?? [])
                if (parameter.kind !== 'receiver') external(value(parameter.result.id), parameter.result.representation, reason)
              invoke(id, [], value(operation.thisArgument.value), null)
              const returned = returns.get(id)
              if (returned) escape(returned, reason, operation)
              if (operation.result) external(value(operation.result.id), operation.result.representation, reason)
              matchedCalls.add(operation)
              continue
            }
            if (
              abi?.receiver === null &&
              held?.receiver &&
              operation.receiver &&
              !operation.argumentsAreSpread &&
              variants?.length &&
              variants.every(nativeBodyIgnoresLogicalReceiver)
            ) {
              const reason = 'call:' + operation.lineage
              for (const arg of operation.arguments) escape(value(arg.value), reason, operation)
              externalEntry(id, reason)
              if (operation.result) external(value(operation.result.id), operation.result.representation, reason)
              matchedCalls.add(operation)
              continue
            }
            untrusted(operation)
            continue
          }
          matchedCalls.add(operation)
          const incomingReceiver = adaptedReceiver === 'logical' ? (operation.thisArgument ?? operation.receiver) : operation.receiver
          let receiverForBody = abi.receiver !== null && incomingReceiver ? value(incomingReceiver.value) : null
          if (
            receiverForBody &&
            abi.receiver &&
            incomingReceiver &&
            (adaptedReceiver === 'logical' || representationKey(abi.receiver) !== representationKey(incomingReceiver.representation))
          ) {
            const adaptedReceiver = fresh()
            linkPayload(receiverForBody, adaptedReceiver, [abi.receiver])
            receiverForBody = adaptedReceiver
          }
          invoke(id, argumentsForBody, receiverForBody, operation.result ? value(operation.result.id) : null)
        }
        return true
      })
      // Heap effects observe receiver origins from the preceding propagation
      // sweep. Repeat after any mutation, even when every queued cell was
      // already visited, so those new origins receive their field edges.
      if (revision === before && pendingCells.length === 0 && pendingBodies.length === 0) break
    }
  }
  settle()
  // Unknown calls can expose another stored callable, opening another body and
  // its calls. Exhaust that worklist before publishing any closed identities.
  const rejectedCalls = new Set<IrOperation>()
  const rejectedHeapEffects = new Set<IrOperation>()
  for (const [id, inputs] of parameters) {
    if (!called.has(id) && !deferred.has(id)) {
      const receiver = frameReceivers.get(id)
      const representation = bodyById.get(id)?.abi?.receiver
      if (receiver && representation) external(receiver, representation, `unentered-body:${id}`)
      for (const input of inputs) external(value(input.result.id), input.result.representation, `unentered-body:${id}`)
      const returned = returns.get(id)
      if (returned) escape(returned, `unentered-body:${id}`)
    }
    // Property access invokes an accessor without an ordinary call/return edge
    // in this graph. Its returned functions and containing objects must stay
    // observable even if another, explicit call to that accessor was counted.
    if (implicitAccessorEntries.has(id)) {
      const returned = returns.get(id)
      if (returned) escape(returned, `implicit-accessor-return:${id}`)
    }
  }
  settle()
  proxyHoldersSettled = true
  settle()
  for (;;) {
    for (const operation of pendingCalls) {
      if (matchedCalls.has(operation) || rejectedCalls.has(operation)) continue
      rejectedCalls.add(operation)
      untrusted(operation)
    }
    for (const effect of heapEffects) {
      if (effect.apply() || rejectedHeapEffects.has(effect.operation)) continue
      rejectedHeapEffects.add(effect.operation)
      if (effect.reject) effect.reject()
      else untrusted(effect.operation)
    }
    settle()
    if (
      pendingCalls.every((operation) => matchedCalls.has(operation) || rejectedCalls.has(operation)) &&
      heapEffects.every((effect) => rejectedHeapEffects.has(effect.operation) || effect.apply())
    )
      break
  }
  // The solve is settled and nothing below replays a heap effect. The answers
  // built from here on are the backend's peak, so the solve-only effect list
  // goes first and the program-wide carrier table is built only now.
  heapEffects.length = 0
  edgeProgress.clear()
  calleeCells.clear()
  calleeVersions.clear()
  releasePropagation(cells)
  const valueCarriers = valueCarriersOf(bodies)
  const result = new Map<IrValueId, CallCalleeIdentity>()
  // Presence is checked by the later optional conversion. This fact names
  // possible implementations, never a physical call ABI or a non-null value.
  const hasCallablePayload = (representation: Representation): boolean =>
    representation.kind === 'optional' ? hasCallablePayload(representation.payload) : abiOfCallee(representation) !== null
  for (const read of fieldReads) {
    const cell = value(read.result.id)
    if (trace && hasCallablePayload(read.result.representation) && (cell.unknown || cell.functions.size === 0))
      trace(read, cell.unknownReason ?? 'no-implementation-source')
    if (cell.unknown || cell.functions.size === 0 || !hasCallablePayload(read.result.representation)) continue
    const ids = cell.functions.toArray()
    if (ids.some((id) => !bodyById.get(id)?.abi)) continue
    result.set(read.result.id, ids.length === 1 ? { kind: 'exact', functionId: ids[0]! } : { kind: 'closed-family', functionIds: ids })
  }
  const logicalReceiverValues = new Set<IrValueId>()
  const dynamicReceiverValues = new Set<IrValueId>()
  const ignoredLogicalReceiverValues = new Set<IrValueId>()
  // Retained specializations must certify their executable entry metadata
  // even when this program never enters their bodies. This source-authenticated
  // Get contract does not execute the read or seed dormant heap/call effects.
  // Certification independently replays the exact host property contract.
  for (const operation of operations)
    if (operation.kind === 'get' && operation.logicalReceiver === 'ignored') ignoredLogicalReceiverValues.add(operation.result.id)
  const sourceIgnoresLogicalReceiver = (id: FunctionId): boolean => {
    const variants = physicalBodiesBySource.get(id)
    return variants !== undefined && variants.length > 0 && variants.every(nativeBodyIgnoresLogicalReceiver)
  }
  for (const [id, cell] of values) {
    const bodiesReceive = cell.functions.toArray().some((functionId) => bodyById.get(functionId)?.abi?.receiver != null)
    if (cell.logicalReceiver || bodiesReceive) logicalReceiverValues.add(id)
    if (cell.dynamicReceiver) dynamicReceiverValues.add(id)
    if (
      !cell.unknown &&
      (cell.functions.size > 0 || cell.ignoresLogicalReceiver) &&
      cell.functions.toArray().every(sourceIgnoresLogicalReceiver)
    )
      ignoredLogicalReceiverValues.add(id)
  }
  // A result or finite-arity adapter can lose executable-body provenance
  // while retaining its source's logical receiver contract. Grow that
  // positive contract through admitted conversions and complete SSA joins;
  // neither a public nil ABI nor one ignored arm licenses an unknown source.
  propagateIgnoredReceivers(ignoredLogicalReceiverValues, operations, placements, conversions)
  const nativeFieldStorageValues = new Map<IrValueId, ReadonlyMap<string, readonly Representation[]>>()
  const nativeFieldMethodValues = new Map<IrValueId, ReadonlyMap<string, Representation>>()
  const nativeAccessorStorageValues = new Map<
    IrValueId,
    ReadonlyMap<string, readonly { read: Representation; write: Representation | null }[]>
  >()
  // The fields every heap of a value has in common are a function of the heap
  // set alone, and most values share theirs with many others: one table per
  // distinct set, not per value, which was half a million tables on a large
  // program for a few thousand distinct answers.
  const heapNumbers = new Map<object, number>()
  const commonByHeaps = new Map<string, ReadonlyMap<string, readonly Representation[]>>()
  const accessorsByHeaps = new Map<string, ReadonlyMap<string, readonly { read: Representation; write: Representation | null }[]>>()
  for (const [id, cell] of values) {
    if (cell.unknown || cell.heaps.size === 0 || cell.heaps.toArray().some((heap) => !heap.valid || heap.proxy)) continue
    const heapsKey = cell.heaps
      .toArray()
      .map((heap) => {
        let number = heapNumbers.get(heap)
        if (number === undefined) heapNumbers.set(heap, (number = heapNumbers.size))
        return number
      })
      .sort((left, right) => left - right)
      .join(',')
    let common = commonByHeaps.get(heapsKey)
    if (common === undefined) {
      const fields = new Map<string, Representation[]>()
      for (const heap of cell.heaps) {
        for (const [key, slot] of heap.fields) {
          const members = fields.get(key) ?? []
          if (!members.some((member) => representationKey(member) === representationKey(slot.representation)))
            members.push(slot.representation)
          fields.set(key, members)
        }
      }
      for (const key of [...fields.keys()]) if (cell.heaps.toArray().some((heap) => !heap.fields.has(key))) fields.delete(key)
      commonByHeaps.set(heapsKey, (common = fields))
    }
    nativeFieldStorageValues.set(id, common)
    const carrier = valueCarriers.get(id)
    const methods = carrier && 'shapeId' in carrier ? viewMethodFields.get(carrier.shapeId) : undefined
    if (methods) {
      const admitted = new Map(methods)
      for (const key of admitted.keys())
        if (
          cell.heaps.toArray().some((heap) => heap.declaration === null || classMemberOf(classes, heap.declaration, key)?.kind !== 'method')
        )
          admitted.delete(key)
      nativeFieldMethodValues.set(id, admitted)
    }
    let accessors = accessorsByHeaps.get(heapsKey)
    if (accessors === undefined) {
      const built = new Map<string, { read: Representation; write: Representation | null }[]>()
      for (const heap of cell.heaps) {
        if (heap.declaration === null) continue
        const seen = new Set<DeclarationId>()
        for (
          let current: DeclarationId | null = heap.declaration;
          current !== null && !seen.has(current);
          current = classes.get(current)?.base ?? null
        ) {
          seen.add(current)
          for (const accessor of classes.get(current)?.accessors ?? []) {
            const selected = classMemberOf(classes, heap.declaration, accessor.key)
            if (selected?.kind !== 'accessor' || selected.owner !== current) continue
            const getter = accessor.getter === null ? null : bodyById.get(accessor.getter)?.abi
            const setter = accessor.setter === null ? null : bodyById.get(accessor.setter)?.abi
            if (!getter) continue
            const entries = built.get(accessor.key) ?? []
            entries.push({ read: getter.result, write: setter?.parameters[0]?.value ?? null })
            built.set(accessor.key, entries)
          }
        }
      }
      for (const key of [...built.keys()])
        if (
          cell.heaps
            .toArray()
            .some((heap) => heap.declaration === null || classMemberOf(classes, heap.declaration, key)?.kind !== 'accessor')
        )
          built.delete(key)
      accessorsByHeaps.set(heapsKey, (accessors = built))
    }
    nativeAccessorStorageValues.set(id, accessors)
  }
  // What a spread's copy left natively in an allocation's expando, by the
  // receiver's carrier and key. Read from the published copy plan, which
  // certification re-derives from the operation itself.
  const expandoStored = new Map<string, Map<string | null, Representation[]>>()
  const storeExpando = (receiver: Representation, key: string | null, value: Representation): void => {
    if (!('shapeId' in receiver)) return
    const byKey = expandoStored.get(receiver.shapeId) ?? new Map<string | null, Representation[]>()
    const held = byKey.get(key) ?? []
    if (!held.some((one) => representationKey(one) === representationKey(value))) held.push(value)
    byKey.set(key, held)
    expandoStored.set(receiver.shapeId, byKey)
  }
  for (const operation of operations) {
    if (operation.kind === 'spread-copy' && operation.spreadConversionPlan) {
      for (const [key, values] of operation.spreadConversionPlan.expandoKeys)
        for (const value of values) storeExpando(operation.receiver.representation, key, value)
      continue
    }
    // `Object.assign`'s native copy stores a key its target's layout lacks in
    // the target's native object data, as the carrier it holds there; a
    // described source's run-time key outside its type lands there as the
    // Value it already is. A live view over the target reads both.
    if (operation.kind !== 'call' || !operation.nativeOwnAssignment) continue
    const owner = operation.nativeOwnAssignment.owner.representation
    for (const source of operation.nativeOwnAssignment.sources) {
      for (const field of source.fields) if (field.destination === 'extension') storeExpando(owner, field.key, field.held)
      if (source.described === true) storeExpando(owner, null, { kind: 'dynamic', reason: 'declared-any-never-narrowed' })
    }
  }
  // A record boxed into `any` can meet any store through a dynamic receiver
  // (`target[key] = value` on an `any` target): a key its layout lacks lands
  // in its expando as the Value written, so a live view reading that key
  // through this allocation meets a Value and must read it checked into its
  // own carrier. Only a program with such a store, and under only the keys
  // those stores can name, adds the route.
  const dynamicStoreKeys = new Set<string | null>()
  for (const operation of operations)
    if (operation.kind === 'set' && operation.receiver.representation.kind === 'dynamic') {
      const constant = keyOf(operation.key)
      if (constant !== null) dynamicStoreKeys.add(constant)
      else for (const key of operation.provenKeyTexts ?? [null]) dynamicStoreKeys.add(key)
    }
  if (dynamicStoreKeys.size > 0)
    for (const operation of operations) {
      if (operation.kind !== 'convert' || operation.result.representation.kind !== 'dynamic') continue
      let boxed = operation.source.representation
      while (boxed.kind === 'optional' || boxed.kind === 'borrowed-ref') boxed = boxed.kind === 'optional' ? boxed.payload : boxed.referent
      if ((boxed.kind !== 'record' && boxed.kind !== 'native-record-ref') || boxed.ownership !== 'shared-refcount') continue
      for (const key of dynamicStoreKeys) storeExpando(boxed, key, { kind: 'dynamic', reason: 'declared-any-never-narrowed' })
    }
  // A runtime-keyed store over a live view target (`for (const key in
  // parameters) data[key] = parameters[key]`): a key no descriptor names
  // lands, in the value's own carrier, in the expando of the plain allocation
  // or of each original source behind a view (`nativeFieldViewOpenWriteOf`),
  // under each proven key or, with none proven, under any key. Decided from
  // the operation alone, so the publication and certification solves agree
  // on what a reader may meet.
  //
  // A NAMED key lands there too when a view forwards it to an original
  // source whose own layout does not declare it (`event.target = this` over
  // a `{ type: 'dispose' }` literal viewed as an event with `target`): the
  // descriptor's `sourceAbsent` route. Its readers already read that
  // source's expando, and now meet the carrier stored there.
  // Which views can be the very value each live plan is installed over
  // (`nativeFieldViewDomainsOf`'s `sourcePlansOf`). A view a `convert`
  // installs records its node on the result's cell, exactly as the solve
  // above transports it, so a plan whose every installation is such a convert
  // is installed over its operands' cells: their recorded views, and every
  // plan installed anywhere this solve does not track on a cell. One operand
  // with unknown origins leaves the plan unbounded.
  const plansOfNode = new Map<ConversionNode, readonly NativeFieldViewPlan[]>()
  const nodePlans = (node: ConversionNode): readonly NativeFieldViewPlan[] => {
    let held = plansOfNode.get(node)
    if (held === undefined) plansOfNode.set(node, (held = nativeFieldViewPlansOf([node])))
    return held
  }
  const installedPlans = new Map<ConversionNode, ReadonlySet<NativeFieldViewPlan>>()
  const isOwnPlan = (plan: NativeFieldViewPlan, node: ConversionNode): boolean => {
    let held = installedPlans.get(node)
    if (held === undefined) installedPlans.set(node, (held = new Set(nativeFieldViewInstalledPlansOf(node))))
    return held.has(plan)
  }
  const installedOver = new Map<NativeFieldViewPlan, Set<NativeFieldViewPlan> | null>()
  const untrackedPlans = new Set<NativeFieldViewPlan>()
  const trackedNodes = new Set<ConversionNode>()
  for (const operation of operations) {
    const own = new Set<ConversionNode>()
    if (operation.kind === 'convert' && conversions) {
      for (const view of convertViewsOf(operation)) own.add(view)
      const operand = value(operation.source.value)
      for (const node of own)
        for (const plan of nodePlans(node)) {
          if (!isOwnPlan(plan, node) || installedOver.get(plan) === null) continue
          if (operand.unknown) {
            installedOver.set(plan, null)
            continue
          }
          const reaching = installedOver.get(plan) ?? new Set<NativeFieldViewPlan>()
          for (const id of operand.fieldViews) {
            const view = conversions.nodeById(id)
            if (view === null) {
              installedOver.set(plan, null)
              break
            }
            for (const held of nodePlans(view)) reaching.add(held)
          }
          if (installedOver.get(plan) !== null) installedOver.set(plan, reaching)
        }
    }
    // What each access view is installed over, and whether the value it makes
    // rides a cell: a read's result views ride its result cell and a covered
    // store's stored views the slots it reached (the solve's `get`, `set`), so a
    // view over either value sees them; a receiver adaptation is consumed by
    // its access. A read's result view is installed over the slot's value,
    // which this does not follow; the others over an operand's cell.
    for (const { node, over } of operation.kind === 'get' || operation.kind === 'set' ? accessRecipeViewsOf(operation) : []) {
      if (operation.kind !== 'get' && operation.kind !== 'set') break
      if (over === 'unclassified' || (over === 'stored' && !coveredStores.has(operation))) continue
      own.add(node)
      const operand =
        over === 'receiver'
          ? value(operation.receiver.value)
          : over === 'stored' && operation.kind === 'set'
            ? value(operation.value.value)
            : null
      for (const plan of nodePlans(node)) {
        if (!isOwnPlan(plan, node) || installedOver.get(plan) === null) continue
        if (operand === null || operand.unknown) {
          installedOver.set(plan, null)
          continue
        }
        const reaching = installedOver.get(plan) ?? new Set<NativeFieldViewPlan>()
        for (const id of operand.fieldViews) {
          const view = conversions?.nodeById(id)
          if (!view) {
            installedOver.set(plan, null)
            break
          }
          for (const held of nodePlans(view)) reaching.add(held)
        }
        if (installedOver.get(plan) !== null) installedOver.set(plan, reaching)
      }
    }
    for (const id of nativeFieldViewCitationsOf(operation)) {
      const cited = conversions?.nodeById(id)
      if (!cited) continue
      for (const node of recipeClosureOf([cited], conversions?.nodeById).values()) {
        trackedNodes.add(node)
        for (const plan of nodePlans(node)) if (!(own.has(node) && isOwnPlan(plan, node))) untrackedPlans.add(plan)
      }
    }
  }
  for (const node of viewNodes) if (!trackedNodes.has(node)) for (const plan of nodePlans(node)) untrackedPlans.add(plan)
  const sourcePlansOf = (plan: NativeFieldViewPlan): ReadonlySet<NativeFieldViewPlan> | null => {
    if (untrackedPlans.has(plan)) return null
    const reaching = installedOver.get(plan)
    return reaching === undefined || reaching === null ? null : new Set([...reaching, ...untrackedPlans])
  }
  const openWritePlans = nativeFieldViewPlansByTargetOf(viewNodes)
  const nativeFieldViewOpenWriteValues = new Set<IrValueId>()
  const nativeFieldViewForwardedWrites = new Set<string>()
  let forwardDomains: ReturnType<typeof nativeFieldViewDomainsOf> | undefined
  const forwardedAbsentKeysOf = (receiver: Representation): ReadonlySet<string> => {
    forwardDomains ??= nativeFieldViewDomainsOf(
      viewNodes,
      deriver,
      (id) => bodyById.get(id)?.abi ?? null,
      classes,
      undefined,
      sourcePlansOf
    )
    const keys = new Set<string>()
    const domains = forwardDomains.fieldsOf(receiver)
    if (domains) for (const [key, routes] of domains) if (routes.some((route) => route.sourceAbsent === true)) keys.add(key)
    return keys
  }
  if (openWritePlans.size > 0)
    for (const operation of operations) {
      if (operation.kind !== 'set') continue
      const constant = keyOf(operation.key)
      const open = nativeFieldViewOpenWriteHomesOf(operation.receiver.representation, openWritePlans, deriver, sourcePlansOf, constant)
      if (open === null) continue
      const forwarded = forwardedAbsentKeysOf(operation.receiver.representation)
      const keys: (string | null)[] = []
      if (constant !== null) keys.push(constant)
      else if (operation.provenKeyTexts !== undefined) for (const key of operation.provenKeyTexts) keys.push(key)
      else keys.push(null)
      const forwardedKeys =
        keys.length === 1 && keys[0] === null ? [...forwarded] : keys.filter((key): key is string => key !== null && forwarded.has(key))
      // A literal name outside every possible owner's declared fields is
      // still an ordinary extension of that owner, just like a computed miss.
      // The legacy Object.prototype setter needs a prototype write protocol.
      if (constant !== null && constant !== '__proto__' && open.homes.length > 0 && !open.named.has(constant)) forwardedKeys.push(constant)
      for (const key of forwardedKeys) nativeFieldViewForwardedWrites.add(nativeFieldViewForwardedWriteKey(operation.receiver.value, key))
      // A computed key can extend any ordinary owner outside the finite
      // names above. Literal extensions are already in the exact-key set.
      const extending =
        constant === null && (operation.provenKeyTexts === undefined || operation.provenKeyTexts.some((key) => !open.named.has(key)))
      if (extending) nativeFieldViewOpenWriteValues.add(operation.receiver.value)
      else if (forwardedKeys.length === 0) continue
      for (const home of open.homes)
        for (const key of extending ? keys : forwardedKeys) storeExpando(home, key, operation.value.representation)
    }
  const expandoStoredOf = expandoStoredReaderOf(expandoStored)
  const nativeFieldViewStorageValues = new Map<IrValueId, ReadonlyMap<string, readonly NativeFieldStorageDomain[]>>()
  const descriptorDomainsOf = descriptorDomainsOver(viewNodes, deriver, bodyById, classes, expandoStored, sourcePlansOf)
  valueCarriers.forEach((id, carrier) => {
    const fields = descriptorDomainsOf.fieldsOf(carrier)
    if (fields !== null) nativeFieldViewStorageValues.set(id, fields)
  })
  const nativeFieldOperationStorageValues = new Map<IrOperation, ReadonlyMap<string, readonly NativeFieldStorageDomain[]>>()
  const originDomains = new Map<string, ReturnType<typeof nativeFieldViewDomainsOf>>()
  // The fields every selected heap holds are a function of the selection
  // alone, and thousands of reads select the same few: one table per
  // selection, which a read copies only to add what is its own.
  const selectionNumbers = new Map<NativeHeap, number>()
  const fieldsBySelection = new Map<string, ReadonlyMap<string, readonly NativeFieldStorageDomain[]>>()
  const watchedFieldReads = process.env['GEA_NATIVE_FIELD_READ_DEBUG']?.split(',').filter(Boolean)
  const watchedFieldStores = process.env['GEA_NATIVE_FIELD_STORE_DOMAINS']?.split(',').filter(Boolean)
  for (const operation of operations) {
    if (operation.kind !== 'get' && operation.kind !== 'set') continue
    const key = keyOf(operation.key)
    const receiver = value(operation.receiver.value)
    const exactAbsent = operation.kind === 'get' ? operation.exactAbsentMemberArms : undefined
    const derive = deriver?.derive
    if (key !== null && exactAbsent && derive) {
      const absent = new Set(exactAbsent.map((arm) => representationKey(derive(arm))))
      const routes = descriptorDomainsOf.namedReadWithAbsentArmsOf(operation.receiver.representation, key, absent)
      if (routes !== null) {
        // This is the complete descriptor domain for all record arms,
        // including actual Document views. The absent arms are handled by the
        // same exact absence receipt in the Get's per-arm dispatch.
        nativeFieldOperationStorageValues.set(operation, new Map([[key, routes]]))
        continue
      }
    }
    const traceStore = operation.kind === 'set' && watchedFieldStores?.some((pattern) => operation.lineage.includes(pattern))
    const traceRead = operation.kind === 'get' && watchedFieldReads?.some((pattern) => operation.lineage.includes(pattern))
    if (key !== null && (traceRead || traceStore)) {
      const carrier = valueCarriers.get(operation.receiver.value)
      const describe = (representation: Representation): string => {
        if (!traceStore) return representationKey(representation)
        if (representation.kind === 'optional') return `${representation.absence}|${describe(representation.payload)}`
        if (representation.kind === 'tagged-union') return representation.arms.map((arm) => describe(arm.value)).join('|')
        if ('shapeId' in representation) return `${representation.kind}(${representation.shapeId})`
        return representationKey(representation).slice(0, 180)
      }
      const domain = (fields: ReadonlyMap<string, readonly NativeFieldStorageDomain[]> | undefined | null) =>
        fields
          ?.get(key)
          ?.map((route) => [
            traceStore ? (route.write === null ? null : describe(route.write)) : describe(route.read),
            route.declaredAnyEntry === true,
            route.originalAbsent === true
          ]) ?? (fields == null ? null : [])
      const local = nativeFieldViewLiveLeavesOf(
        [...receiver.fieldViews].flatMap((id) => {
          const node = conversions?.nodeById(id)
          return node && nativeFieldViewIdentityTransportOf(node) ? [node] : []
        })
      )
      const installed = nativeFieldViewDomainsOf(
        local,
        deriver,
        (id) => bodyById.get(id)?.abi ?? null,
        classes,
        expandoStoredOf,
        sourcePlansOf
      )
      const operand = operation.receiver.representation
      const layout = traceStore && operand.kind === 'native-record-ref' ? deriver?.layoutOf(operand.shapeId as StructuralTypeId) : operand
      const own = traceStore && layout?.kind === 'record' ? layout.fields.find((field) => field.key === key)?.value : undefined
      const heaps = [...receiver.heaps]
      const views = [...receiver.fieldViews]
      const report = JSON.stringify({
        at: operation.lineage,
        key,
        carrier: carrier === undefined ? null : describe(carrier),
        receiver: describe(operand),
        source: operation.kind === 'set' ? describe(operation.value.representation) : undefined,
        own: traceStore ? (own ? describe(own) : null) : undefined,
        carried: domain(nativeFieldViewStorageValues.get(operation.receiver.value)),
        global: domain(descriptorDomainsOf.fieldsOf(operation.receiver.representation)),
        local: domain(installed.fieldsOf(operation.receiver.representation)),
        unknown: receiver.unknown,
        heapCount: receiver.heaps.size,
        escaped: receiver.escaped,
        heaps: (traceStore ? heaps.slice(0, 12) : heaps).map((heap) => {
          const stored = heap.fields.get(key)
          return {
            layout: traceStore ? (heap.layoutKey?.slice(0, 180) ?? null) : heap.layoutKey,
            ordinary: ordinaryAllocated(heap),
            stored: stored && describe(stored.representation)
          }
        }),
        installedViewCount: traceStore ? views.length : undefined,
        installedViews: (traceStore ? views.slice(0, 12) : views).map((id) => {
          const conversion = conversions?.nodeById(id)
          return {
            id,
            source: conversion && describe(conversion.source),
            target: conversion && describe(conversion.target)
          }
        }),
        leaves: traceRead ? descriptorDomainsOf.debugFieldLeaves(operation.receiver.representation, key) : undefined
      })
      if (!reportedFieldDomainReads.has(report)) {
        reportedFieldDomainReads.add(report)
        console.error('[NATIVE-FIELD-DOMAINS]', report)
      }
    }
    if (key === null || receiver.unknown || receiver.heaps.size === 0) continue
    const { heaps, present } = heapSelectionAt(operation.receiver, key, operation)
    if (heaps === null || heaps.length === 0 || !heaps.every(ordinaryAllocated)) continue
    const selection = heaps
      .map((heap) => {
        let number = selectionNumbers.get(heap)
        if (number === undefined) selectionNumbers.set(heap, (number = selectionNumbers.size))
        return number
      })
      .join(',')
    let shared = fieldsBySelection.get(selection)
    if (shared === undefined) {
      const built = new Map<string, NativeFieldStorageDomain[]>()
      for (const name of heaps[0]!.fields.keys()) {
        if (!heaps.every((heap) => heap.fields.has(name))) continue
        const entries = new Map<string, NativeFieldStorageDomain>()
        for (const heap of heaps) {
          const stored = heap.fields.get(name)!.representation
          entries.set(representationKey(stored), { read: stored, write: stored })
        }
        built.set(name, [...entries.values()])
      }
      fieldsBySelection.set(selection, (shared = built))
    }
    let domains: ReadonlyMap<string, readonly NativeFieldStorageDomain[]> = shared
    const writable = (): Map<string, readonly NativeFieldStorageDomain[]> =>
      (domains === shared ? (domains = new Map(shared)) : domains) as Map<string, readonly NativeFieldStorageDomain[]>
    if (
      operation.kind === 'get' &&
      heaps.some((heap) => !heap.fields.has(key)) &&
      heaps.every((heap) => heap.fields.has(key) || originalDescriptorAbsent(operation, key, heap))
    ) {
      const entries: NativeFieldStorageDomain[] = []
      for (const heap of heaps) {
        const slot = heap.fields.get(key)
        entries.push(
          slot === undefined
            ? { read: { kind: 'undefined' }, write: null, originalAbsent: true }
            : { read: slot.representation, write: slot.representation }
        )
      }
      writable().set(key, entries)
    }
    // A receiver that may hold a live view also holds, in this cell, the
    // allocations behind each view -- of another layout, which the plain
    // receiver's own C++ carrier can never be. When one of those leaves this
    // read unanswered (its source may carry the key in an expando), the
    // receiver's own allocations still answer with their slots, and the view
    // answers through its installed routes below. Without this, three's
    // `_setTextureOptions( options )` -- its own `{}` default, caller literals
    // and an `Object.assign` result seen through a view -- read
    // `options.mapping` with a receipt holding only the view's answers, and a
    // plain allocation's slot was refused at run time.
    if (operation.kind === 'get' && !domains.has(key) && receiver.fieldViews.size > 0) {
      const own = new Set(nativeReferences(operation.receiver.representation).heaps)
      const plain = heaps.filter((heap) => own.has(heap.template ?? heap))
      if (plain.length > 0 && plain.every((heap) => heap.fields.has(key) || originalDescriptorAbsent(operation, key, heap))) {
        const entries = new Map<string, NativeFieldStorageDomain>()
        for (const heap of plain) {
          const slot = heap.fields.get(key)
          const entry: NativeFieldStorageDomain =
            slot === undefined
              ? { read: { kind: 'undefined' }, write: null, originalAbsent: true }
              : { read: slot.representation, write: slot.representation }
          entries.set(`${representationKey(entry.read)}:${entry.originalAbsent === true}`, entry)
        }
        writable().set(key, [...entries.values()])
      }
    }
    if (receiver.fieldViews.size > 0) {
      const ids = [...receiver.fieldViews].sort()
      const identity = JSON.stringify(ids)
      let installed = originDomains.get(identity)
      if (!installed) {
        const nodes = nativeFieldViewLiveLeavesOf(
          ids.flatMap((id) => {
            const node = conversions?.nodeById(id)
            return node && nativeFieldViewIdentityTransportOf(node) ? [node] : []
          })
        )
        installed = nativeFieldViewDomainsOf(nodes, deriver, (id) => bodyById.get(id)?.abi ?? null, classes, expandoStoredOf, sourcePlansOf)
        originDomains.set(identity, installed)
      }
      // The retained allocation's C++ slot is behind this installed reader.
      // Its layout alone cannot erase an intermediate Document entry route.
      // A dominating true Has edge proved an own descriptor on every selected
      // allocation, so a view leaf answering the key from a source that never
      // stores it (`{ $binary }` viewed as `{ $type, $binary }`) is not behind it.
      const installedRoutes = installed.fieldsOf(operation.receiver.representation)
      if (installedRoutes)
        for (const [name, routes] of installedRoutes) {
          // The selected heaps already prove each allocation's own slot or its
          // absence; a union arm's certified absence is the unknown-receiver
          // answer (`native-field-view-domains.ts`) and is no route behind them.
          if (
            routes.some(
              (route) =>
                route.originalAbsent === true || route.dynamicGet === true || route.nativeData === true || route.arrayElement === true
            )
          )
            continue
          writable().set(name, [
            ...(domains.get(name) ?? []),
            ...(present && name === key ? routes.filter((route) => route.sourceAbsent !== true) : routes)
          ])
        }
    }
    nativeFieldOperationStorageValues.set(operation, domains)
  }
  // `keyOf` above was the last reader of the producer table.
  producers.clear()
  const callableIdentityOrigins = new Map<IrValueId, readonly FunctionId[]>()
  const callablePublications = new Map<FunctionId, Set<IrOperation | null>>()
  // How much of each source list a function's publications already hold: a
  // list's first members, added once, are no-ops for every later cell
  // reading the same list, so each cell adds only what lies past them.
  const publishedPrefixes = new Map<FunctionId, Map<SourceList<IrOperation | null>, number>>()
  for (const cell of cells)
    if (cell.functions.size > 0 && (cell.escaped || cell.unknown))
      for (const functionId of cell.functions) {
        const sources = callablePublications.get(functionId) ?? new Set<IrOperation | null>()
        if (cell.unknown) sources.add(null)
        const held = cell.escapeSources
        if (held.list !== null) {
          let prefixes = publishedPrefixes.get(functionId)
          if (prefixes === undefined) publishedPrefixes.set(functionId, (prefixes = new Map()))
          const done = prefixes.get(held.list) ?? 0
          for (let index = done; index < held.limit; index++) sources.add(held.at(index))
          if (held.limit > done) prefixes.set(held.list, held.limit)
        }
        callablePublications.set(functionId, sources)
      }
  for (const [id, cell] of values)
    if (!cell.unknown && cell.functions.size > 0 && cell.functions.toArray().every((functionId) => bodyById.has(functionId)))
      callableIdentityOrigins.set(id, cell.functions.toArray())
  const closedCallableReturns = new Set<IrOperation>()
  const closedCallableFieldInstallations = new Set<IrOperation>()
  for (const [operation, targets] of callableFieldInstallations) {
    if (operation.kind !== 'define-own-property' || !callableIdentityOrigins.has(operation.value.value)) continue
    const receiver = value(operation.receiver.value)
    if (targets.length === 0 || receiver.unknown || receiver.escaped) continue
    closedCallableFieldInstallations.add(operation)
  }
  for (const operation of operations)
    if (
      operation.kind === 'return' &&
      operation.value !== null &&
      callableIdentityOrigins.has(operation.value.value) &&
      !externalEntries.has(owner.get(operation)!) &&
      !implicitAccessorEntries.has(owner.get(operation)!) &&
      called.has(owner.get(operation)!)
    )
      closedCallableReturns.add(operation)
  const nativeDocumentEntryValues = new Map<IrValueId, { readonly entry: Representation; readonly views: readonly string[] }>()
  const nativeDocumentArrayEntryValues = new Map<IrValueId, NativeDocumentArrayEntry>()
  const documentArrayRoots = conversions
    ? viewNodes.filter((node) => nativeArrayRootViewPlansOf(node, conversions.nodeById).length > 0)
    : []
  const documentArrayEntries = new Map<string, NativeDocumentArrayEntry | null>()
  if (conversions && documentArrayRoots.length > 0)
    valueCarriers.forEach((id, carrier) => {
      const identity = representationKey(carrier)
      if (!documentArrayEntries.has(identity))
        documentArrayEntries.set(identity, nativeDocumentArrayEntryOf(carrier, documentArrayRoots, conversions.nodeById, deriver))
      const entry = documentArrayEntries.get(identity) ?? null
      if (entry !== null) nativeDocumentArrayEntryValues.set(id, entry)
    })
  const nativeArrayViewValues = new Set<IrValueId>()
  const nativeArrayViewOrigins = new Map<IrValueId, readonly ConversionNode[]>()
  const nativeDescriptorSnapshotValues = new Map<IrValueId, readonly IrValueId[]>()
  const nativeDescriptorSnapshotOpenValues = new Set<IrValueId>()
  const nativeFieldViewOrigins = new Map<IrValueId, readonly ConversionNodeId[]>()
  for (const [id, cell] of values) {
    if (cell.fieldViews.size > 0) nativeFieldViewOrigins.set(id, [...cell.fieldViews])
    if (cell.descriptorSnapshots.size > 0) {
      nativeDescriptorSnapshotValues.set(id, [...cell.descriptorSnapshots])
      if (cell.unknown || cell.escaped) nativeDescriptorSnapshotOpenValues.add(id)
    }
    if (cell.arrayViews.size > 0) {
      nativeArrayViewValues.add(id)
      const roots = [...cell.arrayViews].flatMap((root) => {
        const node = conversions?.nodeById(root)
        return node === undefined || node === null ? [] : [node]
      })
      nativeArrayViewOrigins.set(id, roots)
    }
    if (cell.documentBlocked || cell.documents.size === 0) continue
    const entries = [...cell.documents.values()]
    if (entries.some((entry) => representationKey(entry) !== representationKey(entries[0]!))) continue
    nativeDocumentEntryValues.set(id, { entry: entries[0]!, views: [...cell.documents.keys()] })
  }
  return {
    nativeFieldViewOrigins,
    callableIdentityOrigins,
    callablePublications,
    closedCallableReturns,
    closedCallableFieldInstallations,
    nativeDocumentEntryValues,
    nativeDocumentArrayEntryValues,
    nativeArrayViewValues,
    nativeArrayViewOrigins,
    nativeDescriptorSnapshotValues,
    nativeDescriptorSnapshotOpenValues,
    nativeFieldOperationStorageValues,
    nativeFieldViewStorageValues,
    nativeFieldViewOpenWriteValues,
    nativeFieldViewForwardedWrites,
    nativeFieldViewAbsentRoutesOf: absentRoutesReaderOf(valueCarriers, viewShapes, descriptorDomainsOf),
    nativeFieldStorageValues,
    nativeFieldMethodValues,
    nativeAccessorStorageValues,
    callables: result,
    enteredBodies: new Set([...entered].map((body) => body.owner)),
    logicalReceiverValues,
    dynamicReceiverValues,
    ignoredLogicalReceiverValues
  }
}

export interface RememberedCallableFlow {
  readonly bodies: readonly IrBody[]
  readonly placements: ReadonlyMap<DeclarationId, BindingPlacement>
  readonly conversions: ConversionsArgument
  readonly deriver: Pick<RepresentationDeriver, 'layoutOf'> | null
  readonly programConversions: readonly ProgramConversionRecipe[] | null
  readonly constructionTopology: readonly IrBody[] | null
  /** The view nodes the answer was solved with (`flowViewNodesOf`). */
  readonly viewNodes: readonly ConversionNode[]
  readonly flow: NativeCallableFlow
}
type ConversionsArgument = Parameters<typeof computeNativeCallableFlow>[3]

/** What the data-equal search (`#flow-reuse`) reads of `nativeCallableFlowOf`'s request and remembered answers. */
export interface DataEqualFlowRequest {
  readonly entries: readonly RememberedCallableFlow[]
  readonly sameContext: (entry: RememberedCallableFlow) => boolean
  readonly bodies: readonly IrBody[]
  readonly programConversions: readonly ProgramConversionRecipe[] | undefined
  readonly constructionTopology: readonly IrBody[] | undefined
  readonly viewNodesOfRequest: () => readonly ConversionNode[]
  /** Whether two view-node lists give a solve the same answer (`sameActiveViewNodes`). */
  readonly sameViewNodes: (left: readonly ConversionNode[], right: readonly ConversionNode[]) => boolean
  readonly remember: (flow: NativeCallableFlow, replaced: number, viewNodes: readonly ConversionNode[]) => NativeCallableFlow
  readonly unreadOperationFields: ReadonlyMap<string, ReadonlySet<string>>
  readonly citedOperationFields: ReadonlyMap<string, ReadonlySet<string>>
  readonly unreadBodyFields: ReadonlySet<string>
}

/**
 * Operation fields, by operation kind, that neither the solve nor anything it
 * calls reads, so two requests differing only in them have the same answer
 * (`#flow-reuse`). Both are published for emission after the call/reflection
 * rounds -- the presence proof and the shared empty record -- and they alone
 * kept the final publish pass from reusing an answer. A field joins this list
 * only once no reader of it is reachable from `solveNativeCallableFlow`.
 */
const unreadOperationFields: ReadonlyMap<string, ReadonlySet<string>> = new Map<string, ReadonlySet<string>>([
  ['convert', new Set(['presence'])],
  ['allocate-record', new Set(['sharedEmpty'])]
])
/**
 * Operation fields the solve reads only as citations of view nodes
 * (`flowViewNodesOf`, outside the solve): two requests differing only in them
 * have the same answer when the view nodes the solve acts on are the same
 * (`sameActiveViewNodes`). The field-view publication between the data-slot
 * and logical-receiver passes adds these; once the program conversions have
 * cited the same views, the logical-receiver solve repeated the data-slot one.
 */
/**
 * Body fields neither the solve nor anything it calls reads: the host
 * namespace census and the dense loop plan, which the conversion-recipe pass
 * publishes for emission and certification. Each holds objects of its own,
 * but none reaches an answer, so two requests differing only in them have the
 * same answer (`#flow-reuse`). Every data-slot solve after a recipe pass
 * differed from it in nothing else.
 */
const unreadBodyFields: ReadonlySet<string> = new Set(['hostNamespaceCensus', 'denseLoopPlan'])
const citedOperationFields: ReadonlyMap<string, ReadonlySet<string>> = new Map<string, ReadonlySet<string>>([
  ['get', new Set(['nativeFieldViewRead', 'nativeDocumentEntry'])],
  ['set', new Set(['nativeDocumentEntry'])]
])

/**
 * Whether a solve acts on view node `node`. The solve reads its view nodes
 * only through the field-view plans and method fields of an identity
 * transport with a materializer (`nativeFieldViewPlansOf`) and through their
 * array root plans (`documentArrayRoots`), each in list order; any other node
 * is inert, so a list differing only in inert nodes gets the same answer.
 */
const viewNodeActive = (node: ConversionNode, conversions: ConversionsArgument): boolean =>
  (nativeFieldViewIdentityTransportOf(node) && 'materializer' in node.capability) ||
  (conversions !== undefined && nativeArrayRootViewPlansOf(node, conversions.nodeById).length > 0)

const sameActiveViewNodes = (
  left: readonly ConversionNode[],
  right: readonly ConversionNode[],
  conversions: ConversionsArgument
): boolean => {
  if (left === right) return true
  let at = 0
  for (const node of left) {
    if (!viewNodeActive(node, conversions)) continue
    while (at < right.length && !viewNodeActive(right[at]!, conversions)) at++
    if (right[at] !== node) return false
    at++
  }
  for (; at < right.length; at++) if (viewNodeActive(right[at]!, conversions)) return false
  return true
}

/**
 * The readers a flow hands back are built here, outside the solve, because V8
 * gives every closure one function creates a single shared context: an arrow
 * made inside `computeNativeCallableFlow` kept its whole scope -- every origin
 * cell, value and heap -- alive for as long as the remembered flow was, which
 * held gigabytes on a large program. Each captures only what it reads.
 */
const expandoStoredReaderOf =
  (expandoStored: ReadonlyMap<string, ReadonlyMap<string | null, readonly Representation[]>>) =>
  (shapeId: string, key: string | null): readonly Representation[] => {
    const byKey = expandoStored.get(shapeId)
    if (byKey === undefined) return []
    // `null`: whatever any key may hold -- an open runtime key reads them all.
    if (key === null) {
      const all: Representation[] = []
      for (const values of byKey.values())
        for (const value of values) if (!all.some((one) => representationKey(one) === representationKey(value))) all.push(value)
      return all
    }
    const keyed = byKey.get(key) ?? []
    const any = byKey.get(null) ?? []
    return [...keyed, ...any.filter((value) => !keyed.some((one) => representationKey(one) === representationKey(value)))]
  }

const reportedFieldDomainReads = new Set<string>()

const descriptorDomainsOver = (
  viewNodes: Iterable<ConversionNode>,
  deriver: Pick<RepresentationDeriver, 'layoutOf'> | null | undefined,
  bodyById: ReadonlyMap<FunctionId, IrBody | null>,
  classes: ReadonlyMap<DeclarationId, ClassLayout>,
  expandoStored: ReadonlyMap<string, ReadonlyMap<string | null, readonly Representation[]>>,
  sourcePlansOf: (plan: NativeFieldViewPlan) => ReadonlySet<NativeFieldViewPlan> | null
): NativeFieldViewDomains => {
  // The domains outlive the solve inside every remembered and re-pointed
  // reader, so they keep the ABIs rather than `bodyById`, which held the
  // solved body generation for as long as any reader did.
  const abis = new Map<FunctionId, CallableAbi | null>()
  for (const [id, body] of bodyById) abis.set(id, body?.abi ?? null)
  return nativeFieldViewDomainsOf(
    viewNodes,
    deriver,
    (id) => abis.get(id) ?? null,
    classes,
    expandoStoredReaderOf(expandoStored),
    sourcePlansOf
  )
}

/**
 * Every SSA value's carrier: through the bodies (`byOwner`), or through one
 * table when the bodies' values do not all name them (`valueCarriersOf`). One
 * class for both, visited with `forEach`, so a native build sees a single
 * layout rather than a Map or an object literal behind one interface.
 */
class ValueCarriers {
  constructor(
    private readonly bodies: readonly IrBody[],
    private readonly byOwner: ReadonlyMap<string, IrBody>,
    private readonly table: ReadonlyMap<IrValueId, Representation> | null
  ) {}
  get(id: IrValueId): Representation | undefined {
    if (this.table !== null) return this.table.get(id)
    return this.byOwner.get(id.slice(4, id.lastIndexOf('|')))?.values.get(id)
  }
  /** Every value and its carrier, in the order iterating the table or the bodies gives. */
  forEach(visit: (id: IrValueId, carrier: Representation) => void): void {
    if (this.table !== null) {
      for (const [id, carrier] of this.table) visit(id, carrier)
      return
    }
    for (const body of this.bodies) for (const [id, carrier] of body.values) visit(id, carrier)
  }
}

/** Whether `id` is `irValueId(owner, n)` for some ordinal, read without slicing it. */
/**
 * Ends a settled solve's propagation state. The edges, the cells feeding each
 * cell and the escape-absorption marks carry propagation only, and nothing
 * propagates once the solve has settled; held through the answers built
 * after it, they made those answers the solve's peak. A heap set equal, in
 * members and order, to an earlier cell's becomes that one set, shared (and
 * copied on any later write): most cells holding several allocations hold
 * exactly another's.
 */
const releasePropagation = (cells: readonly OriginCell[]): void => {
  const sets = new Map<string, CellSet<NativeHeap>[]>()
  const numbers = new Map<NativeHeap, number>()
  const numberOf = (heap: NativeHeap): number => {
    let number = numbers.get(heap)
    if (number === undefined) numbers.set(heap, (number = numbers.size))
    return number
  }
  const sameMembers = (left: CellSet<NativeHeap>, right: CellSet<NativeHeap>): boolean => {
    const theirs = right[Symbol.iterator]()
    for (const heap of left) if (theirs.next().value !== heap) return false
    return true
  }
  for (const cell of cells) {
    cell.edges = emptyCellMap
    cell.incoming = null
    if (cell.escapeAbsorbed !== undefined) cell.escapeAbsorbed = undefined
    // Tested first: the shared empties are frozen.
    if (cell.functions.order !== null) cell.functions.order = null
    const heaps = cell.heaps
    if (heaps.order !== null) heaps.order = null
    if (heaps.members === null) continue
    // Keyed by every member in order: sets equal in members and order share
    // the key, so the first equal set is found exactly as before, without
    // comparing member by member against every set of the same size and ends
    // -- most of this pass on a large program.
    let hash = 0
    for (const heap of heaps.members) hash = (Math.imul(hash, 31) + numberOf(heap)) | 0
    const key = `${heaps.size}:${numberOf(heaps.first as NativeHeap)}:${hash}`
    const candidates = sets.get(key)
    const found = candidates?.find((candidate) => candidate === heaps || sameMembers(candidate, heaps))
    if (found !== undefined) cell.heaps = found
    else {
      heaps.shared = true
      if (candidates === undefined) sets.set(key, [heaps])
      else candidates.push(heaps)
    }
  }
}

// `id.substring(...) === owner` rather than `id.startsWith(owner, 4)`: the same
// question, several times faster for a long owner (see `ValueTable.slotsOf`).
const valueOwnedBy = (id: string, owner: string): boolean =>
  id.startsWith('ssa|') &&
  id.substring(4, 4 + owner.length) === owner &&
  id.charCodeAt(4 + owner.length) === 124 &&
  id.indexOf('|', 5 + owner.length) === -1

/**
 * Every SSA value's carrier, read through the bodies rather than copied into
 * one table: a table of the program's every value, built at the solve's end,
 * was the largest single thing the solve allocated beside its answers. A value
 * names the body that defines it (`irValueId`), so a lookup goes straight to
 * that body. Bodies whose values do not all name them, or two bodies of one
 * id, fall back to the table, which then answers exactly as before.
 */
/**
 * Whether every value of `body` names it, remembered per body: the publish
 * passes hand most bodies to several solves unchanged, and spelling out every
 * value id of the program again was a whole pass per solve. Keyed by the
 * values table it was answered for, so a body holding another answers anew.
 */
const ownedValueTables = new WeakMap<ReadonlyMap<IrValueId, Representation>, { readonly owner: string; readonly size: number }>()
const bodyValuesOwned = (body: IrBody, ownerId: string): boolean => {
  const known = ownedValueTables.get(body.values)
  if (known !== undefined && known.owner === ownerId && known.size === body.values.size) return true
  for (const id of body.values.keys()) if (!valueOwnedBy(id, ownerId)) return false
  ownedValueTables.set(body.values, { owner: ownerId, size: body.values.size })
  return true
}

const valueCarriersOf = (bodies: readonly IrBody[]): ValueCarriers => {
  const byOwner = new Map<string, IrBody>()
  let owned = true
  for (const body of bodies) {
    const ownerId = String(body.owner)
    if (byOwner.has(ownerId)) owned = false
    byOwner.set(ownerId, body)
    if (owned && !bodyValuesOwned(body, ownerId)) owned = false
    if (!owned) break
  }
  if (owned) return new ValueCarriers(bodies, byOwner, null)
  // Entry by entry, as the Map constructor over every body's entries would:
  // a repeated id keeps its first position and its last carrier.
  const table = new Map<IrValueId, Representation>()
  for (const body of bodies) for (const [id, carrier] of body.values) table.set(id, carrier)
  return new ValueCarriers(bodies, byOwner, table)
}

/**
 * `absentRoutesOf` answers null for any carrier that is not, under its
 * optional and borrowed wrappers, one of `viewShapes` -- a shape some view
 * installs a plan for. The reader keeps only the values whose carrier can
 * answer: every value of the program was a table per remembered flow.
 */
const absentRoutesReaderOf = (
  valueCarriers: ValueCarriers,
  viewShapes: ReadonlySet<string>,
  domains: NativeFieldViewDomains
): ((receiver: IrValueId, key: string | null) => readonly NativeFieldStorageDomain[] | null) => {
  const viewed = new Map<IrValueId, Representation>()
  if (viewShapes.size > 0)
    valueCarriers.forEach((id, carrier) => {
      let unwrapped = carrier
      while (unwrapped.kind === 'optional' || unwrapped.kind === 'borrowed-ref')
        unwrapped = unwrapped.kind === 'optional' ? unwrapped.payload : unwrapped.referent
      if ('shapeId' in unwrapped && viewShapes.has(unwrapped.shapeId)) viewed.set(id, carrier)
    })
  return (receiver, key) => {
    const carrier = viewed.get(receiver)
    return carrier === undefined ? null : domains.absentRoutesOf(carrier, key)
  }
}

/**
 * The flow's answer is a function of its inputs' data -- the conversion census
 * it consults is append-only and `nodeFor` is idempotent per pair -- so a
 * recent answer for the class map is reused when every input is the same. The
 * same objects reuse it directly. The publish passes between two solves
 * rebuild every body and operation even when they change nothing, so an input
 * that is the same DATA reuses the answer re-pointed at the new objects, since
 * its consumers look operations up by identity. On a large program that
 * replaces about a third of the solves, each checked against a fresh solve of
 * the same program: equal data, and the same program objects. The rest
 * differ in what the flow reads (`logicalReceiver`, `closedCallable`,
 * `presence`, recipe lists). A traced run reports reads as it solves and is
 * always solved.
 *
 * Only the class map asked last keeps answers. Each answer holds its flow and
 * the body generation it was solved over, a few hundred megabytes on a large
 * program, and the pipeline moves to a new class map without returning to
 * the old one: kept per map, a dead map's answers stayed for the rest of the
 * compile. Held weakly, so nothing outlives the class map it answers.
 */
const rememberedFlows = new WeakMap<ReadonlyMap<DeclarationId, ClassLayout>, RememberedCallableFlow[]>()
// The answer list of the class map asked last. Moving to another map empties
// it, so a superseded map that is still alive holds no answers either.
let rememberedEntries: RememberedCallableFlow[] | null = null
/**
 * Drops the remembered answers. `rememberedEntries` holds them strongly, so
 * without this the last class map's answers would outlive the map until the
 * next solve: `compile` calls it when a compilation ends.
 */
export const forgetRememberedCallableFlows = (): void => {
  if (rememberedEntries !== null) rememberedEntries.length = 0
  rememberedEntries = null
}
/**
 * Callers alternate between asking with and without program conversions, so
 * one answer is kept per kind: a single remembered answer was always the
 * other kind. A newer answer of the same kind replaces the older one, which
 * was solved over an earlier body generation and is only ever a worse match.
 */
/** The heap limit from which a solve keeps the other kind's remembered answer (`nativeCallableFlowOf`). */
const KEEP_OTHER_KIND_HEAP = 3 * 1024 * 1024 * 1024

// Final recipe publication asks for the program-conversion flow again.
// Retain at most that candidate on heaps that already support two flows.
// The ordinary cache lookup still checks the final bodies and conversions
// and releases a stale candidate before solving its replacement.
export const prepareCallableFlowForCertification = (classes: ReadonlyMap<DeclarationId, ClassLayout>): void => {
  const entries = rememberedEntries
  if (!entries || entries !== rememberedFlows.get(classes) || getHeapStatistics().heap_size_limit < KEEP_OTHER_KIND_HEAP) {
    forgetRememberedCallableFlows()
    return
  }
  const candidate = entries.find((entry) => entry.programConversions !== null && entry.constructionTopology === null)
  entries.length = 0
  if (candidate) entries.push(candidate)
}

const flowKindOf = (programConversions: unknown, constructionTopology: unknown): number =>
  (programConversions == null ? 0 : 1) + (constructionTopology == null ? 0 : 2)

export const nativeCallableFlowOf = (...args: Parameters<typeof computeNativeCallableFlow>): NativeCallableFlow => {
  const [bodies, placements, classes, conversions, trace, deriver, programConversions, constructionTopology] = args
  if (trace !== undefined) return computeNativeCallableFlow(...args)
  let held = rememberedFlows.get(classes)
  if (held === undefined) rememberedFlows.set(classes, (held = []))
  if (held !== rememberedEntries) {
    if (rememberedEntries !== null) rememberedEntries.length = 0
    rememberedEntries = held
  }
  const entries = held
  // The request's view nodes, built once and only when an answer is solved or a
  // remembered one differs from it only in its program conversions.
  let requestViewNodes: readonly ConversionNode[] | null = null
  const viewNodesOfRequest = (): readonly ConversionNode[] =>
    (requestViewNodes ??= flowViewNodesOf(bodies, conversions, programConversions))
  const remember = (flow: NativeCallableFlow, replaced: number, viewNodes: readonly ConversionNode[]): NativeCallableFlow => {
    if (replaced !== -1) entries.splice(replaced, 1)
    const kind = flowKindOf(programConversions, constructionTopology)
    for (let index = entries.length - 1; index >= 0; index--)
      if (flowKindOf(entries[index]!.programConversions, entries[index]!.constructionTopology) === kind) entries.splice(index, 1)
    entries.unshift({
      bodies,
      placements,
      conversions,
      deriver: deriver ?? null,
      programConversions: programConversions ?? null,
      constructionTopology: constructionTopology ?? null,
      viewNodes,
      flow
    })
    return flow
  }
  const sameContext = (entry: RememberedCallableFlow): boolean =>
    entry.placements === placements && entry.conversions === conversions && entry.deriver === (deriver ?? null)
  // The search runs in its own frame: a failed pairing's map pairs both
  // programs object for object, and the loop's last `pairs` and `entry`
  // registers kept it, and the entry about to be replaced, alive through the
  // solve below -- the compile's peak.
  const found = ((): NativeCallableFlow | null => {
    for (const entry of entries)
      if (
        sameContext(entry) &&
        entry.programConversions === (programConversions ?? null) &&
        entry.constructionTopology === (constructionTopology ?? null) &&
        entry.bodies.length === bodies.length &&
        entry.bodies.every((body, index) => body === bodies[index])
      )
        return entry.flow
    return dataEqualFlowReuse({
      entries,
      sameContext,
      bodies,
      programConversions,
      constructionTopology,
      viewNodesOfRequest,
      sameViewNodes: (left, right) => sameActiveViewNodes(left, right, conversions),
      remember,
      unreadOperationFields,
      citedOperationFields,
      unreadBodyFields
    })
  })()
  if (found !== null) return found
  // A solve forgets every remembered answer first, not only the one of its
  // own kind that `remember` replaces: each holds its flow and the body
  // generation it was solved over, and the other kind's was most of what a
  // solve -- the compile's peak -- held beside its own state. An answer of the
  // other kind is still reused when no solve comes between, which is most
  // reuses; on a large program two more are solved.
  //
  // Unless the heap is large enough to hold it: then only this kind's answer
  // goes, and the other kind's is kept for when the program comes back to it.
  // A large three.js program under a 4 GB heap asks again, after a solve of
  // the other kind, for the same data it last asked for of its own kind, and
  // each was a solve of several seconds. The choice follows the heap the
  // process was given, never what it holds at the moment: a reuse is the same
  // data either way, so it changes no answer.
  if (getHeapStatistics().heap_size_limit < KEEP_OTHER_KIND_HEAP) entries.length = 0
  else {
    const kind = flowKindOf(programConversions, constructionTopology)
    for (let index = entries.length - 1; index >= 0; index--)
      if (flowKindOf(entries[index]!.programConversions, entries[index]!.constructionTopology) === kind) entries.splice(index, 1)
  }
  const viewNodes = viewNodesOfRequest()
  const flow = solveNativeCallableFlow(viewNodes, bodies, placements, classes, conversions, undefined, deriver, constructionTopology)
  return remember(flow, -1, viewNodes)
}

/**
 * Only value and function ids survive a change to citation fields, and
 * only when the active view nodes still agree. The cited fields can hold
 * objects the flow itself allocated (a document array entry), so a full
 * flow cannot be re-pointed through this pairing.
 */
const rememberedValueAnswerOf = (
  bodies: readonly IrBody[],
  placements: ReadonlyMap<DeclarationId, BindingPlacement>,
  classes: ReadonlyMap<DeclarationId, ClassLayout>,
  conversions: ConversionsArgument,
  deriver: Pick<RepresentationDeriver, 'layoutOf'> | null
): Pick<NativeCallableFlow, 'ignoredLogicalReceiverValues' | 'callables'> | null => {
  const entries = rememberedFlows.get(classes)
  if (entries !== undefined && entries === rememberedEntries) {
    let viewNodes: readonly ConversionNode[] | null = null
    return dataEqualValueAnswer({
      entries,
      sameContext: (entry) => entry.placements === placements && entry.conversions === conversions && entry.deriver === deriver,
      bodies,
      programConversions: undefined,
      constructionTopology: undefined,
      viewNodesOfRequest: () => (viewNodes ??= flowViewNodesOf(bodies, conversions, undefined)),
      sameViewNodes: (left, right) => sameActiveViewNodes(left, right, conversions),
      remember: (flow) => flow,
      unreadOperationFields,
      citedOperationFields,
      unreadBodyFields
    })
  }
  return null
}

export const ignoredLogicalReceiverValuesOf = (
  bodies: readonly IrBody[],
  placements: ReadonlyMap<DeclarationId, BindingPlacement>,
  classes: ReadonlyMap<DeclarationId, ClassLayout>,
  conversions: ConversionsArgument,
  deriver: Pick<RepresentationDeriver, 'layoutOf'> | null
): ReadonlySet<IrValueId> =>
  (
    rememberedValueAnswerOf(bodies, placements, classes, conversions, deriver) ??
    nativeCallableFlowOf(bodies, placements, classes, conversions, undefined, deriver)
  ).ignoredLogicalReceiverValues

/** Compatibility view of the same execution/escape census; no second analysis policy. */
export const closedClassFieldCallablesOf = (
  bodies: readonly IrBody[],
  placements: ReadonlyMap<DeclarationId, BindingPlacement>,
  classes: ReadonlyMap<DeclarationId, ClassLayout>,
  conversions?: Pick<ConversionCensus, 'nodeById'> & Partial<Pick<ConversionCensus, 'nodeFor'>>,
  trace?: (read: Extract<IrOperation, { kind: 'get' }>, reason: string) => void,
  deriver?: Pick<RepresentationDeriver, 'layoutOf'> | null
): ReadonlyMap<IrValueId, CallCalleeIdentity> => {
  // Dispatch follows field-view publication. The solver publishes only ids
  // for these reads. Give dispatch fresh identities to install on the new IR,
  // just as a new solve would, without reusing operation-keyed facts.
  if (trace === undefined) {
    const answer = rememberedValueAnswerOf(bodies, placements, classes, conversions, deriver ?? null)
    if (answer) {
      const callables = new Map<IrValueId, CallCalleeIdentity>()
      for (const [value, identity] of answer.callables) {
        if (identity.nativeEntryAbi !== undefined)
          return nativeCallableFlowOf(bodies, placements, classes, conversions, trace, deriver).callables
        if (identity.kind === 'exact') callables.set(value, { kind: 'exact', functionId: identity.functionId })
        else callables.set(value, { kind: 'closed-family', functionIds: [...identity.functionIds] })
      }
      return callables
    }
  }
  return nativeCallableFlowOf(bodies, placements, classes, conversions, trace, deriver).callables
}
