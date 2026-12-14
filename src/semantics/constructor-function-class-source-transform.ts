import ts from '#typescript'
import { isStrictContext } from './normalize/producers/shared.js'

/**
 * A pre-class constructor function and the methods its script assigns onto
 * `F.prototype`, rewritten into the class it is.
 *
 * ## The shape
 *
 * Many small npm packages are ES5:
 *
 *     function Pager (pageSize, opts) {
 *       if (!(this instanceof Pager)) return new Pager(pageSize, opts)
 *       this.length = 0
 *       ...
 *     }
 *     Pager.prototype.get = function (i, noAllocate) { ... }
 *
 * The checker infers the instance type from the `this.x =` writes and the
 * prototype assignments, but an instance of such a function is a record with
 * no prototype chain and no method table, so every method read is refused
 * (`producers/properties.ts`, "model the constructor as the class it is").
 * A class states the same members in the one form every later layer already
 * compiles: the constructor body becomes `constructor`, each prototype
 * assignment becomes a method.
 *
 * ## What the rewrite preserves, and what it does not
 *
 * - Every body keeps its text, parameters and JSDoc.
 * - When the class exists: a function declaration is hoisted, a class is not,
 *   and such a module's first line may well be `module.exports = Pager`. The class goes
 *   at the head of the file, after the directive prologue. Its definition has
 *   no heritage clause, no computed key and no field, so evaluating it runs
 *   nothing and reads nothing -- exactly as early and as inert as the hoisted
 *   function it replaces.
 * - The call-without-`new` guard (`if (!(this instanceof F)) return new F(a,
 *   b)`, the whole guard, forwarding every parameter in order) says a plain
 *   `F(a, b)` IS `new F(a, b)`. A class cannot be called, so a guarded `F`
 *   stays a function -- one whose body is that construction -- and the class
 *   takes the name `F$class`. Every `new F(...)` and `instanceof F` in the file
 *   names the class. `new F(...)` from another module still answers the class
 *   instance the factory returns; `x instanceof F` there reads the factory's
 *   own, unrelated `prototype` and answers `false`.
 * - Class bodies are strict code. A sloppy-mode body that relied on sloppy
 *   semantics would change; neither package does.
 * - For a chained store, the source Function and its installs stay in place.
 *   The generated method declarations supply the checker and native slot
 *   layout, and the compiler leaves their prototype properties absent until
 *   the assignments. The shared rewrite requires strict code and checks that
 *   construction can first occur after the installs.
 *
 * Refused, leaving the file as written: a prototype member that is not a
 * plain `function` expression (a data value, an arrow), one assigned twice or
 * named `constructor`, `F.prototype` read anywhere else, `F` used as a value
 * (passed, stored, given static members, inherited from), a constructor that
 * returns a value or reads `new.target`, a named method expression that reads
 * its own name, and an unguarded `F` called without `new`.
 *
 * Text in, text out, spliced from the end backward, like the other transforms
 * in this directory.
 */

const isJavaScriptFile = (fileName: string): boolean => fileName.endsWith('.js') || fileName.endsWith('.mjs') || fileName.endsWith('.cjs')

const unwrap = (expression: ts.Expression): ts.Expression =>
  ts.isParenthesizedExpression(expression) ? unwrap(expression.expression) : expression

interface Method {
  readonly statement: ts.ExpressionStatement
  readonly name: string
  readonly value: ts.FunctionExpression
  readonly deferred?: true
}

interface PrototypeTarget {
  readonly className: string
  readonly name: string
}

interface Edit {
  readonly start: number
  readonly end: number
  readonly text: string
}

const prototypeTargetOf = (target: ts.Expression): PrototypeTarget | null => {
  if (!ts.isPropertyAccessExpression(target) || !ts.isIdentifier(target.name)) return null
  const owner = target.expression
  if (!ts.isPropertyAccessExpression(owner) || owner.name.text !== 'prototype' || !ts.isIdentifier(owner.expression)) return null
  return { className: owner.expression.text, name: target.name.text }
}

