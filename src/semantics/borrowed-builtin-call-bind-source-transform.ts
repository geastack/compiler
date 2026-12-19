import ts from '#typescript'
import type { SourceTransformOutput, SourceTransformProtocol } from './source-transform-protocol.js'

const isJavaScriptSource = (file: ts.SourceFile): boolean => /\.[cm]?jsx?$/i.test(file.fileName)

/**
 * Recognize borrowed built-in calls before checker inference loses their
 * callable frame. Array calls retain the existing native member-call path.
 * Object own-property queries use the corresponding static algorithm, rather
 * than dispatching through a receiver method that may be overridden. Object's
 * tag algorithm retains Object.prototype.toString.call for the same reason.
 *
 * ## The fact this states
 *
 * A conformance harness's property-helper file opens with exactly this idiom:
 * `var __push = Function.prototype.call.bind(Array.prototype.push)`, so that
 * later `__push(failures, msg)` calls explicitly select Array.prototype.push.
 * That spelling identifies the intended algorithm; it does not prove that a
 * builtin remains intact or that a receiver method selects the same function.
 *
 * TypeScript does not see it that way. `Function.prototype.call`'s own
 * signature is generic over the callee it is bound to
 * (`call<T, A extends any[], R>(this: (this: T, ...args: A) => R, thisArg: T,
 * ...args: A): R`), and resolving `.bind` on THAT signature -- itself already
 * generic -- degenerates to the plain, non-generic `Function.prototype.bind
 * (thisArg: any, ...argArray: any[]): any` overload, so the bound local's own
 * type comes out `(...args: any[]) => any`. Every call through it inherits
 * that: `ir/lower-operands.ts`'s `packRestArguments` refuses with "a variadic
 * convention declares a rest slot that is not an array-object and cannot be
 * packed", because the convention it was handed has no rest slot at all --
 * only the single opaque `any` `argArray` `Function.prototype.bind`'s
 * fallback declares.
 *
 * ## Why a source transform, not a new representation carrier
 *
 * The alternative -- a zero-storage carrier naming the borrowed method by
 * identity, the way `constructor-family` names a class -- would need its own
 * derivation rule, its own preflight claims, and its own IR lowering that
 * turns a call through it into a member call built from operands the call
 * site no longer has in AST form. That is real machinery for a fact that is
 * represented by source operands still available here. The checker already
 * understands the supported replacement calls. The own-query rewrite also
 * returns versioned protocol requirements for both the original capture and
 * replacement. The frontend must retain those requirements and discharge
 * them against the final checker-backed mutation ledger; replacing text does
 * not grant intrinsic permission.
 *
 * A receiver the borrowed member cannot natively serve (an array-like object
 * with only `length` and index keys, say) is refused exactly as
 * `receiver.push(...)` written by hand would be -- by the ordinary member-call
 * machinery, under its own name, which is the honest outcome for a shape this
 * transform does not attempt to widen support for.
 *
 * ## The guard
 *
 * Two shapes, both requiring the identical `<Owner>.prototype.<member>`
 * spelling for the borrowed method, with `Owner` restricted to a small
 * allowlist of ambient built-ins supported by the native host tables. A
 * prototype algorithm and receiver dispatch can disagree when the receiver
 * overrides a member. The identical rewrite for an ARBITRARY user class's
 * `Foo.prototype.bar.call(other, x)` would be unsound the moment `other`'s own
 * class overrides `bar`: that call explicitly runs FOO's implementation
 * unpolymorphically, while `other.bar(x)` would dispatch to the override. So
 * only the existing Array/Object domain is recognized here. Object own-query
 * replacements avoid receiver dispatch and require the original Object
 * prototype method, Function call/bind protocol, and replacement Object member
 * to remain intact. A lexical Object/Function shadow leaves the original text.
 * Final integrity is deliberately conservative over the complete program.
 *
 * `Array.prototype.join.call(xs, sep)`/`Object.prototype.hasOwnProperty.call(o, k)`
 * are rewritten per call site, with no declaration to track. The `.bind` form
 * additionally requires finding the bound local's OWN declaration -- only a
 * plain `var`/`let`/`const` binding a bare identifier at the file's top level,
 * so a scoped or destructured shadow is never in question -- and, once found,
 * every call to that name anywhere in the file. A name this file also declares
 * a SECOND time (any inner shadow, at any scope) disqualifies the whole name
 * rather than guessing which declaration a given call resolves to; the same
 * discipline `thisConstructorSourceTransform`'s `fileReassignsConstructor`
 * documents for the same reason.
 *
 * The original `.bind(...)` initializer is replaced with a bare `null` --
 * removing its opaque ABI after replacement calls are queued. An own-query
 * binding is neutralized only when every mention is a supported direct call;
 * value publication, spread arguments, omitted receivers, shadows, and
 * reassignment retain the original capture. Its removed intrinsic reads still
 * contribute mandatory final-ledger requirements.
 */

const borrowableOwners: ReadonlySet<string> = new Set(['Array', 'Object'])

