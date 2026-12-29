import type { DiagnosticLocation } from '../../diagnostics/model.js'
import type { LuaStatementComments } from '../../semantics/lua-statement-comments.js'
import type { DeclarationId, NodeId } from '../../identity/ids.js'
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
  readonly statementComments?: ReadonlyMap<NodeId, LuaStatementComments>
  readonly statementLocation?: (node: NodeId) => SourcePosition | null
  readonly statementOwners?: (operation: IrOperation) => readonly NodeId[] | undefined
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

  const pendingStatements = locator.statementComments ? new Map(locator.statementComments) : undefined
  function pluginComments(id: NodeId, entries: LuaStatementComments['leading']): string[] {
    const location = locator.statementLocation?.(id) ?? null
    const output: string[] = []
    for (const comment of entries ?? []) {
      const text = (typeof comment === 'string' ? comment : comment.join('\n')).replaceAll('\0', '\\000')
      const lines = text.split(/\r\n?|\n|\u2028|\u2029/)
      if (typeof comment === 'string') {
        // Keep a line comment a line comment even if its payload would
        // open a Lua long bracket. Never let a newline introduce code.
        for (const line of lines) output.push(makeAnchor(location) + (/^\[=*\[/.test(line) ? '-- ' : '--') + line)
      } else {
        let equals = ''
        while ((text + ']').includes(']' + equals + ']')) equals += '='
        lines[0] = '--[' + equals + '[' + lines[0]
        lines[lines.length - 1] += ']' + equals + ']'
        for (const line of lines) output.push(makeAnchor(location) + line)
      }
    }
    return output
  }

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
    const ranges = pendingStatements && new Map<NodeId, { first: number; last: number }>()
    return (operation: IrOperation | null, finish = false) => {
      if (previous !== null && start < lines.length) {
        if (ranges && pendingStatements?.size) {
          for (const id of locator.statementOwners?.(previous) ?? []) {
            if (!pendingStatements.has(id)) continue
            const range = ranges.get(id)
            if (range) range.last = lines.length - 1
            else ranges.set(id, { first: start, last: lines.length - 1 })
          }
        }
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
      if (finish && ranges) {
        // Insert once around the full group of emitted instructions. Work
        // inside out so nested statements retain their lexical order.
        for (const [id, range] of [...ranges].reverse()) {
          const group = pendingStatements?.get(id)
          if (!group) continue
          const before = pluginComments(id, group.leading)
          const after = pluginComments(id, group.trailing)
          if (before.length) lines[range.first] = before.join('\n') + '\n' + lines[range.first]
          if (after.length) lines[range.last] += '\n' + after.join('\n')
          pendingStatements!.delete(id)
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
    if (pendingStatements?.size) {
      const comments = [...pendingStatements].flatMap(([id, group]) => [
        ...pluginComments(id, group.leading),
        ...pluginComments(id, group.trailing)
      ])
      if (comments.length) plan = comments.join('\n') + '\n' + plan
    }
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