/** One function allocation, with targets ordered as JavaScript performs the stores. */
export const prototypeFunctionInstallOf = (
  statement: ts.Statement
): {
  readonly value: ts.FunctionExpression
  readonly targets: readonly PrototypeTarget[]
} | null => {
  if (!ts.isExpressionStatement(statement)) return null
  const targets: PrototypeTarget[] = []
  let value = statement.expression
  while (ts.isBinaryExpression(value) && value.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
    const target = prototypeTargetOf(value.left)
    if (!target) return null
    targets.push(target)
    value = unwrap(value.right)
  }
  return targets.length > 0 && ts.isFunctionExpression(value) ? { value, targets: targets.reverse() } : null
}

/** The class method rewrite can only represent an installation into one slot. */
const prototypeMethodOf = (statement: ts.Statement): (Method & PrototypeTarget) | null => {
  if (!ts.isExpressionStatement(statement)) return null
  const install = prototypeFunctionInstallOf(statement)
  if (install?.targets.length !== 1) return null
  return { statement, ...install.targets[0]!, value: install.value }
}

/** Whether `node` reads `name` as an identifier anywhere, ignoring property-name positions. */
const readsName = (node: ts.Node, name: string): boolean => {
  const visit = (child: ts.Node): boolean => {
    if (ts.isIdentifier(child) && child.text === name) {
      const parent = child.parent
      if (ts.isPropertyAccessExpression(parent) && parent.name === child) return false
      if ((ts.isPropertyAssignment(parent) || ts.isMethodDeclaration(parent)) && parent.name === child) return false
      return true
    }
    return ts.forEachChild(child, visit) ?? false
  }
  return visit(node)
}

/** Whether the function's own body (not a nested function's) returns a value or reads `new.target`. */
const constructorBodyRefused = (body: ts.Block, guard: ts.Statement | null): boolean => {
  const visit = (node: ts.Node): boolean => {
    if (node === guard) return false
    if (ts.isMetaProperty(node) && node.keywordToken === ts.SyntaxKind.NewKeyword) return true
    if (ts.isReturnStatement(node) && node.expression !== undefined) return true
    if (ts.isFunctionLike(node) && !ts.isArrowFunction(node)) return false
    if (ts.isClassLike(node)) return false
    return ts.forEachChild(node, visit) ?? false
  }
  return ts.forEachChild(body, visit) ?? false
}

const readsNewTarget = (node: ts.Node): boolean =>
  (ts.isMetaProperty(node) && node.keywordToken === ts.SyntaxKind.NewKeyword) || (ts.forEachChild(node, readsNewTarget) ?? false)

/** `if (!(this instanceof F)) return new F(<every parameter, in order>)`, the whole first statement. */
const callGuardOf = (fn: ts.FunctionDeclaration, className: string): ts.IfStatement | null => {
  const first = fn.body?.statements[0]
  if (!first || !ts.isIfStatement(first) || first.elseStatement) return null
  const test = unwrap(first.expression)
  if (!ts.isPrefixUnaryExpression(test) || test.operator !== ts.SyntaxKind.ExclamationToken) return null
  const check = unwrap(test.operand)
  if (
    !ts.isBinaryExpression(check) ||
    check.operatorToken.kind !== ts.SyntaxKind.InstanceOfKeyword ||
    check.left.kind !== ts.SyntaxKind.ThisKeyword ||
    !ts.isIdentifier(check.right) ||
    check.right.text !== className
  )
    return null
  let then = first.thenStatement
  if (ts.isBlock(then)) {
    if (then.statements.length !== 1) return null
    then = then.statements[0]!
  }
  if (!ts.isReturnStatement(then) || !then.expression) return null
  const construction = unwrap(then.expression)
  if (!ts.isNewExpression(construction) || !ts.isIdentifier(construction.expression) || construction.expression.text !== className)
    return null
  const args = construction.arguments ?? ts.factory.createNodeArray()
  if (args.length !== fn.parameters.length) return null
  for (const [index, parameter] of fn.parameters.entries()) {
    const arg = args[index]!
    if (!ts.isIdentifier(parameter.name) || parameter.dotDotDotToken || parameter.initializer) return null
    if (!ts.isIdentifier(arg) || arg.text !== parameter.name.text) return null
  }
  return first
}

