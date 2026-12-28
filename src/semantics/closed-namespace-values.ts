import { resolve } from 'node:path'
import ts from '#typescript'
import type { CompiledProgram } from './program.js'
import { isSourceNamespace } from './normalize/namespace-paths.js'

// A file may declare many namespace methods or consume many script
// namespaces. Index only potential references, once per candidate file.
// Avoid asking the checker to resolve unrelated identifiers.
function namespaceUses(checker: ts.TypeChecker, file: ts.SourceFile, names: ReadonlySet<string>) {
  const references = new Map<ts.Symbol, ts.Identifier[]>()
  const exposed = new Set<ts.Symbol>()
  let evalUsed = false,
    globalUsed = false
  function visit(n: ts.Node) {
    if (ts.isTypeNode(n)) return
    if (ts.isExportSpecifier(n)) {
      const symbol = checker.getExportSpecifierLocalTargetSymbol(n)
      if (symbol) exposed.add(symbol)
    }
    if (ts.isIdentifier(n)) {
      if (n.text === 'eval') evalUsed = true
      if (n.text === 'globalThis') globalUsed = true
      if (names.has(n.text)) {
        if (ts.isShorthandPropertyAssignment(n.parent)) {
          const value = checker.getShorthandAssignmentValueSymbol(n.parent)
          if (value) exposed.add(value)
        }
        const symbol = checker.getSymbolAtLocation(n)
        if (symbol) {
          const uses = references.get(symbol)
          if (uses) uses.push(n)
          else references.set(symbol, [n])
        }
      }
    }
    ts.forEachChild(n, visit)
  }
  visit(file)
  return { references, exposed, evalUsed, globalUsed }
}

type NamespaceUses = ReturnType<typeof namespaceUses>

/**
 * A qualified namespace normally needs only its export cells. When a closed
 * script namespace itself escapes, allocate a single object in the module
 * which observes it. The imported scripts must only initialize literal const
 * exports. All observations, including subsequent member accesses, then go
 * through that same object. Never copy a live mutable export.
 */
