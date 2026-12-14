import ts from '#typescript'
import { outermostErasureOf, unwrapErasedExpression } from '../producers/erasure.js'
import { isStrictContext } from '../producers/shared.js'
import type { ValueFlowIndex } from './model.js'
import type { OriginAuthority } from './origin-authority.js'
import { closedScriptScopeOf } from './targets.js'
import { sourceGlobalVariableBindingIsClosed } from './source-global-binding.js'
import { sourceCommonJsScopeIsClosed } from './source-commonjs-exports.js'
import { cannotBypassExit, definitelyReturns } from '../return-paths.js'
import { forwardedBinaryResultOf } from './expression-result.js'

/** Whole-binding writes whose value is the binding's new content (or, for `||=`, one of two). */
const LOCAL_WRITES: ReadonlySet<string> = new Set(['declaration-initializer', 'identifier-assignment', 'logical-assignment'])

/** Every successful arithmetic compound assignment stores a primitive. */
export const primitiveCompoundStoreOf = (site: ts.Node): ts.BinaryExpression | null => {
  if (!ts.isBinaryExpression(site)) return null
  const operator = site.operatorToken.kind
  // Keep the logical assignments out of the arithmetic range because they
  // can retain an arbitrary prior value. ^= follows that range in SyntaxKind.
  return (operator >= ts.SyntaxKind.PlusEqualsToken && operator <= ts.SyntaxKind.BarEqualsToken) ||
    operator === ts.SyntaxKind.CaretEqualsToken
    ? site
    : null
}

const dynamicBindingScopes = new WeakMap<ts.Node, boolean>()
const dynamicSourceScopes = new WeakMap<ts.SourceFile, boolean>()
export const sourceScopeHasDynamicLookup = (file: ts.SourceFile): boolean => {
  const cached = dynamicSourceScopes.get(file)
  if (cached !== undefined) return cached
  const inspect = (node: ts.Node): boolean =>
    ts.isWithStatement(node) || (ts.isIdentifier(node) && node.text === 'eval') || ts.forEachChild(node, inspect) === true
  const exposed = inspect(file)
  dynamicSourceScopes.set(file, exposed)
  return exposed
}

export const mayExposeBinding = (owner: ts.Node): boolean => {
  const known = dynamicBindingScopes.get(owner)
  if (known !== undefined) return known
  const inspect = (node: ts.Node): boolean =>
    ts.isWithStatement(node) ||
    (ts.isIdentifier(node) && (node.text === 'eval' || node.text === 'arguments')) ||
    ts.forEachChild(node, inspect) === true
  const exposed = inspect(owner)
  dynamicBindingScopes.set(owner, exposed)
  return exposed
}

/** On every normal completion, this expression leaves its result in the binding. */
const completedStoreValue = (
  flow: ValueFlowIndex,
  expression: ts.Expression,
  declaration: ts.ParameterDeclaration | ts.VariableDeclaration
): ts.Expression | null => {
  const value = unwrapErasedExpression(expression)
  if (ts.isConditionalExpression(value)) {
    return completedStoreValue(flow, value.whenTrue, declaration) && completedStoreValue(flow, value.whenFalse, declaration) ? value : null
  }
  if (!ts.isBinaryExpression(value)) return null
  if (value.operatorToken.kind === ts.SyntaxKind.CommaToken) {
    return completedStoreValue(flow, value.right, declaration) === null ? null : value
  }
  if (!ts.isIdentifier(value.left) || flow.targetOf(value.left)?.declaration !== declaration) return null
  return value.operatorToken.kind === ts.SyntaxKind.EqualsToken ? value.right : primitiveCompoundStoreOf(value)
}

/** Values that a final ordinary overwrite leaves in an outer lexical cell. */
export const outerBindingTailOverwriteOf = (
  flow: ValueFlowIndex,
  read: ts.Identifier,
  declaration: ts.VariableDeclaration,
  ordinaryOuterStore: (target: ts.Expression) => boolean,
  inertSuffix: (expression: ts.Expression) => boolean
): readonly ts.Expression[] | null => {
  const exit = read.parent
  if (!ts.isReturnStatement(exit) || exit.expression !== read || !ts.isBlock(exit.parent) || !ts.isFunctionLike(exit.parent.parent))
    return null
  const block = exit.parent
  const position = block.statements.indexOf(exit)
  if (position === 0 || ts.findAncestor(declaration, ts.isFunctionLike) === block.parent) return null
  let remaining = 48
  const writes = (expression: ts.Expression): readonly ts.Expression[] | null => {
    if (--remaining < 0) return null
    const operand = unwrapErasedExpression(expression)
    if (ts.isConditionalExpression(operand)) {
      const truth = writes(operand.whenTrue)
      const falsity = writes(operand.whenFalse)
      return truth && falsity ? [...truth, ...falsity] : null
    }
    if (!ts.isBinaryExpression(operand)) return null
    if (operand.operatorToken.kind === ts.SyntaxKind.CommaToken)
      return writes(operand.right) ?? (inertSuffix(operand.right) ? writes(operand.left) : null)
    if (operand.operatorToken.kind !== ts.SyntaxKind.EqualsToken) return null
    const direct = completedStoreValue(flow, operand, declaration)
    if (direct !== null) return [direct]
    const nested = writes(operand.right)
    return nested && ordinaryOuterStore(operand.left) ? nested : null
  }
  const terminal = (statement: ts.Statement): readonly ts.Expression[] | null => {
    if (--remaining < 0) return null
    if (ts.isReturnStatement(statement) || ts.isThrowStatement(statement)) return []
    if (ts.isExpressionStatement(statement)) return writes(statement.expression)
    if (ts.isIfStatement(statement) && statement.elseStatement) {
      const truth = terminal(statement.thenStatement)
      const falsity = terminal(statement.elseStatement)
      return truth && falsity ? [...truth, ...falsity] : null
    }
    if (!ts.isBlock(statement)) return null
    for (let index = statement.statements.length - 1; index >= 0; index--) {
      const last = statement.statements[index]!
      const values = terminal(last)
      if (values !== null) return values
      if (!ts.isExpressionStatement(last) || !inertSuffix(last.expression)) break
    }
    return null
  }
  const previous = block.statements[position - 1]
  return previous ? terminal(previous) : null
}

/** The right arm stores the result; the other arm keeps the value it read. */
const retainedLogicalStoreOf = (
  flow: ValueFlowIndex,
  assignment: ts.Node,
  declaration: ts.ParameterDeclaration | ts.VariableDeclaration
): ts.BinaryExpression | null => {
  let operand = assignment
  while (ts.isParenthesizedExpression(operand.parent)) operand = operand.parent
  const logical = operand.parent
  if (
    !ts.isBinaryExpression(logical) ||
    logical.right !== operand ||
    (logical.operatorToken.kind !== ts.SyntaxKind.BarBarToken &&
      logical.operatorToken.kind !== ts.SyntaxKind.QuestionQuestionToken &&
      logical.operatorToken.kind !== ts.SyntaxKind.AmpersandAmpersandToken)
  )
    return null
  const left = unwrapErasedExpression(logical.left)
  return ts.isIdentifier(left) && flow.targetOf(left)?.declaration === declaration ? logical : null
}

/** A standalone lazy store can keep the earlier publication without a new assignment. */
export const isRetainingBindingStore = (
  flow: ValueFlowIndex,
  result: ts.Expression,
  declaration: ts.ParameterDeclaration | ts.VariableDeclaration
): boolean =>
  ts.isBinaryExpression(result) &&
  ts.isExpressionStatement(result.parent) &&
  completedStoreValue(flow, result.right, declaration) !== null &&
  retainedLogicalStoreOf(flow, unwrapErasedExpression(result.right), declaration) === result

const localWriteExitStatements = new WeakMap<ts.Node, ts.Statement | null>()
/** A local store on a guaranteed exit cannot reach an earlier statement
 * or a skipped region. Keep the store for captured reads and for regions
 * where a catch, finally, or another loop iteration can observe it. */
export const localWriteEndsInExitBeforeRead = (site: ts.Node, read: ts.Expression, owner: ts.Node): boolean => {
  let exitStore = localWriteExitStatements.get(site)
  if (exitStore === undefined) {
    exitStore = null
    const enclosing = ts.findAncestor(site, (node) => {
      if (ts.isFunctionLike(node)) return 'quit'
      return ts.isStatement(node)
    })
    let statement: ts.Statement | undefined = enclosing && ts.isStatement(enclosing) ? enclosing : undefined
    if (statement && ts.isExpressionStatement(statement) && ts.isForStatement(statement.parent)) statement = statement.parent
    if (statement && (ts.isExpressionStatement(statement) || ts.isIfStatement(statement) || ts.isForStatement(statement))) {
      // A store in an inner branch can still owe the enclosing branch's
      // exit. Only climb regions with no break, continue, or handler that
      // could resume between this store and that exit.
      while (statement && cannotBypassExit(statement)) {
        const region: ts.Node = statement.parent
        if (ts.isBlock(region)) {
          const exit = region.statements.at(-1)
          const start = region.statements.indexOf(statement) + 1
          if (
            exit &&
            exit !== statement &&
            (ts.isThrowStatement(exit) || ts.isReturnStatement(exit) || ts.isBreakStatement(exit)) &&
            region.statements.slice(start, -1).every(cannotBypassExit)
          ) {
            exitStore = statement
            break
          }
        }
        statement =
          ts.isBlock(region) ||
          ts.isIfStatement(region) ||
          ts.isForStatement(region) ||
          ts.isWhileStatement(region) ||
          ts.isDoStatement(region)
            ? region
            : undefined
      }
    }
    localWriteExitStatements.set(site, exitStore)
  }
  if (!exitStore || !ts.isBlock(exitStore.parent)) return false
  const block = exitStore.parent
  if (
    (read.end > exitStore.pos && read.pos < block.end) ||
    ts.findAncestor(read.parent, ts.isFunctionLike) !== owner ||
    ts.findAncestor(block, (node) => node === owner || ts.isTryStatement(node) || ts.isFunctionLike(node)) !== owner
  )
    return false
  const exit = block.statements.at(-1)!
  if (!ts.isBreakStatement(exit)) return true
  const label = exit.label?.text
  const target = ts.findAncestor(block, (node) =>
    label === undefined
      ? ts.isIterationStatement(node, false) || ts.isSwitchStatement(node)
      : ts.isLabeledStatement(node) && node.label.text === label
  )
  return (
    !!target &&
    target.pos <= read.pos &&
    read.end <= target.end &&
    ts.findAncestor(target.parent, (node) => node === owner || ts.isIterationStatement(node, false)) === owner
  )
}

