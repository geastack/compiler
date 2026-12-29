import ts from '#typescript'
import { unusedValueAlias } from './module-resolution.js'

// Preserve positions in the input without retaining parser nodes or the checker.
// Copied spans advance one-to-one. Synthesized spans use the source token
// that supplied the value, or no location for private loader scaffolding.
type OriginSpan = { generated: number; original: number | null; copied: boolean }
export interface LuaExternalOrigins {
  readonly original: string
  readonly generated: string
  readonly spans: readonly OriginSpan[]
}

export function luaExternalPosition(source: LuaExternalOrigins, position: number): number | null {
  let lo = 0,
    hi = source.spans.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (source.spans[mid]!.generated <= position) lo = mid + 1
    else hi = mid
  }
  const span = source.spans[lo - 1]
  return !span || span.original === null ? null : span.original + (span.copied ? position - span.generated : 0)
}

// The host supplies undeclared modules via Lua require. Normalize only a
// leading group of such imports. Mixing them with linked dependencies could
// run a later dependency before a loader call, changing observable effects.
function externalImportsOf(checker: ts.TypeChecker, file: ts.SourceFile, names: ReadonlySet<string>, verbatim: boolean) {
  const identifiers = (file as ts.SourceFile & { identifiers?: ReadonlyMap<string, string> }).identifiers
  if (!identifiers) return
  let suffix = 0
  const fresh = () => {
    let candidate: string
    do candidate = '__geaLuaExternal' + suffix++
    while (identifiers.has(candidate) || checker.resolveName(candidate, file, ts.SymbolFlags.Value, false))
    return candidate
  }
  let loader: string | undefined
  let offset = 0
  let output = ''
  const spans: OriginSpan[] = []
  function emit(text: string, original: number | null, copied = false) {
    if (!text.length) return
    spans.push({ generated: output.length, original, copied })
    output += text
  }
  let prefix = true
  for (const statement of file.statements) {
    if (ts.isExportDeclaration(statement) && statement.moduleSpecifier && !statement.isTypeOnly) return
    if (ts.isImportEqualsDeclaration(statement)) return
    if (!ts.isImportDeclaration(statement)) {
      prefix = false
      continue
    }
    const clause = statement.importClause
    if (clause?.isTypeOnly) continue
    const specifier = statement.moduleSpecifier
    const binding = clause?.namedBindings
    if (
      !prefix ||
      !ts.isStringLiteral(specifier) ||
      !names.has(specifier.text) ||
      // Bare host keys can contain punctuation. Keep path components nonempty
      // and reject relative names, control characters and absolute paths.
      !/^(?:@[\w.-]+\/)?[\w-][\w.$#' -]*(?:\/[\w-][\w.$#' -]*)*$/.test(specifier.text) ||
      checker.getSymbolAtLocation(specifier) ||
      statement.attributes ||
      // A combined import may have a default erased by TS. Ask only about
      // the default alias, since the namespace itself remains referenced.
      (clause?.name && (!binding || !ts.isNamespaceImport(binding) || !unusedValueAlias(clause, checker, verbatim, false))) ||
      (binding && ts.isNamedImports(binding) && binding.elements.some((item) => item.isTypeOnly))
    )
      return
    emit(file.text.slice(offset, statement.getStart(file)), offset, true)
    if (!loader) {
      // The untyped module has no declared export shape. Only the fresh
      // declaration is mapped to _ENV.require, irrespective of local shadows.
      loader = fresh()
      emit(`export {}; declare function ${loader}(this:void, name:string):any; `, null)
    }
    const call = `${loader}(${JSON.stringify(specifier.text)});`
    const origin = specifier.getStart(file)
    if (!binding || (ts.isNamedImports(binding) && !binding.elements.length)) emit(call, origin)
    else if (ts.isNamespaceImport(binding)) {
      emit(`const ${binding.name.text}=`, binding.name.getStart(file))
      emit(call, origin)
    } else {
      const table = fresh()
      emit(`const ${table}=`, null)
      emit(call, origin)
      for (const item of binding.elements) {
        const key = item.propertyName ?? item.name
        emit(`const ${item.name.text}=`, item.name.getStart(file))
        emit(`${table}[${JSON.stringify(key.text)}];`, key.getStart(file))
      }
    }
    offset = statement.end
  }
  if (!loader) return
  emit(file.text.slice(offset), offset, true)
  return { loader, origins: { original: file.text, generated: output, spans } }
}

export function luaExternalImports(program: ts.Program, names: ReadonlySet<string>) {
  const checker = program.getTypeChecker()
  const loaders = new Map<string, string>()
  const sources = new Map<string, string>()
  const origins = new Map<string, LuaExternalOrigins>()
  for (const file of program.getSourceFiles()) {
    if (file.isDeclarationFile || !ts.isExternalModule(file)) continue
    const prepared = externalImportsOf(checker, file, names, program.getCompilerOptions().verbatimModuleSyntax === true)
    if (!prepared) continue
    loaders.set(file.fileName, prepared.loader)
    sources.set(file.fileName, prepared.origins.generated)
    origins.set(file.fileName, prepared.origins)
  }
  return { loaders, sources, origins }
}
