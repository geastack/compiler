import ts from '#typescript'
import type { ValueFlowIndex } from './model.js'
import { sourceValueSessionOf } from './source-value-session.js'
import { sourceInvocationFrameLayoutOf } from './source-invocation-frame-layout.js'
import { isStrictContext } from '../producers/shared.js'
import { collectionForEachParameterValuesOf } from './collection-value-continuation.js'
import { deferredIntrinsicProtocolLedgerOf, type IntrinsicProtocolRequirement } from '../deferred-intrinsic-protocols.js'
import { isModuleExportedDeclaration, isTypePositionReference, runtimeParametersOf } from './targets.js'
import { sourceCallableObjectOf } from './source-callable-own-data.js'
import { sourceCommonJsScopeIsClosed } from './source-commonjs-exports.js'
import { dominatingBindingValueOf, sequencedBindingOverwriteBefore } from './value-provenance.js'
import { privateDirectArgumentsOf, privateDirectCallSitesOf } from '../property-key-domain.js'
import { outermostErasureOf, unwrapErasedExpression } from '../producers/erasure.js'
import { isVacuousOrigin } from './seeded-origins.js'

const closedDirectCallersOf = (
  checker: ts.TypeChecker,
  flow: ValueFlowIndex,
  scope: ts.SignatureDeclaration
): readonly ts.CallExpression[] | null => {
  if (!ts.isFunctionDeclaration(scope) || !scope.name || !scope.body) return null
  const file = scope.getSourceFile()
  if (
    (!ts.findAncestor(scope.parent, ts.isFunctionLike) && !ts.isExternalModule(file) && !sourceCommonJsScopeIsClosed(flow, file)) ||
    isModuleExportedDeclaration(checker, scope, null) ||
    !isStrictContext(scope, flow.buildIsStrict)
  )
    return null
  let dynamic = evalByFile.get(file)
  if (dynamic === undefined) {
    dynamic = mentionsEval(file) === true
    evalByFile.set(file, dynamic)
  }
  if (dynamic) return null
  const calls: ts.CallExpression[] = []
  for (const reference of flow.referencesToDeclaration(scope)) {
    if (reference === scope.name || isTypePositionReference(reference)) continue
    const call = reference.parent
    if (
      !ts.isCallExpression(call) ||
      ts.isCallChain(call) ||
      call.expression !== reference ||
      call.arguments.some(ts.isSpreadElement) ||
      sourceCallableObjectOf(checker, flow, reference) !== scope
    )
      return null
    calls.push(call)
  }
  return calls.length !== 0 ? calls : null
}

/** Every direct actual can be a receiver origin even if its call never runs.
 * This bound does not require the other parameters or the caller's effects. */
export const directParameterArgumentUpperBoundOf = (
  checker: ts.TypeChecker,
  flow: ValueFlowIndex,
  parameter: ts.ParameterDeclaration
): readonly ts.Expression[] | null => {
  const owner = parameter.parent
  if (
    !ts.isFunctionDeclaration(owner) ||
    !ts.isIdentifier(parameter.name) ||
    parameter.initializer ||
    parameter.dotDotDotToken ||
    flow.writesToDeclaration(parameter).some((write) => write.slot === 'whole' && write.edge !== 'call-argument')
  )
    return null
  const position = runtimeParametersOf(owner).indexOf(parameter)
  const callers = position >= 0 ? closedDirectCallersOf(checker, flow, owner) : null
  if (callers === null) return null
  const values = callers.map((call) => call.arguments[position])
  return values.every((actual): actual is ts.Expression => actual !== undefined) ? values : null
}

const scopeOf = (node: ts.Node): ts.SignatureDeclaration | ts.SourceFile | null => {
  for (let current = node.parent; current; current = current.parent) {
    if (ts.isClassLike(current)) return null
    if (ts.isFunctionLike(current)) return current as ts.SignatureDeclaration
    if (ts.isSourceFile(current)) return current
  }
  return null
}

