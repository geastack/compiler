import ts from '#typescript'
import { deferredIntrinsicProtocolLedgerOf, type IntrinsicProtocolRequirement } from './deferred-intrinsic-protocols.js'
import type { ValueFlowIndex } from './flow/model.js'
import {
  sourceCommonJsExportInstallationOf,
  sourceCommonJsExportRequirementOf,
  sourceCommonJsExportValueOf,
  sourceCommonJsScopeIsClosed,
  sourceModuleInitializationPrecedesSite
} from './flow/source-commonjs-exports.js'
import { isModuleExportedDeclaration } from './flow/targets.js'
import { outermostErasureOf, unwrapErasedExpression } from './producers/erasure.js'

const scalarLiteralOf = (node: ts.Expression): { readonly value: string | number | boolean | null } | null => {
  if (ts.isStringLiteralLike(node)) return { value: node.text }
  if (ts.isNumericLiteral(node)) return { value: Number(node.text) }
  if (node.kind === ts.SyntaxKind.TrueKeyword) return { value: true }
  if (node.kind === ts.SyntaxKind.FalseKeyword) return { value: false }
  if (node.kind === ts.SyntaxKind.NullKeyword) return { value: null }
  return null
}

const dynamicScopes = new WeakMap<ts.SourceFile, boolean>()
const hasDynamicLookup = (file: ts.SourceFile): boolean => {
  const known = dynamicScopes.get(file)
  if (known !== undefined) return known
  const visit = (node: ts.Node): boolean =>
    ts.isWithStatement(node) || (ts.isIdentifier(node) && node.text === 'eval') || ts.forEachChild(node, visit) === true
  const dynamic = visit(file)
  dynamicScopes.set(file, dynamic)
  return dynamic
}

const sameNames = (left: readonly string[], right: readonly string[]): boolean =>
  left.length === right.length && left.every((name) => right.includes(name)) && right.every((name) => left.includes(name))

const plainNamedAbsenceOf = (requirement: IntrinsicProtocolRequirement) => {
  const { intrinsic, location: _location, implicitObjectPrototype, prototypeKeys, prototypeAbsentNames, ...decorations } = requirement
  return intrinsic === 'Object' &&
    implicitObjectPrototype === true &&
    prototypeKeys?.names !== undefined &&
    prototypeAbsentNames !== undefined &&
    Object.keys(prototypeKeys).length === 1 &&
    Object.keys(decorations).length === 0
    ? { keys: prototypeKeys.names, absent: prototypeAbsentNames }
    : null
}

const sameWrapperAbsence = (ordered: IntrinsicProtocolRequirement, reader: IntrinsicProtocolRequirement): boolean => {
  const { commonJsOwnStore: _commonJsOwnStore, ...store } = ordered
  const readNames = plainNamedAbsenceOf(reader)
  const storeNames = plainNamedAbsenceOf(store)
  return (
    reader.location === store.location &&
    readNames !== null &&
    storeNames !== null &&
    sameNames(readNames.keys, storeNames.keys) &&
    sameNames(readNames.absent, storeNames.absent)
  )
}

/** Whether a direct module-startup effect lies in the impossible arm of a
 * strict comparison against an immutable scalar from an initialized wrapper. */
export const startupModuleScalarGuardExcludes = (checker: ts.TypeChecker, flow: ValueFlowIndex, site: ts.Expression): boolean => {
  const ledger = deferredIntrinsicProtocolLedgerOf(flow)
  if (!ledger || ts.findAncestor(site, ts.isFunctionLike)) return false
  const file = site.getSourceFile()
  if ((!ts.isExternalModule(file) && !sourceCommonJsScopeIsClosed(flow, file)) || hasDynamicLookup(file)) return false
  for (let child: ts.Node = site, parent = child.parent; parent && parent !== file; child = parent, parent = parent.parent) {
    if (!ts.isIfStatement(parent) || parent.parent !== file || (parent.thenStatement !== child && parent.elseStatement !== child)) continue
    const test = unwrapErasedExpression(parent.expression)
    if (!ts.isBinaryExpression(test)) continue
    const operator = test.operatorToken.kind
    if (operator !== ts.SyntaxKind.EqualsEqualsEqualsToken && operator !== ts.SyntaxKind.ExclamationEqualsEqualsToken) continue
    const left = unwrapErasedExpression(test.left)
    const right = unwrapErasedExpression(test.right)
    const leftLiteral = scalarLiteralOf(left)
    const expected = leftLiteral ?? scalarLiteralOf(right)
    const read = leftLiteral ? right : left
    if (!expected || !ts.isIdentifier(read)) continue
    const binding = flow.targetOf(read)?.declaration
    if (!binding || !ts.isVariableDeclaration(binding) || !binding.initializer || !ts.isVariableDeclarationList(binding.parent)) continue
    const statement = binding.parent.parent
    if (
      !ts.isVariableStatement(statement) ||
      statement.parent !== file ||
      statement.end > parent.pos ||
      isModuleExportedDeclaration(checker, binding, null)
    )
      continue
    const writes = flow.writesToDeclaration(binding).filter((write) => write.slot === 'whole')
    if (writes.length !== 1 || writes[0]?.site !== binding || writes[0].edge !== 'declaration-initializer') continue
    const access = unwrapErasedExpression(binding.initializer)
    if ((!ts.isPropertyAccessExpression(access) && !ts.isElementAccessExpression(access)) || ts.isOptionalChain(access)) continue
    const source = sourceCommonJsExportValueOf(flow, access)
    const actual = source && scalarLiteralOf(unwrapErasedExpression(source))
    if (!source || !actual) continue
    const equal = actual.value === expected.value
    const truth = operator === ts.SyntaxKind.EqualsEqualsEqualsToken ? equal : !equal
    if (truth === (child === parent.thenStatement)) continue
    const installed = outermostErasureOf(source)
    const writer = installed.parent
    if (!ts.isBinaryExpression(writer) || writer.right !== installed) continue
    const publication = sourceCommonJsExportInstallationOf(flow, writer)
    const sourceFile = writer.getSourceFile()
    if (!publication?.requirement.commonJsOwnStore || !sourceModuleInitializationPrecedesSite(flow, sourceFile, access)) continue
    const readRequirement = sourceCommonJsExportRequirementOf(flow, access)
    const installedOwnRead = publication.runtimeReadersClosed && publication.probes.length === 0 && publication.reads.includes(access)
    if (!readRequirement && !installedOwnRead) continue
    // The ordered store receipt already protects this same original wrapper
    // surface when every reader sees an installed own slot and no startup
    // probe can expose the receiver through its prototype.
    const requirements =
      readRequirement && !(installedOwnRead && sameWrapperAbsence(publication.requirement, readRequirement))
        ? [publication.requirement, readRequirement]
        : [publication.requirement]
    const accepts = ledger.sealedQueryAcceptance()
    if ((!accepts || requirements.every(accepts)) && ledger.include(requirements)) return true
  }
  return false
}
