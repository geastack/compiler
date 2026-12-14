import ts from '#typescript'
import type { ValueFlowIndex } from './flow/model.js'
import { outermostErasureOf, unwrapErasedExpression } from './producers/erasure.js'
import { isCanonicalNumericKey } from './host-mutation-keys.js'
import {
  bindingStoreCompletesAfterRead,
  dominatingBindingValueOf,
  mayExposeBinding,
  sequencedBindingValueOf,
  sourceBindingValuesOf,
  switchPublicationCannotReach
} from './flow/value-provenance.js'
import {
  sourceCommonJsCallableInstallationOf,
  sourceCommonJsExportIdentitiesOf,
  sourceCommonJsExportInstallationOf,
  sourceCommonJsScopeIsClosed,
  sourceModuleInitializationPrecedesSite
} from './flow/source-commonjs-exports.js'
import { isModuleExportedDeclaration, isTypePositionReference, runtimeParametersOf } from './flow/targets.js'
import { isStrictContext } from './producers/shared.js'
import { captureAnswer, deferredIntrinsicProtocolLedgerOf, type IntrinsicProtocolRequirement } from './deferred-intrinsic-protocols.js'
import { hostDeferredChannelSendSites } from './host-deferred-channel.js'
import {
  commonJsCallableActivationSites,
  commonJsExportPublicationReads,
  reportCommonJsActivation
} from './commonjs-callable-activation.js'
import { passiveSourcePrototypeObservers } from './passive-source-prototype.js'
import { sourceValueSessionOf } from './flow/source-value-session.js'
import { startupModuleScalarGuardExcludes } from './startup-module-scalar-guard.js'
import { isStandardGlobalValue, standardIntrinsicNamespaceOf } from './derived-expression-type.js'
import { expressionResultIsDiscarded } from './flow/expression-result.js'
import { sourceImplicitObjectPrototypeAbsenceOf } from './source-object-prototype-absence.js'
import { startupCopyDonorExposuresOf } from './startup-copy-donor.js'
import { transformedAssignmentCaptureRequirement } from '../source-transform-capture.js'

/**
 * The prefix tested on index zero along the path to an access. Callers must
 * separately prove that the binding is unchanged and receives string keys.
 */
export const testedFirstCharacterOf = (
  access: ts.ElementAccessExpression,
  parameter: ts.ParameterDeclaration,
  bindingOf: (node: ts.Expression) => ts.Node | null | undefined
): string | null => {
  const owner = parameter.parent
  const firstCharacter = (expression: ts.Expression): string | null => {
    const test = unwrapErasedExpression(expression)
    if (!ts.isBinaryExpression(test)) return null
    if (test.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) return firstCharacter(test.left) ?? firstCharacter(test.right)
    if (test.operatorToken.kind !== ts.SyntaxKind.EqualsEqualsEqualsToken) return null
    const left = unwrapErasedExpression(test.left)
    const right = unwrapErasedExpression(test.right)
    const indexed = ts.isElementAccessExpression(left) ? left : right
    const expected = indexed === left ? right : left
    return ts.isElementAccessExpression(indexed) &&
      ts.isIdentifier(unwrapErasedExpression(indexed.expression)) &&
      bindingOf(indexed.expression) === parameter &&
      ts.isNumericLiteral(indexed.argumentExpression) &&
      indexed.argumentExpression.text === '0' &&
      ts.isStringLiteralLike(expected) &&
      expected.text.length === 1
      ? expected.text
      : null
  }
  for (let child: ts.Node = access, parent = child.parent; parent && parent !== owner; child = parent, parent = parent.parent) {
    if (ts.isFunctionLike(parent)) return null
    const probe =
      ts.isIfStatement(parent) && parent.thenStatement === child
        ? parent.expression
        : ts.isBinaryExpression(parent) && parent.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken && parent.right === child
          ? parent.left
          : ts.isConditionalExpression(parent) && parent.whenTrue === child
            ? parent.condition
            : null
    const prefix = probe && firstCharacter(probe)
    if (prefix !== null) return prefix
  }
  return null
}

const dynamicKeyScopes = new WeakMap<ts.SourceFile, boolean>()
const usesDynamicKeyScope = (node: ts.Node): boolean =>
  ts.isWithStatement(node) ||
  (ts.isIdentifier(node) && ['eval', 'Function'].includes(node.text)) ||
  ts.forEachChild(node, usesDynamicKeyScope) === true

export const hasClosedActivationScope = (flow: ValueFlowIndex, file: ts.SourceFile): boolean => {
  if (!ts.isExternalModule(file) && !sourceCommonJsScopeIsClosed(flow, file)) return false
  if (!dynamicKeyScopes.has(file)) dynamicKeyScopes.set(file, usesDynamicKeyScope(file))
  return dynamicKeyScopes.get(file) === false
}

type CompletionByStatement = WeakMap<ts.Statement, WeakMap<ts.Node, readonly IntrinsicProtocolRequirement[] | null>>
const nestedStatementCompletion = new WeakMap<ValueFlowIndex, CompletionByStatement>()
const sealedStatementCompletion = new WeakMap<
  (requirement: IntrinsicProtocolRequirement) => boolean,
  WeakMap<ValueFlowIndex, CompletionByStatement>
>()

type ChildLookup = { readonly container: ts.Node; readonly child: ts.Node | undefined }
type OrderSyntax = {
  readonly functionOwners: WeakMap<ts.Node, ts.SignatureDeclaration | null>
  readonly declarationListChildren: WeakMap<ts.Node, ChildLookup>
  readonly statementContainerChildren: WeakMap<ts.Node, ChildLookup>
}
// A flow indexes the bound AST after source transforms. Cache only its
// parent relationships here; completion and receipts remain query-specific.
const orderSyntax = new WeakMap<ValueFlowIndex, OrderSyntax>()

const orderSyntaxOf = (flow: ValueFlowIndex): OrderSyntax => {
  let facts = orderSyntax.get(flow)
  if (!facts) {
    facts = { functionOwners: new WeakMap(), declarationListChildren: new WeakMap(), statementContainerChildren: new WeakMap() }
    orderSyntax.set(flow, facts)
  }
  return facts
}

const functionOwnerOf = (node: ts.Node | undefined, syntax: OrderSyntax): ts.SignatureDeclaration | undefined => {
  if (!node) return undefined
  const known = syntax.functionOwners.get(node)
  if (known !== undefined) return known ?? undefined
  const owner = ts.findAncestor(node, ts.isFunctionLike)
  syntax.functionOwners.set(node, owner ?? null)
  return owner
}

const immediateChildContaining = (at: ts.Node, container: ts.Node, cache: WeakMap<ts.Node, ChildLookup>): ts.Node | undefined => {
  const known = cache.get(at)
  if (known?.container === container) return known.child
  const child = ts.findAncestor(at, (node) => node.parent === container)
  cache.set(at, { container, child })
  return child
}

const initializationReturns = new WeakMap<ts.SourceFile, ts.Statement | null>()

/** The first module-body statement that can explicitly return from its
 * wrapper. A return inside a nested callable exits only that callable. */
export const firstModuleInitializationReturnOf = (file: ts.SourceFile): ts.Statement | null => {
  const known = initializationReturns.get(file)
  if (known !== undefined) return known
  const exitsWrapper = (node: ts.Node): boolean =>
    ts.isReturnStatement(node) || (!ts.isFunctionLike(node) && ts.forEachChild(node, exitsWrapper) === true)
  const first = file.statements.find(exitsWrapper) ?? null
  initializationReturns.set(file, first)
  return first
}

/** A direct declaration statement executes before later siblings in the same
 * activation. A nested callable can run before that statement and a switch
 * clause can be entered without executing an earlier clause. */
export const variableInitializationPrecedesRead = (
  checker: ts.TypeChecker,
  flow: ValueFlowIndex,
  binding: ts.VariableDeclaration,
  read: ts.Expression
): boolean => {
  const list = binding.parent
  if (!ts.isVariableDeclarationList(list) || !ts.isVariableStatement(list.parent)) return false
  const statement = list.parent
  const block = statement.parent
  if (!ts.isBlock(block) && !ts.isSourceFile(block) && !ts.isCaseClause(block) && !ts.isDefaultClause(block)) return false
  const syntax = orderSyntaxOf(flow)
  if (functionOwnerOf(read, syntax) === functionOwnerOf(binding, syntax)) {
    const later = immediateChildContaining(read, list, syntax.declarationListChildren)
    if (later && ts.isVariableDeclaration(later) && binding.end <= later.pos) return true
  }
  return statementCompletionPrecedesRead(checker, flow, statement, read)
}

/** Whether the read runs only after a direct sibling statement completes in
 * the enclosing activation. The caller proves what the statement writes. */