// Find explicit switch arms that cannot fall through to the default arm
// containing this use. A default arm can also be entered by fallthrough.
const excludedDefaultCases = (use: ts.Node, owner: ts.SignatureDeclaration) => {
  if (scopeOf(use) !== owner) return null
  for (let node = use.parent; node && node !== owner; node = node.parent) {
    if (!ts.isDefaultClause(node) || scopeOf(node) !== owner) continue
    const statement = node.parent.parent
    if (!ts.isIdentifier(statement.expression)) continue
    const excluded = new Set<string>()
    const seen = new Set<string>()
    let terminates = true
    for (const clause of [...node.parent.clauses].reverse()) {
      if (clause === node) {
        terminates = false
        continue
      }
      if (!ts.isCaseClause(clause) || !ts.isStringLiteralLike(clause.expression)) return null
      if (seen.has(clause.expression.text)) return null
      seen.add(clause.expression.text)
      const last = clause.statements.at(-1)
      terminates = terminates || (!!last && (ts.isReturnStatement(last) || ts.isThrowStatement(last) || ts.isBreakStatement(last)))
      if (terminates) excluded.add(clause.expression.text)
    }
    return { discriminant: statement.expression, excluded }
  }
  return null
}

const mentionsEval = (node: ts.Node): boolean | undefined =>
  (ts.isIdentifier(node) && node.text === 'eval') || ts.forEachChild(node, mentionsEval)

const evalByFile = new WeakMap<ts.SourceFile, boolean>()

/** A private conditional function value can only be called through its
 * binding. Each direct call supplies a possible argument even when another
 * arm might be selected. This requires no solution of the other arm. */
const conditionalBindingArgumentsOf = (
  checker: ts.TypeChecker,
  flow: ValueFlowIndex,
  parameter: ts.ParameterDeclaration
): readonly ts.Expression[] | null => {
  const owner = parameter.parent
  if (!ts.isFunctionExpression(owner) || owner.name || !isStrictContext(owner, flow.buildIsStrict)) return null
  const conditional = owner.parent
  if (!ts.isConditionalExpression(conditional) || (conditional.whenTrue !== owner && conditional.whenFalse !== owner)) return null
  const binding = conditional.parent
  if (!ts.isVariableDeclaration(binding) || binding.initializer !== conditional || !ts.isIdentifier(binding.name)) return null
  const file = binding.getSourceFile()
  if (
    (!ts.isExternalModule(file) && !ts.findAncestor(binding, ts.isFunctionLike)) ||
    isModuleExportedDeclaration(checker, binding, null) ||
    flow.writesToDeclaration(binding).some((write) => write.slot === 'whole' && write.edge !== 'declaration-initializer') ||
    flow.writesToDeclaration(parameter).some((write) => write.slot === 'whole' && write.edge !== 'call-argument')
  )
    return null
  let hasEval = evalByFile.get(file)
  if (hasEval === undefined) {
    hasEval = mentionsEval(file) === true
    evalByFile.set(file, hasEval)
  }
  if (hasEval) return null
  const parameters = runtimeParametersOf(owner)
  if (parameters.some((one) => one.initializer || one.dotDotDotToken || !ts.isIdentifier(one.name))) return null
  const index = parameters.indexOf(parameter)
  if (index < 0) return null
  const inputs = new Set<ts.Expression>()
  for (const reference of flow.referencesToDeclaration(binding)) {
    if (reference === binding.name) continue
    const call = reference.parent
    if (!ts.isCallExpression(call) || call.expression !== reference || call.arguments.some(ts.isSpreadElement) || !call.arguments[index])
      return null
    inputs.add(call.arguments[index]!)
  }
  return inputs.size > 0 ? [...inputs] : null
}

const dynamicLookupByFile = new WeakMap<ts.SourceFile, boolean>()
const hasDynamicLookup = (file: ts.SourceFile): boolean => {
  const known = dynamicLookupByFile.get(file)
  if (known !== undefined) return known
  const dynamic = (node: ts.Node): boolean | undefined =>
    ts.isWithStatement(node) || (ts.isIdentifier(node) && node.text === 'eval') || ts.forEachChild(node, dynamic)
  const result = dynamic(file) === true
  dynamicLookupByFile.set(file, result)
  return result
}
const observesArguments = (node: ts.Node): boolean | undefined =>
  (ts.isIdentifier(node) && node.text === 'arguments') || ts.forEachChild(node, observesArguments)