/** Whether a store cannot have taken effect at a read within this evaluation. */
export const bindingStoreCompletesAfterRead = (
  site: ts.Node,
  read: ts.Identifier,
  sequence: ts.Node,
  dominatingOverwrite = -1
): boolean => {
  // Only a loop containing both sites can carry its store to the read on
  // another iteration. A loop local to a different arm cannot do so.
  let laterLoopStore = false
  for (let child: ts.Node = read; child !== sequence; child = child.parent) {
    const parent = child.parent
    if (!ts.isIterationStatement(parent, false) || site.pos < parent.pos || site.end > parent.end) continue
    // The initializer runs once, before the condition, body and increment.
    // Likewise, for-in and for-of evaluate their iterable only once.
    const once = ts.isForStatement(parent)
      ? parent.initializer
      : ts.isForInStatement(parent) || ts.isForOfStatement(parent)
        ? parent.expression
        : undefined
    if (child !== once) {
      // A dominating overwrite inside this loop's body kills a publication
      // carried from an earlier iteration before the read can run again.
      if (dominatingOverwrite < parent.statement.pos || dominatingOverwrite >= parent.statement.end) return false
      continue
    }
    if (site.pos >= once.end) laterLoopStore = true
  }
  if (laterLoopStore) return true
  for (let child: ts.Node = read; child !== sequence; child = child.parent) {
    const parent = child.parent
    // Declarators evaluate in list order, including a for initializer
    // that snapshots an incoming value before reusing its binding.
    if (
      ts.isVariableDeclarationList(parent) &&
      child.end <= site.pos &&
      parent.declarations.some((declaration) => declaration.pos <= site.pos && site.end <= declaration.end)
    )
      return true
    if (
      (ts.isBlock(parent) || ts.isCaseClause(parent) || ts.isDefaultClause(parent)) &&
      child.end <= site.pos &&
      site.end <= parent.end &&
      ts.isStatement(child) &&
      parent.statements.some((statement) => statement.pos <= site.pos && site.end <= statement.end)
    )
      return true
    if (ts.isSwitchStatement(parent) && parent.expression === child && parent.caseBlock.pos <= site.pos && site.end <= parent.caseBlock.end)
      return true
    if (ts.isTryStatement(parent)) {
      const later =
        child === parent.tryBlock ? [parent.catchClause, parent.finallyBlock] : child === parent.catchClause ? [parent.finallyBlock] : []
      // Entering catch or finally follows evaluation in the earlier arm.
      // A function created there may be called elsewhere, so its body does
      // not inherit this execution order from the surrounding syntax.
      if (later.some((arm) => arm && arm.pos <= site.pos && site.end <= arm.end)) {
        const activation = (node: ts.Node) => ts.isFunctionLike(node) || ts.isClassLike(node)
        if (ts.findAncestor(site.parent, activation) === ts.findAncestor(read.parent, activation)) return true
      }
    }
    if (ts.isIfStatement(parent) || ts.isConditionalExpression(parent)) {
      const whenTrue = ts.isIfStatement(parent) ? parent.thenStatement : parent.whenTrue
      const whenFalse = ts.isIfStatement(parent) ? parent.elseStatement : parent.whenFalse
      const condition = ts.isIfStatement(parent) ? parent.expression : parent.condition
      const includesStore = (arm: ts.Node | undefined): boolean => !!arm && arm.pos <= site.pos && site.end <= arm.end
      if (
        ((child === condition || child === whenFalse) && includesStore(whenTrue)) ||
        ((child === condition || child === whenTrue) && includesStore(whenFalse))
      )
        return true
    }
    if (!ts.isBinaryExpression(parent)) continue
    const operator = parent.operatorToken.kind
    if (parent === site && operator >= ts.SyntaxKind.FirstAssignment && operator <= ts.SyntaxKind.LastAssignment) return true
    if (parent.left !== child) continue
    if (
      (operator === ts.SyntaxKind.CommaToken ||
        operator === ts.SyntaxKind.AmpersandAmpersandToken ||
        operator === ts.SyntaxKind.BarBarToken ||
        operator === ts.SyntaxKind.QuestionQuestionToken) &&
      site.pos >= parent.right.pos &&
      site.end <= parent.right.end
    )
      return true
  }
  return false
}

/** Whether a later local store can survive to the next evaluation of an
 * earlier read. A concrete overwrite kills the incoming value while a
 * continue before that overwrite carries it back to the loop header. */
const loopPublicationCannotReach = (
  flow: ValueFlowIndex,
  declaration: ts.VariableDeclaration,
  site: ts.Node,
  read: ts.Identifier,
  owner: ts.Node
): boolean => {
  const readsStoreInput =
    ts.isBinaryExpression(site) &&
    site.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
    site.right.pos <= read.pos &&
    read.end <= site.right.end
  if (site.pos < read.end && !readsStoreInput) return false
  const loop = ts.findAncestor(read.parent, (node) => ts.isIterationStatement(node, false))
  if (!loop || !ts.isIterationStatement(loop, false)) return false
  const inBody = loop.statement.pos <= read.pos && read.end <= loop.statement.end
  const inCondition = ts.isForStatement(loop) && loop.condition && loop.condition.pos <= read.pos && read.end <= loop.condition.end
  if (!inBody && !inCondition) return false
  if (site.pos < loop.statement.pos || site.end > loop.statement.end) return false
  const outer = ts.findAncestor(loop.parent, (node) => node === owner || ts.isIterationStatement(node, false))
  if (outer !== owner) return false
  // Every backedge of a for loop evaluates the incrementor, including a
  // continue. A completed store there kills a later body publication
  // before the next iteration can see it.
  if (ts.isForStatement(loop) && loop.incrementor && completedStoreValue(flow, loop.incrementor, declaration) !== null) return true
  if (!inBody || readsStoreInput) return false
  const start = ts.findAncestor(site, ts.isStatement)
  if (!start || !ts.isExpressionStatement(start)) return false

  type Completion = 'normal' | 'backedge' | ts.LabeledStatement
  const labeledTarget = (statement: ts.BreakStatement): ts.LabeledStatement | null => {
    const name = statement.label?.text
    for (let ancestor = statement.parent; ancestor && !ts.isFunctionLike(ancestor); ancestor = ancestor.parent) {
      if (ts.isLabeledStatement(ancestor) && ancestor.label.text === name) return ancestor
    }
    return null
  }
  const resumeLabel = (label: ts.LabeledStatement, pending: Set<Completion>): void => {
    if (pending.delete(label)) pending.add('normal')
  }
  const after = (statement: ts.Statement): Set<Completion> => {
    if (ts.isExpressionStatement(statement) && completedStoreValue(flow, statement.expression, declaration) !== null) return new Set()
    if (ts.isContinueStatement(statement)) return new Set(['backedge'])
    if (ts.isReturnStatement(statement) || ts.isThrowStatement(statement)) return new Set()
    if (ts.isBreakStatement(statement)) return new Set(statement.label ? [labeledTarget(statement) ?? 'backedge'] : [])
    if (ts.isBlock(statement)) return sequenceOf(statement.statements)
    if (ts.isIfStatement(statement)) {
      const whenTrue = after(statement.thenStatement)
      const whenFalse = statement.elseStatement ? after(statement.elseStatement) : (['normal'] as const)
      for (const completion of whenFalse) whenTrue.add(completion)
      return whenTrue
    }
    if (ts.isLabeledStatement(statement)) {
      const pending = after(statement.statement)
      resumeLabel(statement, pending)
      return pending
    }
    // Opaque regions may complete normally. Keep any continue or labeled
    // break escaping the region; a break targeting a nested label can only
    // resume somewhere within it and is covered by normal completion.
    const pending = new Set<Completion>(['normal'])
    const transfers = (node: ts.Node): void => {
      if (ts.isFunctionLike(node)) return
      if (ts.isContinueStatement(node)) pending.add('backedge')
      if (ts.isBreakStatement(node) && node.label) {
        const target = labeledTarget(node)
        if (target === null || target.pos < statement.pos || target.end > statement.end) pending.add(target ?? 'backedge')
      }
      ts.forEachChild(node, transfers)
    }
    transfers(statement)
    return pending
  }
  const sequenceOf = (statements: readonly ts.Statement[], pending = new Set<Completion>(['normal'])): Set<Completion> => {
    for (const statement of statements) {
      if (!pending.delete('normal')) break
      for (const completion of after(statement)) pending.add(completion)
    }
    return pending
  }
  type Continuation =
    | { readonly kind: 'sequence'; readonly statements: readonly ts.Statement[] }
    | {
        readonly kind: 'label'
        readonly statement: ts.LabeledStatement
      }
  const continuations: Continuation[] = []
  for (let child: ts.Node = start; child !== loop.statement; child = child.parent) {
    const parent = child.parent
    if (ts.isBlock(parent) && ts.isStatement(child)) {
      const position = parent.statements.indexOf(child)
      if (position < 0) return false
      continuations.push({ kind: 'sequence', statements: parent.statements.slice(position + 1) })
    } else if (ts.isIfStatement(parent) && (child === parent.thenStatement || child === parent.elseStatement)) {
      continue
    } else if (ts.isLabeledStatement(parent) && child === parent.statement) {
      continuations.push({ kind: 'label', statement: parent })
    } else {
      // Handler resumptions and nested loop exits require their own region proof.
      return false
    }
  }
  const pending = new Set<Completion>(['normal'])
  for (const continuation of continuations) {
    if (continuation.kind === 'label') resumeLabel(continuation.statement, pending)
    else sequenceOf(continuation.statements, pending)
    if (pending.has('backedge')) return false
    if (pending.size === 0) return true
  }
  return pending.size === 0
}

/** An earlier operand can determine the value a later operand reads.
 * Reaching a true arm also proves its condition succeeded. */
export const sequencedBindingStoreOf = (
  flow: ValueFlowIndex,
  read: ts.Identifier,
  declaration: ts.ParameterDeclaration | ts.VariableDeclaration,
  requireLastStore = true
): { readonly site: ts.Expression; readonly value: ts.Expression } | null => {
  const owner = ts.isParameter(declaration) ? declaration.parent : ts.findAncestor(declaration, ts.isFunctionLike)
  if (!owner || ts.findAncestor(read, ts.isFunctionLike) !== owner) return null
  for (let child: ts.Node = read, parent = read.parent; parent && parent !== owner; child = parent, parent = parent.parent) {
    let earlier: ts.Expression
    let truthy: boolean
    if (ts.isConditionalExpression(parent) && child !== parent.condition) {
      earlier = parent.condition
      truthy = child === parent.whenTrue
    } else if (ts.isBinaryExpression(parent) && parent.right === child) {
      const operator = parent.operatorToken.kind
      if (
        operator !== ts.SyntaxKind.CommaToken &&
        operator !== ts.SyntaxKind.AmpersandAmpersandToken &&
        operator !== ts.SyntaxKind.BarBarToken &&
        operator !== ts.SyntaxKind.QuestionQuestionToken
      )
        continue
      earlier = parent.left
      truthy = operator === ts.SyntaxKind.AmpersandAmpersandToken
    } else continue
    const operands: [ts.Expression, boolean][] = [[earlier, truthy]]
    while (operands.length > 0) {
      const [operand, mustBeTruthy] = operands.pop()!
      const assignment = unwrapErasedExpression(operand)
      if (ts.isBinaryExpression(assignment)) {
        const nested = assignment.operatorToken.kind
        if (nested === ts.SyntaxKind.CommaToken) {
          operands.push([assignment.left, false], [assignment.right, mustBeTruthy])
          continue
        }
        if (nested === ts.SyntaxKind.AmpersandAmpersandToken) {
          operands.push([assignment.left, mustBeTruthy])
          if (mustBeTruthy) operands.push([assignment.right, true])
          continue
        }
        if (nested === ts.SyntaxKind.BarBarToken || nested === ts.SyntaxKind.QuestionQuestionToken) {
          operands.push([assignment.left, false])
          continue
        }
      }
      const stored = completedStoreValue(flow, assignment, declaration)
      if (stored === null) continue
      if (
        requireLastStore &&
        flow.writesToDeclaration(declaration).some((write) => {
          if (write.slot !== 'whole' || ['call-argument', 'super-argument', 'default-parameter', 'rest-argument'].includes(write.edge))
            return false
          if (write.site === assignment) return false
          return (
            ts.findAncestor(write.site, ts.isFunctionLike) !== owner ||
            (write.site.pos >= assignment.end && write.site.pos < parent.end && !bindingStoreCompletesAfterRead(write.site, read, parent))
          )
        })
      )
        return null
      return mayExposeBinding(owner) ? null : { site: assignment, value: stored }
    }
  }
  return null
}