export const statementCompletionPrecedesRead = (
  checker: ts.TypeChecker,
  flow: ValueFlowIndex,
  statement: ts.Statement,
  read: ts.Expression
): boolean => {
  const block = statement.parent
  const inSwitchClause = ts.isCaseClause(block) || ts.isDefaultClause(block)
  if (!ts.isBlock(block) && !ts.isSourceFile(block) && !inSwitchClause) return false
  const syntax = orderSyntaxOf(flow)
  const sibling = immediateChildContaining(read, block, syntax.statementContainerChildren)
  const statementOwner = functionOwnerOf(statement.parent, syntax)
  const readOwner = functionOwnerOf(read, syntax)
  if (sibling && statement.end <= sibling.pos && readOwner === statementOwner) return true
  if (inSwitchClause) return false
  if (
    sibling &&
    statement.end <= sibling.pos &&
    readOwner &&
    (ts.isFunctionExpression(readOwner) ||
      ts.isArrowFunction(readOwner) ||
      (ts.isMethodDeclaration(readOwner) && ts.isObjectLiteralExpression(readOwner.parent))) &&
    functionOwnerOf(readOwner.parent, syntax) === statementOwner
  )
    return true
  const scopeOwner = ts.isBlock(block) && ts.isFunctionLike(block.parent) ? block.parent : undefined
  const file = statement.getSourceFile()
  if (ts.isSourceFile(block)) {
    if (!hasClosedActivationScope(flow, block) || !hasClosedActivationScope(flow, read.getSourceFile())) return false
  } else if (!scopeOwner || read.getSourceFile() !== file) return false
  if (!readOwner) return false
  if (ts.isSourceFile(block) && ts.isFunctionDeclaration(readOwner) && readOwner.parent === block) {
    const earliest = privateStartupObservationBoundsOf(checker, flow, read)?.first
    if (earliest !== undefined && earliest.getSourceFile() === block && statement.end <= earliest.pos) return true
  }
  if (!dynamicKeyScopes.has(file)) dynamicKeyScopes.set(file, usesDynamicKeyScope(file))
  if (dynamicKeyScopes.get(file)) return false
  const ledger = deferredIntrinsicProtocolLedgerOf(flow)
  const acceptance = ledger?.sealedQueryAcceptance()
  let independent = nestedStatementCompletion.get(flow)
  if (!independent) nestedStatementCompletion.set(flow, (independent = new WeakMap()))
  let independentOwners = independent.get(statement)
  if (!independentOwners) independent.set(statement, (independentOwners = new WeakMap()))
  let byFlow = nestedStatementCompletion
  if (acceptance) {
    let sealed = sealedStatementCompletion.get(acceptance)
    if (!sealed) sealedStatementCompletion.set(acceptance, (sealed = new WeakMap()))
    byFlow = sealed
  }
  let byStatement = byFlow.get(flow)
  if (!byStatement) byFlow.set(flow, (byStatement = new WeakMap()))
  let byOwner = byStatement.get(statement)
  if (!byOwner) byStatement.set(statement, (byOwner = new WeakMap()))
  const ordered = (key: ts.Node, excluded?: ReadonlySet<ts.CallExpression>): boolean => {
    // An ordering proof without intrinsic premises remains available in a
    // different validation cohort. Refusals and conditional proofs stay in
    // the acceptance context that produced them.
    if (acceptance && excluded === undefined && independentOwners.get(key)?.length === 0) return true
    const known = byOwner.get(key)
    if (known !== undefined) return known !== null && (known.length === 0 || ledger?.include(known) === true)
    const query = () => statementCompletionPrecedesNestedUse(checker, flow, statement, block, readOwner, scopeOwner, excluded)
    if (!ledger) return query()
    byOwner.set(key, null)
    const proven = captureAnswer(ledger, query)
    byOwner.set(key, proven.value ? proven.requirements : null)
    if (acceptance && excluded === undefined && proven.value && proven.requirements.length === 0)
      independentOwners.set(key, proven.requirements)
    return proven.value && (proven.requirements.length === 0 || ledger.include(proven.requirements))
  }
  if (ordered(readOwner)) return true
  if (!ts.isCallExpression(read)) return false
  // The unfiltered activation bound belongs to the whole owner. An arity
  // exclusion proves order only for this exact guarded operation.
  const excluded = sourceValueSessionOf(checker, flow).directEntriesBelowArgumentGuard(read)
  return !!excluded?.length && ordered(read, new Set(excluded))
}

type PrivateCollectionPublication = {
  readonly constructor: ts.Identifier
  readonly intrinsic: 'Map' | 'Set'
  readonly method: 'add' | 'set'
  readonly inserts: ReadonlySet<ts.CallExpression>
  readonly observers: readonly ts.Expression[]
}

const privateCollectionPublications = new WeakMap<ValueFlowIndex, WeakMap<ts.VariableDeclaration, PrivateCollectionPublication | null>>()

/** First possible observers of objects passed to a stock private collection insertion.
 * Operand evaluation is separate. This only bounds the insert's argument
 * publication and does not order the invocation or any operand read. */
export const privateCollectionInsertObserversOf = (
  checker: ts.TypeChecker,
  flow: ValueFlowIndex,
  call: ts.CallExpression
): readonly ts.Expression[] | null => {
  const member = unwrapErasedExpression(call.expression)
  if (!ts.isPropertyAccessExpression(member) || (member.name.text !== 'add' && member.name.text !== 'set')) return null
  const receiver = unwrapErasedExpression(member.expression)
  if (!ts.isIdentifier(receiver)) return null
  const binding = flow.targetOf(receiver)?.declaration
  if (
    !binding ||
    !ts.isVariableDeclaration(binding) ||
    !binding.initializer ||
    !hasClosedActivationScope(flow, binding.getSourceFile()) ||
    isModuleExportedDeclaration(checker, binding, null)
  )
    return null
  const initializer = binding.initializer
  const sources = sourceBindingValuesOf(checker, flow, binding)
  if (sources?.length !== 1 || sources[0] !== initializer) return null
  const inventoryOf = (): PrivateCollectionPublication | null => {
    const root = unwrapErasedExpression(initializer)
    if (!ts.isNewExpression(root) || root.arguments?.length) return null
    const constructor = unwrapErasedExpression(root.expression)
    if (!ts.isIdentifier(constructor) || (constructor.text !== 'Set' && constructor.text !== 'Map')) return null
    const intrinsic = constructor.text
    const method = intrinsic === 'Set' ? 'add' : 'set'
    const count = method === 'add' ? 1 : 2
    const inserts = new Set<ts.CallExpression>()
    const observers: ts.Expression[] = []
    for (const reference of flow.referencesToDeclaration(binding)) {
      if (reference === binding.name || isTypePositionReference(reference)) continue
      const position = outermostErasureOf(reference)
      const access = position.parent
      if (
        ts.isPropertyAccessExpression(access) &&
        !ts.isPropertyAccessChain(access) &&
        access.expression === position &&
        access.name.text === method
      ) {
        const invocation = access.parent
        if (
          ts.isCallExpression(invocation) &&
          !ts.isCallChain(invocation) &&
          invocation.expression === access &&
          invocation.arguments.length === count &&
          !invocation.arguments.some(ts.isSpreadElement) &&
          expressionResultIsDiscarded(invocation)
        ) {
          inserts.add(invocation)
          continue
        }
      }
      observers.push(reference)
    }
    return { constructor, intrinsic, method, inserts, observers }
  }
  let byBinding = privateCollectionPublications.get(flow)
  if (!byBinding) privateCollectionPublications.set(flow, (byBinding = new WeakMap()))
  let inventory = byBinding.get(binding)
  if (inventory === undefined) {
    inventory = inventoryOf()
    byBinding.set(binding, inventory)
  }
  if (!inventory?.inserts.has(call)) return null
  const ledger = deferredIntrinsicProtocolLedgerOf(flow)
  if (
    !ledger?.requireStandardGlobalBinding(inventory.intrinsic, inventory.constructor) ||
    ![...inventory.inserts].every((insert) => ledger.requirePrototypeKeys(inventory.intrinsic, { names: [inventory.method] }, insert))
  )
    return null
  return inventory.observers
}

const ordinaryConstructorPrototypeSetupOf = (checker: ts.TypeChecker, flow: ValueFlowIndex, call: ts.CallExpression) => {
  if (ts.isCallChain(call) || call.arguments.length !== 2 || !ts.isExpressionStatement(call.parent)) return null
  const prototype = unwrapErasedExpression(call.arguments[0]!)
  const source = unwrapErasedExpression(call.arguments[1]!)
  if (
    !ts.isPropertyAccessExpression(prototype) ||
    ts.isPropertyAccessChain(prototype) ||
    !ts.isIdentifier(prototype.expression) ||
    prototype.name.text !== 'prototype' ||
    !ts.isObjectLiteralExpression(source)
  )
    return null
  const body = checker.getSymbolAtLocation(prototype.expression)?.valueDeclaration
  if (
    !body ||
    !ts.isFunctionDeclaration(body) ||
    !isStrictContext(body, flow.buildIsStrict) ||
    body.asteriskToken ||
    body.modifiers?.some((part) => part.kind === ts.SyntaxKind.AsyncKeyword)
  )
    return null
  const keys: string[] = []
  for (const property of source.properties) {
    if (!ts.isPropertyAssignment(property) && !ts.isMethodDeclaration(property)) return null
    const name = property.name
    if (!ts.isIdentifier(name) && !ts.isStringLiteralLike(name) && !ts.isNumericLiteral(name)) return null
    if (name.text === '__proto__' || name.text === 'constructor') return null
    keys.push(name.text)
  }
  return { body, prototype, keys }
}

export const confirmsOrdinaryPrototypeAssignment = (checker: ts.TypeChecker, flow: ValueFlowIndex, call: ts.CallExpression): boolean => {
  const ledger = deferredIntrinsicProtocolLedgerOf(flow)
  if (!ledger) return false
  const captured = sourceValueSessionOf(checker, flow).capturedStaticMemberAt(call.expression)
  const callee = captured ?? unwrapErasedExpression(call.expression)
  return (
    ts.isPropertyAccessExpression(callee) &&
    !ts.isPropertyAccessChain(callee) &&
    callee.name.text === 'assign' &&
    isStandardGlobalValue(checker, callee.expression, 'Object') &&
    (captured !== null || ledger.requireMember('Object', 'assign', callee))
  )
}

export const privateStartupConstructorPrototypeSetupOf = (
  checker: ts.TypeChecker,
  flow: ValueFlowIndex,
  call: ts.CallExpression,
  rejected?: (reason: string, witness?: ts.Node) => void
) => {
  const reject = (reason: string, witness?: ts.Node): null => {
    rejected?.(reason, witness)
    return null
  }
  const plan = ordinaryConstructorPrototypeSetupOf(checker, flow, call)
  if (!plan) return reject('bulk assignment syntax or constructor identity is open')
  const { body, prototype, keys } = plan
  const block = body.parent
  if (!ts.isBlock(block) || !ts.isFunctionDeclaration(block.parent) || call.parent.parent !== block)
    return reject('assignment and constructor are not in the same factory body', body)
  if (keys.length === 0 || new Set(keys).size !== keys.length) return reject('empty or duplicate source keys')
  const write = flow.writesToDeclaration(body).find((candidate) => candidate.slot === 'whole' && candidate.edge !== 'return')
  if (write) return reject(`constructor binding write (${write.edge})`, write.site)
  for (const reference of flow.referencesToDeclaration(body)) {
    if (reference === body.name || reference === prototype.expression || isTypePositionReference(reference)) continue
    const read = outermostErasureOf(reference)
    const returned = read.parent
    if (ts.isReturnStatement(returned) && returned.expression === read && returned.parent === block && returned.pos >= call.parent.end)
      continue
    return reject('constructor has another use before closed publication', reference)
  }
  const boundary = privateStartupObservationBoundary(checker, flow, call)
  return boundary ? { boundary, keys } : reject('factory has no closed startup boundary', block.parent)
}

