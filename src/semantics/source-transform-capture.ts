import ts from '#typescript'
import type { SourceTransformProtocol } from './source-transform-protocol.js'
import { unwrapErasedExpression } from './normalize/producers/erasure.js'
import { variableInitializationPrecedesRead } from './normalize/property-key-domain.js'
import type { ValueFlowIndex } from './normalize/flow/model.js'
import type { IntrinsicProtocolRequirement } from './normalize/deferred-intrinsic-protocols.js'

interface LinkedCapture {
  readonly declaration: ts.VariableDeclaration
  readonly calls: readonly ts.CallExpression[]
}

const captures = new WeakMap<ts.SourceFile, Map<string, LinkedCapture>>()
const ownKeyCaptures = new WeakMap<ts.SourceFile, Map<string, LinkedCapture>>()
const ownKeyUses = new WeakSet<ts.CallExpression>()
const declarations = new WeakSet<ts.VariableDeclaration>()
const uses = new WeakMap<ts.CallExpression, { readonly declaration: ts.VariableDeclaration; readonly marker: string }>()

/** Rejoin compiler-issued rewrite markers to the final AST. Any missing,
 * duplicated or changed site leaves the original whole-realm receipt in force. */
export const linkTransformedCapture = (file: ts.SourceFile, protocol: SourceTransformProtocol): void => {
  const assign = 'assignCapture' in protocol && protocol.member === 'assign' ? protocol.assignCapture : undefined
  const ownKey = 'ownKeyCapture' in protocol && protocol.member === 'hasOwn' ? protocol.ownKeyCapture : undefined
  const capture = assign ?? ownKey
  if (!capture) return
  const { marker, calls } = capture
  const member = assign ? 'assign' : 'hasOwn'
  const pending = new Map(Array.from({ length: calls }, (_, index) => [`Object./*${marker}${index}*/${member}`, index]))
  const found: ts.CallExpression[] = []
  let declaration: ts.VariableDeclaration | undefined
  let valid = true
  const visit = (node: ts.Node): void => {
    if (!valid) return
    if (ts.isVariableDeclaration(node) && node.initializer && node.initializer.getText(file).startsWith(`(/*${marker}initializer*/`)) {
      const value = unwrapErasedExpression(node.initializer)
      const list = node.parent
      if (
        declaration ||
        !ts.isIdentifier(node.name) ||
        !ts.isVariableDeclarationList(list) ||
        !ts.isVariableStatement(list.parent) ||
        list.parent.parent !== file ||
        (value.kind !== ts.SyntaxKind.NullKeyword &&
          (!assign ||
            !ts.isPropertyAccessExpression(value) ||
            ts.isPropertyAccessChain(value) ||
            !ts.isIdentifier(value.expression) ||
            value.expression.text !== 'Object' ||
            value.name.text !== 'assign'))
      ) {
        valid = false
        return
      }
      declaration = node
    }
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const index = pending.get(node.expression.getText(file))
      if (index !== undefined) {
        if (
          found[index] ||
          ts.isCallChain(node) ||
          node.arguments.length < 2 ||
          (assign ? !ts.isObjectLiteralExpression(node.arguments[0]!) : node.arguments.length !== 2) ||
          node.arguments.some(ts.isSpreadElement)
        ) {
          valid = false
          return
        }
        found[index] = node
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(file)
  if (!valid || !declaration || calls === 0 || found.length !== calls || Object.keys(found).length !== calls) return
  if (ownKey) {
    let index = ownKeyCaptures.get(file)
    if (!index) ownKeyCaptures.set(file, (index = new Map()))
    index.set(marker, { declaration, calls: found })
    for (const call of found) ownKeyUses.add(call)
    return
  }
  let index = captures.get(file)
  if (!index) captures.set(file, (index = new Map()))
  index.set(marker, { declaration, calls: found })
  declarations.add(declaration)
  const usage = { declaration, marker }
  for (const call of found) uses.set(call, usage)
}

export const isTransformedOwnKeyCaptureCall = (call: ts.CallExpression): boolean => ownKeyUses.has(call)

export const transformedOwnKeyCaptureIsOrdered = (
  file: ts.SourceFile,
  marker: string,
  checker: ts.TypeChecker,
  flow: ValueFlowIndex
): boolean => {
  const capture = ownKeyCaptures.get(file)?.get(marker)
  return (
    capture !== undefined && capture.calls.every((call) => variableInitializationPrecedesRead(checker, flow, capture.declaration, call))
  )
}

export const transformedAssignmentCaptureOf = (file: ts.SourceFile, marker: string): LinkedCapture | undefined =>
  captures.get(file)?.get(marker)

interface AssignmentReplayRange {
  readonly start: number
  readonly end: number
}

/** Undo only linked compiler edits, so a replay can recognize unchanged sites
 * even when a capture transform is withdrawn. The caller must compare the
 * entire resulting text before trusting any of these coordinates. */
export const transformedAssignmentReplayTextOf = (
  file: ts.SourceFile
): {
  readonly text: string
  readonly changed: readonly AssignmentReplayRange[]
  readonly mapRange: (start: number, end: number) => AssignmentReplayRange | null
} | null => {
  const linked = captures.get(file)
  if (!linked?.size) return null
  const edits: { start: number; end: number; text: string; delta: number }[] = []
  for (const { declaration, calls } of linked.values()) {
    const alias = declaration.name.getText(file)
    const initializer = declaration.initializer!
    const value = unwrapErasedExpression(initializer)
    edits.push({
      start: initializer.getStart(file),
      end: initializer.end,
      text: value.kind === ts.SyntaxKind.NullKeyword ? 'Object.assign' : value.getText(file),
      delta: 0
    })
    for (const { expression } of calls) edits.push({ start: expression.getStart(file), end: expression.end, text: alias, delta: 0 })
  }
  edits.sort((left, right) => left.start - right.start)
  const changed: AssignmentReplayRange[] = []
  const parts: string[] = []
  let end = 0
  let delta = 0
  for (const edit of edits) {
    if (edit.start < end) return null
    parts.push(file.text.slice(end, edit.start), edit.text)
    changed.push({ start: edit.start + delta, end: edit.start + delta + edit.text.length })
    end = edit.end
    delta += edit.text.length - (edit.end - edit.start)
    edit.delta = delta
  }
  parts.push(file.text.slice(end))
  const mapRange = (start: number, end: number): AssignmentReplayRange | null => {
    let delta = 0
    for (const edit of edits) {
      if (edit.start >= end) break
      if (edit.end > start) return null
      delta = edit.delta
    }
    return { start: start + delta, end: end + delta }
  }
  return { text: parts.join(''), changed, mapRange }
}

export const isTransformedAssignmentCapture = (node: ts.VariableDeclaration): boolean => declarations.has(node)

export const transformedAssignmentCaptureRequirement = (
  checker: ts.TypeChecker,
  flow: ValueFlowIndex,
  call: ts.CallExpression
): IntrinsicProtocolRequirement | null => {
  const usage = uses.get(call)
  return usage && variableInitializationPrecedesRead(checker, flow, usage.declaration, call)
    ? {
        intrinsic: 'Object',
        member: 'assign',
        location: usage.declaration,
        capturedStaticMemberFlow: flow,
        transformedCaptureMarker: usage.marker
      }
    : null
}