export const sequencedBindingValueOf = (
  flow: ValueFlowIndex,
  read: ts.Identifier,
  declaration: ts.ParameterDeclaration | ts.VariableDeclaration
): ts.Expression | null => sequencedBindingStoreOf(flow, read, declaration)?.value ?? null

/** An earlier operand certainly replaced the incoming binding value. The caller
 * must separately account for any later store that could republish it. */
export const sequencedBindingOverwriteBefore = (
  flow: ValueFlowIndex,
  read: ts.Identifier,
  declaration: ts.ParameterDeclaration | ts.VariableDeclaration
): boolean => sequencedBindingStoreOf(flow, read, declaration, false) !== null

/** Evaluating an if condition can finish a store before the selected arm.
 * Track only the operands that complete on every path to that arm. */
const conditionBindingValueOf = (
  flow: ValueFlowIndex,
  read: ts.Identifier,
  declaration: ts.ParameterDeclaration | ts.VariableDeclaration,
  owner: ts.SignatureDeclaration,
  writes: ReturnType<ValueFlowIndex['writesToDeclaration']>
): ts.Expression | null => {
  for (let child: ts.Node = read, parent = read.parent; parent && parent !== owner; child = parent, parent = parent.parent) {
    if (!ts.isIfStatement(parent) || (parent.thenStatement !== child && parent.elseStatement !== child)) continue
    const candidates: [ts.Expression, boolean | undefined][] = [[parent.expression, parent.thenStatement === child]]
    while (candidates.length !== 0) {
      const [expression, truth] = candidates.pop()!
      const candidate = unwrapErasedExpression(expression)
      if (!ts.isBinaryExpression(candidate)) continue
      const operator = candidate.operatorToken.kind
      if (operator === ts.SyntaxKind.CommaToken) {
        candidates.push([candidate.left, undefined], [candidate.right, truth])
        continue
      }
      if (operator === ts.SyntaxKind.AmpersandAmpersandToken || operator === ts.SyntaxKind.BarBarToken) {
        const evaluatesBoth = truth === (operator === ts.SyntaxKind.AmpersandAmpersandToken)
        candidates.push([candidate.left, evaluatesBoth ? truth : undefined])
        if (evaluatesBoth) candidates.push([candidate.right, truth])
        continue
      }
      if (operator === ts.SyntaxKind.QuestionQuestionToken) {
        candidates.push([candidate.left, undefined])
        continue
      }
      const value = completedStoreValue(flow, candidate, declaration)
      if (value === null) {
        // A simple assignment returns its right-hand value. Whenever it
        // finishes, assignments nested on that side also finished.
        if (operator === ts.SyntaxKind.EqualsToken && ts.isIdentifier(candidate.left)) {
          candidates.push([candidate.right, truth])
        }
        continue
      }
      if (
        writes.some(
          (write) =>
            write.site !== candidate &&
            write.site.end > candidate.pos &&
            write.site.pos < child.end &&
            !bindingStoreCompletesAfterRead(write.site, read, parent)
        )
      )
        return null
      return mayExposeBinding(owner) ? null : value
    }
  }
  return null
}

/** An unconditional statement store dominates later reads in the same block.
 * A competing store anywhere in a traversed statement (including a loop
 * holding the read) or in a nested callable keeps the original union. */
export const dominatingBindingValueOf = (
  flow: ValueFlowIndex,
  read: ts.Identifier,
  declaration: ts.ParameterDeclaration | ts.VariableDeclaration,
  bindingIsPrivate = false,
  mode: 'all' | 'condition' = 'all'
): ts.Expression | null => {
  const owner = ts.isParameter(declaration) ? declaration.parent : ts.findAncestor(declaration, ts.isFunctionLike)
  if (!owner) return null
  const writes = flow
    .writesToDeclaration(declaration)
    .filter(
      (write) => write.slot === 'whole' && !['call-argument', 'super-argument', 'default-parameter', 'rest-argument'].includes(write.edge)
    )
  if (
    writes.length === 0 ||
    ts.findAncestor(read, ts.isFunctionLike) !== owner ||
    writes.some((write) => ts.findAncestor(write.site, ts.isFunctionLike) !== owner)
  )
    return null
  const conditional = conditionBindingValueOf(flow, read, declaration, owner, writes)
  if (conditional !== null || mode === 'condition') return conditional
  const exitsBeforeRead = (write: (typeof writes)[number], prior: ts.Node): boolean => {
    const assignment = write.site
    if (
      !ts.isBinaryExpression(assignment) ||
      assignment.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
      !ts.isIdentifier(assignment.left)
    )
      return false
    const statement = assignment.parent
    if (!ts.isExpressionStatement(statement) || !ts.isBlock(statement.parent)) return false
    const block = statement.parent
    const next = block.statements[block.statements.indexOf(statement) + 1]
    if (!next || !ts.isBreakStatement(next) || !next.label) return false
    for (let target: ts.Node = block.parent; target !== owner; target = target.parent) {
      if (ts.isTryStatement(target)) return false
      if (ts.isLabeledStatement(target) && target.label.text === next.label.text)
        return (
          prior.pos >= target.statement.pos &&
          prior.end <= target.statement.end &&
          read.pos >= target.statement.pos &&
          read.end <= target.statement.end &&
          (read.pos < block.pos || read.end > block.end)
        )
    }
    return false
  }
  for (let sibling: ts.Node = read, block = read.parent; block && block !== owner; sibling = block, block = block.parent) {
    if (!ts.isBlock(block) && !ts.isCaseClause(block) && !ts.isDefaultClause(block) && !ts.isForStatement(block)) continue
    const preceding = writes.filter((write) => {
      let initializer: ts.Node = write.site
      while (
        initializer.parent &&
        (ts.isParenthesizedExpression(initializer.parent) ||
          (ts.isBinaryExpression(initializer.parent) && initializer.parent.operatorToken.kind === ts.SyntaxKind.CommaToken))
      )
        initializer = initializer.parent
      const statement = initializer.parent
      if (ts.isForStatement(block)) return statement === block && block.initializer === initializer && sibling !== block.initializer
      if (ts.isForStatement(statement) && statement.initializer === initializer)
        return statement.parent === block && statement.end <= sibling.pos
      if (write.edge === 'declaration-initializer' && ts.isVariableDeclaration(write.site) && ts.isVariableDeclarationList(statement)) {
        const declarationStatement = statement.parent
        return (
          ts.isVariableStatement(declarationStatement) && declarationStatement.parent === block && declarationStatement.end <= sibling.pos
        )
      }
      if (write.edge === 'identifier-assignment') {
        const logical = retainedLogicalStoreOf(flow, write.site, declaration)
        if (logical && ts.isExpressionStatement(logical.parent) && logical.parent.parent === block) return logical.parent.end <= sibling.pos
      }
      return (
        write.site.end <= sibling.pos &&
        ts.isExpressionStatement(statement) &&
        statement.expression === initializer &&
        statement.parent === block
      )
    })
    const last = preceding.reduce<(typeof preceding)[number] | undefined>(
      (latest, write) => (!latest || write.site.pos > latest.site.pos ? write : latest),
      undefined
    )
    const replacement =
      last?.edge === 'compound-assignment'
        ? primitiveCompoundStoreOf(last.site)
        : last?.edge === 'identifier-assignment' || last?.edge === 'declaration-initializer'
          ? last.value
          : null
    if (!last || replacement === null) continue
    const observedEnd = ts.isForStatement(block) ? block.end : sibling.end
    if (
      writes.some(
        (write) =>
          write !== last &&
          write.site.pos >= last.site.end &&
          write.site.pos < observedEnd &&
          !exitsBeforeRead(write, last.site) &&
          !localWriteEndsInExitBeforeRead(write.site, read, owner) &&
          !switchPublicationCannotReach(write.site, read, owner, declaration) &&
          !bindingStoreCompletesAfterRead(write.site, read, ts.isForStatement(block) ? block : sibling)
      )
    )
      return null
    if (!bindingIsPrivate && mayExposeBinding(owner)) return null
    return retainedLogicalStoreOf(flow, last.site, declaration) ?? replacement
  }
  return null
}

/**
 * The index holds every write of this binding, so "no write" means
 * `undefined`. Not so for an ambient declaration, a `catch` binding, a
 * `for-in`/`for-of` binding (the runtime binds them), or a script's top-level
 * binding, which other scripts share as a global unless the caller states
 * the complete lexical realm. Global-object properties remain externally
 * writable even when that lexical boundary is closed.
 */
export const localBindingWritesAreComplete = (flow: ValueFlowIndex, declaration: ts.VariableDeclaration): boolean => {
  if (declaration.getSourceFile().isDeclarationFile || (ts.getCombinedModifierFlags(declaration) & ts.ModifierFlags.Ambient) !== 0)
    return false
  const inAmbientModule = ts.findAncestor(
    declaration,
    (node) => ts.isModuleDeclaration(node) && (ts.getCombinedModifierFlags(node) & ts.ModifierFlags.Ambient) !== 0
  )
  if (inAmbientModule) return false
  const list = declaration.parent
  if (!ts.isVariableDeclarationList(list)) return false
  if (ts.isForInStatement(list.parent) || ts.isForOfStatement(list.parent)) return false
  const file = declaration.getSourceFile()
  if (ts.isVariableStatement(list.parent) && list.parent.parent === file && !ts.isExternalModule(file))
    return (
      sourceCommonJsScopeIsClosed(flow, file) ||
      ((ts.getCombinedNodeFlags(list) & ts.NodeFlags.BlockScoped) !== 0 && closedScriptScopeOf(flow)?.files.has(file) === true)
    )
  return true
}

export const functionLocalBindingWritesAreComplete = (flow: ValueFlowIndex, declaration: ts.VariableDeclaration): boolean => {
  const owner = ts.findAncestor(declaration, ts.isFunctionLike)
  return owner !== undefined && !mayExposeBinding(owner) && localBindingWritesAreComplete(flow, declaration)
}

/**
 * The initial and backedge definitions reaching an unchanged local read
 * near the head of a do-loop. This says nothing about whether either
 * predecessor runs or whether evaluating its write can throw.
 */