export function closedNamespaceValues(
  { program, runtimeModuleTargetOf }: Pick<CompiledProgram, 'program' | 'runtimeModuleTargetOf'>,
  closedScripts: boolean,
  mergeScriptEnums = false
) {
  const prepared = new Map<string, string>()
  const roots = new Set<ts.Symbol>()
  const localNames = new Map<ts.SourceFile, Set<string>>()
  const enums = new Map<string, ts.EnumDeclaration[]>()
  const checker = program.getTypeChecker()
  const files = program.getSourceFiles()
  for (const file of files) {
    if (file.isDeclarationFile) continue
    const external = ts.isExternalModule(file)
    if (!external && !closedScripts) continue
    for (const ns of file.statements) {
      if (mergeScriptEnums && closedScripts && ts.isEnumDeclaration(ns) && !ns.modifiers?.length) {
        const parts = enums.get(ns.name.text)
        if (parts) parts.push(ns)
        else enums.set(ns.name.text, [ns])
      }
      if (!ts.isModuleDeclaration(ns) || !ts.isIdentifier(ns.name)) continue
      if (!external) {
        const root = checker.getSymbolAtLocation(ns.name)
        if (root && isSourceNamespace(checker, root)) roots.add(root)
      } else if (ns.body && ts.isModuleBlock(ns.body) && !ns.modifiers?.length) {
        for (const fn of ns.body.statements) {
          if (!ts.isFunctionDeclaration(fn) || !fn.name) continue
          const self = fn.parameters[0]
          if (!self || !ts.isIdentifier(self.name) || self.name.text !== 'this' || !self.type || !ts.isTypeQueryNode(self.type)) continue
          let names = localNames.get(file)
          if (!names) localNames.set(file, (names = new Set()))
          names.add(ns.name.text)
          names.add(fn.name.text)
        }
      }
    }
  }
  if (enums.size) mergePrivateEnums(program, runtimeModuleTargetOf, enums, prepared)
  if (!roots.size && !localNames.size) return prepared
  const rootNames = new Set([...roots].map((root) => root.getName()))
  const uses = new Map<ts.SourceFile, NamespaceUses>()
  for (const file of files) {
    if (file.isDeclarationFile) continue
    const names = localNames.get(file)
    if (!names) {
      if (!rootNames.size) continue
      // The parser's identifier table includes escaped identifier spellings.
      // Without that table retain the conservative syntax walk.
      const ids = (file as ts.SourceFile & { identifiers?: ReadonlyMap<string, string> }).identifiers
      if (ids && !ids.has('globalThis') && !ids.has('eval') && ![...rootNames].some((name) => ids.has(name))) continue
    }
    const index = namespaceUses(checker, file, names ? new Set([...rootNames, ...names]) : rootNames)
    uses.set(file, index)
    if (!names || prepared.has(resolve(file.fileName))) continue
    const text = directNamespaceMethods(checker, file, index)
    if (text !== file.text && !program.getSemanticDiagnostics(file).some((d) => d.category === ts.DiagnosticCategory.Error))
      prepared.set(resolve(file.fileName), text)
  }
  for (const root of roots) {
    const declarations = root.declarations
    if (!declarations?.length || !declarations.every(ts.isModuleDeclaration)) continue
    const sources = new Set(declarations.map((d) => d.getSourceFile()))
    if (
      [...sources].some((f) => ts.isExternalModule(f) || f.statements.some((s) => !ts.isModuleDeclaration(s) || !declarations.includes(s)))
    )
      continue
    const reads: ts.Identifier[] = []
    let open = false
    for (const [file, index] of uses) {
      if (sources.has(file)) continue
      if (index.evalUsed || index.globalUsed || index.exposed.has(root)) {
        open = true
        break
      }
      const references = index.references.get(root)
      if (references) for (const read of references) reads.push(read)
    }
    const owner = reads[0]?.getSourceFile()
    if (
      open ||
      !owner ||
      !ts.isExternalModule(owner) ||
      prepared.has(resolve(owner.fileName)) ||
      reads.some((r) => r.getSourceFile() !== owner)
    )
      continue
    const imports = new Set<ts.SourceFile>()
    for (const statement of owner.statements) {
      if (!ts.isImportDeclaration(statement) || statement.importClause || !ts.isStringLiteral(statement.moduleSpecifier)) continue
      const path = runtimeModuleTargetOf(statement.moduleSpecifier.text, owner.fileName, 'import')
      const target = path && program.getSourceFile(path)
      if (target && sources.has(target)) imports.add(target)
    }
    if (imports.size !== sources.size) continue
    // Keep the original program's diagnostics. A namespace that is only
    // used as a path needs no new allocation or second checker pass.
    let escapes = false
    for (const read of reads) {
      let n: ts.Expression = read
      while (ts.isPropertyAccessExpression(n.parent) && n.parent.expression === n) n = n.parent
      const symbol = checker.getSymbolAtLocation(n)
      if (symbol && isSourceNamespace(checker, symbol)) escapes = true
    }
    if (
      !escapes ||
      [...imports, owner].some((file) => program.getSemanticDiagnostics(file).some((d) => d.category === ts.DiagnosticCategory.Error))
    )
      continue
    interface Fields extends Map<string, Fields | string> {}
    const fields: Fields = new Map()
    function add(module: ts.ModuleDeclaration, path: string, out: Fields): boolean {
      if (!module.body || !ts.isModuleBlock(module.body)) return false
      for (const s of module.body.statements) {
        if (!ts.canHaveModifiers(s) || !ts.getModifiers(s)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)) return false
        if (ts.isModuleDeclaration(s) && ts.isIdentifier(s.name)) {
          const key = s.name.text
          const child = out.get(key) ?? new Map()
          if (key === '__proto__' || typeof child === 'string' || !add(s, path + '.' + key, child)) return false
          out.set(key, child)
        } else if (ts.isVariableStatement(s) && s.declarationList.flags & ts.NodeFlags.Const) {
          for (const d of s.declarationList.declarations) {
            const v = d.initializer
            if (
              !ts.isIdentifier(d.name) ||
              !v ||
              !(
                ts.isStringLiteralLike(v) ||
                ts.isNumericLiteral(v) ||
                v.kind === ts.SyntaxKind.TrueKeyword ||
                v.kind === ts.SyntaxKind.FalseKeyword
              )
            )
              return false
            const key = d.name.text
            if (key === '__proto__' || out.has(key)) return false
            out.set(key, path + '.' + key)
          }
        } else return false
      }
      return out.size > 0
    }
    if (![...imports].every((file) => file.statements.every((s) => ts.isModuleDeclaration(s) && add(s, root.getName(), fields)))) continue
    const render = (value: Fields | string): string =>
      typeof value === 'string' ? value : '{' + [...value].map(([key, v]) => key + ':' + render(v)).join(',') + '}'
    let name = '__geaNamespace'
    while (owner.text.includes(name)) name += '_'
    let text = owner.text
    for (const read of reads.reverse()) text = text.slice(0, read.getStart(owner)) + name + text.slice(read.end)
    const first = owner.statements.find(
      (s) => !ts.isImportDeclaration(s) && !(ts.isExpressionStatement(s) && ts.isStringLiteral(s.expression))
    )
    if (!first || first.getStart(owner) > reads.at(-1)!.getStart(owner)) continue
    const start = first.getStart(owner)
    prepared.set(resolve(owner.fileName), text.slice(0, start) + 'const ' + name + '=' + render(fields) + ';\n' + text.slice(start))
  }
  return prepared
}

