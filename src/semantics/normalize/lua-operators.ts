import { dirname, relative } from 'node:path'
import ts from '#typescript'
import { isAmbientDeclaration } from '../ambient.js'
import { luaArityMatches, type LuaIteration, luaTableOperators, luaOperators, type LuaOperator } from '../model/lua-operators.js'

export interface LuaExtensionDiagnostic {
  readonly fileName: string
  readonly start: number
  readonly length: number
  readonly name?: string
  readonly target?: string
  readonly kind:
    | 'invalidVarargUse'
    | 'unsupportedForTarget'
    | 'invalidCallExtensionUse'
    | 'invalidMethodCallExtensionUse'
    | 'unsupportedBuiltinOptionalCall'
    | 'invalidSpreadInCallExtension'
    | 'invalidMultiFunctionUse'
    | 'invalidMultiReturnAccess'
    | 'cannotAssignToNodeOfKind'
    | 'invalidMultiIterableWithoutDestructuring'
    | 'invalidMultiFunctionReturnType'
    | 'invalidRangeUse'
    | 'invalidRangeControlVariable'
    | 'invalidPairsIterableWithoutDestructuring'
}
export { brand as luaExtensionBrand }
function brand(checker: ts.TypeChecker, type: ts.Type, at: ts.Node) {
  const marker = checker.getPropertyOfType(type, '__tstlExtension')
  const literal = marker && checker.getTypeOfSymbolAtLocation(marker, at)
  return literal?.isStringLiteral() ? literal.value : undefined
}
function operatorOf(checker: ts.TypeChecker, callee: ts.Expression): LuaOperator | undefined {
  return operatorBrand(brand(checker, checker.getNonNullableType(checker.getTypeAtLocation(callee)), callee))
}
function operatorBrand(literal: string | undefined): LuaOperator | undefined {
  if (!literal) return
  if (literal === 'RangeFunction') return { name: literal, method: false }
  const method = literal.endsWith('Method')
  const key = method ? literal.slice(0, -6) : literal
  if (!Object.hasOwn(luaOperators, key) && !Object.hasOwn(luaTableOperators, key)) return
  return { name: key as LuaOperator['name'], method }
}
export function luaVarargPayload(checker: ts.TypeChecker, type: ts.IntersectionType): ts.Type | undefined {
  if (type.types.length !== 2) return
  const payload = type.types.find((t) => checker.isArrayType(t))
  const marker = type.getProperty('__tstlExtension')?.valueDeclaration
  if (!payload || !marker || brand(checker, type, marker) !== 'VarargConstant') return
  const [element] = checker.getTypeArguments(payload as ts.TypeReference)
  if (element?.flags === ts.TypeFlags.String) return payload
  return
}

/** Ambient extension references denote runtime uses only. A lexical
 * shadow, a type query and the declaration itself are not observations. */
export function luaAmbientExtensionReference(checker: ts.TypeChecker, node: ts.Identifier) {
  const parent = node.parent
  if ('name' in parent && parent.name === node && !ts.isShorthandPropertyAssignment(parent)) return
  const symbol = ts.isShorthandPropertyAssignment(parent)
    ? checker.getShorthandAssignmentValueSymbol(parent)
    : checker.getSymbolAtLocation(node)
  if (!symbol?.valueDeclaration || !ts.isVariableDeclaration(symbol.valueDeclaration) || !isAmbientDeclaration(symbol.valueDeclaration))
    return
  const type = checker.getTypeOfSymbolAtLocation(symbol, node)
  if (!type.isIntersection() || ts.isPartOfTypeNode(node) || ts.isTypeQueryNode(parent)) return
  return { symbol, type }
}

/** Only a branded ambient string sequence spread in module scope receives
 * the host's arguments. Ordinary locals and nested functions keep their own bindings. */
export function luaModuleVarargOf(
  checker: ts.TypeChecker,
  node: ts.Identifier,
  reference = luaAmbientExtensionReference(checker, node)
): ts.Symbol | false | undefined {
  if (!reference || !luaVarargPayload(checker, reference.type)) return
  const { symbol } = reference
  if (!ts.isSpreadElement(node.parent) || ts.findAncestor(node, (n) => ts.isFunctionLike(n) || ts.isClassLike(n))) return false
  return symbol
}

