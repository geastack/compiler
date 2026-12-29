import { nativeLuaTables, privateTableAssertion, privateSpreadSource } from './native-lua-tables.js'
import { nativeLuaIteration } from './native-lua-iteration.js'
import { nativeLuaSelect } from './native-lua-select.js'
import { resolve } from 'node:path'
import ts from '#typescript'
import type { SourceTransformProtocol } from './source-transform-protocol.js'
import { luaOperators, luaTableOperators } from './model/lua-operators.js'
import {
  luaAmbientExtensionReference,
  luaExtensionBrand,
  nativeRangeExpression,
  luaModuleVarargOf,
  luaModuleNameOf,
  luaOperatorAt,
  luaMultiContext,
  luaMultiPayload,
  luaErasedMultiCall
} from './normalize/lua-operators.js'

const containsES2015 = (ts as typeof ts & { TransformFlags?: { ContainsES2015?: number } }).TransformFlags?.ContainsES2015
const containsTypes = (ts as typeof ts & { TransformFlags?: { ContainsTypeScript?: number } }).TransformFlags?.ContainsTypeScript

export const invalidModuleArgumentSyntax = 95005
export const invalidRangeSyntax = 95006

export interface LuaModuleArguments {
  readonly entry: string
  readonly values: readonly string[]
}