// TSTL initializes a local enum from the existing global of the same name.
// In a closed realm we can move a private script's constant members into
// the importing scope. The ordinary enum producer then allocates just one
// object, including reverse mappings that later members can overwrite.
function mergePrivateEnums(
  program: ts.Program,
  resolveModule: CompiledProgram['runtimeModuleTargetOf'],
  enums: ReadonlyMap<string, ts.EnumDeclaration[]>,
  prepared: Map<string, string>
) {
  const checker = program.getTypeChecker()
  for (const [name, parts] of enums) {
    if (parts.length !== 2) continue
    const script = parts.find((d) => !ts.isExternalModule(d.getSourceFile()))
    const local = parts.find((d) => ts.isExternalModule(d.getSourceFile()))
    if (!script || !local) continue
    const source = script.getSourceFile()
    const owner = local.getSourceFile()
    if (source.statements.length !== 1 || prepared.has(resolve(owner.fileName))) continue
    if (
      !owner.statements.some(
        (s) =>
          ts.isImportDeclaration(s) &&
          !s.importClause &&
          ts.isStringLiteral(s.moduleSpecifier) &&
          resolveModule(s.moduleSpecifier.text, owner.fileName, 'import') === source.fileName
      )
    )
      continue
    // Keep distinct bindings whenever another script can see the global,
    // including through reflection. The parser already indexes all names.
    if (
      program.getSourceFiles().some((file) => {
        if (file.isDeclarationFile) return false
        const ids = (file as ts.SourceFile & { identifiers?: ReadonlyMap<string, string> }).identifiers
        return !ids || ids.has('eval') || ids.has('globalThis') || ids.has('_G') || (file !== source && file !== owner && ids.has(name))
      })
    )
      continue
    const names = new Set<string>()
    if (
      !parts.every(
        (d) =>
          checker.getSymbolAtLocation(d.name)?.declarations?.length === 1 &&
          !ts.getJSDocTags(d).length &&
          d.members.every((member) => {
            if (!ts.isIdentifier(member.name) || names.has(member.name.text)) return false
            names.add(member.name.text)
            const value = checker.getConstantValue(member)
            return typeof value === 'string' || (typeof value === 'number' && Number.isFinite(value))
          })
      )
    )
      continue
    if ([source, owner].some((file) => program.getSemanticDiagnostics(file).some((d) => d.category === ts.DiagnosticCategory.Error)))
      continue
    // Spell every imported value explicitly, including the first member,
    // so the local declaration retains its own implicit zero start.
    const values = script.members.map((member) => {
      const value = checker.getConstantValue(member)
      return member.name.getText() + '=' + (Object.is(value, -0) ? '-0' : JSON.stringify(value))
    })
    const start = local.getStart(owner)
    prepared.set(resolve(source.fileName), '')
    prepared.set(
      resolve(owner.fileName),
      owner.text.slice(0, start) + 'enum ' + name + '{' + values.join(',') + '}\n' + owner.text.slice(start)
    )
  }
}