export const doLoopEntryBindingValuesOf = (
  flow: ValueFlowIndex,
  read: ts.Identifier,
  declaration: ts.VariableDeclaration
): readonly ts.Expression[] | null => {
  const list = declaration.parent
  const initial = list.parent
  if (
    !declaration.initializer ||
    !ts.isIdentifier(declaration.name) ||
    !ts.isVariableDeclarationList(list) ||
    list.declarations.length !== 1 ||
    !ts.isVariableStatement(initial) ||
    !ts.isBlock(initial.parent)
  )
    return null
  const statements = initial.parent.statements
  const loop = statements[statements.indexOf(initial) + 1]
  if (!loop || !ts.isDoStatement(loop) || !ts.isBlock(loop.statement)) return null
  const body = loop.statement
  const copiedIntoOtherExecution = (node: ts.Node): boolean =>
    ts.isFunctionLike(node) || ts.isClassLike(node) || ts.isIterationStatement(node, false)
  const statement = ts.findAncestor(read, (node) => node.parent === body || copiedIntoOtherExecution(node))
  const tail = body.statements.at(-1)
  if (
    !statement ||
    statement.parent !== body ||
    copiedIntoOtherExecution(statement) ||
    !tail ||
    !ts.isExpressionStatement(tail) ||
    statement.end > tail.pos
  )
    return null
  const owner = ts.findAncestor(declaration, ts.isFunctionLike)
  if (!owner || !functionLocalBindingWritesAreComplete(flow, declaration) || flow.targetOf(read)?.declaration !== declaration) return null

  const writes = flow.writesToDeclaration(declaration)
  if (
    writes.some(
      (write) =>
        write.slot === 'whole' &&
        (ts.findAncestor(write.site, ts.isFunctionLike) !== owner ||
          (write.site.pos >= initial.end && write.site.pos < statement.end) ||
          (loop.expression.pos <= write.site.pos && write.site.end <= loop.expression.end))
    )
  )
    return null
  const hasContinue = (node: ts.Node): boolean =>
    ts.isContinueStatement(node) || (!ts.isFunctionLike(node) && ts.forEachChild(node, hasContinue) === true)
  if (hasContinue(body)) return null

  // A chained plain identifier store evaluates its RHS before assigning
  // the outer binding. The next iteration requires the whole tail to
  // finish normally, so the inner local definition has already completed.
  let assignment = unwrapErasedExpression(tail.expression)
  while (
    ts.isBinaryExpression(assignment) &&
    assignment.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
    ts.isIdentifier(assignment.left)
  ) {
    if (flow.targetOf(assignment.left)?.declaration === declaration) {
      const backedge = completedStoreValue(flow, assignment, declaration)
      return backedge ? [declaration.initializer, backedge] : null
    }
    assignment = unwrapErasedExpression(assignment.right)
  }
  return null
}

/** Possible values in a for loop after a completed entry overwrite.
 * The body and backedge can add values, but cannot recover the old value
 * unless one of their actual writes reads it. */
export const forLoopBodyBindingValuesOf = (
  flow: ValueFlowIndex,
  read: ts.Identifier,
  declaration: ts.ParameterDeclaration | ts.VariableDeclaration
): readonly ts.Expression[] | null => {
  const owner = ts.findAncestor(declaration, ts.isFunctionLike)
  if (
    !owner ||
    ts.findAncestor(read, ts.isFunctionLike) !== owner ||
    flow.targetOf(read)?.declaration !== declaration ||
    mayExposeBinding(owner)
  )
    return null
  const loop = ts.findAncestor(read, (node) => (node === owner || ts.isClassLike(node) ? 'quit' : ts.isIterationStatement(node, false)))
  if (
    !loop ||
    !ts.isForStatement(loop) ||
    !loop.initializer ||
    ts.isVariableDeclarationList(loop.initializer) ||
    read.pos < loop.statement.pos ||
    read.end > loop.statement.end
  )
    return null
  let initial = completedStoreValue(flow, loop.initializer, declaration)
  let beginsAt = loop.initializer.end
  const region = loop.parent
  if (initial === null && (ts.isBlock(region) || ts.isCaseClause(region) || ts.isDefaultClause(region))) {
    // A previous completed statement in this exact region can initialize
    // the cell even when the for initializer updates a different binding.
    // Never use another switch arm as a predecessor.
    const position = region.statements.indexOf(loop)
    for (let index = position - 1; index >= 0; index--) {
      const statement = region.statements[index]!
      if (!ts.isExpressionStatement(statement)) break
      initial = completedStoreValue(flow, statement.expression, declaration)
      if (initial !== null) {
        beginsAt = statement.end
        break
      }
    }
  }
  if (initial === null) return null
  const values = [initial]
  for (const write of flow.writesToDeclaration(declaration)) {
    if (write.slot !== 'whole' || write.edge === 'call-argument' || write.edge === 'default-parameter' || write.edge === 'rest-argument')
      continue
    // A closure in the same activation can write the cell when the loop
    // calls it, regardless of where that closure was declared.
    if (ts.findAncestor(write.site, ts.isFunctionLike) !== owner) return null
    if (write.site.pos < beginsAt || write.site.end > loop.end || localWriteEndsInExitBeforeRead(write.site, read, owner)) continue
    if (write.edge !== 'identifier-assignment' || write.value === null) return null
    values.push(write.value)
  }
  return values
}

/** Nominate an ordinary data access paired with an adjacent snapshot of the
 * same binding and key. This is only a query bound, not a proof of storage. */
export const adjacentDataPropertyReplacementOf = (flow: ValueFlowIndex, access: ts.PropertyAccessExpression): boolean => {
  if (!ts.isIdentifier(access.expression) || ts.isPropertyAccessChain(access)) return false
  const parent = access.parent
  const isRead = ts.isVariableDeclaration(parent) && parent.initializer === access
  const statement = isRead ? parent.parent.parent : parent.parent
  if ((!isRead && !ts.isExpressionStatement(statement)) || !ts.isBlock(statement.parent)) return false
  const block = statement.parent
  const enclosing = block.parent
  const guard =
    !isRead && ts.isIfStatement(enclosing) && enclosing.thenStatement === block && block.statements[0] === statement ? enclosing : null
  const anchor = guard ?? statement
  if (!ts.isBlock(anchor.parent)) return false
  const { statements } = anchor.parent
  const index = statements.indexOf(anchor as ts.Statement)
  const preceding = isRead ? statement : statements[index - 1]
  const successor = isRead ? statements[index + 1] : anchor
  const conditional = successor && ts.isIfStatement(successor) ? successor : null
  const following = conditional && ts.isBlock(conditional.thenStatement) ? conditional.thenStatement.statements[0] : successor
  if (!preceding || !ts.isVariableStatement(preceding) || !following || !ts.isExpressionStatement(following)) return false
  const declaration = preceding.declarationList.declarations[0]
  if (
    !declaration ||
    preceding.declarationList.declarations.length !== 1 ||
    declaration.type ||
    ts.getJSDocType(declaration) !== undefined ||
    !functionLocalBindingWritesAreComplete(flow, declaration)
  )
    return false
  if (conditional) {
    // The guard observes the saved value, so no expression between the
    // snapshot and the first store in the branch can mutate the receiver.
    const condition = unwrapErasedExpression(conditional.expression)
    if (!ts.isBinaryExpression(condition) || condition.operatorToken.kind !== ts.SyntaxKind.EqualsEqualsEqualsToken) return false
    const left = unwrapErasedExpression(condition.left)
    const right = unwrapErasedExpression(condition.right)
    const literal = ts.isStringLiteralLike(left) ? left : right
    const typeOf = literal === left ? right : left
    if (!ts.isStringLiteralLike(literal) || !ts.isTypeOfExpression(typeOf)) return false
    const snapshot = unwrapErasedExpression(typeOf.expression)
    if (!ts.isIdentifier(snapshot) || flow.targetOf(snapshot)?.declaration !== declaration) return false
  }
  const read = declaration.initializer
  const write = unwrapErasedExpression(following.expression)
  if (
    !read ||
    !ts.isPropertyAccessExpression(read) ||
    ts.isPropertyAccessChain(read) ||
    !ts.isIdentifier(read.expression) ||
    !ts.isBinaryExpression(write) ||
    write.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
    !ts.isPropertyAccessExpression(write.left) ||
    !ts.isIdentifier(write.left.expression) ||
    read.name.text !== write.left.name.text ||
    (isRead ? read !== access : write.left !== access)
  )
    return false
  const receiver = flow.targetOf(read.expression)?.declaration
  return (
    !!receiver &&
    (ts.isVariableDeclaration(receiver) || ts.isParameter(receiver)) &&
    !receiver.type &&
    ts.getJSDocType(receiver) === undefined &&
    flow.targetOf(write.left.expression)?.declaration === receiver
  )
}

/** The global case remains conditional on one exact source binding receipt;
 * closing writers does not close a value's consumers.
 * @semanticCategory generic-primitive
 */
export const sourceBindingWritesAreComplete = (
  checker: ts.TypeChecker,
  flow: ValueFlowIndex,
  declaration: ts.VariableDeclaration
): boolean => localBindingWritesAreComplete(flow, declaration) || sourceGlobalVariableBindingIsClosed(checker, flow, declaration)

const localOverwritePositions = new WeakMap<ValueFlowIndex, WeakMap<ts.Identifier, number>>()

/** The last direct assignment that discards preceding writes even if a loop
 * after it can publish additional values before the read. */
export const localBindingOverwriteBefore = (
  flow: ValueFlowIndex,
  declaration: ts.ParameterDeclaration | ts.VariableDeclaration,
  read: ts.Identifier
): number => {
  if (flow.targetOf(read)?.declaration !== declaration) return -1
  let positions = localOverwritePositions.get(flow)
  if (!positions) localOverwritePositions.set(flow, (positions = new WeakMap()))
  const cached = positions.get(read)
  if (cached !== undefined) return cached
  let position = -1
  const owner = ts.findAncestor(declaration, ts.isFunctionLike)
  if (owner && ts.findAncestor(read, ts.isFunctionLike) === owner && !mayExposeBinding(owner)) {
    const writes = flow
      .writesToDeclaration(declaration)
      .filter(
        (write) => write.slot === 'whole' && !['call-argument', 'super-argument', 'default-parameter', 'rest-argument'].includes(write.edge)
      )
    if (writes.every((write) => ts.findAncestor(write.site, ts.isFunctionLike) === owner)) {
      // A comma operand can replace the binding even when a subsequent
      // short-circuit operand may replace it again before the read.
      position = sequencedBindingStoreOf(flow, read, declaration, false)?.site.pos ?? -1
      for (const write of writes) {
        let expression = write.site
        while (
          ts.isParenthesizedExpression(expression.parent) ||
          (ts.isBinaryExpression(expression.parent) && expression.parent.operatorToken.kind === ts.SyntaxKind.CommaToken)
        )
          expression = expression.parent
        const store = expression.parent
        const initializer =
          ts.isVariableDeclaration(store) && store.initializer === expression && ts.isVariableDeclarationList(store.parent)
            ? store.parent
            : expression
        const declarationList =
          write.edge === 'declaration-initializer' &&
          ts.isVariableDeclaration(expression) &&
          expression.initializer &&
          ts.isVariableDeclarationList(store)
            ? store
            : undefined
        const loopInitializer = declarationList ?? initializer
        const loop = loopInitializer.parent
        if (
          (write.edge === 'identifier-assignment' || declarationList) &&
          ts.isForStatement(loop) &&
          loop.initializer === loopInitializer
        ) {
          const loopPart = ts.findAncestor(read, (node) => node.parent === loop)
          const block = loop.parent
          const later =
            ts.isBlock(block) || ts.isCaseClause(block) || ts.isDefaultClause(block)
              ? ts.findAncestor(read, (node) => node.parent === block)
              : undefined
          if ((loopPart && loopPart !== loopInitializer) || (later && loop.end <= later.pos)) position = Math.max(position, write.site.pos)
          continue
        }
        const statement =
          declarationList && ts.isVariableStatement(declarationList.parent)
            ? declarationList.parent
            : write.edge === 'identifier-assignment' && ts.isExpressionStatement(store) && store.expression === expression
              ? store
              : undefined
        if (!statement || statement.end > read.pos) continue
        const block = statement.parent
        if (!ts.isBlock(block) && !ts.isCaseClause(block) && !ts.isDefaultClause(block)) continue
        const later = ts.findAncestor(read, (node) => node.parent === block)
        if (later && statement.end <= later.pos) position = Math.max(position, write.site.pos)
      }
    }
  }
  positions.set(read, position)
  return position
}

