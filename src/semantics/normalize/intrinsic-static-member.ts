import ts from '#typescript'
import type { ProducerContext } from './producer-context.js'
import { intrinsicObjectKeysIntact, keySetTouches } from './host-mutation-keys.js'
import type { ValueFlowIndex } from './flow/model.js'
import {
  sourceCommonJsScopeIsClosed,
  sourceModuleInitializationIsAcyclic,
  sourceModuleInitializationPrecedesSite
} from './flow/source-commonjs-exports.js'
import { variableInitializationPrecedesRead } from './property-key-domain.js'
import { outermostErasureOf, unwrapErasedExpression } from './producers/erasure.js'
import { isTransformedAssignmentCapture } from '../source-transform-capture.js'

export type IntrinsicStaticMemberContext = Pick<
  ProducerContext,
  'checker' | 'identities' | 'globalHostMutationTaint' | 'isStandardLibraryDeclaration'
>

/** These direct calls have no user coercion once the static member is authenticated. */
export const literalScalarStaticMemberOf = (call: ts.CallExpression): ts.PropertyAccessExpression | null => {
  const member = unwrapErasedExpression(call.expression)
  if (
    ts.isOptionalChain(call) ||
    !ts.isPropertyAccessExpression(member) ||
    ts.isOptionalChain(member) ||
    !ts.isIdentifier(member.expression)
  )
    return null
  if (member.expression.text === 'Symbol' && member.name.text === 'for') {
    const operand = call.arguments[0]
    return call.arguments.length === 1 && operand && ts.isStringLiteralLike(unwrapErasedExpression(operand)) ? member : null
  }
  if (member.expression.text !== 'String' || member.name.text !== 'fromCharCode') return null
  return call.arguments.every((argument) => {
    const operand = unwrapErasedExpression(argument)
    return (
      ts.isNumericLiteral(operand) ||
      (ts.isPrefixUnaryExpression(operand) &&
        (operand.operator === ts.SyntaxKind.PlusToken || operand.operator === ts.SyntaxKind.MinusToken) &&
        ts.isNumericLiteral(unwrapErasedExpression(operand.operand)))
    )
  })
    ? member
    : null
}

const watchedCapture = process.env['GEA_DEBUG_INTRINSIC_CAPTURE']
const reportedCaptureBlocks = new WeakSet<ts.Node>()

const staticMemberSymbolOf = (
  context: IntrinsicStaticMemberContext,
  owner: ts.Symbol,
  key: string,
  location: ts.Node
): ts.Symbol | undefined => {
  const { checker, isStandardLibraryDeclaration } = context
  const ownerType = checker.getTypeOfSymbolAtLocation(owner, location)
  if (!key.startsWith('@@')) return checker.getPropertyOfType(ownerType, key)
  // An implicit well-known key comes from the realm. A source-local
  // binding named Symbol cannot change the key used by ArraySpeciesCreate.
  const declaration = owner.valueDeclaration
  if (!declaration || !isStandardLibraryDeclaration?.(declaration)) return undefined
  const symbol = checker.resolveName('Symbol', declaration, ts.SymbolFlags.Value, false)
  if (!symbol?.valueDeclaration || !isStandardLibraryDeclaration(symbol.valueDeclaration)) return undefined
  const wellKnown = checker.getPropertyOfType(checker.getTypeOfSymbolAtLocation(symbol, declaration), key.slice(2))
  if (!wellKnown?.declarations?.length || !wellKnown.declarations.every(isStandardLibraryDeclaration)) return undefined
  const symbolType = checker.getTypeOfSymbolAtLocation(wellKnown, wellKnown.declarations[0]!)
  if ((symbolType.flags & ts.TypeFlags.UniqueESSymbol) === 0) return undefined
  const uniqueKey = (symbolType as ts.UniqueESSymbolType).escapedName
  return checker.getPropertiesOfType(ownerType).find((candidate) => candidate.escapedName === uniqueKey)
}

/** Shared static-member identity and sealed mutation authority. Constructor
 * value declarations and static member declarations have distinct identities;
 * instance-interface augmentation does not replace a constructor static.
 *
 * Per key: the owner must not have had THIS member's key written (directly,
 * or through a receiver that might be any intrinsic) nor its binding
 * replaced, and the member declaration itself must not have been replaced.
 * Named writes to an object held by the slot preserve the value's identity.
 */
