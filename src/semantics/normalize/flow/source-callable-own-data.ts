import ts from '#typescript'
import { isGlobalObjectConstructor, isStandardGlobalValue } from '../derived-expression-type.js'
import type { ValueFlowIndex, ValueWrite } from './model.js'
import { unwrapErasedExpression } from '../producers/erasure.js'
import { localBindingValuesOf } from './value-provenance.js'
import {
  deferredIntrinsicProtocolLedgerOf,
  intrinsicProtocolRequirementKind,
  type DeferredIntrinsicProtocolLedger,
  type IntrinsicProtocolRequirement,
  captureAnswer
} from '../deferred-intrinsic-protocols.js'
import { intrinsicPrototypeKeyIsAbsent } from '../intrinsic-prototype.js'
import { sourceGlobalCallableBindingIsClosed } from './source-global-binding.js'
import { closedScriptScopeOf, type ClosedScriptScope } from './targets.js'
import { sourceCommonJsExportIdentitiesOf, type SourceCommonJsExportIdentities } from './source-commonjs-exports.js'

export type SourceCallableObject = ts.FunctionDeclaration | ts.FunctionExpression | ts.ArrowFunction
export const isSourceCallableObject = (node: ts.Node): node is SourceCallableObject =>
  ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node) || ts.isArrowFunction(node)

/** Exact allocation identity, independently of the checker's inherited Function
 * member signature. Closure of all uses remains a source-value-session demand.
 */
export const sourceCallableObjectOf = (
  checker: ts.TypeChecker,
  flow: ValueFlowIndex,
  expression: ts.Expression,
  seen?: ReadonlySet<ts.Node>
): SourceCallableObject | null => {
  let value = unwrapErasedExpression(expression)
  let aliases: Set<ts.VariableDeclaration> | undefined
  for (;;) {
    if (seen?.has(value)) return null
    if (isSourceCallableObject(value))
      return value.body && !value.getSourceFile().isDeclarationFile && flow.callableBodyIsIndexed(value) ? value : null
    if (!ts.isIdentifier(value)) return null
    const declaration = flow.targetOf(value)?.declaration
    if (!declaration || seen?.has(declaration)) return null
    if (isSourceCallableObject(declaration)) {
      if (
        !declaration.body ||
        declaration.getSourceFile().isDeclarationFile ||
        !flow.callableBodyIsIndexed(declaration) ||
        !sourceGlobalCallableBindingIsClosed(checker, flow, declaration) ||
        flow.writesToDeclaration(declaration).some((write) => write.slot === 'whole' && write.edge !== 'return' && write.edge !== 'yield')
      )
        return null
      return declaration
    }
    if (!ts.isVariableDeclaration(declaration) || aliases?.has(declaration)) return null
    const incoming = localBindingValuesOf(flow, declaration)
    if (!incoming || incoming.length !== 1) return null
    value = unwrapErasedExpression(incoming[0]!)
    if (ts.isIdentifier(value)) (aliases ??= new Set()).add(declaration)
  }
}

const keyOf = (access: ts.PropertyAccessExpression | ts.ElementAccessExpression): string | null =>
  ts.isPropertyAccessExpression(access)
    ? access.name.text
    : ts.isStringLiteralLike(access.argumentExpression) || ts.isNumericLiteral(access.argumentExpression)
      ? access.argumentExpression.text
      : null

const statementOf = (node: ts.Node): ts.Statement | null => {
  for (let current: ts.Node | undefined = node; current; current = current.parent) {
    if (ts.isFunctionLike(current) || ts.isClassLike(current)) return null
    if (ts.isStatement(current) && (ts.isBlock(current.parent) || ts.isSourceFile(current.parent))) return current
  }
  return null
}

/** This bounded installation must complete in the same statement list before
 * the read. A loop, branch or interprocedural ordering cannot borrow it.
 */
export const sourceDataInstallationPrecedes = (store: ts.Node, read: ts.Node): boolean => {
  const before = statementOf(store)
  const after = statementOf(read)
  if (
    before === null ||
    after === null ||
    !ts.isExpressionStatement(before) ||
    unwrapErasedExpression(before.expression) !== store ||
    before.parent !== after.parent ||
    (!ts.isBlock(before.parent) && !ts.isSourceFile(before.parent))
  )
    return false
  const statements = before.parent.statements
  return statements.indexOf(before) < statements.indexOf(after)
}

