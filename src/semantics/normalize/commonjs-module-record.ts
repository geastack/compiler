import ts from '#typescript'
import type { CommonJsWrapperDeclaration } from '../../plugins/model.js'
import { createCommonJsWrapperIdentity, isCommonJsSourceFile } from '../commonjs-wrapper.js'
import { setNodeParent } from '../node-parent.js'
import { typeOnlyModuleUse } from '../module-resolution.js'
import { createCommonJsRequireCensus } from './commonjs-require.js'
import type { ValueFlowIndex } from './flow/model.js'
import { sourceValueSessionOf } from './flow/source-value-session.js'
import {
  attachSourceCommonJsExportIdentities,
  type SourceCommonJsActivationProbe,
  type SourceCommonJsExportInstallation,
  type SourceCommonJsExportIdentities,
  type SourceCommonJsWrapperObject
} from './flow/source-commonjs-exports.js'
import { firstModuleInitializationReturnOf, statementCompletionPrecedesRead } from './property-key-domain.js'
import { deferredIntrinsicProtocolLedgerOf, type IntrinsicProtocolRequirement, captureAnswer } from './deferred-intrinsic-protocols.js'
import { isTypePositionReference } from './flow/targets.js'
import { isVacuousOrigin } from './flow/seeded-origins.js'
import { sourceImplicitObjectPrototypeAbsenceOf } from './source-object-prototype-absence.js'

/**
 * Proof for a fixed native CommonJS export. The source module must establish
 * one final exports identity, and every observable route to the initial
 * exports object must be absent. Literal records also close their actual
 * owner and object-valued field consumers through the joint source session.
 */
interface NamedImportPublication {
  readonly declaration: ts.PropertyAccessExpression
  readonly requirement: IntrinsicProtocolRequirement
}

export type OriginalExportsSlots = ReadonlyMap<string, readonly ts.Expression[]>

interface OriginalExportsScope {
  readonly isEntry: (file: ts.SourceFile) => boolean
  readonly fileMayEvaluate?: (file: ts.SourceFile) => boolean
  readonly prunedStatements: ReadonlyMap<ts.Statement, IntrinsicProtocolRequirement>
  readonly builtinModules: ReadonlyMap<string, string> | undefined
}

export interface CommonJsModuleRecordCensus {
  readonly exportExpressionOf: (file: ts.SourceFile) => ts.Expression | null
  readonly exportExpressionAt: (node: ts.Node) => ts.Expression | null
  readonly requiredExportExpressionAt: (node: ts.Node) => ts.Expression | null
  readonly originalExportSlotsAt: (node: ts.Node) => OriginalExportsSlots | null
  readonly moduleExportExpressionAt: (node: ts.Node) => ts.Expression | null
  readonly namedImportPublicationOf: (node: ts.BinaryExpression) => NamedImportPublication | null
  readonly absentMemberRequirementOf: (node: ts.Expression, key: string) => IntrinsicProtocolRequirement | null
  readonly unreadCallableStores: ReadonlyMap<ts.Statement, IntrinsicProtocolRequirement>
  readonly attachToFlow: (flow: ValueFlowIndex) => void
}

export const emptyCommonJsModuleRecordCensus: CommonJsModuleRecordCensus = {
  exportExpressionOf: () => null,
  exportExpressionAt: () => null,
  requiredExportExpressionAt: () => null,
  originalExportSlotsAt: () => null,
  moduleExportExpressionAt: () => null,
  namedImportPublicationOf: () => null,
  absentMemberRequirementOf: () => null,
  unreadCallableStores: new Map(),
  attachToFlow: () => {}
}

const unwrapExpression = (expression: ts.Expression): ts.Expression => {
  let current = expression
  while (
    ts.isParenthesizedExpression(current) ||
    ts.isAsExpression(current) ||
    ts.isTypeAssertionExpression(current) ||
    ts.isNonNullExpression(current) ||
    ts.isSatisfiesExpression(current) ||
    ts.isPartiallyEmittedExpression(current)
  ) {
    current = current.expression
  }
  return current
}

const propertyKeyOf = (expression: ts.Expression): string | null => {
  const value = unwrapExpression(expression)
  if (ts.isPropertyAccessExpression(value)) return value.name.text
  if (ts.isElementAccessExpression(value) && value.argumentExpression && ts.isStringLiteralLike(value.argumentExpression))
    return value.argumentExpression.text
  return null
}

const propertyReceiverOf = (expression: ts.Expression): ts.Expression | null => {
  const value = unwrapExpression(expression)
  if (ts.isPropertyAccessExpression(value)) return value.expression
  if (ts.isElementAccessExpression(value)) return value.expression
  return null
}

const isCallableOrConstructor = (checker: ts.TypeChecker, expression: ts.Expression): boolean => {
  const type = checker.getTypeAtLocation(expression)
  if ((type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown | ts.TypeFlags.Never)) !== 0) return false
  return type.getCallSignatures().length > 0 || type.getConstructSignatures().length > 0
}

const literalRecordOf = (expression: ts.Expression): ts.ObjectLiteralExpression | null => {
  const literal = unwrapExpression(expression)
  if (!ts.isObjectLiteralExpression(literal)) return null
  for (const property of literal.properties) {
    if (!ts.isPropertyAssignment(property) && !ts.isShorthandPropertyAssignment(property)) return null
    if (ts.isComputedPropertyName(property.name) || property.name.text === '__proto__') return null
    if (ts.isShorthandPropertyAssignment(property) && property.objectAssignmentInitializer !== undefined) return null
  }
  return literal
}

interface Candidate {
  readonly assignment: ts.BinaryExpression
  readonly statement: ts.Statement
  readonly expression: ts.Expression
}

interface RequireEdge {
  readonly call: ts.CallExpression
  readonly target: ts.SourceFile
  readonly mayRunBeforeExport: boolean
}

const containingTopLevelStatement = (node: ts.Node): ts.Statement | null => {
  let current: ts.Node = node
  while (!ts.isSourceFile(current.parent)) current = current.parent
  return ts.isStatement(current) ? current : null
}

const executesInNestedBody = (node: ts.Node): boolean => {
  let current: ts.Node = node
  while (!ts.isSourceFile(current.parent)) {
    current = current.parent
    if (ts.isFunctionLike(current) || ts.isClassStaticBlockDeclaration(current)) return true
  }
  return false
}

/**
 * Collect source-authenticated native module records before structural
 * mapping. Admission is fail-closed: one direct unconditional top-level
 * writer, no early read, no alternate writer route, and no require cycle that
 * can re-enter before the writer has executed.
 */
