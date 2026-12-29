import ts from '#typescript'

// Reuse the checked call path. Decorators are evaluated in declaration
// order and applied inside out, after the class and its fields exist.
// Unknown return effects must not silently erase a decorator.
export function lowerLegacyDecorators(
  file: ts.SourceFile,
  node: ts.ClassDeclaration,
  fresh: () => string,
  edit: (start: number, end: number, value: string) => void,
  lowered: Set<ts.Node>
) {
  if (!node.name) return
  const name = node.name.text
  const declarations = file.statements.filter(ts.isFunctionDeclaration)
  const returns = (fn: ts.FunctionLikeDeclaration) => {
    const values: ts.Expression[] = []
    function visit(n: ts.Node) {
      if (ts.isFunctionLike(n)) return
      if (ts.isReturnStatement(n) && n.expression) values.push(n.expression)
      else ts.forEachChild(n, visit)
    }
    if (fn.body) {
      if (ts.isBlock(fn.body)) visit(fn.body)
      else values.push(fn.body)
    }
    return values
  }
  function local(d: ts.Decorator) {
    const expr = d.expression
    const id = ts.isCallExpression(expr) ? expr.expression : expr
    if (!ts.isIdentifier(id)) return
    const fn = declarations.find((s) => s.name?.text === id.text && s.body)
    if (!fn || fn.asteriskToken || fn.modifiers?.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword)) return
    if (!ts.isCallExpression(expr)) return fn
    const results = returns(fn),
      value = results[0]
    if (results.length === 1 && value && (ts.isFunctionExpression(value) || ts.isArrowFunction(value))) return value
    return
  }
  const list = ts.getDecorators(node) ?? []
  const replacements = list.filter((d) => {
    const f = local(d)
    return f && returns(f).length
  })
  // Preserve the original binding during class initialization. For local,
  // non-exported declarations a second binding owns a replacement value.
  if (replacements.length && (list.length !== 1 || node.modifiers?.some(ts.isModifier) || node.parent !== file)) return
  const target = replacements.length ? fresh() : name
  // A class that references itself needs a distinct inner name. Do not
  // rename a lexical self reference to point at the replacement value.
  function mentionsClass(n: ts.Node): boolean {
    return (ts.isIdentifier(n) && n.text === name) || ts.forEachChild(n, (c) => mentionsClass(c) || undefined) === true
  }
  let suffix = ''
  const remove = (d: ts.Decorator) => {
    edit(d.getStart(file), d.end, '')
    lowered.add(d)
  }
  function group(items: { decorator: ts.Decorator; args: string }[]) {
    const calls: string[] = []
    for (const { decorator: d } of items) {
      const fn = local(d)
      if (!fn || returns(fn).length) return
      // A context-bearing member decorator belongs to the standard
      // checker preparation. Legacy application would pass a string key.
      const context = fn.parameters[1]?.type
      if (context && ts.isTypeReferenceNode(context) && context.typeName.getText(file).endsWith('DecoratorContext')) return
    }
    for (const { decorator: d, args } of items) {
      remove(d)
      let value = d.expression.getText(file)
      if (items.length > 1) {
        const id = fresh()
        suffix += ';const ' + id + '=' + value + ';'
        value = id
      }
      calls.unshift(';' + value + '(' + args + ');')
    }
    suffix += calls.join('')
  }
  for (const isStatic of [false, true]) {
    for (const member of node.members) {
      if (!ts.isMethodDeclaration(member) && !ts.isPropertyDeclaration(member)) continue
      if (!!member.modifiers?.some((m) => m.kind === ts.SyntaxKind.StaticKeyword) !== isStatic) continue
      if (!ts.isIdentifier(member.name) && !ts.isStringLiteral(member.name) && !ts.isNumericLiteral(member.name)) continue
      const receiver = isStatic ? target : target + '.prototype'
      const args = receiver + ',' + JSON.stringify(member.name.text)
      const items = (ts.getDecorators(member) ?? []).map((decorator) => ({
        decorator,
        args: args + (ts.isMethodDeclaration(member) ? ',Object.getOwnPropertyDescriptor(' + args + ')!' : '')
      }))
      if (ts.isMethodDeclaration(member))
        member.parameters.forEach((p, i) => {
          for (const decorator of ts.getDecorators(p) ?? []) items.push({ decorator, args: args + ',' + i })
        })
      group(items)
    }
  }
  if (replacements.length) {
    const d = replacements[0]!,
      fn = local(d)!
    const returned = returns(fn)
    const result = returned[0]
    if (
      fn.parameters.length <= 1 &&
      returned.length === 1 &&
      result &&
      ts.isIdentifier(result) &&
      file.statements.some((x) => ts.isClassDeclaration(x) && x.name?.text === result.text && x.end < node.getStart(file)) &&
      !node.members.some(mentionsClass)
    ) {
      remove(d)
      edit(node.name.getStart(file), node.name.end, target)
      suffix += ';const ' + name + '=' + d.expression.getText(file) + '(' + target + ');'
    }
  } else if (list.every((d) => (local(d)?.parameters.length ?? 2) <= 1)) group(list.map((decorator) => ({ decorator, args: target })))
  if (suffix) edit(node.end, node.end, suffix)
}