// Native programs have no metatable dispatch. Resolve the same checked
// operator protocol to an ordinary method call, then let the checker and
// native representation planner certify that call like any other.
export function prepareNativeLuaOperators(
  program: ts.Program,
  mode: 'native' | 'private-tables',
  diagnostics: ts.Diagnostic[],
  accept: (file: ts.SourceFile, protocols: readonly SourceTransformProtocol[]) => boolean,
  moduleArguments?: LuaModuleArguments
) {
  // The Lua backend already supports the operators. Only share the
  // specialization of a private table asserted from a known literal,
  // so its storage is checked before conversion planning on both targets.
  const privateTablesOnly = mode === 'private-tables'
  const checker = program.getTypeChecker()
  let spreadPossible = false
  const hasPrivateAssertion = (n: ts.Node): boolean => {
    // The parser already propagates the presence of type assertions to
    // their enclosing statements. Leave ordinary JS subtrees untouched.
    const flags = (n as ts.Node & { transformFlags?: number }).transformFlags
    if (
      containsTypes !== undefined &&
      flags !== undefined &&
      !(flags & containsTypes) &&
      (!spreadPossible || (containsES2015 !== undefined && !(flags & containsES2015)))
    )
      return false
    if (spreadPossible && ts.isSpreadElement(n) && privateSpreadSource(checker, n)) return true
    return (ts.isAsExpression(n) && privateTableAssertion(checker, n)) || !!ts.forEachChild(n, hasPrivateAssertion)
  }
  const options = program.getCompilerOptions()
  const entry =
    !privateTablesOnly && moduleArguments && moduleArguments.values.every((v) => typeof v === 'string')
      ? program.getSourceFile(resolve(moduleArguments.entry))
      : undefined
  const prepared = new Map<string, string>()
  const issues = new Set<string>()
  for (const file of program.getSourceFiles()) {
    if (file.isDeclarationFile) continue
    if (privateTablesOnly) {
      spreadPossible = file.text.includes('...')
      if (!hasPrivateAssertion(file)) continue
    }
    // Validate before rewriting or tree shaking. In particular a dead
    // declaration must not hide a module argument escaping into a closure.
    const moduleReferences = new Set<ts.Node>()
    const ranges = new Set<ts.Identifier>()
    let invalidModuleUse = false
    const objectMembers = new Set<string>()
    // A single post-order pass records the facts needed for edits in
    // both directions, including typed uses which follow their declaration.
    const collectors: ((node: ts.Node) => void)[] = []
    const iteration = privateTablesOnly ? undefined : nativeLuaIteration(checker, file, objectMembers, collectors)
    const select = privateTablesOnly ? undefined : nativeLuaSelect(checker, file, collectors)
    const prepareTables = nativeLuaTables(checker, file, objectMembers, privateTablesOnly, collectors)
    const returns = new Map<ts.Node, ts.CallExpression>()
    const empty = new Set<ts.ReturnStatement>()
    const annotations = new Map<ts.TypeNode, string>()
    function collect(node: ts.Node) {
      ts.forEachChild(node, collect)
      for (const inspect of collectors) inspect(node)
      if (privateTablesOnly) return
      if (ts.isIdentifier(node)) {
        const reference = luaAmbientExtensionReference(checker, node)
        if (!reference) return
        if (luaExtensionBrand(checker, reference.type, node) === 'RangeFunction') ranges.add(node)
        const symbol = moduleArguments && luaModuleVarargOf(checker, node, reference)
        if (symbol) moduleReferences.add(node)
        else if (symbol === false) {
          invalidModuleUse = true
          diagnostics.push({
            file,
            start: node.getStart(file),
            length: node.getWidth(file),
            category: ts.DiagnosticCategory.Error,
            code: invalidModuleArgumentSyntax,
            messageText: 'Module arguments must be spread directly in module scope'
          })
        }
      }
      // Without strict null checks a declared multi function can complete
      // with zero values. A bare return provides no tuple fields to load.
      if (
        !(options.strictNullChecks ?? options.strict) &&
        ts.isFunctionDeclaration(node) &&
        node.type &&
        !node.asteriskToken &&
        !node.modifiers?.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword) &&
        node.body?.statements.length === 1
      ) {
        const ret = node.body.statements[0]!
        const type = checker.getTypeFromTypeNode(node.type)
        if (
          ts.isReturnStatement(ret) &&
          !ret.expression &&
          type.isIntersection() &&
          type.types.length === 2 &&
          luaMultiPayload(checker, type)
        ) {
          annotations.set(node.type, 'undefined[]')
          empty.add(ret)
        }
      }
      if (!ts.isCallExpression(node)) return
      const proof = luaErasedMultiCall(checker, node)
      if (!proof || proof.target.getSourceFile() !== file || !ts.isBlock(proof.target.parent)) return
      if (proof.target.type && proof.target.type.kind !== ts.SyntaxKind.AnyKeyword) return
      if (proof.target.type)
        annotations.set(proof.target.type, checker.typeToString(proof.type, proof.target, ts.TypeFormatFlags.NoTruncation))
      if (proof.wrapper !== proof.expression) returns.set(proof.wrapper, proof.expression)
    }
    collect(file)
    const table = prepareTables()
    if (!table) continue
    if (invalidModuleUse) continue
    const edits: { start: number; end: number; text: string }[] = []
    function render(node: ts.Node, from: number) {
      let cursor = node.getStart(file),
        text = ''
      for (let i = from; i < edits.length; i++) {
        const edit = edits[i]!
        if (edit.start < cursor) continue
        if (edit.end > node.end) break
        text += file.text.slice(cursor, edit.start) + edit.text
        cursor = edit.end
      }
      return text + file.text.slice(cursor, node.end)
    }
    function visit(node: ts.Node) {
      const first = edits.length
      ts.forEachChild(node, visit)
      function replace(text: string) {
        edits.length = first
        edits.push({ start: node.getStart(file), end: node.end, text })
      }
      // A replacement may start with "(" where the original statement
      // started with an identifier. At an ASI boundary it would become a
      // call on the previous line. Only statement lists can take a separator.
      if (
        ts.isExpressionStatement(node) &&
        edits.length > first &&
        (ts.isBlock(node.parent) || ts.isSourceFile(node.parent) || ts.isModuleBlock(node.parent) || ts.isCaseOrDefaultClause(node.parent))
      ) {
        const previous = node.parent.statements[node.parent.statements.indexOf(node) - 1]
        if (previous && file.text[previous.end - 1] !== ';') {
          const text = render(node, first)
          if (text.startsWith('(') || text.startsWith('[')) return replace(';' + text)
        }
      }
      // Spread is the only permitted observation. A fresh string sequence
      // gives the entry its host arguments and dependencies their require name.
      if (entry && moduleArguments && moduleReferences.has(node)) {
        const values = file === entry ? moduleArguments.values : [luaModuleNameOf(entry.fileName, file.fileName)]
        return replace('(' + JSON.stringify(values) + ' as string[])')
      }
      if (ts.isReturnStatement(node) && empty.has(node)) return replace('return [];')
      if (ts.isTypeNode(node) && annotations.has(node)) return replace(annotations.get(node)!)
      const direct = returns.get(node)
      if (direct) return replace(render(direct, first))
      const accessTable = table!(node, (n) => render(n, first))
      if (accessTable !== undefined) return replace(accessTable)
      if (!iteration) return
      const loop = iteration(node, (n) => render(n, first))
      if (loop !== undefined) {
        if (ts.isForOfStatement(node)) {
          const call = nativeRangeExpression(node.expression)
          if (ts.isCallExpression(call) && ts.isIdentifier(call.expression)) ranges.delete(call.expression)
        }
        return replace(loop)
      }
      if (!ts.isCallExpression(node)) return
      const count = select?.(node, (n) => render(n, first))
      if (count !== undefined) return replace(count)
      const start = node.getStart(file)
      const op = luaOperatorAt(checker, node, issues)
      // An ambient extension has no native binding. Leaving a checked
      // table call unlowered could otherwise emit a ReferenceError stub
      // and marshal a typed receiver through an empty-object formal.
      if (op && Object.hasOwn(luaTableOperators, op.name)) {
        diagnostics.push({
          file,
          start,
          length: node.getWidth(),
          category: ts.DiagnosticCategory.Error,
          code: 95004,
          messageText: 'Cannot certify native table storage and intrinsic bindings for ' + op.name
        })
        return
      }
      if (ts.isOptionalChain(node)) return
      if (op?.name === 'MultiFunction') {
        // The brand identifies a tuple at the ABI boundary. Preserve it for
        // typed forwarding, while constructing its checked native payload.
        const type = checker.getTypeAtLocation(node)
        const payload = type.isIntersection() && luaMultiPayload(checker, type)
        if (!payload) return
        const contextual = luaMultiContext(checker, node)
        if (
          contextual &&
          !(contextual.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) &&
          !(contextual.isIntersection() && luaMultiPayload(checker, contextual))
        )
          return
        const literal = '[' + node.arguments.map((arg) => render(arg, first)).join(',') + ']'
        const signature = checker.typeToString(type, node, ts.TypeFormatFlags.NoTruncation)
        const tuple = checker.typeToString(payload, node, ts.TypeFormatFlags.NoTruncation)
        replace(`((${literal} satisfies ${tuple}) as ${tuple} as ${signature})`)
        return
      }
      if (!op || !Object.hasOwn(luaOperators, op.name)) return
      const callee = node.expression
      const access = ts.isPropertyAccessExpression(callee) || ts.isElementAccessExpression(callee)
      if (ts.isElementAccessExpression(callee) && !ts.isStringLiteralLike(callee.argumentExpression)) return
      if (access && !op.method) {
        if (!ts.isIdentifier(callee.expression)) return
        const base = checker.getSymbolAtLocation(callee.expression)?.valueDeclaration
        if (!base || !(ts.isModuleDeclaration(base) || (ts.isClassDeclaration(base) && base.getSourceFile() === file && base.end <= start)))
          return
      }
      const args = [...node.arguments]
      if (op.method && access) {
        args.unshift(callee.expression)
      }
      const receiver = args[op.name === 'GreaterThan' ? 1 : 0]!
      if (!checker.getTypeAtLocation(receiver).isClass()) return
      const values = args.map((arg) => render(arg, first))
      const method = luaOperators[op.name as keyof typeof luaOperators][1]
      // Greater-than dispatches to the right operand's __lt. Capture
      // operands in source order before dispatch if either can have effects.
      const dispatch = (a: string, b?: string) =>
        op.name === 'GreaterThan' ? '(' + b + ').' + method + '(' + a + ')' : '(' + a + ').' + method + '(' + (b ?? '') + ')'
      const stable = (arg: ts.Expression) => {
        if (ts.isLiteralExpression(arg)) return true
        if (!ts.isIdentifier(arg)) return false
        const d = checker.getSymbolAtLocation(arg)?.valueDeclaration
        return (
          d &&
          ts.isVariableDeclaration(d) &&
          !!d.initializer &&
          !!(d.parent.flags & ts.NodeFlags.Const) &&
          d.getSourceFile() === file &&
          ts.findAncestor(d, ts.isFunctionLike) === ts.findAncestor(node, ts.isFunctionLike) &&
          d.end < start
        )
      }
      if (args.length === 1 || args.every(stable)) return replace(dispatch(values[0]!, values[1]))
      const types = args.map((arg) => {
        const type = checker.getTypeAtLocation(arg)
        if (type.isStringLiteral() || type.isNumberLiteral()) return checker.typeToString(type, node, ts.TypeFormatFlags.NoTruncation)
        if (type.flags & ts.TypeFlags.Number) return 'number'
        if (type.flags & ts.TypeFlags.String) return 'string'
        const decl = type.getSymbol()?.valueDeclaration
        if (
          !decl ||
          !ts.isClassDeclaration(decl) ||
          !decl.name ||
          decl.typeParameters ||
          checker.resolveName(decl.name.text, node, ts.SymbolFlags.Type, false) !== type.getSymbol()
        )
          return undefined
        return decl.name.text
      })
      if (types.includes(undefined)) return
      replace('((a:' + types[0] + ',b:' + types[1] + ')=>' + dispatch('a', 'b') + ')(' + values.join(',') + ')')
    }
    visit(file)
    // The extension supplies an inclusive numeric loop, not a runtime
    // function or an Iterable object. Keep only references actually consumed
    // by native loop lowering, including erased parentheses and assertions.
    if (ranges.size) {
      for (const node of ranges)
        diagnostics.push({
          file,
          start: node.getStart(file),
          length: node.getWidth(file),
          category: ts.DiagnosticCategory.Error,
          code: invalidRangeSyntax,
          messageText: 'A range extension requires a direct numeric for-of loop'
        })
      continue
    }
    if (!edits.length) continue
    const source = file.text.slice(0, file.getStart()) + render(file, 0)
    if (
      source !== file.text &&
      !program.getSemanticDiagnostics(file).some((d) => d.category === ts.DiagnosticCategory.Error) &&
      accept(
        file,
        [...objectMembers].map((member) => ({ intrinsic: 'Object' as const, member }))
      )
    )
      prepared.set(resolve(file.fileName), source)
  }
  return prepared
}
