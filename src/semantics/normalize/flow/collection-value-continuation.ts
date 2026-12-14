import ts from '#typescript'
import { isStandardInterfaceType } from '../derived-expression-type.js'
import { outermostErasureOf, unwrapErasedExpression } from '../producers/erasure.js'
import type { ValueWrite, ValueFlowIndex } from './model.js'
import {
  collectionResultIsDiscarded,
  nativeCollectionProtocolPlanOf,
  type NativeCollectionProtocolPlan
} from './native-collection-protocol.js'
import { isModuleExportedDeclaration, resolveFlowSymbolAlias, runtimeParametersOf } from './targets.js'
import { callableCompletionSummaryOf } from './callable-completions.js'
import { sourceCommonJsScopeIsClosed } from './source-commonjs-exports.js'
import { dominatingBindingValueOf, sequencedBindingValueOf } from './value-provenance.js'
import { sourceCallableObjectOf } from './source-callable-own-data.js'

const inventories = new WeakMap<ValueFlowIndex, Map<ts.Node, ValueWrite[]>>()
const collectionWritesAt = (flow: ValueFlowIndex, site: ts.Node): readonly ValueWrite[] => {
  let inventory = inventories.get(flow)
  if (!inventory) {
    inventory = new Map<ts.Node, ValueWrite[]>()
    for (const write of flow.allWrites) {
      if (write.edge !== 'collection-key' && write.edge !== 'collection-value') continue
      const writes = inventory.get(write.site) ?? []
      writes.push(write)
      inventory.set(write.site, writes)
    }
    inventories.set(flow, inventory)
  }
  return inventory.get(site) ?? []
}

type CollectionCell = ts.VariableDeclaration | ts.PropertyDeclaration
const isCell = (node: ts.Node): node is CollectionCell => ts.isVariableDeclaration(node) || ts.isPropertyDeclaration(node)
const watchedCollection = process.env['GEA_DEBUG_COLLECTION_FLOW']
const reportedCollectionRefusals = new WeakSet<ts.Node>()
const traceCollectionRefusal = (publication: ts.CallExpression, node: ts.Node, reason: string): void => {
  if (watchedCollection === undefined || reportedCollectionRefusals.has(node) || !publication.getText().startsWith(watchedCollection))
    return
  reportedCollectionRefusals.add(node)
  const file = node.getSourceFile()
  const line = file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1
  console.error(`[COLLECTION-FLOW] ${reason}: ${file.fileName}:${line} ${node.getText(file).replace(/\s+/g, ' ').slice(0, 140)}`)
}

const dynamicLookupScopes = new WeakMap<ts.SourceFile, boolean>()
const hasDynamicLookup = (file: ts.SourceFile): boolean => {
  const known = dynamicLookupScopes.get(file)
  if (known !== undefined) return known
  const visit = (node: ts.Node): boolean =>
    ts.isWithStatement(node) || (ts.isIdentifier(node) && node.text === 'eval') || ts.forEachChild(node, visit) === true
  const found = visit(file)
  dynamicLookupScopes.set(file, found)
  return found
}

const privateCallsOf = (
  checker: ts.TypeChecker,
  flow: ValueFlowIndex,
  target: ts.FunctionDeclaration
): readonly ts.CallExpression[] | null => {
  const file = target.getSourceFile()
  if (
    !target.name ||
    !target.body ||
    !flow.callableBodyIsIndexed(target) ||
    (!ts.isExternalModule(file) && !sourceCommonJsScopeIsClosed(flow, file)) ||
    isModuleExportedDeclaration(checker, target, null) ||
    hasDynamicLookup(file) ||
    flow.writesToDeclaration(target).some((write) => write.slot === 'whole' && write.edge !== 'return' && write.edge !== 'yield')
  )
    return null
  const calls: ts.CallExpression[] = []
  for (const reference of flow.referencesToDeclaration(target)) {
    if (reference === target.name) continue
    const callee = outermostErasureOf(reference)
    const call = callee.parent
    if (!ts.isCallExpression(call) || call.expression !== callee || ts.isCallChain(call) || call.arguments.some(ts.isSpreadElement))
      return null
    calls.push(call)
  }
  return calls
}