// Legacy member decorators observe their constructor or prototype and a
// property key. A parameter receives its position instead of the descriptor.
// Only use ordinary calls for observers: an escaped or mutated descriptor
// requires installation of the returned property and cannot be dropped.
export function prepareLegacyMembers(
  checker: ts.TypeChecker,
  owner: ts.ClassDeclaration,
  edits: { start: number; end: number; text: string }[],
  fresh: () => string,
  acceptDescriptors: () => boolean
) {
  if (!owner.name || ts.getDecorators(owner)?.length) return
  const file = owner.getSourceFile()
  const name = owner.name.getText(file)
  const pending: typeof edits = []
  let suffix = ''
  const symbol = (n: ts.Node) => checker.getSymbolAtLocation(n)
  function local(d: ts.Decorator) {
    if (!ts.isIdentifier(d.expression)) return
    const s = symbol(d.expression)
    const decl = s?.valueDeclaration
    if (!decl || s?.declarations?.length !== 1) return
    if (ts.isFunctionDeclaration(decl) && decl.parent === owner.parent && !decl.modifiers?.length && decl.body && !decl.asteriskToken)
      return decl
    if (
      ts.isVariableDeclaration(decl) &&
      decl.initializer &&
      ts.isVariableDeclarationList(decl.parent) &&
      decl.parent.flags & ts.NodeFlags.Const &&
      decl.parent.parent.parent === owner.parent &&
      decl.end < owner.getStart(file) &&
      ts.isArrowFunction(decl.initializer) &&
      !decl.initializer.modifiers?.length
    )
      return decl.initializer
    return
  }
  function observesOnly(fn: ts.FunctionDeclaration | ts.ArrowFunction, descriptor: boolean) {
    if (
      !fn.body ||
      !ts.isBlock(fn.body) ||
      fn.parameters.length > 3 ||
      fn.parameters.some((p) => !ts.isIdentifier(p.name) || p.name.text === 'this' || p.dotDotDotToken || p.initializer)
    )
      return false
    const third = fn.parameters[2]
    function unsafe(n: ts.Node): boolean {
      if (ts.isReturnStatement(n) && !!n.expression) return true
      if (ts.isIdentifier(n)) {
        if (n.text === 'arguments') return true
        if (
          descriptor &&
          third &&
          (symbol(n) === symbol(third.name) ||
            (ts.isShorthandPropertyAssignment(n.parent) && checker.getShorthandAssignmentValueSymbol(n.parent) === symbol(third.name))) &&
          !ts.isTypeOfExpression(n.parent)
        )
          return true
      }
      return !!ts.forEachChild(n, (c) => unsafe(c) || undefined)
    }
    return !unsafe(fn.body)
  }
  // A local decorator consisting only of data-descriptor literals has
  // no call-time effects beyond replacing or updating the descriptor.
  // Compose in application order, then install once. Unspecified fields
  // retain the original method's attributes under Object.defineProperty.
  function dataDescriptor(decorators: readonly ts.Decorator[]) {
    const object = checker.resolveName('Object', owner, ts.SymbolFlags.Value, false)
    if (!object?.valueDeclaration?.getSourceFile().hasNoDefaultLib) return
    const fields = new Map<string, string>()
    function set(key: string, value: ts.Expression) {
      if (!['value', 'writable', 'configurable', 'enumerable'].includes(key)) return false
      if (
        value.kind !== ts.SyntaxKind.TrueKeyword &&
        value.kind !== ts.SyntaxKind.FalseKeyword &&
        !(key === 'value' && (ts.isStringLiteralLike(value) || ts.isNumericLiteral(value) || value.kind === ts.SyntaxKind.NullKeyword))
      )
        return false
      fields.set(key, value.getText(file))
      return true
    }
    for (const d of decorators.slice().reverse()) {
      const fn = local(d)
      if (
        !fn?.body ||
        !ts.isBlock(fn.body) ||
        fn.parameters.length > 3 ||
        fn.parameters.some((p) => !ts.isIdentifier(p.name) || p.name.text === 'this' || p.dotDotDotToken || p.initializer)
      )
        return
      const descriptor = fn.parameters[2]
      for (const st of fn.body.statements) {
        if (ts.isReturnStatement(st)) {
          if (st !== fn.body.statements.at(-1) || !st.expression || !ts.isObjectLiteralExpression(st.expression)) return
          fields.clear()
          for (const p of st.expression.properties) {
            if (
              !ts.isPropertyAssignment(p) ||
              (!ts.isIdentifier(p.name) && !ts.isStringLiteral(p.name)) ||
              !set(p.name.text, p.initializer)
            )
              return
          }
        } else if (ts.isExpressionStatement(st) && ts.isBinaryExpression(st.expression) && descriptor) {
          const e = st.expression
          if (
            e.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
            !ts.isPropertyAccessExpression(e.left) ||
            !ts.isIdentifier(e.left.expression) ||
            symbol(e.left.expression) !== symbol(descriptor.name) ||
            !set(e.left.name.text, e.right)
          )
            return
        } else return
      }
    }
    if (!fields.size) return
    return fields
  }
  // A decorator can replace a method with a non-callable value. Its native
  // slot must then be the installed value's slot. This is safe only when the
  // replacement is the class's sole definition and the class never escapes:
  // a caller observing descriptors must still see a non-enumerable method.
  function isolatedStaticValue(member: ts.MethodDeclaration, fields: ReadonlyMap<string, string>) {
    if (
      !ts.isBlock(owner.parent) ||
      owner.heritageClauses?.length ||
      owner.members.length !== 1 ||
      !ts.isIdentifier(member.name) ||
      !owner.name ||
      !(ts.getCombinedModifierFlags(member) & ts.ModifierFlags.Static)
    )
      return false
    const key = member.name.text
    const binding = symbol(owner.name)
    if (!binding) return false
    const reads: { declaration: ts.VariableDeclaration; call: ts.CallExpression }[] = []
    function descriptorRead(call: ts.CallExpression): boolean {
      const callee = call.expression
      const argument = call.arguments[1]
      if (
        call.questionDotToken ||
        call.arguments.length !== 2 ||
        !argument ||
        !ts.isStringLiteralLike(argument) ||
        argument.text !== key ||
        !ts.isPropertyAccessExpression(callee) ||
        callee.questionDotToken ||
        callee.name.text !== 'getOwnPropertyDescriptor' ||
        !ts.isIdentifier(callee.expression) ||
        callee.expression.text !== 'Object' ||
        !symbol(callee.expression)?.valueDeclaration?.getSourceFile().hasNoDefaultLib ||
        !checker.getResolvedSignature(call)?.getDeclaration()?.getSourceFile().hasNoDefaultLib
      )
        return false
      const result = ts.isNonNullExpression(call.parent) ? call.parent : call
      const declaration = result.parent
      if (
        !ts.isVariableDeclaration(declaration) ||
        declaration.initializer !== result ||
        !ts.isVariableDeclarationList(declaration.parent) ||
        !ts.isVariableStatement(declaration.parent.parent) ||
        declaration.parent.parent.parent !== owner.parent ||
        declaration.pos < owner.end ||
        declaration.parent.flags & ts.NodeFlags.Using
      )
        return false
      reads.push({ declaration, call })
      return true
    }
    function escapes(n: ts.Node): boolean {
      if (ts.isIdentifier(n)) {
        if (n.text === 'eval') return true
        if (ts.isShorthandPropertyAssignment(n.parent) && checker.getShorthandAssignmentValueSymbol(n.parent) === binding) return true
        if (n !== owner.name && symbol(n) === binding) {
          const access = n.parent
          if (ts.isCallExpression(access) && access.arguments[0] === n) return !descriptorRead(access)
          if (!ts.isPropertyAccessExpression(access) || access.expression !== n || access.name.text !== key) return true
          const use = access.parent
          if (
            !ts.isReturnStatement(use) &&
            !(ts.isVariableDeclaration(use) && use.initializer === access) &&
            !(ts.isPropertyAssignment(use) && use.initializer === access) &&
            !ts.isTypeOfExpression(use)
          )
            return true
        }
      }
      return !!ts.forEachChild(n, (c) => escapes(c) || undefined)
    }
    if (escapes(owner.parent)) return false
    if (!reads.length) return fields.has('value')
    if (!acceptDescriptors()) return false
    // Each reflection call makes a fresh, mutable descriptor record.
    // Introduce it at the initializer itself, after earlier declarations.
    // Keep the installed value's real carrier, including callable identity.
    for (const { declaration, call } of reads) {
      const temp = fresh()
      const record =
        '{value:' +
        name +
        '.' +
        key +
        ',writable:' +
        (fields.get('writable') ?? 'true') +
        ',enumerable:' +
        (fields.get('enumerable') ?? 'false') +
        ',configurable:' +
        (fields.get('configurable') ?? 'true') +
        '}'
      const start = declaration.getStart(file)
      pending.push({ start, end: start, text: temp + '=' + record + ',' })
      pending.push({ start: call.getStart(file), end: call.end, text: temp })
    }
    return true
  }
  // An observer which tests only identity need not carry the constructor or
  // its prototype through an any parameter. Specialize a private arrow at
  // its sole use. The class declaration has a stable, distinct prototype.
  function observerBody(
    d: ts.Decorator,
    fn: ts.ArrowFunction,
    instance: boolean,
    key: string,
    index: number | undefined,
    descriptor: boolean
  ) {
    const decl = fn.parent
    if (
      !ts.isVariableDeclaration(decl) ||
      !ts.isVariableDeclarationList(decl.parent) ||
      !ts.isVariableStatement(decl.parent.parent) ||
      decl.parent.declarations.length !== 1 ||
      decl.parent.parent.modifiers?.length ||
      !ts.isBlock(fn.body) ||
      !ts.isBlock(owner.parent)
    )
      return
    const [target, property, third] = fn.parameters
    if (!target || !owner.name) return
    const identity = symbol(owner.name)
    if (!identity) return
    const binding = decl.name
    const callback = symbol(binding)
    function otherUse(n: ts.Node): boolean {
      if (
        ts.isIdentifier(n) &&
        n !== d.expression &&
        n !== binding &&
        (symbol(n) === callback ||
          (ts.isShorthandPropertyAssignment(n.parent) && checker.getShorthandAssignmentValueSymbol(n.parent) === callback))
      )
        return true
      return !!ts.forEachChild(n, (c) => otherUse(c) || undefined)
    }
    if (otherUse(owner.parent)) return
    const changes: typeof edits = []
    function inspect(n: ts.Node): boolean {
      if (ts.isFunctionLike(n) || ts.isReturnStatement(n) || ts.isDecorator(n) || n.kind === ts.SyntaxKind.ThisKeyword) return false
      if (ts.isIdentifier(n)) {
        if (n.text === 'eval') return false
        const s = ts.isShorthandPropertyAssignment(n.parent) ? checker.getShorthandAssignmentValueSymbol(n.parent) : symbol(n)
        if (s === symbol(target!.name)) {
          const test = n.parent
          if (
            !ts.isBinaryExpression(test) ||
            (test.operatorToken.kind !== ts.SyntaxKind.EqualsEqualsEqualsToken &&
              test.operatorToken.kind !== ts.SyntaxKind.ExclamationEqualsEqualsToken)
          )
            return false
          const other = test.left === n ? test.right : test.left
          const prototype = ts.isPropertyAccessExpression(other) && other.name.text === 'prototype'
          const ref = prototype ? other.expression : other
          if (!ts.isIdentifier(ref) || symbol(ref) !== identity) return false
          const equal = instance === prototype
          changes.push({
            start: test.getStart(file),
            end: test.end,
            text: String(test.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken ? equal : !equal)
          })
        } else if (descriptor && third && s === symbol(third.name)) {
          if (!ts.isTypeOfExpression(n.parent)) return false
          // A declared method/accessor creates an own descriptor object.
          changes.push({ start: n.parent.getStart(file), end: n.parent.end, text: '"object"' })
        }
      }
      return !ts.forEachChild(n, (c) => !inspect(c) || undefined)
    }
    if (!inspect(fn.body)) return
    let text = fn.body.getText(file)
    const start = fn.body.getStart(file)
    for (const change of changes.reverse()) text = text.slice(0, change.start - start) + change.text + text.slice(change.end - start)
    const statement = decl.parent.parent
    pending.push({ start: statement.getStart(file), end: statement.end, text: '' })
    const bind = (p: ts.ParameterDeclaration | undefined, value: string) => (p ? 'const ' + p.name.getText(file) + '=' + value + ';' : '')
    return ';{' + bind(property, key) + (descriptor ? '' : bind(third, index === undefined ? 'void 0' : String(index))) + text + '}'
  }
  for (const phase of ['instance', 'static', 'constructor']) {
    for (const member of owner.members) {
      const ctor = ts.isConstructorDeclaration(member)
      if (
        !ctor &&
        !ts.isPropertyDeclaration(member) &&
        !ts.isMethodDeclaration(member) &&
        !ts.isGetAccessorDeclaration(member) &&
        !ts.isSetAccessorDeclaration(member)
      )
        continue
      const kind = ctor ? 'constructor' : ts.getCombinedModifierFlags(member) & ts.ModifierFlags.Static ? 'static' : 'instance'
      if (kind !== phase) continue
      const items: { d: ts.Decorator; index?: number }[] = (ctor ? [] : (ts.getDecorators(member) ?? [])).map((d) => ({ d }))
      if (!ts.isPropertyDeclaration(member))
        member.parameters.forEach((p, index) => {
          for (const d of ts.getDecorators(p) ?? []) items.push({ d, index })
        })
      if (!items.length) continue
      const receiver = phase === 'instance' ? name + '.prototype' : name
      let key = 'void 0'
      if (!ctor) {
        const k = ts.isComputedPropertyName(member.name) ? member.name.expression : member.name
        if (!ts.isStringLiteralLike(k) && !ts.isNumericLiteral(k) && !(ts.isIdentifier(k) && k === member.name)) return
        key = JSON.stringify(k.text)
      }
      if (ts.isMethodDeclaration(member) && member.body && items.every((i) => i.index === undefined)) {
        const descriptor = dataDescriptor(items.map((i) => i.d))
        if (descriptor) {
          const value = descriptor.get('value')
          if (isolatedStaticValue(member, descriptor)) {
            if (value === undefined) {
              for (const { d } of items) pending.push({ start: d.getStart(file), end: d.end, text: '' })
              continue
            }
            pending.push({ start: member.getStart(file), end: member.end, text: 'static ' + member.name.getText(file) + '=' + value + ';' })
            continue
          }
          for (const { d } of items) pending.push({ start: d.getStart(file), end: d.end, text: '' })
          const fields = Array.from(descriptor, ([key, value]) => key + ':' + value).join(',')
          suffix += ';Object.defineProperty(' + receiver + ',' + key + ',{' + fields + '});'
          continue
        }
      }
      for (const { d, index } of items.reverse()) {
        const fn = local(d)
        const descriptor = !ts.isPropertyDeclaration(member) && index === undefined
        if (!fn || !observesOnly(fn, descriptor)) return
        pending.push({ start: d.getStart(file), end: d.end, text: '' })
        // A proven local empty body and simple parameters have no effects.
        // Passing an otherwise unused prototype would invent an escape.
        if (fn.body && ts.isBlock(fn.body) && fn.body.statements.length === 0) continue
        if (
          ts.isArrowFunction(fn) &&
          (!descriptor ||
            (items.length === 1 &&
              'body' in member &&
              member.body &&
              owner.members.every(
                (other) =>
                  other === member ||
                  (ts.isMethodDeclaration(other) && !ts.getDecorators(other)?.length && !ts.isComputedPropertyName(other.name))
              )))
        ) {
          const specialized = observerBody(d, fn, phase === 'instance', key, index, descriptor)
          if (specialized) {
            suffix += specialized
            continue
          }
        }
        const args = [receiver, key]
        if (index !== undefined) args.push(String(index))
        else if (descriptor && fn.parameters.length === 3) args.push('Object.getOwnPropertyDescriptor(' + receiver + ',' + key + ')!')
        suffix += ';' + d.expression.getText(file) + '(' + args.slice(0, fn.parameters.length).join(',') + ');'
      }
    }
  }
  if (pending.length) edits.push(...pending)
  if (suffix) edits.push({ start: owner.end, end: owner.end, text: suffix })
}
