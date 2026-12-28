import type { DiagnosticLocation } from '../../diagnostics/model.js'
import type { DeclarationId } from '../../identity/ids.js'
import { declarationOfFunction, withoutSpecialization } from '../../identity/ids.js'
import type { IrOperation } from '../../ir/model.js'

/** Source map coordinates use one-based lines and zero-based UTF-16 columns. */
export interface LuaMapping {
  readonly generatedLine: number
  readonly generatedColumn: number
  readonly file: string
  readonly line: number
  readonly column: number
  readonly name?: string
}

type SourcePosition = DiagnosticLocation & { readonly name?: string }
type Documentation = DiagnosticLocation & { readonly text: string }

export interface LuaSourceLocator {
  readonly documentation?: ReadonlyMap<DeclarationId, readonly Documentation[]>
  readonly hostSourceMap?: boolean
  readonly debugVariable?: (operation: IrOperation) => boolean
  readonly debugName?: (id: DeclarationId) => string | null
  readonly operation: (operation: IrOperation) => SourcePosition | null
  readonly heritage?: (id: DeclarationId) => SourcePosition | null
  readonly declaration: (id: DeclarationId, named: boolean) => SourcePosition | null
}

// A child function can be embedded inside an expression, and prologues can
// be prepended after a body is planned. Carry the anchors with the fragments
// until final assembly. Lua string quoting escapes every control character,
// so raw NUL delimiters exist only in the intermediate plan.
export type LuaSourceMap = ReturnType<typeof createLuaSourceMap>
export function createLuaSourceMap(locator: LuaSourceLocator) {
  const locations: SourcePosition[] = []
  const pending = locator.documentation ? new Map(locator.documentation) : undefined

  function comments(docs: readonly Documentation[]) {
    let result = ''
    for (const doc of docs) {
      // Lua line comments cannot be closed by a bracket sequence in JSDoc.
      const lines = doc.text.split(/\r\n?|\n|\u2028|\u2029/)
      for (const [index, line] of lines.entries()) {
        const anchor = makeAnchor({ file: doc.file, line: doc.line + index, column: index ? 1 : doc.column })
        result += anchor + '-- ' + line.replaceAll('\0', '\\000') + '\n'
      }
    }
    return result
  }

  function makeAnchor(location: SourcePosition | null): string {
    if (!location) return ''
    return '\0' + (locations.push(location) - 1) + '\0'
  }

  function declaration(id: DeclarationId, named = false): string {
    return makeAnchor(locator.declaration(id, named))
  }

  // Close the previous operation when the next begins. An operation that
  // emitted no statements has no position and cannot claim its successor.
  function statements(lines: string[]) {
    let start = lines.length
    let previous: IrOperation | null = null
    return (operation: IrOperation | null) => {
      if (previous !== null && start < lines.length) {
        const anchor = makeAnchor(locator.operation(previous))
        for (let i = start; i < lines.length; i++) lines[i] = anchor + lines[i]
        if (pending?.size) {
          const declaration =
            previous.kind === 'allocate-callable'
              ? declarationOfFunction(previous.functionId)
              : previous.kind === 'allocate-constructor' || previous.kind === 'binding-write'
                ? previous.declaration
                : undefined
          const id = declaration && withoutSpecialization(declaration)
          const docs = id && pending.get(id)
          if (id && docs) {
            lines[start] = comments(docs) + lines[start]
            pending.delete(id)
          }
        }
      }
      start = lines.length
      previous = operation
    }
  }

  function render(plan: string) {
    // Closed programs can erase an entire unused declaration. Its docs
    // then belong to the module header, without recreating dead code.
    if (pending?.size) plan = [...pending.values()].map((docs) => comments(docs)).join('') + plan
    const luaMappings: LuaMapping[] = []
    let generatedLine = 1
    let lineStart = 0
    const luaSource = plan.replace(/\n|\0(\d+)\0/g, (token: string, id: string | undefined, offset: number) => {
      if (id === undefined) {
        generatedLine++
        lineStart = offset + 1
        return token
      }
      const { file, line, column, name } = locations[Number(id)]!
      luaMappings.push({ generatedLine, generatedColumn: offset - lineStart, file, line, column: column - 1, ...(name ? { name } : {}) })
      lineStart += token.length
      return ''
    })
    return { luaSource, luaMappings }
  }
  return {
    hostSourceMap: locator.hostSourceMap,
    debugVariable: locator.debugVariable,
    debugName: locator.debugName,
    heritage: (id: DeclarationId) => makeAnchor(locator.heritage?.(id) ?? null),
    declaration,
    statements,
    render
  }
}