/** Every value read from a local native map holding this publication. Unknown
 * consumers or iterator protocols are deliberately not a closed continuation. */
const collectionValueFlowOf = (
  checker: ts.TypeChecker,
  flow: ValueFlowIndex,
  publication: ts.CallExpression,
  write: ValueWrite,
  protocolClosed?: (plan: NativeCollectionProtocolPlan) => boolean,
  writerUpperBound = false
): {
  readonly reads: readonly ts.Expression[]
  readonly values: readonly ts.Expression[]
  readonly constructions: ReadonlySet<ts.NewExpression>
  readonly completeForEachParameters: ReadonlySet<ts.ParameterDeclaration>
} | null => {
  // Narrowed as a local: a type guard on the field path itself would read the
  // stored node through its narrower cell type.
  const root = write.target.declaration
  if (!write.naming || !root || !isCell(root)) return null
  const cells = new Set<CollectionCell>()
  const active = new Set<CollectionCell>()
  const constructions = new Set<ts.NewExpression>()
  let family: 'Map' | 'WeakMap' | null = null
  const original = unwrapErasedExpression
  const exported = (declaration: CollectionCell): boolean => {
    return isModuleExportedDeclaration(checker, declaration, checker.getSymbolAtLocation(declaration.name) ?? null)
  }
  const sourceCellsOfFactory = (call: ts.CallExpression): readonly CollectionCell[] | null => {
    const callee = original(call.expression)
    if (!ts.isIdentifier(callee)) return null
    const factory = flow.targetOf(callee)?.declaration
    if (!factory || !ts.isFunctionDeclaration(factory) || !privateCallsOf(checker, flow, factory)?.includes(call)) return null
    const summary = callableCompletionSummaryOf(flow, factory)
    if (summary?.execution !== 'sync' || summary.mayCompleteUndefined || summary.values.length === 0) return null
    const fields: CollectionCell[] = []
    for (const returned of summary.values) {
      const declaration = ts.isIdentifier(returned) ? flow.targetOf(returned)?.declaration : null
      if (!declaration || !isCell(declaration)) return null
      fields.push(declaration)
    }
    return fields
  }
  const origins = (declaration: CollectionCell): boolean => {
    if (exported(declaration)) return false
    if (cells.has(declaration)) return true
    if (active.has(declaration)) return false
    active.add(declaration)
    const writes = flow.writesToDeclaration(declaration).filter((entry) => entry.slot === 'whole')
    const closed =
      writes.length > 0 &&
      writes.every((entry) => {
        if (
          !entry.value ||
          (entry.edge !== 'declaration-initializer' &&
            entry.edge !== 'identifier-assignment' &&
            entry.edge !== 'class-field-initializer' &&
            entry.edge !== 'property-assignment')
        )
          return false
        const source = original(entry.value)
        if (ts.isIdentifier(source) || ts.isPropertyAccessExpression(source) || ts.isElementAccessExpression(source)) {
          const owner = flow.targetOf(source)?.declaration
          return owner !== null && owner !== undefined && isCell(owner) && origins(owner)
        }
        if (ts.isCallExpression(source)) {
          const returned = sourceCellsOfFactory(source)
          return returned !== null && returned.every(origins)
        }
        if (!ts.isNewExpression(source)) return false
        const callee = original(source.expression)
        if (!ts.isIdentifier(callee)) return false
        const type = checker.getTypeAtLocation(source)
        const native = isStandardInterfaceType(checker, source, 'Map', type)
          ? 'Map'
          : isStandardInterfaceType(checker, source, 'WeakMap', type)
            ? 'WeakMap'
            : null
        if (native === null || (family !== null && family !== native)) return false
        const constructor = resolveFlowSymbolAlias(checker, checker.getSymbolAtLocation(callee))
        if (!constructor?.valueDeclaration?.getSourceFile().isDeclarationFile) return false
        family = native
        constructions.add(source)
        return true
      })
    active.delete(declaration)
    if (closed) cells.add(declaration)
    return closed
  }
  const results = new Set<ts.Expression>()
  const completeForEachParameters = new Set<ts.ParameterDeclaration>()
  let observesForEach = false
  const values = new Set<ts.Expression>()
  const seen = new Set<ts.Node>()
  const forwarded = new Set<ts.ParameterDeclaration>()
  const projectedReads = new Set<ts.Identifier>()
  const cell = (declaration: CollectionCell): boolean => {
    if (!origins(declaration)) return false
    return flow.referencesToDeclaration(declaration).every(use)
  }
  const publishedLocal = (declaration: ts.VariableDeclaration, store: ts.BinaryExpression): boolean => {
    const owner = ts.findAncestor(store, ts.isFunctionLike)
    if (!owner || ts.findAncestor(declaration, ts.isFunctionLike) !== owner || exported(declaration) || !collectionResultIsDiscarded(store))
      return false
    const block = 'body' in owner && owner.body && ts.isBlock(owner.body) ? owner.body : null
    const statement = block && ts.findAncestor(store, (node) => node.parent === block)
    if (!statement) return false
    return flow.referencesToDeclaration(declaration).every((reference) => {
      if (reference === declaration.name || reference === store.left) return true
      if (ts.findAncestor(reference, ts.isFunctionLike) !== owner) return false
      // The earlier statements and the store's own RHS see the old value.
      if (reference.end <= statement.pos || (reference.pos >= store.right.pos && reference.end <= store.right.end)) return true
      if (!ts.isIdentifier(reference) || dominatingBindingValueOf(flow, reference, declaration) !== store.right) return false
      projectedReads.add(reference)
      return use(reference)
    })
  }
  const lookupReplacesParameter = (expression: ts.Expression, parameter: ts.ParameterDeclaration): boolean => {
    let value = original(expression)
    if (
      ts.isBinaryExpression(value) &&
      (value.operatorToken.kind === ts.SyntaxKind.BarBarToken || value.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken) &&
      original(value.right).kind === ts.SyntaxKind.NullKeyword
    )
      value = original(value.left)
    if (!ts.isCallExpression(value) || ts.isCallChain(value)) return false
    const access = original(value.expression)
    return (
      ts.isPropertyAccessExpression(access) &&
      !ts.isPropertyAccessChain(access) &&
      access.name.text === 'get' &&
      ts.isIdentifier(access.expression) &&
      flow.targetOf(access.expression)?.declaration === parameter
    )
  }
  const forwardParameter = (call: ts.CallExpression, reference: ts.Expression): boolean => {
    const callee = original(call.expression)
    if (!ts.isIdentifier(callee)) return false
    const owner = flow.targetOf(callee)?.declaration
    if (!owner || !ts.isFunctionDeclaration(owner) || !privateCallsOf(checker, flow, owner)?.includes(call)) return false
    const parameters = runtimeParametersOf(owner)
    const parameter = parameters[call.arguments.indexOf(reference)]
    if (!parameter || parameter.initializer || parameter.dotDotDotToken || !ts.isIdentifier(parameter.name)) return false
    const name = parameter.name.text
    if (parameters.some((other) => other !== parameter && ts.isIdentifier(other.name) && other.name.text === name)) return false
    if (forwarded.has(parameter)) return true
    const observesArguments = (node: ts.Node): boolean =>
      (ts.isIdentifier(node) && node.text === 'arguments') || ts.forEachChild(node, observesArguments) === true
    if (!owner.body || observesArguments(owner.body)) return false
    forwarded.add(parameter)
    return flow.referencesToDeclaration(parameter).every((useSite) => {
      if (useSite === parameter.name) return true
      if (!ts.isIdentifier(useSite) || ts.findAncestor(useSite, ts.isFunctionLike) !== owner) return false
      const stored = sequencedBindingValueOf(flow, useSite, parameter) ?? dominatingBindingValueOf(flow, useSite, parameter)
      // Storing the map itself as a value would fail this use inventory.
      return (stored !== null && lookupReplacesParameter(stored, parameter)) || use(useSite)
    })
  }
  const walkUse = (reference: ts.Expression): boolean => {
    if (seen.has(reference)) return true
    seen.add(reference)
    const parent = reference.parent
    if (ts.isPropertyAccessExpression(parent) && parent.name === reference) return use(parent)
    if (ts.isPropertyDeclaration(parent) && parent.name === reference) return true
    if (ts.isVariableDeclaration(parent) && ts.isIdentifier(parent.name)) {
      if (parent.name === reference) return true
      return parent.initializer === reference && cell(parent)
    }
    if (ts.isParenthesizedExpression(parent) || ts.isAsExpression(parent) || ts.isTypeAssertionExpression(parent)) return use(parent)
    if (ts.isReturnStatement(parent) && parent.expression === reference) {
      const owner = ts.findAncestor(parent, ts.isFunctionLike)
      if (!owner || !ts.isFunctionDeclaration(owner)) return false
      const calls = privateCallsOf(checker, flow, owner)
      const summary = callableCompletionSummaryOf(flow, owner)
      return summary?.execution === 'sync' && calls !== null && calls.every(use)
    }
    if (ts.isCallExpression(parent) && parent.arguments.includes(reference)) return forwardParameter(parent, reference)
    if (ts.isPropertyAccessExpression(parent) && parent.expression === reference) {
      const member = checker.getSymbolAtLocation(parent.name)
      const declaration = ts.isIdentifier(reference) ? flow.targetOf(reference)?.declaration : null
      const projected =
        (ts.isIdentifier(reference) && projectedReads.has(reference)) ||
        (declaration && ts.isParameter(declaration) && forwarded.has(declaration))
      if (!projected && (!member?.declarations?.length || !member.declarations.every((item) => item.getSourceFile().isDeclarationFile)))
        return false
      if (parent.name.text === 'size') return family === 'Map' && !ts.isBinaryExpression(parent.parent)
      const call = parent.parent
      if (!ts.isCallExpression(call) || call.expression !== parent || call.arguments.some(ts.isSpreadElement)) return false
      const key = collectionWritesAt(flow, call).some((entry) => entry.edge === 'collection-key')
      const readsKey = key || (projected && call.arguments.length > 0)
      if (parent.name.text === 'get' && readsKey) {
        results.add(call)
        return true
      }
      if ((parent.name.text === 'has' || parent.name.text === 'delete') && readsKey) return true
      if (parent.name.text === 'clear' && family === 'Map') return true
      if (parent.name.text === 'forEach' && family === 'Map' && !ts.isCallChain(call) && call.arguments.length === 1) {
        const callback = original(call.arguments[0]!)
        const observesArguments = (node: ts.Node): boolean =>
          (ts.isIdentifier(node) && node.text === 'arguments') || ts.forEachChild(node, observesArguments) === true
        if (writerUpperBound && protocolClosed && ts.isIdentifier(callback)) {
          const target = sourceCallableObjectOf(checker, flow, callback)
          if (!target || !ts.isFunctionDeclaration(target) || !target.body || hasDynamicLookup(target.getSourceFile())) return false
          if (
            target.parameters.some((parameter) => parameter.dotDotDotToken || parameter.initializer || !ts.isIdentifier(parameter.name)) ||
            observesArguments(target.body)
          )
            return false
          const map = runtimeParametersOf(target)[2]
          if (
            map &&
            flow.referencesToDeclaration(map).some((reference) => {
              if (reference === map.name) return false
              const member = outermostErasureOf(reference).parent
              return (
                !ts.isPropertyAccessExpression(member) ||
                ts.isPropertyAccessChain(member) ||
                member.name.text !== 'delete' ||
                !ts.isCallExpression(member.parent) ||
                ts.isCallChain(member.parent) ||
                member.parent.expression !== member
              )
            })
          )
            return false
          // A named callback may see values, but every use of its optional
          // Map argument must be a non-producing native Delete.
          observesForEach = true
          return true
        }
        if (
          (!ts.isFunctionExpression(callback) && !ts.isArrowFunction(callback)) ||
          (ts.isFunctionExpression(callback) && (callback.name || callback.asteriskToken)) ||
          callback.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.AsyncKeyword) ||
          !flow.callableBodyIsIndexed(callback) ||
          callback.parameters.length !== 1
        )
          return false
        const parameter = callback.parameters[0]!
        if (parameter.dotDotDotToken || parameter.initializer || !ts.isIdentifier(parameter.name)) return false
        if (observesArguments(callback.body)) return false
        // The literal declares only the value formal and does not read the
        // implicit arguments object, so the third argument cannot publish the map.
        observesForEach = true
        if (declaration && ts.isVariableDeclaration(declaration) && ts.isIdentifier(reference)) {
          const stored = dominatingBindingValueOf(flow, reference, declaration)
          const source = stored && original(stored)
          const returned = source && ts.isCallExpression(source) ? sourceCellsOfFactory(source) : null
          if (cells.has(declaration) || returned?.every((one) => cells.has(one))) completeForEachParameters.add(parameter)
        }
        for (const useSite of flow.referencesToDeclaration(parameter)) if (useSite !== parameter.name) results.add(useSite)
        return true
      }
      if (parent.name.text === 'set' && key) {
        for (const entry of collectionWritesAt(flow, call)) {
          if (entry.edge === 'collection-value' && entry.value) values.add(entry.value)
        }
        return collectionResultIsDiscarded(call)
      }
      return false
    }
    if (ts.isBinaryExpression(parent) && parent.right === reference && parent.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
      const owner = flow.targetOf(parent.left)?.declaration
      return (
        owner !== null &&
        owner !== undefined &&
        isCell(owner) &&
        (cell(owner) || (ts.isVariableDeclaration(owner) && publishedLocal(owner, parent)))
      )
    }
    // Whole-cell assignment origins were checked above. Its expression result
    // aliases the new map, so only a discarded assignment is closed here.
    if (ts.isBinaryExpression(parent) && parent.left === reference && parent.operatorToken.kind === ts.SyntaxKind.EqualsToken)
      return collectionResultIsDiscarded(parent)
    return ts.isTypeOfExpression(parent)
  }
  const use = (reference: ts.Expression): boolean => {
    const admitted = walkUse(reference)
    if (!admitted) traceCollectionRefusal(publication, reference.parent, 'unclosed collection use')
    return admitted
  }
  const start = write.target.declaration
  if (!isCell(start)) return null
  if (!origins(start)) {
    if (!ts.isVariableDeclaration(start) || !ts.isIdentifier(write.naming)) return null
    const stored = dominatingBindingValueOf(flow, write.naming, start)
    const replacement = stored && original(stored)
    const returned = replacement && ts.isCallExpression(replacement) ? sourceCellsOfFactory(replacement) : null
    if (!returned?.every(origins)) return null
  }
  if (![...cells].every(cell)) return null
  const protocol = nativeCollectionProtocolPlanOf(checker, flow, publication, family!, constructions)
  if (!protocol) return null
  const observed = observesForEach
    ? { ...protocol, prototypeKeys: { ...protocol.prototypeKeys, names: [...(protocol.prototypeKeys.names ?? []), 'forEach'] } }
    : protocol
  return protocolClosed?.(observed) ? { reads: [...results], values: [...values], constructions, completeForEachParameters } : null
}