export const intrinsicStaticMemberIsIntact = (
  context: IntrinsicStaticMemberContext,
  owner: ts.Symbol | undefined,
  memberOrKey: ts.Symbol | string | undefined,
  location: ts.Node,
  capturedIn?: ValueFlowIndex,
  startupSiteIsLater?: (site: ts.Node, argumentOnly?: true) => boolean,
  capturedOrderIsSealed: (compute: () => boolean) => boolean = (compute) => compute()
): boolean => {
  const member = typeof memberOrKey === 'string' ? owner && staticMemberSymbolOf(context, owner, memberOrKey, location) : memberOrKey
  if (!owner?.valueDeclaration || !member?.declarations?.length) return false
  if (
    ![owner.valueDeclaration, ...member.declarations].every((declaration) => context.isStandardLibraryDeclaration?.(declaration) === true)
  )
    return false
  const ownerId = context.identities.symbolValueDeclarationId(owner, location)
  const memberId = context.identities.symbolDeclarationId(member)
  const taint = context.globalHostMutationTaint
  if (ownerId === null || memberId === null) return false
  const intrinsic = owner.getName()
  if (
    (intrinsic === 'Array' || intrinsic === 'Object') &&
    member.getName() === 'prototype' &&
    staticMemberSymbolOf(context, owner, 'prototype', location) === member
  ) {
    // These standard constructors have a non-writable, non-configurable
    // own prototype slot. Writes to that object cannot replace the slot.
    // The global binding is mutable and must still name this constructor.
    return (
      !taint.reboundBindings.has(ownerId) &&
      !taint.writtenGlobalNames.has(intrinsic) &&
      !taint.hasEntry('*') &&
      !keySetTouches(taint.surfaceKeys, { names: [intrinsic] })
    )
  }
  const keys = { names: [typeof memberOrKey === 'string' ? memberOrKey : member.getName()] }
  const memberWritten = taint.keysOf(memberId)?.every === true
  if (!memberWritten && intrinsicObjectKeysIntact(taint, ownerId, keys)) return true

  const trace =
    watchedCapture &&
    (capturedIn || startupSiteIsLater) &&
    watchedCapture === `${owner.getName()}.${member.getName()}` &&
    !reportedCaptureBlocks.has(location)
  let firstBlock: { reason: string; site: ts.Node | undefined } | undefined
  const block = (reason: string, site?: ts.Node): false => {
    if (trace) firstBlock ??= { reason, site }
    return false
  }
  const report = (accepted: boolean): boolean => {
    if (!trace || accepted) return accepted
    reportedCaptureBlocks.add(location)
    const format = (node: ts.Node): string => {
      const source = node.getSourceFile()
      if (!source || (node.flags & ts.NodeFlags.Synthesized) !== 0) return `<synthetic ${ts.SyntaxKind[node.kind]}>`
      const { line, character } = source.getLineAndCharacterOfPosition(node.getStart(source))
      return `${source.fileName}:${line + 1}:${character + 1} ${node.getText(source).replace(/\s+/g, ' ').slice(0, 130)}`
    }
    const witness = firstBlock?.site ? ` at ${format(firstBlock.site)}` : ''
    process.stderr.write(
      `[INTRINSIC-CAPTURE] ${watchedCapture} capture ${format(location)} blocked by ${firstBlock?.reason ?? 'remaining key taint'}${witness}\n`
    )
    return accepted
  }

  const intactAt = (siteIsLater: (site: ts.Node, argumentOnly?: true) => boolean, captured = false): boolean => {
    if (memberWritten) {
      // Replacing a named slot also invalidates its member declaration.
      // For a captured value only, the independently located replacement
      // may be proved to run after the original lookup.
      const memberSites = taint.objectWildcardSitesOf?.(memberId)
      if (!captured || !memberSites?.size) return block('unlocated member replacement')
      if (![...memberSites].every((site) => siteIsLater(site))) return false
    }
    const sites = taint.surfaceWildcardSites
    if (taint.hasEntry('*') && !sites?.size) block('unlocated surface wildcard')
    const wildcardProvenLater = !!sites?.size && [...sites].every((site) => siteIsLater(site))
    if (trace && taint.keysOf(ownerId)?.every && !taint.objectWildcardSitesOf?.(ownerId)?.size) block('unlocated owner wildcard')
    if (trace && captured) {
      const key = keys.names[0]!
      if (taint.surfaceKeys.names.has(key) && !taint.surfaceNamedSitesOf?.(key)?.size) block('unlocated named surface write')
      if (taint.keysOf(ownerId)?.names.has(key) && !taint.objectNamedSitesOf?.(ownerId, key)?.size) block('unlocated named owner write')
    }
    return intrinsicObjectKeysIntact(taint, ownerId, keys, wildcardProvenLater, siteIsLater, captured)
  }
  if (startupSiteIsLater)
    return report(
      intactAt(
        (site, argumentOnly) =>
          capturedOrderIsSealed(() => startupSiteIsLater(site, argumentOnly)) || block('startup mutation order refused', site),
        true
      )
    )
  if (!capturedIn) return false
  const initializer = ts.isPropertyAccessExpression(location) ? outermostErasureOf(location) : null
  const declaration = initializer?.parent ?? location
  if (
    !ts.isVariableDeclaration(declaration) ||
    (initializer !== null ? declaration.initializer !== initializer : !isTransformedAssignmentCapture(declaration))
  )
    return report(block('capture is not a variable initializer'))
  const list = declaration.parent
  const file = location.getSourceFile()
  if (!ts.isVariableDeclarationList(list) || !ts.isVariableStatement(list.parent) || list.parent.parent !== file)
    return report(block('capture is not a top-level declaration'))
  const standaloneModule =
    ts.isExternalModule(file) &&
    !sourceCommonJsScopeIsClosed(capturedIn, file) &&
    file.statements.every(
      (statement) =>
        !ts.isImportDeclaration(statement) &&
        !ts.isImportEqualsDeclaration(statement) &&
        (!ts.isExportDeclaration(statement) || statement.moduleSpecifier === undefined)
    )
  if (!standaloneModule && !sourceModuleInitializationIsAcyclic(capturedIn, file))
    return report(block('module initialization is not closed and acyclic'))
  return report(
    intactAt((site) => {
      if (!ts.isExpression(site)) return block('mutation witness is not an expression', site)
      const ordered = capturedOrderIsSealed(() =>
        site.getSourceFile() === file
          ? variableInitializationPrecedesRead(context.checker, capturedIn, declaration, site)
          : sourceModuleInitializationPrecedesSite(capturedIn, file, site) ||
            variableInitializationPrecedesRead(context.checker, capturedIn, declaration, site)
      )
      return (
        ordered || block(site.getSourceFile() === file && site.end <= declaration.pos ? 'earlier mutation' : 'mutation order refused', site)
      )
    }, true)
  )
}