/** Like require, an imported module receives its own dotted module name. */
export const luaModuleNameOf = (entry: string, file: string): string =>
  relative(dirname(entry), file)
    .replace(/\.[cm]?[jt]sx?$/, '')
    .replace(/[\\/]/g, '.')

export function luaMultiPayload(checker: ts.TypeChecker, type: ts.IntersectionType): ts.Type | undefined {
  if (type.types.length !== 2 && type.types.length !== 4) return
  const payload = type.types.find((t) => checker.isArrayType(t) || checker.isTupleType(t))
  const marker = type.types.find((t) => t.getProperty('__tstlMultiReturn') && t.getProperties().length === 1)
  if (!payload || !marker) return
  if (type.types.length === 2) return payload
  // The stateful iterator intersection contributes just the two phantom
  // iteration protocols to its exact [step, state, first] result tuple.
  if (!checker.isTupleType(payload)) return
  const tuple = checker.getTypeArguments(payload as ts.TupleTypeReference)
  if (tuple.length !== 3 || !tuple[0]?.getCallSignatures().some((sig) => sig.parameters.length === 2)) return
  const iteration = type.types.find((t) => t.getProperty('__tstlIterable') && t.getProperties().length === 1)
  const symbol = iteration?.getProperty('__tstlIterable')
  const kind = symbol?.valueDeclaration && checker.getTypeOfSymbolAtLocation(symbol, symbol.valueDeclaration)
  if (!kind?.isStringLiteral() || kind.value !== 'Iterable') return
  const protocol = type.types.find((t) => t !== payload && t !== marker && t !== iteration)
  const fields = protocol?.getProperties()
  if (fields?.length !== 1 || !fields[0]?.declarations?.some((decl) => ts.isMethodSignature(decl) && ts.isComputedPropertyName(decl.name)))
    return
  return payload
}
export function luaMultiType(checker: ts.TypeChecker, type: ts.Type): boolean {
  return type.isIntersection() && !!luaMultiPayload(checker, type)
}
// A tail call can forward native results even when a type assertion
// erased the function's return annotation. Recover only a direct,
// single-return declaration whose expression is the intrinsic itself.
export function luaErasedMultiCall(checker: ts.TypeChecker, call: ts.CallExpression) {
  if (!ts.isIdentifier(call.expression) || !multiReturnParent(call) || !(checker.getTypeAtLocation(call).flags & ts.TypeFlags.Any)) return
  const target = checker.getResolvedSignature(call)?.declaration
  if (
    !target ||
    !ts.isFunctionDeclaration(target) ||
    target.asteriskToken ||
    target.modifiers?.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword) ||
    target.body?.statements.length !== 1 ||
    checker.getSymbolAtLocation(call.expression)?.valueDeclaration !== target
  )
    return
  const statement = target.body.statements[0]!
  if (!ts.isReturnStatement(statement) || !statement.expression) return
  let expression = statement.expression
  while (ts.isAsExpression(expression) || ts.isTypeAssertionExpression(expression) || ts.isParenthesizedExpression(expression))
    expression = expression.expression
  if (!ts.isCallExpression(expression) || luaOperatorAt(checker, expression, new Set())?.name !== 'MultiFunction') return
  const type = checker.getTypeAtLocation(expression)
  if (!luaMultiType(checker, type)) return
  return { target, wrapper: statement.expression, expression, type }
}
export function luaMultiAt(checker: ts.TypeChecker, call: ts.CallExpression) {
  const stated = checker.getTypeAtLocation(ts.isNonNullExpression(call.parent) ? call.parent : call)
  const type = (stated.flags & ts.TypeFlags.Any ? luaErasedMultiCall(checker, call)?.type : undefined) ?? stated
  const payload = type.isIntersection() ? luaMultiPayload(checker, type) : undefined
  if (!payload) return
  const tuple = checker.isTupleType(payload) ? (payload as ts.TupleTypeReference) : null
  return {
    arity: tuple && tuple.target.elementFlags.every((flag) => flag === ts.ElementFlags.Required) ? tuple.target.elementFlags.length : null
  }
}
// A direct async return is contextualized as T | PromiseLike<T>.
// Both extension validation and native tuple construction need the
// fulfilled payload. A synchronous function must still return T itself.
export function luaMultiContext(checker: ts.TypeChecker, call: ts.CallExpression): ts.Type | undefined {
  const target = checker.getContextualType(call)
  if (!target?.isUnion()) return target
  const owner = ts.findAncestor(call, ts.isFunctionLike)
  if (owner && ts.canHaveModifiers(owner) && ts.getModifiers(owner)?.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword))
    return checker.getAwaitedType(target) ?? target
  return target
}