/** Every read from the same authenticated native map storage. */
export const collectionValueContinuationsOf = (
  checker: ts.TypeChecker,
  flow: ValueFlowIndex,
  publication: ts.CallExpression,
  value: ts.Expression,
  protocolClosed?: (plan: NativeCollectionProtocolPlan) => boolean
): readonly ts.Expression[] | null => {
  const write = collectionWritesAt(flow, publication).find((entry) => entry.edge === 'collection-value' && entry.value === value)
  if (!write) traceCollectionRefusal(publication, publication, 'collection write unavailable')
  return write ? (collectionValueFlowOf(checker, flow, publication, write, protocolClosed)?.reads ?? null) : null
}

/** Every stored value that can reach a get, independent of its runtime key.
 * Iterable constructor payloads need their own value-flow proof. */
export const collectionStoredValuesOf = (
  checker: ts.TypeChecker,
  flow: ValueFlowIndex,
  read: ts.CallExpression,
  protocolClosed?: (plan: NativeCollectionProtocolPlan) => boolean,
  writerUpperBound = false
): readonly ts.Expression[] | null => {
  const callee = unwrapErasedExpression(read.expression)
  if (!ts.isPropertyAccessExpression(callee) || callee.name.text !== 'get') return null
  const write = collectionWritesAt(flow, read).find((entry) => entry.edge === 'collection-key')
  if (!write) return null
  const graph = collectionValueFlowOf(checker, flow, read, write, protocolClosed, writerUpperBound)
  if (!graph || !graph.reads.includes(read) || [...graph.constructions].some((node) => (node.arguments?.length ?? 0) > 0)) return null
  return graph.values
}