const statementCompletionPrecedesNestedUse = (
  checker: ts.TypeChecker,
  flow: ValueFlowIndex,
  statement: ts.Statement,
  block: ts.Block | ts.SourceFile,
  owner: ts.SignatureDeclaration,
  scopeOwner: ts.SignatureDeclaration | undefined,
  excludedDirectEntries?: ReadonlySet<ts.CallExpression>,
  publicationOnly = false
): boolean => {
  // A hoisted function can activate early through any publication of its
  // identity. Walk its private lexical references back to the evaluation
  // sites in the activation that executes the statement.
  const file = statement.getSourceFile()
  const syntax = orderSyntaxOf(flow)
  const ledger = deferredIntrinsicProtocolLedgerOf(flow)
  let reachedEvaluationSite = false
  const pending = [owner]
  const visited = new Set<ts.SignatureDeclaration>()
  const traceOrder = process.env.GEA_DEBUG_STARTUP_ORDER
  const refuseOrder = (node: ts.Node, reason: string): false => {
    if (!publicationOnly && traceOrder && statement.getText().includes(traceOrder)) {
      const source = node.getSourceFile()
      const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1
      console.error(`[STARTUP-ORDER] ${line} ${reason}: ${node.getText(source).replace(/\s+/g, ' ').slice(0, 140)}`)
    }
    return false
  }
  const inspectedRecords = new Map<ts.VariableDeclaration, boolean>()
  const inspectedClasses = new Map<ts.ClassDeclaration, boolean>()
  const hasUnindexedModulePublication = (declaration: ts.FunctionDeclaration | ts.VariableDeclaration): boolean => {
    const file = declaration.getSourceFile()
    const module = checker.getSymbolAtLocation(file)
    if (!module) return false
    return checker.getExportsOfModule(module).some((exported) => {
      const target = (exported.flags & ts.SymbolFlags.Alias) !== 0 ? checker.getAliasedSymbol(exported) : exported
      if (!target.declarations?.includes(declaration)) return false
      if (!sourceCommonJsScopeIsClosed(flow, file) || !exported.declarations?.length) return true
      // An inferred CommonJS export becomes visible only when the assignment
      // evaluates its indexed RHS. The lexical walk below checks that read.
      return exported.declarations.some((site: ts.Node) => {
        if (!ts.isPropertyAccessExpression(site) && !ts.isElementAccessExpression(site)) return true
        const writer = site.parent
        if (!ts.isBinaryExpression(writer) || writer.left !== site) return true
        const published = sourceCommonJsExportInstallationOf(flow, writer)
        const reference = unwrapErasedExpression(writer.right)
        return (
          !published ||
          (ts.isFunctionDeclaration(declaration) && published.callable !== declaration) ||
          !flow.referencesToDeclaration(declaration).includes(reference)
        )
      })
    })
  }
  const activationSites = (value: ts.Expression, body: ts.SignatureDeclaration): readonly ts.Expression[] | null => {
    const expression = outermostErasureOf(value)
    if (!ts.isBinaryExpression(expression.parent) || expression.parent.right !== expression) return null
    const publication = sourceCommonJsCallableInstallationOf(flow, expression.parent)
    if (publication?.callable !== body) {
      reportCommonJsActivation(expression.parent, publication ? 'different callable' : 'no installation')
      return null
    }
    const installedBeforeRead = (store: ts.Statement, read: ts.Expression): boolean =>
      statementCompletionPrecedesRead(checker, flow, store, read)
    if (ledger && publication.probes.length) {
      const orderedObservations = ledger.guard(
        () => {
          const observations = commonJsExportPublicationReads(flow, publication, installedBeforeRead, { probesAreObservations: true })
          const pendingBefore = pending.length
          const reachedBefore = reachedEvaluationSite
          try {
            // Prefer the conservative observation-boundary answer only when
            // it does not need another callable activation search.
            return observations?.every(reachesAfterCompletion) && pending.length === pendingBefore ? observations : null
          } finally {
            pending.length = pendingBefore
            reachedEvaluationSite = reachedBefore
          }
        },
        (observations) => observations !== null
      )
      if (orderedObservations) return orderedObservations
    }
    // The closed wrapper inventory can establish a first observation even
    // when the consumer takes the callable as a value and its calls are open.
    return (
      commonJsCallableActivationSites(checker, flow, publication, installedBeforeRead) ??
      commonJsExportPublicationReads(flow, publication, installedBeforeRead)
    )
  }
  const reachesAfterCompletion = (use: ts.Node): boolean => {
    const useFile = use.getSourceFile()
    const foreign = useFile !== file
    if (foreign) {
      if (!ts.isSourceFile(block) || !hasClosedActivationScope(flow, useFile)) return false
      const exit = firstModuleInitializationReturnOf(file)
      if (exit && exit.pos < statement.pos) return false
      if (ts.isExpression(use) && sourceModuleInitializationPrecedesSite(flow, file, use)) {
        reachedEvaluationSite = true
        return true
      }
    } else if (use.pos < block.pos || use.end > block.end) return false
    const caller = functionOwnerOf(use.parent, syntax)
    if (caller && caller !== scopeOwner) {
      pending.push(caller)
      return true
    }
    if (foreign) return false
    const containing = immediateChildContaining(use, block, syntax.statementContainerChildren)
    if (!containing || statement.end > containing.pos) return false
    reachedEvaluationSite = true
    return true
  }
  const excludedIntrinsicFallbackReference = (reference: ts.Expression): boolean => {
    const arm = outermostErasureOf(reference)
    const selection = arm.parent
    if (!ledger || !ts.isConditionalExpression(selection) || selection.whenFalse !== arm) return false
    const test = unwrapErasedExpression(selection.condition)
    if (!ts.isPropertyAccessExpression(test) || ts.isPropertyAccessChain(test)) return false
    const namespace = test.expression
    if (standardIntrinsicNamespaceOf(checker, namespace) !== 'Math') return false
    const binding = checker.getSymbolAtLocation(namespace)?.valueDeclaration
    const members = checker.getSymbolAtLocation(test.name)?.declarations
    // Stock Math methods are truthy when the exact tested lookup retains
    // its original descriptor. A Math constant or authored member cannot
    // supply that guarantee.
    return (
      binding?.getSourceFile().hasNoDefaultLib === true &&
      !!members?.length &&
      members.every((member) => ts.isMethodSignature(member) && !member.questionToken && member.getSourceFile().hasNoDefaultLib) &&
      ledger.requireMember('Math', test.name.text, test)
    )
  }
  const installedRecordObservationsFollow = (value: ts.Expression): boolean => {
    const position = outermostErasureOf(value)
    const assignment = position.parent
    if (!ts.isBinaryExpression(assignment) || assignment.right !== position) return false
    const publication = sourceCommonJsExportInstallationOf(flow, assignment)
    if (!publication) return false
    // Installing the record does not enter its member body. Include every
    // wrapper observation, even an early probe that could invoke a getter.
    const observers = commonJsExportPublicationReads(
      flow,
      publication,
      (store, read) => statementCompletionPrecedesRead(checker, flow, store, read),
      { probesAreObservations: true }
    )
    return observers !== null && observers.every(reachesAfterCompletion)
  }
  const inspectPrivateRecord = (record: ts.ObjectLiteralExpression): boolean => {
    const cell = record.parent
    if (!ts.isVariableDeclaration(cell)) {
      // Installing an ordinary data property in a fresh enclosing literal
      // cannot expose the nested callable before the enclosing record is used.
      if (
        ts.isPropertyAssignment(cell) &&
        cell.initializer === record &&
        ts.isObjectLiteralExpression(cell.parent) &&
        (ts.isIdentifier(cell.name) || ts.isStringLiteralLike(cell.name) || ts.isNumericLiteral(cell.name)) &&
        cell.name.text !== '__proto__'
      )
        return inspectPrivateRecord(cell.parent)
      return installedRecordObservationsFollow(record)
    }
    if (cell.initializer !== record || !ts.isIdentifier(cell.name) || hasUnindexedModulePublication(cell)) return false
    const known = inspectedRecords.get(cell)
    if (known !== undefined) return known
    const binding = checker.getSymbolAtLocation(cell.name)
    if (!binding || binding.declarations?.length !== 1) return false
    const complete = flow.referencesToDeclaration(cell).every((use) => {
      if (use === cell.name || isTypePositionReference(use) || !ts.isIdentifier(use) || use.getSourceFile() !== cell.getSourceFile())
        return true
      // Inferred CommonJS references also include namespace receivers.
      // They are observed through the authenticated export below.
      const local =
        ts.isShorthandPropertyAssignment(use.parent) && use.parent.name === use
          ? checker.getShorthandAssignmentValueSymbol(use.parent)
          : checker.getSymbolAtLocation(use)
      if (local !== binding || reachesAfterCompletion(use)) return true
      return installedRecordObservationsFollow(use)
    })
    inspectedRecords.set(cell, complete)
    return complete
  }
  const nominatedRecordCallers = (
    body: ts.SignatureDeclaration,
    installation?: ts.PropertyAccessExpression,
    exposeAt?: (receipt: IntrinsicProtocolRequirement, callers: readonly (ts.CallExpression | ts.NewExpression)[]) => boolean
  ) => {
    if (!ledger || publicationOnly) return null
    // Ordering and caller discovery can ask for the same wrapper receipt.
    // Discover the complete slot uses first, then include every obligation
    // in the ordering proof so its own census validates them.
    const proof = ledger.capture(
      () => {
        const session = sourceValueSessionOf(checker, flow)
        if (installation && !session.ordinaryNamedDataWriteRootsOf(installation, false)) return null
        return session.callerSitesOf(body)
      },
      exposeAt ? undefined : () => true
    )
    if (proof.value === null) return null
    const callers = proof.value
    const requirements = exposeAt ? proof.requirements.filter((receipt) => !exposeAt(receipt, callers)) : proof.requirements
    return ledger.include(requirements) ? callers : null
  }
  const membershipExposureFollows = (
    receipt: IntrinsicProtocolRequirement,
    callers: readonly (ts.CallExpression | ts.NewExpression)[]
  ): boolean => {
    const { intrinsic, implicitObjectPrototype, implicitObjectPrototypeObserverFlow, location, prototypeKeys, ...other } = receipt
    if (
      intrinsic !== 'Object' ||
      implicitObjectPrototype !== true ||
      implicitObjectPrototypeObserverFlow !== flow ||
      Object.keys(other).length !== 0 ||
      !prototypeKeys?.names ||
      Object.keys(prototypeKeys).length !== 1 ||
      prototypeKeys.names.length !== 1 ||
      prototypeKeys.names[0] !== 'hasOwnProperty' ||
      !ts.isCallExpression(location) ||
      ts.isCallChain(location) ||
      !ts.isPropertyAccessExpression(location.expression) ||
      ts.isPropertyAccessChain(location.expression) ||
      location.expression.name.text !== 'hasOwnProperty'
    )
      return false
    const observer = functionOwnerOf(location, syntax)
    if (!observer || !callers.some((caller) => functionOwnerOf(caller, syntax) === observer)) return false
    // If the inherited lookup is replaced it could publish the table's
    // callback at this operation. Order that exposure itself. This does
    // not authenticate the inherited method for this or later executions.
    return reachesAfterCompletion(location)
  }
  const inspectPassiveClass = (declaration: ts.ClassDeclaration): boolean => {
    const name = declaration.name
    if (
      !name ||
      declaration.parent !== (ts.isSourceFile(block) ? declaration.getSourceFile() : block) ||
      declaration.heritageClauses?.length ||
      ts.getDecorators(declaration)?.length ||
      isModuleExportedDeclaration(checker, declaration, null) ||
      checker.getSymbolAtLocation(name)?.declarations?.length !== 1 ||
      !declaration.members.every(
        (member) =>
          (ts.isConstructorDeclaration(member) ||
            ts.isMethodDeclaration(member) ||
            ts.isGetAccessorDeclaration(member) ||
            ts.isSetAccessorDeclaration(member)) &&
          (ts.getCombinedModifierFlags(member) & ts.ModifierFlags.Static) === 0 &&
          (!member.name || !ts.isComputedPropertyName(member.name)) &&
          (!ts.canHaveDecorators(member) || !ts.getDecorators(member)?.length) &&
          member.parameters.every((parameter) => !ts.getDecorators(parameter)?.length)
      )
    )
      return false
    const known = inspectedClasses.get(declaration)
    if (known !== undefined) return known
    // Creating the class installs its methods, but cannot enter their
    // bodies. An instance or publication must first use the class binding.
    const complete = flow
      .referencesToDeclaration(declaration)
      .every((use) => use === name || isTypePositionReference(use) || reachesAfterCompletion(use))
    inspectedClasses.set(declaration, complete)
    return complete
  }
  const inspectPrivateCallableCell = (body: ts.FunctionExpression | ts.ArrowFunction): boolean | null => {
    let value = outermostErasureOf(body)
    // A selected conditional arm is the value of the conditional. Unlike a
    // call or a property installation, selecting it cannot expose the body
    // before the lexical store. The condition itself is not a value arm.
    while (ts.isConditionalExpression(value.parent) && (value.parent.whenTrue === value || value.parent.whenFalse === value))
      value = outermostErasureOf(value.parent)
    if (!ts.isExpression(value)) return null
    const holder = value.parent
    const binding =
      ts.isVariableDeclaration(holder) && holder.initializer === value
        ? holder
        : ts.isBinaryExpression(holder) &&
            holder.right === value &&
            holder.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
            ts.isIdentifier(holder.left)
          ? flow.targetOf(holder.left)?.declaration
          : undefined
    if (
      !binding ||
      !ts.isVariableDeclaration(binding) ||
      !ts.isIdentifier(binding.name) ||
      isModuleExportedDeclaration(checker, binding, null) ||
      !sourceBindingValuesOf(checker, flow, binding)?.includes(value)
    )
      return null
    // Installing a function in a private lexical cell only publishes it if
    // some use reads that cell. Plain stores do not observe its old value.
    return flow.referencesToDeclaration(binding).every((use) => {
      if (use === binding.name || isTypePositionReference(use)) return true
      const read = outermostErasureOf(use)
      const update = read.parent
      return (
        (ts.isBinaryExpression(update) && update.left === read && update.operatorToken.kind === ts.SyntaxKind.EqualsToken) ||
        reachesAfterCompletion(use)
      )
    })
  }
  const privateReturnedCallableObservations = (
    returnedValue: ts.Expression,
    factory: ts.FunctionDeclaration
  ): readonly ts.Node[] | null => {
    const returned = outermostErasureOf(returnedValue)
    if (
      !ts.isReturnStatement(returned.parent) ||
      returned.parent.expression !== returned ||
      factory.asteriskToken ||
      factory.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.AsyncKeyword)
    )
      return null
    const calls = sealedDirectCallSitesOf(checker, flow, factory)
    if (!calls?.length) return null
    const observations: ts.Node[] = []
    for (const call of calls) {
      const result = outermostErasureOf(call)
      const cell = result.parent
      if (
        !ts.isVariableDeclaration(cell) ||
        cell.initializer !== result ||
        !ts.isIdentifier(cell.name) ||
        isModuleExportedDeclaration(checker, cell, null) ||
        checker.getSymbolAtLocation(cell.name)?.declarations?.length !== 1
      )
        return null
      const writes = flow.writesToDeclaration(cell).filter((write) => write.slot === 'whole')
      if (writes.length !== 1 || writes[0]?.site !== cell || writes[0].edge !== 'declaration-initializer') return null
      for (const reference of flow.referencesToDeclaration(cell)) {
        if (reference !== cell.name && !isTypePositionReference(reference)) observations.push(reference)
      }
    }
    return observations
  }
  const attemptPublicationOrder = (prove: () => boolean): boolean => {
    const pendingBefore = pending.length
    const reachedBefore = reachedEvaluationSite
    let ordered = false
    try {
      return (ordered = ledger?.guard(prove, Boolean) === true)
    } finally {
      if (!ordered) {
        pending.length = pendingBefore
        reachedEvaluationSite = reachedBefore
      }
    }
  }
  const copiedTableExposuresFollow = (tables: readonly ts.ObjectLiteralExpression[]): boolean => {
    if (!ledger || publicationOnly || !ts.isSourceFile(block)) return false
    const exposures = startupCopyDonorExposuresOf(checker, flow, tables, {
      scopeIsClosed: (file) => hasClosedActivationScope(flow, file),
      authenticatesCopy: (call, keys) =>
        ledger.guard(() => {
          const capture = transformedAssignmentCaptureRequirement(checker, flow, call)
          if (capture ? !ledger.include([capture]) : !confirmsOrdinaryPrototypeAssignment(checker, flow, call)) return false
          if (!keys.length) return true
          const absence = sourceImplicitObjectPrototypeAbsenceOf(checker, keys, call, flow)
          return absence !== null && ledger.include([absence])
        }, Boolean),
      directEntriesOf: (body) => sealedDirectCallSitesOf(checker, flow, body),
      initializedBeforeRead: (binding, read) => variableInitializationPrecedesRead(checker, flow, binding, read)
    })
    return (
      exposures?.every((site) => {
        const owner = functionOwnerOf(site, syntax)
        // E.g. a computed method name is evaluated during installation,
        // not when the associated method body is called.
        if (owner && (!('body' in owner) || !owner.body || owner.body.pos > site.pos || owner.body.end < site.end)) return false
        return reachesAfterCompletion(site)
      }) === true
    )
  }
  const returnedCallableFactoryIsLater = (value: ts.Expression, factory: ts.SignatureDeclaration | undefined): boolean => {
    const returned = outermostErasureOf(value)
    if (
      !ledger ||
      publicationOnly ||
      !factory ||
      !ts.isFunctionDeclaration(factory) ||
      factory === scopeOwner ||
      factory.asteriskToken ||
      factory.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.AsyncKeyword) ||
      !ts.isReturnStatement(returned.parent) ||
      returned.parent.expression !== returned
    )
      return false
    const references = flow.referencesToDeclaration(factory)
    if (
      references.length > 32 ||
      !references.some((reference) => {
        const published = outermostErasureOf(reference)
        const entry = published.parent
        return (
          ((ts.isPropertyAssignment(entry) && entry.initializer === published) ||
            (ts.isShorthandPropertyAssignment(entry) && entry.name === published)) &&
          ts.isObjectLiteralExpression(entry.parent)
        )
      })
    )
      return false
    if (
      ts.isSourceFile(block) &&
      hasClosedActivationScope(flow, factory.getSourceFile()) &&
      !isModuleExportedDeclaration(checker, factory, null) &&
      !hasUnindexedModulePublication(factory) &&
      !!factory.name &&
      checker.getSymbolAtLocation(factory.name)?.declarations?.length === 1 &&
      attemptPublicationOrder(() => {
        const tables = new Set<ts.ObjectLiteralExpression>()
        for (const reference of references) {
          if (reference === factory.name || isTypePositionReference(reference)) continue
          const operand = outermostErasureOf(reference)
          const entry = operand.parent
          if (
            !(
              (ts.isPropertyAssignment(entry) && entry.initializer === operand) ||
              (ts.isShorthandPropertyAssignment(entry) && entry.name === operand)
            ) ||
            !ts.isObjectLiteralExpression(entry.parent)
          )
            return false
          tables.add(entry.parent)
        }
        if (!tables.size) return false
        return copiedTableExposuresFollow([...tables])
      })
    )
      return true
    return attemptPublicationOrder(() => {
      // The returned value cannot be observed before an entry to its
      // factory. This also covers a factory selected through a data slot.
      const callers = nominatedRecordCallers(factory, undefined, membershipExposureFollows)
      return !!callers?.length && callers.length <= 24 && callers.every(reachesAfterCompletion)
    })
  }
  const installsOrdinaryConstructorPrototype = (use: ts.Identifier, body: ts.FunctionDeclaration): boolean => {
    const prototype = use.parent
    if (!ledger || !ts.isPropertyAccessExpression(prototype) || prototype.expression !== use) return false
    const call = outermostErasureOf(prototype).parent
    if (!ts.isCallExpression(call)) return false
    const plan = ordinaryConstructorPrototypeSetupOf(checker, flow, call)
    if (plan?.body !== body || plan.prototype !== prototype) return false
    return ledger.guard(() => {
      if (!confirmsOrdinaryPrototypeAssignment(checker, flow, call)) return false
      const absence = sourceImplicitObjectPrototypeAbsenceOf(checker, plan.keys, call, flow)
      return absence !== null && ledger.include([absence])
    }, Boolean)
  }
  for (const body of pending) {
    if (visited.has(body)) continue
    visited.add(body)
    if (
      ts.isFunctionExpression(body) ||
      ts.isArrowFunction(body) ||
      ((ts.isObjectLiteralExpression(body.parent) || ts.isClassLike(body.parent)) &&
        (ts.isMethodDeclaration(body) || ts.isGetAccessorDeclaration(body) || ts.isSetAccessorDeclaration(body))) ||
      ts.isConstructorDeclaration(body)
    ) {
      const creator = functionOwnerOf(body.parent, syntax)
      const containing = ts.findAncestor(body, (node) => node.parent === block)
      if (
        (ts.isFunctionExpression(body) || ts.isArrowFunction(body)) &&
        (!creator || creator === scopeOwner) &&
        (!containing || statement.end > containing.pos)
      ) {
        const calls = activationSites(body, body)
        if (calls !== null) {
          const early = calls.find((call) => !reachesAfterCompletion(call))
          if (early) return refuseOrder(early, 'early callable activation')
          continue
        }
        const value = outermostErasureOf(body)
        const assignment = value.parent
        if (
          ts.isBinaryExpression(assignment) &&
          assignment.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
          assignment.right === value &&
          ts.isPropertyAccessExpression(assignment.left)
        ) {
          const callers = nominatedRecordCallers(body, assignment.left)
          if (callers !== null) {
            const early = callers.find((call) => !reachesAfterCompletion(call))
            if (early) return refuseOrder(early, 'early assigned callable activation')
            continue
          }
        }
        const privateCell = inspectPrivateCallableCell(body)
        if (privateCell !== null) {
          if (!privateCell) return refuseOrder(body, 'early private cell read')
          continue
        }
        if (ts.isFunctionExpression(body)) {
          const observes = passiveSourcePrototypeObservers(checker, flow, body, (store, read) =>
            statementCompletionPrecedesRead(checker, flow, store, read)
          )
          if (observes !== null) {
            const early = observes.find((observation) => !reachesAfterCompletion(observation))
            if (early) return refuseOrder(early, 'early prototype observation')
            continue
          }
        }
      }
      const property = body.parent
      const record = ts.isPropertyAssignment(property) && property.initializer === body ? property.parent : property
      if (ts.isObjectLiteralExpression(record) && inspectPrivateRecord(record)) continue
      if (ts.isObjectLiteralExpression(record)) {
        const operand = outermostErasureOf(record)
        const copy = operand.parent
        if (
          ts.isExpression(operand) &&
          ts.isCallExpression(copy) &&
          copy.arguments.includes(operand) &&
          attemptPublicationOrder(() => copiedTableExposuresFollow([record]))
        )
          continue
      }
      if (
        ts.isFunctionExpression(body) &&
        ts.isObjectLiteralExpression(record) &&
        ts.isPropertyAssignment(record.parent) &&
        ts.isObjectLiteralExpression(record.parent.parent)
      ) {
        const calls = nominatedRecordCallers(body)
        if (calls !== null) {
          const early = calls.find((call) => !reachesAfterCompletion(call))
          if (early) return refuseOrder(early, 'early literal-record activation')
          continue
        }
      }
      if (ts.isClassDeclaration(property) && inspectPassiveClass(property)) continue
      if (
        creator &&
        creator !== scopeOwner &&
        ts.isFunctionDeclaration(creator) &&
        (ts.isFunctionExpression(body) || ts.isArrowFunction(body))
      ) {
        // The factory can run before the boundary. This fresh callable is
        // first published by a normal return and observed through its result.
        const observations = privateReturnedCallableObservations(body, creator)
        if (observations !== null) {
          const early = observations.find((use) => !reachesAfterCompletion(use))
          if (early) return refuseOrder(early, 'early returned-callable observation')
          continue
        }
      }
      if (creator && creator !== scopeOwner) pending.push(creator)
      else {
        if (body.getSourceFile() !== file && ts.isExpression(body) && reachesAfterCompletion(body)) continue
        if (!containing || statement.end > containing.pos) return refuseOrder(body, 'early function allocation')
        reachedEvaluationSite = true
      }
      continue
    }
    if (!ts.isFunctionDeclaration(body) || !body.name || hasUnindexedModulePublication(body))
      return refuseOrder(body, 'open function declaration')
    const bodyFile = body.getSourceFile()
    const ownerBlock = ts.isSourceFile(block) ? bodyFile : block
    if (bodyFile !== file && !hasClosedActivationScope(flow, bodyFile)) return refuseOrder(body, 'open foreign activation scope')
    if (body.parent !== ownerBlock && !(ts.isBlock(body.parent) && ts.isFunctionLike(body.parent.parent)))
      return refuseOrder(body, 'unsupported declaration scope')
    const name = checker.getSymbolAtLocation(body.name)
    if (name?.declarations?.length !== 1) return refuseOrder(body, 'merged function declaration')
    let installedRecordCalls: readonly (ts.CallExpression | ts.NewExpression)[] | null | undefined
    for (const use of flow.referencesToDeclaration(body)) {
      if (use === body.name || isTypePositionReference(use)) continue
      // The flow also associates inferred CommonJS member accesses and
      // their receivers with the callable. Those are not lexical reads of
      // this declaration. The actual export assignment performs publication.
      if (!ts.isIdentifier(use) || use.getSourceFile() !== bodyFile) continue
      const parent = use.parent
      const binding =
        ts.isShorthandPropertyAssignment(parent) && parent.name === use
          ? checker.getShorthandAssignmentValueSymbol(parent)
          : checker.getSymbolAtLocation(use)
      if (binding !== name) continue
      if (excludedIntrinsicFallbackReference(use)) continue
      const factory = functionOwnerOf(body.parent, syntax)
      if (factory && ts.isFunctionDeclaration(factory) && factory !== scopeOwner && functionOwnerOf(use, syntax) === factory) {
        const observations = privateReturnedCallableObservations(use, factory)
        if (observations !== null) {
          const early = observations.find((observation) => !reachesAfterCompletion(observation))
          if (early) return refuseOrder(early, 'early returned declaration observation')
          continue
        }
        if (installsOrdinaryConstructorPrototype(use, body)) continue
      }
      if (returnedCallableFactoryIsLater(use, functionOwnerOf(use, syntax))) continue
      if (body === owner && ts.isCallExpression(parent) && parent.expression === use && excludedDirectEntries?.has(parent)) continue
      // A publication already after this statement is a sufficient lower
      // bound. Its receivers may be open there; nothing can use this
      // particular reference before it is evaluated.
      if (use.getSourceFile() === file && functionOwnerOf(use.parent, syntax) === scopeOwner && reachesAfterCompletion(use)) continue
      const calls = activationSites(use, body)
      if (calls !== null) {
        if (!calls.every(reachesAfterCompletion)) return false
        continue
      }
      const channel = hostDeferredChannelSendSites(checker, flow, use)
      if (channel && deferredIntrinsicProtocolLedgerOf(flow)?.include([channel.requirement])) {
        if (!channel.sites.every(reachesAfterCompletion)) return false
        continue
      }
      const property = use.parent
      if (
        (ts.isPropertyAssignment(property) && property.initializer === use && ts.isObjectLiteralExpression(property.parent)) ||
        (ts.isShorthandPropertyAssignment(property) && ts.isObjectLiteralExpression(property.parent))
      ) {
        const record = property.parent
        if (inspectPrivateRecord(record)) continue
        const value = outermostErasureOf(record)
        const assignment = value.parent
        if (
          !publicationOnly &&
          ts.isBinaryExpression(assignment) &&
          assignment.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
          assignment.right === value &&
          ts.isPropertyAccessExpression(assignment.left)
        ) {
          // Even a setter cannot observe this callable before its reference
          // is evaluated. Prove that publication boundary independently
          // before opening the installed slot's complete caller inventory.
          const publisher = functionOwnerOf(use.parent, syntax)
          const publicationIsLater = () =>
            publisher !== undefined &&
            publisher !== scopeOwner &&
            statementCompletionPrecedesNestedUse(checker, flow, statement, block, publisher, scopeOwner, undefined, true)
          if (ledger ? ledger.guard(publicationIsLater, Boolean) : publicationIsLater()) continue
          // An early installation can still have only later observers.
          if (installedRecordCalls === undefined)
            installedRecordCalls = sourceValueSessionOf(checker, flow).callerSitesOf(body) ?? nominatedRecordCallers(body, assignment.left)
          if (installedRecordCalls !== null) {
            const early = installedRecordCalls.find((call) => !reachesAfterCompletion(call))
            if (early) return refuseOrder(early, 'early installed-record activation')
            break
          }
        }
      }
      if (reachesAfterCompletion(use)) continue
      if (ts.isCallExpression(parent) && parent.expression === use && startupModuleScalarGuardExcludes(checker, flow, parent)) continue
      return refuseOrder(use, 'early callable use')
    }
  }
  return scopeOwner === undefined || reachedEvaluationSite
}