/** The typed-array constructors, whose instances carry their own differently-typed `map`/`filter`/`slice` -- see `memberCallText`. */
const typedArrayConstructors: ReadonlySet<string> = new Set([
  'Int8Array',
  'Uint8Array',
  'Uint8ClampedArray',
  'Int16Array',
  'Uint16Array',
  'Int32Array',
  'Uint32Array',
  'Float32Array',
  'Float64Array',
  'BigInt64Array',
  'BigUint64Array'
])

interface BorrowedMember {
  readonly owner: string
  readonly member: string
}

interface Edit {
  readonly start: number
  readonly end: number
  readonly text: string
}

/** `<Owner>.prototype.<member>`, with `Owner` in the allowlist -- the shape both borrow forms name their target with. */
const borrowedMemberOf = (node: ts.Expression): BorrowedMember | null => {
  if (!ts.isPropertyAccessExpression(node)) return null
  const holder = node.expression
  if (!ts.isPropertyAccessExpression(holder) || holder.name.text !== 'prototype') return null
  if (!ts.isIdentifier(holder.expression) || !borrowableOwners.has(holder.expression.text)) return null
  return { owner: holder.expression.text, member: node.name.text }
}

/** `Function.prototype.call.bind(<target>)` -- the borrowed member it binds, or `null` when this is not that shape. */
const borrowedBindTargetOf = (node: ts.Expression): BorrowedMember | null => {
  if (!ts.isCallExpression(node) || node.arguments.length !== 1) return null
  const callee = node.expression
  if (!ts.isPropertyAccessExpression(callee) || callee.name.text !== 'bind') return null
  const call = callee.expression
  if (!ts.isPropertyAccessExpression(call) || call.name.text !== 'call') return null
  const functionPrototype = call.expression
  if (!ts.isPropertyAccessExpression(functionPrototype) || functionPrototype.name.text !== 'prototype') return null
  if (!ts.isIdentifier(functionPrototype.expression) || functionPrototype.expression.text !== 'Function') return null
  const target = node.arguments[0]
  return target ? borrowedMemberOf(target) : null
}

/**
 * Whether `expression`'s own OWN source text needs no wrapping to sit as a
 * member-access base -- `x.member()`, `f().member()`, `a[0].member()`.
 * Everything else gets parenthesized: a function/class expression as the
 * FIRST token of a statement or expression position parses as a declaration,
 * not a value (`function () {}.toString()` is a syntax error, only
 * `(function () {}).toString()` is the call this rewrite means), and a
 * binary/conditional/literal receiver would either bind `.member()` to the
 * wrong operand or hit the same "looks like something else" ambiguity a
 * leading numeric literal has (`5.toString()`). Wrapping is always safe even
 * when not strictly required, so the default is to wrap.
 */
const needsNoWrap = (expression: ts.Expression): boolean =>
  ts.isIdentifier(expression) ||
  ts.isPropertyAccessExpression(expression) ||
  ts.isElementAccessExpression(expression) ||
  ts.isCallExpression(expression) ||
  ts.isNewExpression(expression) ||
  ts.isParenthesizedExpression(expression) ||
  ts.isNonNullExpression(expression) ||
  ts.isArrayLiteralExpression(expression) ||
  expression.kind === ts.SyntaxKind.ThisKeyword

/** The text `receiver.member(...rest)` renders for one call, from the call's own argument texts. */
const memberCallText = (file: ts.SourceFile, owner: string, member: string, args: readonly ts.Expression[]): string | null => {
  const receiver = args[0]
  // Object's tag algorithm is not receiver.toString: arrays and functions
  // override that method. Keep the builtin identity for semantic authentication.
  if (owner === 'Object' && member === 'toString')
    return `Object.prototype.toString.call(${args.map((argument) => argument.getText(file)).join(', ')})`
  if (!receiver) return null
  const rest = args.slice(1).map((argument) => argument.getText(file))
  const receiverText = receiver.getText(file)
  // `Object.prototype.hasOwnProperty.call(o, k)` is NOT `o.hasOwnProperty(k)`:
  // it is written precisely because `o` may shadow `hasOwnProperty` with an own
  // property or have no prototype at all (`Object.create(null)`), where the
  // member call dispatches to the wrong function or to nothing. ES2022's
  // `Object.hasOwn` is the same algorithm (ToObject, then HasOwnProperty)
  // without the dispatch. The `as {}` keeps what the borrowed call accepted:
  // any receiver type, `unknown` included -- a helper like
  // `hasOwn = (object: unknown, prop: string) => ...` failed to type-check as
  // a member call on `unknown`. JavaScript needs no TypeScript assertion.
  // Both replacement and original capture protocols remain final-ledger
  // obligations; receiver shape does not authenticate either algorithm.
  if (owner === 'Object' && member === 'hasOwnProperty')
    return `Object.hasOwn(${isJavaScriptSource(file) ? receiverText : `(${receiverText}) as {}`}, ${rest.length ? rest.join(', ') : 'undefined'})`
  if (owner === 'Object' && member === 'propertyIsEnumerable')
    return `(Object.getOwnPropertyDescriptor(${receiverText}, ${rest.length ? rest.join(', ') : 'undefined'})?.enumerable === true)`
  // A typed array has its OWN `map`/`filter`/`slice`, typed and behaving as
  // the typed array's: `new Uint8Array(buffer).map(cb)` must produce another
  // Uint8Array, so the checker refuses a string-returning `cb` (TS2322), while
  // the borrowed `Array.prototype.map.call(new Uint8Array(buffer), cb)` --
  // a common hex-encoder idiom -- produces a plain array of whatever
  // `cb` returns. The two spellings are not the same expression there, so the
  // rewrite goes through `Array.from`, which is the borrowed algorithm's own
  // view of the receiver (a plain array of the same elements) and gives the
  // member call the ordinary `Array` typing the original had. Recognised only
  // where the receiver is syntactically a typed-array construction: that is
  // the one shape this pre-checker transform can identify without a type, and
  // an identifier of typed-array type keeps the direct rewrite and refuses
  // downstream under its own name, as before.
  if (
    owner === 'Array' &&
    ts.isNewExpression(receiver) &&
    ts.isIdentifier(receiver.expression) &&
    typedArrayConstructors.has(receiver.expression.text)
  )
    return `Array.from(${receiverText}).${member}(${rest.join(', ')})`
  const base = needsNoWrap(receiver) ? receiverText : `(${receiverText})`
  return `${base}.${member}(${rest.join(', ')})`
}