function multiReturnParent(call: ts.CallExpression) {
  let node: ts.Node = call
  while (ts.isAsExpression(node.parent) || ts.isTypeAssertionExpression(node.parent) || ts.isParenthesizedExpression(node.parent))
    node = node.parent
  return (
    (ts.isReturnStatement(node.parent) && node.parent.expression === node) || (ts.isArrowFunction(node.parent) && node.parent.body === node)
  )
}
// Invalid references can be discarded by reachability. Diagnose them on
// the checked source before eliminating unused bindings.
export function createLuaExtensionCheck(
  checker: ts.TypeChecker,
  version?: string,
  vararg?: (file: ts.SourceFile, symbol: ts.Symbol) => void,
  observe?: (node: ts.Node) => void
) {
  const pre53 = !!version && ['5.0', '5.1', '5.2', 'JIT', 'universal'].includes(version)
  const out: LuaExtensionDiagnostic[] = []
  function report(node: ts.Node, kind: LuaExtensionDiagnostic['kind'], name?: string) {
    const file = node.getSourceFile(),
      start = node.getStart(file)
    // Universal output must work on Lua 5.1. Name that concrete target
    // when an extension requires a native 5.3 operator.
    const target = kind === 'unsupportedForTarget' && version === 'universal' ? '5.1' : undefined
    out.push({ kind, fileName: file.fileName, start, length: node.end - start, ...(name ? { name } : {}), ...(target ? { target } : {}) })
  }
  function visit(node: ts.Node) {
    observe?.(node)
    if (
      (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) &&
      luaMultiType(checker, checker.getTypeAtLocation(node.expression))
    ) {
      if (!ts.isElementAccessExpression(node) || !(checker.getTypeAtLocation(node.argumentExpression).flags & ts.TypeFlags.NumberLike))
        report(node, 'invalidMultiReturnAccess')
      // Indexing a multiple-result call selects a value, not a mutable
      // table slot. Index zero is a parenthesized call, others use select.
      const parent = node.parent
      if (
        ts.isElementAccessExpression(node) &&
        ts.isCallExpression(node.expression) &&
        ts.isBinaryExpression(parent) &&
        parent.left === node &&
        parent.operatorToken.kind === ts.SyntaxKind.EqualsToken
      ) {
        const index = node.argumentExpression
        report(
          node,
          'cannotAssignToNodeOfKind',
          ts.isNumericLiteral(index) && index.text === '0' ? 'ParenthesizedExpression' : 'CallExpression'
        )
      }
    }
    if (ts.isForOfStatement(node)) {
      const iteration = luaIterationAt(checker, node.expression)
      const binding = ts.isVariableDeclarationList(node.initializer) ? node.initializer.declarations[0]?.name : node.initializer
      if (
        (iteration === 'Pairs' || iteration === 'MultiIterable') &&
        binding &&
        !ts.isArrayBindingPattern(binding) &&
        !ts.isArrayLiteralExpression(binding)
      )
        report(binding, iteration === 'Pairs' ? 'invalidPairsIterableWithoutDestructuring' : 'invalidMultiIterableWithoutDestructuring')
    }
    if (ts.isCallExpression(node) && node.arguments.some(ts.isSpreadElement) && operatorOf(checker, node.expression))
      report(node, 'invalidSpreadInCallExtension')
    if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node) || ts.isIdentifier(node)) {
      const parent = node.parent
      const name = ts.isIdentifier(node) && 'name' in parent && parent.name === node && !ts.isShorthandPropertyAssignment(parent)
      const type = name ? undefined : checker.getTypeAtLocation(node)
      const marker = type && brand(checker, type, node)
      if (marker === 'VarargConstant') {
        const symbol = ts.isIdentifier(node) && luaModuleVarargOf(checker, node)
        if (!symbol) report(node, 'invalidVarargUse')
        else vararg?.(node.getSourceFile(), symbol)
      }
      if (marker === 'MultiFunction') {
        if (!ts.isCallExpression(parent) || parent.expression !== node || !multiReturnParent(parent))
          report(node, 'invalidMultiFunctionUse')
        else {
          const target = luaMultiContext(checker, parent)
          if (target && !(target.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) && !luaMultiType(checker, target))
            report(parent, 'invalidMultiFunctionReturnType')
        }
      }
      const present = type && checker.getNonNullableType(type)
      const candidate = operatorBrand(present && present !== type ? brand(checker, present, node) : marker)
      if (candidate) {
        const invoked = ts.isCallExpression(parent) && parent.expression === node
        if (invoked && pre53) {
          if (candidate.name === 'FloorDivision') report(parent, 'unsupportedForTarget', 'Floor division operator')
          else if (candidate.name.startsWith('Bitwise')) report(parent, 'unsupportedForTarget', 'Native bitwise operations')
        }
        if (candidate.name === 'RangeFunction') {
          const loop = parent.parent
          if (!invoked || !ts.isForOfStatement(loop) || loop.expression !== parent || loop.awaitModifier) report(node, 'invalidRangeUse')
          else if (
            !ts.isVariableDeclarationList(loop.initializer) ||
            loop.initializer.declarations.length !== 1 ||
            !ts.isIdentifier(loop.initializer.declarations[0]!.name)
          )
            report(loop.initializer, 'invalidRangeControlVariable')
        } else if (!invoked) report(node, 'invalidCallExtensionUse')
        else if (parent.questionDotToken) {
          report(parent, 'unsupportedBuiltinOptionalCall')
          // An optional call tests the detached function. A method
          // extension needs its receiver at the actual invocation site.
          if (candidate.method) report(parent, 'invalidMethodCallExtensionUse')
        }
      }
    }
  }
  return { observe: visit, diagnostics: out }
}
export function luaIterationAt(checker: ts.TypeChecker, node: ts.Expression | ts.TypeNode): LuaIteration | undefined {
  if (ts.isCallExpression(node) && operatorOf(checker, node.expression)?.name === 'RangeFunction') return 'Range'
  const source = checker.getTypeAtLocation(node)
  const marker = checker.getPropertyOfType(source, '__tstlIterable')
  const kind = marker && checker.getTypeOfSymbolAtLocation(marker, node)
  if (!kind?.isStringLiteral()) return
  if (kind.value === 'Pairs' || kind.value === 'PairsKey') return kind.value
  if (kind.value !== 'Iterable') return
  if (luaMultiType(checker, source)) return 'StateIterable'
  // The callable variant has no state apart from its closure. Lua stops
  // on a nil first return, independently of any remaining tuple members.
  const calls = checker.getSignaturesOfType(source, ts.SignatureKind.Call)
  if (calls.length !== 1 || calls[0]!.parameters.length) return
  return luaMultiType(checker, checker.getReturnTypeOfSignature(calls[0]!)) ? 'MultiIterable' : 'Iterable'
}
export function luaTableNewAt(checker: ts.TypeChecker, node: ts.NewExpression) {
  const symbol = checker.getSymbolAtLocation(node.expression)
  return (
    !node.arguments?.length &&
    // The value may merge with the non-ambient interface describing
    // instances. Only the constructor binding must be a declaration.
    !!symbol?.valueDeclaration &&
    ts.isVariableDeclaration(symbol.valueDeclaration) &&
    isAmbientDeclaration(symbol.valueDeclaration) &&
    brand(checker, checker.getTypeAtLocation(node.expression), node.expression) === 'TableNew'
  )
}
// Only native numeric loops erase parentheses and type assertions. The
// Lua dialect still diagnoses anything except a direct range call.
export function nativeRangeExpression(node: ts.Expression): ts.Expression {
  while (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isTypeAssertionExpression(node)) node = node.expression
  return node
}