/** Values supplied to the first parameter of an inline stock Map callback. */
export const collectionForEachParameterValuesOf = (
  checker: ts.TypeChecker,
  flow: ValueFlowIndex,
  parameter: ts.ParameterDeclaration,
  protocolClosed: (plan: NativeCollectionProtocolPlan) => boolean
): readonly ts.Expression[] | null => {
  const owner = parameter.parent
  if ((!ts.isFunctionExpression(owner) && !ts.isArrowFunction(owner)) || owner.parameters[0] !== parameter) return null
  const callback = outermostErasureOf(owner)
  const call = callback.parent
  if (!ts.isCallExpression(call) || call.arguments[0] !== callback) return null
  const callee = unwrapErasedExpression(call.expression)
  if (!ts.isPropertyAccessExpression(callee) || callee.name.text !== 'forEach') return null
  if (flow.writesToDeclaration(parameter).some((write) => write.slot === 'whole' && write.edge !== 'call-argument')) return null
  for (const write of flow.allWrites) {
    if (write.edge !== 'collection-value' || !ts.isCallExpression(write.site)) continue
    const graph = collectionValueFlowOf(checker, flow, write.site, write, protocolClosed)
    if (!graph?.completeForEachParameters.has(parameter) || [...graph.constructions].some((node) => node.arguments?.length)) continue
    return graph.values
  }
  return null
}

