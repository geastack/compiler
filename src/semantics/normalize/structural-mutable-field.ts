import ts from '#typescript'
import type { StructuralTypeId } from '../../identity/ids.js'
import type { StructuralTypeTable } from '../model/structural-type-table.js'
import type { StructuralShape } from '../model/structural-types.js'
import type { ValueFlowIndex } from './flow/model.js'
import { sourceValueSessionOf } from './flow/source-value-session.js'
import {
  adjacentDataPropertyReplacementOf,
  dominatingBindingValueOf,
  functionLocalBindingWritesAreComplete,
  localBranchOverwriteBefore,
  mayExposeBinding,
  sequencedBindingValueOf
} from './flow/value-provenance.js'
import { isSameNamedDataInitializer, linkedNamedPropertyStoreOf, literalSourcePropertyKeyOf } from './flow/source-property-key.js'
import { exactSourceConstructionOf } from './flow/member-call-forwarding.js'
import { sourceGlobalCallableBindingIsClosed } from './flow/source-global-binding.js'
import { privateDirectArgumentsOf } from './property-key-domain.js'
import { runtimeParametersOf, statedModuleSetOf } from './flow/targets.js'
import { carriesUnsubstitutedGeneric } from './parameter-bindings.js'
import { declaredValueTypeOf } from './structural-declarations.js'
import { typedArrayInstanceInterfaceNames } from '../host-protocols.js'
import { isStandardInterfaceType } from './derived-expression-type.js'
import { dictionaryArmIndexOf } from './fresh-dictionary-storage.js'
import { outermostErasureOf, unwrapErasedExpression } from './producers/erasure.js'
import { isStrictContext } from './producers/shared.js'
import { deferredIntrinsicProtocolLedgerOf } from './deferred-intrinsic-protocols.js'

type DataDeclaration = ts.PropertyDeclaration | ts.PropertyAssignment | ts.ShorthandPropertyAssignment | ts.BinaryExpression
type Access = ts.PropertyAccessExpression | ts.ElementAccessExpression
export type OrdinaryNamedDataRead = {
  readonly type: StructuralTypeId
  readonly absent: readonly StructuralTypeId[]
  readonly receiverProjection?: StructuralTypeId
}

const keyOf = (access: Access): string | null =>
  ts.isPropertyAccessExpression(access) ? access.name.text : literalSourcePropertyKeyOf(access.argumentExpression)

const isDataDeclaration = (declaration: ts.Declaration): declaration is DataDeclaration =>
  ts.isPropertyDeclaration(declaration) ||
  ts.isPropertyAssignment(declaration) ||
  ts.isShorthandPropertyAssignment(declaration) ||
  // JavaScript function constructors declare instance fields with a write
  // on this. The checker attaches that exact assignment to the member.
  (ts.isBinaryExpression(declaration) &&
    declaration.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
    ts.isPropertyAccessExpression(declaration.left) &&
    declaration.left.expression.kind === ts.SyntaxKind.ThisKeyword)

const dataDeclarationOf = (symbol: ts.Symbol): DataDeclaration | null => {
  const declarations = symbol.declarations
  const declaration = declarations?.length === 1 ? declarations[0] : undefined
  return declaration && isDataDeclaration(declaration) ? declaration : null
}

const openType = (checker: ts.TypeChecker, type: ts.Type): boolean =>
  (type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown | ts.TypeFlags.TypeParameter)) !== 0 ||
  carriesUnsubstitutedGeneric(checker, type) ||
  (type.isUnionOrIntersection() && type.types.some((member) => openType(checker, member)))

const isCaughtStorageValue = (value: ts.Node): value is ts.Identifier =>
  ts.isIdentifier(value) &&
  value.parent &&
  ts.isVariableDeclaration(value.parent) &&
  value.parent.name === value &&
  value.parent.parent &&
  ts.isCatchClause(value.parent.parent)

const isCompatibleDictionaryLiteral = (checker: ts.TypeChecker, value: ts.Node, dictionary: ts.Type): boolean => {
  if (!ts.isObjectLiteralExpression(value)) return false
  for (const part of value.properties) {
    if (!ts.isPropertyAssignment(part) || ts.isComputedPropertyName(part.name)) return false
    if ((ts.isIdentifier(part.name) || ts.isStringLiteral(part.name)) && part.name.text === '__proto__') return false
    const type = checker.getTypeAtLocation(part.initializer)
    if (openType(checker, type)) return false
    const element = checker.isArrayType(type) && checker.getIndexTypeOfType(type, ts.IndexKind.Number)
    if (element && openType(checker, element)) return false
  }
  const actual = checker.getTypeAtLocation(value)
  return !openType(checker, actual) && checker.isTypeAssignableTo(actual, dictionary)
}

/** Actual alias writes size a native data slot; a covariant public annotation does not. */
const NO_WRITES: ReadonlyMap<string, readonly Access[]> = new Map()
const NO_VALUES: ReadonlyMap<Access, readonly ts.Expression[]> = new Map()
interface KeyedWrites {
  readonly byKey: ReadonlyMap<string, readonly Access[]>
  readonly values: ReadonlyMap<Access, readonly ts.Expression[]>
}
// Every structural copy builds its own resolver, and the alias writes it sizes
// slots from are the program's, not the copy's: indexed per copy, the same
// whole-program table was rebuilt and held once per copy.
const writesByKey = new WeakMap<ValueFlowIndex, KeyedWrites>()
// A string-indexed unknown write may reach any named member through a
// document alias. Preserve the declared unknown boundary only for slots
// explicitly read that way. A nominal optional field otherwise keeps its
// native storage, and even in the mixed case typed writes keep the class
// arm and typed reads still require a checked selection.
const unknownFieldReads = new WeakMap<ValueFlowIndex, Map<ts.PropertySignature, ts.Type>>()
const unknownFieldReadsOf = (flow: ValueFlowIndex, checker: ts.TypeChecker): Map<ts.PropertySignature, ts.Type> => {
  const cached = unknownFieldReads.get(flow)
  if (cached) return cached
  const slots = new Map<ts.PropertySignature, ts.Type>()
  unknownFieldReads.set(flow, slots)
  const hasOpenWriter = flow.allWrites.some(({ propertyAccess, value }) => {
    if (!propertyAccess || !ts.isElementAccessExpression(propertyAccess) || !value) return false
    if (!(checker.getTypeAtLocation(propertyAccess.argumentExpression).flags & ts.TypeFlags.String)) return false
    const entry = checker.getIndexTypeOfType(checker.getTypeAtLocation(propertyAccess.expression), ts.IndexKind.String)
    return !!entry && !!(entry.flags & ts.TypeFlags.Unknown) && !!(checker.getTypeAtLocation(value).flags & ts.TypeFlags.Unknown)
  })
  if (!hasOpenWriter) return slots
  for (const access of flow.propertyAccesses) {
    const binding = access.parent
    if (!ts.isVariableDeclaration(binding) || binding.initializer !== access || binding.type?.kind !== ts.SyntaxKind.UnknownKeyword)
      continue
    const key = keyOf(access)
    if (key === null) continue
    const member = checker.getPropertyOfType(checker.getTypeAtLocation(access.expression), key)?.valueDeclaration
    if (
      member &&
      ts.isPropertySignature(member) &&
      member.questionToken &&
      member.type &&
      checker.getTypeFromTypeNode(member.type).isClass()
    )
      slots.set(member, checker.getTypeFromTypeNode(binding.type))
  }
  return slots
}
const writesByKeyOf = (flow: ValueFlowIndex): KeyedWrites => {
  const known = writesByKey.get(flow)
  if (known !== undefined) return known
  const writes = new Map<string, Access[]>()
  const values = new Map<Access, ts.Expression[]>()
  for (const write of flow.allWrites) {
    const access = write.propertyAccess
    if (!access || write.value === null) continue
    const key = keyOf(access)
    if (key === null) continue
    const entries = writes.get(key) ?? []
    if (!entries.includes(access)) entries.push(access)
    writes.set(key, entries)
    const written = values.get(access) ?? []
    if (!written.includes(write.value)) written.push(write.value)
    values.set(access, written)
  }
  const indexed = { byKey: writes, values }
  writesByKey.set(flow, indexed)
  return indexed
}

