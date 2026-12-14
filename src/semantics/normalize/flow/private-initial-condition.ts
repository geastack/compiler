import ts from '#typescript'
import { outermostErasureOf, unwrapErasedExpression } from '../producers/erasure.js'
import type { ValueFlowIndex } from './model.js'
import { sourceCommonJsScopeIsClosed } from './source-commonjs-exports.js'
import { isModuleExportedDeclaration } from './targets.js'
import { sourceBindingValuesOf } from './value-provenance.js'

type InitialValue = boolean | null | undefined
type Guard = { readonly selector: ts.Expression; readonly truth: boolean }
type Cell = { readonly values: readonly InitialValue[]; readonly exiting: readonly ts.Expression[] }

const literalValueOf = (
  expression: ts.Expression,
  knownLiteralTruth: (literal: ts.Expression) => boolean | null
): { readonly value: InitialValue } | null => {
  const position = unwrapErasedExpression(expression)
  if (ts.isPrefixUnaryExpression(position) && position.operator === ts.SyntaxKind.ExclamationToken) {
    let literal = unwrapErasedExpression(position.operand)
    while (ts.isPrefixUnaryExpression(literal) && literal.operator === ts.SyntaxKind.ExclamationToken)
      literal = unwrapErasedExpression(literal.operand)
    if (ts.isNumericLiteral(literal) || ts.isStringLiteralLike(literal) || literalValueOf(literal, knownLiteralTruth) !== null) {
      const truth = knownLiteralTruth(position)
      if (truth !== null) return { value: truth }
    }
    return null
  }
  switch (position.kind) {
    case ts.SyntaxKind.TrueKeyword:
      return { value: true }
    case ts.SyntaxKind.FalseKeyword:
      return { value: false }
    case ts.SyntaxKind.NullKeyword:
      return { value: null }
    default:
      return null
  }
}

export const sourceExecutionGuardsOf = (write: ts.Expression): readonly Guard[] => {
  const guards: Guard[] = []
  for (let child: ts.Node = write, parent = child.parent; parent && !ts.isFunctionLike(parent); child = parent, parent = parent.parent) {
    if (ts.isIfStatement(parent) && (child === parent.thenStatement || child === parent.elseStatement)) {
      guards.push({ selector: parent.expression, truth: child === parent.thenStatement })
    } else if (ts.isConditionalExpression(parent) && (child === parent.whenTrue || child === parent.whenFalse)) {
      guards.push({ selector: parent.condition, truth: child === parent.whenTrue })
    } else if (ts.isWhileStatement(parent) && child === parent.statement) {
      guards.push({ selector: parent.expression, truth: true })
    } else if (ts.isForStatement(parent) && parent.condition && (child === parent.statement || child === parent.incrementor)) {
      guards.push({ selector: parent.condition, truth: true })
    } else if (ts.isBinaryExpression(parent) && child === parent.right) {
      if (parent.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) guards.push({ selector: parent.left, truth: true })
      if (parent.operatorToken.kind === ts.SyntaxKind.BarBarToken) guards.push({ selector: parent.left, truth: false })
    } else if (ts.isBlock(parent) && ts.isStatement(child)) {
      // Reaching a later statement in this exact block means a preceding
      // early return did not run. Do not cross a callable activation.
      for (let i = parent.statements.indexOf(child) - 1; i >= 0; i--) {
        const predecessor = parent.statements[i]!
        if (!ts.isIfStatement(predecessor) || predecessor.elseStatement) continue
        const body = predecessor.thenStatement
        const exit = ts.isBlock(body) && body.statements.length === 1 ? body.statements[0]! : body
        if (ts.isReturnStatement(exit)) guards.push({ selector: predecessor.expression, truth: false })
      }
    }
  }
  return guards
}

/** Recognize the fallback arm of the exact `typeof Reflect` and `Reflect.construct` test.
 * Callers must also authenticate the global binding and stock member.
 * @semanticCategory generic-primitive
 */
export const stockReflectFallbackGuardOf = (checker: ts.TypeChecker, target: ts.Expression): ts.PropertyAccessExpression | null => {
  for (let child: ts.Node = target, node = child.parent; node && !ts.isFunctionLike(node); child = node, node = node.parent) {
    if (!ts.isIfStatement(node) || node.elseStatement !== child) continue
    const condition = unwrapErasedExpression(node.expression)
    if (!ts.isBinaryExpression(condition) || condition.operatorToken.kind !== ts.SyntaxKind.AmpersandAmpersandToken) continue
    const typeTest = unwrapErasedExpression(condition.left)
    const member = unwrapErasedExpression(condition.right)
    if (
      !ts.isBinaryExpression(typeTest) ||
      typeTest.operatorToken.kind !== ts.SyntaxKind.EqualsEqualsEqualsToken ||
      !ts.isPropertyAccessExpression(member) ||
      ts.isPropertyAccessChain(member) ||
      !ts.isIdentifier(member.expression) ||
      member.expression.text !== 'Reflect' ||
      member.name.text !== 'construct'
    )
      continue
    const left = unwrapErasedExpression(typeTest.left)
    const right = unwrapErasedExpression(typeTest.right)
    const probe = ts.isTypeOfExpression(left) ? left : right
    const name = probe === left ? right : left
    if (
      ts.isTypeOfExpression(probe) &&
      ts.isStringLiteralLike(name) &&
      name.text === 'object' &&
      ts.isIdentifier(probe.expression) &&
      checker.getSymbolAtLocation(probe.expression) === checker.getSymbolAtLocation(member.expression)
    )
      return member
  }
  return null
}