export function luaOperatorAt(
  checker: ts.TypeChecker,
  call: ts.CallExpression,
  issues: Set<string>,
  nativeLoop?: ts.ForOfStatement
): LuaOperator | undefined {
  const callee = call.expression
  if (brand(checker, checker.getTypeAtLocation(callee), callee) === 'MultiFunction') {
    const symbol = checker.getSymbolAtLocation(callee)
    const spread = call.arguments.some(ts.isSpreadElement)
    if (
      !ts.isIdentifier(callee) ||
      !symbol?.valueDeclaration ||
      !isAmbientDeclaration(symbol.valueDeclaration) ||
      !multiReturnParent(call) ||
      (spread && call.arguments.length !== 1)
    ) {
      issues.add('Lua multiple return requires a declared direct return with positional values or one spread')
      return
    }
    return { name: 'MultiFunction', method: false, ...(spread ? { spread: true as const } : {}) }
  }
  const candidate = operatorOf(checker, callee)
  if (!candidate) return
  const { name, method } = candidate
  const access = ts.isPropertyAccessExpression(callee) || ts.isElementAccessExpression(callee)
  const symbol = checker.getSymbolAtLocation(
    ts.isPropertyAccessExpression(callee) ? callee.name : ts.isElementAccessExpression(callee) ? callee.argumentExpression : callee
  )
  const reject = (detail: string) => {
    issues.add('Lua ' + name + ': ' + detail)
    return undefined
  }
  if (!symbol?.declarations?.length || !symbol.declarations.every((d) => isAmbientDeclaration(d) || ts.isPropertySignature(d)))
    return reject('an operator must be a declared extension')
  if ((method && !access) || (!access && !ts.isIdentifier(callee)) || !!call.questionDotToken) return reject('invalid operator callee')
  if (call.arguments.some(ts.isSpreadElement) || !luaArityMatches(name, call.arguments.length + (method ? 1 : 0)))
    return reject('operator requires fixed operands')
  if (name === 'RangeFunction') {
    const loop = nativeLoop ?? call.parent
    if (
      !ts.isIdentifier(callee) ||
      !ts.isForOfStatement(loop) ||
      (nativeLoop ? nativeRangeExpression(loop.expression) : loop.expression) !== call ||
      loop.awaitModifier ||
      call.arguments.some((arg) => !(checker.getTypeAtLocation(arg).flags & ts.TypeFlags.NumberLike))
    )
      return reject('expected a direct numeric for-of range')
    return candidate
  }
  if (name in luaTableOperators) return candidate
  const operands = method && access ? [callee.expression, ...call.arguments] : [...call.arguments]
  // Lua lowers a > b through b < a. Check the actual receiving method,
  // including the applicable overload's result, before installing a metatable.
  if (name === 'GreaterThan') operands.reverse()
  const [left, right] = operands.map((o) => checker.getTypeAtLocation(o))
  const result = checker.getTypeAtLocation(call)
  const number = (t: ts.Type) => !!(t.flags & ts.TypeFlags.NumberLike)
  const text = (t: ts.Type) => !!(t.flags & ts.TypeFlags.StringLike)
  const comparison = name === 'LessThan' || name === 'GreaterThan'
  if (!left) return reject('missing operand')
  if (comparison && !(result.flags & ts.TypeFlags.BooleanLike)) return reject('comparison must return boolean')
  if (number(left) || text(left)) {
    if (name === 'Concat' && right && (number(right) || text(right)) && text(result)) return { name, method }
    if (name === 'Length' && text(left) && number(result)) return { name, method }
    if (comparison && right && ((number(left) && number(right)) || (text(left) && text(right)))) return { name, method }
    if (!comparison && name !== 'Concat' && name !== 'Length' && number(left) && (!right || number(right)) && number(result))
      return { name, method }
    return reject('incompatible primitive signature')
  }
  if (name === 'Length' && number(result)) {
    const get = checker.getPropertyOfType(left, 'get')
    if (get && brand(checker, checker.getTypeOfSymbolAtLocation(get, call), call) === 'TableGetMethod') return candidate
  }
  const metamethod = luaOperators[name as keyof typeof luaOperators][1]
  const member = checker.getPropertyOfType(left, metamethod)
  if (!member?.declarations?.some((d) => ts.isMethodDeclaration(d) && !!d.body)) return reject('missing class method ' + metamethod)
  const signatures = checker.getSignaturesOfType(checker.getTypeOfSymbolAtLocation(member, call), ts.SignatureKind.Call)
  const selected = signatures.find(
    (s) =>
      s.parameters.length === (right ? 1 : 0) &&
      (!right || checker.isTypeAssignableTo(right, checker.getTypeOfSymbolAtLocation(s.parameters[0]!, call)))
  )
  if (!selected || !checker.isTypeAssignableTo(checker.getReturnTypeOfSignature(selected), result))
    return reject('incompatible class method ' + metamethod)
  return { name, method }
}
