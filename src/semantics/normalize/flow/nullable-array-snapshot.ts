import ts from '#typescript'
import { outermostErasureOf, unwrapErasedExpression } from '../producers/erasure.js'
import { callableCompletionValuesOf } from './callable-completions.js'
import type { ValueFlowIndex } from './model.js'
import { seededOriginSolver } from './seeded-origins.js'
import { sourceCallableObjectOf } from './source-callable-own-data.js'
import { sourceBindingValuesOf } from './value-provenance.js'

export const nullableArraySnapshotSourceOf = (
  flow: ValueFlowIndex,
  owner: ts.FunctionDeclaration,
  cell: ts.VariableDeclaration
): ts.Identifier | null => {
  if (
    owner.asteriskToken ||
    owner.modifiers?.some(({ kind }) => kind === ts.SyntaxKind.AsyncKeyword) ||
    owner.parameters.length ||
    !owner.body ||
    owner.body.statements.length !== 3
  )
    return null
  const capture = owner.body.statements[0]!
  const reset = owner.body.statements[1]!
  const tail = owner.body.statements[2]!
  if (!ts.isVariableStatement(capture) || !ts.isExpressionStatement(reset) || !ts.isReturnStatement(tail) || !tail.expression) return null
  const saved = capture.declarationList.declarations[0]
  if (!saved?.initializer || capture.declarationList.declarations.length !== 1 || !ts.isIdentifier(saved.name)) return null
  const input = unwrapErasedExpression(saved.initializer)
  const restored = unwrapErasedExpression(tail.expression)
  const clearing = unwrapErasedExpression(reset.expression)
  if (
    !ts.isIdentifier(input) ||
    flow.targetOf(input)?.declaration !== cell ||
    !ts.isIdentifier(restored) ||
    flow.targetOf(restored)?.declaration !== saved ||
    !ts.isBinaryExpression(clearing) ||
    clearing.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
    !ts.isIdentifier(clearing.left) ||
    flow.targetOf(clearing.left)?.declaration !== cell ||
    clearing.right.kind !== ts.SyntaxKind.NullKeyword ||
    callableCompletionValuesOf(flow, owner)?.[0] !== tail.expression
  )
    return null
  return input
}

/** A normal-result upper bound only. Call effects, array descriptors and the complete writer inventory are separate. */
export const lexicalNullableArrayRestoreRoots = (
  checker: ts.TypeChecker,
  flow: ValueFlowIndex,
  receiver: ts.Identifier,
  storage?: ts.VariableDeclaration
): readonly ts.Expression[] | null => {
  const cell = storage ?? flow.targetOf(receiver)?.declaration
  if (!cell || !ts.isVariableDeclaration(cell) || cell.initializer?.kind !== ts.SyntaxKind.NullKeyword) return null
  const ownsSeed = (root: ts.ArrayLiteralExpression): boolean => {
    const literal = outermostErasureOf(root)
    const assignment = literal.parent
    return (
      ts.isBinaryExpression(assignment) &&
      assignment.right === literal &&
      assignment.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      ts.isIdentifier(assignment.left) &&
      flow.targetOf(assignment.left)?.declaration === cell
    )
  }
  const snapshotSource = (call: ts.CallExpression): ts.Identifier | null => {
    if (ts.isCallChain(call) || call.arguments.length !== 0 || !ts.isIdentifier(call.expression)) return null
    const owner = sourceCallableObjectOf(checker, flow, call.expression)
    return owner && ts.isFunctionDeclaration(owner) ? nullableArraySnapshotSourceOf(flow, owner, cell) : null
  }
  const roots = new Set<ts.Expression>()
  const seed = { seed: true, admitted: true, dependencies: [] }
  const vacuous = { seed: false, admitted: true, dependencies: [] }
  const refused = { seed: false, admitted: false, dependencies: [] }
  const follows = (dependencies: readonly ts.Expression[]) => ({ seed: false, admitted: true, dependencies })
  let remaining = 32
  const solve = seededOriginSolver<ts.Expression>((source) => {
    if (--remaining < 0) return refused
    const node = unwrapErasedExpression(source)
    if (node !== source) return follows([node])
    if (node.kind === ts.SyntaxKind.NullKeyword || ts.isVoidExpression(node)) {
      roots.add(node)
      return vacuous
    }
    if (ts.isArrayLiteralExpression(node)) {
      if (!ownsSeed(node)) return refused
      roots.add(node)
      return seed
    }
    if (ts.isCallExpression(node)) {
      const source = snapshotSource(node)
      if (!source) return refused
      return follows([source])
    }
    if (!ts.isIdentifier(node)) return refused
    const binding = flow.targetOf(node)?.declaration
    if (!binding || !ts.isVariableDeclaration(binding)) return refused
    const incoming = sourceBindingValuesOf(checker, flow, binding, undefined, node)
    return incoming?.length ? follows(incoming) : refused
  }, true)
  return solve(receiver) === 'allocated' ? [...roots] : null
}