/** Prove a private set of primitive cells cannot exit their initial domain.
 * If any cell exited first, its own exact write would have had to run while
 * all cells were still inside their domains. A guard excludes such a write
 * only under those initial domains or an independently admitted source fact.
 * The ordinary value solver keeps its widened inventory for other consumers. */
export const privateInitialConditionTruthOf = (
  checker: ts.TypeChecker,
  flow: ValueFlowIndex,
  expression: ts.Expression,
  knownTruth: (selector: ts.Expression) => boolean | null,
  knownLiteralTruth: (literal: ts.Expression) => boolean | null,
  nonNullish: (value: ts.Expression) => boolean,
  exactCallerGuardsExclude: (owner: ts.FunctionDeclaration, excludes: (call: ts.CallExpression) => boolean) => boolean,
  guardHasNoNormalValue: (selector: ts.Expression) => boolean,
  guard: <T>(test: () => T, accepts: (result: T) => boolean) => T
): boolean | null => {
  const file = expression.getSourceFile()
  const selected = unwrapErasedExpression(expression)
  if (
    !ts.isIdentifier(selected) &&
    !(ts.isPrefixUnaryExpression(selected) && selected.operator === ts.SyntaxKind.ExclamationToken) &&
    !(
      ts.isBinaryExpression(selected) &&
      (selected.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken ||
        selected.operatorToken.kind === ts.SyntaxKind.BarBarToken ||
        selected.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken ||
        selected.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsEqualsToken)
    )
  )
    return null
  const cells = new Map<ts.VariableDeclaration, Cell>()
  const bindings = new Set<ts.VariableDeclaration>()
  const declarationOf = (reference: ts.Expression): ts.VariableDeclaration | null => {
    if (!ts.isIdentifier(reference)) return null
    const declaration = flow.targetOf(reference)?.declaration
    return declaration && ts.isVariableDeclaration(declaration) ? declaration : null
  }
  const readCell = (reference: ts.Expression, pending: Set<ts.VariableDeclaration>): readonly InitialValue[] | null => {
    const declaration = declarationOf(reference)
    if (!declaration) return null
    let cell = cells.get(declaration)
    if (!cell) {
      if (
        declaration.getSourceFile() !== file ||
        !ts.isVariableDeclarationList(declaration.parent) ||
        !ts.isVariableStatement(declaration.parent.parent) ||
        declaration.parent.parent.parent !== file ||
        !declaration.initializer ||
        isModuleExportedDeclaration(checker, declaration, null) ||
        (!ts.isExternalModule(file) && !sourceCommonJsScopeIsClosed(flow, file))
      )
        return null
      const initial = literalValueOf(declaration.initializer, knownLiteralTruth)
      if (initial === null) return null
      const values = sourceBindingValuesOf(checker, flow, declaration)
      if (!values?.includes(declaration.initializer) || values.length < 2 || values.length > 20) return null
      const exiting: ts.Expression[] = []
      for (const value of values) {
        if (value === declaration.initializer) continue
        const rhs = outermostErasureOf(value)
        const site = rhs.parent
        if (
          !ts.isBinaryExpression(site) ||
          site.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
          site.right !== rhs ||
          declarationOf(site.left) !== declaration
        )
          return null
        if (literalValueOf(value, knownLiteralTruth)?.value !== initial.value) exiting.push(value)
      }
      const initialDomain =
        (ts.getCombinedNodeFlags(declaration.parent) & ts.NodeFlags.BlockScoped) === 0 ? [initial.value, undefined] : [initial.value]
      cell = { values: initialDomain, exiting }
      cells.set(declaration, cell)
    }
    pending.add(declaration)
    return cell.values
  }
  const domainsOf = (value: ts.Expression, pending: Set<ts.VariableDeclaration>): readonly InitialValue[] | null => {
    const position = unwrapErasedExpression(value)
    const literal = literalValueOf(position, knownLiteralTruth)
    return literal ? [literal.value] : readCell(position, pending)
  }
  const invariantTruth = (selector: ts.Expression, pending: Set<ts.VariableDeclaration>): boolean | null => {
    const value = unwrapErasedExpression(selector)
    if (ts.isPrefixUnaryExpression(value) && value.operator === ts.SyntaxKind.ExclamationToken) {
      const inner = invariantTruth(value.operand, pending)
      return inner === null ? null : !inner
    }
    if (ts.isBinaryExpression(value)) {
      const op = value.operatorToken.kind
      if (op === ts.SyntaxKind.EqualsEqualsEqualsToken || op === ts.SyntaxKind.ExclamationEqualsEqualsToken) {
        const left = domainsOf(value.left, pending)
        const right = domainsOf(value.right, pending)
        if (left && right) {
          const equal = left[0] === right[0]
          if (left.every((one) => right.every((other) => (one === other) === equal)))
            return equal === (op === ts.SyntaxKind.EqualsEqualsEqualsToken)
        } else {
          const domain = left ?? right
          const other = left ? value.right : value.left
          if (domain?.every((one) => one == null) && nonNullish(other)) return op === ts.SyntaxKind.ExclamationEqualsEqualsToken
        }
      }
      if (op === ts.SyntaxKind.AmpersandAmpersandToken || op === ts.SyntaxKind.BarBarToken) {
        const evaluateRight = op === ts.SyntaxKind.AmpersandAmpersandToken
        const left = invariantTruth(value.left, pending)
        if (left !== null) return left === evaluateRight ? invariantTruth(value.right, pending) : left
        const right = invariantTruth(value.right, pending)
        if (right === !evaluateRight) return right
      }
    }
    const domain = domainsOf(value, pending)
    if (!domain) return null
    const truth = Boolean(domain[0])
    return domain.every((value) => Boolean(value) === truth) ? truth : null
  }
  const truth = invariantTruth(selected, bindings)
  if (truth === null || bindings.size === 0) return null
  for (const binding of bindings) {
    if (bindings.size > 8) return null
    const cell = cells.get(binding)!
    for (const write of cell.exiting) {
      const dependencies = new Set<ts.VariableDeclaration>()
      const excludedAt = (site: ts.Expression): boolean =>
        sourceExecutionGuardsOf(site).some(({ selector, truth }) => {
          const pending = new Set<ts.VariableDeclaration>()
          const matches = guard(() => invariantTruth(selector, pending) === !truth, Boolean)
          if (!matches)
            return guard(() => knownTruth(selector) === !truth, Boolean) || guard(() => guardHasNoNormalValue(selector), Boolean)
          for (const dependency of pending) dependencies.add(dependency)
          return true
        })
      if (!excludedAt(write)) {
        const owner = ts.findAncestor(write, ts.isFunctionLike)
        if (!owner || !ts.isFunctionDeclaration(owner) || !guard(() => exactCallerGuardsExclude(owner, excludedAt), Boolean)) return null
      }
      for (const dependency of dependencies) bindings.add(dependency)
    }
  }
  return truth
}