/** Runtime string prefix from syntax, with the preinitialization case for a var. */
export const sourcePrefixedPropertyKey = (
  checker: ts.TypeChecker,
  flow: ValueFlowIndex,
  expression: ts.Expression
): { readonly prefix: string; readonly possiblyUndefined: boolean } | null => {
  const current = unwrapErasedExpression(expression)
  const binding = ts.isIdentifier(current) ? flow.targetOf(current)?.declaration : undefined
  let source = current
  let possiblyUndefined = false
  if (binding && ts.isVariableDeclaration(binding) && binding.initializer) {
    const file = binding.getSourceFile()
    if (!dynamicKeyScopes.has(file)) dynamicKeyScopes.set(file, usesDynamicKeyScope(file))
    if (dynamicKeyScopes.get(file)) return null
    const values = sourceBindingValuesOf(checker, flow, binding)
    if (values?.length !== 1 || values[0] !== binding.initializer) return null
    source = unwrapErasedExpression(binding.initializer)
    possiblyUndefined =
      ts.isVariableDeclarationList(binding.parent) &&
      (binding.parent.flags & ts.NodeFlags.BlockScoped) === 0 &&
      !variableInitializationPrecedesRead(checker, flow, binding, current)
  }
  const leading = ts.isTemplateExpression(source)
    ? source.head
    : ts.isBinaryExpression(source) && source.operatorToken.kind === ts.SyntaxKind.PlusToken
      ? unwrapErasedExpression(source.left)
      : undefined
  return leading && (ts.isStringLiteralLike(leading) || ts.isTemplateHead(leading)) && leading.text
    ? { prefix: leading.text, possiblyUndefined }
    : null
}