const KEYED_METHODS: ReadonlySet<string> = new Set(['get', 'has', 'delete', 'set'])

/**
 * Whether handing `reference` to this call as its KEY exposes nothing.
 *
 * A per-frame update cache keys its `updateMap` WeakMap by the drawable
 * object itself: `updateMap.get( object ) !== frame`, then
 * `updateMap.set( object, frame )`. A native map only compares a key by
 * identity, and the closed map family (`collectionValueFlowOf`) already
 * refuses every way to get a key back out -- `keys`/`entries`/`forEach`,
 * iteration, spreading, or the map escaping to unknown code -- so the key
 * argument is inert. Only the KEY position: in `m.set( k, k )` the value
 * argument is a separate reference whose reads the caller still follows.
 */
export const collectionKeyArgumentIsInert = (
  checker: ts.TypeChecker,
  flow: ValueFlowIndex,
  call: ts.CallExpression,
  reference: ts.Expression,
  protocolClosed: (plan: NativeCollectionProtocolPlan) => boolean
): boolean => {
  const callee = unwrapErasedExpression(call.expression)
  if (!ts.isPropertyAccessExpression(callee) || !KEYED_METHODS.has(callee.name.text) || call.arguments.some(ts.isSpreadElement))
    return false
  const key = call.arguments[0]
  if (!key || (reference !== key && outermostErasureOf(reference) !== key)) return false
  const write = collectionWritesAt(flow, call).find((entry) => entry.edge === 'collection-key' && entry.value === key)
  return write !== undefined && collectionValueFlowOf(checker, flow, call, write, protocolClosed) !== null
}