type BranchStatement = ts.SwitchStatement | ts.LabeledStatement | ts.IfStatement | ts.DoStatement
type BranchOverwrite = { readonly statement: BranchStatement | ts.ConditionalExpression; readonly values: readonly ts.Expression[] }
const localBranchOverwrites = new WeakMap<ValueFlowIndex, WeakMap<ts.Identifier, BranchOverwrite | null>>()
const branchesInBlock = new WeakMap<ts.Block, readonly (BranchStatement | ts.ExpressionStatement)[]>()

type CapturedBranchStore = {
  readonly value: ts.Expression
  readonly trailingSets: readonly ts.PropertyAccessExpression[]
}

/** Find stores that complete in the current activation before the sibling return. */
export const capturedBranchStoresBefore = (
  flow: ValueFlowIndex,
  read: ts.Identifier,
  declaration: ts.VariableDeclaration
): readonly CapturedBranchStore[] | null => {
  const statement = outermostErasureOf(read).parent
  if (!ts.isReturnStatement(statement) || !ts.isBlock(statement.parent) || !ts.findAncestor(statement, ts.isFunctionLike)) return null
  if (flow.targetOf(read)?.declaration !== declaration) return null
  const statements = statement.parent.statements
  const index = statements.indexOf(statement)
  const branch = index > 0 ? statements[index - 1] : undefined
  const isLexicalBinding = (identifier: ts.Identifier): boolean => {
    const binding = flow.targetOf(identifier)?.declaration
    return (
      binding != null &&
      binding.getSourceFile() === read.getSourceFile() &&
      (ts.isParameter(binding) ||
        (ts.isVariableDeclaration(binding) && localBindingWritesAreComplete(flow, binding) && !ts.findAncestor(binding, ts.isModuleBlock)))
    )
  }
  // These trailing operations may throw, but on normal completion they
  // cannot run code that replaces the captured value.
  const preservesBinding = (expression: ts.Expression): boolean => {
    const current = unwrapErasedExpression(expression)
    if (ts.isIdentifier(current)) return isLexicalBinding(current)
    if (ts.isLiteralExpression(current)) return true
    if (
      current.kind === ts.SyntaxKind.TrueKeyword ||
      current.kind === ts.SyntaxKind.FalseKeyword ||
      current.kind === ts.SyntaxKind.NullKeyword
    )
      return true
    if (!ts.isBinaryExpression(current)) return false
    if (current.operatorToken.kind === ts.SyntaxKind.CommaToken) return preservesBinding(current.left) && preservesBinding(current.right)
    return (
      current.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      ts.isIdentifier(current.left) &&
      flow.targetOf(current.left)?.declaration !== declaration &&
      isLexicalBinding(current.left) &&
      preservesBinding(current.right)
    )
  }
  const both = (
    first: readonly CapturedBranchStore[] | null,
    second: readonly CapturedBranchStore[] | null
  ): readonly CapturedBranchStore[] | null => (first && second ? [...first, ...second] : null)
  const storesOfExpression = (
    expression: ts.Expression,
    trailingSets: readonly ts.PropertyAccessExpression[]
  ): readonly CapturedBranchStore[] | null => {
    const current = unwrapErasedExpression(expression)
    if (ts.isConditionalExpression(current))
      return both(storesOfExpression(current.whenTrue, trailingSets), storesOfExpression(current.whenFalse, trailingSets))
    if (!ts.isBinaryExpression(current)) return null
    if (current.operatorToken.kind === ts.SyntaxKind.CommaToken) {
      return (
        storesOfExpression(current.right, trailingSets) ??
        (preservesBinding(current.right) ? storesOfExpression(current.left, trailingSets) : null)
      )
    }
    if (current.operatorToken.kind !== ts.SyntaxKind.EqualsToken) return null
    const { left } = current
    if (ts.isIdentifier(left) && flow.targetOf(left)?.declaration === declaration) {
      let value = unwrapErasedExpression(current.right)
      while (ts.isBinaryExpression(value) && value.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
        value = unwrapErasedExpression(value.right)
      }
      return [{ value, trailingSets }]
    }
    if (ts.isIdentifier(left) && isLexicalBinding(left)) return storesOfExpression(current.right, trailingSets)
    if (ts.isPropertyAccessExpression(left) && !ts.isPropertyAccessChain(left) && !ts.isPrivateIdentifier(left.name))
      return storesOfExpression(current.right, [...trailingSets, left])
    return null
  }
  const storesOfStatement = (arm: ts.Statement): readonly CapturedBranchStore[] | null => {
    if (ts.isIfStatement(arm) && arm.elseStatement) return both(storesOfStatement(arm.thenStatement), storesOfStatement(arm.elseStatement))
    const last = ts.isBlock(arm) ? arm.statements.at(-1) : arm
    if (!last) return null
    if (last !== arm) return storesOfStatement(last)
    return ts.isExpressionStatement(last) ? storesOfExpression(last.expression, []) : null
  }
  if (!branch) return null
  const choice = ts.isExpressionStatement(branch) ? unwrapErasedExpression(branch.expression) : null
  return ts.isIfStatement(branch) || (choice && ts.isConditionalExpression(choice)) ? storesOfStatement(branch) : null
}

/** A for loop can reset a reused binding to Number for all of its element reads. */
export const sourceNumericLoopCounter = (
  flow: ValueFlowIndex,
  read: ts.Identifier,
  bindingIsPrivate = false,
  privateModule = false,
  allowNumericStride = false
): { readonly initial: ts.NumericLiteral; readonly ascending: boolean } | null => {
  const binding = flow.targetOf(read)?.declaration
  if (!binding || (!ts.isVariableDeclaration(binding) && !ts.isParameter(binding))) return null
  const owner = ts.findAncestor(read, ts.isFunctionLike)
  if (
    (!owner && (!privateModule || read.getSourceFile() !== binding.getSourceFile())) ||
    ts.findAncestor(binding, ts.isFunctionLike) !== owner ||
    (owner && !bindingIsPrivate && mayExposeBinding(owner))
  )
    return null
  const loop = ts.findAncestor(read, ts.isForStatement)
  if (!loop || !loop.initializer || !loop.incrementor || read.pos < loop.initializer.end) return null
  const initializer = ts.isVariableDeclarationList(loop.initializer)
    ? loop.initializer.declarations.find((declaration) => declaration === binding)
    : unwrapErasedExpression(loop.initializer)
  if (!initializer) return null
  const input = ts.isVariableDeclaration(initializer)
    ? initializer.initializer
    : ts.isBinaryExpression(initializer) &&
        initializer.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
        ts.isIdentifier(initializer.left) &&
        flow.targetOf(initializer.left)?.declaration === binding
      ? initializer.right
      : undefined
  if (!input) return null
  const initial = unwrapErasedExpression(input)
  if (!ts.isNumericLiteral(initial)) return null
  const increment = unwrapErasedExpression(loop.incrementor)
  const unitOperand =
    (ts.isPrefixUnaryExpression(increment) || ts.isPostfixUnaryExpression(increment)) &&
    (increment.operator === ts.SyntaxKind.PlusPlusToken || increment.operator === ts.SyntaxKind.MinusMinusToken)
      ? increment.operand
      : null
  const strideOperand =
    allowNumericStride &&
    ts.isBinaryExpression(increment) &&
    (increment.operatorToken.kind === ts.SyntaxKind.PlusEqualsToken || increment.operatorToken.kind === ts.SyntaxKind.MinusEqualsToken) &&
    ts.isNumericLiteral(unwrapErasedExpression(increment.right))
      ? increment.left
      : null
  const operand = unitOperand ?? strideOperand
  if (!operand || !ts.isIdentifier(operand) || flow.targetOf(operand)?.declaration !== binding) return null
  const ascending = ts.isBinaryExpression(increment)
    ? increment.operatorToken.kind === ts.SyntaxKind.PlusEqualsToken
    : (ts.isPrefixUnaryExpression(increment) || ts.isPostfixUnaryExpression(increment)) &&
      increment.operator === ts.SyntaxKind.PlusPlusToken
  const closed = flow
    .writesToDeclaration(binding)
    .every(
      (write) =>
        write.slot !== 'whole' ||
        write.edge === 'call-argument' ||
        write.edge === 'default-parameter' ||
        write.site === initializer ||
        write.site === increment ||
        (ts.findAncestor(write.site, ts.isFunctionLike) === owner && (write.site.end <= loop.pos || write.site.pos >= loop.end))
    )
  return closed ? { initial, ascending } : null
}

/** A dense, unchanged array is read inside the exact loop that bounds its index. */
export const denseOwnElementRead = (flow: ValueFlowIndex, access: ts.ElementAccessExpression, privateModule = false): boolean => {
  const receiver = unwrapErasedExpression(access.expression)
  const index = unwrapErasedExpression(access.argumentExpression)
  if (!ts.isIdentifier(receiver) || !ts.isIdentifier(index)) return false
  const binding = flow.targetOf(receiver)?.declaration
  const indexBinding = flow.targetOf(index)?.declaration
  const loop = ts.findAncestor(access, ts.isForStatement)
  const owner = ts.findAncestor(access, ts.isFunctionLike)
  if (
    !binding ||
    (!ts.isParameter(binding) && !ts.isVariableDeclaration(binding)) ||
    !indexBinding ||
    !loop?.condition ||
    (!owner && !privateModule) ||
    ts.findAncestor(binding, ts.isFunctionLike) !== owner ||
    ts.findAncestor(loop, ts.isFunctionLike) !== owner ||
    loop.statement.pos > access.pos ||
    access.end > loop.statement.end ||
    flow
      .writesToDeclaration(binding)
      .some(
        (write) =>
          write.slot === 'whole' &&
          write.edge !== 'call-argument' &&
          write.edge !== 'default-parameter' &&
          write.edge !== 'declaration-initializer'
      )
  )
    return false
  const counter = sourceNumericLoopCounter(flow, index, false, privateModule)
  if (!counter?.ascending || Number(counter.initial.text) !== 0) return false
  const condition = unwrapErasedExpression(loop.condition)
  if (!ts.isBinaryExpression(condition) || condition.operatorToken.kind !== ts.SyntaxKind.LessThanToken) return false
  const boundedIndex = unwrapErasedExpression(condition.left)
  const length = unwrapErasedExpression(condition.right)
  return (
    ts.isIdentifier(boundedIndex) &&
    flow.targetOf(boundedIndex)?.declaration === indexBinding &&
    ts.isPropertyAccessExpression(length) &&
    !ts.isPropertyAccessChain(length) &&
    length.name.text === 'length' &&
    ts.isIdentifier(length.expression) &&
    flow.targetOf(length.expression)?.declaration === binding
  )
}