export const createMutableFieldResolver = (
  checker: ts.TypeChecker,
  table: StructuralTypeTable,
  flow: ValueFlowIndex | undefined,
  typeOf: (type: ts.Type) => StructuralTypeId,
  read: (node: ts.Node) => StructuralTypeId,
  sourceProof: <T>(work: () => T | null) => T | null = (work) => work(),
  canRecoverInferredReceiver: (node: ts.PropertyAccessExpression) => boolean = () => false,
  nativeConstructorFieldsFor: (key: string) => ReadonlyMap<ts.Node, ts.Type> | undefined = () => undefined,
  nativeModuleCellOf: (receiver: ts.Expression) => ts.VariableDeclaration | null = () => null,
  parameterReceiverAt: (receiver: ts.Identifier) => ts.Type | null = () => null,
  layoutReceiverAt: (receiver: ts.Expression) => ts.Type | null = () => null,
  specializedReceiverAt: (access: ts.PropertyAccessExpression) => ts.Type | null = () => null
): {
  readonly storageTypeOf: (symbol: ts.Symbol, stated: StructuralTypeId) => StructuralTypeId | null
  readonly readTypeAt: (node: ts.Node) => StructuralTypeId | null
  readonly constructedReceiverAt: (node: ts.Expression, storage: StructuralTypeId, indexed: boolean) => StructuralTypeId | null
  readonly ordinaryNamedDataReadAt: (node: ts.PropertyAccessExpression) => OrdinaryNamedDataRead | null
  readonly ordinaryNamedDataWriteAt: (node: ts.PropertyAccessExpression) => StructuralTypeId | null
  readonly readerLayoutOf: (node: ts.ArrayLiteralExpression) => StructuralTypeId | null
  readonly constructorStorageParameterTypeAt: (parameter: ts.ParameterDeclaration) => StructuralTypeId | null
  readonly propertyWriterTypeAt: (node: ts.PropertyAccessExpression, allowSourceConstruction?: boolean) => StructuralTypeId | null
  readonly propertySnapshotTypeAt: (node: ts.PropertyAccessExpression) => StructuralTypeId | null
  readonly monomorphicConstructorReadAt: (
    node: ts.PropertyAccessExpression,
    fields: ReadonlyMap<ts.Node, ts.Type>
  ) => StructuralTypeId | null
  readonly initializedRecordValueTypeAt: (node: ts.Identifier) => StructuralTypeId | null
} => {
  const session = flow && sourceValueSessionOf(checker, flow)
  const indexed = flow === undefined ? undefined : writesByKeyOf(flow)
  const writes = indexed?.byKey ?? NO_WRITES
  const writtenValues = indexed?.values ?? NO_VALUES
  const pending = new Set<DataDeclaration>()
  const caughtSlotLayouts = new WeakMap<DataDeclaration, StructuralTypeId>()
  const unattributedLayouts = new WeakMap<DataDeclaration, { floor: StructuralTypeId; storage: StructuralTypeId }>()
  const constructedReceivers = new WeakMap<ts.Node, { storage: StructuralTypeId; receiver: StructuralTypeId; indexed: boolean }>()
  const watchedRecordOrigin = process.env['GEA_RECORD_LAYOUT_ORIGIN_DEBUG']
  const cache = new Map<DataDeclaration, Map<StructuralTypeId, StructuralTypeId | null>>()
  const receiverOriginsOf = (receiver: ts.Expression) =>
    sourceProof(() =>
      session ? (ts.isIdentifier(receiver) ? session.literalMemberReceiverOriginsOf(receiver) : session.valuesOf(receiver)) : null
    )
  const monomorphicConstructorReadAt = (
    node: ts.PropertyAccessExpression,
    fields: ReadonlyMap<ts.Node, ts.Type>
  ): StructuralTypeId | null => {
    if (!session || ts.isPropertyAccessChain(node)) return null
    return sourceProof(() => {
      const holder = session.nativeConstructorFieldHolderTypeOf(node.expression, node.name.text, fields, true)
      if (!holder || holder === 'abrupt') return null
      let native: ts.Type | undefined
      for (const arm of holder.isUnion() ? holder.types : [holder]) {
        if ((arm.flags & (ts.TypeFlags.Null | ts.TypeFlags.Undefined)) !== 0) continue
        const declaration = checker.getPropertyOfType(arm, node.name.text)?.valueDeclaration
        const type = declaration && fields.get(declaration)
        if (!type || (native && native !== type)) return null
        native = type
      }
      return native === undefined ? null : typeOf(native)
    })
  }
  const guardedConstructedReceiverReadAt = (node: ts.PropertyAccessExpression): StructuralTypeId | null => {
    if (
      !session ||
      !flow ||
      (node.getSourceFile().flags & ts.NodeFlags.JavaScriptFile) === 0 ||
      (checker.getTypeAtLocation(node).flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) === 0
    )
      return null
    // A single, unreassigned snapshot observes the same selected holder
    // as a direct chained Get. Keep the original read site for the proof.
    let member: ts.PropertyAccessExpression
    if (ts.isPropertyAccessExpression(node.parent) && node.parent.expression === node) member = node.parent
    else {
      const binding = node.parent
      if (
        !ts.isVariableDeclaration(binding) ||
        binding.initializer !== node ||
        !ts.isIdentifier(binding.name) ||
        binding.type ||
        ts.getJSDocType(binding) ||
        !ts.findAncestor(binding, ts.isFunctionLike) ||
        !functionLocalBindingWritesAreComplete(flow, binding) ||
        flow.writesToDeclaration(binding).some((write) => write.slot === 'whole' && write.site !== binding)
      )
        return null
      const refs = flow.referencesToDeclaration(binding).filter((ref) => ref !== binding.name)
      const ref = refs[0]
      if (
        refs.length !== 1 ||
        !ref ||
        !ts.isIdentifier(ref) ||
        !ts.isPropertyAccessExpression(ref.parent) ||
        ref.parent.expression !== ref ||
        ts.isPropertyAccessChain(ref.parent) ||
        dominatingBindingValueOf(flow, ref, binding) !== node
      )
        return null
      member = ref.parent
    }
    const fields = nativeConstructorFieldsFor(member.name.text)
    if (fields) {
      const holder = sourceProof(() => session.nativeConstructorFieldHolderTypeOf(node, member.name.text, fields, true))
      if (holder && holder !== 'abrupt') {
        const layout = typeOf(holder)
        if (!table.isOpen(layout)) return layout
      }
    }
    return sourceProof(() => {
      const values = session.guardedFieldReadValuesOf(node)
      if (!values?.length) return null
      const arms = new Set<StructuralTypeId>()
      let sawConstruction = false
      for (const value of values) {
        if (value.kind === ts.SyntaxKind.NullKeyword) arms.add(typeOf(checker.getNullType()))
        else if (ts.isVoidExpression(value)) arms.add(typeOf(checker.getUndefinedType()))
        else {
          if (!ts.isNewExpression(value) || (value.flags & ts.NodeFlags.Synthesized) !== 0) return null
          const callee = unwrapErasedExpression(value.expression)
          const declaration = ts.isIdentifier(callee) ? flow.targetOf(callee)?.declaration : undefined
          if (
            !declaration ||
            declaration.getSourceFile().isDeclarationFile ||
            (!ts.isClassDeclaration(declaration) && !ts.isFunctionDeclaration(declaration))
          )
            return null
          const type = checker.getTypeAtLocation(value)
          if (type.getSymbol()?.declarations?.includes(declaration) !== true) return null
          const arm = typeOf(type)
          if (table.isOpen(arm)) return null
          const layout = table.get(arm).shape
          if (layout.kind !== 'object' && (layout.kind !== 'declared' || layout.body === null)) return null
          sawConstruction = true
          arms.add(arm)
        }
      }
      if (!sawConstruction) return null
      const members = [...arms]
      return members.length === 1 ? members[0]! : table.intern({ kind: 'union', members })
    })
  }
  const inferredConstructorSeed = (declaration: DataDeclaration | undefined, stated: ts.Type): ts.Type | null => {
    if (
      !declaration ||
      !ts.isBinaryExpression(declaration) ||
      (declaration.getSourceFile().flags & ts.NodeFlags.JavaScriptFile) === 0 ||
      ts.getJSDocType(declaration) !== undefined ||
      (stated.flags & ts.TypeFlags.Any) === 0
    )
      return null
    const seed = checker.getTypeAtLocation(declaration.right)
    return openType(checker, seed) ? null : seed
  }
  const inferredLocalLiteralAssignment = (literal: ts.ObjectLiteralExpression): boolean => {
    const store = literal.parent
    if (
      !flow ||
      !ts.isBinaryExpression(store) ||
      store.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
      store.right !== literal ||
      !ts.isIdentifier(store.left)
    )
      return false
    const local = flow.targetOf(store.left)?.declaration
    if (
      !local ||
      !ts.isVariableDeclaration(local) ||
      local.type ||
      ts.getJSDocType(local) !== undefined ||
      !ts.isVariableDeclarationList(local.parent) ||
      (local.parent.flags & ts.NodeFlags.Const) !== 0
    )
      return false
    const localScope = ts.findAncestor(local, ts.isFunctionLike)
    if (localScope === undefined) {
      return (
        (local.getSourceFile().flags & ts.NodeFlags.JavaScriptFile) !== 0 &&
        ts.isVariableStatement(local.parent.parent) &&
        !local.parent.parent.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword)
      )
    }
    return ts.findAncestor(store, ts.isFunctionLike) === localScope && functionLocalBindingWritesAreComplete(flow, local)
  }
  const inferredLiteralStorageContext = (literal: ts.ObjectLiteralExpression, exactOwnMember = false): boolean => {
    const contextual = checker.getContextualType(literal)
    if (!contextual) return true
    const nullInitializerContext = (contextual.flags & ts.TypeFlags.Null) !== 0
    if (!flow || !session || (!nullInitializerContext && (contextual.flags & ts.TypeFlags.Any) === 0)) return false
    const assigned = outermostErasureOf(literal)
    const store = assigned.parent
    if (!ts.isBinaryExpression(store) || store.operatorToken.kind !== ts.SyntaxKind.EqualsToken || store.right !== assigned) return false
    if (ts.isIdentifier(store.left)) return !nullInitializerContext && inferredLocalLiteralAssignment(literal)
    if (
      !ts.isPropertyAccessExpression(store.left) ||
      ts.isPropertyAccessChain(store.left) ||
      !ts.isIdentifier(store.left.expression) ||
      !canRecoverInferredReceiver(store.left)
    )
      return false
    const target = store.left
    const binding = flow.targetOf(target.expression)?.declaration
    if (
      !binding ||
      (!ts.isParameter(binding) && !ts.isVariableDeclaration(binding)) ||
      binding.type ||
      ts.getJSDocType(binding) ||
      (ts.isParameter(binding) && ts.getJSDocParameterTags(binding).length > 0)
    )
      return false
    return (
      sourceProof(() => {
        const roots = session.valuesOf(target.expression)
        if (!roots?.length) return null
        return roots.every((root) => {
          if (!ts.isNewExpression(root) && !ts.isObjectLiteralExpression(root)) return false
          const member = checker.getPropertyOfType(checker.getTypeAtLocation(root), target.name.text)
          if (!member) return false
          const declaration = dataDeclarationOf(member)
          const inferred = ts.isNewExpression(root)
            ? !nullInitializerContext &&
              exactSourceConstructionOf(checker, flow, root) &&
              inferredConstructorSeed(declaration ?? undefined, checker.getTypeOfSymbolAtLocation(member, root)) !== null
            : declaration !== null &&
              ts.isPropertyAssignment(declaration) &&
              declaration.parent === root &&
              declaration.initializer.kind === ts.SyntaxKind.NullKeyword &&
              ts.getJSDocType(declaration) === undefined &&
              checker.getContextualType(root) === undefined
          return inferred && (exactOwnMember || session.memberValuesOf(root, target.name.text)?.includes(literal) === true)
        })
          ? true
          : null
      }) === true
    )
  }
  const inferredParameterLiteralContext = (literal: ts.ObjectLiteralExpression): boolean => {
    const contextual = checker.getContextualType(literal)
    if (!flow || !contextual || (contextual.flags & ts.TypeFlags.Any) === 0) return false
    const store = literal.parent
    if (
      !ts.isBinaryExpression(store) ||
      store.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
      store.right !== literal ||
      !ts.isIdentifier(store.left)
    )
      return false
    const parameter = flow.targetOf(store.left)?.declaration
    // The inferred argument cell is reused for this fresh allocation. Its
    // erased contextual type does not declare any of the allocation's slots.
    return (
      parameter != null &&
      ts.isParameter(parameter) &&
      ts.findAncestor(store, ts.isFunctionLike) === parameter.parent &&
      !parameter.type &&
      ts.getJSDocType(parameter) === undefined &&
      ts.getJSDocParameterTags(parameter).length === 0
    )
  }
  const borrowsLiteralOwnerSlot = (literal: ts.ObjectLiteralExpression, initializer: ts.PropertyAccessExpression): boolean => {
    if (!flow || !ts.isIdentifier(initializer.expression)) return false
    const assigned = outermostErasureOf(literal)
    const store = assigned.parent
    if (
      !ts.isBinaryExpression(store) ||
      store.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
      store.right !== assigned ||
      !ts.isPropertyAccessExpression(store.left) ||
      ts.isPropertyAccessChain(store.left) ||
      !ts.isIdentifier(store.left.expression)
    )
      return false
    const owner = flow.targetOf(store.left.expression)?.declaration
    return owner !== undefined && owner === flow.targetOf(initializer.expression)?.declaration
  }
  const closedValueType = (id: StructuralTypeId): boolean => {
    if (table.isOpen(id) || !table.reusable(id)) return false
    const shape = table.get(id).shape
    if (shape.kind === 'union') return shape.members.every(closedValueType)
    return (
      shape.kind !== 'unresolved' &&
      shape.kind !== 'type-parameter' &&
      (shape.kind !== 'primitive' || (shape.primitive !== 'any' && shape.primitive !== 'unknown'))
    )
  }
  const join = (values: readonly StructuralTypeId[]): StructuralTypeId => {
    const members = new Set<StructuralTypeId>()
    const include = (value: StructuralTypeId): void => {
      if (!table.isOpen(value) && table.get(value).shape.kind === 'union') {
        const shape = table.get(value).shape
        if (shape.kind === 'union') for (const member of shape.members) include(member)
      } else members.add(value)
    }
    values.forEach(include)
    return members.size === 1 ? [...members][0]! : table.intern({ kind: 'union', members: [...members] })
  }
  // Every object literal of the stated modules, by the plain property names it
  // assigns. One walk per module set answers what each untyped key question
  // otherwise re-walked the whole program for.
  const literalsByAssignedName = new WeakMap<
    NonNullable<ReturnType<typeof statedModuleSetOf>>,
    ReadonlyMap<string, readonly ts.ObjectLiteralExpression[]>
  >()
  const literalsAssigningName = (
    moduleSet: NonNullable<ReturnType<typeof statedModuleSetOf>>,
    key: string
  ): readonly ts.ObjectLiteralExpression[] => {
    let byName = literalsByAssignedName.get(moduleSet)
    if (!byName) {
      const index = new Map<string, ts.ObjectLiteralExpression[]>()
      const visit = (n: ts.Node): void => {
        if (
          ts.isPropertyAssignment(n) &&
          (ts.isIdentifier(n.name) || ts.isStringLiteralLike(n.name)) &&
          ts.isObjectLiteralExpression(n.parent)
        ) {
          const literals = index.get(n.name.text)
          if (literals) literals.push(n.parent)
          else index.set(n.name.text, [n.parent])
        }
        ts.forEachChild(n, visit)
      }
      for (const file of moduleSet.files) {
        if (file.isDeclarationFile) continue
        for (const stmt of moduleSet.reachable ? moduleSet.reachable.statementsOf(file) : file.statements) visit(stmt)
      }
      literalsByAssignedName.set(moduleSet, (byName = index))
    }
    return byName.get(key) ?? []
  }
  const unenteredMethodPropCache = new WeakMap<ts.FunctionExpression, boolean>()
  let unenteredMethodPropIndex: {
    readonly readsByName: ReadonlyMap<string, readonly ts.PropertyAccessExpression[]>
    readonly runtimeHostNames: ReadonlySet<string>
    readonly classMethodsByName: ReadonlyMap<string, readonly ts.MethodDeclaration[]>
  } | null = null
  const methodPropertyIsUnentered = (
    fnExpr: ts.FunctionExpression,
    moduleSet: NonNullable<ReturnType<typeof statedModuleSetOf>>
  ): boolean => {
    const cached = unenteredMethodPropCache.get(fnExpr)
    if (cached !== undefined) return cached
    const pa = fnExpr.parent
    if (
      !pa ||
      !ts.isPropertyAssignment(pa) ||
      pa.initializer !== fnExpr ||
      (!ts.isIdentifier(pa.name) && !ts.isStringLiteralLike(pa.name))
    ) {
      unenteredMethodPropCache.set(fnExpr, false)
      return false
    }
    if (unenteredMethodPropIndex === null) {
      const readsByName = new Map<string, ts.PropertyAccessExpression[]>()
      const runtimeHostNames = new Set<string>()
      const classMethodsByName = new Map<string, ts.MethodDeclaration[]>()
      const scanImpl = (node: ts.Node): void => {
        if (moduleSet.reachable?.memberIsPruned(node)) return
        if (ts.isPropertyAccessExpression(node) && !ts.isPropertyAccessChain(node)) {
          const p = node.parent
          const isWriteLhs =
            p !== undefined &&
            ts.isBinaryExpression(p) &&
            p.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
            unwrapErasedExpression(p.left) === node
          if (!isWriteLhs) {
            let list = readsByName.get(node.name.text)
            if (!list) readsByName.set(node.name.text, (list = []))
            list.push(node)
          }
        } else if (ts.isMethodDeclaration(node) && (ts.isIdentifier(node.name) || ts.isStringLiteralLike(node.name))) {
          let list = classMethodsByName.get(node.name.text)
          if (!list) classMethodsByName.set(node.name.text, (list = []))
          list.push(node)
        }
        ts.forEachChild(node, scanImpl)
      }
      const scanDecl = (node: ts.Node): void => {
        if (
          (ts.isMethodSignature(node) || ts.isPropertySignature(node) || ts.isMethodDeclaration(node) || ts.isPropertyDeclaration(node)) &&
          (ts.isIdentifier(node.name) || ts.isStringLiteralLike(node.name))
        ) {
          runtimeHostNames.add(node.name.text)
        }
        ts.forEachChild(node, scanDecl)
      }
      for (const file of moduleSet.files) {
        if (file.isDeclarationFile) {
          if (!file.fileName.includes('/node_modules/@types/')) scanDecl(file)
        } else {
          const stmts = moduleSet.reachable ? moduleSet.reachable.statementsOf(file) : file.statements
          for (const stmt of stmts) scanImpl(stmt)
        }
      }
      unenteredMethodPropIndex = { readsByName, runtimeHostNames, classMethodsByName }
    }
    const { readsByName, runtimeHostNames } = unenteredMethodPropIndex
    const isNameDead = (name: string, depth: number, visited: Set<string>): boolean => {
      if (depth > 3 || visited.has(name) || runtimeHostNames.has(name)) return false
      visited.add(name)
      const reads = readsByName.get(name) ?? []
      for (const read of reads) {
        const owner = ts.findAncestor(read, ts.isFunctionLike)
        if (!owner) return false
        if (
          ts.isMethodDeclaration(owner) &&
          (ts.isIdentifier(owner.name) || ts.isStringLiteralLike(owner.name)) &&
          isNameDead(owner.name.text, depth + 1, visited)
        )
          continue
        if (
          ts.isFunctionExpression(owner) &&
          owner.parent &&
          ts.isPropertyAssignment(owner.parent) &&
          owner.parent.initializer === owner &&
          (ts.isIdentifier(owner.parent.name) || ts.isStringLiteralLike(owner.parent.name)) &&
          isNameDead(owner.parent.name.text, depth + 1, visited)
        )
          continue
        if (
          ts.isFunctionExpression(owner) &&
          owner.parent &&
          ts.isBinaryExpression(owner.parent) &&
          owner.parent.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
          owner.parent.right === owner &&
          ts.isPropertyAccessExpression(owner.parent.left) &&
          isNameDead(owner.parent.left.name.text, depth + 1, visited)
        )
          continue
        return false
      }
      return true
    }
    const dead = isNameDead(pa.name.text, 0, new Set())
    unenteredMethodPropCache.set(fnExpr, dead)
    return dead
  }
  const methodPropertyParamAlwaysNullish = (
    fnExpr: ts.FunctionExpression,
    value: ts.Node,
    moduleSet: NonNullable<ReturnType<typeof statedModuleSetOf>>
  ): boolean => {
    if (!ts.isIdentifier(value)) return false
    const pa = fnExpr.parent
    if (!pa || !ts.isPropertyAssignment(pa) || pa.initializer !== fnExpr || (!ts.isIdentifier(pa.name) && !ts.isStringLiteralLike(pa.name)))
      return false
    const sym = checker.getSymbolAtLocation(value)
    if (!sym) return false
    const paramIndex = fnExpr.parameters.findIndex(
      (param) => ts.isIdentifier(param.name) && checker.getSymbolAtLocation(param.name) === sym
    )
    if (paramIndex < 0) return false
    // Ensure the parameter is never reassigned inside the method body.
    let reassigned = false
    const checkReassign = (node: ts.Node): void => {
      if (reassigned) return
      if (
        ts.isBinaryExpression(node) &&
        node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
        ts.isIdentifier(node.left) &&
        checker.getSymbolAtLocation(node.left) === sym
      ) {
        reassigned = true
        return
      }
      ts.forEachChild(node, checkReassign)
    }
    checkReassign(fnExpr.body)
    if (reassigned) return false
    // Ensure index is populated via methodPropertyIsUnentered.
    methodPropertyIsUnentered(fnExpr, moduleSet)
    if (unenteredMethodPropIndex === null) return false
    const { readsByName, runtimeHostNames } = unenteredMethodPropIndex
    if (runtimeHostNames.has(pa.name.text)) return false
    const reads = readsByName.get(pa.name.text) ?? []
    for (const read of reads) {
      const parent = read.parent
      if (!parent || !ts.isCallExpression(parent) || parent.expression !== read) return false
      const arg = parent.arguments[paramIndex]
      if (!arg) continue
      const inner = unwrapErasedExpression(arg)
      if (inner.kind === ts.SyntaxKind.NullKeyword || (ts.isIdentifier(inner) && inner.text === 'undefined') || ts.isVoidExpression(inner))
        continue
      return false
    }
    return true
  }
  const exactSlotAdditionsOf = (
    values: readonly ts.Node[],
    floor: ts.Type | null,
    stated: StructuralTypeId,
    trace?: (stage: string, value: ts.Node, carrier?: StructuralTypeId) => void,
    retainedCatchBindings?: ReadonlySet<ts.Identifier>
  ): Set<StructuralTypeId> | null => {
    const additions = new Set<StructuralTypeId>()
    for (const origin of values) {
      const declaration = ts.isFunctionDeclaration(origin) ? origin : null
      // The exact source result is a Function object. Require its closed
      // declaration binding before asking for the same declared value the
      // callable allocation mapper uses.
      const name = declaration?.name
      if (declaration) {
        const scope = ts.findAncestor(declaration, ts.isFunctionLike)
        if (
          !flow ||
          !name ||
          !declaration.body ||
          checker.getSymbolAtLocation(name)?.valueDeclaration !== declaration ||
          !flow.callableBodyIsIndexed(declaration) ||
          (scope !== undefined && mayExposeBinding(scope)) ||
          flow
            .writesToDeclaration(declaration)
            .some((write) => write.slot === 'whole' && write.edge !== 'return' && write.edge !== 'yield') ||
          sourceProof(() => (sourceGlobalCallableBindingIsClosed(checker, flow, declaration) ? true : null)) !== true
        )
          return null
      }
      const value = name ?? origin
      if (!ts.isExpression(value)) {
        trace?.('sealed-slot-reject:non-expression', value)
        return null
      }
      if ((value.flags & ts.NodeFlags.Synthesized) !== 0) {
        // The source solver can synthesize primitive results such as a
        // cleared stack slot or a proven logical negation. These tokens do
        // not have a checker location.
        const primitive = ts.isVoidExpression(value)
          ? checker.getUndefinedType()
          : value.kind === ts.SyntaxKind.NullKeyword
            ? checker.getNullType()
            : value.kind === ts.SyntaxKind.TrueKeyword || value.kind === ts.SyntaxKind.FalseKeyword
              ? checker.getBooleanType()
              : null
        if (primitive === null) {
          const native = session && ts.isOmittedExpression(value) ? sourceProof(() => session.authenticatedNativeValueTypeOf(value)) : null
          if (!native) {
            trace?.('sealed-slot-reject:synthetic', value)
            return null
          }
          const carrier = typeOf(native)
          if (!closedValueType(carrier)) return null
          trace?.('sealed-slot-native-payload', value, carrier)
          if (floor === null || carrier !== stated) additions.add(carrier)
          continue
        }
        const carrier = typeOf(primitive)
        if (floor === null || carrier !== stated) additions.add(carrier)
        continue
      }
      if (ts.isIdentifier(value) && retainedCatchBindings?.has(value)) {
        additions.add(typeOf(checker.getAnyType()))
        continue
      }
      const offered = declaration === null ? checker.getTypeAtLocation(value) : declaredValueTypeOf(checker, declaration)
      if (offered === null || (declaration !== null && offered.getCallSignatures().length !== 1)) return null
      const open = openType(checker, offered)
      if (floor && !open && checker.isTypeAssignableTo(offered, floor)) continue
      // The closed slot already selected the actual value. Its native source
      // layout can be more precise than the checker's view of that value.
      if (open && (offered.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) === 0) {
        trace?.(`sealed-slot-reject:checker-flags-${offered.flags}`, value)
        return null
      }
      let carrier = declaration === null ? read(value) : typeOf(offered)
      if (floor && !open && ts.isObjectLiteralExpression(value) && ts.isVariableDeclaration(value.parent) && value.parent.type) {
        const contextual = checker.getContextualType(value)
        // A direct authored initializer may already allocate as its
        // contextual type. Test that actual carrier's checker counterpart,
        // rather than adding the fresh literal as a distinct field arm.
        if (
          contextual &&
          contextual === checker.getTypeFromTypeNode(value.parent.type) &&
          !openType(checker, contextual) &&
          checker.isTypeAssignableTo(contextual, floor) &&
          closedValueType(carrier) &&
          typeOf(contextual) === carrier
        )
          continue
      }
      if (ts.isObjectLiteralExpression(value) && table.isOpen(carrier) && table.reusable(carrier)) {
        // A closed slot can refer back to a literal whose recursive layout
        // is being built. Keep its reserved identity without inspecting the
        // unfinished shape. The enclosing walk completes or abandons it,
        // and memo hits already reject abandoned dependencies.
        trace?.('sealed-slot-recursive-literal', value, carrier)
        if (floor === null || carrier !== stated) additions.add(carrier)
        continue
      }
      if (open && !closedValueType(carrier) && session && (ts.isCallExpression(value) || ts.isPropertyAccessExpression(value))) {
        // The complete slot proof can name a host factory result or Get
        // whose checker receiver was erased. Require the exact native
        // source declaration and its unchanged runtime member.
        const native = sourceProof(
          () =>
            (ts.isPropertyAccessExpression(value) ? session.nativeStringReadTypeOf(value) : null) ??
            session.authenticatedNativeValueTypeOf(value)
        )
        if (native !== null) carrier = typeOf(native)
      }
      trace?.('sealed-slot-value', value, carrier)
      if ((open || floor === null) && !closedValueType(carrier)) {
        if (trace) {
          const reason = table.isOpen(carrier)
            ? 'open-anchor'
            : table.reusable(carrier)
              ? table.get(carrier).shape.kind
              : 'abandoned-anchor'
          trace(`sealed-slot-reject:${reason}`, value, carrier)
        }
        return null
      }
      if (floor === null || carrier !== stated) additions.add(carrier)
    }
    return additions
  }
  // Every access that names a key, indexed once: the readers an uncontextual
  // array literal's slot is checked against below.
  let accessesByKey: Map<string, Access[]> | undefined
  const accessesOf = (key: string): readonly Access[] => {
    if (accessesByKey === undefined) {
      accessesByKey = new Map()
      for (const access of flow?.propertyAccesses ?? []) {
        const accessKey = keyOf(access)
        if (accessKey === null) continue
        const entries = accessesByKey.get(accessKey) ?? []
        entries.push(access)
        accessesByKey.set(accessKey, entries)
      }
    }
    return accessesByKey.get(key) ?? []
  }
  const readerLayouts = new Map<ts.ArrayLiteralExpression, StructuralTypeId | null>()
  /**
   * The array type a fresh array literal is laid out at when it fills a slot
   * of an object literal nothing gives a contextual type, and every read of
   * that slot states one wider array type the literal is assignable to.
   *
   * `Object.assign({ relaxed: true }, options, { seenObjects: [{ propertyName:
   * '(root)', obj: null }] })` handed to a parameter typed
   * `{ seenObjects: { obj: unknown; propertyName: string }[] }` is the shape.
   * The assign source has no contextual type, so the checker types the array
   * `{ propertyName: string; obj: null }[]`, while every function that reads
   * the slot reads `{ obj: unknown; ... }[]` and pushes such entries into it.
   * Two element layouts for one array have no conversion between them: an
   * array is shared storage, and a copy would drop the reader's pushes. The
   * literal is fresh, so no other name holds it at its own narrower type, and
   * the readers' type IS the array the program uses. Laid out there, the
   * literal and its slot agree with every reader.
   *
   * Every reader whose receiver reaches this literal through the source
   * session must agree on one array type; disagreeing readers, a reader at the
   * literal's own type, or a reader whose element is open at the top, keep
   * the literal's own type.
   */
  const readerLayoutOf = (node: ts.ArrayLiteralExpression): StructuralTypeId | null => {
    if (!session || node.elements.length === 0) return null
    const saved = readerLayouts.get(node)
    if (saved !== undefined && (saved === null || table.reusable(saved))) return saved
    readerLayouts.set(node, null)
    let arm: ts.Node = node
    while (arm.parent && ts.isParenthesizedExpression(arm.parent)) arm = arm.parent
    const property = arm.parent
    if (!property || !ts.isPropertyAssignment(property) || property.initializer !== arm || !ts.isObjectLiteralExpression(property.parent))
      return null
    const key = ts.isIdentifier(property.name) || ts.isStringLiteral(property.name) ? property.name.text : null
    if (key === null) return null
    const own = checker.getTypeAtLocation(node)
    if (!checker.isArrayType(own) || openType(checker, own)) return null
    const ownId = typeOf(own)
    // A generic parameter's inference (`Object.assign`'s `U`) hands the
    // literal its own type back as its context: that states nothing.
    const contextual = checker.getContextualType(node)
    if (contextual !== undefined && !openType(checker, contextual) && typeOf(contextual) !== ownId) return null
    let chosen: StructuralTypeId | null = null
    for (const access of accessesOf(key)) {
      const roots = sourceProof(() => session.valuesOf(access.expression))
      // A receiver the session cannot attribute (a parameter fed an
      // `Object.assign` result) is a reader of this slot whenever its type
      // admits the literal, exactly as `storageTypeOf` treats such a write,
      // or when the member it reads IS this property (the assign result
      // itself, whose type carries the source literal's declaration).
      const receiver = roots === null ? checker.getTypeAtLocation(access.expression) : null
      const member = receiver === null ? undefined : checker.getPropertyOfType(receiver, key)
      const reaches =
        receiver !== null
          ? !openType(checker, receiver) &&
            member !== undefined &&
            ((member.declarations ?? []).includes(property) ||
              checker.isTypeAssignableTo(checker.getTypeAtLocation(property.parent), receiver))
          : roots!.some((root) => {
              if (!ts.isObjectLiteralExpression(root) && !ts.isCallExpression(root) && !ts.isNewExpression(root)) return false
              const values = sourceProof(() => session.memberValuesOf(root, key))
              return values !== null && values.some((value) => value === node || value === arm)
            })
      if (!reaches) continue
      const readType = checker.getNonNullableType(checker.getTypeAtLocation(access))
      const [element] = checker.isArrayType(readType) ? checker.getTypeArguments(readType as ts.TypeReference) : []
      // An unattributed reader that states no closed array (`any`, an open
      // element) names no layout; only an attributed one vetoes.
      if (element === undefined || openType(checker, element)) {
        if (receiver !== null) continue
        return null
      }
      const readId = typeOf(readType)
      // A read at the literal's own narrower type would see the readers'
      // stores through a view that claims they cannot exist (`obj: null`
      // holding 7): no layout serves both, so the slot keeps refusing.
      if (readId === ownId) return null
      if (!checker.isTypeAssignableTo(own, readType)) return null
      if (chosen !== null && chosen !== readId) return null
      chosen = readId
    }
    readerLayouts.set(node, chosen)
    return chosen
  }
  const seedsFromDirectFormal = (declaration: DataDeclaration | null, owner: ts.FunctionDeclaration): boolean => {
    if (!flow || !declaration || !ts.isBinaryExpression(declaration) || ts.getJSDocType(declaration)) return false
    const input = unwrapErasedExpression(declaration.right)
    const parameter = ts.isIdentifier(input) ? flow.targetOf(input)?.declaration : undefined
    return (
      !!parameter &&
      ts.isParameter(parameter) &&
      parameter.parent === owner &&
      !parameter.type &&
      !ts.getJSDocType(parameter) &&
      ts.getJSDocParameterTags(parameter).length === 0
    )
  }
  const endsInNull = (expression: ts.Expression): boolean => {
    let source = unwrapErasedExpression(expression)
    while (ts.isBinaryExpression(source) && source.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
      source = unwrapErasedExpression(source.right)
    }
    return source.kind === ts.SyntaxKind.NullKeyword
  }
  const inferredWriterBindingOf = (value: ts.Expression): ts.ParameterDeclaration | ts.VariableDeclaration | null => {
    if (!flow || !ts.isIdentifier(value) || !isStrictContext(value, flow.buildIsStrict)) return null
    const binding = flow.targetOf(value)?.declaration
    if (
      !binding ||
      (!ts.isParameter(binding) && !ts.isVariableDeclaration(binding)) ||
      binding.type ||
      ts.getJSDocType(binding) ||
      (ts.isParameter(binding) && ts.getJSDocParameterTags(binding).length > 0) ||
      (binding.flags & ts.NodeFlags.JavaScriptFile) === 0
    )
      return null
    return binding
  }
  const evaluatedInferredWriterOf = (value: ts.Expression): ts.Expression | null => {
    const evaluated = unwrapErasedExpression(value)
    if (ts.isBinaryExpression(evaluated) && evaluated.operatorToken.kind === ts.SyntaxKind.EqualsToken) return evaluated
    const binding = inferredWriterBindingOf(value)
    return flow && ts.isIdentifier(value) && binding
      ? (sequencedBindingValueOf(flow, value, binding) ?? dominatingBindingValueOf(flow, value, binding))
      : null
  }
  // An inferred owner may be opaque even though a private writer reaches
  // the same pair of nested keys. This is a storage lower bound only. It
  // cannot establish alias identity or close the inventory of mutations.
  const nestedStoragePathMatches = (literal: ts.ObjectLiteralExpression, receiver: ts.Expression): boolean => {
    const member = literal.parent
    if (!ts.isPropertyAssignment(member) || !ts.isIdentifier(member.name) || ts.getJSDocType(member)) return false
    const store = member.parent.parent
    if (
      !ts.isBinaryExpression(store) ||
      store.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
      store.right !== member.parent ||
      !ts.isPropertyAccessExpression(store.left) ||
      !inferredWriterBindingOf(store.left.expression)
    )
      return false
    const reachingRead = (expression: ts.Expression) => unwrapErasedExpression(evaluatedInferredWriterOf(expression) ?? expression)
    const inner = reachingRead(receiver)
    if (!ts.isPropertyAccessExpression(inner) || ts.isPropertyAccessChain(inner) || inner.name.text !== member.name.text) return false
    const outer = reachingRead(inner.expression)
    return (
      ts.isPropertyAccessExpression(outer) &&
      !ts.isPropertyAccessChain(outer) &&
      outer.name.text === store.left.name.text &&
      !!inferredWriterBindingOf(outer.expression)
    )
  }
  // Follow paired arguments through a private writer. A receiver parameter
  // may stay erased while the caller reads other fields of the same owner
  // and supplies a concrete allocation for the value being installed.
  const pairedWriterValues = (access: ts.PropertyAccessExpression, keys: Set<string>): ts.ObjectLiteralExpression[] => {
    if (!flow || !ts.isIdentifier(access.expression)) return []
    const store = access.parent
    if (
      !ts.isBinaryExpression(store) ||
      store.left !== access ||
      store.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
      !ts.isIdentifier(store.right)
    )
      return []
    const owner = inferredWriterBindingOf(access.expression)
    const payload = inferredWriterBindingOf(store.right)
    if (!owner || !payload || !ts.isParameter(owner) || !ts.isParameter(payload) || owner.parent !== payload.parent || owner === payload)
      return []
    const index = owner.parent.parameters.indexOf(payload)
    const result: ts.ObjectLiteralExpression[] = []
    for (const arg of privateDirectArgumentsOf(checker, flow, owner, access.expression) ?? []) {
      if (!ts.isIdentifier(arg) || !ts.isCallExpression(arg.parent)) continue
      const binding = inferredWriterBindingOf(arg)
      const value = arg.parent.arguments[index]
      if (!binding || !value) continue
      const allocation = evaluatedInferredWriterOf(value) ?? value
      if (!ts.isObjectLiteralExpression(allocation)) continue
      const reads = new Set<string>()
      for (const ref of flow.referencesToDeclaration(binding)) {
        const use = ref.parent
        if (ts.isPropertyAccessExpression(use) && use.expression === ref && use.name.text !== access.name.text) reads.add(use.name.text)
      }
      if (reads.size && [...reads].every((name) => keys.has(name))) result.push(allocation)
    }
    return result
  }
  // Recognize a splice into the ring initialized by tail = item.link = item.
  // The saved successor in the other arm is a relay of that same link.
  const circularLinkRelay = (value: ts.Expression, self: ts.Expression): boolean => {
    if (!flow || !ts.isIdentifier(value) || !ts.isIdentifier(self)) return false
    const store = value.parent
    const seed = self.parent
    if (!ts.isBinaryExpression(store) || !ts.isBinaryExpression(seed) || !ts.isPropertyAccessExpression(seed.left)) return false
    const field = seed.left.name.text
    const same = (left: ts.Expression, right: ts.Identifier) =>
      ts.isIdentifier(left) && !!flow.targetOf(right) && flow.targetOf(left)?.declaration === flow.targetOf(right)?.declaration
    if (!ts.isPropertyAccessExpression(store.left) || !same(store.left.expression, self)) return false
    const init = outermostErasureOf(seed).parent
    if (!ts.isBinaryExpression(init) || !ts.isPropertyAccessExpression(init.left) || !ts.isIdentifier(init.left.expression)) return false
    const choice = outermostErasureOf(init).parent
    if (!ts.isConditionalExpression(choice) || unwrapErasedExpression(choice.whenTrue) !== init) return false
    const steps: ts.Expression[] = []
    const flatten = (node: ts.Expression): void => {
      const expression = unwrapErasedExpression(node)
      if (ts.isBinaryExpression(expression) && expression.operatorToken.kind === ts.SyntaxKind.CommaToken) {
        flatten(expression.left)
        flatten(expression.right)
      } else steps.push(expression)
    }
    flatten(choice.whenFalse)
    if (steps.length !== 4 || steps[2] !== store) return false
    const [save, link, , publish] = steps
    if (!save || !link || !publish || !ts.isBinaryExpression(save) || !ts.isBinaryExpression(link) || !ts.isBinaryExpression(publish))
      return false
    if (![init, save, link, store, publish].every((step) => step.operatorToken.kind === ts.SyntaxKind.EqualsToken)) return false
    if (!same(save.left, value) || !ts.isPropertyAccessExpression(save.right) || !ts.isIdentifier(save.right.expression)) return false
    const previous = evaluatedInferredWriterOf(save.right.expression)
    return (
      !!previous &&
      ts.isPropertyAccessExpression(previous) &&
      previous.name.text === init.left.name.text &&
      same(previous.expression, init.left.expression) &&
      save.right.name.text === field &&
      ts.isPropertyAccessExpression(link.left) &&
      link.left.name.text === field &&
      same(link.left.expression, save.right.expression) &&
      same(link.right, self) &&
      ts.isPropertyAccessExpression(publish.left) &&
      publish.left.name.text === init.left.name.text &&
      same(publish.left.expression, init.left.expression) &&
      same(publish.right, self)
    )
  }
  const inferredCallResultsOf = (expression: ts.Expression): readonly ts.Node[] | null => {
    const call = unwrapErasedExpression(expression)
    if (!session || !ts.isCallExpression(call) || ts.isCallChain(call)) return null
    const signature = checker.getResolvedSignature(call)?.getDeclaration()
    if (!signature || signature.type || ts.getJSDocReturnType(signature) || ts.getJSDocType(signature)) return null
    const results = session.valuesOf(call)
    return results?.length ? results : null
  }
  const assertedFreshDestinations = new WeakMap<
    ts.ObjectLiteralExpression,
    { readonly field: ts.PropertyDeclaration; readonly placeholders: ReadonlySet<ts.PropertyAssignment> } | null
  >()
  const assertedFreshDestinationOf = (literal: ts.ObjectLiteralExpression) => {
    const known = assertedFreshDestinations.get(literal)
    if (known !== undefined) return known
    const resolve = () => {
      if (!flow || (literal.flags & ts.NodeFlags.JavaScriptFile) !== 0) return null
      const asserted = outermostErasureOf(literal)
      if (!ts.isAsExpression(asserted) && !ts.isTypeAssertionExpression(asserted)) return null
      const store = asserted.parent
      const owner = ts.findAncestor(store, ts.isFunctionLike)
      if (
        !owner ||
        !ts.isConstructorDeclaration(owner) ||
        !ts.isClassDeclaration(owner.parent) ||
        owner.parent.heritageClauses?.length ||
        ts.getDecorators(owner.parent)?.length ||
        !ts.isBinaryExpression(store) ||
        store.right !== asserted ||
        store.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
        !ts.isExpressionStatement(store.parent) ||
        store.parent.parent !== owner.body ||
        !ts.isPropertyAccessExpression(store.left) ||
        ts.isPropertyAccessChain(store.left) ||
        store.left.expression.kind !== ts.SyntaxKind.ThisKeyword ||
        flow.receiverOwnerOf(store.left.expression) !== owner
      )
        return null
      const symbol = checker.getSymbolAtLocation(store.left.name)
      const field = symbol && dataDeclarationOf(symbol)
      if (
        !field ||
        !ts.isPropertyDeclaration(field) ||
        field.parent !== owner.parent ||
        !field.type ||
        field.initializer ||
        ts.getDecorators(field)?.length ||
        (ts.getCombinedModifierFlags(field) & ts.ModifierFlags.Readonly) === 0
      )
        return null
      const target = checker.getTypeAtLocation(asserted)
      const fieldType = checker.getTypeAtLocation(field)
      const alias = target.aliasSymbol?.declarations
      if (
        (fieldType !== target && (!fieldType.isUnion() || !fieldType.types.includes(target))) ||
        alias?.length !== 1 ||
        !ts.isTypeAliasDeclaration(alias[0]!) ||
        !ts.isTypeLiteralNode(alias[0].type) ||
        alias[0].type.members.length !== literal.properties.length
      )
        return null
      const names = new Set<string>()
      const placeholders = new Set<ts.PropertyAssignment>()
      for (const property of literal.properties) {
        if (
          !ts.isPropertyAssignment(property) ||
          !ts.isIdentifier(property.name) ||
          property.name.text === '__proto__' ||
          names.has(property.name.text) ||
          property.initializer.kind !== ts.SyntaxKind.NullKeyword
        )
          return null
        names.add(property.name.text)
        const member = target.getProperty(property.name.text)
        const signature = member?.declarations?.[0]
        if (!member || member.declarations?.length !== 1 || !signature || !ts.isPropertySignature(signature) || signature.questionToken)
          return null
        const type = checker.getTypeOfSymbol(member)
        if (type === target) placeholders.add(property)
        else if ((type.flags & ts.TypeFlags.Null) === 0) return null
      }
      if (fieldType !== target) {
        const layout = typeOf(target)
        if (!table.reusable(layout) || table.isOpen(layout) || !fieldType.isUnion()) return null
        // A declared alias-family union can still have just one physical
        // layout in this generic copy. Preserve genuinely distinct arms.
        if (fieldType.types.some((arm) => typeOf(arm) !== layout)) return null
      }
      return placeholders.size > 0 ? { field, placeholders } : null
    }
    const destination = resolve()
    assertedFreshDestinations.set(literal, destination)
    return destination
  }
  // Object-literal methods are own, writable data slots. A holder explicitly
  // typed any has no checker symbol for a later Set. Use the existing keyed
  // write inventory and the receiver's declaration identity to size this
  // allocation for clearing writes, retaining both key presence and the
  // original callable ABI. A method on a class prototype is not such a slot.
  const methodStorage = (method: ts.MethodDeclaration, key: string, stated: StructuralTypeId): StructuralTypeId | null => {
    if (!flow || !ts.isObjectLiteralExpression(method.parent)) return null
    const literal = outermostErasureOf(method.parent)
    const binding = literal.parent
    if (!ts.isVariableDeclaration(binding) || binding.initializer !== literal || binding.type?.kind !== ts.SyntaxKind.AnyKeyword)
      return null
    const candidates = writes.get(key)
    if (!candidates || table.isOpen(stated) || table.get(stated).shape.kind !== 'signature') return null
    const members = [stated]
    for (const access of candidates) {
      const holder = unwrapErasedExpression(access.expression)
      if (!ts.isIdentifier(holder) || flow.targetOf(holder)?.declaration !== binding) continue
      for (const written of writtenValues.get(access) ?? []) {
        const value = unwrapErasedExpression(written)
        if (value.kind === ts.SyntaxKind.NullKeyword) members.push(typeOf(checker.getNullType()))
        else if (ts.isVoidExpression(value)) members.push(typeOf(checker.getUndefinedType()))
        else if (ts.isIdentifier(value) && value.text === 'undefined') {
          const symbol = checker.getSymbolAtLocation(value)
          if (symbol && checker.isUndefinedSymbol(symbol)) members.push(typeOf(checker.getUndefinedType()))
        }
      }
    }
    return members.length > 1 ? join(members) : null
  }
  const storageTypeOf = (symbol: ts.Symbol, stated: StructuralTypeId): StructuralTypeId | null => {
    const method = symbol.valueDeclaration
    if (flow && method && ts.isPropertySignature(method)) {
      const observed = unknownFieldReadsOf(flow, checker).get(method)
      if (observed) return table.intern({ kind: 'union', members: [stated, typeOf(observed)] })
    }
    if (method && ts.isMethodDeclaration(method)) return methodStorage(method, symbol.getName(), stated)
    const declaration = dataDeclarationOf(symbol)
    if (watchedRecordOrigin && declaration) {
      const file = declaration.getSourceFile()
      const line = file.getLineAndCharacterOfPosition(declaration.getStart(file)).line + 1
      if (`${file.fileName}:${line}`.endsWith(watchedRecordOrigin)) {
        const known = cache.get(declaration)?.get(stated)
        process.stderr.write(
          `[RECORD-SLOT] ${symbol.getName()} ${stated} pending=${pending.has(declaration)} cached=${known}\n` +
            `${new Error().stack ?? ''}\n`
        )
      }
    }
    if (!session || !declaration || pending.has(declaration)) return null
    if (ts.isPropertyAssignment(declaration)) {
      // The unaliased literal starts with null placeholders. The existing
      // allocation-time record adoption installs its links in the asserted
      // recipient's native layout. Later writes do not resize the temporary.
      if (assertedFreshDestinationOf(declaration.parent)?.placeholders.has(declaration)) return null
      let initializer = declaration.initializer
      while (ts.isParenthesizedExpression(initializer)) initializer = initializer.expression
      const readers = ts.isArrayLiteralExpression(initializer) ? readerLayoutOf(initializer) : null
      if (readers !== null && typeOf(checker.getTypeAtLocation(initializer)) === stated) return readers
    }
    const known = cache.get(declaration)?.get(stated)
    if (known !== undefined && (known === null || table.reusable(known))) return known
    const key = symbol.getName()
    const trace = process.env.GEA_FIELD_STORAGE_DEBUG?.split('|').includes(key)
      ? (stage: string, value: ts.Node, carrier?: StructuralTypeId) => {
          const fieldFile = declaration.getSourceFile()
          const fieldLine = fieldFile.getLineAndCharacterOfPosition(declaration.getStart(fieldFile)).line + 1
          const anchor = value.parent ? value : declaration
          const file = anchor.getSourceFile()
          const line = file.getLineAndCharacterOfPosition(anchor.getStart(file)).line + 1
          const snippet = value.parent ? value.getText(file).slice(0, 100) : '(synthetic)'
          process.stderr.write(
            `[FIELD-STORAGE] ${key} ${stage} field=${fieldFile.fileName}:${fieldLine} ${file.fileName}:${line} ${ts.SyntaxKind[value.kind]} ${snippet} ${carrier ?? ''}\n`
          )
        }
      : undefined
    const candidates = writes.get(key) ?? []
    trace?.(`inventory:${candidates.length}`, declaration, stated)
    const seedTarget =
      ts.isObjectLiteralExpression(declaration.parent) &&
      (declaration.getSourceFile().flags & ts.NodeFlags.JavaScriptFile) !== 0 &&
      !ts.getJSDocType(declaration)
        ? ts.isShorthandPropertyAssignment(declaration) && !declaration.objectAssignmentInitializer
          ? checker.getShorthandAssignmentValueSymbol(declaration)?.valueDeclaration
          : ts.isPropertyAssignment(declaration) && ts.isIdentifier(declaration.initializer)
            ? flow?.targetOf(declaration.initializer)?.declaration
            : undefined
        : undefined
    const inferredInitializer =
      seedTarget &&
      ts.isParameter(seedTarget) &&
      !seedTarget.type &&
      !ts.getJSDocType(seedTarget) &&
      ts.getJSDocParameterTags(seedTarget).length === 0
    if (candidates.length === 0 && !inferredInitializer) return null
    pending.add(declaration)
    try {
      const extra = new Set<StructuralTypeId>()
      const publish = (additions: ReadonlySet<StructuralTypeId>, retainStated = true): StructuralTypeId | null => {
        if (unattributedLayouts.get(declaration)?.floor === stated) unattributedLayouts.delete(declaration)
        const result = additions.size === 0 ? null : join(retainStated ? [stated, ...additions] : [...additions])
        trace?.(`publish floor=${stated} additions=${[...additions].join(',')}`, declaration, result ?? undefined)
        let answers = cache.get(declaration)
        if (!answers) cache.set(declaration, (answers = new Map()))
        answers.set(stated, result)
        return result
      }
      if (
        flow &&
        ts.isBinaryExpression(declaration) &&
        ts.isPropertyAccessExpression(declaration.left) &&
        (declaration.getSourceFile().flags & ts.NodeFlags.JavaScriptFile) !== 0 &&
        !ts.getJSDocType(declaration) &&
        (checker.getTypeOfSymbol(symbol).flags & (ts.TypeFlags.Any | ts.TypeFlags.Null)) !== 0
      ) {
        const owner = flow.receiverOwnerOf(declaration.left.expression)
        if (owner && ts.isFunctionDeclaration(owner) && owner.name) {
          const constructions: ts.NewExpression[] = []
          let closed = true
          for (const reference of flow.referencesToDeclaration(owner)) {
            if (reference === owner.name) continue
            const construction = reference.parent
            if (
              !ts.isNewExpression(construction) ||
              construction.expression !== reference ||
              !exactSourceConstructionOf(checker, flow, construction)
            ) {
              closed = false
              break
            }
            const member = checker.getPropertyOfType(checker.getTypeAtLocation(construction), key)
            if (!member || dataDeclarationOf(member) !== declaration) {
              closed = false
              break
            }
            constructions.push(construction)
          }
          const receiver = closed && constructions[0] ? checker.getTypeAtLocation(constructions[0]) : null
          // Null-initialized siblings participate only when a direct writer
          // relays a seed slot of this same constructor. The complete storage
          // query still checks every write and exact receiver independently.
          const copiesSeed =
            receiver !== null &&
            endsInNull(declaration.right) &&
            candidates.some((access) =>
              (writtenValues.get(access) ?? []).some((write) => {
                const source = unwrapErasedExpression(write)
                if (!ts.isPropertyAccessExpression(source) || source.name.text === key) return false
                const origin = checker.getPropertyOfType(receiver, source.name.text)
                return origin !== undefined && seedsFromDirectFormal(dataDeclarationOf(origin), owner)
              })
            )
          if (receiver !== null && (seedsFromDirectFormal(declaration, owner) || copiesSeed)) {
            const values = sourceProof(() => {
              const stored = new Set<ts.Node>()
              for (const construction of constructions) {
                const exact = session.constructorStorageWithCaughtValuesOf(construction, key)
                if (exact === null) return null
                for (const value of exact) stored.add(value)
              }
              return [...stored]
            })
            if (values?.length) {
              const caught = new Set(values.filter(isCaughtStorageValue))
              // Apply the alternative only to a concrete catch/native mixed slot.
              // Ordinary inferred and explicitly typed fields keep their existing sizing rules.
              if (caught.size > 0 && values.some(ts.isObjectLiteralExpression)) {
                const additions = exactSlotAdditionsOf(values, null, stated, trace, caught)
                if (additions !== null) {
                  const layout = publish(additions, false)
                  if (layout !== null) caughtSlotLayouts.set(declaration, layout)
                  return layout
                }
              }
            }
          }
        }
      }
      const inferredNullConstructorSlot =
        ts.isBinaryExpression(declaration) &&
        ts.isPropertyAccessExpression(declaration.left) &&
        declaration.left.expression.kind === ts.SyntaxKind.ThisKeyword &&
        (declaration.getSourceFile().flags & ts.NodeFlags.JavaScriptFile) !== 0 &&
        ts.getJSDocType(declaration) === undefined &&
        (checker.getTypeOfSymbol(symbol).flags & (ts.TypeFlags.Any | ts.TypeFlags.Null)) !== 0 &&
        endsInNull(declaration.right)
      const constructorStores = new Map<ts.NewExpression, Set<ts.Expression>>()
      const freshConstructorWrites = new Map<ts.NewExpression, Set<ts.Expression>>()
      const roots = new Map<ts.Expression, ts.Type>()
      // An object literal's own slot is sized from its own initializer, so a
      // write the session cannot attribute (its receiver is a parameter fed
      // from callers the session does not enumerate) must still reach every
      // literal that receiver's type admits: JavaScript stores the value in
      // that literal's slot when the literal is what arrives. A receiver typed
      // `any` or `unknown` admits everything and states nothing; its stores
      // take the dynamic protocol instead.
      const literal = ts.isObjectLiteralExpression(declaration.parent) ? declaration.parent : null
      const literalMember = literal === null ? undefined : checker.getPropertyOfType(checker.getTypeAtLocation(literal), key)
      const literalFloor =
        literal === null || literalMember === undefined || dataDeclarationOf(literalMember) !== declaration
          ? null
          : checker.getTypeOfSymbolAtLocation(literalMember, literal)
      const unattributed =
        literal !== null && literalFloor !== null && !openType(checker, literalFloor) && typeOf(literalFloor) === stated ? literal : null
      const linkedWriterValues = new Set<ts.ObjectLiteralExpression>()
      const linkedWriterOperands = new Set<ts.Expression>()
      if (
        unattributed !== null &&
        (unattributed.flags & ts.NodeFlags.JavaScriptFile) !== 0 &&
        ts.isPropertyAssignment(declaration) &&
        declaration.initializer.kind === ts.SyntaxKind.NullKeyword &&
        ts.getJSDocType(declaration) === undefined
      ) {
        for (const access of candidates) {
          if (!ts.isPropertyAccessExpression(access) || !canRecoverInferredReceiver(access)) continue
          const store = access.parent
          if (
            ts.isBinaryExpression(store) &&
            store.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
            store.left === access &&
            ts.isIdentifier(store.right) &&
            ts.isIdentifier(access.expression) &&
            evaluatedInferredWriterOf(access.expression) === unattributed &&
            evaluatedInferredWriterOf(store.right) === unattributed
          ) {
            linkedWriterOperands.add(store.right)
            linkedWriterValues.add(unattributed)
          }
          const proof = session.inferredLinkedLiteralStoreOf(access)
          if (!proof?.roots.includes(unattributed) || !ts.isBinaryExpression(access.parent)) continue
          for (const value of proof.values) linkedWriterValues.add(value)
          linkedWriterOperands.add(access.parent.right)
        }
      }
      const inferredUnannotatedLiteralContext =
        unattributed !== null &&
        (unattributed.getSourceFile().flags & ts.NodeFlags.JavaScriptFile) !== 0 &&
        ts.isPropertyAssignment(declaration) &&
        ts.getJSDocType(declaration) === undefined &&
        (checker.getContextualType(unattributed) === undefined ||
          inferredParameterLiteralContext(unattributed) ||
          // A rebound inferred local never declares the record's field
          // layout. Known writes still size the original literal after it
          // was published; exact receiver attribution is checked below.
          (((checker.getContextualType(unattributed)?.flags ?? 0) & ts.TypeFlags.Any) !== 0 &&
            inferredLocalLiteralAssignment(unattributed)) ||
          linkedWriterValues.size !== 0 ||
          inferredLiteralStorageContext(unattributed))
      const inferredNullLiteral =
        inferredUnannotatedLiteralContext &&
        (declaration.initializer.kind === ts.SyntaxKind.NullKeyword ||
          candidates.some((access) =>
            (writtenValues.get(access) ?? []).some((value) => unwrapErasedExpression(value).kind === ts.SyntaxKind.NullKeyword)
          ))
          ? unattributed
          : null
      const inferredPropertyInitializer =
        literal !== null &&
        (literal.getSourceFile().flags & ts.NodeFlags.JavaScriptFile) !== 0 &&
        ts.isPropertyAssignment(declaration) &&
        ts.getJSDocType(declaration) === undefined &&
        ts.isPropertyAccessExpression(declaration.initializer) &&
        !ts.isPropertyAccessChain(declaration.initializer) &&
        (declaration.initializer.name.text === key || borrowsLiteralOwnerSlot(literal, declaration.initializer)) &&
        canRecoverInferredReceiver(declaration.initializer)
      const literalStorageValuesOf = (root: ts.ObjectLiteralExpression, provenStorage?: readonly ts.Node[]) =>
        sourceProof(() => {
          const original = provenStorage ?? session.memberStorageValuesOf(root, key)
          if (original === null) return null
          const stored = new Set([...original, ...linkedWriterValues])
          // A guarded owner read can address this exact allocation even
          // when its shared source walk could not carry the writer. Replay
          // only candidate stores naming this physical slot.
          for (const access of candidates) {
            if (!ts.isPropertyAccessExpression(access)) continue
            const store = session.guardedLiteralStoreOf(access)
            if (store === 'open') return null
            if (store?.owners.includes(root)) for (const input of store.values) stored.add(input)
          }
          return [...stored]
        })
      const ownedWrites = new Set<ts.Expression>()
      let unsupportedOwnedWrite = false
      let projectedWriter = false
      // Start from the allocation and ask for the values of this one slot.
      // Resolving every same-named access first duplicates the closure walk
      // and can start with an unrelated receiver from a different allocation.
      if (unattributed !== null && candidates.length > 0) {
        const values = literalStorageValuesOf(unattributed)
        trace?.(`exact literal inventory=${values?.length ?? 'open'} named writers=${candidates.length}`, declaration, stated)
        if (values?.length) {
          const additions = exactSlotAdditionsOf(values, literalFloor!, stated, trace)
          if (additions !== null) return publish(additions)
        }
      }
      const erasedInitializerCandidate =
        literal &&
        literalFloor &&
        (literalFloor.flags & ts.TypeFlags.Any) !== 0 &&
        (inferredInitializer || inferredPropertyInitializer) &&
        (candidates.length > 0 || accessesOf(key).some(ts.isPropertyAccessExpression))
      const ordinaryInitializerContext = erasedInitializerCandidate && inferredLiteralStorageContext(literal)
      const exactInitializerStorage =
        literal !== null && erasedInitializerCandidate && !ordinaryInitializerContext && inferredPropertyInitializer
          ? sourceProof(() => session.memberStorageWithExactInitializerOf(literal, key))
          : null
      // The exact initializer replay is scoped to this literal's original
      // member and retains every writer. Do not require the imprecise
      // receiver-wide member census to cite the allocation a second time.
      // The owner must still prove that its storage is inferred.
      const erasedInitializerContext =
        ordinaryInitializerContext || (literal !== null && !!exactInitializerStorage && inferredLiteralStorageContext(literal, true))
      if (trace && literal !== null)
        trace(
          `initializer candidate=${Boolean(erasedInitializerCandidate)} context=${Boolean(erasedInitializerContext)} named=${candidates.length} erased=${Boolean(literalFloor && literalFloor.flags & ts.TypeFlags.Any)}`,
          declaration,
          stated
        )
      if (erasedInitializerContext && literal) {
        // An inferred formal or a same-key initializer read does not declare
        // Dynamic storage. Recover the actual slot only when its complete
        // inventory, including initialization, closes.
        const values = literalStorageValuesOf(literal, exactInitializerStorage ?? undefined)
        trace?.(`initializer inventory=${values?.length ?? 'open'}`, declaration)
        if (values?.length) {
          const additions = exactSlotAdditionsOf(values, null, stated, trace)
          if (additions?.size) return publish(additions, false)
        }
        if (candidates.length && closedValueType(stated) && table.get(stated).shape.kind === 'signature') {
          // A specialized initializer already gives this inferred callable
          // its storage floor. The original JS field can still be Any, so
          // the checker-floor matching path below cannot nominate the same
          // allocation. A closed census of its later Sets independently
          // supplies the physical slot's remaining arms.
          const writes = sourceProof(() => session.literalMemberWritesOf(literal, key))
          if (writes?.length) {
            const additions = exactSlotAdditionsOf(writes, null, stated, trace)
            if (additions?.size) return publish(additions)
          }
        }
      }
      if (candidates.length === 0) return null
      for (const access of candidates) {
        // A repeated cursor append installs this literal as the next
        // receiver. Its own null slot must accommodate another allocation
        // from the same site, even when other cursor origins remain open.
        if (
          flow &&
          unattributed &&
          ts.isPropertyAssignment(declaration) &&
          declaration.initializer.kind === ts.SyntaxKind.NullKeyword &&
          !ts.getJSDocType(declaration) &&
          ts.isPropertyAccessExpression(access) &&
          ts.isBinaryExpression(access.parent) &&
          ts.isIdentifier(access.parent.right)
        ) {
          const cursor = linkedNamedPropertyStoreOf(access)
          const binding = cursor && flow.targetOf(cursor)?.declaration
          const local = flow.targetOf(access.parent.right)?.declaration
          if (
            binding &&
            ts.isVariableDeclaration(binding) &&
            !ts.findAncestor(binding, ts.isFunctionLike) &&
            binding === flow.targetOf(access.expression)?.declaration &&
            local &&
            ts.isVariableDeclaration(local) &&
            !local.type &&
            !ts.getJSDocType(local) &&
            (local.initializer === unattributed ||
              (ts.isBinaryExpression(unattributed.parent) &&
                unattributed.parent.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
                unattributed.parent.right === unattributed &&
                flow.targetOf(unattributed.parent.left)?.declaration === local)) &&
            evaluatedInferredWriterOf(access.parent.right) === unattributed
          ) {
            const link = typeOf(checker.getTypeAtLocation(unattributed))
            trace?.('cursor link', access, link)
            extra.add(link)
          }
        }
        // A private loop cursor can name the original own slot at this
        // link even when querying its value opens the entire list lifetime.
        // This replaces receiver attribution only. The original slot's
        // writer inventory below still has to account for every payload.
        const linkedRoot =
          ts.isPropertyAccessExpression(access) &&
          (linkedNamedPropertyStoreOf(access) !== null ||
            (ts.isBinaryExpression(access.parent) && linkedWriterOperands.has(access.parent.right)))
            ? sourceProof(() => session.initialLiteralDataStoreRootsOf(access))
            : null
        const freshConstructedRoot =
          inferredNullConstructorSlot && ts.isPropertyAccessExpression(access) && access.expression.kind !== ts.SyntaxKind.ThisKeyword
            ? sourceProof(() => session.freshConstructedDataStoreRootOf(access))
            : null
        const origins = linkedRoot ?? (freshConstructedRoot ? [freshConstructedRoot] : receiverOriginsOf(access.expression))
        trace?.(`receiver inventory=${origins?.length ?? 'open'}`, access)
        if (origins === null) {
          if (unattributed === null) {
            if (inferredNullConstructorSlot) {
              const rawReceiver = checker.getTypeAtLocation(access.expression)
              const inferredReceiver = openType(checker, rawReceiver) ? layoutReceiverAt(access.expression) : null
              const receiver = checker.getNonNullableType(inferredReceiver ?? rawReceiver)
              if (openType(checker, receiver)) {
                const values = writtenValues.get(access) ?? []
                const hasNonNullWrite = values.some((v) => unwrapErasedExpression(v).kind !== ts.SyntaxKind.NullKeyword)
                if (hasNonNullWrite) {
                  const anyCarrier = table.intern({ kind: 'primitive', primitive: 'any' })
                  trace?.('constructor-null-slot-open-receiver-widen', access, anyCarrier)
                  return anyCarrier
                }
              }
            }
            continue
          }
          const rawReceiver = checker.getTypeAtLocation(access.expression)
          const inferredReceiver = openType(checker, rawReceiver) ? layoutReceiverAt(access.expression) : null
          const receiver = checker.getNonNullableType(inferredReceiver ?? rawReceiver)
          let declaredOpen = false
          if (openType(checker, receiver) || !checker.isTypeAssignableTo(checker.getTypeAtLocation(unattributed), receiver)) {
            if ((receiver.flags & (ts.TypeFlags.Never | ts.TypeFlags.Any | ts.TypeFlags.Unknown)) === 0) {
              trace?.(`compatible-receiver-skip:non-open flags=${receiver.flags}`, access.expression)
              continue
            }
            const structuralReceiverId = read(access.expression)
            const unattributedId = typeOf(checker.getTypeAtLocation(unattributed))
            const rawShape = table.isOpen(structuralReceiverId) ? null : table.get(structuralReceiverId).shape
            const armIds = rawShape?.kind === 'union' ? rawShape.members : [structuralReceiverId]
            const expectedKeys = new Set(checker.getPropertiesOfType(checker.getTypeAtLocation(unattributed)).map((prop) => prop.getName()))
            if (
              (inferredNullLiteral ||
                (ts.isPropertyAssignment(declaration) &&
                  declaration.initializer.kind === ts.SyntaxKind.NullKeyword &&
                  !ts.getJSDocType(declaration) &&
                  ts.isBinaryExpression(unattributed.parent) &&
                  unattributed.parent.right === unattributed &&
                  unattributed.parent.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
                  ts.isPropertyAccessExpression(unattributed.parent.left) &&
                  !!inferredWriterBindingOf(unattributed.parent.left.expression) &&
                  !ts.getJSDocType(unattributed.parent) &&
                  (openType(checker, checker.getTypeAtLocation(unattributed.parent.left.expression)) ||
                    (checker.getTypeAtLocation(unattributed.parent.left).flags & ts.TypeFlags.Null) !== 0))) &&
              ts.isPropertyAccessExpression(access) &&
              rawShape?.kind === 'primitive' &&
              rawShape.primitive === 'any'
            ) {
              for (const allocation of pairedWriterValues(access, expectedKeys)) {
                const carrier = typeOf(checker.getTypeAtLocation(allocation))
                trace?.('paired writer', allocation, carrier)
                extra.add(carrier)
              }
            }
            const matches =
              armIds.some((armId) => {
                if (armId === unattributedId) return true
                if (table.isOpen(armId)) return false
                let arm = table.get(armId).shape
                if (arm.kind === 'object-anchor') {
                  if (arm.body === unattributedId) return true
                  if (table.isOpen(arm.body)) return false
                  arm = table.get(arm.body).shape
                }
                return (
                  arm.kind === 'object' &&
                  arm.members.length === expectedKeys.size &&
                  arm.members.every((member) => member.key.kind === 'string' && expectedKeys.has(member.key.value))
                )
              }) ||
              (() => {
                if (rawShape?.kind === 'primitive' && rawShape.primitive === 'any') {
                  const moduleSet = flow ? statedModuleSetOf(flow) : null
                  if (moduleSet !== null && expectedKeys.size > 0) {
                    const uniqueOwnerShape = literalsAssigningName(moduleSet, key).every((literal) => {
                      const props = literal.properties
                      return (
                        props.length === expectedKeys.size &&
                        props.every(
                          (p) =>
                            ts.isPropertyAssignment(p) &&
                            (ts.isIdentifier(p.name) || ts.isStringLiteralLike(p.name)) &&
                            expectedKeys.has(p.name.text)
                        )
                      )
                    })
                    if (uniqueOwnerShape) return true
                  }
                }
                if (rawShape?.kind !== 'primitive' || (rawShape.primitive !== 'null' && rawShape.primitive !== 'undefined')) return false
                let sourceExpr: ts.Expression = access.expression
                while (ts.isParenthesizedExpression(sourceExpr)) sourceExpr = sourceExpr.expression
                if (ts.isIdentifier(sourceExpr)) {
                  const target = flow?.targetOf(sourceExpr)?.declaration
                  if (target && ts.isVariableDeclaration(target) && target.initializer) sourceExpr = target.initializer
                }
                while (ts.isParenthesizedExpression(sourceExpr)) sourceExpr = sourceExpr.expression
                if (!ts.isPropertyAccessExpression(sourceExpr)) return false
                const sourceKey = sourceExpr.name.text
                for (const activeDecl of pending) {
                  if (
                    activeDecl !== declaration &&
                    ts.isPropertyAssignment(activeDecl) &&
                    ts.isIdentifier(activeDecl.name) &&
                    activeDecl.name.text === sourceKey
                  )
                    return true
                }
                return false
              })()
            trace?.(
              `compatible-receiver-structural matches=${matches} recv=${structuralReceiverId} unattr=${unattributedId} shape=${rawShape?.kind ?? 'open'}`,
              access.expression
            )
            if (
              !matches &&
              literalFloor &&
              literalFloor.flags & ts.TypeFlags.Null &&
              ts.isPropertyAssignment(declaration) &&
              !ts.getJSDocType(declaration) &&
              nestedStoragePathMatches(unattributed, access.expression)
            ) {
              for (const value of writtenValues.get(access) ?? []) {
                const additions = sourceProof(() => {
                  const records = session.normalPrivateRecordArgumentOriginsOf(value)
                  if (!records) return null
                  const types = exactSlotAdditionsOf(records, literalFloor, stated, trace)
                  return types && [...types].every(closedValueType) ? types : null
                })
                if (additions) for (const addition of additions) extra.add(addition)
              }
            }
            if (!matches) continue
          } else {
            const declaredMember = checker.getPropertyOfType(receiver, key)
            if (declaredMember === undefined) continue
            const declared = checker.getTypeOfSymbolAtLocation(declaredMember, access)
            declaredOpen = (declared.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) !== 0
          }
          for (const value of writtenValues.get(access) ?? []) {
            const actual = checker.getTypeAtLocation(value)
            if (openType(checker, actual) && !declaredOpen) {
              const evaluated = evaluatedInferredWriterOf(value)
              const additions = sourceProof(() => {
                const writer = evaluated ?? value
                const callResults = inferredCallResultsOf(writer)
                if (callResults) return exactSlotAdditionsOf(callResults, literalFloor, stated, trace)
                if (!ts.isBinaryExpression(writer) || writer.operatorToken.kind !== ts.SyntaxKind.EqualsToken) return null
                // A chained Set carries the value of its successful RHS
                // evaluation. Resolve the whole assignment so abrupt inner
                // writes cannot contribute values to the outer slot.
                const results = session.valuesOf(writer)
                const carriers = results?.length ? exactSlotAdditionsOf(results, literalFloor, stated, trace) : null
                return carriers && [...carriers].every(closedValueType) ? carriers : null
              })
              if (additions !== null) {
                for (const addition of additions) extra.add(addition)
                continue
              }
              if (evaluated === null && flow && ts.isIdentifier(value)) {
                const binding = inferredWriterBindingOf(value)
                const alternatives = binding && localBranchOverwriteBefore(flow, value, binding)?.values
                if (alternatives?.length) {
                  // The complete overwrite inventory excludes earlier
                  // values. Each retained arm must independently fit native
                  // storage before any of the alternatives are published.
                  const branch = sourceProof(() => {
                    const origins: ts.Node[] = []
                    for (const alternative of alternatives) {
                      const results = openType(checker, checker.getTypeAtLocation(alternative)) ? inferredCallResultsOf(alternative) : null
                      origins.push(...(results ?? [alternative]))
                    }
                    const carriers = exactSlotAdditionsOf(origins, literalFloor, stated, trace)
                    return carriers && [...carriers].every(closedValueType) ? carriers : null
                  })
                  if (branch !== null) {
                    for (const addition of branch) extra.add(addition)
                    continue
                  }
                }
              }
              const dynamicInput = (input: ts.Expression, carrier: StructuralTypeId) => {
                // An inferred JS cell shared through an erased receiver can
                // carry the result of a dynamic read or call. Use that actual
                // payload only after receiver matching and closed write
                // recovery. A declared receiver or typed RHS cannot supply it.
                if (
                  literalFloor &&
                  (literalFloor.flags & ts.TypeFlags.Null) !== 0 &&
                  flow &&
                  statedModuleSetOf(flow) &&
                  openType(checker, rawReceiver) &&
                  ts.isPropertyAssignment(declaration) &&
                  !ts.getJSDocType(declaration) &&
                  (declaration.flags & ts.NodeFlags.JavaScriptFile) !== 0 &&
                  !table.isOpen(carrier) &&
                  table.reusable(carrier)
                ) {
                  const payload = table.get(carrier).shape
                  if (payload.kind === 'primitive' && (payload.primitive === 'any' || payload.primitive === 'unknown')) {
                    trace?.('compatible-receiver-dynamic-input', input, carrier)
                    return publish(new Set([carrier]), false)
                  }
                }
                return null
              }
              if (!evaluated) {
                const directCarrier = read(value)
                if (closedValueType(directCarrier)) {
                  const shape = table.get(directCarrier).shape
                  if (
                    shape.kind === 'signature' ||
                    shape.kind === 'primitive' ||
                    (openType(checker, rawReceiver) && (shape.kind === 'object' || shape.kind === 'object-anchor')) ||
                    (shape.kind === 'union' && shape.members.every((member) => table.get(member).shape.kind === 'primitive'))
                  ) {
                    trace?.('compatible-receiver-closed-value', value, directCarrier)
                    extra.add(directCarrier)
                    continue
                  }
                }
                const owner = ts.findAncestor(access, ts.isFunctionLike)
                if (
                  flow &&
                  statedModuleSetOf(flow) !== null &&
                  owner &&
                  ts.isFunctionExpression(owner) &&
                  sourceProof(() => (session.privateCallablePublicationIsUnentered(owner) ? true : null)) === true
                )
                  continue
                const dynamic = dynamicInput(value, directCarrier)
                if (dynamic) return dynamic
                trace?.('compatible-receiver-reject:open-rhs', value)
                return null
              }
              // The checker may erase an evaluated assignment result or an
              // inferred binding's proven reaching write.
              const carrier = read(evaluated)
              // A void initializer does not constrain a later call through
              // an erased function slot. Keep that invocation's existing
              // carrier when no exact return inventory was available.
              if (
                literalFloor &&
                (literalFloor.flags & ts.TypeFlags.Undefined) !== 0 &&
                ts.isPropertyAssignment(declaration) &&
                ts.isVoidExpression(declaration.initializer) &&
                !ts.getJSDocType(declaration) &&
                ts.isCallExpression(evaluated) &&
                (checker.getTypeAtLocation(evaluated.expression).flags & ts.TypeFlags.Any) !== 0 &&
                !table.isOpen(carrier) &&
                table.reusable(carrier)
              ) {
                const shape = table.get(carrier).shape
                if (shape.kind === 'primitive' && (shape.primitive === 'any' || shape.primitive === 'unknown')) return carrier
              }
              if (!closedValueType(carrier)) {
                const dynamic = dynamicInput(evaluated, carrier)
                if (dynamic) return dynamic
                trace?.('compatible-receiver-reject:open-assignment-carrier', evaluated, carrier)
                return null
              }
              trace?.('compatible-receiver-assignment', evaluated, carrier)
              extra.add(carrier)
              continue
            }
            if (!checker.isTypeAssignableTo(actual, literalFloor!)) {
              // A spread can publish the cell under its original key while
              // the table's open descriptor obscures the exact receiver.
              // Such a write can replace this cell's payload. Never cite
              // the initializer alone to select its method receiver.
              const container = unattributed.parent
              const owner = unwrapErasedExpression(access.expression)
              if (
                !projectedWriter &&
                ts.isPropertyAssignment(declaration) &&
                ts.isNewExpression(declaration.initializer) &&
                ts.isPropertyAssignment(container) &&
                (ts.isIdentifier(container.name) || ts.isStringLiteralLike(container.name)) &&
                (ts.isPropertyAccessExpression(owner) || ts.isElementAccessExpression(owner))
              ) {
                const path = keyOf(owner)
                if (path === container.name.text) projectedWriter = true
                if (path === null && ts.isIdentifier(owner.expression)) {
                  const tables = sourceProof(() => session.valuesOf(owner.expression))
                  if (
                    tables?.some(
                      (table) =>
                        table === container.parent ||
                        (ts.isObjectLiteralExpression(table) &&
                          table.properties.some(
                            (entry) =>
                              ts.isSpreadAssignment(entry) &&
                              sourceProof(() => session.valuesOf(entry.expression))?.includes(container.parent)
                          ))
                    )
                  )
                    projectedWriter = true
                }
              }
              const carrier = read(value)
              trace?.('compatible-receiver-fallback', value, carrier)
              extra.add(carrier)
            }
          }
          continue
        }
        for (const root of origins) {
          if (!ts.isNewExpression(root) && !ts.isObjectLiteralExpression(root)) continue
          const member = checker.getPropertyOfType(checker.getTypeAtLocation(root), key)
          if (!member || dataDeclarationOf(member) !== declaration) continue
          // A shared declaration can belong to several generic copies. Only
          // the copy whose original field carrier matches this query shares
          // this physical cell; unrelated instances never join by its name.
          const original = checker.getTypeOfSymbolAtLocation(member, root)
          const seed = inferredConstructorSeed(declaration, original)
          const floor = seed ?? original
          if (openType(checker, floor) || (typeOf(floor) !== stated && (seed === null || typeOf(original) !== stated))) continue
          roots.set(root, floor)
          // A dispatch loop may reach several allocations of the same
          // constructor. Keep the RHS for each proven owner even when the
          // receiver is no longer a fresh, single allocation.
          if (inferredNullConstructorSlot && origins.length > 1 && ts.isNewExpression(root)) {
            const store = access.parent
            if (ts.isBinaryExpression(store) && store.left === access && store.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
              let stores = constructorStores.get(root)
              if (!stores) constructorStores.set(root, (stores = new Set()))
              stores.add(store.right)
            }
          }
          if (freshConstructedRoot === root && ts.isBinaryExpression(access.parent)) {
            let known = freshConstructorWrites.get(freshConstructedRoot)
            if (!known) freshConstructorWrites.set(freshConstructedRoot, (known = new Set()))
            known.add(access.parent.right)
          }
          // A shared writer can restore a value from a heterogeneous
          // stack to any of its proven owners. The initial null of one
          // allocation does not constrain a dynamic element read. Preserve
          // exact storage when the whole lifetime or the read closed.
          if (
            origins.length > 1 &&
            root === inferredNullLiteral &&
            (floor.flags & ts.TypeFlags.Null) !== 0 &&
            flow &&
            ts.isBinaryExpression(access.parent) &&
            access.parent.left === access &&
            access.parent.operatorToken.kind === ts.SyntaxKind.EqualsToken
          ) {
            const rhs = unwrapErasedExpression(access.parent.right)
            if (ts.isElementAccessExpression(rhs) && openType(checker, checker.getTypeAtLocation(rhs))) {
              const carrier = read(rhs)
              if (!table.isOpen(carrier) && table.reusable(carrier)) {
                const payload = table.get(carrier).shape
                if (payload.kind === 'primitive' && (payload.primitive === 'any' || payload.primitive === 'unknown')) {
                  trace?.('shared-owner-element-write', rhs, carrier)
                  return publish(new Set([carrier]), false)
                }
              }
            }
          }
          if (root === inferredNullLiteral) {
            const assignment = access.parent
            if (
              !ts.isBinaryExpression(assignment) ||
              assignment.left !== access ||
              assignment.operatorToken.kind !== ts.SyntaxKind.EqualsToken
            )
              unsupportedOwnedWrite = true
            else ownedWrites.add(assignment.right)
          }
        }
      }
      if (flow && inferredNullLiteral && !unsupportedOwnedWrite && ownedWrites.size) {
        // A self-link and a splice through the same link both need the
        // physical allocation type even when the previous tail is erased.
        const self = [...ownedWrites].find((rhs) => {
          const store = rhs.parent
          return (
            ts.isIdentifier(rhs) &&
            ts.isBinaryExpression(store) &&
            ts.isPropertyAccessExpression(store.left) &&
            ts.isIdentifier(store.left.expression) &&
            !!flow.targetOf(rhs) &&
            flow.targetOf(rhs)?.declaration === flow.targetOf(store.left.expression)?.declaration
          )
        })
        if (self && [...ownedWrites].every((rhs) => rhs === self || (ts.isPropertyAccessExpression(rhs) && rhs.name.text === key))) {
          extra.add(typeOf(checker.getTypeAtLocation(inferredNullLiteral)))
          return publish(extra)
        }
      }
      // A call through an erased function can produce a genuinely dynamic
      // payload. The initializer alone cannot describe this own slot even
      // if the allocation later escapes and its lifetime stays open.
      if (inferredNullLiteral && !unsupportedOwnedWrite) {
        for (const value of ownedWrites) {
          const rhs = evaluatedInferredWriterOf(value)
          if (!rhs || !ts.isCallExpression(rhs) || !openType(checker, checker.getTypeAtLocation(rhs.expression))) continue
          const carrier = read(rhs)
          if (table.isOpen(carrier)) continue
          const shape = table.get(carrier).shape
          if (shape.kind === 'primitive' && (shape.primitive === 'any' || shape.primitive === 'unknown')) {
            return publish(new Set([carrier]), false)
          }
        }
      }
      let retainStated = true
      for (const [root, floor] of roots) {
        // The allocation supplies this copy's closed field type. The shared
        // declaration can still say T[], which is no assignability floor for
        // a concrete writer and cannot nominate a foreign generic template.
        const values = sourceProof(() => session.memberStorageValuesOf(root, key))
        trace?.(`owner storage inventory=${values?.length ?? 'open'}`, root)
        if (values === null) {
          // An exact slot-value proof can fail even when these write
          // receivers are closed. Retain every native arm of the written
          // values instead of projecting restores into the initializer type.
          if (ts.isNewExpression(root)) {
            const stores = constructorStores.get(root)
            if (stores?.size && floor.flags & ts.TypeFlags.Null) {
              const carriers = [...stores].map(read)
              for (const carrier of carriers) {
                if (table.isOpen(carrier)) continue
                const shape = table.get(carrier).shape
                if (shape.kind === 'primitive' && (shape.primitive === 'any' || shape.primitive === 'unknown')) {
                  return publish(new Set([carrier]), false)
                }
              }
            }
            const fresh = freshConstructorWrites.get(root)
            trace?.(`fresh constructor writes=${fresh?.size ?? 0} null floor=${(floor.flags & ts.TypeFlags.Null) !== 0}`, root)
            if (fresh?.size && floor.flags & ts.TypeFlags.Null) {
              // This exact initial Set still uses the original own cell. A
              // later escape cannot remove its physical storage demand and
              // still needs independent operation and escape certification.
              const carriers = [...fresh].map(read)
              trace?.(`fresh constructor closed carriers=${carriers.filter(closedValueType).length}/${carriers.length}`, root)
              if (carriers.every(closedValueType)) {
                for (const carrier of carriers) extra.add(carrier)
                continue
              }
            }
          }
          if (literal !== root || !/\.[cm]?jsx?$/i.test(literal.getSourceFile().fileName)) {
            trace?.('owner-storage-reject:non-original-literal', root)
            return null
          }
          // A rebound local can still identify its allocation after an
          // escape. Identity alone does not prove that the original data
          // slot survived until this Set. For an open lifetime require the
          // same pointwise proof used by ordinaryNamedDataWriteAt.
          if (root === inferredNullLiteral && inferredLocalLiteralAssignment(literal)) {
            for (const rhs of ownedWrites) {
              const store = rhs.parent
              if (!ts.isBinaryExpression(store) || !ts.isPropertyAccessExpression(store.left)) continue
              const access = store.left
              if (
                openType(checker, checker.getTypeAtLocation(access.expression)) &&
                ts.isObjectLiteralExpression(evaluatedInferredWriterOf(rhs) ?? rhs) &&
                !sourceProof(() => session.initialLiteralDataStoreRootsOf(access))?.includes(literal)
              )
                return table.intern({ kind: 'unresolved', reason: 'inferred record link lacks an intact own slot at the write' })
            }
          }
          const writes = sourceProof(() => session.literalMemberWritesOf(literal, key))
          const relaysOriginalSlot = (value: ts.Expression): boolean =>
            sourceProof(() => (session.readsOriginalOwnSlotOf(value, literal, key) ? true : null)) === true
          // A known Set must fit its original allocation even when another
          // use leaves the value's lifetime open. This is a layout floor,
          // not evidence that the slot has no other writers.
          const needsOwnedWrites = writes === null || writes.length === 0
          if (
            needsOwnedWrites &&
            linkedWriterValues.size &&
            !unsupportedOwnedWrite &&
            [...extra].every(closedValueType) &&
            [...ownedWrites].every(
              (value) => linkedWriterOperands.has(value) || [...linkedWriterOperands].some((self) => circularLinkRelay(value, self))
            )
          )
            continue
          if (needsOwnedWrites) {
            if (root !== inferredNullLiteral || unsupportedOwnedWrite || [...extra].some((value) => !closedValueType(value))) {
              trace?.(`owner-storage-reject:open-writes unsupported=${unsupportedOwnedWrite} additions=${[...extra].join(',')}`, root)
              return null
            }
            if (![...ownedWrites].some((value) => ts.isArrayLiteralExpression(value) || ts.isObjectLiteralExpression(value))) {
              // A factory result or nested assignment can install the same
              // native allocation as a direct literal writer. For each
              // proven writer, use its exact values or a closed native
              // carrier already established for the evaluated RHS.
              const origins = new Set<ts.Node>()
              for (const value of ownedWrites) {
                const candidates = sourceProof(() => session.normalPrivateRecordArgumentOriginsOf(value) ?? session.valuesOf(value))
                if (candidates === null) {
                  if (relaysOriginalSlot(value)) continue
                  const written = read(value)
                  if (!closedValueType(written)) {
                    const owner = ts.findAncestor(value, ts.isFunctionLike)
                    const moduleSet = flow ? statedModuleSetOf(flow) : null
                    if (
                      moduleSet !== null &&
                      owner &&
                      ts.isFunctionExpression(owner) &&
                      (sourceProof(() => (session.privateCallablePublicationIsUnentered(owner) ? true : null)) === true ||
                        methodPropertyIsUnentered(owner, moduleSet) ||
                        methodPropertyParamAlwaysNullish(owner, value, moduleSet))
                    )
                      continue
                    trace?.('owned-rhs-reject:open-carrier', value, written)
                    return null
                  }
                  extra.add(written)
                } else {
                  for (const candidate of candidates) origins.add(candidate)
                }
              }
              const additions = exactSlotAdditionsOf([...origins], floor, stated, trace)
              if (additions === null) {
                trace?.('owner-storage-reject:unrepresentable-writer-origin', root)
                return null
              }
              for (const addition of additions) extra.add(addition)
              continue
            }
          }
          for (const value of needsOwnedWrites ? ownedWrites : writes) {
            if (relaysOriginalSlot(value)) continue
            if (root === inferredNullLiteral) {
              const additions = sourceProof(() => {
                const records = session.normalPrivateRecordArgumentOriginsOf(value)
                if (records === null) return null
                const types = exactSlotAdditionsOf(records, floor, stated, trace)
                return types !== null && [...types].every(closedValueType) ? types : null
              })
              if (additions !== null) {
                for (const addition of additions) extra.add(addition)
                continue
              }
            }
            const written = read(value)
            trace?.(needsOwnedWrites ? 'owned-rhs' : 'known-writer-rhs', value, written)
            if (!closedValueType(written)) {
              trace?.('owner-storage-reject:open-writer-carrier', value, written)
              // Returning no override would reinstate the null initializer as
              // the entire layout and convert a later dynamic store to null.
              // Only reject a known writer on this exact inferred allocation.
              if (!needsOwnedWrites && root === inferredNullLiteral && !table.isOpen(stated)) {
                const floor = table.get(stated).shape
                if (floor.kind === 'primitive' && floor.primitive === 'null')
                  return table.intern({ kind: 'unresolved', reason: 'inferred null field has an unrepresentable writer' })
              }
              return null
            }
            extra.add(written)
          }
          continue
        }
        const floorId = typeOf(floor)
        // The adopted allocation already inhabits this stated field's layout.
        // Retain every other allocation and the actual undefined state.
        const originals = values.filter(
          (value) => !ts.isObjectLiteralExpression(value) || assertedFreshDestinationOf(value)?.field !== declaration
        )
        const additions = exactSlotAdditionsOf(originals, floor, floorId, trace)
        if (additions === null) {
          trace?.('owner-storage-reject:unrepresentable-inventory', root)
          return null
        }
        for (const addition of additions) extra.add(addition)
        if (floorId !== stated) {
          extra.add(floorId)
          retainStated = false
        }
      }
      if (linkedWriterValues.size && inferredNullLiteral !== null) {
        // The linked Sets are completed before their freshly allocated
        // receivers escape. Their exact RHS allocations set a layout floor
        // even when a later observer leaves the lifetime inventory open.
        const additions = exactSlotAdditionsOf([...linkedWriterValues], literalFloor!, stated, trace)
        if (additions === null) return null
        for (const value of additions) extra.add(value)
      }
      const layout = publish(extra, retainStated)
      // An open receiver adds compatible writes to every possible literal's
      // storage. Record when that conservative bound is the sole reason a
      // constructed value no longer has a single receiver ABI. An actual
      // writer of this allocation must keep arm-wise dispatch.
      if (
        layout !== null &&
        roots.size === 0 &&
        !projectedWriter &&
        unattributed !== null &&
        ts.isPropertyAssignment(declaration) &&
        (ts.isNewExpression(declaration.initializer) ||
          ts.isNumericLiteral(declaration.initializer) ||
          (literalFloor && checker.isArrayType(literalFloor))) &&
        (declaration.getSourceFile().flags & ts.NodeFlags.JavaScriptFile) === 0
      )
        unattributedLayouts.set(declaration, { floor: stated, storage: layout })
      return layout
    } finally {
      pending.delete(declaration)
    }
  }
  const completedStoredValueTypeAt = (
    node: ts.Expression,
    allowSourceConstruction = false,
    allowArrayLiteral = false
  ): StructuralTypeId | null => {
    const values = session?.valuesOf(node)
    if (!values?.length) return null
    const types: StructuralTypeId[] = []
    for (const value of values) {
      if ((value.flags & ts.NodeFlags.Synthesized) !== 0) {
        if (!ts.isVoidExpression(value)) return null
        types.push(typeOf(checker.getUndefinedType()))
      } else {
        if (
          !ts.isObjectLiteralExpression(value) &&
          !(allowArrayLiteral && ts.isArrayLiteralExpression(value)) &&
          value.kind !== ts.SyntaxKind.NullKeyword &&
          !(allowSourceConstruction && flow && ts.isNewExpression(value) && exactSourceConstructionOf(checker, flow, value))
        )
          return null
        types.push(read(value))
      }
    }
    return types.every(closedValueType) ? join(types) : null
  }
  const activeInitializers = new WeakSet<ts.Identifier>()
  const initializedRecordValueTypeAt = (node: ts.Identifier): StructuralTypeId | null => {
    const binding = flow?.targetOf(node)?.declaration
    if (
      !flow ||
      !binding ||
      !ts.isVariableDeclaration(binding) ||
      binding.type ||
      ts.getJSDocType(binding) !== undefined ||
      binding.initializer?.kind !== ts.SyntaxKind.NullKeyword ||
      !functionLocalBindingWritesAreComplete(flow, binding) ||
      !flow.writesToDeclaration(binding).some((write) => write.slot === 'whole' && write.edge === 'identifier-assignment') ||
      activeInitializers.has(node)
    )
      return null
    activeInitializers.add(node)
    try {
      return sourceProof(() => completedStoredValueTypeAt(node))
    } finally {
      activeInitializers.delete(node)
    }
  }
  const activeSnapshots = new WeakSet<ts.PropertyAccessExpression>()
  const adjacentPropertyReplacementOf = (node: ts.PropertyAccessExpression): boolean =>
    flow !== undefined && adjacentDataPropertyReplacementOf(flow, node)
  const activeOrdinaryReads = new WeakSet<ts.PropertyAccessExpression>()
  const ordinaryReadWitnesses = process.env['GEA_DEBUG_SEALED_ROOT']?.split('|').filter((name) => name.includes('.'))
  const ordinaryReadReports = ordinaryReadWitnesses?.length ? new WeakMap<ts.Node, Set<string>>() : undefined
  const ordinaryNamedDataReadAt = (node: ts.PropertyAccessExpression): OrdinaryNamedDataRead | null => {
    const report =
      ordinaryReadReports &&
      (node.flags & ts.NodeFlags.Synthesized) === 0 &&
      ordinaryReadWitnesses!.some((name) => name.endsWith(`.${node.name.text}`) && name === node.getText())
        ? (stage: string, extra?: unknown): null => {
            let previous = ordinaryReadReports.get(node)
            if (!previous) ordinaryReadReports.set(node, (previous = new Set()))
            if (previous.has(stage)) return null
            previous.add(stage)
            const file = node.getSourceFile()
            console.error(
              `[ORDINARY-NAMED-READ] ${file.fileName}:${file.getLineAndCharacterOfPosition(node.getStart()).line + 1} ${node.getText()} ${stage} ${JSON.stringify(extra) ?? ''}`
            )
            return null
          }
        : undefined
    if (
      !session ||
      ts.isPropertyAccessChain(node) ||
      activeOrdinaryReads.has(node) ||
      (node.getSourceFile().flags & ts.NodeFlags.JavaScriptFile) === 0
    )
      return null
    if ((checker.getTypeAtLocation(node).flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) === 0) return report?.('checker-closed') ?? null
    if (!canRecoverInferredReceiver(node)) return report?.('stated-receiver') ?? null
    activeOrdinaryReads.add(node)
    try {
      const receiver = read(node.expression)
      const copyInitializer = isSameNamedDataInitializer(node)
      const moduleCell = nativeModuleCellOf(node.expression)
      const guardedObject = session.hasNonNullObjectReceiverGuardAt(node)
      const originalDynamicSlot = (type: StructuralTypeId): boolean => {
        if (!guardedObject || table.isOpen(type) || !table.reusable(type)) return false
        const shape = table.get(type).shape
        return shape.kind === 'primitive' && (shape.primitive === 'any' || shape.primitive === 'unknown')
      }
      const allowRecursiveOwner = copyInitializer || moduleCell !== null
      if (table.isOpen(receiver) || !table.reusable(receiver) || (!allowRecursiveOwner && table.get(receiver).shape.kind !== 'union'))
        return report?.('receiver-not-closed-union', receiver) ?? null
      const leaves = new Set<StructuralTypeId>()
      const nullish = new Set<StructuralTypeId>()
      const primitiveOwner = (shape: StructuralShape): boolean =>
        (shape.kind === 'literal' || shape.kind === 'primitive') &&
        ['string', 'number', 'boolean', 'bigint', 'symbol'].includes(shape.primitive)
      const collect = (id: StructuralTypeId): boolean => {
        if (table.isOpen(id) || !table.reusable(id)) return false
        const shape = table.get(id).shape
        if (shape.kind === 'union') return shape.members.every(collect)
        if (shape.kind === 'primitive' && (shape.primitive === 'null' || shape.primitive === 'undefined')) {
          nullish.add(id)
          return true
        }
        if (primitiveOwner(shape)) {
          // A primitive can be a real receiver here. Keep its arm until the
          // source query proves the named lookup absent on its prototype chain.
          if (!guardedObject) leaves.add(id)
          return true
        }
        if (
          shape.kind !== 'object' &&
          shape.kind !== 'array' &&
          shape.kind !== 'declared' &&
          !(allowRecursiveOwner && shape.kind === 'object-anchor')
        )
          return false
        leaves.add(id)
        return true
      }
      if (!collect(receiver) || leaves.size === 0 || (!allowRecursiveOwner && !guardedObject && leaves.size < 2))
        return report?.('foreign-receiver-layout', receiver) ?? null
      const fieldLayout = (id: StructuralTypeId, seen = new Set<StructuralTypeId>()): StructuralTypeId | null | undefined => {
        if (seen.has(id) || table.isOpen(id) || !table.reusable(id)) {
          report?.('owner-layout-unavailable', { id, cycle: seen.has(id), open: table.isOpen(id) })
          return undefined
        }
        seen.add(id)
        const shape = table.get(id).shape
        if (primitiveOwner(shape)) return null
        if ((shape.kind === 'declared' || (allowRecursiveOwner && shape.kind === 'object-anchor')) && shape.body !== null)
          return fieldLayout(shape.body, seen)
        if (shape.kind === 'array') return shape.extension.length === 0 ? null : undefined
        if (shape.kind !== 'object' || shape.index.length || shape.membersDropped) {
          report?.('owner-layout-not-fixed', {
            id,
            kind: shape.kind,
            index: shape.kind === 'object' ? shape.index.length : undefined,
            membersDropped: shape.kind === 'object' ? shape.membersDropped : undefined
          })
          return undefined
        }
        const member = shape.members.find((one) => one.key.kind === 'string' && one.key.value === node.name.text)
        if (!member) return null
        if (member.accessor !== null || (!closedValueType(member.type) && !originalDynamicSlot(member.type))) {
          if (report) {
            const inventory = (id: StructuralTypeId, depth: number): unknown => {
              if (table.isOpen(id) || !table.reusable(id)) return { id, open: table.isOpen(id) }
              const stored = table.get(id).shape
              return {
                id,
                kind: stored.kind,
                primitive: stored.kind === 'primitive' ? stored.primitive : undefined,
                members:
                  stored.kind === 'union' && depth > 0 ? stored.members.slice(0, 20).map((arm) => inventory(arm, depth - 1)) : undefined
              }
            }
            report('member-layout-not-fixed', { owner: id, accessor: member.accessor !== null, storage: inventory(member.type, 3) })
          }
          return undefined
        }
        return member.optional && !originalDynamicSlot(member.type) ? join([member.type, typeOf(checker.getUndefinedType())]) : member.type
      }
      const fixedRecordCopy = (types: readonly StructuralTypeId[]): boolean => {
        if (!copyInitializer) return false
        let record = false
        const closed = (id: StructuralTypeId): boolean => {
          if (table.isOpen(id) || !table.reusable(id)) return false
          const shape = table.get(id).shape
          if (shape.kind === 'union') return shape.members.every(closed)
          if (shape.kind === 'primitive') return shape.primitive === 'null' || shape.primitive === 'undefined'
          if (shape.kind !== 'object' && shape.kind !== 'object-anchor') return false
          record = true
          return true
        }
        return types.every(closed) && record
      }
      if (leaves.size === 1 && moduleCell === null && !guardedObject) {
        const field = fieldLayout([...leaves][0]!)
        if (field == null || !fixedRecordCopy([field])) return report?.('single-owner-without-record-copy', receiver) ?? null
      }
      const proof = sourceProof(() => {
        const extensions = adjacentPropertyReplacementOf(node)
        const scoped =
          moduleCell &&
          session.withModuleDataCellStorageScope(moduleCell, (source) => source.ordinaryNamedDataReadRootsOf(node, extensions))
        const roots = scoped ?? session.ordinaryNamedDataReadRootsOf(node, extensions)
        if (!roots?.length) return report?.('source-descriptor-roots-missing') ?? null
        const witnessed = new Set<StructuralTypeId>()
        const result = new Set<StructuralTypeId>()
        const absent = new Set<StructuralTypeId>()
        const present = new Set<StructuralTypeId>()
        let copiedSlot = false
        const undefinedType = typeOf(checker.getUndefinedType())
        for (const { root, absent: absentMember, copiedValues, extensionValues } of roots) {
          const observed = read(root)
          // The local's Number or String carrier may represent a literal
          // that still retains its spelling in the source-root inventory.
          const arm =
            absentMember && !leaves.has(observed) && table.reusable(observed) && primitiveOwner(table.get(observed).shape)
              ? typeOf(checker.getBaseTypeOfLiteralType(checker.getTypeAtLocation(root)))
              : observed
          if (!leaves.has(arm)) return report?.('source-root-layout-not-held', { arm, held: [...leaves] }) ?? null
          // Object.assign can give an empty literal an inferred string
          // index. Its closed copied descriptor still names the actual
          // values for this key, independent of other dictionary entries.
          const layout = table.get(arm).shape
          const copiedIndex =
            copiedValues?.length &&
            !absentMember &&
            layout.kind === 'object' &&
            !layout.membersDropped &&
            !layout.members.length &&
            layout.index.length === 1 &&
            layout.index[0]?.key === 'string'
          const field = copiedIndex ? null : fieldLayout(arm)
          if (field === undefined) return report?.('open-field-layout', { arm, origin: root.getText().slice(0, 130) }) ?? null
          witnessed.add(arm)
          if (absentMember) {
            if (field !== null) return report?.('source-absence-conflicts-with-layout', { arm, field }) ?? null
            absent.add(arm)
            result.add(undefinedType)
            continue
          }
          present.add(arm)
          if (field !== null) {
            result.add(field)
            continue
          }
          // A copy installs a typed native data slot beyond the target
          // literal's declared fields. Cite only the possible normal result
          // here. Lowering still authenticates the exact stored descriptor.
          const values = copiedValues ?? extensionValues
          if (!values?.length) return report?.('source-owned-field-not-held', arm) ?? null
          const storage = exactSlotAdditionsOf(values, null, undefinedType)
          if (storage === null || ![...storage].every(closedValueType)) return report?.('copied-field-layout-not-closed', arm) ?? null
          for (const value of storage) result.add(value)
          result.add(undefinedType)
          copiedSlot = true
        }
        const exactAbsent = [...absent].filter((arm) => !present.has(arm))
        // A genuine Dynamic own slot already has a normal Undefined value.
        // Keep its exact carrier when every other result is absence. A native
        // field from a different owner cannot be boxed into this slot.
        const dynamic = [...result].find(originalDynamicSlot)
        if (dynamic !== undefined && [...result].some((type) => type !== dynamic && type !== undefinedType))
          return report?.('mixed-original-dynamic-and-native-storage') ?? null
        const resultType = dynamic ?? join([...result])
        if (witnessed.size < leaves.size && present.size > 0) {
          // Source roots describe this receiver use, although its field or
          // binding can transport a wider layout. Keep nullish arms so the
          // original Get still performs RequireObjectCoercible.
          const projected = join([...witnessed, ...nullish])
          report?.('projected', { projected, result: [...result] })
          return { type: resultType, absent: exactAbsent, receiverProjection: projected }
        }
        // This clone copies the same named data descriptor from every
        // actual ordinary owner. The settled slot already carries the
        // recursive record; keep it through the Get before the copy.
        if (
          witnessed.size === leaves.size &&
          absent.size === 0 &&
          !copiedSlot &&
          (moduleCell !== null || guardedObject || fixedRecordCopy([...result]))
        ) {
          report?.('settled-record-copy', resultType)
          return { type: resultType, absent: [] }
        }
        return witnessed.size === leaves.size && (exactAbsent.length > 0 || copiedSlot) && result.size > 1
          ? { type: resultType, absent: exactAbsent }
          : (report?.('no-useful-projection') ?? null)
      })
      return proof ?? report?.('no-sealed-projection') ?? null
    } finally {
      activeOrdinaryReads.delete(node)
    }
  }
  const propertySnapshotTypeAt = (node: ts.PropertyAccessExpression): StructuralTypeId | null => {
    if (!session || activeSnapshots.has(node) || !adjacentPropertyReplacementOf(node)) return null
    if ((node.getSourceFile().flags & ts.NodeFlags.JavaScriptFile) === 0) return null
    // The following replacement only identifies a snapshot worth proving.
    // Its RHS supplies no evidence about the result of the preceding Get.
    activeSnapshots.add(node)
    try {
      return sourceProof(() => {
        const type = completedStoredValueTypeAt(node)
        if (type === null) return null
        const roots = session.valuesOf(node.expression)
        if (!roots?.length) return null
        for (const root of roots) {
          if (
            !ts.isObjectLiteralExpression(root) ||
            root.properties.some((entry) => ts.isSpreadAssignment(entry) || ts.isComputedPropertyName(entry.name))
          )
            return null
          const member = checker.getPropertyOfType(checker.getTypeAtLocation(root), node.name.text)
          const slot = member && dataDeclarationOf(member)
          if (!slot || slot.parent !== root || ts.getJSDocType(slot) !== undefined) return null
        }
        return type
      })
    } finally {
      activeSnapshots.delete(node)
    }
  }
  const ordinaryNamedDataWriteAt = (node: ts.PropertyAccessExpression): StructuralTypeId | null => {
    const linked = linkedNamedPropertyStoreOf(node)
    const fresh =
      (node.flags & ts.NodeFlags.JavaScriptFile) !== 0 &&
      (linked !== null ||
        session?.inferredLinkedLiteralStoreOf(node) ||
        (checker.getTypeAtLocation(node.expression).flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) !== 0) &&
      canRecoverInferredReceiver(node)
        ? session?.initialLiteralDataStoreRootsOf(node)
        : null
    if (fresh) {
      const layouts = fresh.map(read)
      return layouts.every(closedValueType) ? join(layouts) : null
    }
    const binding = linked === null ? null : flow?.targetOf(linked)?.declaration
    const moduleCursor =
      binding &&
      ts.isVariableDeclaration(binding) &&
      !ts.findAncestor(binding, ts.isFunctionLike) &&
      flow?.targetOf(node.expression)?.declaration === binding
        ? binding
        : nativeModuleCellOf(node.expression)
    if (
      !session ||
      activeOrdinaryReads.has(node) ||
      (node.getSourceFile().flags & ts.NodeFlags.JavaScriptFile) === 0 ||
      (!moduleCursor && !adjacentPropertyReplacementOf(node) && session.siblingNullStoreSnapshotOf(node) === null) ||
      !canRecoverInferredReceiver(node)
    )
      return null
    activeOrdinaryReads.add(node)
    try {
      return sourceProof(() => {
        const receiver = read(node.expression)
        const leaves = new Set<StructuralTypeId>()
        const selected = new Set<StructuralTypeId>()
        const collect = (id: StructuralTypeId): boolean => {
          if (!table.reusable(id) || table.isOpen(id)) return false
          const shape = table.get(id).shape
          if (shape.kind === 'union') return shape.members.every(collect)
          if (shape.kind === 'primitive' && ['null', 'undefined', 'void'].includes(shape.primitive)) {
            selected.add(id)
            return true
          }
          if (
            shape.kind !== 'object' &&
            shape.kind !== 'object-anchor' &&
            shape.kind !== 'declared' &&
            !(moduleCursor && shape.kind === 'array')
          )
            return false
          leaves.add(id)
          return true
        }
        if (!collect(receiver) || leaves.size < 2) return null
        const roots = moduleCursor
          ? (session.ordinaryNamedDataWriteRootsOf(node, false) ??
            session.withModuleDataCellStorageScope(moduleCursor, (scoped) => scoped.ordinaryNamedDataWriteRootsOf(node, false)))
          : session.ordinaryNamedDataWriteRootsOf(node)
        if (!roots?.length) return null
        for (const { root } of roots) {
          const arm = read(root)
          if (!leaves.has(arm)) return null
          selected.add(arm)
        }
        return join([...selected])
      })
    } finally {
      activeOrdinaryReads.delete(node)
    }
  }
  const directCaughtStorageDestinationOf = (parameter: ts.ParameterDeclaration, remaining: number): ts.BinaryExpression | null => {
    if (
      !flow ||
      remaining === 0 ||
      !ts.isFunctionDeclaration(parameter.parent) ||
      !ts.isIdentifier(parameter.name) ||
      parameter.type ||
      parameter.initializer ||
      parameter.dotDotDotToken ||
      ts.getJSDocType(parameter) ||
      ts.getJSDocParameterTags(parameter).length > 0 ||
      (parameter.getSourceFile().flags & ts.NodeFlags.JavaScriptFile) === 0 ||
      flow.writesToDeclaration(parameter).some((write) => write.slot === 'whole' && write.edge !== 'call-argument')
    )
      return null
    const references = flow.referencesToDeclaration(parameter).filter((reference) => reference !== parameter.name)
    if (references.length !== 1) return null
    const reference = references[0]!
    const use = reference.parent
    if (
      ts.isBinaryExpression(use) &&
      use.right === reference &&
      use.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      ts.isPropertyAccessExpression(use.left) &&
      use.left.expression.kind === ts.SyntaxKind.ThisKeyword &&
      flow.receiverOwnerOf(use.left.expression) === parameter.parent
    )
      return use
    if ((!ts.isCallExpression(use) && !ts.isNewExpression(use)) || !ts.isIdentifier(use.expression)) return null
    if (ts.isCallExpression(use) && use.questionDotToken) return null
    const args = use.arguments
    const index = args?.indexOf(reference) ?? -1
    if (index < 0 || !args || args.some(ts.isSpreadElement)) return null
    const target = flow.targetOf(use.expression)?.declaration
    if (!target || !ts.isFunctionDeclaration(target)) return null
    const next = runtimeParametersOf(target)[index]
    return next ? directCaughtStorageDestinationOf(next, remaining - 1) : null
  }
  const caughtConstructorParameterTypeAt = (parameter: ts.ParameterDeclaration): StructuralTypeId | null => {
    if (!session || !directCaughtStorageDestinationOf(parameter, 5)) return null
    return sourceProof(() => {
      const values = session.constructorParameterWithCaughtValuesOf(parameter)
      if (!values?.some(ts.isObjectLiteralExpression)) return null
      const caught = new Set(values.filter(isCaughtStorageValue))
      if (caught.size === 0) return null
      const any = typeOf(checker.getAnyType())
      const arms = exactSlotAdditionsOf(values, null, any, undefined, caught)
      return arms?.size ? join([...arms]) : null
    })
  }
  const constructorRelayParameters = new WeakMap<ts.ParameterDeclaration, StructuralTypeId>()
  const checkingConstructorRelay = new WeakSet<ts.ParameterDeclaration>()
  const constructorRelayParameterTypeAt = (parameter: ts.ParameterDeclaration): StructuralTypeId | null => {
    if (
      !session ||
      !flow ||
      !ts.isFunctionDeclaration(parameter.parent) ||
      parameter.type ||
      parameter.initializer ||
      parameter.dotDotDotToken ||
      ts.getJSDocType(parameter) ||
      ts.getJSDocParameterTags(parameter).length > 0 ||
      (parameter.flags & ts.NodeFlags.JavaScriptFile) === 0 ||
      (checker.getTypeAtLocation(parameter).flags & ts.TypeFlags.Any) === 0 ||
      checkingConstructorRelay.has(parameter)
    )
      return null
    const known = constructorRelayParameters.get(parameter)
    if (known && table.reusable(known)) return known
    const writes = flow.writesToDeclaration(parameter)
    if (!writes.some((write) => write.slot === 'whole' && write.edge === 'identifier-assignment')) return null
    const forwarded = flow.referencesToDeclaration(parameter).some((reference) => {
      const call = reference.parent
      if (
        !ts.isCallExpression(call) ||
        ts.isCallChain(call) ||
        !ts.isIdentifier(call.expression) ||
        ts.findAncestor(reference, ts.isFunctionLike) !== parameter.parent ||
        call.arguments.some(ts.isSpreadElement)
      )
        return false
      const index = call.arguments.findIndex((argument) => argument === reference)
      const target = flow.targetOf(call.expression)?.declaration
      if (index < 0 || !target || !ts.isFunctionDeclaration(target)) return false
      const formal = runtimeParametersOf(target)[index]
      return !!formal && directCaughtStorageDestinationOf(formal, 4) !== null
    })
    if (!forwarded) return null
    checkingConstructorRelay.add(parameter)
    try {
      const type = sourceProof(() => {
        if (!deferredIntrinsicProtocolLedgerOf(flow)?.sealedQueryAcceptance()) return null
        // The downstream store only nominates this formal. Every entry and
        // reaching reassignment must have its own original closed layout.
        const values = session.parameterValuesOf(parameter)
        if (!values?.some(ts.isObjectLiteralExpression)) return null
        const arms = exactSlotAdditionsOf(values, null, typeOf(checker.getAnyType()))
        return arms?.size && [...arms].every(closedValueType) ? join([...arms]) : null
      })
      if (type !== null) constructorRelayParameters.set(parameter, type)
      return type
    } finally {
      checkingConstructorRelay.delete(parameter)
    }
  }
  const constructorRelayedReads = new WeakMap<ts.PropertyAccessExpression, OrdinaryNamedDataRead>()
  const constructorRelayedNamedReadAt = (node: ts.PropertyAccessExpression): OrdinaryNamedDataRead | null => {
    if (
      !session ||
      !flow ||
      ts.isPropertyAccessChain(node) ||
      (node.getSourceFile().flags & ts.NodeFlags.JavaScriptFile) === 0 ||
      (checker.getTypeAtLocation(node).flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) === 0 ||
      !canRecoverInferredReceiver(node) ||
      activeSnapshots.has(node)
    )
      return null
    const known = constructorRelayedReads.get(node)
    if (known && table.reusable(known.type) && known.receiverProjection && table.reusable(known.receiverProjection)) return known
    const actual = outermostErasureOf(node)
    const call = actual.parent
    if (!ts.isCallExpression(call) || ts.isCallChain(call) || !ts.isIdentifier(call.expression) || call.arguments.some(ts.isSpreadElement))
      return null
    const position = call.arguments.findIndex((argument) => argument === actual)
    const target = flow.targetOf(call.expression)?.declaration
    const formal = position >= 0 && target && ts.isFunctionDeclaration(target) ? runtimeParametersOf(target)[position] : undefined
    if (!formal) return null
    activeSnapshots.add(node)
    try {
      const proof = sourceProof(() => {
        const destination = constructorRelayParameterTypeAt(formal)
        if (destination === null) return null
        // The guarded read must have an exact ordinary descriptor and an
        // original value layout. The downstream parameter only nominates it.
        const values = session.guardedFieldReadValuesOf(node)
        if (values?.length !== 1 || !ts.isObjectLiteralExpression(values[0]!)) return null
        const receiverRoots = session.valuesOf(node.expression)
        const descriptors = session.ordinaryNamedDataReadRootsOf(node)
        const owners = descriptors?.filter(({ absent }) => !absent)
        if (!receiverRoots?.length || receiverRoots.length !== descriptors?.length || owners?.length !== 1) return null
        const owner = owners[0]!
        if (!ts.isObjectLiteralExpression(owner.root) || owner.copiedValues || owner.extensionValues) return null
        const original = read(values[0]!)
        if (!table.reusable(original) || table.isOpen(original) || !closedValueType(original)) return null
        const holds = (id: StructuralTypeId): boolean => {
          if (id === original) return true
          if (!table.reusable(id) || table.isOpen(id)) return false
          const shape = table.get(id).shape
          return shape.kind === 'union' && shape.members.some(holds)
        }
        const receiver = read(owner.root)
        if (!holds(destination) || !table.reusable(receiver) || table.isOpen(receiver)) return null
        const shape = table.get(receiver).shape
        if (shape.kind !== 'object' || shape.membersDropped || shape.index.length) return null
        const field = shape.members.find((member) => member.key.kind === 'string' && member.key.value === node.name.text)
        if (!field || field.optional || field.accessor !== null || field.type !== original) return null
        // The runtime Get cannot have used any of the proven absent owners
        // on this guarded path: its full normal result is the original slot.
        // No nullish receiver was discarded by the descriptor inventory.
        return { type: original, absent: [], receiverProjection: receiver }
      })
      if (proof !== null) constructorRelayedReads.set(node, proof)
      return proof
    } finally {
      activeSnapshots.delete(node)
    }
  }
  return {
    storageTypeOf,
    constructorStorageParameterTypeAt: (parameter) =>
      caughtConstructorParameterTypeAt(parameter) ?? constructorRelayParameterTypeAt(parameter),
    readerLayoutOf,
    propertyWriterTypeAt: (node, allowSourceConstruction) =>
      sourceProof(() => completedStoredValueTypeAt(node, allowSourceConstruction, true)),
    propertySnapshotTypeAt: (node) => constructorRelayedNamedReadAt(node)?.type ?? propertySnapshotTypeAt(node),
    initializedRecordValueTypeAt,
    monomorphicConstructorReadAt,
    ordinaryNamedDataReadAt: (node) => constructorRelayedNamedReadAt(node) ?? ordinaryNamedDataReadAt(node),
    ordinaryNamedDataWriteAt,
    constructedReceiverAt: (node, storage, indexed) => {
      const view = constructedReceivers.get(node)
      return view && view.storage === storage && (!indexed || view.indexed) && table.reusable(view.receiver) ? view.receiver : null
    },
    readTypeAt: (node) => {
      if (!session || (!ts.isPropertyAccessExpression(node) && !ts.isElementAccessExpression(node))) return null
      if (flow && ts.isVariableDeclaration(node.parent) && node.parent.type?.kind === ts.SyntaxKind.UnknownKeyword) {
        const key = keyOf(node)
        const member = key !== null && checker.getPropertyOfType(checker.getTypeAtLocation(node.expression), key)?.valueDeclaration
        if (member && ts.isPropertySignature(member)) {
          const observed = unknownFieldReadsOf(flow, checker).get(member)
          if (observed) return typeOf(observed)
        }
      }
      constructedReceivers.delete(node)
      if (ts.isPropertyAccessExpression(node)) {
        if (
          ts.isPropertyAssignment(node.parent) &&
          node.parent.parent.properties[0] === node.parent &&
          !activeSnapshots.has(node) &&
          (node.getSourceFile().flags & ts.NodeFlags.JavaScriptFile) !== 0 &&
          (checker.getTypeAtLocation(node).flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) !== 0 &&
          canRecoverInferredReceiver(node)
        ) {
          activeSnapshots.add(node)
          try {
            const values = sourceProof(() => session.precedingCallerOwnFieldValuesOf(node))
            if (values?.length) {
              const layouts = exactSlotAdditionsOf(values, null, typeOf(checker.getUndefinedType()))
              if (layouts?.size) return join([...layouts])
            }
          } finally {
            activeSnapshots.delete(node)
          }
        }
        const selected = guardedConstructedReceiverReadAt(node)
        if (selected !== null) return selected
        const ordinary = ordinaryNamedDataReadAt(node)
        if (ordinary !== null) return ordinary.type
      }
      const key = keyOf(node)
      if (key === null || !writes.has(key)) return null
      const member = checker.getPropertyOfType(checker.getTypeAtLocation(node.expression), key)
      if (member?.declarations?.some((declaration) => !ts.isPropertySignature(declaration) && !isDataDeclaration(declaration))) return null
      const observedRoots = receiverOriginsOf(node.expression)
      if (observedRoots === null || observedRoots.length === 0) return null
      const inferredReceiver =
        ts.isPropertyAccessExpression(node) &&
        !ts.isPropertyAccessChain(node) &&
        (node.getSourceFile().flags & ts.NodeFlags.JavaScriptFile) !== 0 &&
        (checker.getTypeAtLocation(node.expression).flags & ts.TypeFlags.Any) !== 0 &&
        canRecoverInferredReceiver(node)
      // These alternatives throw on an ordinary property read. Keep them in
      // the receiver's own layout and exclude them only from the Get result.
      const roots = inferredReceiver
        ? observedRoots.filter((root) => root.kind !== ts.SyntaxKind.NullKeyword && !ts.isVoidExpression(root))
        : observedRoots
      const storage: StructuralTypeId[] = []
      let changed = false
      let allInferredSlots = true
      let allCaughtSlots = true
      let constructedReceiver: ts.Type | null = null
      for (const root of roots) {
        if (!ts.isNewExpression(root) && !ts.isObjectLiteralExpression(root)) return null
        const member = checker.getPropertyOfType(checker.getTypeAtLocation(root), key)
        const declaration = member && dataDeclarationOf(member)
        if (!member || !declaration) return null
        const original = checker.getTypeOfSymbolAtLocation(member, root)
        const seed = inferredConstructorSeed(declaration, original)
        if (carriesUnsubstitutedGeneric(checker, original)) return null
        const stated = typeOf(original)
        // Start the owner's layout before asking for a null-initialized
        // literal slot in isolation. A stored record can refer back to this
        // allocation. The mapper must own that recursion while building the
        // record, or the pending slot appears to have only its initializer.
        if (
          ts.isObjectLiteralExpression(root) &&
          ts.isPropertyAssignment(declaration) &&
          declaration.parent === root &&
          declaration.initializer.kind === ts.SyntaxKind.NullKeyword &&
          (root.flags & ts.NodeFlags.JavaScriptFile) !== 0 &&
          !ts.getJSDocType(declaration) &&
          !checker.getContextualType(root)
        )
          read(root)
        const held = storageTypeOf(member, stated)
        const widened = held !== null && roots.length === 1 ? unattributedLayouts.get(declaration) : undefined
        if (widened?.floor === stated && widened.storage === held) constructedReceiver = original
        const caughtSlot = held !== null && caughtSlotLayouts.get(declaration) === held
        allCaughtSlots &&= caughtSlot
        const erased = openType(checker, original) && seed === null
        if (erased && !caughtSlot && (held === null || !closedValueType(held))) return null
        allInferredSlots &&=
          seed !== null ||
          (ts.isObjectLiteralExpression(root) &&
            declaration.parent === root &&
            ts.getJSDocType(declaration) === undefined &&
            (checker.getContextualType(root) === undefined || erased))
        changed ||= held !== null && held !== stated
        storage.push(held ?? stated)
      }
      // The observed public carrier remains a floor too. This exposes actual
      // foreign writes without claiming that a narrower annotation is a
      // runtime guard, or shrinking a deliberately wider public read.
      if (!changed) return null
      // The public floor is the member this copy actually observes. Keep
      // all physical writers, including incompatible aliases, in storage.
      const observed = (ts.isPropertyAccessExpression(node) ? specializedReceiverAt(node) : null) ?? checker.getTypeAtLocation(node)
      const arrayStorage = (id: StructuralTypeId): boolean => {
        if (table.isOpen(id) || !table.reusable(id)) return false
        const shape = table.get(id).shape
        return (
          shape.kind === 'array' ||
          (shape.kind === 'primitive' && (shape.primitive === 'null' || shape.primitive === 'undefined')) ||
          (shape.kind === 'union' && shape.members.every(arrayStorage))
        )
      }
      const readUsesNativeOwners = (): boolean => {
        if (!flow || roots.length === 0 || (!allCaughtSlots && !storage.every(closedValueType))) return false
        if (roots.some(ts.isObjectLiteralExpression)) {
          if (!ts.isPropertyAccessExpression(node)) return false
          const ordinary = sourceProof(() => session.ordinaryNamedDataReadRootsOf(node))
          if (ordinary === null || ordinary.length !== roots.length || ordinary.some(({ root, absent }) => absent || !roots.includes(root)))
            return false
        }
        const owners = new Set<StructuralTypeId>()
        for (const root of roots) {
          const type = checker.getTypeAtLocation(root)
          if (ts.isNewExpression(root)) {
            if (!exactSourceConstructionOf(checker, flow, root)) return false
          } else {
            const declaration = checker.getPropertyOfType(type, key)?.valueDeclaration
            if (!declaration || !ts.isPropertyAssignment(declaration) || declaration.parent !== root) return false
          }
          owners.add(typeOf(type))
        }
        const admittedOwners = new Set<StructuralTypeId>()
        const collect = (id: StructuralTypeId): boolean => {
          if (table.isOpen(id) || !table.reusable(id)) return false
          const shape = table.get(id).shape
          if (shape.kind === 'union') return shape.members.every(collect)
          if (shape.kind === 'primitive' && (shape.primitive === 'null' || shape.primitive === 'undefined')) return true
          if (!owners.has(id) || (shape.kind !== 'object' && shape.kind !== 'declared' && shape.kind !== 'class-instance')) return false
          admittedOwners.add(id)
          return true
        }
        // A typed source proof already mapped the receiver's storage. Use
        // that same allocation's inferred field instead of introducing a
        // box because the checker still sees the receiver as Any.
        return collect(read(node.expression)) && owners.size === admittedOwners.size
      }
      if (
        allCaughtSlots &&
        ts.isPropertyAccessExpression(node) &&
        !ts.isPropertyAccessChain(node) &&
        canRecoverInferredReceiver(node) &&
        roots.every(ts.isNewExpression) &&
        readUsesNativeOwners()
      )
        return join(storage)
      // An inferred JS slot may have a checker read of `any`
      // after an assignment. A closed slot's actual writes already state
      // that read's value domain. A declared member view still supplies
      // its own floor above and an explicit any receiver retains it here.
      if (
        allInferredSlots &&
        (member === undefined ||
          member.declarations?.every((declaration) => isDataDeclaration(declaration) && ts.getJSDocType(declaration) === undefined) ===
            true) &&
        (node.getSourceFile().flags & ts.NodeFlags.JavaScriptFile) !== 0 &&
        (observed.flags & ts.TypeFlags.Any) !== 0 &&
        ((checker.getTypeAtLocation(node.expression).flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) === 0 ||
          (inferredReceiver && ((roots.every(ts.isNewExpression) && storage.every(arrayStorage)) || readUsesNativeOwners()))) &&
        roots.every(
          (root) =>
            (ts.isObjectLiteralExpression(root) || ts.isNewExpression(root)) &&
            sourceProof(() => session.memberValuesOf(root, key)) !== null
        )
      )
        return join(storage)
      if (inferredReceiver && roots.length !== observedRoots.length) return null
      if (ts.isPropertyAccessExpression(node) && !ts.isPropertyAccessChain(node) && ts.isIdentifier(node.expression)) {
        const receiver = parameterReceiverAt(node.expression)
        const declared = receiver && checker.getPropertyOfType(receiver, key)
        const declaration = declared && dataDeclarationOf(declared)
        const dictionary =
          declaration && (ts.getJSDocType(declaration) || (ts.isPropertyDeclaration(declaration) && declaration.type))
            ? checker.getTypeOfSymbol(declared)
            : null
        const index = dictionary && dictionaryArmIndexOf(checker, dictionary)
        if (dictionary && index && !openType(checker, index.value)) {
          // A compatible subclass initializer can use the documented table's
          // carrier. Authenticate every original slot value before discarding
          // the checker-only Any and narrower initializer layouts.
          const fits = sourceProof(() =>
            roots.every((root) => {
              if (!ts.isNewExpression(root) && !ts.isObjectLiteralExpression(root)) return false
              const values = session.memberValuesOf(root, key)
              return !!values?.length && values.every((value) => isCompatibleDictionaryLiteral(checker, value, dictionary))
            })
          )
          if (fits) return typeOf(dictionary)
        }
      }
      const readType = typeOf(observed)
      const result = join([readType, ...storage])
      if (constructedReceiver && readType !== result && closedValueType(result) && !observed.isUnionOrIntersection()) {
        // The layout also reserves space for structurally compatible writes
        // whose receiver could not be attributed to an allocation. At a
        // typed numeric comparison, ask the Get for its checked number
        // result just as an intervening numeric local would. Keep genuine
        // union reads and all writes in their full storage domain.
        const use = node.parent
        if (
          (observed.flags & ts.TypeFlags.Number) !== 0 &&
          typeOf(constructedReceiver) === readType &&
          ts.isBinaryExpression(use) &&
          (use.operatorToken.kind === ts.SyntaxKind.LessThanToken ||
            use.operatorToken.kind === ts.SyntaxKind.LessThanEqualsToken ||
            use.operatorToken.kind === ts.SyntaxKind.GreaterThanToken ||
            use.operatorToken.kind === ts.SyntaxKind.GreaterThanEqualsToken) &&
          (checker.getTypeAtLocation(use.left === node ? use.right : use.left).flags & ts.TypeFlags.NumberLike) !== 0
        )
          return readType
        const symbol = observed.getSymbol()
        if (checker.isArrayType(observed) && typeOf(constructedReceiver) === readType)
          constructedReceivers.set(node, { storage: result, receiver: readType, indexed: true })
        else if (symbol && (symbol.flags & ts.SymbolFlags.Class) !== 0 && typeOf(constructedReceiver) === readType)
          constructedReceivers.set(node, { storage: result, receiver: readType, indexed: false })
        // A declared view can admit a wider backing buffer than its own
        // constructor creates. Require the exact lib view and assignment.
        else if (
          symbol &&
          constructedReceiver.getSymbol() === symbol &&
          typedArrayInstanceInterfaceNames.includes(symbol.name) &&
          symbol.declarations?.some((declaration) => declaration.getSourceFile().hasNoDefaultLib) &&
          isStandardInterfaceType(checker, node, symbol.name, observed) &&
          checker.isTypeAssignableTo(constructedReceiver, observed)
        )
          constructedReceivers.set(node, { storage: result, receiver: readType, indexed: true })
      }
      return result
    }
  }
}