/** Destinations that can receive an object at this exact callback argument. */
export const pairedCallbackArgumentTargetsOf = (
  checker: ts.TypeChecker,
  flow: ValueFlowIndex,
  invocation: ts.CallExpression,
  source: ts.Expression
): readonly ts.ParameterDeclaration[] | null => {
  const reference = unwrapErasedExpression(source)
  const callee = unwrapErasedExpression(invocation.expression)
  if (
    ts.isCallChain(invocation) ||
    invocation.arguments.some(ts.isSpreadElement) ||
    !ts.isIdentifier(reference) ||
    !ts.isIdentifier(callee)
  )
    return null
  const payload = flow.targetOf(reference)?.declaration
  const callback = flow.targetOf(callee)?.declaration
  if (!payload || !callback || !ts.isParameter(payload) || !ts.isParameter(callback) || payload.parent !== callback.parent) return null
  const wrapper = payload.parent
  if (
    !ts.isFunctionDeclaration(wrapper) ||
    !wrapper.body ||
    scopeOf(invocation) !== wrapper ||
    wrapper.asteriskToken ||
    wrapper.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.AsyncKeyword) ||
    observesArguments(wrapper)
  )
    return null
  const formals = runtimeParametersOf(wrapper)
  if (formals.some((formal) => !ts.isIdentifier(formal.name) || formal.initializer || formal.dotDotDotToken)) return null
  const position = invocation.arguments.indexOf(source)
  const payloadIndex = formals.indexOf(payload)
  const callbackIndex = formals.indexOf(callback)
  if (position < 0 || payloadIndex < 0 || callbackIndex < 0) return null
  if (
    !privateDirectArgumentsOf(checker, flow, payload, reference, 'ignore-undefined') ||
    !privateDirectArgumentsOf(checker, flow, callback, callee, 'ignore-undefined')
  )
    return null
  const entries = privateDirectCallSitesOf(checker, flow, wrapper)
  if (!entries?.length) return null
  const targets = new Set<ts.ParameterDeclaration>()
  for (const entry of entries) {
    if (sourceCallableObjectOf(checker, flow, entry.expression) !== wrapper) return null
    const actualPayload = entry.arguments[payloadIndex]
    if (!actualPayload || isVacuousOrigin(flow, unwrapErasedExpression(actualPayload))) continue
    const actualCallback = entry.arguments[callbackIndex]
    const target = actualCallback && sourceCallableObjectOf(checker, flow, actualCallback)
    if (
      !target ||
      !target.body ||
      (!ts.isFunctionDeclaration(target) && !ts.isFunctionExpression(target) && !ts.isArrowFunction(target)) ||
      !isStrictContext(target, flow.buildIsStrict) ||
      hasDynamicLookup(target.getSourceFile()) ||
      observesArguments(target) ||
      ('asteriskToken' in target && target.asteriskToken) ||
      target.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.AsyncKeyword)
    )
      return null
    const targetFormals = runtimeParametersOf(target)
    if (targetFormals.some((formal) => !ts.isIdentifier(formal.name) || formal.initializer || formal.dotDotDotToken)) return null
    const destination = targetFormals[position]
    if (destination) targets.add(destination)
  }
  return [...targets]
}