type Use = 'construct' | 'call' | 'instanceof' | 'export' | 'declaration' | 'prototype-member' | 'prototype-identity' | 'other'

/** How one read of the name `F` uses it. */
const useOf = (identifier: ts.Identifier, fn: ts.FunctionDeclaration, methods: ReadonlySet<ts.Node>): Use => {
  const parent = identifier.parent
  if (parent === fn) return 'declaration'
  if (ts.isNewExpression(parent) && parent.expression === identifier) return 'construct'
  if (ts.isCallExpression(parent) && parent.expression === identifier) return 'call'
  if (ts.isBinaryExpression(parent) && parent.right === identifier && parent.operatorToken.kind === ts.SyntaxKind.InstanceOfKeyword)
    return 'instanceof'
  if (ts.isPropertyAccessExpression(parent) && parent.expression === identifier && parent.name.text === 'prototype') {
    const member = parent.parent
    if (!ts.isPropertyAccessExpression(member) || member.expression !== parent || ts.isPropertyAccessChain(member)) return 'other'
    if (methods.has(member.parent)) return 'prototype-member'
    const comparison = member.parent
    if (
      ts.isBinaryExpression(comparison) &&
      (comparison.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken ||
        comparison.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsEqualsToken)
    )
      return 'prototype-identity'
    return 'other'
  }
  if (ts.isExportAssignment(parent)) return 'export'
  // `module.exports = F`, `exports.name = F`, `module.exports.name = F`.
  if (ts.isBinaryExpression(parent) && parent.right === identifier && parent.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
    const text = parent.left.getText()
    if (/^(?:module\.exports|exports|module\.exports\.[\w$]+|exports\.[\w$]+)$/.test(text)) return 'export'
  }
  return 'other'
}

/** Every identifier reading `name` outside property-name positions. */
const identifiersNamed = (scope: ts.Node, name: string): ts.Identifier[] => {
  const found: ts.Identifier[] = []
  const visit = (node: ts.Node): void => {
    if (ts.isIdentifier(node) && node.text === name) {
      const parent = node.parent
      const namePosition =
        (ts.isPropertyAccessExpression(parent) && parent.name === node) ||
        ((ts.isPropertyAssignment(parent) || ts.isMethodDeclaration(parent) || ts.isPropertyDeclaration(parent)) && parent.name === node)
      if (!namePosition) found.push(node)
    }
    ts.forEachChild(node, visit)
  }
  visit(scope)
  return found
}

/** A statement's own leading comments (its JSDoc), from its full start to its first token. */
const leadingText = (node: ts.Node, file: ts.SourceFile): string => {
  const text = file.text.slice(node.getFullStart(), node.getStart(file)).trim()
  return text.length > 0 ? `${text}\n  ` : ''
}

/** Source text of `[start, end)` with the rename edits inside it applied. */
const sliceWith = (file: ts.SourceFile, start: number, end: number, renames: readonly Edit[]): string => {
  let text = ''
  let at = start
  for (const rename of renames) {
    if (rename.start < start || rename.end > end) continue
    text += file.text.slice(at, rename.start) + rename.text
    at = rename.end
  }
  return text + file.text.slice(at, end)
}

const parameterListText = (parameters: ts.NodeArray<ts.ParameterDeclaration>, file: ts.SourceFile, renames: readonly Edit[]): string =>
  parameters.length === 0 ? '' : sliceWith(file, parameters[0]!.getStart(file), parameters.end, renames)

