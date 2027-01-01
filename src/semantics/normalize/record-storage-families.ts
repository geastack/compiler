import ts from '#typescript'
import { recordWithOptionalExtras } from './field-bindings.js'
import { inheritedAccessorOfAssignment } from '../inherited-accessor.js'
import type { ValueFlowIndex } from './flow/model.js'
import { functionLocalBindingWritesAreComplete } from './flow/value-provenance.js'
import type { ParameterBindingCensus } from './parameter-bindings.js'
import { readsStatedDynamicValue } from './stated-dynamic-value.js'

interface OriginalDataMembers {
  readonly literal: ts.ObjectLiteralExpression
  readonly members: ReadonlyMap<ts.Symbol, ts.Symbol>
}

const isPlainNamedLiteralDataMember = (
  member: ts.ObjectLiteralElementLike
): member is (ts.PropertyAssignment & { readonly name: ts.Identifier }) | ts.ShorthandPropertyAssignment =>
  member.name !== undefined &&
  ts.isIdentifier(member.name) &&
  member.name.text !== '__proto__' &&
  (ts.isPropertyAssignment(member) || (ts.isShorthandPropertyAssignment(member) && !member.objectAssignmentInitializer))

export type RecordStorageFamilies = ((type: ts.Type) => ts.Type) & {
  readonly otherInitializersOf: (member: ts.Symbol) => readonly ts.Identifier[]
  readonly otherDataMembersOf: (member: ts.Symbol) => readonly ts.Symbol[]
  readonly originalDataMembersOf: (type: ts.Type) => OriginalDataMembers | null
}

/**
 * Assignment-connected structural records share storage, including records
 * reached through array/tuple views. Select a declared wider shape only when
 * it retains every source field and the checker proves assignability. This
 * happens before layout; copying array elements at the store breaks aliases.
 * The settled value-flow inventory is the only source of connection edges.
 */