/** In a private namespace, a method whose only references are qualified
 * calls always receives that namespace. Its this.x reads are therefore
 * ordinary reads of the same live export cells. An extraction, an alias of
 * the namespace, or a call with another receiver invalidates the proof. */
function directNamespaceMethods(checker: ts.TypeChecker, file: ts.SourceFile, uses: NamespaceUses) {
  if (uses.evalUsed) return file.text
  const edits: { start: number; end: number; text: string }[] = []
  for (const ns of file.statements) {
    if (!ts.isModuleDeclaration(ns) || !ts.isIdentifier(ns.name) || !ns.body || !ts.isModuleBlock(ns.body) || ns.modifiers?.length) continue
    const name = ns.name
    const root = checker.getSymbolAtLocation(name)
    if (!root || root.declarations?.length !== 1 || !isSourceNamespace(checker, root)) continue
    if (
      uses.exposed.has(root) ||
      uses.references.get(root)?.some((n) => {
        if (n === name) return false
        const access = n.parent
        return !ts.isPropertyAccessExpression(access) || access.expression !== n || !checker.getSymbolAtLocation(access.name)
      })
    )
      continue
    const block = ns.body
    for (const fn of block.statements) {
      if (!ts.isFunctionDeclaration(fn) || !fn.name || !fn.body || !fn.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword))
        continue
      const self = fn.parameters[0]
      if (
        !self ||
        !ts.isIdentifier(self.name) ||
        self.name.text !== 'this' ||
        !self.type ||
        !ts.isTypeQueryNode(self.type) ||
        checker.getSymbolAtLocation(self.type.exprName) !== root
      )
        continue
      const methodName = fn.name
      const method = checker.getSymbolAtLocation(methodName)
      if (!method || method.declarations?.length !== 1) continue
      const replacements: ts.Node[] = []
      if (uses.exposed.has(method)) continue
      const calls = uses.references.get(method)
      if (
        !calls ||
        calls.length < 2 ||
        !calls.every((n) => {
          if (n === methodName) return true
          const access = n.parent
          return (
            ts.isPropertyAccessExpression(access) &&
            access.name === n &&
            checker.getSymbolAtLocation(access.expression) === root &&
            ts.isCallExpression(access.parent) &&
            access.parent.expression === access
          )
        })
      )
        continue
      let valid = true
      function receiver(n: ts.Node) {
        if (ts.isClassLike(n) || (ts.isFunctionLike(n) && !ts.isArrowFunction(n))) {
          valid = false
          return
        }
        if (n.kind === ts.SyntaxKind.ThisKeyword) {
          const access = n.parent
          if (
            !ts.isPropertyAccessExpression(access) ||
            access.expression !== n ||
            checker.resolveName(name.text, n, ts.SymbolFlags.Value, false) !== root
          ) {
            valid = false
            return
          }
          const member = checker.getSymbolAtLocation(access.name)?.valueDeclaration
          if (!member || !ts.isVariableDeclaration(member) || member.parent.parent.parent !== block) valid = false
          replacements.push(n)
        }
        ts.forEachChild(n, receiver)
      }
      receiver(fn.body)
      if (!valid || !replacements.length || fn.parameters.some((p) => p.initializer)) continue
      edits.push({ start: self.getStart(file), end: fn.parameters[1]?.getStart(file) ?? fn.parameters.end, text: '' })
      for (const token of replacements) edits.push({ start: token.getStart(file), end: token.end, text: name.text })
    }
  }
  let text = file.text
  for (const edit of edits.sort((a, b) => b.start - a.start)) text = text.slice(0, edit.start) + edit.text + text.slice(edit.end)
  return text
}