const constructionAfterInstalls = (identifier: ts.Identifier, scope: ts.SourceFile | ts.Block, lastInstall: number): boolean => {
  for (let node: ts.Node | undefined = identifier.parent; node && node !== scope; node = node.parent) {
    if (ts.isFunctionExpression(node)) {
      if (!ts.isSourceFile(scope)) return false
      const assignment = node.parent
      if (
        !ts.isBinaryExpression(assignment) ||
        assignment.right !== node ||
        assignment.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
        !/^(?:module\.exports|exports)\.[\w$]+$/.test(assignment.left.getText(scope))
      )
        return false
      const statement = assignment.parent
      return ts.isExpressionStatement(statement) && statement.parent === scope && statement.getStart(scope) >= lastInstall
    }
    if (ts.isFunctionLike(node) || ts.isClassLike(node)) return false
    if (node.parent === scope) return node.getStart() >= lastInstall
  }
  return false
}

const nestedConstructionAfterInstalls = (scope: ts.Block, lastInstall: number) => {
  type Local = ts.FunctionDeclaration | ts.VariableDeclaration
  const checking = new Set<Local>()
  const checked = new Map<Local, boolean>()
  const usedAfter = (binding: Local, name: ts.Identifier): boolean => {
    const previous = checked.get(binding)
    if (previous !== undefined) return previous
    // A recursive edge cannot begin a new activation by itself.
    if (checking.has(binding)) return true
    checking.add(binding)
    const known = identifiersNamed(scope, name.text).every((reference) => reference === name || after(reference))
    checking.delete(binding)
    checked.set(binding, known)
    return known
  }
  const earlyRecordOf = (site: ts.Node): (ts.VariableDeclaration & { readonly name: ts.Identifier }) | undefined => {
    const property = site.parent
    if (
      ((ts.isPropertyAssignment(property) && property.initializer === site) ||
        (ts.isShorthandPropertyAssignment(property) && property.name === site)) &&
      (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name)) &&
      property.name.text !== '__proto__'
    ) {
      const record = property.parent
      const declaration = record.parent
      if (
        ts.isObjectLiteralExpression(record) &&
        ts.isVariableDeclaration(declaration) &&
        declaration.initializer === record &&
        ts.isIdentifier(declaration.name) &&
        ts.isVariableDeclarationList(declaration.parent) &&
        ts.isVariableStatement(declaration.parent.parent) &&
        declaration.parent.parent.parent === scope &&
        declaration.parent.parent.getStart() < lastInstall
      )
        return declaration as ts.VariableDeclaration & { readonly name: ts.Identifier }
    }
    return undefined
  }
  const after = (site: ts.Node): boolean => {
    for (let node: ts.Node | undefined = site; node && node !== scope; node = node.parent) {
      if (node === site || ts.isFunctionExpression(node) || ts.isArrowFunction(node)) {
        const record = earlyRecordOf(node)
        if (record) return usedAfter(record, record.name)
      }
      if (ts.isFunctionDeclaration(node) && node.parent === scope) {
        if (!node.name) return false
        return usedAfter(node, node.name)
      }
      // A function expression can run only after the enclosing expression
      // creates it. Its first possible execution is that creation point.
      if (node.parent === scope) return node.getStart() >= lastInstall
    }
    return false
  }
  return after
}