export const recordStorageFamilies = (
  checker: ts.TypeChecker,
  flow: ValueFlowIndex | undefined,
  parameters: ParameterBindingCensus
): RecordStorageFamilies => {
  const parents = new Map<ts.Type, ts.Type>()
  // Fresh and widened views of a literal share its symbol, although the
  // checker gives them distinct Type objects. They still name one allocation.
  const symbolParents = new Map<ts.Symbol, ts.Type>()
  // Except a literal whose own type is a union: `{ ...capability, materializer }`
  // over a `static | atom` capability is one symbol for one object per spread
  // arm, and sharing the symbol's parent sent the `static` arm to the record
  // the `atom` arm adopted -- every such literal then allocated as the `atom`
  // layout and entered the union under the `atom` tag whatever its kind.
  const viewsShareSymbol = new Map<ts.Symbol, boolean>()
  const sharedSymbolOf = (type: ts.Type): ts.Symbol | undefined => {
    const symbol = type.getSymbol()
    if (!symbol) return undefined
    let shares = viewsShareSymbol.get(symbol)
    if (shares === undefined) {
      const declaration = symbol.declarations?.[0]
      shares = !(declaration && ts.isObjectLiteralExpression(declaration) && checker.getTypeAtLocation(declaration).isUnion())
      viewsShareSymbol.set(symbol, shares)
    }
    return shares ? symbol : undefined
  }
  const root = (type: ts.Type): ts.Type => {
    const symbol = sharedSymbolOf(type)
    const parent = parents.get(type) ?? (symbol ? symbolParents.get(symbol) : undefined)
    if (!parent || parent === type) return type
    const result = root(parent)
    parents.set(type, result)
    return result
  }
  const plain = (type: ts.Type): boolean => {
    if (type.aliasTypeArguments?.length || ((type as ts.ObjectType).objectFlags & ts.ObjectFlags.Reference) !== 0) return false
    if (!(type.flags & ts.TypeFlags.Object) || type.isClassOrInterface() || checker.isArrayType(type) || checker.isTupleType(type))
      return false
    if (type.getCallSignatures().length || type.getConstructSignatures().length || checker.getIndexInfosOfType(type).length) return false
    const properties = type.getProperties()
    return properties.length > 0 && properties.every((p) => (p.flags & ts.SymbolFlags.Property) !== 0)
  }
  const elements = (type: ts.Type): readonly ts.Type[] | null =>
    checker.isTupleType(type)
      ? checker.getTypeArguments(type as ts.TypeReference)
      : checker.isArrayType(type)
        ? [checker.getIndexTypeOfType(type, ts.IndexKind.Number)!]
        : null
  const memberStorageType = (symbol: ts.Symbol): ts.Type => {
    const raw = checker.getTypeOfSymbol(symbol)
    const field = symbol.valueDeclaration ?? symbol.declarations?.[0]
    if (
      (raw.flags & ts.TypeFlags.Any) === 0 ||
      !field ||
      !ts.isPropertyAssignment(field) ||
      (field.flags & ts.NodeFlags.JavaScriptFile) === 0 ||
      ts.getJSDocType(field) ||
      readsStatedDynamicValue(parameters.statedTypeAt, field.initializer)
    )
      return raw
    // The inferred initializer can already have a native carrier even
    // though its checker property is Any. Use that carrier before merging
    // aliases, or a later layout walk can hide an incompatible literal arm.
    const inferred = parameters.typeAt(field.initializer)
    return inferred && (inferred.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) === 0 ? inferred : raw
  }
  // The holder's slot must give back what the source view declares, not
  // merely accept it: a read through the source view is the slot's value
  // narrowed by absence, and a literal reads back as its own primitive. A
  // slot typed by a looser record -- `{ element?: { kind: string } }` holding
  // a union arm's `element: Rep` -- accepts every arm yet has dropped the
  // rest of `Rep`, so the source view's own field read would need a
  // conversion from the looser record back to the union, which cannot exist.
  const givesBack = (to: ts.Type, property: ts.Symbol): boolean => {
    const slot = to.getProperty(property.name)
    if (!slot) return false
    const declared = checker.getBaseTypeOfLiteralType(memberStorageType(property))
    const held = memberStorageType(slot)
    const arms = held.isUnion() ? held.types : [held]
    // An absent arm -- `undefined`, or the `null` a nullable slot holds -- is
    // the absence the view's read already answers, not a value to give back.
    return arms.every(
      (arm) => (arm.flags & (ts.TypeFlags.Undefined | ts.TypeFlags.Null)) !== 0 || checker.isTypeAssignableTo(arm, declared)
    )
  }
  const retains = (from: ts.Type, to: ts.Type): boolean => {
    const keys = new Set(to.getProperties().map((p) => p.name))
    return (
      from.getProperties().every((p) => keys.has(p.name)) &&
      checker.isTypeAssignableTo(from, to) &&
      from.getProperties().every((p) => givesBack(to, p))
    )
  }
  const adopt = (from: ts.Type, to: ts.Type): void => {
    parents.set(from, to)
    const symbol = sharedSymbolOf(from)
    if (symbol && symbol !== to.getSymbol()) symbolParents.set(symbol, to)
  }
  const pairs = new Map<ts.Type, Set<ts.Type>>()
  const dictionaryOfEntry = new Map<ts.Type, ts.Type>()
  // A dictionary built from named slots stores the same objects as the
  // source record. A write through its entry type must still reach a slot
  // originally inferred from a narrower initializer. Adopt only an exact
  // data layout where the old payload is a complete arm of the new slot:
  // its read can then select that arm without rebuilding a nested value.
  const connectDictionaryValues = (source: ts.Type, target: ts.Type, mode: 'table' | 'entry' = 'table'): void => {
    if (target.getProperties().length) return
    const indexed = checker.getIndexTypeOfType(target, ts.IndexKind.String)
    if (!indexed) return
    const entry = root(indexed)
    if (!plain(source)) {
      // Spreading a table with both named entries and a string index
      // preserves the named objects as well as the index signature.
      if (mode !== 'table' || source.isClass() || !source.getProperties().length) return
      const sourceIndex = checker.getIndexTypeOfType(source, ts.IndexKind.String)
      if (!sourceIndex || root(sourceIndex) !== entry || source.getProperties().some((field) => !(field.flags & ts.SymbolFlags.Property)))
        return
    }
    if (
      !(entry.flags & ts.TypeFlags.Object) ||
      entry.isClass() ||
      entry.getCallSignatures().length ||
      entry.getConstructSignatures().length ||
      checker.getIndexInfosOfType(entry).length
    )
      return
    const slots = entry.getProperties()
    if (
      !slots.length ||
      !slots.every((slot) => slot.valueDeclaration && ts.isPropertySignature(slot.valueDeclaration) && !slot.valueDeclaration.questionToken)
    )
      return
    for (const input of mode === 'entry' ? [source] : source.getProperties().map(memberStorageType)) {
      const literalType = root(input)
      if (literalType === entry || !plain(literalType) || literalType.getProperties().length !== slots.length) continue
      const symbol = sharedSymbolOf(literalType)
      const literal = symbol?.declarations?.[0]
      if (!symbol || !literal) continue
      const inferred = ts.isObjectLiteralExpression(literal) && literal.properties.every(isPlainNamedLiteralDataMember)
      const declared =
        ts.isTypeLiteralNode(literal) &&
        literal.members.every((member) => ts.isPropertySignature(member) && !member.questionToken && ts.isIdentifier(member.name))
      if (!inferred && !declared) continue
      const matches = slots.every((slot) => {
        const field = literalType.getProperty(slot.name)
        if (!field) return false
        const original = checker.getBaseTypeOfLiteralType(memberStorageType(field))
        const storage = memberStorageType(slot)
        // The checker represents boolean as the union of true and false.
        const arms = original.isUnion() ? original.types : [original]
        return storage.isUnion() && arms.every((arm) => storage.types.includes(arm))
      })
      if (!matches || !checker.isTypeAssignableTo(literalType, entry)) continue
      dictionaryOfEntry.set(entry, target)
      parents.set(literalType, entry)
      // Only fresh/regular pairs of a literal need the common symbol.
      // Distinct instantiations of a type literal may share a declaration.
      if (inferred) symbolParents.set(symbol, entry)
    }
  }
  const connect = (source: ts.Type, target: ts.Type, depth = 0): void => {
    source = root(source)
    target = root(target)
    if (source === target || depth > 8) return
    const seen = pairs.get(source) ?? new Set<ts.Type>()
    if (seen.has(target)) return
    seen.add(target)
    pairs.set(source, seen)
    if (source.isUnion()) {
      for (const arm of source.types) connect(arm, target, depth + 1)
      return
    }
    if (target.isUnion()) {
      const array = elements(source) !== null
      const matches = target.types.filter((arm) => (elements(arm) !== null) === array && checker.isTypeAssignableTo(source, arm))
      if (matches.length === 1) connect(source, matches[0]!, depth + 1)
      return
    }
    const fromElements = elements(source),
      toElements = elements(target)
    if (fromElements && toElements) {
      for (const from of fromElements) for (const to of toElements) connect(from, to, depth + 1)
      return
    }
    if (!plain(source) || !plain(target)) {
      if (target.flags & ts.TypeFlags.Object) connectDictionaryValues(source, target)
      return
    }
    if (retains(source, target)) adopt(source, target)
    // A return or narrowed read can describe a stricter view of an already
    // wider physical holder. Keep that holder; do not drop its optional slots.
    else if (retains(target, source)) adopt(target, source)
  }
  const typeAt = (node: ts.Node): ts.Type => parameters.typeAt(node) ?? checker.getTypeAtLocation(node)
  // An inline dictionary in a call or nested initializer can have no
  // separate variable binding. Its contextual type describes the table
  // that receives these shared entries.
  for (const spread of flow?.objectSpreads ?? []) {
    const target = checker.getContextualType(spread.parent)
    if (target) connectDictionaryValues(typeAt(spread.expression), checker.getNonNullableType(target))
  }
  for (const write of flow?.allWrites ?? []) {
    // Both a named insert and an indexed insert put the original object in
    // the same entry slot. Include these edges even when no entire table
    // ever crosses a declaration or parameter boundary.
    if (
      write.value &&
      write.naming &&
      (write.slot === 'member' || write.slot === 'element') &&
      (write.edge === 'property-assignment' || write.edge === 'index-assignment')
    ) {
      connectDictionaryValues(typeAt(write.value), typeAt(write.naming), 'entry')
      continue
    }
    // Object.assign copies each member reference, just like a spread into
    // the same declared dictionary, while retaining the outer target.
    if (write.edge === 'object-assign' && write.value && write.naming) {
      connectDictionaryValues(typeAt(write.value), typeAt(write.naming))
      continue
    }
    if (!write.value || write.slot !== 'whole') continue
    const declaration = write.target.declaration
    let target: ts.Type | null = null
    if (write.edge === 'return' && declaration && ts.isFunctionLike(declaration)) {
      const signature = checker.getSignatureFromDeclaration(declaration)
      if (signature) target = checker.getReturnTypeOfSignature(signature)
    } else if (write.naming) {
      const symbol = write.target.nameSymbol ?? write.target.symbol
      const member = symbol ? (inheritedAccessorOfAssignment(checker, symbol) ?? symbol) : null
      const setter = member?.declarations?.find(ts.isSetAccessorDeclaration)
      target = setter?.parameters[0] ? typeAt(setter.parameters[0]) : typeAt(write.naming)
    }
    if (target) connect(typeAt(write.value), target)
  }
  // A parameter may expose a subset of a table's named entries without
  // an index signature. The subset is a view, not a second allocation.
  // Follow the same named slot only after collecting dictionary crossings,
  // so an earlier call sees the same layout as a later spread.
  if (dictionaryOfEntry.size) {
    for (const [source, targets] of pairs) {
      if (!plain(source)) continue
      for (const target of targets) {
        const declaration = target.getSymbol()?.declarations?.[0]
        if (!declaration || !ts.isTypeLiteralNode(declaration) || !ts.isParameter(declaration.parent) || !plain(target)) continue
        for (const field of target.getProperties()) {
          const actual = source.getProperty(field.name)
          if (!actual) continue
          const held = memberStorageType(actual)
          const dictionary = dictionaryOfEntry.get(root(held))
          if (!dictionary) continue
          const view = memberStorageType(field)
          if (checker.isTypeAssignableTo(held, view)) connectDictionaryValues(view, dictionary, 'entry')
        }
      }
    }
  }
  // The checker can absorb a richer array into the fallback's narrower
  // element type at ?? before either reaches a readonly parameter. Join
  // their storage here, while both actual allocation types are visible.
  const elementOf = (type: ts.Type) => {
    const array = checker.getNonNullableType(type)
    if (!checker.isArrayType(array)) return
    const item = checker.getIndexTypeOfType(array, ts.IndexKind.Number)
    if (
      !item ||
      !(item.flags & ts.TypeFlags.Object) ||
      item.isClass() ||
      item.isIntersection() ||
      item.aliasTypeArguments?.length ||
      item.getCallSignatures().length ||
      item.getConstructSignatures().length ||
      checker.getIndexInfosOfType(item).length ||
      !item.getProperties().length ||
      !item.getProperties().every((p) => p.flags & ts.SymbolFlags.Property)
    )
      return
    return item
  }
  for (const site of flow?.calls ?? []) {
    const args = site.call.arguments
    if (!args) continue
    for (const arg of args) {
      if (!ts.isIdentifier(arg)) continue
      const decl = checker.getSymbolAtLocation(arg)?.valueDeclaration
      if (!decl || !ts.isVariableDeclaration(decl) || !(decl.parent.flags & ts.NodeFlags.Const)) continue
      const expr = decl.initializer
      if (!expr || !ts.isBinaryExpression(expr) || expr.operatorToken.kind !== ts.SyntaxKind.QuestionQuestionToken) continue
      const context = checker.getContextualType(arg)
      if (!context || checker.getNonNullableType(context).getSymbol()?.name !== 'ReadonlyArray') continue
      const view = elementOf(context),
        rich = elementOf(typeAt(expr.left)),
        fallback = elementOf(typeAt(expr.right))
      if (!view || !rich || !fallback || rich === fallback || !rich.isClassOrInterface() || !view.isClassOrInterface() || !plain(fallback))
        continue
      if (
        !checker.isTypeAssignableTo(rich, view) ||
        !checker.isTypeAssignableTo(fallback, view) ||
        !fallback.getProperties().every((p) => view.getProperty(p.name) && rich.getProperty(p.name)) ||
        !view.getProperties().every((p) => rich.getProperty(p.name))
      )
        continue
      if ([rich, fallback, view].some((t) => root(t) !== t)) continue
      const storage = recordWithOptionalExtras(checker, view, rich)
      if (!storage || ![rich, fallback, view].every((type) => retains(type, storage))) continue
      for (const type of [rich, fallback, view]) {
        if (type === storage) continue
        adopt(type, storage)
      }
    }
  }
  let initializers: Map<ts.Symbol, Set<ts.Identifier>> | undefined
  const dataMembers = new Map<ts.Declaration, Set<ts.Symbol>>()
  const inferredDataContext = (literal: ts.ObjectLiteralExpression): boolean => {
    const context = checker.getContextualType(literal)
    if (!context) return true
    const store = literal.parent
    return (
      (context.flags & ts.TypeFlags.Any) !== 0 &&
      ts.isBinaryExpression(store) &&
      store.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      store.right === literal &&
      ts.isPropertyAccessExpression(store.left) &&
      !ts.isPropertyAccessChain(store.left) &&
      !ts.getJSDocType(literal) &&
      !ts.getJSDocType(store.left) &&
      !readsStatedDynamicValue(parameters.statedTypeAt, store.left)
    )
  }
  const indexFamilyMembers = (): void => {
    if (!initializers) {
      initializers = new Map()
      // Canonicalization retains one layout, so the member declarations of
      // the other allocations no longer reach layout inference on their own.
      for (const [symbol, parent] of symbolParents) {
        const literal = symbol.valueDeclaration ?? symbol.declarations?.[0]
        if (!literal || !ts.isObjectLiteralExpression(literal) || !(literal.flags & ts.NodeFlags.JavaScriptFile)) continue
        const storage = root(parent)
        const contextual = checker.getContextualType(literal)
        if (contextual && !(contextual.flags & ts.TypeFlags.Any)) {
          // A reassignment can receive a contextual type from the local's
          // inferred storage. That view does not impose a declared boundary.
          const assignment = literal.parent
          if (
            !flow ||
            !ts.isBinaryExpression(assignment) ||
            assignment.operatorToken.kind !== ts.SyntaxKind.EqualsToken ||
            assignment.right !== literal ||
            !ts.isIdentifier(assignment.left) ||
            root(contextual) !== storage
          )
            continue
          const local = flow.targetOf(assignment.left)?.declaration
          if (
            !local ||
            !ts.isVariableDeclaration(local) ||
            local.type ||
            ts.getJSDocType(local) ||
            !functionLocalBindingWritesAreComplete(flow, local)
          )
            continue
        }
        for (const property of literal.properties) {
          if (!ts.isPropertyAssignment(property) || ts.getJSDocType(property)) continue
          const ownMember = checker.getSymbolAtLocation(property.name)
          const slot = ownMember && storage.getProperty(ownMember.name)
          if (!slot || slot === ownMember) continue
          if (ts.isIdentifier(property.initializer)) {
            const writes = initializers.get(slot) ?? new Set<ts.Identifier>()
            writes.add(property.initializer)
            initializers.set(slot, writes)
          }
          const anchor = slot.valueDeclaration
          if (
            (ts.isIdentifier(property.name) || ts.isStringLiteralLike(property.name)) &&
            property.name.text !== '__proto__' &&
            ownMember?.declarations?.length === 1 &&
            ownMember.declarations[0] === property &&
            anchor &&
            anchor !== property &&
            ts.isPropertyAssignment(anchor) &&
            ts.isObjectLiteralExpression(anchor.parent) &&
            (anchor.flags & ts.NodeFlags.JavaScriptFile) !== 0 &&
            inferredDataContext(anchor.parent) &&
            !ts.getJSDocType(anchor)
          ) {
            const siblings = dataMembers.get(anchor) ?? new Set<ts.Symbol>()
            siblings.add(ownMember)
            dataMembers.set(anchor, siblings)
          }
        }
      }
    }
  }
  const otherInitializersOf = (member: ts.Symbol): readonly ts.Identifier[] => {
    indexFamilyMembers()
    return [...(initializers?.get(member) ?? [])]
  }
  const otherDataMembersOf = (member: ts.Symbol): readonly ts.Symbol[] => {
    indexFamilyMembers()
    const declaration = member.valueDeclaration
    return declaration ? [...(dataMembers.get(declaration) ?? [])] : []
  }
  const literalLayouts = new WeakMap<ts.Type, ts.Type>()
  const originalLiteralTypes = new WeakMap<ts.ObjectLiteralExpression, ts.Type>()
  const originalDataMembers = new WeakMap<ts.Type, OriginalDataMembers | null>()
  const originalDataMembersOf = (type: ts.Type): OriginalDataMembers | null => {
    const known = originalDataMembers.get(type)
    if (known !== undefined) return known
    const resolve = (): OriginalDataMembers | null => {
      if (!flow || !(type.flags & ts.TypeFlags.Object) || type.aliasSymbol || !plain(type)) return null
      const owner = type.getSymbol()
      const literal = owner?.valueDeclaration ?? owner?.declarations?.[0]
      if (!literal || !ts.isObjectLiteralExpression(literal) || !(literal.flags & ts.NodeFlags.JavaScriptFile)) return null
      if (owner?.declarations?.some((declaration) => declaration !== literal)) return null
      const context = checker.getContextualType(literal)
      if (context && (context.flags & ts.TypeFlags.Any) === 0) return null
      const properties = type.getProperties()
      if (properties.length !== literal.properties.length) return null
      const result = new Map<ts.Symbol, ts.Symbol>()
      for (const [index, property] of literal.properties.entries()) {
        const view = properties[index]!
        if (
          !isPlainNamedLiteralDataMember(property) ||
          ts.getJSDocType(property) ||
          property.name.text !== view.name ||
          view.declarations?.some((declaration) => declaration !== property)
        )
          return null
        const original = checker.getSymbolAtLocation(property.name)
        if (
          !original ||
          original.declarations?.length !== 1 ||
          original.declarations[0] !== property ||
          (view.flags & ~ts.SymbolFlags.Transient) !== (original.flags & ~ts.SymbolFlags.Transient) ||
          checker.getTypeOfSymbol(view) !== checker.getTypeOfSymbol(original)
        )
          return null
        result.set(view, original)
      }
      return { literal, members: result }
    }
    const resolved = resolve()
    originalDataMembers.set(type, resolved)
    return resolved
  }
  const sourceLiteralLayoutOf = (type: ts.Type): ts.Type => {
    if (!flow || !(type.flags & ts.TypeFlags.Object) || type.aliasSymbol) return type
    const known = literalLayouts.get(type)
    if (known) return known
    const symbol = type.getSymbol()
    const literal = symbol?.valueDeclaration ?? symbol?.declarations?.[0]
    let result = type
    if (
      literal &&
      ts.isObjectLiteralExpression(literal) &&
      (literal.flags & ts.NodeFlags.JavaScriptFile) !== 0 &&
      literal.properties.every(isPlainNamedLiteralDataMember) &&
      literal.properties.some(
        (member) => ts.isPropertyAssignment(member) && member.initializer.kind === ts.SyntaxKind.NullKeyword && !ts.getJSDocType(member)
      )
    ) {
      let original = originalLiteralTypes.get(literal)
      if (!original) {
        original = checker.getTypeAtLocation(literal)
        originalLiteralTypes.set(literal, original)
      }
      const adopted = root(original)
      const context = checker.getContextualType(literal)
      // The checker builds fresh and regular views of the same anonymous
      // literal. If both describe the original own slots exactly, they
      // must re-enter the same layout walk while a recursive slot is open.
      // Otherwise the parallel view can freeze the slot at its initializer.
      if (
        original !== type &&
        (!context || (context.flags & ts.TypeFlags.Any) !== 0) &&
        original.getSymbol() === symbol &&
        // The literal view cannot redirect a canonical family representative
        // back to a child that already leads to this representative.
        adopted === original &&
        plain(type) &&
        plain(original) &&
        type.getProperties().length === original.getProperties().length &&
        type.getProperties().every((member) => {
          const own = original.getProperty(member.name)
          return (
            own !== undefined &&
            member.flags === own.flags &&
            member.valueDeclaration === own.valueDeclaration &&
            checker.getTypeOfSymbol(member) === checker.getTypeOfSymbol(own)
          )
        })
      )
        result = original
    }
    literalLayouts.set(type, result)
    return result
  }
  return Object.assign((type: ts.Type) => sourceLiteralLayoutOf(root(type)), {
    otherInitializersOf,
    otherDataMembersOf,
    originalDataMembersOf
  })
}
