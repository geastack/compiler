import { prepareLegacyMembers } from './legacy-decorators.js'
import { resolve } from 'node:path'
import ts from '#typescript'

export const unsupportedDecoratorCode = 95002

// TypeScript propagates ContainsDecorators while parsing. Ignore unrelated
// subtrees, including files with @ in comments or strings. A provider with
// no flag metadata still takes the ordinary syntax walk.
const decoratorFlag = (ts as typeof ts & { TransformFlags?: { ContainsDecorators?: number } }).TransformFlags?.ContainsDecorators
const decoratorCache = new WeakMap<ts.SourceFile, readonly ts.Decorator[]>()
const none: readonly ts.Decorator[] = []
export function mayHaveDecorators(node: ts.Node) {
  const flags = (node as ts.Node & { transformFlags?: number }).transformFlags
  return decoratorFlag === undefined || flags === undefined || (flags & decoratorFlag) !== 0
}
function decoratorsIn(file: ts.SourceFile) {
  if (file.isDeclarationFile || !mayHaveDecorators(file)) return none
  const cached = decoratorCache.get(file)
  if (cached) return cached
  const decorators: ts.Decorator[] = []
  function visit(n: ts.Node) {
    if (ts.isDecorator(n)) decorators.push(n)
    else if (mayHaveDecorators(n)) ts.forEachChild(n, visit)
  }
  visit(file)
  decoratorCache.set(file, decorators)
  return decorators
}
export function remainingDecorators(files: readonly ts.SourceFile[]) {
  return files.flatMap(decoratorsIn)
}