/** The rewrite of one constructor function, or null when any use falls outside what the class states. */
const rewriteOf = (
  fn: ts.FunctionDeclaration,
  file: ts.SourceFile,
  methods: readonly Method[],
  scope: ts.SourceFile | ts.Block = file
): { readonly classText: string; readonly edits: readonly Edit[] } | null => {
  const className = fn.name!.text
  if (fn.typeParameters || fn.asteriskToken || fn.modifiers?.length) return null
  const names = new Set<string>()
  for (const method of methods) {
    if (method.name === 'constructor' || names.has(method.name)) return null
    names.add(method.name)
    if (readsNewTarget(method.value.body)) return null
    if (method.value.name && readsName(method.value.body, method.value.name.text)) return null
  }
  const guard = callGuardOf(fn, className)
  if (constructorBodyRefused(fn.body!, guard)) return null
  const methodStatements = new Set<ts.Node>()
  for (const method of methods) {
    let expression = method.statement.expression
    while (ts.isBinaryExpression(expression) && expression.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
      methodStatements.add(expression)
      expression = unwrap(expression.right)
    }
  }
  const uses = identifiersNamed(file, className).map((identifier) => ({ identifier, use: useOf(identifier, fn, methodStatements) }))
  if (uses.some(({ use }) => use === 'other')) return null
  if (!guard && uses.some(({ use }) => use === 'call')) return null
  if (methods.some((method) => method.deferred)) {
    if (guard) return null
    const lastInstall = Math.max(...methods.map((method) => method.statement.end))
    const constructedAfter = ts.isBlock(scope)
      ? nestedConstructionAfterInstalls(scope, lastInstall)
      : (name: ts.Identifier) => constructionAfterInstalls(name, scope, lastInstall)
    if (
      uses.some(
        ({ identifier, use }) =>
          use !== 'declaration' &&
          use !== 'prototype-member' &&
          !(
            (use === 'construct' ||
              (use === 'prototype-identity' &&
                ts.isPropertyAccessExpression(identifier.parent.parent) &&
                names.has(identifier.parent.parent.name.text))) &&
            constructedAfter(identifier)
          )
      )
    )
      return null
  } else if (uses.some(({ use }) => use === 'prototype-identity')) return null
  const instanceName = guard ? `${className}$class` : className
  if (guard && identifiersNamed(file, instanceName).length > 0) return null
  const renames: Edit[] = guard
    ? uses
        .filter(({ identifier, use }) => {
          if (use !== 'construct' && use !== 'instanceof') return false
          // The guard's own `this instanceof F` / `new F(...)` is dropped with the guard.
          return identifier.getStart(file) < guard.getStart(file) || identifier.getStart(file) >= guard.end
        })
        .map(({ identifier }) => ({ start: identifier.getStart(file), end: identifier.end, text: instanceName }))
        .sort((a, b) => a.start - b.start)
    : []
  const body = fn.body!
  const bodyText = guard
    ? `{${sliceWith(file, body.getStart(file) + 1, guard.getFullStart(), renames)}${sliceWith(file, guard.end, body.end, renames)}`
    : sliceWith(file, body.getStart(file), body.end, renames)
  const members = [
    `${leadingText(fn, file)}constructor(${parameterListText(fn.parameters, file, renames)}) ${bodyText}`,
    ...methods.map((method) => {
      const value = method.value
      const prefix = `${value.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.AsyncKeyword) ? 'async ' : ''}${value.asteriskToken ? '*' : ''}`
      const parameterTags = method.deferred
        ? ts
            .getJSDocTags(value)
            .filter(ts.isJSDocParameterTag)
            .map((tag) => tag.getText(file))
        : []
      const deferred = method.deferred
        ? `/**\n   * @geaDeferredPrototypeInstall${parameterTags.map((tag) => `\n   * ${tag}`).join('')}\n   */\n  `
        : ''
      // A deferred method that returns no value needs only its parameter
      // list for the slot signature. Analyzing copies of the real body
      // invents extra receiver and call origins before the original store.
      const methodBody =
        method.deferred && !value.asteriskToken && !constructorBodyRefused(value.body, null)
          ? '{}'
          : sliceWith(file, value.body.getStart(file), value.body.end, renames)
      return `${leadingText(method.statement, file)}${deferred}${prefix}${method.name}(${parameterListText(value.parameters, file, renames)}) ${methodBody}`
    })
  ]
  const classText = `class ${instanceName} {\n  ${members.join('\n\n  ')}\n}\n`
  const edits: Edit[] = [
    ...methods
      .filter((method) => !method.deferred)
      .map((method) => ({ start: method.statement.getFullStart(), end: method.statement.end, text: '' })),
    ...renames
      .filter((rename) => rename.start < fn.getFullStart() || rename.start >= fn.end)
      .filter((rename) => !methods.some((method) => rename.start >= method.statement.getFullStart() && rename.end <= method.statement.end)),
    {
      start: fn.getFullStart(),
      end: fn.end,
      text: guard
        ? `${file.text.slice(fn.getFullStart(), fn.getStart(file))}function ${className}(${parameterListText(fn.parameters, file, [])}) {\n  return new ${instanceName}(${fn.parameters
            .map((parameter) => parameter.name.getText(file))
            .join(', ')})\n}`
        : ''
    }
  ]
  return { classText, edits }
}

