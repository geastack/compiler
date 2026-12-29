import ts from '#typescript'
import { isAssignmentPattern } from './normalize/assignment-patterns.js'
import { isBitwiseOperator } from './normalize/flow/number-completion.js'
import { isAmbientDeclaration, isAmbientSymbol } from './ambient.js'

export interface LuaSyntaxDiagnostic {
  readonly kind:
    | 'awaitMustBeInAsyncFunction'
    | 'unsupportedAsyncGenerator'
    | 'unsupportedForTarget'
    | 'unsupportedForTargetButOverrideAvailable'
    | 'forbiddenForIn'
    | 'annotationInvalidArgumentCount'
    | 'unsupportedProperty'
    | 'truthyOnlyConditionalValue'
    | 'unsupportedJsxEmit'
    | 'unsupportedNodeKind'
    | 'unsupportedForAwaitOf'
    | 'unsupportedVarDeclaration'
    | 'invalidAmbientIdentifierName'
    | 'decoratorInvalidContext'
    | 'notAllowedOptionalAssignment'
    | 'unsupportedBuiltinOptionalCall'
    | 'undefinedInArrayLiteral'
    | 'unsupportedArrayWithLengthConstructor'
    | 'unsupportedOptionalCompileMembersOnly'
  readonly fileName: string
  readonly start: number
  readonly length: number
  readonly name?: string
  readonly target?: string
  readonly override?: string
  readonly got?: number
  readonly expected?: number
  readonly property?: string
}

