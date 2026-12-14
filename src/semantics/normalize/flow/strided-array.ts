import ts from '#typescript'
import type { ValueFlowIndex } from './model.js'
import { isStrictContext } from '../producers/shared.js'
import { unwrapErasedExpression } from '../producers/erasure.js'
import { sourceCommonJsScopeIsClosed } from './source-commonjs-exports.js'

export interface StridedArray {
  readonly lanes: ReadonlyMap<ts.ElementAccessExpression, number>
  readonly reads: readonly ts.ElementAccessExpression[]
  readonly writes: readonly ts.Expression[]
  readonly clears: readonly ts.Expression[]
  readonly initializers: readonly ts.VariableDeclaration[]
  readonly counters: readonly ts.VariableDeclaration[]
}

const isZero = (node: ts.Node | undefined): boolean => !!node && ts.isNumericLiteral(node) && node.text === '0'
const assignment = (node: ts.Node | undefined): ts.BinaryExpression | null =>
  node && ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken ? node : null

/** A private flat queue appends complete power-of-two records and drains a
 * snapshot of its length. Each drain iteration reads and clears one record.
 * The last exactly representable consecutive Number index is aligned to the
 * record size. The drain tests a strict upper bound before reading it. */
export const stridedArrayOf = (flow: ValueFlowIndex, root: ts.ArrayLiteralExpression): StridedArray | null => {
  const binding = root.parent
  if (
    !binding ||
    !ts.isVariableDeclaration(binding) ||
    binding.initializer !== root ||
    !ts.isIdentifier(binding.name) ||
    root.elements.length
  )
    return null
  const ownerScope = ts.findAncestor(binding, ts.isFunctionLike)
  const file = binding.getSourceFile()
  if (ownerScope && !('body' in ownerScope)) return null
  if (!ownerScope && !sourceCommonJsScopeIsClosed(flow, file)) return null
  const scope = ownerScope ? ownerScope.body : file
  if (!scope || binding.parent.parent.parent !== scope || !isStrictContext(binding, flow.buildIsStrict)) return null
  if (flow.writesToDeclaration(binding).some((write) => write.slot === 'whole' && write.site !== binding)) return null

  const declaration = (node: ts.Node): ts.Node | undefined =>
    ts.isIdentifier(node) ? (flow.targetOf(node)?.declaration ?? undefined) : undefined
  const mentions = (node: ts.VariableDeclaration): readonly ts.Expression[] =>
    flow.referencesToDeclaration(node).filter((use) => use !== node.name)
  const accesses: ts.ElementAccessExpression[] = []
  for (const use of mentions(binding)) {
    if (!ts.isElementAccessExpression(use.parent) || use.parent.expression !== use || ts.isElementAccessChain(use.parent)) return null
    accesses.push(use.parent)
  }
  const reads = accesses.filter((access) => !assignment(access.parent) || assignment(access.parent)?.left !== access)
  if (reads.length < 2 || (reads.length & (reads.length - 1)) !== 0 || accesses.length !== 3 * reads.length) return null
  const loop = ts.findAncestor(reads[0], ts.isForStatement)
  if (!loop || !ts.isBlock(loop.statement) || loop.incrementor || !loop.initializer || !ts.isVariableDeclarationList(loop.initializer))
    return null
  const [limit, cursor] = loop.initializer.declarations
  if (
    loop.initializer.declarations.length !== 2 ||
    !limit?.initializer ||
    !cursor?.initializer ||
    !ts.isIdentifier(limit.name) ||
    !ts.isIdentifier(cursor.name) ||
    !ts.isIdentifier(limit.initializer)
  )
    return null
  const producer = declaration(limit.initializer)
  if (
    !producer ||
    !ts.isVariableDeclaration(producer) ||
    !isZero(producer.initializer) ||
    !ts.isVariableDeclarationList(binding.parent) ||
    !ts.isVariableStatement(binding.parent.parent) ||
    !ts.isVariableDeclarationList(producer.parent) ||
    !ts.isVariableStatement(producer.parent.parent) ||
    producer.parent.parent.parent !== scope ||
    flow.writesToDeclaration(producer).some((write) => write.edge === 'declaration-initializer' && write.site !== producer)
  )
    return null
  let reset = assignment(unwrapErasedExpression(cursor.initializer))
  while (reset && declaration(reset.left) !== producer) reset = assignment(unwrapErasedExpression(reset.right))
  if (!reset || !isZero(reset.right)) return null
  const condition = loop.condition && unwrapErasedExpression(loop.condition)
  if (
    !condition ||
    !ts.isBinaryExpression(condition) ||
    condition.operatorToken.kind !== ts.SyntaxKind.LessThanToken ||
    declaration(condition.left) !== cursor ||
    declaration(condition.right) !== limit ||
    mentions(limit).some((use) => use !== condition.right)
  )
    return null

  const increment = (access: ts.ElementAccessExpression, counter: ts.VariableDeclaration): ts.Identifier | null => {
    const index = access.argumentExpression
    return ts.isPostfixUnaryExpression(index) &&
      index.operator === ts.SyntaxKind.PlusPlusToken &&
      ts.isIdentifier(index.operand) &&
      declaration(index.operand) === counter
      ? index.operand
      : null
  }
  const lanes = new Map<ts.ElementAccessExpression, number>()
  const clears: ts.Expression[] = []
  const cursorUses = new Set<ts.Node>([condition.left])
  for (let lane = 0; lane < reads.length; lane++) {
    const load = loop.statement.statements[2 * lane]
    const clear = loop.statement.statements[2 * lane + 1]
    if (
      !load ||
      !ts.isVariableStatement(load) ||
      load.declarationList.declarations.length !== 1 ||
      !clear ||
      !ts.isExpressionStatement(clear)
    )
      return null
    const entry = load.declarationList.declarations[0]!
    const access = entry.initializer
    const store = assignment(clear.expression)
    if (
      !ts.isIdentifier(entry.name) ||
      !access ||
      !ts.isElementAccessExpression(access) ||
      !reads.includes(access) ||
      declaration(access.argumentExpression) !== cursor ||
      !store ||
      store.right.kind !== ts.SyntaxKind.NullKeyword ||
      !ts.isElementAccessExpression(store.left) ||
      !accesses.includes(store.left)
    )
      return null
    const step = increment(store.left, cursor)
    if (!step) return null
    cursorUses.add(access.argumentExpression)
    cursorUses.add(step)
    lanes.set(access, lane)
    lanes.set(store.left, lane)
    clears.push(store.right)
  }
  if (mentions(cursor).some((use) => !cursorUses.has(use))) return null

  const pending = accesses.filter((access) => !lanes.has(access))
  const owner = ts.findAncestor(pending[0], ts.isFunctionDeclaration)
  if (!owner?.body || !isStrictContext(owner, flow.buildIsStrict)) return null
  const producerUses = new Set<ts.Node>([limit.initializer, reset.left])
  const writes: ts.Expression[] = []
  for (let lane = 0; lane < reads.length; lane++) {
    const statement = owner.body.statements[lane]
    const store = statement && ts.isExpressionStatement(statement) ? assignment(statement.expression) : null
    if (
      !store ||
      !ts.isElementAccessExpression(store.left) ||
      !pending.includes(store.left) ||
      !ts.isIdentifier(store.right) ||
      !owner.parameters.some((parameter) => declaration(store.right) === parameter)
    )
      return null
    const step = increment(store.left, producer)
    if (!step) return null
    producerUses.add(step)
    lanes.set(store.left, lane)
    writes.push(store.right)
  }
  if (mentions(producer).some((use) => !producerUses.has(use))) return null
  // Only an otherwise complete layout needs the enclosing-scope walk.
  const dynamic = (node: ts.Node): boolean =>
    ts.isWithStatement(node) || (ts.isIdentifier(node) && node.text === 'eval') || ts.forEachChild(node, dynamic) === true
  if (dynamic(ownerScope ?? scope)) return null
  return {
    lanes,
    reads: [...reads].sort((left, right) => left.pos - right.pos),
    writes,
    clears,
    initializers: [binding, producer],
    counters: [producer, limit, cursor]
  }
}