/** Where a hoisted class goes: after a shebang line and the directive prologue (`'use strict'`), so both stay what they are. */
const headOf = (file: ts.SourceFile): number => {
  let at = file.text.startsWith('#!') ? file.text.indexOf('\n') + 1 || file.text.length : 0
  for (const statement of file.statements) {
    if (!ts.isExpressionStatement(statement) || !ts.isStringLiteral(statement.expression)) break
    at = statement.end
  }
  return at
}

const applyEdits = (text: string, edits: Edit[]): string => {
  for (const edit of edits.sort((a, b) => b.start - a.start || b.end - a.end))
    text = `${text.slice(0, edit.start)}${edit.text}${text.slice(edit.end)}`
  return text
}

/** All owners of one shared Function have to change together. The original
 * assignment stays in place, and the synthetic methods only describe slots. */
const rewriteShared = (file: ts.SourceFile, scope: ts.SourceFile | ts.Block = file): string | null => {
  const head = ts.isBlock(scope) ? nestedScopeHead(scope, file) : headOf(file)
  if (
    ts.isSourceFile(scope) &&
    !ts.isExternalModule(file) &&
    !file.statements.some(
      (statement) =>
        statement.end <= head &&
        ts.isExpressionStatement(statement) &&
        ts.isStringLiteral(statement.expression) &&
        statement.expression.text === 'use strict'
    )
  )
    return null
  const installs = scope.statements.flatMap((statement) => {
    if (!ts.isExpressionStatement(statement)) return []
    const install = prototypeFunctionInstallOf(statement)
    return install ? [{ statement, ...install }] : []
  })
  const shared = installs.filter(({ targets }) => targets.length > 1)
  for (const seed of shared) {
    const owners = new Set(seed.targets.map(({ className }) => className))
    const group = new Set([seed])
    let size = 0
    while (size !== owners.size) {
      size = owners.size
      for (const install of shared) {
        if (!install.targets.some(({ className }) => owners.has(className))) continue
        group.add(install)
        for (const { className } of install.targets) owners.add(className)
      }
    }
    const rewrites = [...owners].map((owner) => {
      const declaration = scope.statements.find(
        (statement): statement is ts.FunctionDeclaration =>
          ts.isFunctionDeclaration(statement) && statement.name?.text === owner && statement.body !== undefined
      )
      if (!declaration) return null
      const methods = installs.flatMap(({ statement, targets, value }) =>
        targets
          .filter(({ className }) => className === owner)
          .map(({ name }): Method =>
            targets.length > 1 || ts.isBlock(scope) ? { statement, name, value, deferred: true } : { statement, name, value }
          )
      )
      return rewriteOf(declaration, file, methods, scope)
    })
    if (rewrites.some((rewrite) => rewrite === null)) continue
    const edits = rewrites.flatMap((rewrite) => rewrite!.edits)
    for (const install of group) {
      if (ts.getJSDocThisTag(install.value)) continue
      const receiver = [...new Set(install.targets.map(({ className }) => className))].join(' | ')
      const tags = ts.getJSDocTags(install.value)
      const doc = tags.at(-1)?.parent
      if (doc && ts.isJSDoc(doc)) {
        // A second comment immediately before the expression shadows
        // TypeScript's existing inline @param tags.
        edits.push({ start: doc.end - 2, end: doc.end - 2, text: ` @this {${receiver}} ` })
      } else {
        edits.push({ start: install.value.getStart(file), end: install.value.getStart(file), text: `/** @this {${receiver}} */ ` })
      }
    }
    edits.push({ start: head, end: head, text: `${head > 0 ? '\n' : ''}${rewrites.map((rewrite) => rewrite!.classText).join('')}` })
    return applyEdits(file.text, edits)
  }
  return null
}

