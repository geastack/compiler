import ts from '#typescript'
import { prototypeFunctionInstallOf } from '../constructor-function-class-source-transform.js'
import { isStandardGlobalValue } from './derived-expression-type.js'
import { commonJsExportPublicationReads } from './commonjs-callable-activation.js'
import { deferredIntrinsicProtocolLedgerOf, type IntrinsicProtocolRequirement } from './deferred-intrinsic-protocols.js'
import type { ValueFlowIndex } from './flow/model.js'
import {
  sourceCommonJsCallableInstallationOf,
  sourceCommonJsScopeIsClosed,
  type SourceCommonJsCallableInstallation
} from './flow/source-commonjs-exports.js'
import { sourceValueSessionOf } from './flow/source-value-session.js'
import { isModuleExportedDeclaration, isTypePositionReference } from './flow/targets.js'
import { sourceBindingValuesOf } from './flow/value-provenance.js'
import { outermostErasureOf, unwrapErasedExpression } from './producers/erasure.js'
import { isStrictContext } from './producers/shared.js'
import { sourceImplicitObjectPrototypeAbsenceOf } from './source-object-prototype-absence.js'

export const hasPassiveSourceClassPrototype = (owner: ts.ClassDeclaration): boolean =>
  !owner.heritageClauses?.length &&
  !ts.getDecorators(owner)?.length &&
  owner.members.every(
    (member) =>
      (ts.isConstructorDeclaration(member) || ts.isMethodDeclaration(member)) &&
      (ts.getCombinedModifierFlags(member) & ts.ModifierFlags.Static) === 0 &&
      (!member.name || !ts.isComputedPropertyName(member.name)) &&
      (!ts.canHaveDecorators(member) || !ts.getDecorators(member)?.length) &&
      member.parameters.every((parameter) => !ts.getDecorators(parameter)?.length)
  )

export const isPassivePrototypeDataValue = (source: ts.Expression): boolean => {
  const value = unwrapErasedExpression(source)
  return (
    ts.isFunctionExpression(value) ||
    ts.isArrowFunction(value) ||
    ts.isLiteralExpression(value) ||
    value.kind === ts.SyntaxKind.NullKeyword ||
    value.kind === ts.SyntaxKind.TrueKeyword ||
    value.kind === ts.SyntaxKind.FalseKeyword ||
    (ts.isPrefixUnaryExpression(value) && value.operator === ts.SyntaxKind.ExclamationToken && ts.isNumericLiteral(value.operand)) ||
    (ts.isObjectLiteralExpression(value) && value.properties.length === 0)
  )
}

/** Earliest possible observers of a data method on private default function
 * prototypes. Passive transfers keep the same method in the inventory;
 * an opaque operation is an observation at its actual source position. */