export const sourceNumericLoopIndex = (flow: ValueFlowIndex, read: ts.Identifier): boolean => sourceNumericLoopCounter(flow, read) !== null

/** A preceding loop initialized and updated this local as a Number before
 * the read. A break retains its value and an abrupt completion skips this
 * sibling. An intervening write or a conditional loop does not qualify. */
export const sourceCompletedNumericLoopCounter = (flow: ValueFlowIndex, read: ts.Identifier): boolean => {
  const statement = ts.findAncestor(read, ts.isStatement)
  if (!statement || !ts.isBlock(statement.parent)) return false
  const siblings = statement.parent.statements
  const index = siblings.indexOf(statement)
  const loop = index > 0 ? siblings[index - 1] : undefined
  if (!loop || !ts.isForStatement(loop) || !loop.incrementor) return false
  const increment = unwrapErasedExpression(loop.incrementor)
  if ((!ts.isPrefixUnaryExpression(increment) && !ts.isPostfixUnaryExpression(increment)) || !ts.isIdentifier(increment.operand))
    return false
  const binding = flow.targetOf(read)?.declaration
  if (!binding || flow.targetOf(increment.operand)?.declaration !== binding || !sourceNumericLoopIndex(flow, increment.operand))
    return false
  return flow
    .writesToDeclaration(binding)
    .every((write) => write.slot !== 'whole' || write.site.end <= loop.end || write.site.pos >= read.end)
}

/** Every exit reaching the read supplies a replacement value. */
export const localBranchOverwriteBefore = (
  flow: ValueFlowIndex,
  read: ts.Identifier,
  declaration: ts.VariableDeclaration | ts.ParameterDeclaration
): BranchOverwrite | null => {
  if (flow.targetOf(read)?.declaration !== declaration) return null
  let answers = localBranchOverwrites.get(flow)
  if (!answers) localBranchOverwrites.set(flow, (answers = new WeakMap()))
  const known = answers.get(read)
  if (known !== undefined) return known
  const answer = localBranchOverwriteUncached(flow, read, declaration)
  answers.set(read, answer)
  return answer
}

/** Values on normal completion of only the named arm of a preceding sibling branch. */
export const localBranchArmOverwriteBefore = (
  flow: ValueFlowIndex,
  read: ts.Identifier,
  declaration: ts.VariableDeclaration | ts.ParameterDeclaration,
  branch: ts.IfStatement,
  whenTrue: boolean
): readonly ts.Expression[] | null =>
  flow.targetOf(read)?.declaration === declaration
    ? (localBranchOverwriteUncached(flow, read, declaration, { branch, whenTrue })?.values ?? null)
    : null

/** A publication can precede the complete overwrite or be superseded within one arm. */
export const branchOverwriteDisplacesPublication = (overwrite: BranchOverwrite, publication: ts.Node): boolean => {
  const { statement, values } = overwrite
  if (publication.end <= statement.pos) return true
  if (ts.isDoStatement(statement)) {
    return (
      statement.statement.pos <= publication.pos &&
      publication.end <= statement.statement.end &&
      values.every((value) => publication.end <= value.pos)
    )
  }
  if (ts.isLabeledStatement(statement)) {
    return (
      ts.findAncestor(publication, (node) => node === statement.statement) !== undefined &&
      values.every((value) => publication.end <= value.pos)
    )
  }
  if (!ts.isIfStatement(statement)) return false
  const arm = ts.findAncestor(publication, (node) => node.parent === statement)
  if (!arm || (arm !== statement.thenStatement && arm !== statement.elseStatement)) return false
  const ownValues = values.filter((value) => arm.pos <= value.pos && value.end <= arm.end)
  return ownValues.length > 0 && ownValues.every((value) => publication.end <= value.pos)
}

