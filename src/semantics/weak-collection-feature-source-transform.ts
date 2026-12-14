import ts from '#typescript'
import type { SourceTransform, SourceTransformProtocol } from './source-transform-protocol.js'

/** The native runtime provides the standard weak constructors. A source
 * feature test that chooses its constructor only needs one native ABI when
 * the final mutation census confirms that global binding is intact. */
export const weakCollectionFeatureSourceTransform: SourceTransform = ({ fileName, text }) => {
  if (!/\.[cm]?[jt]sx?$/i.test(fileName) || !/\btypeof\s+Weak(?:Map|Set)\b/.test(text)) return null
  const file = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true)
  const edits: { start: number; end: number; text: string }[] = []
  const eligible = new Set<string>(['WeakMap', 'WeakSet'])
  let dynamicLookup = false
  const inspect = (node: ts.Node): void => {
    if (ts.isWithStatement(node) || (ts.isIdentifier(node) && node.text === 'eval')) dynamicLookup = true
    if (ts.isIdentifier(node) && eligible.has(node.text) && 'name' in node.parent && node.parent.name === node) {
      if (!ts.isPropertyAccessExpression(node.parent) && !ts.isPropertyAssignment(node.parent)) eligible.delete(node.text)
    }
    ts.forEachChild(node, inspect)
  }
  inspect(file)
  if (dynamicLookup) return null
  const protocols: SourceTransformProtocol[] = []
  const collect = (node: ts.Node): void => {
    if (ts.isVariableDeclarationList(node)) {
      for (const binding of node.declarations) {
        const value = binding.initializer
        if (!value || !ts.isConditionalExpression(value) || !ts.isBinaryExpression(value.condition)) continue
        const { left, right, operatorToken } = value.condition
        if (operatorToken.kind !== ts.SyntaxKind.EqualsEqualsEqualsToken) continue
        const [probe, literal] = ts.isTypeOfExpression(left) ? [left, right] : [right, left]
        if (
          !ts.isTypeOfExpression(probe) ||
          !ts.isIdentifier(probe.expression) ||
          !ts.isStringLiteralLike(literal) ||
          literal.text !== 'function'
        )
          continue
        const name = probe.expression.text
        if ((name !== 'WeakMap' && name !== 'WeakSet') || !eligible.has(name)) continue
        const { whenTrue, whenFalse } = value
        if (!ts.isIdentifier(whenTrue) || whenTrue.text !== name || !ts.isIdentifier(whenFalse) || whenFalse.text !== name.slice(4))
          continue
        edits.push({ start: value.getStart(file), end: value.end, text: name })
        protocols.push({ intrinsic: name, standardGlobalBinding: true })
      }
    }
    ts.forEachChild(node, collect)
  }
  collect(file)
  if (!edits.length) return null
  for (const edit of edits.reverse()) text = text.slice(0, edit.start) + edit.text + text.slice(edit.end)
  return { protocolVersion: 1, text, protocols }
}