/** @semanticCategory generic-primitive */
export interface SourceCallableDataWrite {
  readonly site: ts.Node
  readonly target: ts.Expression
  readonly key: string
  readonly value: ts.Expression
  readonly call: ts.CallExpression | null
}

/** An exact three-argument intrinsic Set. Supplied Receiver/accessor/descriptor
 * frames remain outside this native data installation authority.
 */
export const sourceCallableReflectSetOf = (checker: ts.TypeChecker, call: ts.CallExpression): SourceCallableDataWrite | null => {
  const callee = unwrapErasedExpression(call.expression)
  if (
    !ts.isPropertyAccessExpression(callee) ||
    callee.name.text !== 'set' ||
    call.arguments.length !== 3 ||
    call.arguments.some(ts.isSpreadElement) ||
    !isStandardGlobalValue(checker, callee.expression, 'Reflect')
  )
    return null
  const method = checker.getSymbolAtLocation(callee.name)
  if (!method?.declarations?.length || !method.declarations.every((declaration) => declaration.getSourceFile().hasNoDefaultLib)) return null
  const key = unwrapErasedExpression(call.arguments[1]!)
  if (!ts.isStringLiteralLike(key) && !ts.isNumericLiteral(key)) return null
  return { site: call, target: call.arguments[0]!, key: key.text, value: call.arguments[2]!, call }
}

/** Every property write's owner resolved once, filed by owner, for one flow,
 * ledger, capture state and attached realm boundary -- everything
 * `sourceCallableObjectOf` reads. Per query, the scan over all of a
 * program's writes was quadratic: a large server app spent minutes in it.
 *
 * Resolving an owner can file a global-binding obligation in the active
 * ledger capture, and the scan filed one for every write it passed. A query
 * replays exactly those -- the ones filed by writes up to where the scan
 * would have stopped -- so the capture ends with the same obligations.
 */
interface CallableOwnerWriteIndex {
  readonly checker: ts.TypeChecker
  readonly ledger: DeferredIntrinsicProtocolLedger | null
  readonly capturing: boolean
  readonly scriptScope: ClosedScriptScope | null
  readonly commonJs: SourceCommonJsExportIdentities | null
  /** Positions count every write in `flow.allWrites` order. */
  readonly writesByOwner: ReadonlyMap<SourceCallableObject, readonly OwnedPropertyWrite[]>
  /** The first filing of each distinct obligation, in scan order; `unique` keeps no other. */
  readonly obligations: readonly { readonly position: number; readonly requirement: IntrinsicProtocolRequirement }[]
}
type PropertyWriteAccess = ts.PropertyAccessExpression | ts.ElementAccessExpression
interface OwnedPropertyWrite {
  readonly position: number
  readonly access: PropertyWriteAccess
  readonly write: ValueWrite
}

const callableOwnerWriteIndexes = new WeakMap<ValueFlowIndex, Map<boolean, CallableOwnerWriteIndex>>()
const callableOwnerWriteIndexOf = (checker: ts.TypeChecker, flow: ValueFlowIndex): CallableOwnerWriteIndex => {
  const ledger = deferredIntrinsicProtocolLedgerOf(flow)
  // Including nothing files nothing; it only answers whether a capture is active.
  const capturing = ledger?.include([]) === true
  const scriptScope = closedScriptScopeOf(flow)
  const commonJs = sourceCommonJsExportIdentitiesOf(flow)
  let variants = callableOwnerWriteIndexes.get(flow)
  if (!variants) callableOwnerWriteIndexes.set(flow, (variants = new Map<boolean, CallableOwnerWriteIndex>()))
  const known = variants.get(capturing)
  if (known && known.checker === checker && known.ledger === ledger && known.scriptScope === scriptScope && known.commonJs === commonJs)
    return known
  const writesByOwner = new Map<SourceCallableObject, OwnedPropertyWrite[]>()
  const obligations: { readonly position: number; readonly requirement: IntrinsicProtocolRequirement }[] = []
  const filed = new Map<ts.Node, Set<string>>()
  let position = 0
  for (const write of flow.allWrites) {
    position++
    const access = write.propertyAccess
    if (!access) continue
    let owner: SourceCallableObject | null
    if (capturing && ledger) {
      const resolved = captureAnswer(ledger, () => sourceCallableObjectOf(checker, flow, access.expression))
      owner = resolved.value
      for (const requirement of resolved.requirements) {
        let kinds = filed.get(requirement.location)
        if (!kinds) filed.set(requirement.location, (kinds = new Set<string>()))
        const kind = `${requirement.intrinsic}\0${intrinsicProtocolRequirementKind(requirement) ?? ''}`
        if (kinds.has(kind)) continue
        kinds.add(kind)
        obligations.push({ position, requirement })
      }
    } else owner = sourceCallableObjectOf(checker, flow, access.expression)
    if (owner === null) continue
    let writes = writesByOwner.get(owner)
    if (!writes) writesByOwner.set(owner, (writes = []))
    writes.push({ position, access, write })
  }
  const index = { checker, ledger, capturing, scriptScope, commonJs, writesByOwner, obligations }
  variants.set(capturing, index)
  return index
}