const localBranchOverwriteUncached = (
  flow: ValueFlowIndex,
  read: ts.Identifier,
  declaration: ts.VariableDeclaration | ts.ParameterDeclaration,
  selectedArm?: { readonly branch: ts.IfStatement; readonly whenTrue: boolean }
): BranchOverwrite | null => {
  const owner = ts.findAncestor(read.parent, ts.isFunctionLike)
  if (!owner || ts.findAncestor(declaration.parent, ts.isFunctionLike) !== owner || mayExposeBinding(owner)) return null
  type Writes = ReturnType<ValueFlowIndex['writesToDeclaration']>
  let writes: Writes | undefined
  const conditionalValues = (choice: ts.ConditionalExpression): readonly ts.Expression[] | null => {
    const stored = (arm: ts.Expression): ts.Expression | null => {
      const expression = unwrapErasedExpression(arm)
      const direct = completedStoreValue(flow, expression, declaration)
      if (direct) return direct
      if (!ts.isBinaryExpression(expression) || expression.operatorToken.kind !== ts.SyntaxKind.CommaToken) return null
      const last = stored(expression.right)
      if (last) return last
      if (writes!.some((write) => expression.right.pos <= write.site.pos && write.site.end <= expression.right.end)) return null
      return stored(expression.left)
    }
    const whenTrue = stored(choice.whenTrue)
    const whenFalse = stored(choice.whenFalse)
    return whenTrue && whenFalse ? [whenTrue, whenFalse] : null
  }
  const conditionalOverwrite = (sequence: ts.BinaryExpression): BranchOverwrite | null => {
    const earlier = [sequence.left]
    while (earlier.length) {
      const previous = unwrapErasedExpression(earlier.pop()!)
      if (ts.isBinaryExpression(previous) && previous.operatorToken.kind === ts.SyntaxKind.CommaToken) {
        earlier.push(previous.left, previous.right)
        continue
      }
      if (!ts.isConditionalExpression(previous)) continue
      writes ??= flow.writesToDeclaration(declaration).filter((write) => write.slot === 'whole' && write.edge !== 'call-argument')
      if (
        writes.some(
          (write) =>
            ts.findAncestor(write.site, ts.isFunctionLike) !== owner ||
            (write.site.pos >= previous.end &&
              write.site.end <= sequence.end &&
              !bindingStoreCompletesAfterRead(write.site, read, sequence))
        )
      )
        return null
      const values = conditionalValues(previous)
      if (values) return { statement: previous, values }
    }
    return null
  }
  for (let child: ts.Node = read; child !== owner; child = child.parent) {
    const sequence = child.parent
    if (
      !selectedArm &&
      ts.isBinaryExpression(sequence) &&
      sequence.operatorToken.kind === ts.SyntaxKind.CommaToken &&
      sequence.right === child
    ) {
      const overwrite = conditionalOverwrite(sequence)
      if (overwrite) return overwrite
    }
  }
  const assignedValue = (step: ts.Statement | undefined): ts.Expression | null => {
    if (!step || !ts.isExpressionStatement(step)) return null
    const expression = unwrapErasedExpression(step.expression)
    return ts.isBinaryExpression(expression) &&
      expression.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      ts.isIdentifier(expression.left) &&
      flow.targetOf(expression.left)?.declaration === declaration
      ? expression.right
      : null
  }
  const ifValues = (statement: ts.IfStatement, branchWrites: Writes, selected?: boolean): readonly ts.Expression[] | null => {
    let conditionValues: readonly ts.Expression[] | null | undefined
    const writesWithin = (step: ts.Statement): boolean =>
      branchWrites.some((write) => step.pos <= write.site.pos && write.site.end <= step.end)
    const endValue = (branch: ts.Statement | undefined): readonly ts.Expression[] | null => {
      if (selected !== undefined && branch && definitelyReturns([branch])) return []
      if (!branch || !writesWithin(branch)) {
        if (conditionValues === undefined) conditionValues = exitValues(statement.expression, branchWrites)
        return conditionValues
      }
      // The inventory has already rejected writes in other activations and
      // dynamic lookup. A trailing sibling cannot replace the local unless
      // it contains an indexed write. If it exits abruptly, it does not
      // reach the subsequent read in this activation.
      let last: ts.Statement | undefined = branch
      if (ts.isBlock(branch)) {
        let index = branch.statements.length - 1
        while (index >= 0 && !writesWithin(branch.statements[index]!)) index--
        last = branch.statements[index]
      }
      if (last && ts.isIfStatement(last)) return ifValues(last, branchWrites)
      if (last && ts.isLabeledStatement(last)) return labeledValues(last, branchWrites)
      if (last && ts.isVariableStatement(last)) {
        const [stored] = last.declarationList.declarations
        return last.declarationList.declarations.length === 1 && stored === declaration && stored.initializer ? [stored.initializer] : null
      }
      if (!last || !ts.isExpressionStatement(last)) return null
      let expression = unwrapErasedExpression(last.expression)
      while (ts.isBinaryExpression(expression) && expression.operatorToken.kind === ts.SyntaxKind.CommaToken) {
        const { left, right } = expression
        const writesOnRight = branchWrites.some((write) => right.pos <= write.site.pos && write.site.end <= right.end)
        expression = unwrapErasedExpression(writesOnRight ? right : left)
      }
      const stored = completedStoreValue(flow, expression, declaration)
      return stored ? [stored] : null
    }
    if (selected !== undefined) return endValue(selected ? statement.thenStatement : statement.elseStatement)
    const whenTrue = endValue(statement.thenStatement)
    const whenFalse = endValue(statement.elseStatement)
    return whenTrue && whenFalse ? [...whenTrue, ...whenFalse] : null
  }
  const exitValues = (expression: ts.Expression, branchWrites: Writes): readonly ts.Expression[] | null => {
    const value = unwrapErasedExpression(expression)
    if (ts.isConditionalExpression(value)) {
      const whenTrue = exitValues(value.whenTrue, branchWrites)
      const whenFalse = exitValues(value.whenFalse, branchWrites)
      return whenTrue && whenFalse ? [...whenTrue, ...whenFalse] : null
    }
    if (ts.isBinaryExpression(value) && value.operatorToken.kind === ts.SyntaxKind.CommaToken) {
      const right = exitValues(value.right, branchWrites)
      if (right) return right
      if (branchWrites.some((write) => value.right.pos <= write.site.pos && write.site.end <= value.right.end)) return null
      return exitValues(value.left, branchWrites)
    }
    const assigned = completedStoreValue(flow, value, declaration)
    return assigned ? [assigned] : null
  }
  const labeledSwitchValues = (
    label: ts.LabeledStatement,
    selection: ts.SwitchStatement,
    branchWrites: Writes
  ): readonly ts.Expression[] | null => {
    const clauses = selection.caseBlock.clauses
    if (!clauses.some(ts.isDefaultClause) || !clauses.at(-1)?.statements.length) return null
    const writesWithin = (node: ts.Node): boolean => branchWrites.some((write) => node.pos <= write.site.pos && write.site.end <= node.end)
    const valuesAtBreak = (exit: ts.BreakStatement): readonly ts.Expression[] | null => {
      for (let child: ts.Node = exit, parent = child.parent; parent !== selection; child = parent, parent = parent.parent) {
        if (ts.isBlock(parent) || ts.isCaseClause(parent) || ts.isDefaultClause(parent)) {
          const index = parent.statements.indexOf(child as ts.Statement)
          for (let at = index - 1; at >= 0; at--) {
            const prior = parent.statements[at]!
            if (ts.isExpressionStatement(prior)) {
              const stored = exitValues(prior.expression, branchWrites)
              if (stored) return stored
            }
            if (writesWithin(prior)) return null
          }
        } else if (ts.isIfStatement(parent) && (child === parent.thenStatement || child === parent.elseStatement)) {
          const stored = exitValues(parent.expression, branchWrites)
          if (stored) return stored
          if (writesWithin(parent.expression)) return null
        } else if (ts.isIterationStatement(parent, false) && writesWithin(parent)) return null
        else if (ts.isTryStatement(parent)) return null
      }
      return null
    }
    const results: ts.Expression[] = []
    const collect = (node: ts.Node): boolean => {
      if (ts.isFunctionLike(node)) return true
      if (ts.isTryStatement(node) && node.finallyBlock) return false
      if (!ts.isBreakStatement(node)) return ts.forEachChild(node, (child) => !collect(child) || undefined) !== true
      const target = node.label
        ? ts.findAncestor(node.parent, (candidate) => ts.isLabeledStatement(candidate) && candidate.label.text === node.label!.text)
        : ts.findAncestor(node.parent, (candidate) => ts.isSwitchStatement(candidate) || ts.isIterationStatement(candidate, false))
      if (target !== label && target !== selection) return true
      const stored = valuesAtBreak(node)
      if (!stored) return false
      results.push(...stored)
      return true
    }
    for (const clause of clauses) {
      const last = clause.statements.at(-1)
      if (last && !ts.isBreakStatement(last) && !ts.isReturnStatement(last) && !ts.isThrowStatement(last)) {
        if (clause !== clauses.at(-1)) return null
        let exitValue: readonly ts.Expression[] | null = null
        for (let index = clause.statements.length - 1; index >= 0; index--) {
          const prior = clause.statements[index]!
          if (ts.isExpressionStatement(prior)) exitValue = exitValues(prior.expression, branchWrites)
          if (exitValue || writesWithin(prior)) break
        }
        if (!exitValue) return null
        results.push(...exitValue)
      }
      if (!collect(clause)) return null
    }
    return results.length > 0 ? results : null
  }
  const labeledValues = (statement: ts.LabeledStatement, branchWrites: Writes): readonly ts.Expression[] | null => {
    const body = statement.statement
    if (ts.isSwitchStatement(body)) return labeledSwitchValues(statement, body, branchWrites)
    if (!ts.isBlock(body)) return null
    const storesAtExit = (step: ts.Statement | undefined): readonly ts.Expression[] | null =>
      step && ts.isExpressionStatement(step) ? exitValues(step.expression, branchWrites) : null
    const last = storesAtExit(body.statements.at(-1))
    if (!last) return null
    const results = [...last]
    const validate = (node: ts.Node): boolean => {
      if (ts.isFunctionLike(node)) return true
      if (ts.isTryStatement(node) && node.finallyBlock) return false
      if (!ts.isBreakStatement(node) || node.label?.text !== statement.label.text)
        return ts.forEachChild(node, (child) => !validate(child) || undefined) !== true
      const list = node.parent
      if (!ts.isBlock(list) && !ts.isCaseClause(list) && !ts.isDefaultClause(list)) return false
      const previous = storesAtExit(list.statements[list.statements.indexOf(node) - 1])
      if (!previous) return false
      results.push(...previous)
      return true
    }
    return validate(body) ? results : null
  }
  const values = (statement: ts.SwitchStatement, writes: Writes): readonly ts.Expression[] | null => {
    const clauses = statement.caseBlock.clauses
    if (!clauses.some(ts.isDefaultClause) || !clauses.at(-1)?.statements.length) return null
    const results: ts.Expression[] = []
    for (const clause of clauses) {
      let last: readonly ts.Expression[] | null = null
      for (const step of clause.statements) {
        if (ts.isSwitchStatement(step)) {
          last = values(step, writes)
          if (last === null) return null
        } else if (ts.isExpressionStatement(step)) {
          const assigned = assignedValue(step)
          if (assigned) last = [assigned]
          else if (writes.some((write) => write.site.pos >= step.pos && write.site.end <= step.end)) return null
        } else if (ts.isVariableStatement(step)) {
          const [stored] = step.declarationList.declarations
          if (step.declarationList.declarations.length !== 1 || stored !== declaration || !stored.initializer) return null
          last = [stored.initializer]
        } else if (ts.isBreakStatement(step) && !step.label && step === clause.statements.at(-1)) {
          if (!last) return null
        } else return null
      }
      if (clause.statements.length !== 0 && last === null) return null
      if (last !== null) results.push(...last)
    }
    return results
  }
  const completedDoValue = (loop: ts.DoStatement, writes: Writes): readonly ts.Expression[] | null => {
    const tail = ts.isBlock(loop.statement) ? loop.statement.statements.at(-1) : loop.statement
    if (
      !tail ||
      !ts.isExpressionStatement(tail) ||
      writes.some((write) => loop.expression.pos <= write.site.pos && write.site.end <= loop.expression.end)
    )
      return null
    const stored = exitValues(tail.expression, writes)
    if (!stored) return null
    const canSkipTail = (node: ts.Node): boolean => {
      if (ts.isFunctionLike(node)) return false
      return (
        ts.isBreakStatement(node) ||
        ts.isContinueStatement(node) ||
        ts.forEachChild(node, (child) => canSkipTail(child) || undefined) === true
      )
    }
    // This loop enters its body at least once. Only normal exits after the
    // tail store reach the subsequent read with that stored value.
    return canSkipTail(loop.statement) ? null : stored
  }
  for (let child: ts.Node = read; child !== owner; child = child.parent) {
    const block = child.parent
    if ((!ts.isBlock(block) && !ts.isCaseClause(block) && !ts.isDefaultClause(block)) || !ts.isStatement(child)) continue
    let branches = ts.isBlock(block) ? branchesInBlock.get(block) : undefined
    if (!branches) {
      branches = block.statements.filter(
        (step): step is BranchStatement | ts.ExpressionStatement =>
          ts.isSwitchStatement(step) ||
          ts.isLabeledStatement(step) ||
          ts.isIfStatement(step) ||
          ts.isDoStatement(step) ||
          (ts.isExpressionStatement(step) && ts.isConditionalExpression(unwrapErasedExpression(step.expression)))
      )
      if (ts.isBlock(block)) branchesInBlock.set(block, branches)
    }
    for (let index = branches.length - 1; index >= 0; index--) {
      const statement = branches[index]!
      if (statement.end > child.pos) continue
      if (selectedArm && statement !== selectedArm.branch) continue
      if (writes === undefined) {
        writes = flow.writesToDeclaration(declaration).filter((write) => write.slot === 'whole' && write.edge !== 'call-argument')
        if (writes.some((write) => ts.findAncestor(write.site, ts.isFunctionLike) !== owner)) return null
      }
      const nestedLoop =
        ts.isIterationStatement(child, false) ||
        ts.findAncestor(read, (node) => node === child || ts.isIterationStatement(node, false)) !== child
      const end = nestedLoop ? block.end : child.end
      if (
        writes.some(
          (write) =>
            write.site.pos >= statement.end &&
            write.site.end <= end &&
            (nestedLoop || !bindingStoreCompletesAfterRead(write.site, read, block))
        )
      )
        break
      if (ts.isExpressionStatement(statement)) {
        const choice = unwrapErasedExpression(statement.expression)
        if (!ts.isConditionalExpression(choice)) continue
        const stored = conditionalValues(choice)
        if (stored) return { statement: choice, values: stored }
        continue
      }
      const stored = ts.isSwitchStatement(statement)
        ? values(statement, writes)
        : ts.isIfStatement(statement)
          ? ifValues(statement, writes, selectedArm?.whenTrue)
          : ts.isDoStatement(statement)
            ? completedDoValue(statement, writes)
            : labeledValues(statement, writes)
      if (stored !== null) return { statement, values: stored }
    }
  }
  return null
}

export const switchPublicationCannotReach = (site: ts.Node, read: ts.Expression, owner: ts.Node, binding?: ts.Node): boolean => {
  for (let clause: ts.Node = site.parent; clause && clause !== owner && !ts.isFunctionLike(clause); clause = clause.parent) {
    if (!ts.isCaseClause(clause) && !ts.isDefaultClause(clause)) continue
    if (!clause.statements.some((statement) => statement.pos <= site.pos && site.end <= statement.end)) continue
    const cases = clause.parent
    const readClause = ts.findAncestor(read.parent, (node) => node.parent === cases)
    if (
      !readClause ||
      (!ts.isCaseClause(readClause) && !ts.isDefaultClause(readClause)) ||
      !readClause.statements.some((statement) => statement.pos <= read.pos && read.end <= statement.end)
    )
      continue
    const from = cases.clauses.indexOf(clause)
    const to = cases.clauses.indexOf(readClause)
    if (from < 0 || to < 0 || from === to) continue
    if (ts.findAncestor(cases, (node) => node === owner || ts.isIterationStatement(node, false) || ts.isFunctionLike(node)) !== owner) {
      // A loop can revisit the switch, but a declaration in the same
      // statement list executes before every entry to it.
      if (!binding || !ts.isVariableDeclaration(binding) || !ts.isIdentifier(binding.name) || !binding.initializer) continue
      const initial = unwrapErasedExpression(binding.initializer)
      const source =
        ts.isPropertyAccessExpression(initial) && !ts.isPropertyAccessChain(initial) ? unwrapErasedExpression(initial.expression) : initial
      const selection = cases.parent
      const reset = binding.parent.parent
      if (
        !ts.isIdentifier(source) ||
        source.text === binding.name.text ||
        !ts.isVariableStatement(reset) ||
        !ts.isBlock(selection.parent) ||
        reset.parent !== selection.parent ||
        reset.end > selection.pos ||
        mayExposeBinding(owner)
      )
        continue
    }
    // A nested switch does not let an assignment leave its enclosing
    // clause and revisit an earlier clause of the outer switch.
    if (to < from) return true
    if (
      cases.clauses.slice(from, to).some(({ statements }) => {
        const last = statements.at(-1)
        return definitelyReturns(statements) || (last !== undefined && ts.isBreakStatement(last))
      })
    )
      return true
  }
  return false
}

/** Complete values bound to a local cell. Iteration projects elements from
 * its recorded source through the caller's closed iterator/content authority;
 * the iterable itself is never substituted for an element value. */