export const censusCommonJsModuleRecords = (
  checker: ts.TypeChecker,
  files: readonly ts.SourceFile[],
  globals: ReadonlyMap<string, CommonJsWrapperDeclaration>,
  runtimeModuleTargetOf: (specifier: string, containingFile: string, mode: 'import' | 'require') => string | null,
  sourceFileOf: (fileName: string) => ts.SourceFile | null,
  flow?: ValueFlowIndex,
  originalExportsScope?: OriginalExportsScope
): CommonJsModuleRecordCensus => {
  if (globals.size === 0) return emptyCommonJsModuleRecordCensus
  const identity = createCommonJsWrapperIdentity(checker, files, globals)
  const require = createCommonJsRequireCensus(checker, files, globals)
  const sourceFiles = files.filter((file) => !file.isDeclarationFile)

  const wrapperGlobalOf = (node: ts.Node): 'require' | 'exports' | 'module' | null => {
    if (!ts.isIdentifier(node)) return null
    const classified = identity.classify(node)
    return classified.kind === 'wrapper' ? classified.global : null
  }
  const isModule = (expression: ts.Expression): boolean => wrapperGlobalOf(unwrapExpression(expression)) === 'module'
  const isExportsAccess = (expression: ts.Expression): boolean => {
    const receiver = propertyReceiverOf(expression)
    return propertyKeyOf(expression) === 'exports' && receiver !== null && isModule(receiver)
  }
  const rootedInExports = (expression: ts.Expression): boolean => {
    let current = unwrapExpression(expression)
    while (true) {
      if (isExportsAccess(current) || wrapperGlobalOf(current) === 'exports') return true
      const receiver = propertyReceiverOf(current)
      if (!receiver) return false
      current = unwrapExpression(receiver)
    }
  }
  const rootedInModule = (expression: ts.Expression): boolean => {
    let current = unwrapExpression(expression)
    while (true) {
      if (isModule(current)) return true
      const receiver = propertyReceiverOf(current)
      if (!receiver) return false
      current = unwrapExpression(receiver)
    }
  }

  const candidates = new Map<ts.SourceFile, Candidate>()
  for (const file of sourceFiles) {
    const found: Candidate[] = []
    for (const statement of file.statements) {
      if (!ts.isExpressionStatement(statement)) continue
      const expression = unwrapExpression(statement.expression)
      if (!ts.isBinaryExpression(expression) || expression.operatorToken.kind !== ts.SyntaxKind.EqualsToken) continue
      if (!isExportsAccess(expression.left)) continue
      found.push({ assignment: expression, statement, expression: expression.right })
    }
    if (
      found.length === 1 &&
      found[0] &&
      (isCallableOrConstructor(checker, found[0].expression) || literalRecordOf(found[0].expression) !== null)
    )
      candidates.set(file, found[0])
  }

  const statementOrdinals = new Map<ts.SourceFile, ReadonlyMap<ts.Statement, number>>()
  for (const file of sourceFiles) statementOrdinals.set(file, new Map(file.statements.map((statement, ordinal) => [statement, ordinal])))
  const afterWriter = (node: ts.Node, candidate: Candidate): boolean => {
    if (node === candidate.assignment.left || node.parent === candidate.assignment.left) return true
    if (executesInNestedBody(node)) return false
    const statement = containingTopLevelStatement(node)
    const ordinals = statementOrdinals.get(node.getSourceFile())
    const writerOrdinal = ordinals?.get(candidate.statement)
    const nodeOrdinal = statement ? ordinals?.get(statement) : undefined
    return writerOrdinal !== undefined && nodeOrdinal !== undefined && nodeOrdinal > writerOrdinal
  }

  const unsafe = new Set<ts.SourceFile>()
  for (const [file, candidate] of candidates) {
    const inspect = (node: ts.Node): void => {
      if (unsafe.has(file)) return
      if (ts.isBinaryExpression(node) && node === candidate.assignment) {
        inspect(node.right)
        return
      }
      if (
        ts.isBinaryExpression(node) &&
        node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
        node.operatorToken.kind <= ts.SyntaxKind.LastAssignment
      ) {
        const left = unwrapExpression(node.left)
        if (rootedInModule(left) || rootedInExports(left)) {
          unsafe.add(file)
          return
        }
      }
      if (
        (ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) &&
        (rootedInModule(node.operand) || rootedInExports(node.operand))
      ) {
        unsafe.add(file)
        return
      }
      if (ts.isDeleteExpression(node) && (rootedInModule(node.expression) || rootedInExports(node.expression))) {
        unsafe.add(file)
        return
      }
      if (ts.isVariableDeclaration(node) && node.initializer) {
        const initializer = unwrapExpression(node.initializer)
        // Aliases are indirect writer routes. Proving every later escape would
        // require a second alias analysis, so this narrow proof declines them.
        if (isModule(initializer) || rootedInExports(initializer) || wrapperGlobalOf(initializer) === 'exports') {
          unsafe.add(file)
          return
        }
      }
      if (ts.isCallExpression(node)) {
        const callee = unwrapExpression(node.expression)
        if (rootedInModule(callee) || rootedInExports(callee)) {
          unsafe.add(file)
          return
        }
        for (const argument of node.arguments) {
          const value = unwrapExpression(argument)
          if (isModule(value) || rootedInExports(value) || wrapperGlobalOf(value) === 'exports') {
            unsafe.add(file)
            return
          }
        }
      }
      if (ts.isIdentifier(node)) {
        const global = wrapperGlobalOf(node)
        if (global === 'require') {
          const directStaticCall =
            ts.isCallExpression(node.parent) && node.parent.expression === node && require.statusOf(node) === 'static'
          if (!directStaticCall) {
            unsafe.add(file)
            return
          }
        }
        if (global === 'exports') {
          unsafe.add(file)
          return
        }
        if (global === 'module') {
          const parent = node.parent
          const sanctionedAccess =
            (ts.isPropertyAccessExpression(parent) || ts.isElementAccessExpression(parent)) &&
            parent.expression === node &&
            propertyKeyOf(parent) === 'exports'
          if (!sanctionedAccess || (!afterWriter(parent, candidate) && parent !== candidate.assignment.left)) {
            unsafe.add(file)
            return
          }
        }
      }
      if (
        (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) &&
        isExportsAccess(node) &&
        node !== candidate.assignment.left &&
        !afterWriter(node, candidate)
      ) {
        unsafe.add(file)
        return
      }
      ts.forEachChild(node, inspect)
    }
    for (const statement of file.statements) inspect(statement)
  }

  const edges = new Map<ts.SourceFile, RequireEdge[]>()
  const requireTarget = new Map<ts.CallExpression, ts.SourceFile>()
  const incomingRequires = new Map<ts.SourceFile, ts.CallExpression[]>()
  const unresolvedInitialization = new Set<ts.SourceFile>()
  let openModuleLoader = false
  for (const file of sourceFiles) {
    const candidate = candidates.get(file)
    const writerOrdinal = candidate ? statementOrdinals.get(file)?.get(candidate.statement) : undefined
    const found: RequireEdge[] = []
    const mayEvaluate = originalExportsScope?.fileMayEvaluate?.(file) !== false
    const inspect = (node: ts.Node): void => {
      if (ts.isIdentifier(node) && !isTypePositionReference(node) && wrapperGlobalOf(node) === 'require') {
        const call = node.parent
        if (
          !ts.isCallExpression(call) ||
          call.expression !== node ||
          require.statusOf(node) !== 'static' ||
          call.arguments.length !== 1 ||
          !ts.isStringLiteralLike(call.arguments[0]!)
        )
          openModuleLoader = true
      }
      if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) openModuleLoader = true
      if (ts.isCallExpression(node) && require.statusOf(node.expression) === 'static') {
        const argument = node.arguments[0]
        if (node.arguments.length === 1 && argument && ts.isStringLiteralLike(argument)) {
          const targetName = runtimeModuleTargetOf(argument.text, file.fileName, 'require')
          const target = targetName === null ? null : sourceFileOf(targetName)
          if (target && !target.isDeclarationFile) {
            requireTarget.set(node, target)
            // The checker can load a package shim while preparing its types,
            // even when the stated runtime graph routes around that shim.
            if (mayEvaluate) {
              const incoming = incomingRequires.get(target)
              if (incoming) incoming.push(node)
              else incomingRequires.set(target, [node])
            }
            const statement = containingTopLevelStatement(node)
            const ordinal = statement ? statementOrdinals.get(file)?.get(statement) : undefined
            found.push({
              call: node,
              target,
              mayRunBeforeExport:
                candidate !== undefined &&
                (executesInNestedBody(node) || writerOrdinal === undefined || ordinal === undefined || ordinal < writerOrdinal)
            })
          } else unresolvedInitialization.add(file)
        }
      }
      ts.forEachChild(node, inspect)
    }
    inspect(file)
    edges.set(file, found)
  }

  const reaches = (from: ts.SourceFile, sought: ts.SourceFile, seen = new Set<ts.SourceFile>()): boolean => {
    if (from === sought) return true
    if (seen.has(from)) return false
    seen.add(from)
    return (edges.get(from) ?? []).some((edge) => reaches(edge.target, sought, seen))
  }
  for (const [file] of candidates) {
    if (unsafe.has(file)) continue
    if ((edges.get(file) ?? []).some((edge) => edge.mayRunBeforeExport && reaches(edge.target, file))) unsafe.add(file)
  }

  const proofs = new Map<ts.SourceFile, Candidate>()
  for (const [file, candidate] of candidates) if (!unsafe.has(file)) proofs.set(file, candidate)

  const values = new Map<ts.Expression, ts.Expression>()
  const publications = new Map<ts.BinaryExpression, ts.Expression[]>()
  const exportInstallations = new Map<ts.BinaryExpression, SourceCommonJsExportInstallation>()
  const installationsAwaitingNamedReaders = new Set<ts.BinaryExpression>()
  const memberValues = new Map<ts.Expression, readonly ts.Expression[]>()
  const requirements = new Map<ts.Expression, IntrinsicProtocolRequirement>()
  const scopes = new Set<ts.SourceFile>()
  for (const candidate of proofs.values()) publications.set(candidate.assignment, [])
  for (const file of sourceFiles) {
    for (const edge of edges.get(file) ?? []) {
      const exported = proofs.get(edge.target)
      if (!exported) continue
      values.set(edge.call, exported.expression)
      publications.get(exported.assignment)!.push(edge.call)
    }
    const exported = proofs.get(file)
    const collect = (node: ts.Node): void => {
      if (ts.isIdentifier(node) && !isTypePositionReference(node) && wrapperGlobalOf(node) !== null) scopes.add(file)
      if (exported && ts.isExpression(node) && isExportsAccess(node) && node !== exported.assignment.left && afterWriter(node, exported)) {
        values.set(node, exported.expression)
        publications.get(exported.assignment)!.push(node)
      }
      ts.forEachChild(node, collect)
    }
    collect(file)
  }
  const unreadCallableStores = new Map<ts.Statement, IntrinsicProtocolRequirement>()
  const startupObserverReceipts = new Set<IntrinsicProtocolRequirement>()
  const namedImportPublications = new Map<ts.BinaryExpression, NamedImportPublication>()
  const originalExportSlots = new Map<ts.SourceFile, OriginalExportsSlots>()
  const originalExportAliases = new Map<ts.VariableDeclaration, ts.SourceFile>()
  const pendingOriginalSlots = new Map<
    ts.SourceFile,
    {
      readonly slots: OriginalExportsSlots
      readonly stores: IntrinsicProtocolRequirement
      readonly probes: readonly SourceCommonJsActivationProbe[]
    }
  >()
  const absentMembers = new Map<ts.Expression, { readonly key: string; readonly requirement: IntrinsicProtocolRequirement }>()
  const namedLedger = flow && deferredIntrinsicProtocolLedgerOf(flow)
  const acceptedPrototypeAbsence = (keys: readonly string[], location: ts.Node): IntrinsicProtocolRequirement | null => {
    const requirement = sourceImplicitObjectPrototypeAbsenceOf(checker, keys, location)
    return requirement && namedLedger?.accepts(requirement) ? requirement : null
  }
  const watchAbsent = process.env['GEA_COMMONJS_ABSENCE_DEBUG']
  let initializationIsAcyclic: SourceCommonJsExportIdentities['initializationIsAcyclic']
  let initializationPrecedesSite: SourceCommonJsExportIdentities['initializationPrecedesSite']
  const importedFiles = new Set<ts.SourceFile>()
  const reboundWrappers = new Map<ts.SourceFile, Set<'exports' | 'module'>>()
  const writtenProperties = new Set<ts.Expression>()
  for (const write of flow?.allWrites ?? []) {
    if (write.propertyAccess) writtenProperties.add(write.propertyAccess)
    // The checker can project a named export onto a whole member cell.
    // Only the indexed lexical write name can replace a wrapper parameter.
    if (write.slot !== 'whole' || write.propertyAccess || !write.naming) continue
    const global = wrapperGlobalOf(write.naming)
    if (global !== 'exports' && global !== 'module') continue
    const owner = write.site.getSourceFile()
    const writers = reboundWrappers.get(owner) ?? new Set()
    writers.add(global)
    reboundWrappers.set(owner, writers)
  }
  const traceAbsence = (file: ts.SourceFile, reason: string): void => {
    if (watchAbsent && file.fileName.includes(watchAbsent)) process.stderr.write(`[CJS-ABSENCE] ${file.fileName}: ${reason}\n`)
  }
  if (openModuleLoader && watchAbsent) for (const file of scopes) traceAbsence(file, 'module loader can escape')
  if (flow && namedLedger && !openModuleLoader) {
    // Named stores keep the wrapper's original exports object. Its fields
    // have independent identities even when the whole object has no native
    // record admission.
    const imports = new Map<ts.SourceFile, Map<string, ts.Symbol | undefined>>()
    const importAliases = new Map<ts.SourceFile, Map<string, ts.Symbol[]>>()
    const opaqueImports = new Set<ts.SourceFile>()
    const importEdges = new Map<ts.SourceFile, Set<ts.SourceFile>>()
    const eagerImports = new Map<ts.SourceFile, Set<ts.SourceFile>>()
    for (const file of sourceFiles) {
      const dependencies = new Set<ts.SourceFile>()
      importEdges.set(file, dependencies)
      const eager = new Set<ts.SourceFile>()
      eagerImports.set(file, eager)
      for (const statement of file.statements) {
        const importEquals = ts.isImportEqualsDeclaration(statement) && ts.isExternalModuleReference(statement.moduleReference)
        const specifier = importEquals
          ? statement.moduleReference.expression
          : ts.isImportDeclaration(statement) || ts.isExportDeclaration(statement)
            ? statement.moduleSpecifier
            : undefined
        if (!specifier || !ts.isStringLiteralLike(specifier)) continue
        const typeOnly = ts.isImportDeclaration(statement)
          ? statement.importClause?.isTypeOnly
          : ts.isExportDeclaration(statement) || ts.isImportEqualsDeclaration(statement)
            ? statement.isTypeOnly
            : false
        const target = runtimeModuleTargetOf(specifier.text, file.fileName, importEquals ? 'require' : 'import')
        const imported = target === null ? null : sourceFileOf(target)
        if (!imported) {
          if (!typeOnly) unresolvedInitialization.add(file)
          continue
        }
        if (imported.isDeclarationFile && !typeOnly) unresolvedInitialization.add(file)
        dependencies.add(imported)
        if (!importEquals && !imported.isDeclarationFile && !typeOnlyModuleUse(specifier, checker)) eager.add(imported)
        const clause = ts.isImportDeclaration(statement) ? statement.importClause : undefined
        if (clause?.isTypeOnly || (ts.isExportDeclaration(statement) && statement.isTypeOnly)) continue
        importedFiles.add(imported)
        if (!clause || clause.name || !clause.namedBindings || !ts.isNamedImports(clause.namedBindings)) {
          opaqueImports.add(imported)
          continue
        }
        const keys = imports.get(imported) ?? new Map<string, ts.Symbol | undefined>()
        imports.set(imported, keys)
        const aliases = importAliases.get(imported) ?? new Map<string, ts.Symbol[]>()
        importAliases.set(imported, aliases)
        for (const item of clause.namedBindings.elements) {
          if (item.isTypeOnly) continue
          const alias = checker.getSymbolAtLocation(item.name)
          const key = (item.propertyName ?? item.name).text
          const resolved = alias && (alias.flags & ts.SymbolFlags.Alias) !== 0 ? checker.getAliasedSymbol(alias) : undefined
          keys.set(key, keys.has(key) && keys.get(key) !== resolved ? undefined : resolved)
          if (alias) {
            const mentions = aliases.get(key) ?? []
            mentions.push(alias)
            aliases.set(key, mentions)
          }
        }
      }
    }
    const hasCycle = (root: ts.SourceFile): boolean => {
      const seen = new Set<ts.SourceFile>()
      const visit = (file: ts.SourceFile): boolean => {
        if (file === root) return true
        if (seen.has(file)) return false
        seen.add(file)
        return [...(importEdges.get(file) ?? []), ...(edges.get(file) ?? []).map((edge) => edge.target)].some(visit)
      }
      return [...(importEdges.get(root) ?? []), ...(edges.get(root) ?? []).map((edge) => edge.target)].some(visit)
    }
    const closedInitialization = new Map<ts.SourceFile, boolean>()
    const canCompleteWithoutCycle = (file: ts.SourceFile, visiting: Set<ts.SourceFile>): boolean => {
      const known = closedInitialization.get(file)
      if (known !== undefined) return known
      if (unresolvedInitialization.has(file) || !importEdges.has(file) || visiting.has(file)) return false
      visiting.add(file)
      const closed = [...(importEdges.get(file) ?? []), ...(edges.get(file) ?? []).map((edge) => edge.target)].every((dependency) =>
        canCompleteWithoutCycle(dependency, visiting)
      )
      visiting.delete(file)
      closedInitialization.set(file, closed)
      return closed
    }
    initializationIsAcyclic = (file) => canCompleteWithoutCycle(file, new Set())
    const requiredInitialization = (edge: RequireEdge): ts.Statement | null => {
      const call = edge.call
      const parent = call.parent
      const statement = containingTopLevelStatement(call)
      if (!statement) return null
      const exit = firstModuleInitializationReturnOf(statement.getSourceFile())
      // A wrapper can complete normally through an earlier return without
      // reaching this require. That is not a guaranteed dependency even when
      // other callers always invoke it after the wrapper returns.
      if (exit && exit.pos < statement.pos) return null
      if (ts.isExpressionStatement(parent) && parent === statement && parent.expression === call) return parent
      return ts.isVariableDeclaration(parent) &&
        parent.initializer === call &&
        ts.isVariableDeclarationList(parent.parent) &&
        ts.isVariableStatement(parent.parent.parent) &&
        parent.parent.parent === statement
        ? statement
        : null
    }
    const completedByModule = new Map<ts.SourceFile, ReadonlySet<ts.SourceFile>>()
    const completedModules = (file: ts.SourceFile): ReadonlySet<ts.SourceFile> => {
      const cached = completedByModule.get(file)
      if (cached) return cached
      const completed = new Set([file])
      completedByModule.set(file, completed)
      for (const dependency of eagerImports.get(file) ?? [])
        for (const initialized of completedModules(dependency)) completed.add(initialized)
      for (const edge of edges.get(file) ?? [])
        if (requiredInitialization(edge)) for (const dependency of completedModules(edge.target)) completed.add(dependency)
      return completed
    }
    initializationPrecedesSite = (file, site) => {
      const owner = site.getSourceFile()
      if (owner === file || !canCompleteWithoutCycle(owner, new Set())) return false
      // The loader evaluates static value imports before starting this
      // module's body. Import-equals require forms do not establish this
      // entry condition and are kept in the dependency/cycle graph only.
      if ([...(eagerImports.get(owner) ?? [])].some((dependency) => completedModules(dependency).has(file))) return true
      return (edges.get(owner) ?? []).some((edge) => {
        const statement = requiredInitialization(edge)
        return (
          statement !== null && statementCompletionPrecedesRead(checker, flow, statement, site) && completedModules(edge.target).has(file)
        )
      })
    }
    const dynamicScope = (node: ts.Node): boolean | undefined =>
      ts.isWithStatement(node) || (ts.isIdentifier(node) && node.text === 'eval') || ts.forEachChild(node, dynamicScope)
    const dynamicScopes = new Map<ts.SourceFile, boolean>()
    const hasDynamicScope = (file: ts.SourceFile): boolean => {
      let dynamic = dynamicScopes.get(file)
      if (dynamic === undefined) {
        dynamic = ts.forEachChild(file, dynamicScope) === true
        dynamicScopes.set(file, dynamic)
      }
      return dynamic
    }
    const builtinTargets = new Set(
      [...requireTarget]
        .filter(([call]) => {
          const argument = call.arguments[0]
          return argument !== undefined && ts.isStringLiteralLike(argument) && originalExportsScope?.builtinModules?.has(argument.text)
        })
        .map(([, target]) => target)
    )
    for (const file of scopes) {
      if (candidates.has(file) || opaqueImports.has(file) || (edges.get(file) ?? []).some((edge) => reaches(edge.target, file))) {
        traceAbsence(file, 'replacement, open import, or cycle')
        continue
      }
      const importedKeys = imports.get(file)
      if (importedKeys?.size && hasCycle(file)) continue
      const initializationReturn = firstModuleInitializationReturnOf(file)
      const callableExportOf = (value: ts.Expression): ts.FunctionLikeDeclaration | null => {
        if (ts.isFunctionExpression(value) || ts.isArrowFunction(value)) return value
        if (!ts.isIdentifier(value)) return null
        const declaration = flow.targetOf(value)?.declaration
        return declaration &&
          ts.isFunctionDeclaration(declaration) &&
          declaration.body &&
          declaration.parent === file &&
          flow.writesToDeclaration(declaration).every((write) => write.slot !== 'whole' || write.edge === 'return')
          ? declaration
          : null
      }
      let closedOriginalWrapper = false
      // A production module may omit an optional export entirely. Track the
      // wrapper's original object even when other exports have several writers.
      if (!importedKeys?.size || originalExportsScope) {
        const writes = new Map<string, ts.Expression[]>()
        const storeStatements = new Set<ts.Statement>()
        const initialStores = new Map<string, ts.Statement>()
        let allStoresDuringInitialization = true
        const writers = new Map<string, ts.BinaryExpression>()
        const reads = new Map<string, ts.Expression[]>()
        const initialized = new Set<string>()
        const probes = new Set<string>()
        const invokedThroughWrapper = new Set<string>()
        const insideCalls: { readonly receiver: ts.Expression; readonly key: string }[] = []
        const outsideReads: { readonly receiver: ts.Expression; readonly key: string }[] = []
        let strict = false
        for (const statement of file.statements) {
          if (!ts.isExpressionStatement(statement) || !ts.isStringLiteral(statement.expression)) break
          if (statement.expression.text === 'use strict') strict = true
        }
        const wrapperAccess = (receiver: ts.Expression, moduleBody: boolean): boolean => {
          const access = receiver.parent
          if ((!ts.isPropertyAccessExpression(access) && !ts.isElementAccessExpression(access)) || propertyReceiverOf(access) !== receiver)
            return false
          const key = propertyKeyOf(access)
          if (key === null || key === '__proto__') return false
          const use = access.parent
          if (
            moduleBody &&
            ts.isBinaryExpression(use) &&
            use.left === access &&
            use.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
            ts.isExpressionStatement(use.parent) &&
            use.parent.parent === file
          ) {
            const pruned = originalExportsScope?.prunedStatements.get(use.parent)
            // This exact statement is absent from the replay's execution and
            // from its write index. It must not reappear as a receiver Get.
            // The frontend separately validates its original pruning receipt
            // and restores the wrapper when that receipt is revoked.
            if (pruned) return namedLedger.accepts(pruned)
          }
          probes.add(key)
          if (writtenProperties.has(access)) {
            if (!moduleBody || !ts.isBinaryExpression(use) || use.left !== access || use.operatorToken.kind !== ts.SyntaxKind.EqualsToken)
              return false
            const statement = containingTopLevelStatement(use)
            if (statement && !ts.findAncestor(use, ts.isFunctionLike)) storeStatements.add(statement)
            else allStoresDuringInitialization = false
            if (ts.isExpressionStatement(use.parent) && use.parent.parent === file) {
              writers.set(key, use)
              if (!initializationReturn || use.parent.pos < initializationReturn.pos) {
                initialized.add(key)
                if (!initialStores.has(key)) initialStores.set(key, use.parent)
              }
            }
            const previous = writes.get(key)
            if (previous) previous.push(unwrapExpression(use.right))
            else writes.set(key, [unwrapExpression(use.right)])
          } else {
            const readers = reads.get(key)
            if (readers) readers.push(access)
            else reads.set(key, [access])
            let invoked: ts.Expression = access
            while (ts.isExpression(invoked.parent) && unwrapExpression(invoked.parent) === access) invoked = invoked.parent
            if (
              (ts.isCallExpression(invoked.parent) && invoked.parent.expression === invoked) ||
              (ts.isTaggedTemplateExpression(invoked.parent) && invoked.parent.tag === invoked)
            ) {
              invokedThroughWrapper.add(key)
              if (moduleBody && ts.isCallExpression(invoked.parent)) insideCalls.push({ receiver, key })
            }
            if (!moduleBody) outsideReads.push({ receiver, key })
          }
          return true
        }
        const opensWrapper = (node: ts.Node): boolean | undefined => {
          if (ts.isWithStatement(node) || (ts.isIdentifier(node) && node.text === 'eval')) return true
          if (
            (node.kind === ts.SyntaxKind.ThisKeyword || (ts.isIdentifier(node) && node.text === 'arguments')) &&
            !ts.findAncestor(node.parent, (owner) => ts.isFunctionLike(owner) && !ts.isArrowFunction(owner))
          )
            return true
          if (ts.isIdentifier(node) && !isTypePositionReference(node)) {
            const global = wrapperGlobalOf(node)
            if (global === 'module' || (global === 'exports' && !wrapperAccess(node, true))) return true
          }
          return ts.forEachChild(node, opensWrapper)
        }
        const usesReceiver = (node: ts.Node): boolean | undefined =>
          node.kind === ts.SyntaxKind.ThisKeyword || ts.forEachChild(node, usesReceiver)
        const closedConsumer = (call: ts.CallExpression): boolean => {
          const consumer = call.getSourceFile()
          if (!ts.isExternalModule(consumer) && !scopes.has(consumer)) return false
          if (!dynamicScopes.has(consumer)) dynamicScopes.set(consumer, dynamicScope(consumer) === true)
          if (dynamicScopes.get(consumer)) return false
          const owner = call.parent
          if (!ts.isVariableDeclaration(owner) || owner.initializer !== call) return wrapperAccess(call, false)
          if (!ts.isIdentifier(owner.name) || (ts.getCombinedModifierFlags(owner) & ts.ModifierFlags.Export) !== 0) return false
          const bindingWrites = flow.writesToDeclaration(owner).filter((write) => write.slot === 'whole')
          return (
            bindingWrites.length === 1 &&
            bindingWrites[0]?.edge === 'declaration-initializer' &&
            flow.referencesToDeclaration(owner).every((reference) => reference === owner.name || wrapperAccess(reference, false))
          )
        }
        const wrapperClosed = strict && !ts.forEachChild(file, opensWrapper)
        const consumersClosed = wrapperClosed && (incomingRequires.get(file) ?? []).every(closedConsumer)
        const receiverCallsClosed =
          consumersClosed &&
          [...invokedThroughWrapper].every((key) => {
            const values = writes.get(key)
            return (
              values?.length &&
              values.every((value) => {
                if (isVacuousOrigin(flow, value)) return true
                const callable = callableExportOf(value)
                return callable !== null && !usesReceiver(callable)
              })
            )
          })
        closedOriginalWrapper = receiverCallsClosed
        if (receiverCallsClosed) {
          const individualProbes: SourceCommonJsActivationProbe[] = []
          const capturedAbsentKeys = new Map<ts.Statement, Set<string>>()
          const capturedAbsentProbe = new WeakMap<ts.Expression, ts.Statement>()
          for (const [key, observations] of reads) {
            const initialStore = initialStores.get(key)
            for (const read of observations) {
              const local = read.getSourceFile() === file
              if (!local && initialStore) continue
              const absent = sourceImplicitObjectPrototypeAbsenceOf(checker, [key], read)
              const statement = containingTopLevelStatement(read)
              const absence =
                absent && statement && !ts.findAncestor(read, ts.isFunctionLike)
                  ? { ...absent, commonJsObserverProbe: { flow, statement } }
                  : absent
              individualProbes.push({ read, absence, ...(local && initialStore && { initialStore }) })
              const parent = read.parent
              if (!writes.has(key) && absence?.commonJsObserverProbe && ts.isVariableDeclaration(parent) && parent.initializer === read) {
                const capture = absence.commonJsObserverProbe.statement
                let keys = capturedAbsentKeys.get(capture)
                if (!keys) capturedAbsentKeys.set(capture, (keys = new Set()))
                keys.add(key)
                capturedAbsentProbe.set(read, capture)
              }
            }
          }
          const groupedProbeAbsences = new Map<ts.Statement, IntrinsicProtocolRequirement>()
          const activationProbes = individualProbes.map((probe) => {
            const capture = capturedAbsentProbe.get(probe.read)
            const keys = capture && capturedAbsentKeys.get(capture)
            if (!capture || !keys || keys.size < 2) return probe
            let absence = groupedProbeAbsences.get(capture)
            if (!absence) {
              const original = sourceImplicitObjectPrototypeAbsenceOf(checker, [...keys], probe.read)
              if (!original) return probe
              // While ordering the first overlapping effect, these missing
              // Gets share one capture boundary and one complete key domain.
              absence = { ...original, commonJsObserverProbe: { flow, statement: capture } }
              groupedProbeAbsences.set(capture, absence)
            }
            return { ...probe, captureAbsence: absence }
          })
          const scopedRuntimeReaders =
            originalExportsScope?.isEntry(file) === false &&
            !builtinTargets.has(file) &&
            (!importedFiles.has(file) || (importedKeys !== undefined && [...importedKeys.keys()].every((key) => initialStores.has(key))))
          const firstWriter = writers.values().next().value
          if (
            firstWriter &&
            allStoresDuringInitialization &&
            canCompleteWithoutCycle(file, new Set()) &&
            originalExportsScope &&
            !originalExportsScope.isEntry(file) &&
            !builtinTargets.has(file) &&
            writes.size > 0 &&
            [...writes.keys()].every((key) => initialized.has(key))
          ) {
            const absence = sourceImplicitObjectPrototypeAbsenceOf(checker, [...writes.keys()], firstWriter)
            if (absence)
              pendingOriginalSlots.set(file, {
                slots: writes,
                stores: { ...absence, commonJsOwnStore: { flow, statements: [...storeStatements] } },
                probes: activationProbes
              })
          }
          const ownStore = { flow, statements: [...storeStatements] }
          let recordedObserverReceipts = false
          for (const [key, writer] of writers) {
            const candidates = writes.get(key)
            if (candidates?.length !== 1) continue
            const callable = callableExportOf(candidates[0]!)
            if (!callable && !initialized.has(key)) continue
            const observes = reads.get(key) ?? []
            const absence = sourceImplicitObjectPrototypeAbsenceOf(checker, [...probes], writer)
            if (absence && allStoresDuringInitialization && canCompleteWithoutCycle(file, new Set())) {
              if (!recordedObserverReceipts && scopedRuntimeReaders) {
                for (const { absence, captureAbsence } of activationProbes) {
                  if (absence?.commonJsObserverProbe) startupObserverReceipts.add(absence)
                  if (captureAbsence?.commonJsObserverProbe) startupObserverReceipts.add(captureAbsence)
                }
                recordedObserverReceipts = true
              }
              if (scopedRuntimeReaders && importedKeys?.has(key)) installationsAwaitingNamedReaders.add(writer)
              exportInstallations.set(writer, {
                ...(callable && { callable }),
                reads: observes,
                probes: activationProbes,
                runtimeReadersClosed: scopedRuntimeReaders && importedKeys?.has(key) !== true,
                requirement: { ...absence, commonJsOwnStore: ownStore }
              })
            }
            if (!callable) continue
            const requirement = absence && namedLedger.accepts(absence) ? absence : null
            if (!requirement) continue
            publications.set(writer, observes)
            requirements.set(writer, requirement)
          }
          const recordMember = (receiver: ts.Expression, key: string, withinWrapper: boolean): void => {
            const candidates = writes.get(key)
            // Exact function exports remain readable even when another
            // consumer calls a receiver-independent export as a method.
            // Keep object-valued publications with the identity census below.
            if (
              candidates &&
              (!initialized.has(key) || !candidates.every((value) => isVacuousOrigin(flow, value) || callableExportOf(value) !== null))
            )
              return
            // A local call can run while the wrapper is still initializing.
            // An explicitly empty candidate retains the before-installation
            // path, which cannot invoke a source body.
            if (withinWrapper && !candidates?.some((value) => value.kind !== ts.SyntaxKind.NullKeyword && isVacuousOrigin(flow, value)))
              return
            // An inherited accessor on ANY encountered key can expose the
            // wrapper or intercept a store, even if the queried key is absent.
            const requirement = acceptedPrototypeAbsence([...probes], receiver)
            if (candidates) {
              if (requirement) {
                const read = receiver.parent as ts.Expression
                memberValues.set(read, candidates)
                requirements.set(read, requirement)
              }
              return
            }
            if (requirement) absentMembers.set(receiver, { key, requirement })
            traceAbsence(file, `absent own key ${key}; prototype obligation ${requirement === null ? 'unavailable' : 'recorded'}`)
          }
          for (const { receiver, key } of outsideReads) recordMember(receiver, key, false)
          for (const { receiver, key } of insideCalls) recordMember(receiver, key, true)
        } else traceAbsence(file, `refused wrapper=${wrapperClosed} receiver-calls=${receiverCallsClosed} consumers=${consumersClosed}`)
      }
      const stores = new Map<string, ts.BinaryExpression>()
      const namedStore = (node: ts.Node): boolean | undefined => {
        if (
          importedKeys?.size &&
          (ts.isWithStatement(node) ||
            (ts.isIdentifier(node) && node.text === 'eval') ||
            ((node.kind === ts.SyntaxKind.ThisKeyword || (ts.isIdentifier(node) && node.text === 'arguments')) &&
              !ts.findAncestor(node.parent, (owner) => ts.isFunctionLike(owner) && !ts.isArrowFunction(owner))))
        )
          return true
        if (!ts.isIdentifier(node) || isTypePositionReference(node)) return ts.forEachChild(node, namedStore)
        const global = wrapperGlobalOf(node)
        if (global === 'module') return true
        if (global !== 'exports') return undefined
        const access = node.parent
        if ((!ts.isPropertyAccessExpression(access) && !ts.isElementAccessExpression(access)) || propertyReceiverOf(access) !== node)
          return true
        const key = propertyKeyOf(access)
        const assignment = access.parent
        if (
          key === null ||
          key === '__proto__' ||
          stores.has(key) ||
          !ts.isBinaryExpression(assignment) ||
          assignment.left !== access ||
          assignment.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
          !ts.isExpressionStatement(assignment.parent) ||
          assignment.parent.parent !== file
        )
          return true
        stores.set(key, assignment)
        return undefined
      }
      if (ts.forEachChild(file, namedStore) || stores.size === 0) continue
      // Consumers read the retained own slots after the loader returns. A
      // wrapper exit before a sibling store can leave a lookup inherited,
      // running a getter with the actual wrapper (and its pruned siblings).
      if (initializationReturn && [...stores.values()].some((writer) => writer.parent.pos >= initializationReturn.pos)) continue
      const ownStore = {
        flow,
        statements: [...stores.values()].map((store) => store.parent).filter(ts.isExpressionStatement)
      }
      const namedStoresAreOrdered =
        originalExportsScope !== undefined &&
        !originalExportsScope.isEntry(file) &&
        !builtinTargets.has(file) &&
        canCompleteWithoutCycle(file, new Set())
      const acceptedNamedStoreAbsence = (keys: readonly string[], writer: ts.BinaryExpression) => {
        const absence = sourceImplicitObjectPrototypeAbsenceOf(checker, keys, writer)
        if (!absence) return null
        // A named import reads the already installed own slot. Validate
        // inherited setter absence at the original wrapper stores, before
        // counting effects of later calls through the imported binding.
        const requirement = namedStoresAreOrdered ? { ...absence, commonJsOwnStore: ownStore } : absence
        return namedLedger.accepts(requirement) ? requirement : null
      }
      const storeTimeRequirements = new Map<IntrinsicProtocolRequirement, IntrinsicProtocolRequirement>()
      const inertCallableRecordMember = (expression: ts.Expression): boolean => {
        const member = unwrapExpression(expression)
        if (ts.isFunctionExpression(member) || ts.isArrowFunction(member)) return true
        if (!ts.isIdentifier(member)) return false
        const target = checker.getSymbolAtLocation(member)?.valueDeclaration
        return !!target && ts.isFunctionDeclaration(target) && target.parent === file && !!target.body
      }
      const unreadInlineCallableRecord = (record: ts.ObjectLiteralExpression): boolean => {
        const keys = new Set<string>()
        for (const property of record.properties) {
          if (!ts.isPropertyAssignment(property)) return false
          const name = property.name
          if (!ts.isIdentifier(name) && !ts.isStringLiteral(name) && !ts.isNumericLiteral(name)) return false
          const key = name.text
          if (keys.has(key)) return false
          keys.add(key)
          if (key === '__proto__') {
            if (unwrapExpression(property.initializer).kind !== ts.SyntaxKind.NullKeyword) return false
          } else if (!inertCallableRecordMember(property.initializer)) return false
        }
        return keys.size > (keys.has('__proto__') ? 1 : 0)
      }
      const unreadCallableRecordDeclaration = (value: ts.Expression): ts.VariableStatement | null => {
        if (!ts.isIdentifier(value)) return null
        if (hasDynamicScope(file)) return null
        const symbol = checker.getSymbolAtLocation(value)
        const declaration = symbol?.valueDeclaration
        if (!declaration || !ts.isVariableDeclaration(declaration) || !ts.isIdentifier(declaration.name) || !declaration.initializer)
          return null
        const list = declaration.parent
        if (!ts.isVariableDeclarationList(list)) return null
        const statement = list.parent
        if (
          !ts.isVariableStatement(statement) ||
          statement.parent !== file ||
          (ts.getCombinedModifierFlags(declaration) & ts.ModifierFlags.Export) !== 0 ||
          list.declarations.length !== 1 ||
          symbol.declarations?.length !== 1 ||
          statement.end >= value.pos
        )
          return null
        const record = unwrapExpression(declaration.initializer)
        if (!ts.isObjectLiteralExpression(record) || record.properties.length === 0) return null
        if (
          !record.properties.every(
            (property) =>
              ts.isPropertyAssignment(property) &&
              !ts.isComputedPropertyName(property.name) &&
              inertCallableRecordMember(property.initializer)
          )
        )
          return null
        const hasOtherUse = (node: ts.Node): boolean | undefined =>
          (ts.isIdentifier(node) &&
            node !== declaration.name &&
            node !== value &&
            checker.getSymbolAtLocation(node) === symbol &&
            !isTypePositionReference(node)) ||
          ts.forEachChild(node, hasOtherUse)
        return ts.forEachChild(file, hasOtherUse) ? null : statement
      }
      const recordUnreadCallable = (writer: ts.BinaryExpression, requirement: IntrinsicProtocolRequirement): void => {
        const value = unwrapExpression(writer.right)
        const record = unreadCallableRecordDeclaration(value)
        const callable = callableExportOf(value)
        const named = ts.isIdentifier(value) ? checker.getSymbolAtLocation(value) : undefined
        const localDeclaration =
          callable !== null &&
          ts.isFunctionDeclaration(callable) &&
          named?.valueDeclaration === callable &&
          named?.declarations?.length === 1 &&
          !hasDynamicScope(file) &&
          (ts.getCombinedModifierFlags(callable) & ts.ModifierFlags.Export) === 0
        if (
          (ts.isFunctionExpression(value) ||
            ts.isArrowFunction(value) ||
            localDeclaration ||
            record ||
            (ts.isObjectLiteralExpression(value) && unreadInlineCallableRecord(value))) &&
          ts.isExpressionStatement(writer.parent)
        ) {
          let atStore = storeTimeRequirements.get(requirement)
          if (!atStore) {
            atStore = requirement.commonJsOwnStore ? requirement : { ...requirement, commonJsOwnStore: ownStore }
            storeTimeRequirements.set(requirement, atStore)
          }
          unreadCallableStores.set(writer.parent, atStore)
          if (record) unreadCallableStores.set(record, atStore)
        }
      }
      const consumers = new Map<ts.Expression, ts.BinaryExpression>()
      const recordRead = (receiver: ts.Expression): boolean => {
        const access = receiver.parent
        if (
          (!ts.isPropertyAccessExpression(access) && !ts.isElementAccessExpression(access)) ||
          propertyReceiverOf(access) !== receiver ||
          writtenProperties.has(access)
        )
          return false
        const key = propertyKeyOf(access)
        const writer = key === null ? undefined : stores.get(key)
        if (writer === undefined) return false
        // Calling an export as a method passes the wrapper object as this.
        // A plain property reader does not expose that mutation route.
        let callee: ts.Expression = access
        while (ts.isExpression(callee.parent) && unwrapExpression(callee.parent) === access) callee = callee.parent
        const use = callee.parent
        if ((ts.isCallExpression(use) && use.expression === callee) || (ts.isTaggedTemplateExpression(use) && use.tag === callee))
          return false
        consumers.set(access, writer)
        return true
      }
      const recordRequire = (call: ts.CallExpression): boolean => {
        const binding = call.parent
        if (!ts.isVariableDeclaration(binding) || binding.initializer !== call) return recordRead(call)
        if (!ts.isIdentifier(binding.name) || (ts.getCombinedModifierFlags(binding) & ts.ModifierFlags.Export) !== 0) return false
        const writes = flow.writesToDeclaration(binding).filter((write) => write.slot === 'whole')
        if (writes.length !== 1 || writes[0]?.edge !== 'declaration-initializer') return false
        return flow.referencesToDeclaration(binding).every((reference) => reference === binding.name || recordRead(reference))
      }
      if (!(incomingRequires.get(file) ?? []).every(recordRequire)) continue
      const namedImportReaders = new Set<ts.BinaryExpression>()
      for (const [key, imported] of importedKeys ?? []) {
        const writer = stores.get(key)
        if (!writer || !imported || !ts.isPropertyAccessExpression(writer.left)) continue
        const symbol = checker.getSymbolAtLocation(writer.left)
        const needsStorage = symbol === imported && imported.valueDeclaration === writer.left
        if (!needsStorage) {
          // For `exports.name = localFunction`, the checker can resolve the
          // import directly to the existing function binding. Verify the
          // stable RHS of this exact slot before admitting its source readers.
          const callable = ts.isIdentifier(writer.right) ? callableExportOf(writer.right) : null
          if (!callable || imported.valueDeclaration !== callable || checker.getSymbolAtLocation(writer.right) !== imported) continue
        }
        const absence = acceptedNamedStoreAbsence([key], writer)
        if (!absence) continue
        namedImportReaders.add(writer)
        // A checker alias to the property itself requires a binding at the
        // exact export assignment. A resolved local function already has one.
        if (needsStorage) namedImportPublications.set(writer, { declaration: writer.left, requirement: absence })
      }
      if (importedKeys?.size) {
        if (
          [...importedKeys.keys()].some((key) => {
            const store = stores.get(key)
            return !store || !namedImportReaders.has(store)
          })
        )
          continue
        const aliases = importAliases.get(file)!
        const openImporter = [...aliases.values()].some((bindings) =>
          bindings.some((binding) =>
            binding.declarations?.some((declaration) => {
              const importer = declaration.getSourceFile()
              if (!dynamicScopes.has(importer)) dynamicScopes.set(importer, dynamicScope(importer) === true)
              if (dynamicScopes.get(importer)) return true
              return importer.statements.some((statement) => {
                if (ts.isExportAssignment(statement)) return true
                if (
                  !ts.isExportDeclaration(statement) ||
                  statement.isTypeOnly ||
                  statement.moduleSpecifier ||
                  !statement.exportClause ||
                  !ts.isNamedExports(statement.exportClause)
                )
                  return false
                return statement.exportClause.elements.some((item) => {
                  if (item.isTypeOnly) return false
                  const local = checker.getExportSpecifierLocalTargetSymbol(item)
                  return local === binding || local === checker.getAliasedSymbol(binding)
                })
              })
            })
          )
        )
        if (openImporter) continue
        const keys = [...stores.keys()]
        for (const [key, writer] of stores) {
          const absence = acceptedNamedStoreAbsence(keys, writer)
          if (!absence) continue
          const reads = new Set<ts.Expression>()
          for (const alias of aliases.get(key) ?? []) {
            for (const reference of flow.referencesToSymbol(alias)) {
              if (!ts.isIdentifier(reference) || ts.isImportSpecifier(reference.parent) || isTypePositionReference(reference)) continue
              reads.add(reference)
            }
          }
          for (const [read, assigned] of consumers) if (assigned === writer) reads.add(read)
          // Like a require selecting a property, a named import reads the
          // value of this exact publication. The wrapper's writes cannot
          // invoke inherited setters or expose it to additional readers.
          publications.set(writer, [...reads])
          requirements.set(writer, absence)
          const installation = exportInstallations.get(writer)
          if (installation && installationsAwaitingNamedReaders.has(writer)) {
            // The import's exact export symbol and its importer scope were
            // authenticated above. Add these uses to the original wrapper
            // inventory; the activation census still checks each use.
            exportInstallations.set(writer, {
              ...installation,
              reads: [...new Set([...installation.reads, ...reads])],
              runtimeReadersClosed: true
            })
          }
          if (reads.size === 0 && !importedKeys.has(key)) recordUnreadCallable(writer, absence)
          for (const read of reads) {
            values.set(read, writer.right)
            requirements.set(read, absence)
          }
        }
        continue
      }
      const absence = closedOriginalWrapper ? acceptedPrototypeAbsence([...stores.keys()], stores.values().next().value!) : null
      if (absence) {
        for (const writer of stores.values()) {
          // An empty reader list is evidence from the same complete wrapper
          // census as a nonempty one. The assignment cannot publish to any
          // source reader, provided none of the stores hits an inherited setter.
          publications.set(writer, [])
          requirements.set(writer, absence)
        }
      }
      for (const [read, writer] of consumers) {
        const key = propertyKeyOf(read)!
        const absence = acceptedPrototypeAbsence([key], writer)
        if (absence === null) continue
        values.set(read, writer.right)
        const uses = publications.get(writer) ?? []
        uses.push(read)
        publications.set(writer, uses)
        namedLedger.replace(writer, [absence])
      }
      if (absence) {
        for (const writer of stores.values()) {
          if (publications.get(writer)?.length === 0) recordUnreadCallable(writer, absence)
        }
      }
    }
  }
  const wrapperObjects = new Map<ts.ObjectLiteralExpression, SourceCommonJsWrapperObject>()
  if (flow) {
    const formats = new Map<ts.SourceFile, ts.ResolutionMode>()
    for (const file of scopes) {
      if (!isCommonJsSourceFile(file, formats)) continue
      const references: ts.Expression[] = []
      const moduleReads: ts.Expression[] = []
      let unstableBinding = false
      let opaqueEntryThis = false
      let moduleSlotUnchanged = true
      const visit = (node: ts.Node): void => {
        if (ts.isWithStatement(node)) unstableBinding = true
        if (ts.isIdentifier(node) && !isTypePositionReference(node)) {
          if (
            node.text === 'eval' ||
            (node.text === 'arguments' && !ts.findAncestor(node.parent, (owner) => ts.isFunctionLike(owner) && !ts.isArrowFunction(owner)))
          )
            unstableBinding = true
          const global = wrapperGlobalOf(node)
          if (global === 'exports') {
            if (reboundWrappers.get(file)?.has('exports')) unstableBinding = true
            else references.push(node)
          } else if (global === 'module') {
            if (
              reboundWrappers.get(file)?.has('module') ||
              !ts.isExpression(node.parent) ||
              !isExportsAccess(node.parent) ||
              writtenProperties.has(node.parent)
            )
              moduleSlotUnchanged = false
            else moduleReads.push(node.parent)
          }
        } else if (
          node.kind === ts.SyntaxKind.ThisKeyword &&
          !ts.findAncestor(node.parent, (owner) => ts.isFunctionLike(owner) && !ts.isArrowFunction(owner))
        )
          opaqueEntryThis = true
        ts.forEachChild(node, visit)
      }
      visit(file)
      const anchor = references[0]
      if (!anchor || unstableBinding) continue

      const root = ts.setOriginalNode(ts.setTextRange(ts.factory.createObjectLiteralExpression(), anchor), anchor)
      setNodeParent(root, anchor.parent)
      if (moduleSlotUnchanged) references.push(...moduleReads)
      if (moduleSlotUnchanged && !openModuleLoader && initializationIsAcyclic?.(file) === true)
        references.push(...(incomingRequires.get(file) ?? []))
      // These uses are carried with the entry identity. Unmodeled namespace
      // observers keep its closure open even though the entry object exists.
      wrapperObjects.set(root, {
        references,
        openObservers:
          !moduleSlotUnchanged ||
          openModuleLoader ||
          opaqueEntryThis ||
          importedFiles.has(file) ||
          originalExportsScope?.isEntry(file) !== false ||
          initializationIsAcyclic?.(file) !== true
      })
      for (const reference of references) if (!values.has(reference)) values.set(reference, root)
    }
  }
  // These are runtime identity edges, not native-storage admission. They are
  // sealed before the joint solver sees the flow and remain valid even when
  // an opaque consumer makes a candidate's native closure unavailable.
  const identities: SourceCommonJsExportIdentities = {
    scopes,
    values,
    publications,
    exportInstallations,
    memberValues,
    requirements,
    unreadCallableStores,
    startupObserverReceipts,
    wrapperObjects,
    ...(initializationIsAcyclic && { initializationIsAcyclic }),
    ...(initializationPrecedesSite && { initializationPrecedesSite })
  }
  const attachToFlow = (index: ValueFlowIndex): void => attachSourceCommonJsExportIdentities(index, identities)
  if (flow) attachToFlow(flow)
  if (flow && namedLedger) {
    for (const [file, candidate] of pendingOriginalSlots) {
      const proof = captureAnswer(namedLedger, () => {
        if (!namedLedger.include([candidate.stores])) return null
        const missing = new Map<ts.Expression, { readonly key: string; readonly requirement: IntrinsicProtocolRequirement }>()
        for (const probe of candidate.probes) {
          if (probe.initialStore) {
            // The native layout has an initialized field for this key, so
            // a source read before its first store is not a native lookup.
            if (!statementCompletionPrecedesRead(checker, flow, probe.initialStore, probe.read)) return null
            continue
          }
          const access = probe.read
          if (!ts.isPropertyAccessExpression(access) && !ts.isElementAccessExpression(access)) return null
          const receiver = propertyReceiverOf(access)
          const key = propertyKeyOf(access)
          if (!receiver || key === null || !probe.absence || !namedLedger.include([probe.absence])) return null
          missing.set(receiver, { key, requirement: probe.absence })
        }
        return missing
      })
      if (!proof.value) continue
      originalExportSlots.set(file, candidate.slots)
      for (const call of incomingRequires.get(file) ?? [])
        if (ts.isVariableDeclaration(call.parent) && call.parent.initializer === call) originalExportAliases.set(call.parent, file)
      for (const [receiver, absence] of proof.value) absentMembers.set(receiver, absence)
      // The record is a single carrier shared by its owner and every
      // require. No partial native layout survives a revoked observer.
      namedLedger.replace(candidate.slots, proof.requirements)
    }
  }
  for (const [file, candidate] of proofs) {
    const literal = literalRecordOf(candidate.expression)
    if (literal === null) continue
    const ledger = flow && deferredIntrinsicProtocolLedgerOf(flow)
    if (!flow || !ledger) {
      proofs.delete(file)
      continue
    }
    const session = sourceValueSessionOf(checker, flow)
    const proof = captureAnswer(ledger, () => {
      const roots = session.closedValuesOf(literal)
      if (roots?.length !== 1 || roots[0] !== literal) return false
      for (const property of literal.properties) {
        const value = ts.isPropertyAssignment(property)
          ? property.initializer
          : ts.isShorthandPropertyAssignment(property)
            ? property.name
            : null
        if (!value) return false
        const type = checker.getTypeAtLocation(unwrapExpression(value))
        if ((type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) !== 0) return false
        if ((type.flags & ts.TypeFlags.Object) !== 0 && session.closedValuesOf(value) === null) return false
      }
      return true
    })
    if (!proof.value) proofs.delete(file)
    else ledger.replace(candidate.assignment, proof.requirements)
  }

  const exportExpressionOf = (file: ts.SourceFile): ts.Expression | null => proofs.get(file)?.expression ?? null
  const moduleExportExpressionAt = (node: ts.Node): ts.Expression | null => {
    if (!ts.isIdentifier(node) || wrapperGlobalOf(node) !== 'module') return null
    const proof = proofs.get(node.getSourceFile())
    return proof && afterWriter(node, proof) ? proof.expression : null
  }
  const exportExpressionAt = (node: ts.Node): ts.Expression | null => {
    if (!ts.isExpression(node) || !isExportsAccess(node)) return null
    const proof = proofs.get(node.getSourceFile())
    return proof && afterWriter(node, proof) ? proof.expression : null
  }
  const requiredExportExpressionAt = (node: ts.Node): ts.Expression | null => {
    const file = ts.isCallExpression(node) ? requireTarget.get(node) : undefined
    return file ? exportExpressionOf(file) : null
  }
  const retainedExportSlots = new Map<ts.SourceFile, OriginalExportsSlots | null>()
  const originalSlotsOf = (file: ts.SourceFile): OriginalExportsSlots | null => {
    const cached = retainedExportSlots.get(file)
    if (cached !== undefined) return cached
    const slots = originalExportSlots.get(file)
    if (!slots) return null
    const retained = new Map<string, readonly ts.Expression[]>()
    for (const [key, values] of slots) {
      const live = values.filter((value) => {
        const statement = containingTopLevelStatement(value)
        return statement === null || !originalExportsScope?.prunedStatements.has(statement)
      })
      if (live.length !== 0) retained.set(key, live)
    }
    const result = retained.size > 0 ? retained : null
    retainedExportSlots.set(file, result)
    return result
  }
  const originalExportSlotsAt = (node: ts.Node): OriginalExportsSlots | null => {
    if (wrapperGlobalOf(node) === 'exports') return originalSlotsOf(node.getSourceFile())
    const binding = ts.isVariableDeclaration(node) ? node : ts.isIdentifier(node) ? flow?.targetOf(node)?.declaration : undefined
    if (binding && ts.isVariableDeclaration(binding)) {
      const owner = originalExportAliases.get(binding)
      return owner === undefined ? null : originalSlotsOf(owner)
    }
    const file = ts.isCallExpression(node) ? requireTarget.get(node) : undefined
    return file ? originalSlotsOf(file) : null
  }
  return {
    exportExpressionOf,
    exportExpressionAt,
    requiredExportExpressionAt,
    originalExportSlotsAt,
    absentMemberRequirementOf: (receiver, key) => {
      const proof = absentMembers.get(receiver)
      return proof?.key === key ? proof.requirement : null
    },
    moduleExportExpressionAt,
    namedImportPublicationOf: (node) => namedImportPublications.get(node) ?? null,
    unreadCallableStores,
    attachToFlow
  }
}