/** Every exact `Reflect.set` installation's owner resolved once, filed by
 * owner, as `CallableOwnerWriteIndex` files the property writes: a query
 * replays the obligations the scan over all of a program's calls filed. */
interface CallableReflectSetIndex {
  readonly checker: ts.TypeChecker
  readonly ledger: DeferredIntrinsicProtocolLedger | null
  readonly scriptScope: ClosedScriptScope | null
  readonly commonJs: SourceCommonJsExportIdentities | null
  readonly setsByOwner: ReadonlyMap<SourceCallableObject, readonly SourceCallableDataWrite[]>
  readonly obligations: readonly IntrinsicProtocolRequirement[]
}
const callableReflectSetIndexes = new WeakMap<ValueFlowIndex, Map<boolean, CallableReflectSetIndex>>()
const callableReflectSetIndexOf = (checker: ts.TypeChecker, flow: ValueFlowIndex): CallableReflectSetIndex => {
  const ledger = deferredIntrinsicProtocolLedgerOf(flow)
  const capturing = ledger?.include([]) === true
  const scriptScope = closedScriptScopeOf(flow)
  const commonJs = sourceCommonJsExportIdentitiesOf(flow)
  let variants = callableReflectSetIndexes.get(flow)
  if (!variants) callableReflectSetIndexes.set(flow, (variants = new Map<boolean, CallableReflectSetIndex>()))
  const known = variants.get(capturing)
  if (known && known.checker === checker && known.ledger === ledger && known.scriptScope === scriptScope && known.commonJs === commonJs)
    return known
  const setsByOwner = new Map<SourceCallableObject, SourceCallableDataWrite[]>()
  const obligations: IntrinsicProtocolRequirement[] = []
  const filed = new Map<ts.Node, Set<string>>()
  for (const site of flow.calls) {
    if (!ts.isCallExpression(site.call)) continue
    const write = sourceCallableReflectSetOf(checker, site.call)
    if (!write) continue
    let owner: SourceCallableObject | null
    if (capturing && ledger) {
      const resolved = captureAnswer(ledger, () => sourceCallableObjectOf(checker, flow, write.target))
      owner = resolved.value
      for (const requirement of resolved.requirements) {
        let kinds = filed.get(requirement.location)
        if (!kinds) filed.set(requirement.location, (kinds = new Set<string>()))
        const kind = `${requirement.intrinsic}\0${intrinsicProtocolRequirementKind(requirement) ?? ''}`
        if (kinds.has(kind)) continue
        kinds.add(kind)
        obligations.push(requirement)
      }
    } else owner = sourceCallableObjectOf(checker, flow, write.target)
    if (owner === null) continue
    let sets = setsByOwner.get(owner)
    if (!sets) setsByOwner.set(owner, (sets = []))
    sets.push(write)
  }
  const index = { checker, ledger, scriptScope, commonJs, setsByOwner, obligations }
  variants.set(capturing, index)
  return index
}

/** The calls the intrinsic-installation scan below can match, by spelling
 * alone; which intrinsic each actually reaches is still asked per query. */