const privateDirectCalls = new WeakMap<ValueFlowIndex, WeakMap<ts.FunctionDeclaration, readonly ts.CallExpression[] | null>>()
export const privateDirectCallSitesOf = (
  checker: ts.TypeChecker,
  flow: ValueFlowIndex,
  owner: ts.FunctionDeclaration
): readonly ts.CallExpression[] | null => {
  let byOwner = privateDirectCalls.get(flow)
  if (!byOwner) privateDirectCalls.set(flow, (byOwner = new WeakMap()))
  const cached = byOwner.get(owner)
  if (cached !== undefined) return cached
  byOwner.set(owner, null)
  if (
    !owner.name ||
    checker.getSymbolAtLocation(owner.name)?.declarations?.length !== 1 ||
    isModuleExportedDeclaration(checker, owner, null)
  )
    return null
  const calls: ts.CallExpression[] = []
  for (const use of flow.referencesToDeclaration(owner)) {
    if (use === owner.name || isTypePositionReference(use)) continue
    const call = use.parent
    if (!ts.isCallExpression(call) || ts.isCallChain(call) || call.expression !== use || call.arguments.some(ts.isSpreadElement))
      return null
    calls.push(call)
  }
  byOwner.set(owner, calls)
  return calls
}

/** Unlike argument-value proofs, entry inventory stays valid after a formal is reassigned. */
export const sealedDirectCallSitesOf = (
  checker: ts.TypeChecker,
  flow: ValueFlowIndex,
  owner: ts.FunctionDeclaration
): readonly ts.CallExpression[] | null =>
  hasClosedActivationScope(flow, owner.getSourceFile()) && isStrictContext(owner, flow.buildIsStrict)
    ? privateDirectCallSitesOf(checker, flow, owner)
    : null