/** Project an indexed read in a zero-based loop over the same array's length.
 * The loop bound keeps the cursor and offsets in the exact integer range. */
export const stridedArrayReadOf = (
  flow: ValueFlowIndex,
  access: ts.ElementAccessExpression
): { readonly width: number; readonly lane: number } | null => {
  const declaration = (node: ts.Node): ts.Node | undefined =>
    ts.isIdentifier(node) ? (flow.targetOf(node)?.declaration ?? undefined) : undefined
  const loop = ts.findAncestor(access, ts.isForStatement)
  if (!loop?.initializer || !ts.isVariableDeclarationList(loop.initializer) || !loop.condition || !loop.incrementor) return null
  if (access.pos < loop.statement.pos || access.end > loop.statement.end) return null
  const index = unwrapErasedExpression(access.argumentExpression)
  const offset = ts.isBinaryExpression(index) && index.operatorToken.kind === ts.SyntaxKind.PlusToken ? index : null
  const cursor = offset ? unwrapErasedExpression(offset.left) : index
  const amount = offset && unwrapErasedExpression(offset.right)
  if (amount && !ts.isNumericLiteral(amount)) return null
  const lane = amount ? Number(amount.text) : 0
  const counter = declaration(cursor)
  const receiver = declaration(unwrapErasedExpression(access.expression))
  const owner = ts.findAncestor(loop, ts.isFunctionLike)
  if (
    !owner ||
    !receiver ||
    (!ts.isVariableDeclaration(receiver) && !ts.isParameter(receiver)) ||
    ts.findAncestor(receiver, ts.isFunctionLike) !== owner ||
    ts.findAncestor(access, ts.isFunctionLike) !== owner
  )
    return null
  if (!counter || !ts.isVariableDeclaration(counter) || !loop.initializer.declarations.includes(counter) || !isZero(counter.initializer))
    return null
  const increment = unwrapErasedExpression(loop.incrementor)
  if (
    !ts.isBinaryExpression(increment) ||
    increment.operatorToken.kind !== ts.SyntaxKind.PlusEqualsToken ||
    declaration(increment.left) !== counter ||
    !ts.isNumericLiteral(increment.right)
  )
    return null
  const width = Number(increment.right.text)
  // At maximum length an append may throw after storing a prefix. A
  // capacity aligned to the width prevents that prefix from unaligning a
  // later concatenation that copies this array's indexed elements.
  const maximumLength = 2 ** 32 - 1
  if (!Number.isSafeInteger(width) || width < 2 || maximumLength % width !== 0 || !Number.isSafeInteger(lane) || lane < 0 || lane >= width)
    return null
  const test = unwrapErasedExpression(loop.condition)
  if (
    !ts.isBinaryExpression(test) ||
    test.operatorToken.kind !== ts.SyntaxKind.LessThanToken ||
    declaration(test.left) !== counter ||
    !ts.isPropertyAccessExpression(test.right) ||
    ts.isPropertyAccessChain(test.right) ||
    test.right.name.text !== 'length' ||
    declaration(unwrapErasedExpression(test.right.expression)) !== receiver
  )
    return null
  const writesAcrossLoop = (write: ReturnType<ValueFlowIndex['writesToDeclaration']>[number]): boolean =>
    write.slot === 'whole' &&
    write.edge !== 'call-argument' &&
    write.edge !== 'default-parameter' &&
    (ts.findAncestor(write.site, ts.isFunctionLike) !== owner || (write.site.pos >= loop.pos && write.site.end <= loop.end))
  if (flow.writesToDeclaration(counter).some((write) => writesAcrossLoop(write) && write.site !== counter && write.site !== increment))
    return null
  if (flow.writesToDeclaration(receiver).some(writesAcrossLoop)) return null
  return { width, lane }
}