interface InstallationCall {
  readonly call: ts.CallExpression
  readonly callee: ts.PropertyAccessExpression
}
const intrinsicInstallationCalls = new WeakMap<ValueFlowIndex, readonly InstallationCall[]>()
const INSTALLATION_MEMBERS = new Set(['set', 'defineProperty', 'deleteProperty', 'defineProperties', 'setPrototypeOf'])
const intrinsicInstallationCallsOf = (flow: ValueFlowIndex): readonly InstallationCall[] => {
  let calls = intrinsicInstallationCalls.get(flow)
  if (!calls) {
    calls = flow.calls.flatMap(({ call }) => {
      if (!ts.isCallExpression(call) || call.arguments.length < 2) return []
      const callee = unwrapErasedExpression(call.expression)
      return ts.isPropertyAccessExpression(callee) && INSTALLATION_MEMBERS.has(callee.name.text) ? [{ call, callee }] : []
    })
    intrinsicInstallationCalls.set(flow, calls)
  }
  return calls
}

/** A possible own write partitions dispatch before installation is proved.
 * Conditional stores and unsupported Receiver/key frames must not fall back
 * to the checker's inherited call/apply wrapper after their proof fails.
 */
const callableOwnDataMayBeWritten = (checker: ts.TypeChecker, flow: ValueFlowIndex, root: SourceCallableObject, key: string): boolean => {
  const index = callableOwnerWriteIndexOf(checker, flow)
  let stop = Infinity
  for (const { position, access } of index.writesByOwner.get(root) ?? []) {
    const name = keyOf(access)
    if (name === null || name === key || name === '__proto__') {
      stop = position
      break
    }
  }
  if (index.capturing && index.ledger && index.obligations.length > 0) {
    const replayed: IntrinsicProtocolRequirement[] = []
    for (const { position, requirement } of index.obligations) {
      if (position > stop) break
      replayed.push(requirement)
    }
    index.ledger.include(replayed)
  }
  if (stop !== Infinity) return true
  for (const { call, callee } of intrinsicInstallationCallsOf(flow)) {
    // The receiver is recognised by declaration identity, never by its
    // spelling: `globalThis.Reflect.set` and an alias of `Object` reach the
    // same intrinsic, and a local binding that happens to be named `Object`
    // does not.
    if (!(
      (['set', 'defineProperty', 'deleteProperty'].includes(callee.name.text) &&
        isStandardGlobalValue(checker, callee.expression, 'Reflect')) ||
      (['defineProperty', 'defineProperties', 'setPrototypeOf'].includes(callee.name.text) &&
        isGlobalObjectConstructor(checker, callee.expression, checker.getTypeAtLocation(callee.expression)))
    ))
      continue
    const member = checker.getSymbolAtLocation(callee.name)
    if (
      !member?.declarations?.length ||
      !member.declarations.every((declaration) => declaration.getSourceFile().hasNoDefaultLib) ||
      sourceCallableObjectOf(checker, flow, call.arguments[0]!) !== root
    )
      continue
    if (callee.name.text === 'defineProperties' || callee.name.text === 'setPrototypeOf') return true
    const held = unwrapErasedExpression(call.arguments[1]!)
    if (!ts.isStringLiteralLike(held) && !ts.isNumericLiteral(held)) return true
    if (held.text === key || held.text === '__proto__') return true
  }
  return false
}

const callableMutationCandidates = new WeakMap<ValueFlowIndex, Map<SourceCallableObject, Map<string, boolean>>>()
export const sourceCallableOwnDataMayBeWrittenOf = (
  checker: ts.TypeChecker,
  flow: ValueFlowIndex,
  root: SourceCallableObject,
  key: string
): boolean => {
  let owners = callableMutationCandidates.get(flow)
  if (!owners) callableMutationCandidates.set(flow, (owners = new Map<SourceCallableObject, Map<string, boolean>>()))
  let keys = owners.get(root)
  if (!keys) owners.set(root, (keys = new Map<string, boolean>()))
  const known = keys.get(key)
  if (known !== undefined) return known
  const found = callableOwnDataMayBeWritten(checker, flow, root, key)
  // Script binding closure can depend on the current ledger capture. A
  // provisional miss must not erase a later authenticated own mutation.
  if (found || ts.isExternalModule(root.getSourceFile())) keys.set(key, found)
  return found
}

/** Conditional inherited-descriptor proof, discharged by the final mutation
 * ledger. It does not prove a fresh owner, successful store or closed payload.
 */