type StartupObservationBounds = { readonly first: ts.Statement; readonly last: ts.Statement }
const startupObservationBounds = new WeakMap<
  ValueFlowIndex,
  {
    readonly commonJs: ReturnType<typeof sourceCommonJsExportIdentitiesOf>
    readonly bounds: WeakMap<ts.Node, StartupObservationBounds | null>
  }
>()

const startupScopeOf = (site: ts.Expression, file: ts.SourceFile): ts.Node | undefined => {
  let enclosing = site.parent
  while (enclosing && enclosing.parent !== file && !ts.isFunctionLike(enclosing) && !ts.isClassLike(enclosing)) enclosing = enclosing.parent
  return enclosing
}

const containsStartupSuspension = (node: ts.Node): boolean =>
  ts.isAwaitExpression(node) ||
  (ts.isForOfStatement(node) && node.awaitModifier !== undefined) ||
  (ts.isVariableDeclarationList(node) && (node.flags & ts.NodeFlags.AwaitUsing) === ts.NodeFlags.AwaitUsing) ||
  (!ts.isFunctionLike(node) && ts.forEachChild(node, (child) => (containsStartupSuspension(child) ? true : undefined)) === true)

const privateStartupObservationBoundsOf = (
  checker: ts.TypeChecker,
  flow: ValueFlowIndex,
  observation: ts.Expression
): StartupObservationBounds | null => {
  const file = observation.getSourceFile()
  if (!hasClosedActivationScope(flow, file)) return null
  const commonJs = sourceCommonJsExportIdentitiesOf(flow)
  let cachedBounds = startupObservationBounds.get(flow)
  if (!cachedBounds || cachedBounds.commonJs !== commonJs) {
    cachedBounds = { commonJs, bounds: new WeakMap() }
    startupObservationBounds.set(flow, cachedBounds)
  }
  const byObservation = cachedBounds.bounds

  // Every read in the ordinary function body has the same upper and lower
  // bounds on entry. Parameter initializers and nested bodies keep their
  // own scope; a cached entry must never certify either as a body read.
  const owner = startupScopeOf(observation, file)
  const key =
    owner && ts.isFunctionDeclaration(owner) && owner.parent === file && owner.body && observation.pos >= owner.body.pos
      ? owner
      : observation
  const cached = byObservation.get(key)
  if (cached !== undefined) return cached
  byObservation.set(key, null)
  const pending: ts.Expression[] = [observation]
  const seen = new Set<ts.FunctionDeclaration>()
  let first: ts.Statement | null = null
  let last: ts.Statement | null = null
  for (const site of pending) {
    if (site.getSourceFile() !== file) return null
    const enclosing = site === observation ? owner : startupScopeOf(site, file)
    if (!enclosing) return null
    if (ts.isFunctionLike(enclosing)) {
      if (
        !ts.isFunctionDeclaration(enclosing) ||
        enclosing.parent !== file ||
        !enclosing.body ||
        site.pos < enclosing.body.pos ||
        enclosing.asteriskToken ||
        enclosing.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.AsyncKeyword) ||
        !isStrictContext(enclosing, flow.buildIsStrict)
      )
        return null
      if (seen.has(enclosing)) continue
      seen.add(enclosing)
      const calls = privateDirectCallSitesOf(checker, flow, enclosing)
      if (!calls?.length) return null
      pending.push(...calls)
      continue
    }
    if (enclosing.parent !== file) return null
    // Every iteration of a synchronous startup loop precedes the following
    // statement. Effects within the same loop still share its boundary.
    if (
      !ts.isVariableStatement(enclosing) &&
      !ts.isExpressionStatement(enclosing) &&
      (!ts.isForStatement(enclosing) || containsStartupSuspension(enclosing))
    )
      return null
    if (first === null || enclosing.pos < first.pos) first = enclosing
    if (last === null || enclosing.end > last.end) last = enclosing
  }
  if (!first || !last) return null
  const bounds = { first, last }
  byObservation.set(key, bounds)
  return bounds
}

/** A completed module-body statement bounds every execution of this operation
 * when every enclosing callable is synchronous, private, and only entered by
 * direct calls in the same closed module. */
export const privateStartupObservationBoundary = (
  checker: ts.TypeChecker,
  flow: ValueFlowIndex,
  observation: ts.Node
): ts.Statement | null => {
  if (
    !ts.isPropertyAccessExpression(observation) &&
    !ts.isElementAccessExpression(observation) &&
    !ts.isCallExpression(observation) &&
    (!ts.isBinaryExpression(observation) || observation.operatorToken.kind !== ts.SyntaxKind.InKeyword)
  )
    return null
  return privateStartupObservationBoundsOf(checker, flow, observation)?.last ?? null
}

/** Actual arguments of a private function whose identity stays at direct call sites. */
export const privateDirectArgumentsOf = (
  checker: ts.TypeChecker,
  flow: ValueFlowIndex,
  parameter: ts.ParameterDeclaration,
  at?: ts.Identifier,
  omitted: 'refuse' | 'ignore-undefined' = 'refuse'
): readonly ts.Expression[] | null => {
  const owner = parameter.parent
  if (
    !ts.isFunctionDeclaration(owner) ||
    !owner.name ||
    !isStrictContext(owner, flow.buildIsStrict) ||
    parameter.initializer ||
    parameter.dotDotDotToken ||
    (omitted === 'ignore-undefined' && !ts.isIdentifier(parameter.name)) ||
    flow
      .writesToDeclaration(parameter)
      .some(
        (write) =>
          write.slot === 'whole' &&
          write.edge !== 'call-argument' &&
          (!at ||
            flow.targetOf(at)?.declaration !== parameter ||
            ts.findAncestor(at, ts.isFunctionLike) !== owner ||
            ts.findAncestor(write.site, ts.isFunctionLike) !== owner ||
            (!switchPublicationCannotReach(write.site, at, owner, parameter) && !bindingStoreCompletesAfterRead(write.site, at, owner)))
      )
  )
    return null
  const file = owner.getSourceFile()
  // A module-level helper has the same exact call inventory as a nested
  // helper once its realm owns the binding. A Script global can still be
  // called by code that has no reference in this program.
  if (
    !ts.findAncestor(owner.parent, ts.isFunctionLike) &&
    (owner.parent !== file || (!ts.isExternalModule(file) && !sourceCommonJsScopeIsClosed(flow, file)))
  )
    return null
  if (!dynamicKeyScopes.has(file)) dynamicKeyScopes.set(file, usesDynamicKeyScope(file))
  if (dynamicKeyScopes.get(file)) return null
  const index = runtimeParametersOf(owner).indexOf(parameter)
  if (index < 0) return null
  const calls = privateDirectCallSitesOf(checker, flow, owner) ?? commonJsDirectCallSitesOf(checker, flow, owner)
  if (!calls?.length) return null
  const actuals: ts.Expression[] = []
  for (const call of calls) {
    const actual = call.arguments[index]
    if (actual) actuals.push(actual)
    else if (omitted === 'refuse') return null
  }
  return actuals
}

/** Complete direct activation sites of a function published through a closed CommonJS slot. */
export const commonJsDirectCallSitesOf = (
  checker: ts.TypeChecker,
  flow: ValueFlowIndex,
  owner: ts.SignatureDeclaration
): readonly ts.CallExpression[] | null => {
  if ((!ts.isFunctionExpression(owner) && !ts.isFunctionDeclaration(owner)) || !isStrictContext(owner, flow.buildIsStrict)) return null
  const file = owner.getSourceFile()
  if (!dynamicKeyScopes.has(file)) dynamicKeyScopes.set(file, usesDynamicKeyScope(file))
  if (dynamicKeyScopes.get(file)) return null
  const installedCalls = (value: ts.Node): readonly ts.CallExpression[] | null => {
    const installed = outermostErasureOf(value)
    const store = installed.parent
    if (!ts.isBinaryExpression(store) || store.right !== installed) return null
    const publication = sourceCommonJsCallableInstallationOf(flow, store)
    return publication?.callable === owner
      ? commonJsCallableActivationSites(checker, flow, publication, (statement, read) =>
          statementCompletionPrecedesRead(checker, flow, statement, read)
        )
      : null
  }
  if (ts.isFunctionExpression(owner)) return installedCalls(owner)
  if (
    !owner.name ||
    owner.parent !== file ||
    !sourceCommonJsScopeIsClosed(flow, file) ||
    checker.getSymbolAtLocation(owner.name)?.declarations?.length !== 1 ||
    (ts.getCombinedModifierFlags(owner) & ts.ModifierFlags.Export) !== 0 ||
    flow.writesToDeclaration(owner).some((write) => write.slot === 'whole' && write.edge !== 'return')
  )
    return null
  const ledger = deferredIntrinsicProtocolLedgerOf(flow)
  return (
    ledger?.guard(
      () => {
        const calls = new Set<ts.CallExpression>()
        const publicationReferences = new Set<ts.Node>()
        const references = flow.referencesToDeclaration(owner)
        for (const reference of references) {
          const operand = outermostErasureOf(reference)
          const store = operand.parent
          if (!ts.isBinaryExpression(store) || store.right !== operand) continue
          const readers = installedCalls(reference)
          if (readers === null) return null
          publicationReferences.add(reference)
          const destination = unwrapErasedExpression(store.left)
          publicationReferences.add(destination)
          if (ts.isPropertyAccessExpression(destination)) {
            publicationReferences.add(destination.expression)
            publicationReferences.add(destination.name)
          } else if (ts.isElementAccessExpression(destination)) {
            publicationReferences.add(destination.expression)
            publicationReferences.add(destination.argumentExpression)
          }
          for (const call of readers) calls.add(call)
        }
        if (!publicationReferences.size) return null
        const ownSymbol = checker.getSymbolAtLocation(owner.name!)
        for (const reference of references) {
          if (reference === owner.name || isTypePositionReference(reference) || publicationReferences.has(reference)) continue
          const parent = reference.parent
          const member =
            ts.isPropertyAccessExpression(parent) && (parent.expression === reference || parent.name === reference) ? parent : reference
          const callee = outermostErasureOf(member)
          const call = callee.parent
          if (!ts.isCallExpression(call) || call.expression !== callee || ts.isCallChain(call)) return null
          if (
            !calls.has(call) &&
            (!ts.isIdentifier(reference) || member !== reference || checker.getSymbolAtLocation(reference) !== ownSymbol)
          )
            return null
          calls.add(call)
        }
        return [...calls].every((call) => !call.arguments.some(ts.isSpreadElement)) ? [...calls] : null
      },
      (calls) => calls !== null
    ) ?? null
  )
}