/**
 * `Function.prototype.toString.call(value)` -- the source text of a callable
 * value, the idiom a cache key uses to fingerprint a function it was handed.
 *
 * Its checker frame is `Function.prototype.call`'s generic one, which leaves
 * the receiver an opaque `Function` whose construction this compiler has no
 * native boundary for (`FunctionConstructor`). The source text itself is
 * already native: `String(f)` of a callable reads its source text, over a
 * typed carrier and a boxed one alike. So the call becomes a local arrow that
 * performs the borrowed algorithm's one check -- a receiver that is not
 * callable is a TypeError (ECMA-262 20.2.3.5), never another object's own
 * `toString` -- and then converts the narrowed function. Like the Array
 * borrows, a function that installs its own `toString` would be read through
 * it; the `Function.prototype` keys this reads are mandatory final-ledger
 * requirements, so a program that replaces them is refused, not rewritten,
 * and a file that declares its own `String` keeps the original call.
 */
const declaresName = (file: ts.SourceFile, name: string): boolean => {
  let found = false
  const visit = (node: ts.Node): void => {
    if (found) return
    if (
      (ts.isVariableDeclaration(node) ||
        ts.isParameter(node) ||
        ts.isFunctionDeclaration(node) ||
        ts.isClassDeclaration(node) ||
        ts.isBindingElement(node) ||
        ts.isImportSpecifier(node) ||
        ts.isImportClause(node) ||
        ts.isNamespaceImport(node)) &&
      node.name !== undefined &&
      ts.isIdentifier(node.name) &&
      node.name.text === name
    )
      found = true
    ts.forEachChild(node, visit)
  }
  visit(file)
  return found
}

const functionSourceCallText = (file: ts.SourceFile, node: ts.CallExpression): string | null => {
  const member = node.expression
  if (!ts.isPropertyAccessExpression(member) || member.name.text !== 'call') return null
  const toString = member.expression
  if (!ts.isPropertyAccessExpression(toString) || toString.name.text !== 'toString') return null
  const prototype = toString.expression
  if (!ts.isPropertyAccessExpression(prototype) || prototype.name.text !== 'prototype') return null
  if (!ts.isIdentifier(prototype.expression) || prototype.expression.text !== 'Function') return null
  const receiver = node.arguments[0]
  if (node.arguments.length !== 1 || !receiver || ts.isSpreadElement(receiver) || declaresName(file, 'String')) return null
  const typed = !isJavaScriptSource(file)
  return (
    `((gea_function_source${typed ? ': unknown' : ''})${typed ? ': string' : ''} => { ` +
    `if (typeof gea_function_source !== 'function') throw new TypeError('Function.prototype.toString requires that \\'this\\' be a Function'); ` +
    `return String(gea_function_source) })(${receiver.getText(file)})`
  )
}

/** Rewrite supported direct borrows and retain the own-query protocol requirements. */
const directCallEdits = (file: ts.SourceFile, objectProtocolsClosed: boolean, protocols: SourceTransformProtocol[]): Edit[] => {
  const found: Edit[] = []
  const visit = (node: ts.Node): void => {
    const functionSource = objectProtocolsClosed && ts.isCallExpression(node) ? functionSourceCallText(file, node) : null
    if (functionSource !== null) {
      found.push({ start: node.getStart(file), end: node.end, text: functionSource })
      protocols.push({ intrinsic: 'Function', prototypeKeys: ['toString', 'call'] })
      // The receiver is copied as written; an edit inside it would overlap this one.
      return
    }
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'call') {
      const borrowed = borrowedMemberOf(node.expression.expression)
      const objectTag = borrowed?.owner === 'Object' && borrowed.member === 'toString'
      const objectQuery = borrowed?.owner === 'Object' && ownQueryMember(borrowed.member)
      const text =
        borrowed && !objectTag && (!objectQuery || objectProtocolsClosed) && !node.arguments.some(ts.isSpreadElement)
          ? memberCallText(file, borrowed.owner, borrowed.member, node.arguments)
          : null
      if (text !== null) {
        found.push({ start: node.getStart(file), end: node.end, text })
        if (objectQuery && borrowed) protocols.push(...ownQueryProtocols(borrowed.member, false))
      }
    }
    ts.forEachChild(node, visit)
  }
  ts.forEachChild(file, visit)
  return found
}