export const sourceCallableDataWriteProtocolOf = (checker: ts.TypeChecker, flow: ValueFlowIndex, key: string, at: ts.Node): boolean => {
  if (['name', 'length', 'prototype', 'constructor', '__proto__'].includes(key)) return false
  const ledger = deferredIntrinsicProtocolLedgerOf(flow)
  if (!ledger) return false
  for (const intrinsic of ['Function', 'Object'] as const) {
    const symbol = checker.resolveName(intrinsic, at, ts.SymbolFlags.Value, false)
    if (!symbol?.valueDeclaration?.getSourceFile().hasNoDefaultLib) return false
    const constructor = checker.getTypeOfSymbolAtLocation(symbol, at)
    const prototype = constructor.getProperty('prototype')
    if (!prototype?.declarations?.length || !prototype.declarations.every((declaration) => declaration.getSourceFile().hasNoDefaultLib))
      return false
    const type = checker.getTypeOfSymbolAtLocation(prototype, at)
    const absent = intrinsicPrototypeKeyIsAbsent(checker, intrinsic, type, key)
    if (!absent) {
      const member = checker.getPropertyOfType(type, key)
      if (
        intrinsic !== 'Function' ||
        !['call', 'apply', 'bind'].includes(key) ||
        !member?.declarations?.length ||
        !member.declarations.every((declaration) => ts.isMethodSignature(declaration) && declaration.getSourceFile().hasNoDefaultLib)
      )
        return false
    }
    if (!ledger.include([{ intrinsic, prototypeKeys: { names: [key] }, ...(absent ? { prototypeAbsentNames: [key] } : {}), location: at }]))
      return false
  }
  return true
}

/** One completed native own-data installation. The joint graph must still
 * prove owner/payload closure; this only identifies its actual source frame.
 */
export const sourceCallableOwnDataWriteOf = (
  checker: ts.TypeChecker,
  flow: ValueFlowIndex,
  root: SourceCallableObject,
  key: string,
  read?: ts.Node
): SourceCallableDataWrite | null => {
  let inventory = callableDataInventories.get(flow)
  if (!inventory)
    callableDataInventories.set(flow, (inventory = new Map<SourceCallableObject, Map<string, readonly SourceCallableDataWrite[] | null>>()))
  let keys = inventory.get(root)
  if (!keys) inventory.set(root, (keys = new Map<string, readonly SourceCallableDataWrite[] | null>()))
  let writes = keys.get(key)
  if (writes === undefined) {
    // The owners of all of the program's writes and installation calls are
    // resolved once per flow; the obligations that resolution files in this
    // query's capture are replayed, as a scan over every write and call filed them.
    const owned = callableOwnerWriteIndexOf(checker, flow)
    const sets = callableReflectSetIndexOf(checker, flow)
    if (owned.capturing && owned.ledger) {
      if (owned.obligations.length > 0) owned.ledger.include(owned.obligations.map(({ requirement }) => requirement))
      if (sets.obligations.length > 0) owned.ledger.include(sets.obligations)
    }
    const found: SourceCallableDataWrite[] = []
    let blocked = false
    for (const { access, write } of owned.writesByOwner.get(root) ?? []) {
      const name = keyOf(access)
      if (name === null || name === '__proto__') blocked = true
      if (name !== key) continue
      if (!write.value || !['property-assignment', 'index-assignment'].includes(write.edge)) blocked = true
      else found.push({ site: write.site, target: access.expression, key, value: write.value, call: null })
    }
    for (const write of sets.setsByOwner.get(root) ?? []) {
      if (write.key === '__proto__') blocked = true
      if (write.key === key) found.push(write)
    }
    writes = blocked ? null : found
    keys.set(key, writes)
  }
  if (writes === null) return null
  if (writes.length !== 1 || (read !== undefined && !sourceDataInstallationPrecedes(writes[0]!.site, read))) return null
  const write = writes[0]!
  if (
    !sourceCallableDataWriteProtocolOf(checker, flow, key, write.site) ||
    (write.call !== null && deferredIntrinsicProtocolLedgerOf(flow)?.requireMember('Reflect', 'set', write.call) !== true)
  )
    return null
  return write
}

/** Only indexed writer identity is memoized. Descriptor/global requirements
 * are re-filed on every positive query in its current proof capture.
 */
const callableDataInventories = new WeakMap<
  ValueFlowIndex,
  Map<SourceCallableObject, Map<string, readonly SourceCallableDataWrite[] | null>>
>()