/** Evaluated arguments of a function published through a closed CommonJS slot. */
export const commonJsDirectArgumentsOf = (
  checker: ts.TypeChecker,
  flow: ValueFlowIndex,
  parameter: ts.ParameterDeclaration
): readonly ts.Expression[] | null => {
  const owner = parameter.parent
  if (
    parameter.initializer ||
    parameter.dotDotDotToken ||
    flow.writesToDeclaration(parameter).some((write) => write.slot === 'whole' && write.edge !== 'call-argument')
  )
    return null
  const index = runtimeParametersOf(owner).indexOf(parameter)
  if (index < 0) return null
  const calls = commonJsDirectCallSitesOf(checker, flow, owner)
  if (!calls?.length) return null
  const actuals: ts.Expression[] = []
  for (const call of calls) {
    const actual = call.arguments[index]
    if (!actual || call.arguments.some(ts.isSpreadElement)) return null
    actuals.push(actual)
  }
  return actuals
}

/** A private direct frame and the reaching values of its lexical argument cells. */
export const privateDirectArgumentSourcesOf = (
  checker: ts.TypeChecker,
  flow: ValueFlowIndex,
  parameter: ts.ParameterDeclaration,
  at?: ts.Identifier,
  omitted: 'refuse' | 'ignore-undefined' = 'refuse'
): readonly ts.Expression[] | null => {
  // Only an allocation-origin consumer may discard ordinary omitted slots.
  // The direct frame proof already excluded default initializers and spread.
  const actuals = privateDirectArgumentsOf(checker, flow, parameter, at, omitted)
  if (actuals === null) return null
  const origins: ts.Expression[] = []
  for (const argument of actuals) {
    const actual = unwrapErasedExpression(argument)
    if (ts.isIdentifier(actual)) {
      const binding = flow.targetOf(actual)?.declaration
      if (binding && ts.isParameter(binding) && !mayExposeBinding(binding.parent)) {
        const stored = sequencedBindingValueOf(flow, actual, binding) ?? dominatingBindingValueOf(flow, actual, binding)
        if (stored !== null) {
          origins.push(stored)
          continue
        }
      }
      if (binding && ts.isVariableDeclaration(binding)) {
        const values = sourceBindingValuesOf(checker, flow, binding, undefined, actual)
        if (values === null) return null
        origins.push(...values)
        continue
      }
    }
    origins.push(actual)
  }
  return origins
}

/** A complete upper bound of plain record allocations at an exact private formal read. */
export const privateDirectOrdinaryRecordOriginsOf = (
  checker: ts.TypeChecker,
  flow: ValueFlowIndex,
  parameter: ts.ParameterDeclaration,
  at: ts.Identifier,
  guardedSources?: readonly ts.Expression[]
): readonly ts.ObjectLiteralExpression[] | null => {
  const sources = guardedSources ?? privateDirectArgumentSourcesOf(checker, flow, parameter, at)
  if (!sources?.length) return null
  const records = new Set<ts.ObjectLiteralExpression>()
  const pending = new Set(sources.map(unwrapErasedExpression))
  // Follow forwarded formals only where the direct entry inventory is closed
  // at that exact occurrence. The record's descriptors and uses are still
  // checked by the consumer after it receives these allocation sites.
  for (const source of pending) {
    if (pending.size > 64) return null
    if (ts.isIdentifier(source)) {
      const formal = flow.targetOf(source)?.declaration
      if (!formal || !ts.isParameter(formal)) return null
      const forwarded = privateDirectArgumentSourcesOf(checker, flow, formal, source)
      if (!forwarded?.length) return null
      for (const value of forwarded) pending.add(unwrapErasedExpression(value))
      continue
    }
    if (!ts.isObjectLiteralExpression(source)) return null
    for (const property of source.properties) {
      if (!ts.isPropertyAssignment(property) && !ts.isShorthandPropertyAssignment(property)) return null
      const name = property.name
      if ((!ts.isIdentifier(name) && !ts.isStringLiteralLike(name) && !ts.isNumericLiteral(name)) || name.text === '__proto__') return null
    }
    records.add(source)
  }
  return records.size > 0 ? [...records] : null
}

/** A finite string-key domain from a private formal's actual source values.
 * The checker type can come from an assertion; it is no key evidence here. */
export const privateDirectStringPropertyKeysOf = (
  checker: ts.TypeChecker,
  flow: ValueFlowIndex,
  expression: ts.Expression
): readonly string[] | null => {
  const key = unwrapErasedExpression(expression)
  if (!ts.isIdentifier(key)) return null
  const parameter = flow.targetOf(key)?.declaration
  if (!parameter || !ts.isParameter(parameter)) return null
  const sources = privateDirectArgumentSourcesOf(checker, flow, parameter, key)
  if (!sources?.length) return null
  const names = new Set<string>()
  const collect = (source: ts.Expression): boolean => {
    const value = unwrapErasedExpression(source)
    if (ts.isStringLiteralLike(value)) {
      names.add(value.text)
      return true
    }
    return ts.isConditionalExpression(value) && collect(value.whenTrue) && collect(value.whenFalse)
  }
  return sources.every(collect) ? [...names] : null
}

/** An over-approximation of ToPropertyKey's string results; unknown never excludes a name. */
export type PropertyKeyDomain =
  | { readonly kind: 'unknown' }
  | { readonly kind: 'literal'; readonly value: string; readonly coerced?: true }
  | { readonly kind: 'number' }
  | { readonly kind: 'union'; readonly members: readonly PropertyKeyDomain[] }
  | { readonly kind: 'concat'; readonly left: PropertyKeyDomain; readonly right: PropertyKeyDomain }

const unknown: PropertyKeyDomain = { kind: 'unknown' }
const numeric: PropertyKeyDomain = { kind: 'number' }
const literal = (value: string): PropertyKeyDomain => ({ kind: 'literal', value })
const concat = (left: PropertyKeyDomain, right: PropertyKeyDomain): PropertyKeyDomain => ({ kind: 'concat', left, right })
/** String concatenation forces ToString on its left operand. */
export const appendPropertyKeySuffix = (domain: PropertyKeyDomain, suffix: string): PropertyKeyDomain =>
  suffix === '' ? domain : concat(domain, literal(suffix))
const isNumberType = (type: ts.Type): boolean =>
  (type.flags & ts.TypeFlags.NumberLike) !== 0 && (type.flags & ~ts.TypeFlags.NumberLike) === 0
const isStringDomain = (domain: PropertyKeyDomain): boolean =>
  (domain.kind === 'literal' && !domain.coerced) ||
  domain.kind === 'concat' ||
  (domain.kind === 'union' && domain.members.every(isStringDomain))

/**
 * `reachable` for a caller that counts every write. A module-level function on
 * purpose: an inline `() => true` shares its context with every other closure
 * of the function that writes it, and key domains are remembered with the flow
 * index -- one such arrow kept half a gigabyte of a proof's authority alive.
 */
export const everyWriteReachable = (): boolean => true