/**
 * One constructor per pass, re-parsed between passes: a second constructor's
 * body can name the first (`new Page(...)` inside `Pager`), and those renames
 * must land in the text the second rewrite slices, not in a region it deletes.
 */
const rewriteOne = (file: ts.SourceFile, done: ReadonlySet<string>): { readonly text: string; readonly name: string } | null => {
  const methodsByClass = new Map<string, Method[]>()
  for (const statement of file.statements) {
    const method = prototypeMethodOf(statement)
    if (!method) continue
    const methods = methodsByClass.get(method.className)
    if (methods) methods.push(method)
    else methodsByClass.set(method.className, [method])
  }
  for (const statement of file.statements) {
    if (!ts.isFunctionDeclaration(statement) || !statement.name || !statement.body || done.has(statement.name.text)) continue
    const methods = methodsByClass.get(statement.name.text)
    if (!methods) continue
    const rewrite = rewriteOf(statement, file, methods)
    if (!rewrite) continue
    const head = headOf(file)
    const edits = [...rewrite.edits, { start: head, end: head, text: `${head > 0 ? '\n' : ''}${rewrite.classText}` }]
    return { text: applyEdits(file.text, edits), name: statement.name.text }
  }
  return null
}

const nestedScopeHead = (scope: ts.Block, file: ts.SourceFile): number => {
  let head = scope.getStart(file) + 1
  for (const statement of scope.statements) {
    if (!ts.isExpressionStatement(statement) || !ts.isStringLiteral(statement.expression)) break
    head = statement.end
  }
  return head
}

const rewriteNested = (file: ts.SourceFile): string | null => {
  const dynamicLookup = (node: ts.Node): boolean =>
    ts.isWithStatement(node) || (ts.isIdentifier(node) && node.text === 'eval') || ts.forEachChild(node, dynamicLookup) === true
  if (dynamicLookup(file)) return null
  const visit = (node: ts.Node): string | undefined => {
    if (ts.isBlock(node) && ts.isFunctionLike(node.parent) && isStrictContext(node, false)) {
      const shared = rewriteShared(file, node)
      if (shared !== null) return shared
      const installs = node.statements.flatMap((statement) => {
        const method = prototypeMethodOf(statement)
        return method ? [method] : []
      })
      for (const statement of node.statements) {
        if (!ts.isFunctionDeclaration(statement) || !statement.name || !statement.body) continue
        const name = statement.name.text
        const methods = installs.filter((method) => method.className === name).map((method) => ({ ...method, deferred: true as const }))
        if (methods.length === 0) continue
        const rewrite = rewriteOf(statement, file, methods, node)
        if (!rewrite) continue
        const head = nestedScopeHead(node, file)
        return applyEdits(file.text, [...rewrite.edits, { start: head, end: head, text: `\n${rewrite.classText}` }])
      }
    }
    return ts.forEachChild(node, visit)
  }
  return visit(file) ?? null
}

export const constructorFunctionClassSourceTransform = (input: { readonly fileName: string; readonly text: string }): string | null => {
  if (!isJavaScriptFile(input.fileName) || !input.text.includes('.prototype.')) return null
  const done = new Set<string>()
  let text = input.text
  for (;;) {
    const file = ts.createSourceFile(input.fileName, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS)
    const shared = rewriteShared(file)
    if (shared !== null) {
      text = shared
      continue
    }
    const pass = rewriteOne(file, done)
    if (pass === null) {
      const nested = rewriteNested(file)
      if (nested === null) break
      text = nested
      continue
    }
    done.add(pass.name)
    text = pass.text
  }
  return text === input.text ? null : text
}