/** Possible inputs of a named callback, paired with the wrapper call supplying it. */
export const namedCallbackArgumentSourcesOf = (
  checker: ts.TypeChecker,
  flow: ValueFlowIndex,
  parameter: ts.ParameterDeclaration
): readonly ts.Expression[] | null => {
  const callback = parameter.parent
  if (
    !ts.isFunctionDeclaration(callback) ||
    !callback.name ||
    !callback.body ||
    isModuleExportedDeclaration(checker, callback, null) ||
    !isStrictContext(callback, flow.buildIsStrict) ||
    (!ts.findAncestor(callback.parent, ts.isFunctionLike) &&
      !ts.isExternalModule(callback.getSourceFile()) &&
      !sourceCommonJsScopeIsClosed(flow, callback.getSourceFile())) ||
    hasDynamicLookup(callback.getSourceFile()) ||
    observesArguments(callback) ||
    callback.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.AsyncKeyword) ||
    callback.asteriskToken ||
    !ts.isIdentifier(parameter.name) ||
    parameter.initializer ||
    parameter.dotDotDotToken ||
    flow.writesToDeclaration(parameter).some((write) => write.slot === 'whole' && write.edge !== 'call-argument')
  )
    return null
  const index = runtimeParametersOf(callback).indexOf(parameter)
  if (index < 0) return null
  const inputs = new Set<ts.Expression>()
  let forwarded = false
  for (const reference of flow.referencesToDeclaration(callback)) {
    if (reference === callback.name || isTypePositionReference(reference)) continue
    const operand = outermostErasureOf(reference)
    if (!ts.isExpression(operand)) return null
    const call = operand.parent
    if (
      !ts.isCallExpression(call) ||
      ts.isCallChain(call) ||
      call.arguments.some(ts.isSpreadElement) ||
      sourceCallableObjectOf(checker, flow, reference) !== callback
    )
      return null
    if (call.expression === operand) {
      const input = call.arguments[index]
      if (!input) return null
      inputs.add(input)
      continue
    }
    const wrapper = sourceCallableObjectOf(checker, flow, call.expression)
    if (
      !wrapper ||
      !ts.isFunctionDeclaration(wrapper) ||
      !wrapper.body ||
      observesArguments(wrapper) ||
      wrapper.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.AsyncKeyword) ||
      wrapper.asteriskToken
    )
      return null
    const formals = runtimeParametersOf(wrapper)
    if (formals.some((formal) => !ts.isIdentifier(formal.name) || formal.initializer || formal.dotDotDotToken)) return null
    const position = call.arguments.findIndex((argument) => argument === operand)
    const formal = formals[position]
    if (!formal) return null
    const callbackArgument = call.arguments[position]!
    for (const use of flow.referencesToDeclaration(formal)) {
      if (use === formal.name || isTypePositionReference(use)) continue
      if (!ts.isIdentifier(use) || scopeOf(use) !== wrapper) return null
      const invoked = use.parent
      if (ts.isBinaryExpression(invoked) && invoked.left === use && invoked.operatorToken.kind === ts.SyntaxKind.EqualsToken) continue
      if (sequencedBindingOverwriteBefore(flow, use, formal) || dominatingBindingValueOf(flow, use, formal)) continue
      if (
        !ts.isCallExpression(invoked) ||
        ts.isCallChain(invoked) ||
        invoked.expression !== use ||
        invoked.arguments.some(ts.isSpreadElement) ||
        !privateDirectArgumentsOf(checker, flow, formal, use, 'ignore-undefined')?.includes(callbackArgument)
      )
        return null
      const input = invoked.arguments[index]
      if (!input) return null
      const value = unwrapErasedExpression(input)
      const incoming = ts.isIdentifier(value) ? flow.targetOf(value)?.declaration : null
      if (incoming && ts.isParameter(incoming) && incoming.parent === wrapper && ts.isIdentifier(value)) {
        const actual = call.arguments[formals.indexOf(incoming)]
        if (!actual || !privateDirectArgumentsOf(checker, flow, incoming, value, 'ignore-undefined')?.includes(actual)) return null
        inputs.add(actual)
      } else {
        // This projection transfers original positional inputs. Sources with
        // an independent value in the wrapper need its ordinary frame proof.
        return null
      }
      forwarded = true
    }
  }
  return forwarded ? [...inputs] : null
}

/** Follow a private inline callback through direct argument forwarding.
 * Recursive calls can reuse the same formal without making the callback's
 * callers depend on the values that the callback receives. */
const forwardedCallbackArgumentsOf = (
  checker: ts.TypeChecker,
  flow: ValueFlowIndex,
  parameter: ts.ParameterDeclaration
): readonly ts.Expression[] | null => {
  const callback = parameter.parent
  if ((!ts.isFunctionExpression(callback) && !ts.isArrowFunction(callback)) || callback.name || !callback.body) return null
  const file = callback.getSourceFile()
  const call = callback.parent
  if (!ts.isCallExpression(call) || !call.arguments.includes(callback)) return null
  const parameters = runtimeParametersOf(callback)
  const index = parameters.indexOf(parameter)
  if (
    index < 0 ||
    parameter.initializer ||
    parameter.dotDotDotToken ||
    !ts.isIdentifier(parameter.name) ||
    !isStrictContext(callback, flow.buildIsStrict) ||
    flow.writesToDeclaration(parameter).some((write) => write.slot === 'whole' && write.edge !== 'call-argument')
  )
    return null
  const firstFormal = forwardedFormal(call, callback)
  if (!firstFormal || hasDynamicLookup(file)) return null
  const pending = new Set([firstFormal])
  const inputs = new Set<ts.Expression>()
  for (const formal of pending) {
    for (const reference of flow.referencesToDeclaration(formal)) {
      if (reference === formal.name) continue
      if (!ts.isIdentifier(reference)) return null
      const use = reference.parent
      if (ts.isBinaryExpression(use) && use.left === reference && use.operatorToken.kind === ts.SyntaxKind.EqualsToken) continue
      if (sequencedBindingOverwriteBefore(flow, reference, formal) || dominatingBindingValueOf(flow, reference, formal)) continue
      if (!ts.isCallExpression(use) || ts.isCallChain(use) || use.arguments.some(ts.isSpreadElement)) return null
      if (use.expression === reference) {
        const input = use.arguments[index]
        if (!input) return null
        inputs.add(input)
      } else {
        const next = forwardedFormal(use, reference)
        if (!next) return null
        pending.add(next)
      }
    }
  }
  return inputs.size ? [...inputs] : null

  function forwardedFormal(use: ts.CallExpression, value: ts.Expression): ts.ParameterDeclaration | null {
    if (ts.isCallChain(use) || use.arguments.some(ts.isSpreadElement) || !ts.isIdentifier(use.expression)) return null
    const body = sourceCallableObjectOf(checker, flow, use.expression)
    if (!body || !body.body || body.getSourceFile() !== file || !isStrictContext(body, flow.buildIsStrict)) return null
    if (body.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.AsyncKeyword) || ('asteriskToken' in body && body.asteriskToken))
      return null
    if (observesArguments(body)) return null
    const formals = runtimeParametersOf(body)
    if (formals.some((one) => one.initializer || one.dotDotDotToken || !ts.isIdentifier(one.name))) return null
    return formals[use.arguments.indexOf(value)] ?? null
  }
}