// Specialize a private, single-use class decorator to the actual constructor.
// Returning a literal subclass yields a concrete inheritance chain. Factories
// evaluate ahead of the base class definition, applications run in reverse.
// The rewritten file is checked again and uses ordinary class/closure IR.
export function prepareStandardDecorators(
  program: ts.Program,
  acceptDescriptors: (file: ts.SourceFile) => boolean,
  luaDecoratorClassNames = false,
  preserveLuaDecoratorContext = false
): Map<string, string> {
  const prepared = new Map<string, string>()
  const legacy = program.getCompilerOptions().experimentalDecorators
  for (const file of program.getSourceFiles()) {
    const decorators = decoratorsIn(file)
    if (!decorators.length) continue
    const checker = program.getTypeChecker()
    const classes = new Set(
      decorators
        .map((d) => (ts.isClassDeclaration(d.parent) ? d.parent : ts.isParameter(d.parent) ? d.parent.parent.parent : d.parent.parent))
        .filter(ts.isClassDeclaration)
    )
    if (!classes.size || program.getSemanticDiagnostics(file).some((d) => d.category === ts.DiagnosticCategory.Error)) continue
    let serial = 0
    const names = (file as ts.SourceFile & { identifiers?: ReadonlyMap<string, string> }).identifiers
    const fresh = () => {
      while (names?.has('__geaDecorated' + serial) ?? file.text.includes('__geaDecorated' + serial)) serial++
      return '__geaDecorated' + serial++
    }
    const symbol = (n: ts.Node) => checker.getSymbolAtLocation(n)
    const edits: { start: number; end: number; text: string }[] = []
    function visit(n: ts.Node, check: (n: ts.Node) => boolean): boolean {
      return check(n) || !!ts.forEachChild(n, (child) => visit(child, check) || undefined)
    }
    // Materializing a plain record is only valid if all reads of the
    // context are its declared observable data fields. Methods such as
    // addInitializer require the full decorator protocol and stay refused.
    function capture(owner: ts.ClassDeclaration, e: ts.BinaryExpression, data: Record<string, string | boolean>) {
      const variable = symbol(e.left)?.valueDeclaration
      if (
        !ts.isIdentifier(e.left) ||
        !variable ||
        !ts.isVariableDeclaration(variable) ||
        variable.initializer ||
        variable.type ||
        !ts.isIdentifier(variable.name) ||
        !ts.isVariableDeclarationList(variable.parent) ||
        variable.parent.parent.parent !== owner.parent ||
        variable.pos > owner.pos
      )
        return
      if (
        visit(owner.parent, (n) => {
          if (
            !ts.isIdentifier(n) ||
            n === variable.name ||
            n === e.left ||
            (ts.isIdentifier(variable.name) && n.text !== variable.name.text)
          )
            return false
          if (ts.isShorthandPropertyAssignment(n.parent) && checker.getShorthandAssignmentValueSymbol(n.parent) === symbol(e.left))
            return true
          if (symbol(n) !== symbol(e.left)) return false
          const access = ts.isNonNullExpression(n.parent) ? n.parent : n
          return (
            !ts.isPropertyAccessExpression(access.parent) ||
            access.parent.expression !== access ||
            !Object.hasOwn(data, access.parent.name.text)
          )
        })
      )
        return
      return e.left.text + '=' + JSON.stringify(data) + ';'
    }
    function planMember(owner: ts.ClassDeclaration) {
      // Only a single replacement is specialized. A class with additional
      // decorators or static initializers has observable interleaving.
      const decorators = owner.members.flatMap((m) => (ts.canHaveDecorators(m) ? (ts.getDecorators(m) ?? []) : []))
      const d = decorators[0]
      if (!d || decorators.length !== 1 || !ts.isIdentifier(d.expression)) return
      const m = d.parent
      if (
        (!ts.isPropertyDeclaration(m) &&
          !ts.isMethodDeclaration(m) &&
          !ts.isGetAccessorDeclaration(m) &&
          !ts.isSetAccessorDeclaration(m)) ||
        !ts.isIdentifier(m.name) ||
        owner.members.some(
          (member) => ts.isClassStaticBlockDeclaration(member) || ts.getCombinedModifierFlags(member) & ts.ModifierFlags.Static
        )
      )
        return
      const kind = ts.isPropertyDeclaration(m)
        ? 'field'
        : ts.isMethodDeclaration(m)
          ? 'method'
          : ts.isGetAccessorDeclaration(m)
            ? 'getter'
            : 'setter'
      const binding = symbol(d.expression)
      const fn = binding?.valueDeclaration
      if (
        !fn ||
        !ts.isFunctionDeclaration(fn) ||
        !fn.body ||
        binding?.declarations?.length !== 1 ||
        fn.parent !== owner.parent ||
        fn.modifiers?.length ||
        fn.asteriskToken ||
        fn.parameters.length !== 2 ||
        fn.parameters.some((p) => !ts.isIdentifier(p.name) || p.initializer || p.dotDotDotToken || p.questionToken)
      )
        return
      if (
        visit(
          fn.parent,
          (n) =>
            ts.isIdentifier(n) &&
            n.text === binding?.name &&
            n !== d.expression &&
            n !== fn.name &&
            (symbol(n) === binding ||
              (ts.isShorthandPropertyAssignment(n.parent) && checker.getShorthandAssignmentValueSymbol(n.parent) === binding))
        )
      )
        return
      const target = fn.parameters[0]!,
        context = fn.parameters[1]!
      const ctx = checker.getTypeAtLocation(context).getSymbol()
      if (
        ctx?.name !== 'Class' + kind[0]!.toUpperCase() + kind.slice(1) + 'DecoratorContext' ||
        !ctx.declarations?.every((decl) => program.isSourceFileDefaultLibrary(decl.getSourceFile()))
      )
        return
      let effects = '',
        replacement = ''
      for (const st of fn.body.statements) {
        if (ts.isExpressionStatement(st)) {
          const e = st.expression
          if (
            !ts.isBinaryExpression(e) ||
            e.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
            !ts.isIdentifier(e.right) ||
            symbol(e.right) !== symbol(context.name)
          )
            return
          const code = capture(owner, e, { kind, name: m.name.text, static: false, private: false })
          if (!code) return
          effects += code
          continue
        }
        if (
          !ts.isReturnStatement(st) ||
          st !== fn.body.statements.at(-1) ||
          !st.expression ||
          (!ts.isArrowFunction(st.expression) && !ts.isFunctionExpression(st.expression))
        )
          return
        const wrapper = st.expression
        if (ts.isPropertyDeclaration(m)) {
          // A field initializer executes once per construction, at the exact
          // position of the original field. Preserve the initializer's own
          // evaluation and call the decorator's returned arrow on that value.
          if (
            !ts.isArrowFunction(wrapper) ||
            !m.initializer ||
            wrapper.modifiers?.length ||
            wrapper.parameters.length !== 1 ||
            !ts.isIdentifier(wrapper.parameters[0]!.name) ||
            !wrapper.parameters[0]!.type ||
            visit(
              wrapper,
              (n) =>
                n.kind === ts.SyntaxKind.ThisKeyword ||
                (ts.isIdentifier(n) && (n.text === 'arguments' || symbol(n) === symbol(context.name) || symbol(n) === symbol(target.name)))
            )
          )
            return
          replacement =
            file.text.slice(d.end, m.initializer.getStart(file)) + '(' + wrapper.getText(file) + ')(' + m.initializer.getText(file) + ');'
          continue
        }
        if (
          !m.body ||
          !ts.isBlock(wrapper.body) ||
          wrapper.asteriskToken ||
          wrapper.modifiers?.length ||
          wrapper.name ||
          wrapper.typeParameters ||
          (ts.isMethodDeclaration(m) && (m.typeParameters || m.asteriskToken)) ||
          m.modifiers?.some((t) => t.kind === ts.SyntaxKind.AsyncKeyword)
        )
          return
        const params = wrapper.parameters.filter((p) => !ts.isIdentifier(p.name) || p.name.text !== 'this')
        if (
          params.length !== m.parameters.length ||
          params.some((p) => !ts.isIdentifier(p.name) || !p.type || p.dotDotDotToken || p.initializer)
        )
          return
        // Inline only a direct call of the captured original. A call via
        // .call(this, ...) explicitly binds the wrapped member's receiver.
        // A free name copied inside the wrapper could bind to one of the
        // wrapper's locals. Keep the original closed over its parameters.
        if (
          m.parameters.some((p) => p.initializer || !ts.isIdentifier(p.name)) ||
          visit(m.body, (n) => {
            if (n.kind === ts.SyntaxKind.SuperKeyword || ts.isFunctionLike(n)) return true
            if (!ts.isIdentifier(n) || (ts.isPropertyAccessExpression(n.parent) && n.parent.name === n)) return false
            return !symbol(n)?.declarations?.every((d) => d.pos >= m.pos && d.end <= m.end)
          })
        )
          return
        const original = '((' + m.parameters.map((p) => p.getText(file)).join(',') + ')=>' + m.body.getText(file) + ')'
        let body = wrapper.body.getText(file)
        const replacements: { start: number; end: number; text: string }[] = []
        const start = wrapper.body.getStart(file)
        const invalid = visit(wrapper.body, (n) => {
          if (n.kind === ts.SyntaxKind.ThisKeyword && ts.isArrowFunction(wrapper)) return true
          if (!ts.isIdentifier(n)) return false
          if (n.text === 'arguments' || n.text === 'eval' || symbol(n) === symbol(context.name)) return true
          if (symbol(n) !== symbol(target.name)) return false
          const p = n.parent
          if (ts.isCallExpression(p) && p.expression === n && !visit(m.body!, (c) => c.kind === ts.SyntaxKind.ThisKeyword)) {
            replacements.unshift({ start: n.getStart(file) - start, end: n.end - start, text: original })
            return false
          }
          if (
            ts.isPropertyAccessExpression(p) &&
            p.expression === n &&
            p.name.text === 'call' &&
            ts.isCallExpression(p.parent) &&
            p.parent.expression === p &&
            p.parent.arguments[0]?.kind === ts.SyntaxKind.ThisKeyword
          ) {
            replacements.unshift({
              start: n.getStart(file) - start,
              end: (p.parent.arguments[1]?.getStart(file) ?? p.parent.arguments[0].end) - start,
              text: original + '('
            })
            return false
          }
          return true
        })
        if (invalid) return
        for (const r of replacements) body = body.slice(0, r.start) + r.text + body.slice(r.end)
        replacement =
          (kind === 'getter' ? 'get ' : kind === 'setter' ? 'set ' : '') +
          m.name.text +
          '(' +
          params.map((p) => p.getText(file)).join(',') +
          ')' +
          body
      }
      edits.push({ start: fn.getStart(file), end: fn.end, text: '' })
      if (replacement) edits.push({ start: m.getStart(file), end: m.end, text: replacement })
      else edits.push({ start: d.getStart(file), end: d.end, text: '' })
      if (effects) edits.push({ start: owner.end, end: owner.end, text: ';' + effects })
    }
    function plan(owner: ts.ClassDeclaration) {
      if (!ts.isSourceFile(owner.parent) && !ts.isBlock(owner.parent) && !ts.isModuleBlock(owner.parent)) return
      if (ts.isSourceFile(owner.parent) && !ts.isExternalModule(owner.parent)) return
      if (
        owner.typeParameters ||
        owner.modifiers?.some((m) => ts.isModifier(m) && m.kind !== ts.SyntaxKind.ExportKeyword && m.kind !== ts.SyntaxKind.DefaultKeyword)
      )
        return
      if (!ts.getDecorators(owner)?.length)
        return legacy ? prepareLegacyMembers(checker, owner, edits, fresh, () => acceptDescriptors(file)) : planMember(owner)
      // An extra base binding cannot replace a lexical self reference, and
      // static initialization has distinct timing in decorated classes.
      if (
        owner.members.some(
          (m) =>
            ts.isClassStaticBlockDeclaration(m) ||
            ts.getCombinedModifierFlags(m) & ts.ModifierFlags.Static ||
            visit(m, (n) => ts.isDecorator(n) || (ts.isIdentifier(n) && !!owner.name && symbol(n) === symbol(owner.name)))
        )
      )
        return
      const remove = new Set<ts.FunctionDeclaration | ts.VariableStatement>()
      let evaluate = ''
      const apply: { effects: string; members?: string }[] = []
      for (const d of ts.getDecorators(owner) ?? []) {
        const factory = ts.isCallExpression(d.expression) ? d.expression : null
        const id = factory?.expression ?? d.expression
        if (!ts.isIdentifier(id)) return
        const binding = symbol(id)
        const declaration = binding?.valueDeclaration
        if (!declaration) return
        // A private const arrow, evaluated before the class, can supply
        // a subclass just like a declared decorator. Reusing the source
        // class name for an anonymous result is specific to TSTL.
        let statement: ts.FunctionDeclaration | ts.VariableStatement
        let fn: ts.FunctionDeclaration | ts.ArrowFunction
        if (ts.isFunctionDeclaration(declaration)) {
          fn = statement = declaration
        } else if (
          luaDecoratorClassNames &&
          !legacy &&
          !factory &&
          ts.isVariableDeclaration(declaration) &&
          ts.isIdentifier(declaration.name) &&
          declaration.initializer &&
          ts.isArrowFunction(declaration.initializer) &&
          ts.isVariableDeclarationList(declaration.parent) &&
          declaration.parent.declarations.length === 1 &&
          declaration.parent.flags & ts.NodeFlags.Const &&
          ts.isVariableStatement(declaration.parent.parent) &&
          !declaration.parent.parent.modifiers?.length &&
          declaration.parent.parent.parent === owner.parent &&
          declaration.end < owner.getStart(file)
        ) {
          statement = declaration.parent.parent
          fn = declaration.initializer
        } else return
        const fromEnclosingModule =
          ts.isModuleBlock(owner.parent) &&
          ts.isModuleDeclaration(owner.parent.parent) &&
          owner.parent.parent.parent === file &&
          statement.parent === file
        if (
          !fn.body ||
          binding?.declarations?.length !== 1 ||
          (statement.parent !== owner.parent && !fromEnclosingModule) ||
          fn.modifiers?.length ||
          fn.asteriskToken
        )
          return
        if (
          visit(
            statement.parent,
            (n) =>
              ts.isIdentifier(n) &&
              n.text === binding?.name &&
              !(ts.getDecorators(owner) ?? []).some(
                (d) => (ts.isCallExpression(d.expression) ? d.expression.expression : d.expression) === n
              ) &&
              (!('name' in declaration) || n !== declaration.name) &&
              (symbol(n) === binding ||
                (ts.isShorthandPropertyAssignment(n.parent) && checker.getShorthandAssignmentValueSymbol(n.parent) === binding))
          )
        )
          return
        let actual: ts.FunctionDeclaration | ts.ArrowFunction | ts.FunctionExpression = fn
        const parameters = new Map<ts.Symbol, string>()
        function render(n: ts.Node) {
          let text = n.getText(file)
          const replacements: { start: number; end: number; value: string }[] = []
          const bad = visit(n, (c) => {
            if (c.kind === ts.SyntaxKind.ThisKeyword || c.kind === ts.SyntaxKind.SuperKeyword || ts.isDecorator(c)) return true
            if (!ts.isIdentifier(c)) return false
            if (c.text === 'arguments' || c.text === 'eval' || ts.isShorthandPropertyAssignment(c.parent)) return true
            const s = symbol(c)
            if (
              fromEnclosingModule &&
              s &&
              !s.declarations?.every((d) => d.pos >= fn!.pos && d.end <= fn!.end) &&
              checker.resolveName(c.text, owner, ts.SymbolFlags.Value | ts.SymbolFlags.Type, false) !== s
            )
              return true
            const value = s && parameters.get(s)
            if (value) replacements.unshift({ start: c.getStart(file) - n.getStart(file), end: c.end - n.getStart(file), value })
            else if (s?.declarations?.some((decl) => decl.parent === actual || decl.parent === fn)) return true
            return false
          })
          if (bad) return
          for (const r of replacements) text = text.slice(0, r.start) + r.value + text.slice(r.end)
          return text
        }
        if (factory) {
          if (!ts.isBlock(fn.body) || fn.parameters.length !== factory.arguments.length || factory.questionDotToken) return
          for (const [i, p] of fn.parameters.entries()) {
            const arg = factory.arguments[i]!
            const s = symbol(p.name)
            if (
              !s ||
              !ts.isIdentifier(p.name) ||
              !p.type ||
              p.dotDotDotToken ||
              p.initializer ||
              p.questionToken ||
              ts.isSpreadElement(arg)
            )
              return
            // A primitive literal is immutable and has no evaluation effect.
            // Keeping it in a temporary would make a class field initializer
            // needlessly capture a local from the enclosing callable.
            if (
              ts.isNumericLiteral(arg) ||
              ts.isStringLiteral(arg) ||
              arg.kind === ts.SyntaxKind.TrueKeyword ||
              arg.kind === ts.SyntaxKind.FalseKeyword
            ) {
              parameters.set(s, '(' + arg.getText(file) + ')')
              continue
            }
            const name = fresh()
            evaluate += 'const ' + name + ':' + p.type.getText(file) + '=(' + arg.getText(file) + ');'
            parameters.set(s, name)
          }
          const end = fn.body.statements.at(-1)
          if (
            !end ||
            !ts.isReturnStatement(end) ||
            !end.expression ||
            (!ts.isArrowFunction(end.expression) && !ts.isFunctionExpression(end.expression))
          )
            return
          actual = end.expression
          for (const st of fn.body.statements.slice(0, -1)) {
            if (!ts.isExpressionStatement(st)) return
            const code = render(st)
            if (!code) return
            evaluate += code + ';'
          }
        }
        // A TypeScript this parameter has no runtime position. In TSTL
        // syntax mode leave the decorator intact for decoratorInvalidContext.
        const receiver = actual.parameters[0]
        const hasReceiver = !!receiver && ts.isIdentifier(receiver.name) && receiver.name.text === 'this'
        if (hasReceiver && (preserveLuaDecoratorContext || !(checker.getTypeAtLocation(receiver).flags & ts.TypeFlags.Void))) return
        const args = hasReceiver ? actual.parameters.slice(1) : actual.parameters
        const [target, context] = args
        if (
          !actual.body ||
          (!ts.isBlock(actual.body) && (!luaDecoratorClassNames || !ts.isClassExpression(actual.body))) ||
          actual.asteriskToken ||
          actual.modifiers?.length ||
          args.length > 2 ||
          !target ||
          !ts.isIdentifier(target.name) ||
          target.name.text === 'this' ||
          (context && !ts.isIdentifier(context.name)) ||
          actual.parameters.some((p) => p.initializer || p.dotDotDotToken || p.questionToken)
        )
          return
        if (context) {
          if (legacy) return
          const ctx = checker.getTypeAtLocation(context).getSymbol()
          if (
            ctx?.name !== 'ClassDecoratorContext' ||
            !ctx.declarations?.every((decl) => program.isSourceFileDefaultLibrary(decl.getSourceFile()))
          )
            return
        }
        let effects = ''
        let members: string | undefined
        const steps = ts.isBlock(actual.body) ? actual.body.statements : [actual.body]
        for (const st of steps) {
          if (ts.isReturnStatement(st) || ts.isClassExpression(st)) {
            const expr = ts.isReturnStatement(st) ? st.expression : st
            if (st !== steps.at(-1) || !expr || !ts.isClassExpression(expr) || expr.name || expr.typeParameters) return
            const base = expr.heritageClauses?.[0]?.types[0]?.expression
            if (!base || !ts.isIdentifier(base) || symbol(base) !== symbol(target.name)) return
            members = ''
            for (const member of expr.members) {
              if (
                (!ts.isPropertyDeclaration(member) && !ts.isMethodDeclaration(member)) ||
                !ts.isIdentifier(member.name) ||
                ts.getCombinedModifierFlags(member) & ts.ModifierFlags.Static
              )
                return
              const code = render(member)
              if (!code) return
              members += code + '\n'
            }
          } else if (ts.isExpressionStatement(st)) {
            const e = st.expression
            if (
              ts.isBinaryExpression(e) &&
              e.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
              ts.isIdentifier(e.left) &&
              ts.isIdentifier(e.right) &&
              context &&
              symbol(e.right) === symbol(context.name)
            ) {
              const assignment = capture(owner, e, { kind: 'class', name: owner.name?.text ?? 'default' })
              if (!assignment) return
              effects += assignment
            } else {
              const code = render(st)
              if (!code) return
              effects += code + ';'
            }
          } else return
        }
        // A top-level script function is visible to sibling scripts, even
        // when this file's only call occurs inside its namespace.
        if (statement.parent !== file || ts.isExternalModule(file)) remove.add(statement)
        apply.unshift({ effects, ...(members !== undefined ? { members } : {}) })
      }
      if (!apply.length) return
      const exported = owner.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)
      const defaultExport = owner.modifiers?.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword)
      const prefix = defaultExport ? 'export default ' : exported ? 'export ' : ''
      const name = owner.name?.getText(file) ?? fresh()
      let remaining = apply.filter((a) => a.members !== undefined).length
      let base = remaining ? fresh() : name
      const original = owner.getChildren(file).find((n) => n.kind === ts.SyntaxKind.ClassKeyword)
      if (!original) return
      const tail = file.text.slice(owner.name?.end ?? original.end, owner.end)
      let replacement = (legacy ? '' : evaluate) + (remaining ? '' : prefix) + 'class ' + base + tail + ';' + (legacy ? evaluate : '')
      for (const application of apply) {
        replacement += application.effects
        if (application.members === undefined) continue
        const next = --remaining ? fresh() : name
        replacement += (remaining ? '' : prefix) + 'class ' + next + ' extends ' + base + '{' + application.members + '};'
        base = next
      }
      for (const fn of remove) edits.push({ start: fn.getStart(file), end: fn.end, text: '' })
      edits.push({ start: owner.getStart(file), end: owner.end, text: replacement })
    }
    for (const owner of classes) plan(owner)
    let cursor = 0,
      text = ''
    for (const edit of edits.sort((a, b) => a.start - b.start)) {
      if (edit.start < cursor) {
        cursor = 0
        break
      }
      text += file.text.slice(cursor, edit.start) + edit.text
      cursor = edit.end
    }
    if (cursor) prepared.set(resolve(file.fileName), text + file.text.slice(cursor))
  }
  return prepared
}