const bindingValuesOf = (
  flow: ValueFlowIndex,
  declaration: ts.VariableDeclaration,
  iterationValuesAt?: (source: ts.Expression) => readonly ts.Expression[] | null,
  sourceGlobalClosed = false,
  read?: ts.Identifier
): readonly ts.Expression[] | null => {
  const writes = flow.writesToDeclaration(declaration).filter((write) => write.slot === 'whole')
  if (writes.length === 0) return null
  if (
    !sourceGlobalClosed &&
    !localBindingWritesAreComplete(flow, declaration) &&
    !writes.some((write) => write.iterationOrigin !== undefined)
  )
    return null
  const list = declaration.parent
  if (
    ts.isVariableDeclarationList(list) &&
    (ts.getCombinedNodeFlags(list) & ts.NodeFlags.BlockScoped) === 0 &&
    !ts.isExternalModule(declaration.getSourceFile()) &&
    !ts.findAncestor(declaration, ts.isFunctionLike) &&
    !sourceCommonJsScopeIsClosed(flow, declaration.getSourceFile()) &&
    !sourceGlobalClosed
  )
    return null
  const owner = read && ts.findAncestor(declaration, ts.isFunctionLike)
  const body = owner && 'body' in owner && owner.body && ts.isBlock(owner.body) ? owner.body : undefined
  const statement =
    body && read && ts.findAncestor(read, ts.isFunctionLike) === owner ? ts.findAncestor(read, (node) => node.parent === body) : undefined
  const branchOverwrite = statement && read ? localBranchOverwriteBefore(flow, read, declaration) : null
  if (branchOverwrite) return branchOverwrite.values
  const loopEntry = read && doLoopEntryBindingValuesOf(flow, read, declaration)
  if (loopEntry) return loopEntry
  // Even when a conditional store prevents selecting one exact value, the
  // last unconditional store in the read's block chain kills older values.
  const replacedThrough = statement && read ? localBindingOverwriteBefore(flow, declaration, read) : -1
  const values: ts.Expression[] = []
  let reachedWrite = false
  for (const write of writes) {
    // Across top-level statements of a single activation there is no
    // backwards control flow. Writes from nested callables may run early.
    if (
      statement &&
      (write.site.pos < replacedThrough ||
        write.site.pos >= statement.end ||
        (read && owner && localWriteEndsInExitBeforeRead(write.site, read, owner)) ||
        (read &&
          owner &&
          statement.pos <= write.site.pos &&
          (bindingStoreCompletesAfterRead(write.site, read, owner, replacedThrough) ||
            loopPublicationCannotReach(flow, declaration, write.site, read, owner) ||
            switchPublicationCannotReach(write.site, read, owner, declaration)))) &&
      ts.findAncestor(write.site, ts.isFunctionLike) === owner
    )
      continue
    reachedWrite = true
    if (LOCAL_WRITES.has(write.edge) && write.value !== null) values.push(write.value)
    else if (write.edge === 'compound-assignment') {
      const compound = primitiveCompoundStoreOf(write.site)
      if (compound === null) return null
      values.push(compound)
    } else if (write.edge === 'iteration-binding' && write.iterationOrigin?.mode === 'values' && !write.iterationOrigin.asynchronous) {
      const iterated = iterationValuesAt?.(write.iterationOrigin.source)
      if (iterated === undefined || iterated === null) return null
      values.push(...iterated)
    } else return null
  }
  return reachedWrite ? values : null
}

export const localBindingValuesOf = (
  flow: ValueFlowIndex,
  declaration: ts.VariableDeclaration,
  iterationValuesAt?: (source: ts.Expression) => readonly ts.Expression[] | null
): readonly ts.Expression[] | null => bindingValuesOf(flow, declaration, iterationValuesAt)

const functionLocalBindings = new WeakMap<ts.VariableDeclaration, boolean>()
const functionLocalValues = new WeakMap<
  ValueFlowIndex,
  WeakMap<ts.VariableDeclaration, WeakMap<ts.Node, readonly ts.Expression[] | null>>
>()

/** Source queries can retain a closed Script var through the same writer
 * inventory as locals. The exact global integrity receipt is carried by the
 * active ledger and must survive its final mutation-census discharge.
 * @semanticCategory generic-primitive
 */
export const sourceBindingValuesOf = (
  checker: ts.TypeChecker,
  flow: ValueFlowIndex,
  declaration: ts.VariableDeclaration,
  iterationValuesAt?: (source: ts.Expression) => readonly ts.Expression[] | null,
  read?: ts.Identifier
): readonly ts.Expression[] | null => {
  if (iterationValuesAt)
    return bindingValuesOf(flow, declaration, iterationValuesAt, sourceGlobalVariableBindingIsClosed(checker, flow, declaration), read)
  let local = functionLocalBindings.get(declaration)
  if (local === undefined) {
    local = ts.findAncestor(declaration, ts.isFunctionLike) !== undefined
    functionLocalBindings.set(declaration, local)
  }
  // Globals must record their integrity receipt at every use. An ordinary
  // function-local inventory needs only the indexed writes and read site.
  if (!local) return bindingValuesOf(flow, declaration, undefined, sourceGlobalVariableBindingIsClosed(checker, flow, declaration), read)
  let bindings = functionLocalValues.get(flow)
  if (!bindings) functionLocalValues.set(flow, (bindings = new WeakMap()))
  let valuesByRead = bindings.get(declaration)
  if (!valuesByRead) bindings.set(declaration, (valuesByRead = new WeakMap()))
  const site = read ?? declaration
  const cached = valuesByRead.get(site)
  if (cached !== undefined) return cached
  const values = bindingValuesOf(flow, declaration, undefined, false, read)
  valuesByRead.set(site, values)
  return values
}

/**
 * Whether `read` can observe the `undefined` a `let`/`var` with no initializer
 * binds before its first write -- a value none of its writes produce.
 *
 * The checker's definite-assignment analysis covers one function body, so a
 * read there is proven written; a read from any other body (a module helper,
 * a closure) is not. A lazily-loaded module binding -- `let codec: Codec`
 * then `if (!codec) codec = load()` in a function -- reads exactly that `undefined`: a value set built
 * from the writes alone proved `!codec` false and deleted the loader. Same
 * owner rule as the storage carrier's (`representation/unassigned-binding-cells.ts`).
 */
export const bindingReadMayPrecedeFirstWrite = (declaration: ts.VariableDeclaration, read: ts.Node): boolean => {
  if (declaration.initializer !== undefined || !ts.isIdentifier(declaration.name)) return false
  const list = declaration.parent
  if (!ts.isVariableDeclarationList(list) || ts.isForInStatement(list.parent) || ts.isForOfStatement(list.parent)) return false
  if (declaration.getSourceFile().isDeclarationFile || (ts.getCombinedModifierFlags(declaration) & ts.ModifierFlags.Ambient) !== 0)
    return false
  // Definite assignment permits a same-frame read before the first
  // assignment when the annotation itself admits undefined.
  if (
    declaration.type &&
    (declaration.type.kind === ts.SyntaxKind.UndefinedKeyword ||
      (ts.isUnionTypeNode(declaration.type) && declaration.type.types.some((type) => type.kind === ts.SyntaxKind.UndefinedKeyword)))
  )
    return true
  return ts.findAncestor(read.parent, ts.isFunctionLike) !== ts.findAncestor(declaration, ts.isFunctionLike)
}

/**
 * The expressions an expression's value can come from, or `null` when some
 * binding on the way has a writer this layer cannot enumerate.
 *
 * A completed store at the read position comes first. Otherwise bindings
 * open through a local's whole writes or a parameter's closed callers.
 * Conditional and short-circuit operators pass either operand on. Whatever
 * else is reached is a leaf, and the caller classifies it -- by its syntax,
 * or by a checker type that is not `any`. So a receiver the checker leaves
 * untyped can still be attributed through the values that actually reach it.
 * A binding with no writes contributes nothing: it only ever holds
 * `undefined`. `stop` makes a value a leaf without opening it, for a caller
 * whose checker type already answers.
 */
export const valueLeavesOf = (
  flow: ValueFlowIndex,
  expression: ts.Expression,
  authority: Pick<OriginAuthority, 'parameterValuesOf' | 'bindingValuesOf'>,
  stop?: (value: ts.Expression) => boolean
): readonly ts.Expression[] | null => {
  const leaves: ts.Expression[] = []
  const seen = new Set<ts.Node>()
  const visit = (node: ts.Expression): boolean => {
    const value = unwrapErasedExpression(node)
    if (seen.has(value)) return true
    seen.add(value)
    if (stop?.(value)) {
      leaves.push(value)
      return true
    }
    if (ts.isConditionalExpression(value)) return visit(value.whenTrue) && visit(value.whenFalse)
    if (ts.isBinaryExpression(value)) {
      const operator = value.operatorToken.kind
      if (
        operator === ts.SyntaxKind.BarBarToken ||
        operator === ts.SyntaxKind.QuestionQuestionToken ||
        operator === ts.SyntaxKind.AmpersandAmpersandToken
      )
        return visit(value.left) && visit(value.right)
      const forwarded = forwardedBinaryResultOf(value)
      if (forwarded) return visit(forwarded)
    }
    if (ts.isIdentifier(value)) {
      const declaration = flow.targetOf(value)?.declaration
      if (declaration && (ts.isParameter(declaration) || ts.isVariableDeclaration(declaration))) {
        const owner = ts.findAncestor(value, ts.isFunctionLike)
        if (owner && isStrictContext(owner, flow.buildIsStrict)) {
          const stored = sequencedBindingValueOf(flow, value, declaration) ?? dominatingBindingValueOf(flow, value, declaration)
          if (stored !== null && stored !== value) return visit(stored)
        }
      }
      if (declaration && ts.isParameter(declaration)) {
        const values = authority.parameterValuesOf(declaration)
        return values !== null && values.every(visit)
      }
      if (declaration && ts.isVariableDeclaration(declaration) && ts.isIdentifier(declaration.name)) {
        const values = authority.bindingValuesOf(declaration)
        return values !== null && values.every(visit)
      }
    }
    leaves.push(value)
    return true
  }
  return visit(expression) ? leaves : null
}

/** A narrow nomination for an exact absence proof on the earlier Get. */
export const returnedObjectTestsMemberSnapshotAbsence = (access: ts.PropertyAccessExpression, checker: ts.TypeChecker): boolean => {
  const expression = outermostErasureOf(access)
  const compare = expression.parent
  if (!ts.isVariableDeclaration(compare) || compare.initializer !== expression || !ts.isIdentifier(compare.name)) return false
  const list = compare.parent
  if (!ts.isVariableDeclarationList(list) || list.declarations.length !== 1) return false
  const statement = list.parent
  if (!ts.isVariableStatement(statement) || !ts.isBlock(statement.parent)) return false
  const statements = statement.parent.statements
  const returned = statements[statements.indexOf(statement) + 1]
  if (!returned || !ts.isReturnStatement(returned) || !returned.expression) return false
  const result = unwrapErasedExpression(returned.expression)
  if (!ts.isObjectLiteralExpression(result)) return false
  const symbol = checker.getSymbolAtLocation(compare.name)
  if (!symbol) return false
  return result.properties.some((entry) => {
    if (!ts.isPropertyAssignment(entry) || !ts.isConditionalExpression(entry.initializer)) return false
    const { condition } = entry.initializer
    if (
      !ts.isBinaryExpression(condition) ||
      (condition.operatorToken.kind !== ts.SyntaxKind.EqualsEqualsEqualsToken &&
        condition.operatorToken.kind !== ts.SyntaxKind.ExclamationEqualsEqualsToken)
    )
      return false
    const read = ts.isIdentifier(condition.left) ? condition.left : condition.right
    const absent = read === condition.left ? condition.right : condition.left
    return (
      ts.isIdentifier(read) &&
      checker.getSymbolAtLocation(read) === symbol &&
      ts.isVoidExpression(absent) &&
      ts.isNumericLiteral(unwrapErasedExpression(absent.expression))
    )
  })
}