/** Project possible actual arguments from complete local frames.
 * An input disappears only when its enclosing route is proven unentered
 * or a literal selector excludes it from the queried arm.
 * @semanticCategory generic-primitive
 */
export const sourceExecutingParameterValuesOf = (
  checker: ts.TypeChecker,
  flow: ValueFlowIndex,
  parameter: ts.ParameterDeclaration,
  use?: ts.Node
): readonly ts.Expression[] | null => {
  const owner = parameter.parent
  if (!ts.isFunctionLike(owner)) return null
  if (use === undefined) {
    const direct = conditionalBindingArgumentsOf(checker, flow, parameter) ?? forwardedCallbackArgumentsOf(checker, flow, parameter)
    if (direct !== null) return direct
  }
  const ledger = deferredIntrinsicProtocolLedgerOf(flow)
  const collection = ledger?.guard(
    () =>
      collectionForEachParameterValuesOf(
        checker,
        flow,
        parameter,
        (plan) => plan.deferred && ledger.requirePrototypeKeys(plan.intrinsic, plan.prototypeKeys, plan.location)
      ),
    (values) => values !== null
  )
  if (collection) return collection
  const session = sourceValueSessionOf(checker, flow)
  let excludedDirect: Map<ts.CallExpression, readonly IntrinsicProtocolRequirement[]> | undefined
  if (
    ledger &&
    use &&
    ts.isExpression(use) &&
    ts.isFunctionDeclaration(owner) &&
    scopeOf(use) === owner &&
    runtimeParametersOf(owner).every((formal) => ts.isIdentifier(formal.name) && !formal.initializer && !formal.dotDotDotToken)
  ) {
    const direct = closedDirectCallersOf(checker, flow, owner)
    if (direct?.length) {
      for (const call of direct) {
        const proof = ledger.capture(
          () => session.literalPredicateExcludesUse(use, owner, call.arguments, 'lexical'),
          ledger.sealedQueryAcceptance()
        )
        if (proof.value) (excludedDirect ??= new Map()).set(call, proof.requirements)
      }
      if (direct.length === excludedDirect?.size && ledger.include([...excludedDirect.values()].flat())) return []
    }
  }
  const excludesDirectUse = (call: ts.CallExpression): boolean => {
    const requirements = excludedDirect?.get(call)
    return requirements !== undefined && ledger?.include(requirements) === true
  }
  const answers = new Map<ts.CallExpression, boolean | null>()
  const pending = new Set<ts.CallExpression>()
  const unentered = (site: ts.CallExpression): boolean | null => {
    const scope = scopeOf(site)
    if (scope === null) return null
    if (ts.isSourceFile(scope)) return false
    // Constructor entries belong to construction frames. The ordinary
    // caller query has no entries for this declaration, even when it runs.
    if (ts.isConstructorDeclaration(scope)) return null
    if (pending.has(site)) return null
    if (answers.has(site)) return answers.get(site)!
    pending.add(site)
    let answer: boolean | null = null
    try {
      const direct = closedDirectCallersOf(checker, flow, scope)
      const entries = direct ?? session.callerSitesOf(scope)
      if (entries === null) return null
      for (const call of entries) {
        if (!ts.isCallExpression(call)) return null
        if (direct === null) {
          const targets = session.invocationTargetsOf(call)
          if (targets?.length !== 1 || targets[0] !== scope) return null
        }
        if (
          !ts.isCallChain(call) &&
          ts.isIdentifier(call.expression) &&
          !call.arguments.some(ts.isSpreadElement) &&
          sourceCallableObjectOf(checker, flow, call.expression) === scope &&
          session.literalPredicateExcludesUse(site, scope, call.arguments)
        )
          continue
        const parent = unentered(call)
        if (parent === null) return null
        if (!parent) {
          answer = false
          return false
        }
      }
      answer = true
      return true
    } finally {
      pending.delete(site)
      answers.set(site, answer)
    }
  }
  const complete = session.parameterSourceExpressionsOf(parameter, use)
  if (complete === null) {
    // An unentered effect has no arguments at this use even when the
    // parameter's unapplied frame is opaque. Prove coverage from direct
    // callers without asking the missing payload fact to justify itself.
    const empty =
      use &&
      ts.isExpression(use) &&
      scopeOf(use) === owner &&
      ledger?.guard(() => {
        const direct = closedDirectCallersOf(checker, flow, owner as ts.SignatureDeclaration)
        return (
          direct !== null &&
          direct.every(
            (call) =>
              excludesDirectUse(call) ||
              session.literalPredicateExcludesUse(use, owner as ts.SignatureDeclaration, call.arguments) ||
              unentered(call)
          )
        )
      }, Boolean)
    return empty ? [] : null
  }
  const callers = session.callerSitesOf(owner as ts.SignatureDeclaration)
  if (callers === null) return null
  const defaultCase = use ? excludedDefaultCases(use, owner as ts.SignatureDeclaration) : null
  const guard = defaultCase && isStrictContext(owner, flow.buildIsStrict) && !mentionsEval(owner) ? defaultCase : null
  const guardSymbol = guard && checker.getSymbolAtLocation(guard.discriminant)
  const selector = guardSymbol && owner.parameters.find((one) => checker.getSymbolAtLocation(one.name) === guardSymbol)
  const selectorValues = selector ? session.parameterSourceExpressionsOf(selector, use) : null
  const values = new Set<ts.Expression>()
  for (const call of callers) {
    if (!ts.isCallExpression(call)) return null
    // The full inventory can carry the same call. Its direct literal guard
    // already excludes this use before any receiver or enclosing frame is opened.
    if (excludesDirectUse(call)) continue
    const targets = session.invocationTargetsOf(call)
    if (targets?.length !== 1 || targets[0] !== owner) return null
    answers.clear()
    const omitted = ledger
      ? ledger.guard(
          () => unentered(call),
          (answer) => answer === true
        )
      : unentered(call)
    // An open enclosing route keeps this complete local frame possible.
    if (omitted === true) continue
    const candidate = session.candidateOrdinaryOwnCallableOperandsOf(call)
    const admitted = session.ordinaryOwnCallableOperandsOf(call)
    if (candidate !== admitted) return null
    const frame = sourceInvocationFrameLayoutOf(
      flow,
      call,
      owner as ts.SignatureDeclaration,
      admitted ?? session.explicitThisOperandsOf(call) ?? undefined
    )
    if (frame?.arguments.kind !== 'positional') return null
    if (
      use &&
      ts.isExpression(use) &&
      !frame.operands.explicitThis &&
      session.literalPredicateExcludesUse(use, owner as ts.SignatureDeclaration, frame.operands.args)
    )
      continue
    const selected = selectorValues && frame.arguments.slots.find((one) => one.parameter === selector)
    if (
      selected?.kind === 'single' &&
      selected.actual &&
      selected.defaultValue === null &&
      ts.isStringLiteralLike(selected.actual) &&
      selectorValues?.includes(selected.actual) &&
      guard?.excluded.has(selected.actual.text)
    )
      continue
    const slot = frame.arguments.slots.find((one) => one.parameter === parameter)
    if (slot?.kind !== 'single' || slot.actual === null || slot.defaultValue !== null || !complete.includes(slot.actual)) return null
    values.add(slot.actual)
  }
  return [...values]
}