/** Every normal completion through this guarded prefix produces the same Boolean. */
export const privateGuardedBooleanCompletionOf = (
  body: ts.Block,
  truthAt: (condition: ts.Expression) => boolean | null,
  literalTruth: (literal: ts.Expression) => boolean | null
): boolean | null => {
  let answer: boolean | undefined
  for (const statement of body.statements.slice(0, 4)) {
    if (!ts.isIfStatement(statement) || statement.elseStatement) return null
    const branch = statement.thenStatement
    const exit = ts.isBlock(branch) && branch.statements.length === 1 ? branch.statements[0]! : branch
    if (!ts.isReturnStatement(exit) || !exit.expression) return null
    let returned = unwrapErasedExpression(exit.expression)
    while (ts.isBinaryExpression(returned) && returned.operatorToken.kind === ts.SyntaxKind.CommaToken)
      returned = unwrapErasedExpression(returned.right)
    const result = literalValueOf(returned, literalTruth)?.value
    if (typeof result !== 'boolean' || (answer !== undefined && answer !== result)) return null
    answer = result
    if (truthAt(statement.expression) === true) return answer
  }
  return null
}

/** Whether all explicit normal returns are null after closing their exact
 * source guards. The caller still evaluates the invocation and its effects. */
export const privateGuardedNullCompletionOf = (
  returns: readonly ts.Expression[],
  truthAt: (condition: ts.Expression) => boolean | null,
  forwardedCallReturnsNull: (call: ts.CallExpression) => boolean
): boolean => {
  if (returns.length === 0 || returns.length > 8) return false
  let provesNull = false
  for (const expression of returns) {
    let returned = unwrapErasedExpression(expression)
    while (ts.isBinaryExpression(returned) && returned.operatorToken.kind === ts.SyntaxKind.CommaToken)
      returned = unwrapErasedExpression(returned.right)
    if (returned.kind === ts.SyntaxKind.NullKeyword) {
      provesNull = true
      continue
    }
    if (ts.isCallExpression(returned) && forwardedCallReturnsNull(returned)) {
      provesNull = true
      continue
    }
    if (!sourceExecutionGuardsOf(expression).some(({ selector, truth }) => truthAt(selector) === !truth)) return false
  }
  return provesNull
}