export const passiveSourcePrototypeObservers = (
  checker: ts.TypeChecker,
  flow: ValueFlowIndex,
  method: ts.FunctionExpression,
  initialStorePrecedes: (statement: ts.Statement, read: ts.Expression) => boolean
): readonly ts.Expression[] | null => {
  const file = method.getSourceFile()
  const install = ts.findAncestor(method, ts.isExpressionStatement)
  if (!install || install.parent !== file || prototypeFunctionInstallOf(install)?.value !== method) return null
  const ledger = deferredIntrinsicProtocolLedgerOf(flow)
  if (!ledger) return null
  const hasExplicitModuleExports = file.statements.some(
    (statement) =>
      ts.isExportDeclaration(statement) ||
      ts.isExportAssignment(statement) ||
      (ts.canHaveModifiers(statement) &&
        ts.getModifiers(statement)?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword) === true)
  )
  // The checker can associate an exports assignment with its local function.
  // Its runtime publication is then accounted for by the CommonJS observer scan.
  const isExactWrapperExport = (owner: ts.FunctionDeclaration): boolean =>
    !hasExplicitModuleExports &&
    sourceCommonJsScopeIsClosed(flow, file) &&
    flow.referencesToDeclaration(owner).some((reference) => {
      const use = outermostErasureOf(reference)
      const store = use.parent
      return ts.isBinaryExpression(store) && store.right === use && sourceCommonJsCallableInstallationOf(flow, store)?.callable === owner
    })
  type PrototypeOwner = ts.FunctionDeclaration | ts.ClassDeclaration
  const ownerOf = (value: ts.Expression): PrototypeOwner | null => {
    if (!ts.isIdentifier(value)) return null
    const owner = checker.getSymbolAtLocation(value)?.valueDeclaration
    if (
      !owner ||
      (!ts.isFunctionDeclaration(owner) && !ts.isClassDeclaration(owner)) ||
      owner.parent !== file ||
      !owner.name ||
      (isModuleExportedDeclaration(checker, owner, null) && (!ts.isFunctionDeclaration(owner) || !isExactWrapperExport(owner))) ||
      !isStrictContext(owner, flow.buildIsStrict) ||
      !flow.writesToDeclaration(owner).every((write) => write.slot !== 'whole' || write.edge === 'return' || write.edge === 'yield')
    )
      return null
    if (ts.isFunctionDeclaration(owner)) {
      return owner.body && !owner.asteriskToken && !owner.modifiers?.some((part) => part.kind === ts.SyntaxKind.AsyncKeyword) ? owner : null
    }
    // The class itself must install only passive data on its prototype.
    // Constructors and instance initialization are observed at each use.
    return hasPassiveSourceClassPrototype(owner) ? owner : null
  }
  const prototypeOwner = (value: ts.Expression): PrototypeOwner | null =>
    ts.isPropertyAccessExpression(value) && !ts.isOptionalChain(value) && value.name.text === 'prototype' ? ownerOf(value.expression) : null
  const installedTargets = (statement: ts.ExpressionStatement, value: ts.FunctionExpression) => {
    const targets = new Map<ts.PropertyAccessExpression, PrototypeOwner>()
    for (let source = statement.expression; source !== value;) {
      if (!ts.isBinaryExpression(source) || !ts.isPropertyAccessExpression(source.left)) return null
      const owner = prototypeOwner(source.left.expression)
      if (!owner || ['__proto__', 'constructor'].includes(source.left.name.text)) return null
      targets.set(source.left, owner)
      source = unwrapErasedExpression(source.right)
    }
    return targets
  }
  const initialTargets = installedTargets(install, method)
  if (!initialTargets) return null
  return ledger.guard(
    () => {
      const roots = new Set(initialTargets.values())
      const owners = new Set(roots)
      const aliases = new Set<ts.VariableDeclaration>()
      const installedPrototype = new Map<PrototypeOwner, ts.BinaryExpression>()
      const rebindings: { owner: PrototypeOwner; store: ts.BinaryExpression; view: ts.Expression }[] = []
      const copies = new Set<ts.CallExpression>()
      const constructorStores = new Map<ts.BinaryExpression, { owner: PrototypeOwner; view: ts.Expression }>()
      const observations = new Set<ts.Expression>()
      const publications = new Map<ts.Expression, SourceCommonJsCallableInstallation>()
      const keyWrites = new Map<ts.PropertyAccessExpression, string>()
      const installedMethods = new Set([method])
      const resolvedInstallations = new Map<ts.ExpressionStatement, ReturnType<typeof installedTargets>>([[install, initialTargets]])
      const queue: (PrototypeOwner | ts.VariableDeclaration)[] = [...roots]
      const outer = (value: ts.Expression): ts.Expression => {
        const node = outermostErasureOf(value)
        return ts.isExpression(node) ? node : value
      }
      const isTop = (node: ts.Node): boolean => !ts.findAncestor(node, ts.isFunctionLike) && node.getSourceFile() === file
      const plainStore = (node: ts.Node): node is ts.BinaryExpression =>
        ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken && isTop(node)
      const trackAlias = (value: ts.Expression): boolean => {
        const holder = value.parent
        if (
          !ts.isVariableDeclaration(holder) ||
          holder.initializer !== value ||
          !ts.isIdentifier(holder.name) ||
          !ts.isVariableDeclarationList(holder.parent) ||
          !ts.isVariableStatement(holder.parent.parent) ||
          holder.parent.parent.parent !== file ||
          isModuleExportedDeclaration(checker, holder, null)
        )
          return false
        const values = sourceBindingValuesOf(checker, flow, holder)
        if (values?.length !== 1 || values[0] !== value) return false
        if (!aliases.has(holder)) {
          aliases.add(holder)
          queue.push(holder)
        }
        return true
      }
      const trackPrototype = (owner: PrototypeOwner, store: ts.BinaryExpression): boolean => {
        const previous = installedPrototype.get(owner)
        if (roots.has(owner) || (previous && previous !== store)) return false
        installedPrototype.set(owner, store)
        if (!owners.has(owner)) {
          owners.add(owner)
          queue.push(owner)
        }
        const view = outer(store)
        if (!trackAlias(view) && !ts.isExpressionStatement(view.parent)) observations.add(view)
        return true
      }
      const belongs = (source: ts.Expression): boolean => {
        const view = unwrapErasedExpression(source)
        const owner = prototypeOwner(view)
        if (owner) return owners.has(owner)
        const alias = ts.isIdentifier(view) ? flow.targetOf(view)?.declaration : undefined
        return !!alias && ts.isVariableDeclaration(alias) && aliases.has(alias)
      }
      const passiveInstallation = (access: ts.PropertyAccessExpression): boolean => {
        const statement = ts.findAncestor(access, ts.isExpressionStatement)
        if (!statement || statement.parent !== file) return false
        const parsed = prototypeFunctionInstallOf(statement)
        if (!parsed) return false
        let targets = resolvedInstallations.get(statement)
        if (targets === undefined) {
          targets = installedTargets(statement, parsed.value)
          resolvedInstallations.set(statement, targets)
        }
        if (!targets?.has(access)) return false
        for (const [target, owner] of targets) {
          if (!owners.has(owner)) {
            roots.add(owner)
            owners.add(owner)
            queue.push(owner)
          }
          keyWrites.set(target, target.name.text)
        }
        installedMethods.add(parsed.value)
        return true
      }
      const trackView = (source: ts.Expression): void => {
        const view = outer(source)
        const observed = view.parent
        if (trackAlias(view)) return
        if (plainStore(observed) && observed.right === view) {
          const owner = prototypeOwner(observed.left)
          if (owner && trackPrototype(owner, observed)) return
        }
        if (
          ts.isPropertyAccessExpression(observed) &&
          observed.expression === view &&
          !ts.isOptionalChain(observed) &&
          plainStore(observed.parent) &&
          observed.parent.left === observed
        ) {
          const key = observed.name.text
          if (key === 'constructor') {
            const constructor = ownerOf(unwrapErasedExpression(observed.parent.right))
            if (constructor) {
              constructorStores.set(observed.parent, { owner: constructor, view })
              return
            }
          } else if (key !== '__proto__' && (passiveInstallation(observed) || isPassivePrototypeDataValue(observed.parent.right))) {
            keyWrites.set(observed, key)
            return
          }
        }
        if (
          ts.isCallExpression(observed) &&
          !ts.isOptionalChain(observed) &&
          observed.arguments.length === 2 &&
          !observed.arguments.some(ts.isSpreadElement) &&
          observed.arguments.includes(view) &&
          ts.isExpressionStatement(observed.parent) &&
          observed.parent.parent === file
        ) {
          copies.add(observed)
          return
        }
        observations.add(view)
      }
      for (const binding of queue) {
        const symbol = binding.name && checker.getSymbolAtLocation(binding.name)
        if (
          !symbol ||
          symbol.valueDeclaration !== binding ||
          !symbol.declarations?.every((declaration) => {
            if (declaration === binding) return true
            // Checked JavaScript also associates exact property-write
            // receiver tokens with the lexical binding's value symbol.
            if (!ts.isIdentifier(declaration)) return false
            const access = declaration.parent
            return (
              ts.isPropertyAccessExpression(access) &&
              access.expression === declaration &&
              (ts.isVariableDeclaration(binding) || access.name.text === 'prototype') &&
              plainStore(access.parent) &&
              access.parent.left === access
            )
          })
        )
          return null
        const uses = new Set([...flow.referencesToDeclaration(binding), ...symbol.declarations.filter(ts.isIdentifier)])
        for (const use of uses) {
          if (use === binding.name || !ts.isIdentifier(use) || isTypePositionReference(use) || use.getSourceFile() !== file) continue
          const parent = use.parent
          const mentioned =
            ts.isShorthandPropertyAssignment(parent) && parent.name === use
              ? checker.getShorthandAssignmentValueSymbol(parent)
              : checker.getSymbolAtLocation(use)
          if (mentioned !== symbol) continue
          if (ts.isVariableDeclaration(binding)) {
            trackView(use)
            continue
          }
          if (ts.isPropertyAccessExpression(parent) && parent.expression === use && prototypeOwner(parent) === binding) {
            const store = parent.parent
            if (plainStore(store) && store.left === parent) rebindings.push({ owner: binding, store, view: parent })
            else trackView(parent)
            continue
          }
          if (
            ts.isNewExpression(parent) &&
            parent.expression === use &&
            !parent.arguments?.length &&
            ts.isFunctionDeclaration(binding) &&
            binding.parameters.length === 0 &&
            binding.body?.statements.length === 0
          ) {
            const instance = outer(parent)
            const store = instance.parent
            if (plainStore(store) && store.right === instance) {
              const derived = prototypeOwner(store.left)
              if (derived && trackPrototype(derived, store)) continue
            }
          }
          if (plainStore(parent) && parent.right === use) {
            const publication = sourceCommonJsCallableInstallationOf(flow, parent)
            if (publication?.callable === binding) {
              publications.set(use, publication)
              continue
            }
            if (ts.isPropertyAccessExpression(parent.left) && parent.left.name.text === 'constructor') {
              constructorStores.set(parent, { owner: binding, view: parent.left.expression })
              continue
            }
          }
          observations.add(use)
        }
      }
      for (const { owner, store, view } of rebindings) if (installedPrototype.get(owner) !== store) observations.add(view)
      for (const [store, { owner, view }] of constructorStores) if (!owners.has(owner) || !belongs(view)) observations.add(store)
      // These methods have no publication other than the same fully
      // inventoried prototype graph. They can rely on its data layout
      // together before the first body from this graph ever runs.
      const firstEntries = [...installedMethods].sort((a, b) => a.pos - b.pos)
      const beforeFirstEntry = (requirement: IntrinsicProtocolRequirement): IntrinsicProtocolRequirement => ({
        ...requirement,
        passivePrototypeFirstEntry: firstEntries
      })
      for (const [use, publication] of publications) {
        const reads = commonJsExportPublicationReads(flow, publication, initialStorePrecedes, { atObservation: beforeFirstEntry })
        if (reads === null) observations.add(use)
        else for (const read of reads) observations.add(read)
      }
      for (const [view, key] of keyWrites) {
        const absent = sourceImplicitObjectPrototypeAbsenceOf(checker, [key], view, flow)
        if (!absent || !ledger.include([beforeFirstEntry(absent)])) return null
      }
      for (const copy of copies) {
        const [target, source] = copy.arguments
        if (!target || !source || !belongs(target) || !belongs(source)) {
          observations.add(copy)
          continue
        }
        const captured = sourceValueSessionOf(checker, flow).capturedStaticMemberAt(copy.expression)
        const callee = captured ?? unwrapErasedExpression(copy.expression)
        if (
          !ts.isPropertyAccessExpression(callee) ||
          callee.name.text !== 'assign' ||
          !isStandardGlobalValue(checker, callee.expression, 'Object') ||
          (!captured && !ledger.requireMember('Object', 'assign', callee))
        )
          observations.add(copy)
      }
      return [...observations]
    },
    (observations) => observations !== null
  )
}
