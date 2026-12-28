import { lowerLegacyDecorators } from './legacy-decorators.js'
import { mayHaveDecorators } from './standard-decorators.js'
import ts from '#typescript'
import type { SourceTransform } from './source-transform-protocol.js'

// Desugar before census so the same frontend proves the iterator element,
// cleanup control flow, lexical captures and class references as ordinary TS.
// Only consume the frontend's original AST. No separate parser for the target.
export const languageSourceTransform =
  (issues: Set<string>, inferLegacyDecorators = true): SourceTransform =>
  ({ sourceFile: file, text }) => {
    if (!file) return null
    const identifiers = (file as ts.SourceFile & { identifiers?: ReadonlyMap<string, string> }).identifiers
    const globals = identifiers?.has('globalThis') ?? /\bglobalThis\b/.test(text)
    const decorators = inferLegacyDecorators && mayHaveDecorators(file)
    if (!globals && !decorators) return null
    const edits: { start: number; end: number; value: string }[] = []
    const edit = (start: number, end: number, value: string) => edits.push({ start, end, value })
    const lowered = new Set<ts.Node>()
    const unsupported = (node: ts.Node, feature: string) =>
      issues.add(file!.fileName + '(' + (file!.getLineAndCharacterOfPosition(node.getStart(file)).line + 1) + '): ' + feature)
    const globalReads: ts.PropertyAccessExpression[] = []
    const bound = new Set<string>()
    let suffix = 0
    function fresh() {
      while (identifiers?.has('__geaItem' + suffix) ?? text.includes('__geaItem' + suffix)) suffix++
      return '__geaItem' + suffix++
    }
    function visit(n: ts.Node) {
      if (!globals && !mayHaveDecorators(n)) return
      if (ts.isIdentifier(n) && 'name' in n.parent && n.parent.name === n && !ts.isPropertyAccessExpression(n.parent)) bound.add(n.text)
      if (
        ts.isPropertyAccessExpression(n) &&
        ts.isIdentifier(n.expression) &&
        n.expression.text === 'globalThis' &&
        ts.isPropertyAccessExpression(n.parent) &&
        n.parent.expression === n
      )
        globalReads.push(n)
      // When the caller selected a decorator dialect the checker will
      // authenticate its declarations before specializing them.
      if (decorators && ts.isClassDeclaration(n) && mayHaveDecorators(n)) lowerLegacyDecorators(file!, n, fresh, edit, lowered)
      ts.forEachChild(n, visit)
    }
    visit(file)
    if (!bound.has('globalThis'))
      for (const access of globalReads) {
        if (
          ['Math', 'Object', 'Array', 'Number', 'String', 'Symbol', 'Promise', 'console'].includes(access.name.text) &&
          !bound.has(access.name.text)
        )
          edit(access.getStart(file), access.name.getStart(file), '')
      }
    if (!edits.length) return null
    let output = '',
      cursor = 0
    for (const e of edits.sort((a, b) => a.start - b.start || a.end - b.end)) {
      if (e.start < cursor) {
        unsupported(file, 'overlapping language transforms')
        return null
      }
      output += text.slice(cursor, e.start) + e.value
      cursor = e.end
    }
    return output + text.slice(cursor)
  }