/** A name this file declares more than once, at any scope -- disqualifying a borrowed binding of that name from the rewrite below. */
const multiplyDeclaredNames = (scope: ts.Node): ReadonlySet<string> => {
  const seen = new Set<string>()
  const repeated = new Set<string>()
  const note = (name: string): void => {
    if (seen.has(name)) repeated.add(name)
    seen.add(name)
  }
  const visit = (node: ts.Node): void => {
    if ((ts.isVariableDeclaration(node) || ts.isParameter(node) || ts.isBindingElement(node)) && ts.isIdentifier(node.name)) {
      note(node.name.text)
    } else if ((ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node)) && node.name) {
      note(node.name.text)
    }
    ts.forEachChild(node, visit)
  }
  ts.forEachChild(scope, visit)
  return repeated
}

/** A name this file assigns to anywhere -- a borrowed binding that is ever reassigned is left alone, the same conservative call `thisConstructorSourceTransform` makes for a reassigned `.constructor`. */
const assignedNames = (scope: ts.Node): ReadonlySet<string> => {
  const found = new Set<string>()
  const visit = (node: ts.Node): void => {
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isIdentifier(node.left)) {
      found.add(node.left.text)
    }
    ts.forEachChild(node, visit)
  }
  ts.forEachChild(scope, visit)
  return found
}

/**
 * Every top-level `var`/`let`/`const NAME = Function.prototype.call.bind(...)`
 * declaration, by name -- `file.statements` only, so a same-named local
 * declared inside a function or block never qualifies (its own scope already
 * shadows the borrow, and this transform does not attempt to reason about
 * which declaration a given call resolves to).
 */
const borrowedBindDeclarations = (
  file: ts.SourceFile
): ReadonlyMap<string, { readonly member: BorrowedMember; readonly initializer: ts.Expression }> => {
  const found = new Map<string, { readonly member: BorrowedMember; readonly initializer: ts.Expression }>()
  for (const statement of file.statements) {
    if (!ts.isVariableStatement(statement)) continue
    for (const declaration of statement.declarationList.declarations) {
      if (!ts.isIdentifier(declaration.name) || !declaration.initializer) continue
      const target = borrowedBindTargetOf(declaration.initializer)
      if (target) found.set(declaration.name.text, { member: target, initializer: declaration.initializer })
    }
  }
  return found
}

const ownQueryMember = (member: string): boolean => member === 'hasOwnProperty' || member === 'propertyIsEnumerable'
const ownQueryProtocols = (member: string, bound: boolean): readonly SourceTransformProtocol[] => [
  { intrinsic: 'Object', member: member === 'hasOwnProperty' ? 'hasOwn' : 'getOwnPropertyDescriptor' },
  { intrinsic: 'Object', prototypeKeys: [member] },
  { intrinsic: 'Function', prototypeKeys: bound ? ['call', 'bind'] : ['call'] },
  { intrinsic: 'Object', callablePrototypeMember: member, ownKeys: ['call'] },
  ...(bound ? ([{ intrinsic: 'Function', callablePrototypeMember: 'call', ownKeys: ['bind'] }] as const) : [])
]

const hasObjectProtocolShadow = (file: ts.SourceFile): boolean => {
  let shadowed = false
  const visit = (node: ts.Node): void => {
    if (shadowed) return
    if (
      (ts.isVariableDeclaration(node) ||
        ts.isParameter(node) ||
        ts.isFunctionDeclaration(node) ||
        ts.isFunctionExpression(node) ||
        ts.isClassDeclaration(node) ||
        ts.isClassExpression(node) ||
        ts.isBindingElement(node) ||
        ts.isImportSpecifier(node) ||
        ts.isImportClause(node) ||
        ts.isNamespaceImport(node)) &&
      node.name &&
      ts.isIdentifier(node.name) &&
      (node.name.text === 'Object' || node.name.text === 'Function')
    )
      shadowed = true
    ts.forEachChild(node, visit)
  }
  visit(file)
  return shadowed
}