// The portable TSTL dialect reserves the 5.4 keywords plus its bit library
// globals. Local identifiers can be renamed, host-provided bindings cannot.
const reserved = new Set(
  'and bit bit32 break do else elseif end false for function goto if in local nil not or repeat return then true until while'.split(' ')
)
// A public script binding must not replace the host functions used by
// the same chunk. TSTL escapes unsafe names with a four-underscore prefix
// and hex escapes for non-identifier characters.
const scriptHostNames = new Set(
  '_G _ENV assert coroutine debug error getmetatable ipairs math next pairs pcall print rawequal rawget rawset require select self setmetatable string table tonumber tostring type unpack utf8 xpcall'.split(
    ' '
  )
)
function validIdentifier(name: string, version?: string) {
  const identifier = version === 'JIT' ? /^[a-zA-Z_\u007f-\ufffd][a-zA-Z_0-9\u007f-\ufffd]*$/ : /^[a-zA-Z_][a-zA-Z_0-9]*$/
  return !reserved.has(name) && identifier.test(name)
}
export function luaScriptKey(name: string, version?: string) {
  if (!scriptHostNames.has(name) && validIdentifier(name, version)) return name
  return '____' + name.replace(/[^a-zA-Z_0-9]/g, (c) => '_' + c.charCodeAt(0).toString(16).toUpperCase())
}
// These standard library calls are replaced by Lua helpers. A user method
// of the same name is a real property and can be tested for presence.
const globals = new Set(['SymbolConstructor', 'NumberConstructor', 'StringConstructor', 'isNaN', 'isFinite', 'parseFloat', 'parseInt'])
const arrayMethods = new Set(
  'at concat entries fill push reverse shift unshift sort pop forEach find findIndex includes indexOf map filter reduce reduceRight some every slice splice join flat flatMap toReversed toSorted toSpliced with'.split(
    ' '
  )
)
const consoleMethods = new Set(['error', 'info', 'log', 'warn', 'assert', 'trace'])
function customConstructor(symbol?: ts.Symbol) {
  const tags = symbol?.getJsDocTags()
  if (!tags) return
  for (let i = tags.length - 1; i >= 0; --i) if (tags[i]!.name.toLowerCase() === 'customconstructor') return tags[i]
}
function optionalBuiltin(checker: ts.TypeChecker, call: ts.CallExpression) {
  const callee = call.expression
  const symbol = checker.getSymbolAtLocation(ts.isPropertyAccessExpression(callee) ? callee.name : callee)
  // Node's ambient Console overloads merge with the DOM declaration.
  // Require a genuine standard-library declaration and no implementation.
  if (
    !symbol?.declarations?.some((d) => d.getSourceFile().hasNoDefaultLib) ||
    !symbol.declarations.every((d) => d.getSourceFile().isDeclarationFile)
  )
    return
  if (ts.isIdentifier(callee) && call.questionDotToken) {
    const type = checker.getTypeAtLocation(callee)
    if (globals.has(type.symbol?.name ?? '')) return call
  }
  if (!ts.isPropertyAccessExpression(callee)) return
  const owner = checker.getNonNullableType(checker.getTypeAtLocation(callee.expression))
  if (call.questionDotToken && (checker.isArrayType(owner) || checker.isTupleType(owner)) && arrayMethods.has(callee.name.text)) return call
  if (owner.symbol?.name === 'Console' && consoleMethods.has(callee.name.text))
    return callee.questionDotToken ? callee : call.questionDotToken ? call : undefined
}
export function luaSourceDiagnostics(
  checker: ts.TypeChecker,
  files: readonly ts.SourceFile[],
  strictNullChecks: boolean | undefined,
  observeExtension?: (node: ts.Node) => void,
  version?: string,
  allowAsyncTry = false
): readonly LuaSyntaxDiagnostic[] {
  const out: LuaSyntaxDiagnostic[] = []
  const legacy = version === '5.0' || version === '5.1'
  // The TSTL array convention takes precedence over callable signatures.
  // Check declared ancestry, including constrained generics, without
  // treating every structural object with a length property as an array.
  function hasArrayType(type: ts.Type, seen = new Set<ts.Type>()): boolean {
    if (checker.isArrayType(type) || checker.isTupleType(type)) return true
    if (seen.has(type)) return false
    seen.add(type)
    if (type.isUnionOrIntersection()) return type.types.some((arm) => hasArrayType(arm, seen))
    if (type.getBaseTypes()?.some((base) => hasArrayType(base, seen))) return true
    const constraint = type.symbol && checker.getBaseConstraintOfType(type)
    return !!constraint && hasArrayType(constraint, seen)
  }
  type Context = 'sync' | 'async' | 'generator'
  function issue(
    n: ts.Node,
    kind: LuaSyntaxDiagnostic['kind'],
    name?: string,
    details?: Pick<LuaSyntaxDiagnostic, 'target' | 'override' | 'got' | 'expected' | 'property'>
  ) {
    out.push({
      kind,
      fileName: n.getSourceFile().fileName,
      start: n.getStart(),
      length: n.getWidth(),
      ...(name ? { name } : {}),
      ...details
    })
  }
  function syntax(n: ts.Node, context: Context): Context | undefined {
    // Warn about portability only in the explicitly strict TSTL dialect.
    // Lua treats both zero and an empty string as true. Indexed reads can
    // still yield nil even if their type omits undefined.
    const condition =
      ts.isIfStatement(n) || ts.isWhileStatement(n) || ts.isDoStatement(n)
        ? n.expression
        : ts.isConditionalExpression(n)
          ? n.condition
          : undefined
    if (strictNullChecks && condition && !ts.isElementAccessExpression(condition)) {
      const type = checker.getTypeAtLocation(condition)
      const arms = type.isUnion() ? type.types : [type]
      if (arms.every((t) => !!(t.flags & (ts.TypeFlags.StringLike | ts.TypeFlags.NumberLike))))
        issue(condition, 'truthyOnlyConditionalValue')
    }
    if (ts.isLabeledStatement(n)) {
      issue(n, 'unsupportedNodeKind', ts.SyntaxKind[n.kind])
      return
    }
    // Classic factory JSX has already become ordinary calls. An element
    // left here requires a JSX runtime absent from the portable Lua dialect.
    if (ts.isJsxSelfClosingElement(n) || ts.isJsxElement(n) || ts.isJsxFragment(n)) {
      if (!out.some((d) => d.kind === 'unsupportedJsxEmit')) issue(n, 'unsupportedJsxEmit')
      issue(n, 'unsupportedNodeKind', ts.SyntaxKind[n.kind])
      return
    }
    if (ts.isDecorator(n)) {
      // Resolving the decorator itself is not defined for a parameter
      // decorator parsed outside experimentalDecorators. Inspect the
      // expression's single callable signature even in an invalid file.
      const signatures = checker.getTypeAtLocation(n.expression).getCallSignatures()
      const receiver = signatures.length === 1 ? signatures[0]?.thisParameter : undefined
      if (receiver && checker.getTypeOfSymbolAtLocation(receiver, n).flags & ts.TypeFlags.Void) issue(n, 'decoratorInvalidContext')
    }
    if (ts.isStatement(n) && ts.canHaveModifiers(n) && ts.getModifiers(n)?.some((m) => m.kind === ts.SyntaxKind.DeclareKeyword)) return
    if (ts.isFunctionLike(n)) {
      const generator = 'asteriskToken' in n && n.asteriskToken
      context = ts.getCombinedModifierFlags(n) & ts.ModifierFlags.Async ? 'async' : generator ? 'generator' : 'sync'
      if (context === 'async' && generator) issue(n, 'unsupportedAsyncGenerator')
    }
    // Lua 5.0 and 5.1 cannot yield across a protected call. TSTL permits
    // the async case only when the host explicitly allows it.
    if (legacy && ts.isTryStatement(n)) {
      if (context === 'async' && !allowAsyncTry)
        issue(n, 'unsupportedForTargetButOverrideAvailable', 'try/catch inside async functions', {
          target: '5.1',
          override: 'lua51AllowTryCatchInAsyncAwait'
        })
      if (context === 'generator') issue(n, 'unsupportedForTarget', 'try/catch inside generator functions', { target: '5.1' })
    }
    if (ts.isAwaitExpression(n) && context !== 'async') issue(n, 'awaitMustBeInAsyncFunction')
    // Lua 5.0 and 5.1 cannot parse the native bitwise operators. This
    // includes the shift-count mask even for arithmetic right shift,
    // whose sign extension the modern emitter implements with math.floor.
    if (
      legacy &&
      ((ts.isBinaryExpression(n) && isBitwiseOperator(n.operatorToken.kind)) ||
        (ts.isPrefixUnaryExpression(n) && n.operator === ts.SyntaxKind.TildeToken))
    )
      issue(n, 'unsupportedForTarget', 'Bitwise operations', { target: version })
    if (ts.isPropertyAccessExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === 'Math') {
      // The global Math table has a fixed set of builtins. Locally bound
      // values and declared augmentations retain their own property rules.
      const declaration = checker.getSymbolAtLocation(n.expression)?.valueDeclaration
      if (declaration?.getSourceFile().hasNoDefaultLib && !checker.getPropertyOfType(checker.getTypeAtLocation(n.expression), n.name.text))
        issue(n.name, 'unsupportedProperty', 'Math', { property: n.name.text })
    }
    if (ts.isForInStatement(n) && hasArrayType(checker.getTypeAtLocation(n.expression))) issue(n, 'forbiddenForIn')
    // debug.getinfo gained nparams in 5.2. The universal dialect cannot
    // assume its presence, even when the current test VM provides it.
    if ((legacy || version === 'universal') && ts.isPropertyAccessExpression(n) && n.name.text === 'length') {
      const owner = checker.getTypeAtLocation(n.expression)
      if (owner.getCallSignatures().length && !hasArrayType(owner)) issue(n, 'unsupportedForTarget', 'function.length', { target: version })
    }
    if (
      ts.isBinaryExpression(n) &&
      n.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
      n.operatorToken.kind <= ts.SyntaxKind.LastAssignment &&
      ts.isOptionalChain(n.left)
    )
      issue(n.left, 'notAllowedOptionalAssignment')
    if (ts.isArrayLiteralExpression(n) && !isAssignmentPattern(n)) {
      // Only a suffix of nil fields can disappear from a Lua sequence
      // without changing the positions of later elements.
      let start = 0
      for (let i = 0; i < n.elements.length; ++i) {
        const element = n.elements[i]!
        if (
          element.kind === ts.SyntaxKind.NullKeyword ||
          (ts.isIdentifier(element) && element.text === 'undefined' && !checker.getSymbolAtLocation(element)?.valueDeclaration)
        )
          continue
        while (start < i) issue(n.elements[start++]!, 'undefinedInArrayLiteral')
        start = i + 1
      }
    }
    if (ts.isNewExpression(n)) {
      // The annotation belongs to the constructed type, including aliases.
      // TSTL counts JSDoc text parts and checks arity at each construction.
      const instance = checker.getTypeAtLocation(n)
      const tag = customConstructor(instance.aliasSymbol) ?? customConstructor(instance.symbol)
      if (tag && tag.text?.length !== 1)
        issue(n, 'annotationInvalidArgumentCount', 'customConstructor', { got: tag.text?.length ?? 0, expected: 1 })
    }
    if (ts.isNewExpression(n) && n.arguments?.length === 1) {
      // A single item may select the rest overload. Only the standard
      // Array constructor's non-rest length signature creates holes.
      const signature = checker.getResolvedSignature(n)?.getDeclaration()
      if (
        signature &&
        ts.isConstructSignatureDeclaration(signature) &&
        signature.getSourceFile().hasNoDefaultLib &&
        ts.isInterfaceDeclaration(signature.parent) &&
        signature.parent.name.text === 'ArrayConstructor' &&
        signature.parameters.length === 1 &&
        !signature.parameters[0]!.dotDotDotToken
      )
        issue(n, 'unsupportedArrayWithLengthConstructor')
    }
    if (ts.isCallExpression(n) && ts.isOptionalChain(n)) {
      const builtin = optionalBuiltin(checker, n)
      if (builtin) issue(builtin, 'unsupportedBuiltinOptionalCall')
    }
    if (ts.isPropertyAccessExpression(n) && n.questionDotToken) {
      const owner = checker.getTypeAtLocation(n.expression).symbol
      if (
        owner?.declarations?.some(
          (d) => ts.isEnumDeclaration(d) && ts.getJSDocTags(d).some((t) => t.tagName.text.toLowerCase() === 'compilemembersonly')
        )
      )
        issue(n, 'unsupportedOptionalCompileMembersOnly')
    }
    if (ts.isForOfStatement(n) && n.awaitModifier) issue(n.awaitModifier, 'unsupportedForAwaitOf')
    if (ts.isVariableDeclarationList(n) && !(n.flags & ts.NodeFlags.BlockScoped) && n.declarations.every((d) => !isAmbientDeclaration(d))) {
      const token = n.getFirstToken()
      if (token?.kind === ts.SyntaxKind.VarKeyword) issue(token, 'unsupportedVarDeclaration')
    }
    if (ts.isIdentifier(n) && n.text && !validIdentifier(n.text, version)) {
      const parent = n.parent
      // Only a value reference needs a usable Lua global name. A shorthand
      // contains both a key and a value lookup, even when TS18004 leaves
      // the latter without a symbol. Plain keys and labels need no binding.
      if (
        (ts.isShorthandPropertyAssignment(parent) || !('name' in parent && parent.name === n)) &&
        !('propertyName' in parent && parent.propertyName === n) &&
        !ts.isContinueStatement(parent) &&
        !ts.isBreakStatement(parent)
      ) {
        const symbol = ts.isShorthandPropertyAssignment(parent)
          ? checker.getShorthandAssignmentValueSymbol(parent)
          : checker.getSymbolAtLocation(n)
        if (
          !symbol ||
          (isAmbientSymbol(symbol) &&
            !checker.getPropertyOfType(checker.getTypeAtLocation(n), '__tstlExtension') &&
            symbol.declarations?.some(
              (d) =>
                ts.isVariableDeclaration(d) ||
                ts.isFunctionDeclaration(d) ||
                ts.isClassDeclaration(d) ||
                ts.isEnumDeclaration(d) ||
                ts.isModuleDeclaration(d)
            ))
        )
          issue(n, 'invalidAmbientIdentifierName', n.text)
      }
    }
    return context
  }
  // Check syntax and extension uses in one pass. Each check can prune a
  // subtree independently, e.g. ambient declarations need no syntax checks.
  function visit(n: ts.Node, context: Context | undefined, observe?: (node: ts.Node) => void) {
    if (ts.isTypeNode(n)) return
    const extension = observe && !ts.isInterfaceDeclaration(n) && !ts.isTypeAliasDeclaration(n) ? observe : undefined
    extension?.(n)
    const next = context === undefined ? undefined : syntax(n, context)
    if (extension || next !== undefined) ts.forEachChild(n, (child) => visit(child, next, extension))
  }
  for (const file of files) if (!file.isDeclarationFile) visit(file, strictNullChecks === undefined ? undefined : 'sync', observeExtension)
  return out
}