export const createPropertyKeyDomains = (
  checker: ts.TypeChecker,
  flow: ValueFlowIndex,
  reachable: (node: ts.Node) => boolean,
  parameterTypeAt: (parameter: ts.Expression) => ts.Type = (parameter) => checker.getTypeAtLocation(parameter)
): {
  readonly of: (expression: ts.Expression) => PropertyKeyDomain
  readonly mayName: (domain: PropertyKeyDomain, name: string) => boolean
} => {
  const domains = new Map<ts.Expression, PropertyKeyDomain>()
  // One domain per type, not per asking expression: a parameter typed as a
  // union of hundreds of literal keys was rebuilt literal by literal for every
  // reference to it, and the copies were what this table held.
  const typeDomains = new Map<ts.Type, PropertyKeyDomain>()
  const typeDomain = (type: ts.Type): PropertyKeyDomain => {
    const known = typeDomains.get(type)
    if (known) return known
    const domain: PropertyKeyDomain = type.isUnion()
      ? { kind: 'union', members: type.types.map(typeDomain) }
      : type.isStringLiteral()
        ? literal(type.value)
        : isNumberType(type)
          ? numeric
          : unknown
    typeDomains.set(type, domain)
    return domain
  }
  // Every reference to a variable answers the union of its writes, so it is
  // built once per declaration. Entered as `unknown` first for the same reason
  // `domainOf` does: a write that reads the variable itself is a cycle.
  const variables = new Map<ts.VariableDeclaration, PropertyKeyDomain>()
  const variableDomain = (declaration: ts.VariableDeclaration): PropertyKeyDomain => {
    const known = variables.get(declaration)
    if (known) return known
    variables.set(declaration, unknown)
    const writes = flow.writesToDeclaration(declaration).filter((write) => reachable(write.site) && write.slot === 'whole')
    const domain: PropertyKeyDomain =
      writes.length > 0
        ? { kind: 'union', members: writes.map((write) => (write.value === null ? unknown : domainOf(write.value))) }
        : unknown
    variables.set(declaration, domain)
    return domain
  }
  const parameters = new Map<ts.ParameterDeclaration, PropertyKeyDomain>()
  const parameterDomain = (parameter: ts.ParameterDeclaration): PropertyKeyDomain => {
    const known = parameters.get(parameter)
    if (known !== undefined) return known
    parameters.set(parameter, unknown)
    const actuals = privateDirectArgumentsOf(checker, flow, parameter)
    if (actuals === null) return unknown
    const domain: PropertyKeyDomain = { kind: 'union', members: actuals.map(domainOf) }
    parameters.set(parameter, domain)
    return domain
  }
  const reachingParameterDomain = (parameter: ts.ParameterDeclaration, read: ts.Identifier): PropertyKeyDomain => {
    const all = parameterDomain(parameter)
    if (all.kind !== 'unknown') return all
    const actuals = privateDirectArgumentsOf(checker, flow, parameter, read)
    return actuals === null ? unknown : { kind: 'union', members: actuals.map(domainOf) }
  }
  const reachingStore = (read: ts.Identifier, declaration: ts.VariableDeclaration | ts.ParameterDeclaration): ts.Expression | null => {
    const file = read.getSourceFile()
    if (!dynamicKeyScopes.has(file)) dynamicKeyScopes.set(file, usesDynamicKeyScope(file))
    if (dynamicKeyScopes.get(file)) return null
    return sequencedBindingValueOf(flow, read, declaration) ?? dominatingBindingValueOf(flow, read, declaration)
  }
  const numericLoops = new WeakMap<ts.ForStatement, boolean>()
  const numericLoopRead = (reference: ts.Identifier, declaration: ts.VariableDeclaration): boolean => {
    const owner = ts.findAncestor(reference, ts.isFunctionLike)
    if (!owner || ts.findAncestor(declaration, ts.isFunctionLike) !== owner || !isStrictContext(owner, flow.buildIsStrict)) return false
    const loop = ts.findAncestor(reference, (node) => (node === owner ? 'quit' : ts.isForStatement(node)))
    if (!loop || !ts.isForStatement(loop) || !loop.initializer || ts.isVariableDeclarationList(loop.initializer)) return false
    const initializer = loop.initializer
    let reset = unwrapErasedExpression(initializer)
    // The final operation of a comma initializer dominates the condition,
    // body and incrementor even when earlier operations assign other cells.
    while (ts.isBinaryExpression(reset) && reset.operatorToken.kind === ts.SyntaxKind.CommaToken)
      reset = unwrapErasedExpression(reset.right)
    if (
      !ts.isBinaryExpression(reset) ||
      reset.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
      flow.targetOf(reset.left)?.declaration !== declaration ||
      !ts.isNumericLiteral(unwrapErasedExpression(reset.right)) ||
      reference.pos < initializer.end
    )
      return false
    const known = numericLoops.get(loop)
    if (known !== undefined) return known
    const file = reference.getSourceFile()
    if (!dynamicKeyScopes.has(file)) dynamicKeyScopes.set(file, usesDynamicKeyScope(file))
    if (dynamicKeyScopes.get(file)) return false
    const preservesNumber = flow.writesToDeclaration(declaration).every((write) => {
      if (write.slot !== 'whole') return true
      const site = write.site
      if (ts.findAncestor(site, ts.isFunctionLike) !== owner) return false
      if (site.pos < initializer.end || site.end > loop.end) return true
      if (ts.isPrefixUnaryExpression(site) || ts.isPostfixUnaryExpression(site))
        return site.operator === ts.SyntaxKind.PlusPlusToken || site.operator === ts.SyntaxKind.MinusMinusToken
      return (
        ts.isBinaryExpression(site) &&
        ts.isIdentifier(unwrapErasedExpression(site.left)) &&
        flow.targetOf(site.left)?.declaration === declaration &&
        ts.isNumericLiteral(unwrapErasedExpression(site.right)) &&
        (site.operatorToken.kind === ts.SyntaxKind.EqualsToken ||
          site.operatorToken.kind === ts.SyntaxKind.PlusEqualsToken ||
          site.operatorToken.kind === ts.SyntaxKind.MinusEqualsToken)
      )
    })
    numericLoops.set(loop, preservesNumber)
    return preservesNumber
  }
  const domainOf = (expression: ts.Expression): PropertyKeyDomain => {
    const current = unwrapErasedExpression(expression)
    const known = domains.get(current)
    if (known) return known
    // Cyclic aliases provide no restriction. This placeholder also bounds
    // recursive initializers without mistaking an empty cycle for evidence.
    domains.set(current, unknown)
    let result: PropertyKeyDomain = unknown
    if (ts.isStringLiteralLike(current)) result = literal(current.text)
    else if (ts.isNumericLiteral(current)) result = numeric
    // These primitives have exact property keys, but they do not themselves
    // select string concatenation for a surrounding binary plus.
    else if (current.kind === ts.SyntaxKind.NullKeyword) result = { kind: 'literal', value: 'null', coerced: true }
    else if (current.kind === ts.SyntaxKind.TrueKeyword) result = { kind: 'literal', value: 'true', coerced: true }
    else if (current.kind === ts.SyntaxKind.FalseKeyword) result = { kind: 'literal', value: 'false', coerced: true }
    else if (ts.isVoidExpression(current)) result = { kind: 'literal', value: 'undefined', coerced: true }
    // A key the checker types as a number is carried as one, whatever spelled
    // it: a paging buffer's `page.buffer[o] = b`, with `o` from `i & mask` and
    // `o += this.pageOffset`, stores through a numeric key and so can never
    // name `pageOffset` -- none of the syntax below states that.
    else if (isNumberType(checker.getTypeAtLocation(current))) result = numeric
    else if (ts.isTemplateExpression(current)) {
      result = literal(current.head.text)
      for (const span of current.templateSpans) result = concat(concat(result, domainOf(span.expression)), literal(span.literal.text))
    } else if (ts.isConditionalExpression(current)) {
      result = { kind: 'union', members: [domainOf(current.whenTrue), domainOf(current.whenFalse)] }
    } else if (ts.isBinaryExpression(current) && current.operatorToken.kind === ts.SyntaxKind.PlusToken) {
      const left = domainOf(current.left)
      const right = domainOf(current.right)
      // A string assertion does not change numeric addition into concatenation.
      if (isStringDomain(left) || isStringDomain(right)) result = concat(left, right)
      else if (left.kind === 'number' && right.kind === 'number') result = numeric
    } else {
      const declaration = ts.isIdentifier(current) ? flow.targetOf(current)?.declaration : null
      if (ts.isIdentifier(current) && declaration && (ts.isVariableDeclaration(declaration) || ts.isParameter(declaration))) {
        const stored = reachingStore(current, declaration)
        if (stored) result = domainOf(stored)
        else if (ts.isVariableDeclaration(declaration))
          result = numericLoopRead(current, declaration) ? numeric : variableDomain(declaration)
        else {
          const typed = typeDomain(parameterTypeAt(current))
          result = typed.kind === 'unknown' ? reachingParameterDomain(declaration, current) : typed
        }
      }
    }
    domains.set(current, result)
    return result
  }
  // Nothing is remembered across questions. A consumer asks every keyed write
  // against every member name, and its own answers are memoized per name; a
  // table here kept one entry per (write, name) -- and, for a concatenation,
  // every prefix and suffix of every name it split -- for as long as the flow
  // index lived, half a gigabyte on a large program. `domainMayName` remembers
  // a concatenation's parts for one question only.
  const mayName = domainMayName
  return { of: domainOf, mayName }
}

/** One query's answer. The parts are remembered for this query alone: nested concatenations split the same slices repeatedly. */
const domainMayName = (domain: PropertyKeyDomain, name: string): boolean => {
  if (!name.startsWith(propertyKeyDomainPrefix(domain))) return false
  const parts = new Map<PropertyKeyDomain, Map<string, boolean>>()
  const matches = (part: PropertyKeyDomain, text: string): boolean => {
    switch (part.kind) {
      case 'unknown':
        return true
      case 'literal':
        return part.value === text
      case 'number':
        return String(Number(text)) === text
      case 'union':
        return part.members.some((member) => matches(member, text))
      case 'concat': {
        let texts = parts.get(part)
        if (texts === undefined) parts.set(part, (texts = new Map()))
        const known = texts.get(text)
        if (known !== undefined) return known
        let result = false
        for (let split = 0; split <= text.length && !result; split++)
          result = matches(part.left, text.slice(0, split)) && matches(part.right, text.slice(split))
        texts.set(text, result)
        return result
      }
    }
  }
  return matches(domain, name)
}

/** A prefix shared by every string in the domain. An empty answer carries no restriction. */
export const propertyKeyDomainPrefix = (domain: PropertyKeyDomain): string => {
  switch (domain.kind) {
    case 'literal':
      return domain.value
    case 'concat':
      return domain.left.kind === 'literal'
        ? domain.left.value + propertyKeyDomainPrefix(domain.right)
        : propertyKeyDomainPrefix(domain.left)
    case 'union': {
      const [first, ...rest] = domain.members
      let prefix = first ? propertyKeyDomainPrefix(first) : ''
      for (const member of rest) {
        if (prefix.length === 0) break
        const other = propertyKeyDomainPrefix(member)
        let shared = 0
        while (shared < prefix.length && shared < other.length && prefix[shared] === other[shared]) shared++
        prefix = prefix.slice(0, shared)
      }
      return prefix
    }
    default:
      return ''
  }
}

const domainEdgeLiteral = (domain: PropertyKeyDomain, side: 'left' | 'right'): string | null =>
  domain.kind === 'literal' ? domain.value : domain.kind === 'concat' ? domainEdgeLiteral(domain[side], side) : null

/**
 * Every character a canonical numeric string can contain: the decimal and
 * exponent forms (`-1.5e+21`), `Infinity`, `-Infinity` and `NaN`. A spelled
 * fragment holding any other character cannot be a substring of one, wherever
 * it sits in the concatenation.
 */
const CANONICAL_NUMERIC_ALPHABET = /^[-+.\deINafinty]*$/

/** Whether a property key in this domain can begin with a given prefix. */
export const propertyKeyDomainMayStartWith = (domain: PropertyKeyDomain, prefix: string): boolean => {
  switch (domain.kind) {
    case 'literal':
      return domain.value.startsWith(prefix)
    case 'number':
      return prefix.length === 0 || (/^[-\dIN]/.test(prefix) && CANONICAL_NUMERIC_ALPHABET.test(prefix))
    case 'union':
      return domain.members.some((member) => propertyKeyDomainMayStartWith(member, prefix))
    case 'concat': {
      const shared = propertyKeyDomainPrefix(domain)
      return shared.startsWith(prefix) || prefix.startsWith(shared)
    }
    default:
      return true
  }
}
const domainLiteralPieces = (domain: PropertyKeyDomain): string[] =>
  domain.kind === 'literal'
    ? [domain.value]
    : domain.kind === 'concat'
      ? [...domainLiteralPieces(domain.left), ...domainLiteralPieces(domain.right)]
      : []

/**
 * Whether ANY canonical numeric string lies in `domain` -- `mayName` asked of
 * every such name at once. Each starts with `-`, a digit, `I` (Infinity) or `N`
 * (NaN) and ends with a digit, `y` or `N`, and every spelled piece between
 * must be a substring of such a name; an unknown domain may name anything.
 *
 * The interior rule is what a cache keyed `index + '_' + indexArray` -- two
 * numbers around an underscore -- needs. The edges are unspelled, so the edge
 * rule alone kept this write as a possible numeric key on the host object it
 * was written to, refused that object's numeric-absence proof, and left an
 * unrelated `ctx[ p ]` constant lookup on the same object -- and every value
 * downstream of it -- dynamic.
 */
export const domainMayNameNumeric = (domain: PropertyKeyDomain): boolean => {
  switch (domain.kind) {
    case 'literal':
      return isCanonicalNumericKey(domain.value)
    case 'union':
      return domain.members.some(domainMayNameNumeric)
    case 'concat': {
      const lead = domainEdgeLiteral(domain, 'left')
      const trail = domainEdgeLiteral(domain, 'right')
      if (lead && !/^[-\dIN]/.test(lead)) return false
      if (trail && !/[\dyN]$/.test(trail)) return false
      return domainLiteralPieces(domain).every((piece) => CANONICAL_NUMERIC_ALPHABET.test(piece))
    }
    default:
      return true
  }
}