const ownQueryBindingCallsAreComplete = (file: ts.SourceFile, name: string): boolean => {
  let closed = true
  const visit = (node: ts.Node): void => {
    if (!closed) return
    if (ts.isIdentifier(node) && node.text === name) {
      const parent = node.parent
      if (!(ts.isVariableDeclaration(parent) && parent.name === node)) {
        if (
          !ts.isCallExpression(parent) ||
          parent.expression !== node ||
          parent.arguments.length === 0 ||
          parent.arguments.some(ts.isSpreadElement)
        )
          closed = false
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(file)
  return closed
}

/** A private captured method with no value observer can use the native
 * own-membership operation. Its original capture must have executed before
 * every call, checked again against the final indexed source graph. */
const capturedOwnKeyEdits = (file: ts.SourceFile, protocols: SourceTransformProtocol[]): readonly Edit[] => {
  if (!isJavaScriptSource(file)) return []
  const bind = (ts as typeof ts & { bindSourceFile?: (file: ts.SourceFile, options: ts.CompilerOptions) => void }).bindSourceFile
  if (!bind) return []
  bind(file, { allowJs: true })
  if (!ts.isExternalModule(file) && !(file as ts.SourceFile & { commonJsModuleIndicator?: ts.Node }).commonJsModuleIndicator) return []
  const candidates = file.statements.flatMap((statement) =>
    ts.isVariableStatement(statement) && !statement.modifiers?.some(({ kind }) => kind === ts.SyntaxKind.ExportKeyword)
      ? statement.declarationList.declarations.filter((declaration) => {
          const initializer = declaration.initializer
          return (
            ts.isIdentifier(declaration.name) &&
            initializer !== undefined &&
            ts.isPropertyAccessExpression(initializer) &&
            !ts.isPropertyAccessChain(initializer) &&
            initializer.name.text === 'hasOwnProperty' &&
            ts.isPropertyAccessExpression(initializer.expression) &&
            !ts.isPropertyAccessChain(initializer.expression) &&
            initializer.expression.name.text === 'prototype' &&
            ts.isIdentifier(initializer.expression.expression) &&
            initializer.expression.expression.text === 'Object'
          )
        })
      : []
  )
  const edits: Edit[] = []
  let markerId = 0
  for (const candidate of candidates) {
    if (!candidate.initializer || !ts.isIdentifier(candidate.name)) continue
    const name = candidate.name.text
    const uses: ts.PropertyAccessExpression[] = []
    let closed = true
    const visit = (node: ts.Node): void => {
      if (!closed) return
      if (ts.isWithStatement(node) || (ts.isIdentifier(node) && node.text === 'eval')) {
        closed = false
        return
      }
      if (ts.isIdentifier(node) && node.text === name && node !== candidate.name) {
        const member = node.parent
        if (ts.isPropertyAccessExpression(member) && member.name === node) return
        const call = member.parent
        if (
          !ts.isPropertyAccessExpression(member) ||
          ts.isPropertyAccessChain(member) ||
          member.name.text !== 'call' ||
          !ts.isCallExpression(call) ||
          ts.isCallChain(call) ||
          call.expression !== member ||
          call.arguments.length !== 2 ||
          call.arguments.some(ts.isSpreadElement) ||
          node.getStart(file) < candidate.end
        ) {
          closed = false
          return
        }
        uses.push(member)
      }
      ts.forEachChild(node, visit)
    }
    ts.forEachChild(file, visit)
    if (!closed || uses.length === 0) continue
    while (file.text.includes(`@gea-own-key-capture-${markerId}:`)) markerId++
    const marker = `@gea-own-key-capture-${markerId++}:`
    protocols.push(...ownQueryProtocols('hasOwnProperty', false))
    protocols.push({
      intrinsic: 'Object',
      member: 'hasOwn',
      ownKeyCapture: { marker, calls: uses.length }
    })
    edits.push({ start: candidate.initializer.getStart(file), end: candidate.initializer.end, text: `(/*${marker}initializer*/null)` })
    for (const [index, use] of uses.entries()) {
      edits.push({ start: use.getStart(file), end: use.end, text: `Object./*${marker}${index}*/hasOwn` })
    }
  }
  return edits
}

/** Canonicalize an unobservable module-local capture of Object.assign. The
 * final mutation ledger must prove the capture and the later reads agree. */
const capturedObjectAssignEdits = (
  file: ts.SourceFile
): {
  readonly edits: readonly Edit[]
  readonly capture: { readonly marker: string; readonly calls: number } | null
} => {
  const none = { edits: [], capture: null }
  if (!isJavaScriptSource(file) || hasObjectProtocolShadow(file)) return none
  const binding = ts as typeof ts & { bindSourceFile?: (file: ts.SourceFile, options: ts.CompilerOptions) => void }
  if (!binding.bindSourceFile) return none
  binding.bindSourceFile(file, { allowJs: true })
  const commonJs = (file as ts.SourceFile & { commonJsModuleIndicator?: ts.Node }).commonJsModuleIndicator !== undefined
  if (!commonJs && !ts.isExternalModule(file)) return none
  // An ESM dependency can call a hoisted export before this module evaluates.
  if (file.statements.some((stmt) => ts.isImportDeclaration(stmt) || (ts.isExportDeclaration(stmt) && stmt.moduleSpecifier))) return none

  const prefixSafe = (stmt: ts.Statement): boolean =>
    ts.isFunctionDeclaration(stmt) ||
    (ts.isExpressionStatement(stmt) && ts.isStringLiteral(stmt.expression)) ||
    (ts.isExportDeclaration(stmt) &&
      !stmt.moduleSpecifier &&
      stmt.exportClause !== undefined &&
      ts.isNamedExports(stmt.exportClause) &&
      stmt.exportClause.elements.length === 0) ||
    (commonJs &&
      ts.isVariableStatement(stmt) &&
      stmt.declarationList.declarations.every(
        ({ name, initializer }) =>
          ts.isIdentifier(name) &&
          (initializer === undefined ||
            initializer.kind === ts.SyntaxKind.NullKeyword ||
            (ts.isCallExpression(initializer) &&
              ts.isIdentifier(initializer.expression) &&
              initializer.expression.text === 'require' &&
              initializer.arguments.length === 1 &&
              ts.isStringLiteral(initializer.arguments[0]!)))
      ))
  let capture: ts.VariableDeclaration | undefined
  for (const stmt of file.statements) {
    if (ts.isVariableStatement(stmt) && !stmt.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword)) {
      const first = stmt.declarationList.declarations[0]
      const initializer = first?.initializer
      if (
        first &&
        ts.isIdentifier(first.name) &&
        initializer &&
        ts.isPropertyAccessExpression(initializer) &&
        ts.isIdentifier(initializer.expression) &&
        initializer.expression.text === 'Object' &&
        initializer.name.text === 'assign'
      ) {
        capture = first
        break
      }
    }
    if (!prefixSafe(stmt)) return none
  }
  if (!capture || !capture.initializer || !ts.isIdentifier(capture.name)) return none

  const name = capture.name.text
  let markerId = 0
  while (file.text.includes(`@gea-assign-capture-${markerId}:`)) markerId++
  const marker = `@gea-assign-capture-${markerId}:`
  const calls: Edit[] = []
  let closed = true
  let keepsCapture = false
  const visit = (node: ts.Node): void => {
    if (!closed) return
    if (ts.isWithStatement(node) || (ts.isIdentifier(node) && node.text === 'eval')) {
      closed = false
      return
    }
    if (
      commonJs &&
      ts.isIdentifier(node) &&
      node.text === 'require' &&
      !(ts.isCallExpression(node.parent) && node.parent.expression === node)
    ) {
      // A shadowed or reassigned loader could call a private hoisted
      // function before this binding's initializer.
      closed = false
      return
    }
    if (ts.isIdentifier(node) && node.text === name && node !== capture.name) {
      const call = node.parent
      if (ts.isPropertyAccessExpression(call) && call.name === node) return
      if (!ts.isCallExpression(call) || call.expression !== node || call.questionDotToken || node.getStart(file) < capture.end) {
        closed = false
        return
      }
      // Other direct calls cannot rebind the capture. Preserve them and
      // the initializer while canonicalizing the literal-target copies.
      if (call.arguments.length >= 2 && ts.isObjectLiteralExpression(call.arguments[0]!) && !call.arguments.some(ts.isSpreadElement)) {
        calls.push({ start: node.getStart(file), end: node.end, text: `Object./*${marker}${calls.length}*/assign` })
      } else keepsCapture = true
    }
    ts.forEachChild(node, visit)
  }
  ts.forEachChild(file, visit)
  if (!closed || calls.length === 0) return none
  return {
    capture: { marker, calls: calls.length },
    edits: [
      ...calls,
      {
        start: capture.initializer.getStart(file),
        end: capture.initializer.end,
        text: `(/*${marker}initializer*/${keepsCapture ? capture.initializer.getText(file) : 'null'})`
      }
    ]
  }
}

const sourceFileFor = ({ fileName, text }: { readonly fileName: string; readonly text: string }): ts.SourceFile =>
  ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true, undefined)

/** Methods copied to a private constructor prototype are checked against the
 * receiving instance, while the original property copy retains its runtime order. */
const prototypeAssignReceiverEditsIn = (scope: ts.SourceFile | ts.Block, file: ts.SourceFile): readonly Edit[] => {
  const moduleScope =
    scope === file &&
    (ts.isExternalModule(file) || (file as ts.SourceFile & { commonJsModuleIndicator?: ts.Node }).commonJsModuleIndicator !== undefined)
  const owner = ts.isBlock(scope) ? scope.parent : scope
  const captures = new Map<string, { name: ts.Identifier; end: number; direct: boolean }>()
  for (const statement of scope.statements) {
    if (!ts.isVariableStatement(statement)) continue
    for (const { name, initializer } of statement.declarationList.declarations) {
      if (!initializer) continue
      let value = initializer
      while (ts.isParenthesizedExpression(value)) value = value.expression
      if (
        ts.isIdentifier(name) &&
        ts.isPropertyAccessExpression(value) &&
        value.name.text === 'assign' &&
        ts.isIdentifier(value.expression) &&
        value.expression.text === 'Object'
      )
        captures.set(name.text, { name, end: statement.end, direct: value === initializer })
    }
  }
  if (captures.size === 0) return []
  const repeated = multiplyDeclaredNames(owner)
  const edits: Edit[] = []
  for (const factory of scope.statements) {
    if (!ts.isFunctionDeclaration(factory) || !factory.name || !factory.body || repeated.has(factory.name.text)) continue
    const [ctor, install, returned, ...rest] = factory.body.statements
    if (
      rest.length ||
      !ctor ||
      !ts.isFunctionDeclaration(ctor) ||
      !ctor.name ||
      !ctor.body ||
      !install ||
      !ts.isExpressionStatement(install) ||
      !ts.isCallExpression(install.expression) ||
      !returned ||
      !ts.isReturnStatement(returned) ||
      !returned.expression ||
      !ts.isIdentifier(returned.expression) ||
      returned.expression.text !== ctor.name.text
    )
      continue
    const call = install.expression
    if (!ts.isIdentifier(call.expression) || call.questionDotToken || call.arguments.length !== 2) continue
    const capture = captures.get(call.expression.text)
    if (capture === undefined || repeated.has(capture.name.text)) continue
    const [target, methods] = call.arguments
    if (
      !target ||
      !ts.isPropertyAccessExpression(target) ||
      target.name.text !== 'prototype' ||
      !ts.isIdentifier(target.expression) ||
      target.expression.text !== ctor.name.text ||
      !methods ||
      !ts.isObjectLiteralExpression(methods)
    )
      continue
    const observedEarly = (node: ts.Node): boolean => {
      if (ts.isWithStatement(node) || (ts.isIdentifier(node) && node.text === 'eval')) return true
      if (ts.isIdentifier(node) && node.text === capture.name.text && node !== capture.name) {
        const parent = node.parent
        if (
          !(ts.isPropertyAccessExpression(parent) && parent.name === node) &&
          !(ts.isCallExpression(parent) && parent.expression === node && !parent.questionDotToken)
        )
          return true
      }
      if (ts.isIdentifier(node) && node.text === factory.name!.text && node !== factory.name) {
        const parent = node.parent
        if (ts.isPropertyAccessExpression(parent) && parent.name === node) return false
        if (
          !ts.isCallExpression(parent) ||
          parent.expression !== node ||
          !ts.isVariableDeclaration(parent.parent) ||
          parent.parent.initializer !== parent ||
          !ts.isVariableDeclarationList(parent.parent.parent) ||
          !ts.isVariableStatement(parent.parent.parent.parent) ||
          parent.parent.parent.parent.parent !== scope
        )
          return true
        if (node.getStart(file) < capture.end) return true
      }
      return ts.forEachChild(node, observedEarly) === true
    }
    if (observedEarly(owner)) continue
    // Canonicalize a capture whose only consumer is this proven install.
    // Leave shared aliases in the original representation so their whole
    // invocation inventory remains visible to the mutation census.
    const hasOtherUse = (node: ts.Node): boolean =>
      (ts.isIdentifier(node) &&
        node.text === capture.name.text &&
        node !== capture.name &&
        node !== call.expression &&
        !(ts.isPropertyAccessExpression(node.parent) && node.parent.name === node)) ||
      ts.forEachChild(node, hasOtherUse) === true
    // A prior capture rewrite already has consumers absent from this AST.
    // Keep its prototype call through the surviving alias.
    if (moduleScope && capture.direct && !hasOtherUse(file))
      edits.push({ start: call.expression.getStart(file), end: call.expression.end, text: 'Object.assign' })
    for (const property of methods.properties) {
      if (
        !ts.isPropertyAssignment(property) ||
        !ts.isIdentifier(property.name) ||
        !ts.isFunctionExpression(property.initializer) ||
        ts.getJSDocThisTag(property.initializer)
      )
        continue
      const start = property.initializer.getStart(file)
      edits.push({ start, end: start, text: `/** @this {${ctor.name.text}} @gea-inferred-prototype-receiver */ ` })
    }
  }
  return edits
}

const prototypeAssignReceiverEdits = (file: ts.SourceFile): readonly Edit[] => {
  if (!isJavaScriptSource(file) || hasObjectProtocolShadow(file)) return []
  const edits = [...prototypeAssignReceiverEditsIn(file, file)]
  const visit = (node: ts.Node): void => {
    if (ts.isBlock(node) && ts.isFunctionLike(node.parent) && 'body' in node.parent && node.parent.body === node) {
      edits.push(...prototypeAssignReceiverEditsIn(node, file))
    }
    ts.forEachChild(node, visit)
  }
  ts.forEachChild(file, visit)
  return edits
}

const applyAssignEdits = (input: string, edits: readonly Edit[], protocol: SourceTransformProtocol): SourceTransformOutput | null => {
  if (edits.length === 0) return null
  let text = input
  for (const edit of [...edits].sort((a, b) => b.start - a.start)) text = text.slice(0, edit.start) + edit.text + text.slice(edit.end)
  return { protocolVersion: 1, text, protocols: [protocol] }
}

export const capturedObjectAssignSourceTransform = (input: {
  readonly fileName: string
  readonly text: string
}): SourceTransformOutput | null => {
  if (!input.text.includes('Object.assign')) return null
  const captured = capturedObjectAssignEdits(sourceFileFor(input))
  return captured.capture
    ? applyAssignEdits(input.text, captured.edits, { intrinsic: 'Object', member: 'assign', assignCapture: captured.capture })
    : null
}

export const prototypeAssignReceiverSourceTransform = (input: {
  readonly fileName: string
  readonly text: string
}): SourceTransformOutput | null =>
  input.text.includes('Object.assign')
    ? applyAssignEdits(input.text, prototypeAssignReceiverEdits(sourceFileFor(input)), { intrinsic: 'Object', member: 'assign' })
    : null

export const borrowedBuiltinCallBindSourceTransformWithProtocols = (input: {
  readonly fileName: string
  readonly text: string
}): SourceTransformOutput | null => {
  if (!input.text.includes('prototype')) return null
  const file = sourceFileFor(input)
  const protocols: SourceTransformProtocol[] = []
  const objectProtocolsClosed = !hasObjectProtocolShadow(file)
  const edits: Edit[] = [...directCallEdits(file, objectProtocolsClosed, protocols)]
  if (objectProtocolsClosed) edits.push(...capturedOwnKeyEdits(file, protocols))
  const declarations = borrowedBindDeclarations(file)
  if (declarations.size > 0) {
    const disqualified = new Set([...multiplyDeclaredNames(file), ...assignedNames(file)])
    // A lexical Function/Object shadow makes the borrowed identity unknown at
    // this pre-checker stage. Keep that expression for ordinary authentication.
    let shadowsTagOwner = false
    let mayMutateTagBuiltin = false
    const scanShadow = (node: ts.Node): void => {
      if (
        (ts.isVariableDeclaration(node) ||
          ts.isParameter(node) ||
          ts.isFunctionDeclaration(node) ||
          ts.isClassDeclaration(node) ||
          ts.isBindingElement(node) ||
          ts.isImportSpecifier(node) ||
          ts.isImportClause(node) ||
          ts.isNamespaceImport(node)) &&
        node.name &&
        ts.isIdentifier(node.name) &&
        (node.name.text === 'Function' || node.name.text === 'Object')
      )
        shadowsTagOwner = true
      // Without checker alias facts, a property mutation may reach the
      // captured builtin. Preserve the original binding in that case.
      if (
        (ts.isBinaryExpression(node) &&
          node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
          node.operatorToken.kind <= ts.SyntaxKind.LastAssignment &&
          !ts.isIdentifier(node.left)) ||
        ts.isDeleteExpression(node) ||
        ((ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) &&
          (node.operator === ts.SyntaxKind.PlusPlusToken || node.operator === ts.SyntaxKind.MinusMinusToken) &&
          !ts.isIdentifier(node.operand)) ||
        (ts.isCallExpression(node) &&
          ts.isPropertyAccessExpression(node.expression) &&
          ['defineProperty', 'defineProperties', 'setPrototypeOf', 'assign'].includes(node.expression.name.text))
      )
        mayMutateTagBuiltin = true
      ts.forEachChild(node, scanShadow)
    }
    scanShadow(file)
    const usable = new Map(
      [...declarations].filter(
        ([name, bound]) =>
          !disqualified.has(name) &&
          (bound.member.owner !== 'Object' ||
            !ownQueryMember(bound.member.member) ||
            (objectProtocolsClosed && ownQueryBindingCallsAreComplete(file, name))) &&
          !((shadowsTagOwner || mayMutateTagBuiltin) && bound.member.owner === 'Object' && bound.member.member === 'toString')
      )
    )
    if (usable.size > 0) {
      const visit = (node: ts.Node): void => {
        if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
          const bound = usable.get(node.expression.text)
          const text = bound ? memberCallText(file, bound.member.owner, bound.member.member, node.arguments) : null
          if (text !== null) edits.push({ start: node.getStart(file), end: node.end, text })
        }
        ts.forEachChild(node, visit)
      }
      ts.forEachChild(file, visit)
      // The declaration's own initializer is neutralised last: every call this
      // transform is going to rewrite has already been queued above, so by the
      // time these edits apply, nothing left in the program still reads the
      // exotic `(...args: any[]) => any` value this produced.
      for (const { initializer, member } of usable.values()) {
        edits.push({ start: initializer.getStart(file), end: initializer.end, text: 'null' })
        if (member.owner === 'Object' && ownQueryMember(member.member)) protocols.push(...ownQueryProtocols(member.member, true))
      }
    }
  }
  if (edits.length === 0) return null
  let rewritten = input.text
  for (const edit of [...edits].sort((a, b) => b.start - a.start)) {
    rewritten = rewritten.slice(0, edit.start) + edit.text + rewritten.slice(edit.end)
  }
  return { protocolVersion: 1, text: rewritten, protocols }
}

export const borrowedBuiltinCallBindSourceTransform = (input: { readonly fileName: string; readonly text: string }): string | null =>
  borrowedBuiltinCallBindSourceTransformWithProtocols(input)?.text ?? null
