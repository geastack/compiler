import ts from '#typescript'
import { checkerUnionOf } from '../checker-union.js'
import type { StructuralTypeId } from '../../identity/ids.js'
import type { StructuralShape } from '../model/structural-types.js'
import type { StructuralTypeTable } from '../model/structural-type-table.js'
import type { CollectionBindingCensus, CollectionTypeArguments } from './collection-bindings.js'
import { bagShapeTypeAt, type ObjectBagCensus } from './object-bag-bindings.js'
import { isGlobalObjectConstructor, isStandardGlobalValue, isStandardInterfaceType } from './derived-expression-type.js'

/** Transport an inferred mutable array's existing storage through a source result. */
export const inferredArrayResultTypeAt = (
  checker: ts.TypeChecker,
  table: StructuralTypeTable,
  storageAt: (node: ts.Node) => StructuralTypeId | null,
  initializedStorageAt: (node: ts.Node) => StructuralTypeId | null,
  typeOf: (type: ts.Type) => StructuralTypeId,
  inferredResult: ts.Type | null,
  node: ts.Node
): StructuralTypeId | null => {
  if (
    !ts.isFunctionDeclaration(node) ||
    !node.body ||
    node.type ||
    node.typeParameters ||
    node.asteriskToken ||
    node.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.AsyncKeyword) ||
    (node.getSourceFile().flags & ts.NodeFlags.JavaScriptFile) === 0 ||
    ts.getJSDocReturnType(node) ||
    ts.getJSDocType(node)
  )
    return null
  const signature = checker.getSignatureFromDeclaration(node)
  if (!signature) return null
  const raw = inferredResult ?? checker.getReturnTypeOfSignature(signature)
  const absence = ts.TypeFlags.Null | ts.TypeFlags.Undefined
  const arms = raw.isUnion() ? raw.types : [raw]
  const arrays = arms.filter((arm) => (arm.flags & absence) === 0)
  if (arrays.length !== 1) return null
  const [present] = arrays
  const element = checker.isArrayType(present!) ? checker.getIndexTypeOfType(present!, ts.IndexKind.Number) : undefined
  const erased = (present!.flags & ts.TypeFlags.Any) !== 0 || (element !== undefined && (element.flags & ts.TypeFlags.Any) !== 0)
  if (!erased && (!element || (element.flags & ts.TypeFlags.Never) === 0)) return null

  let array: StructuralTypeId | undefined
  const results = new Set(arms.filter((arm) => (arm.flags & absence) !== 0).map(typeOf))
  const visit = (child: ts.Node): true | undefined => {
    if (ts.isFunctionLike(child) || ts.isClassLike(child)) return undefined
    if (!ts.isReturnStatement(child)) return ts.forEachChild(child, visit)
    if (!child.expression) return true
    let value = child.expression
    while (ts.isParenthesizedExpression(value)) value = value.expression
    // A directly returned empty literal has no earlier owner or element
    // layout. It can be allocated in the array carrier of the other returns.
    if (ts.isArrayLiteralExpression(value) && value.elements.length === 0) return undefined
    const type = checker.getTypeAtLocation(value)
    if ((type.flags & absence) !== 0) {
      results.add(typeOf(type))
      return undefined
    }
    if (!ts.isIdentifier(value) && !ts.isPropertyAccessExpression(value) && !ts.isArrayLiteralExpression(value)) return true
    // An erased checker signature needs the whole initialized family proof.
    // A proposed element type alone cannot retarget an existing mutable array.
    const storage = (erased ? initializedStorageAt : storageAt)(value)
    if (storage === null) return true
    const shape = table.get(storage).shape
    const members = shape.kind === 'union' ? shape.members : [storage]
    for (const member of members) {
      const arm = table.get(member).shape
      if (arm.kind === 'array' && !arm.readonly) {
        if (array !== undefined && array !== member) return true
        array = member
      } else if (arm.kind !== 'primitive' || (arm.primitive !== 'null' && arm.primitive !== 'undefined')) return true
      results.add(member)
    }
    return undefined
  }
  if (ts.forEachChild(node.body, visit) || array === undefined) return null
  return results.size === 1 ? array : table.intern({ kind: 'union', members: [...results] })
}

/**
 * `never[]` IS NOT A TYPE THE PROGRAM ASKED FOR.
 *
 * `this.children = []` and `state.probe = []` type as `never[]`, and TS's
 * evolving-array widening does not cross a function boundary -- so the class
 * instances the program pushes into `state.probe` one line later never
 * reach the cell's type, and every read of it derives a carrier for a value
 * that cannot exist. `collection-bindings.ts` already answers what the writes
 * actually produce; this is the one place its answer enters the type system.
 *
 * Wired here rather than in `typeOf` because the answer is keyed by NODE:
 * `typeOf` receives a `ts.Type`, and every `never[]` in the program is the
 * SAME checker type object regardless of which cell it came from. Only the
 * node says which array this is.
 *
 * `checker.createArrayType` is checker-internal, so there is no `T[]`
 * `ts.Type` to hand back -- and none is needed. This compiler's own `array`
 * shape is what the pipeline consumes, and interning it directly from the
 * element's structural id is both shorter and free of a synthesized checker
 * type nothing else would recognise.
 *
 * ⛔ This is NOT the reachability question. A `never` here is TypeScript's
 * mis-inference, not a proof of anything -- a `state.probe[ i ].set( 0, 0, 0 )`
 * in a per-frame update loop is unconditional and runs every time. Marking such
 * an operand unreachable was tried and miscompiled live code. Correcting the
 * ELEMENT TYPE is the opposite move: it gives that line the carrier it always
 * needed instead of declaring it dead.
 */
/**
 * An empty array literal whose element type nothing states -- `const r = []`
 * with no annotation, no contextual type, and no write this census could
 * resolve.
 *
 * The checker calls such a literal `never[]`, and `representation/primitives.ts`
 * gives `never` the same physical nothing as `void`, which `storedCarrier`
 * spells `undefined` in a stored position. So the literal's carrier came out
 * `array-object(undefined)` -- a claim that the array can hold NOTHING -- while
 * the cell it fills and every read of it carry the checker's own evolving
 * `any[]`. Two authorities over one storage, and the compiler had picked the
 * strictly less true one: a helper that does `const r = []`, pushes into it,
 * and returns it is the case, and the conversion the return needed
 * (`array-object(undefined) -> array-object(dynamic)`) can never exist, because
 * a carrier that holds nothing is not a carrier the program's values fit.
 *
 * `never` is what the checker says when it has nothing to say here, not a
 * statement that the array is uninhabited -- the program pushes into it. The
 * honest element for "unstated" is the box, which is also exactly what the
 * checker itself answers at every reference (`any[]`).
 *
 * Gated on `never` alone, and on the literal being genuinely EMPTY. A
 * contextually typed `[]` already has a real element and never reaches here;
 * `Array<undefined>` is a statement, shares the `undefined` element carrier,
 * and must keep it -- an `undefined[]` really can hold `undefined`s, and this
 * must not be the thing that decides it cannot.
 */
/**
 * An array whose element type NOTHING states -- `const r = []` with no
 * annotation, no contextual type, and no write this census could resolve --
 * asked of the same three node shapes `inferredArrayElementAt` answers for.
 *
 * The checker calls such an array `never[]`, and `representation/primitives.ts`
 * gives `never` the same physical nothing as `void`, which `storedCarrier`
 * spells `undefined` in a stored position. So the carrier came out
 * `array-object(undefined)` -- a claim that the array can hold NOTHING -- while
 * the program pushes into it. A helper that builds and returns a list is the
 * case: `const r = []`, `r.push( u )` in a loop, `return r`, and the conversion the
 * return needs (`array-object(undefined) -> array-object(dynamic)`) can never
 * exist, because a carrier that holds nothing is not one the program's values
 * fit. The refusal was right and the carrier was wrong.
 *
 * `never` is what the checker says when it has nothing to say here, not a proof
 * that the array is uninhabited. The honest element for "unstated" is the box --
 * which is also what the checker itself answers at every reference once its own
 * evolving-array widening gives up (`any[]`).
 *
 * Gated on `never` alone. `any` already reaches the box without this;
 * `Array<undefined>` is a statement that shares the `undefined` element carrier
 * and must keep it, since an `undefined[]` really can hold `undefined`s; and a
 * contextually typed `[]` has a real element and never gets here. Asked only
 * after the census has had its say, because an element the census bound is real
 * evidence and outranks this.
 */
/**
 * Whether an empty `[]` is an arm of a merge that STATES its element type.
 *
 * `r.tokens ? r.tokens : []` over `tokens?: SonioxToken[]` is the shape. TS
 * gives the literal no contextual type here -- a conditional arm inherits the
 * conditional's own, and `const tokens = ...` states none -- so the literal
 * types `never[]` and reaches `unstatedNeverArray` looking exactly like the
 * evidence-free `const r = []` that rule was written for. It is not one: the
 * conditional's own type is `SonioxToken[]`, and that IS a statement of what
 * this arm's elements are, made by the expression the arm belongs to rather
 * than by a contextual type. Boxing it puts two authorities over one merge --
 * `array-object(dynamic)` on the arm, `array-object(native-record-ref)` on the
 * merge -- and no load converts between them, so the program certified and was
 * then refused at emission (a whole application file, measured).
 *
 * Refusing to box is the entire fix: `ir/lower-narrow.ts`'s `mergeIncoming`
 * already handles this idiom by name, materializing the empty array in the
 * MERGE's own carrier rather than converting into it -- but it recognises the
 * arm by its element deriving to the physical nothing, which is precisely what
 * the box overwrites. The two rules were each right about a different `[]` and
 * this is the one line that says which is which.
 *
 * Asked of the merge's OWN type, not of a contextual type, and only for a
 * non-`never`/non-`any` element: a merge that is itself unstated (`xs ? xs :
 * []` where `xs` is `any[]`) states nothing this arm could adopt, and falls
 * through to the box exactly as before.
 */
const mergeStatesElement = (checker: ts.TypeChecker, layoutTypeAt: (node: ts.Node) => ts.Type, node: ts.Node): boolean => {
  let arm: ts.Node = node
  while (arm.parent && ts.isParenthesizedExpression(arm.parent)) arm = arm.parent
  const parent = arm.parent
  if (!parent) return false
  const isMergeArm =
    (ts.isConditionalExpression(parent) && (parent.whenTrue === arm || parent.whenFalse === arm)) ||
    (ts.isBinaryExpression(parent) &&
      (parent.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken ||
        parent.operatorToken.kind === ts.SyntaxKind.BarBarToken ||
        parent.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken) &&
      (parent.left === arm || parent.right === arm))
  if (!isMergeArm) return false
  // The off switch exists so both arms of the gate that landed this run
  // against ONE dist -- see this repo's `GEA_BAG_OFF`/`GEA_FLOW_CENSUS_OFF`.
  if (process.env['GEA_MERGE_ARRAY_ELEMENT_OFF']) return false
  const merged = layoutTypeAt(parent)
  if (!checker.isArrayType(merged)) return false
  const [element] = checker.getTypeArguments(merged as ts.TypeReference)
  return element !== undefined && (element.flags & (ts.TypeFlags.Never | ts.TypeFlags.Any)) === 0
}

/**
 * The element an empty `[]` holds when it is the fallback arm of a merge the
 * checker types as the standard `Iterable<T>`.
 *
 * A constructor that walks `items ?? []` over an optional
 * `items?: Iterable<Item>` is the shape. TS gives the literal no
 * contextual type -- a `for`-`of` source has none -- so it types `never[]`,
 * and the merge subtype-reduces `Iterable<Item> | never[]` to the
 * interface. `mergeStatesElement` above reads a stated element only off an
 * ARRAY-typed merge, so this arm fell through to `unstatedNeverArray` and was
 * boxed: `array-object(dynamic)`, for a value whose every element the
 * expression it belongs to states is an `Item`.
 *
 * `Iterable<T>` states the element and nothing about the implementation
 * (`derived-expression-type.ts`'s `containsUnstatedPosition`), and the arm is
 * a FRESH empty array: no other name aliases it, and nothing can push into it
 * through the merge without a cast the checker would see. So `T[]` is exactly
 * what the arm is. An open `T` (`never`, `any`, `unknown`, a type parameter)
 * states nothing, and falls through to the rules below unchanged.
 */
const iterableMergeArmElement = (
  checker: ts.TypeChecker,
  layoutTypeAt: (node: ts.Node) => ts.Type,
  node: ts.ArrayLiteralExpression
): ts.Type | null => {
  if (node.elements.length !== 0) return null
  let arm: ts.Node = node
  while (arm.parent && ts.isParenthesizedExpression(arm.parent)) arm = arm.parent
  const parent = arm.parent
  if (
    !parent ||
    !ts.isBinaryExpression(parent) ||
    parent.right !== arm ||
    (parent.operatorToken.kind !== ts.SyntaxKind.BarBarToken && parent.operatorToken.kind !== ts.SyntaxKind.QuestionQuestionToken)
  )
    return null
  const merged = layoutTypeAt(parent)
  if (!isStandardInterfaceType(checker, parent, 'Iterable', merged)) return null
  const [element] = checker.getTypeArguments(merged as ts.TypeReference)
  if (element === undefined) return null
  const open = ts.TypeFlags.Never | ts.TypeFlags.Any | ts.TypeFlags.Unknown | ts.TypeFlags.TypeParameter
  return (element.flags & open) === 0 ? element : null
}

/**
 * The element an empty `[]` holds when it is the `value` of a data descriptor
 * `Object.defineProperty(target, key, { value: [] })` installs on a member the
 * target's type declares an array.
 *
 * A function that defines a non-enumerable symbol-keyed
 * `[kKeys]?: Array<string>` as `{ value: [], ... }` and then pushes every key
 * it processes into it is the shape. `PropertyDescriptor.value` is `any`, so the literal
 * has no array context and types `never[]`; built as `array-object(undefined)`
 * it is an array the declared `string[]` field cannot take, and the define
 * failed at run time. The member's declaration states the element, and the
 * literal is fresh -- nothing else names it, so nothing else can push a
 * different element into it -- which makes `T[]` exactly what it is.
 */
const definedPropertyArrayElement = (checker: ts.TypeChecker, node: ts.ArrayLiteralExpression): ts.Type | null => {
  if (node.elements.length !== 0) return null
  const outermost = (expression: ts.Node): ts.Node => {
    let current = expression
    while (current.parent && ts.isParenthesizedExpression(current.parent)) current = current.parent
    return current
  }
  const property = outermost(node).parent
  if (!property || !ts.isPropertyAssignment(property) || !ts.isIdentifier(property.name) || property.name.text !== 'value') return null
  const descriptor = outermost(property.parent)
  const call = descriptor.parent
  if (!call || !ts.isCallExpression(call) || call.arguments[2] !== descriptor || call.arguments.length < 3) return null
  const callee = call.expression
  if (!ts.isPropertyAccessExpression(callee) || callee.name.text !== 'defineProperty' || !ts.isIdentifier(callee.expression)) return null
  if (callee.expression.text !== 'Object' && callee.expression.text !== 'Reflect') return null
  const holder = checker.getSymbolAtLocation(callee.expression)
  const declarations = holder?.declarations ?? []
  if (declarations.length === 0 || !declarations.every((declaration) => declaration.getSourceFile().hasNoDefaultLib)) return null
  const [target, key] = call.arguments as unknown as [ts.Expression, ts.Expression]
  const targetType = checker.getApparentType(checker.getTypeAtLocation(target))
  const keyType = checker.getTypeAtLocation(key)
  const member = keyType.isStringLiteral()
    ? checker.getPropertyOfType(targetType, keyType.value)
    : (keyType.flags & ts.TypeFlags.UniqueESSymbol) !== 0
      ? checker.getPropertiesOfType(targetType).find((candidate) => {
          const name = candidate.valueDeclaration && ts.getNameOfDeclaration(candidate.valueDeclaration)
          return name !== undefined && ts.isComputedPropertyName(name) && checker.getTypeAtLocation(name.expression) === keyType
        })
      : undefined
  if (member === undefined) return null
  const declared = checker.getNonNullableType(checker.getTypeOfSymbolAtLocation(member, target))
  const arrays = (declared.isUnion() ? declared.types : [declared]).filter((part) => checker.isArrayType(part))
  if (arrays.length !== 1) return null
  const [element] = checker.getTypeArguments(arrays[0] as ts.TypeReference)
  if (element === undefined) return null
  const open = ts.TypeFlags.Never | ts.TypeFlags.Any | ts.TypeFlags.Unknown | ts.TypeFlags.TypeParameter
  return (element.flags & open) === 0 ? element : null
}

/** `{ [key: string]: any }` with nothing else an array literal could be checked against: an open string-keyed record type. */
const isOpenStringIndexType = (checker: ts.TypeChecker, type: ts.Type): boolean => {
  if ((type.flags & ts.TypeFlags.Object) === 0 || checker.isArrayType(type) || checker.isTupleType(type)) return false
  const index = checker.getIndexInfoOfType(type, ts.IndexKind.String)
  return index !== undefined && (index.type.flags & ts.TypeFlags.Any) !== 0 && type.getCallSignatures().length === 0
}

/**
 * Whether a computed read (`this.koto[layer]`) can select an object literal's
 * `[]` member that `arrayHoldsUnjoinedWrites`. That member is stored as the
 * box (`inferredArrayElementAt`), while the checker still answers the read
 * with the member's `never[]`.
 */
export const readsUnjoinedArrayMember = (
  checker: ts.TypeChecker,
  collections: CollectionBindingCensus,
  layoutTypeAt: (node: ts.Node) => ts.Type,
  node: ts.ElementAccessExpression
): boolean => {
  const receiver = checker.getNonNullableType(layoutTypeAt(node.expression))
  return (receiver.isUnion() ? receiver.types : [receiver]).some((arm) =>
    checker.getPropertiesOfType(arm).some((property) => {
      const declaration = property.declarations?.[0]
      return (
        declaration !== undefined &&
        ts.isPropertyAssignment(declaration) &&
        ts.isArrayLiteralExpression(declaration.initializer) &&
        collections.arrayHoldsUnjoinedWrites(declaration.initializer)
      )
    })
  )
}

export const unstatedNeverArray = (
  checker: ts.TypeChecker,
  collections: CollectionBindingCensus,
  layoutTypeAt: (node: ts.Node) => ts.Type,
  node: ts.Node
): boolean => {
  const neverElement = (type: ts.Type): boolean => {
    const nonNull = checker.getNonNullableType(type)
    if (!checker.isArrayType(nonNull)) return false
    const [element] = checker.getTypeArguments(nonNull as ts.TypeReference)
    return element !== undefined && (element.flags & ts.TypeFlags.Never) !== 0
  }
  // The context of a callback may itself supply never[] (for example
  // the element of [[]]). Match both the signature parameter and its reads
  // to that declared slot unless the collection census found other writes.
  const contextualEmptyParameter = (parameter: ts.ParameterDeclaration): boolean => {
    const fn = parameter.parent
    if (
      !(ts.isArrowFunction(fn) || ts.isFunctionExpression(fn)) ||
      !neverElement(layoutTypeAt(parameter)) ||
      collections.arrayRefusalForOwner(parameter) !== null
    )
      return false
    const context = checker.getContextualType(fn)
    const calls = context?.getCallSignatures()
    const slot = calls?.length === 1 ? calls[0]?.parameters[fn.parameters.indexOf(parameter)] : undefined
    return !!slot && neverElement(checker.getTypeOfSymbolAtLocation(slot, parameter))
  }
  if (ts.isArrayLiteralExpression(node)) {
    if (mergeStatesElement(checker, layoutTypeAt, node)) return false
    // `const empty: never[] = []`, `[] as never[]`: the literal's element IS
    // stated, by the annotation or assertion that gives it its contextual
    // type; only a literal with no context at all (`const r = []`) is the
    // evidence-free case the box exists for.
    const contextual = checker.getContextualType(node)
    if (contextual && checker.isArrayType(contextual)) return false
    // A property of an object literal (`{ ok: 1, nextBatch: [] }`, a
    // module-level constant response record) is stored in the literal's own record,
    // whose field carrier derives from the literal's own type -- this
    // `never[]` -- and nothing rewrites it. Boxing the element here put two
    // authorities over one field (`array-object(dynamic)` built,
    // `array-object(undefined)` stored) with no conversion between them, so
    // even `{ a: 1, b: [] }` was refused. The field cannot be pushed into
    // without a cast the checker would see, so the record's carrier is the
    // true one and the literal takes it.
    // Unless the property is declared an open `Document` (`{ [key: string]:
    // any }`): a deserializer that builds `{ holder: [], ... }` into a parsing
    // frame and then writes every parsed element through that open record is
    // the shape. The field is the Document, the array is the object it views
    // (`gea::dictionary::aliasOf`), and every write it takes is an `any` -- so
    // the box is the element the program's own writes state, and an
    // `undefined` element would refuse the first of them.
    let arm: ts.Node = node
    while (arm.parent && ts.isParenthesizedExpression(arm.parent)) arm = arm.parent
    // A literal consumed immediately by the standard slice method has
    // no writable alias. Its copy retains the receiver's never[] element
    // contract, even when the destination later widens the result.
    const member = arm.parent
    if (
      node.elements.length === 0 &&
      (ts.isPropertyAccessExpression(member) || ts.isElementAccessExpression(member)) &&
      member.expression === arm &&
      (ts.isPropertyAccessExpression(member)
        ? member.name.text === 'slice'
        : ts.isStringLiteralLike(member.argumentExpression) && member.argumentExpression.text === 'slice') &&
      ts.isCallExpression(member.parent) &&
      member.parent.expression === member &&
      neverElement(layoutTypeAt(member.parent)) &&
      checker.getResolvedSignature(member.parent)?.declaration?.getSourceFile().hasNoDefaultLib
    )
      return false
    // The enclosing literal stores this child directly in its element
    // slot. When that slot itself states never[], allocating the child as
    // any[] would require changing the element storage of a live array.
    if (!node.elements.length && ts.isArrayLiteralExpression(arm.parent)) {
      const element = checker.getIndexTypeOfType(layoutTypeAt(arm.parent), ts.IndexKind.Number)
      if (element && neverElement(element)) return false
    }
    if (
      arm.parent &&
      ts.isPropertyAssignment(arm.parent) &&
      arm.parent.initializer === arm &&
      ts.isObjectLiteralExpression(arm.parent.parent) &&
      !(contextual !== undefined && isOpenStringIndexType(checker, contextual))
    )
      return false
    return node.elements.length === 0 && collections.arrayElementAt(node) === null && neverElement(layoutTypeAt(node))
  }
  if (ts.isVariableDeclaration(node) || ts.isPropertyDeclaration(node)) {
    return !node.type && collections.arrayElementForOwner(node) === null && neverElement(layoutTypeAt(node))
  }
  // A PARAMETER the array reached through a `call-argument` edge is one more
  // name for the caller's storage, and `collection-bindings.ts`'s alias
  // closure already put its declaration in the refused component. It is not a
  // `never[]` candidate -- this census never owned parameters -- so the only
  // question asked of it is the refusal, and the only answer given is the box
  // the caller's own cell already carries.
  // A parameter that STATES its element (an annotation, or a JSDoc `@param`)
  // is not unstated, and the caller's box is not permission to overrule it --
  // that disagreement has no sound conversion and belongs at the refusal, not
  // here. Both spellings are asked, the way `jsdoc-type-names.ts` asks them.
  if (ts.isParameter(node))
    return (
      node.type === undefined &&
      ts.getJSDocType(node) === undefined &&
      ts.getJSDocParameterTags(node).length === 0 &&
      ((collections.arrayRefusalForOwner(node) !== null && checker.isArrayType(checker.getNonNullableType(layoutTypeAt(node)))) ||
        (collections.arrayParameterElementAt(node) === null &&
          collections.arrayElementForOwner(node) === null &&
          neverElement(layoutTypeAt(node)) &&
          !contextualEmptyParameter(node)))
    )
  if (ts.isIdentifier(node) || ts.isPropertyAccessExpression(node)) {
    if (statesItsOwnType(checker, node)) return false
    // A REFUSED component reads back boxed even where the checker's own
    // flow-sensitive answer at this reference looks concrete. The census
    // admitted this array -- it is an unannotated empty literal whose whole
    // write set it tried and failed to join -- so the storage is the box;
    // letting one read take TypeScript's narrower evolving-array answer gives
    // one array two carriers, and the emitter's only bridge between two
    // `array-object` carriers is a fresh array. For a mutable `ArrayObject`
    // that silently drops everything a callee pushes (a cache-key builder that
    // passes its array to helpers came out with every key identical).
    // Gated on the checker STILL calling this reference an array: where its
    // own answer is a bare `any` (a module-level `let effects = []` that is
    // later assigned an unannotated parameter) the reference is not an array read at
    // all, and boxing it as one gives `_effects.length` an `any` member type
    // over an `ArrayObject` receiver -- two authorities again, the other way.
    if (collections.arrayRefusalForRead(node) !== null && checker.isArrayType(layoutTypeAt(node))) return true
    if (collections.arrayElementForRead(node) !== null || !neverElement(layoutTypeAt(node))) return false
    const owner = ts.isIdentifier(node) ? checker.getSymbolAtLocation(node)?.valueDeclaration : undefined
    return !owner || !ts.isParameter(owner) || !contextualEmptyParameter(owner)
  }
  return false
}

/**
 * Whether the binding a read names DECLARES its type. `export const
 * emptyArray: never[] = [] as never[]` (tsc's core.ts) is stated, not
 * unstated: the empty array is the program's own sentinel -- `type.resolvedBaseTypes
 * = emptyArray` marks a circular resolution in progress and `=== emptyArray`
 * detects it -- and a read of it is `never[]` exactly as the declaration says.
 * The box is the answer for the evidence-free `const r = []`, and the
 * declaration branch above already exempts an annotated declaration; this is
 * the same exemption at the read. Without it the cell carried `never[]` while
 * every read of it carried `any[]` -- two authorities over one storage, 367
 * unmet binding reads on the tsc self-compile, and a target no conversion
 * could honestly serve. What a `never[]` converts INTO is
 * `targets/cpp/conversions.ts`'s question (the one empty array of the target
 * element, by identity); this only keeps the read honest about its source.
 */
const statesItsOwnType = (checker: ts.TypeChecker, node: ts.Identifier | ts.PropertyAccessExpression): boolean => {
  const symbol = checker.getSymbolAtLocation(ts.isPropertyAccessExpression(node) ? node.name : node)
  const target = symbol && (symbol.flags & ts.SymbolFlags.Alias) !== 0 ? checker.getAliasedSymbol(symbol) : symbol
  return (target?.declarations ?? []).some(
    (declaration) =>
      (ts.isVariableDeclaration(declaration) ||
        ts.isParameter(declaration) ||
        ts.isPropertyDeclaration(declaration) ||
        ts.isPropertySignature(declaration)) &&
      declaration.type !== undefined
  )
}

export const inferredArrayElementAt = (
  checker: ts.TypeChecker,
  collections: CollectionBindingCensus,
  layoutTypeAt: (node: ts.Node) => ts.Type,
  node: ts.Node
): ts.Type | null => {
  // When the census has observed writes whose elements remain unstated,
  // the fresh literal already uses the open element carrier. Every
  // inferred owner must describe that same allocation, including a cell
  // whose initial null value leaves its array arm otherwise untyped.
  const unresolvedElement = (refusal: string | null): ts.Type | null =>
    refusal === 'array:element-unresolved' ? checker.getAnyType() : null
  if (ts.isParameter(node)) return collections.arrayParameterElementAt(node)
  if (ts.isIdentifier(node)) {
    const parameterElement = collections.arrayParameterElementAt(node)
    if (parameterElement) return parameterElement
  }
  // An array filled with values the census could not join holds the box.
  // Answered here, not by `unstatedNeverArray`, which leaves an object
  // literal's member to the record's `never[]`: the record's member storage is
  // asked at this same literal (`structural-parts.ts`), so both get the box.
  if (ts.isArrayLiteralExpression(node))
    return (
      collections.arrayElementAt(node) ??
      iterableMergeArmElement(checker, layoutTypeAt, node) ??
      definedPropertyArrayElement(checker, node) ??
      (collections.arrayHoldsUnjoinedWrites(node) ? checker.getAnyType() : null)
    )
  // THE CELL'S OWN DECLARATION -- neither the literal that filled it nor a
  // read of it, and the node a cell's stored carrier is actually published
  // from. `const uvBuffer = []` types as `never[]` at the
  // `VariableDeclaration`, so the cell carried `array-object(undefined)`
  // while every read of it carried the census's real element -- two
  // authorities over one storage, surfacing as an unsatisfiable
  // `binding-read-conversion:array-object(undefined)->array-object(X)` per
  // read rather than as an error anywhere. `typeArgumentsForOwner`'s arm one
  // collection family over exists for exactly this reason and this is its
  // counterpart; see `collections.arrayElementForOwner`.
  if (ts.isVariableDeclaration(node) || ts.isPropertyDeclaration(node)) {
    if (node.type) return null
    const declared = layoutTypeAt(node)
    if (!checker.isArrayType(checker.getNonNullableType(declared))) return null
    return (
      collections.arrayElementForOwner(node) ??
      (ts.getJSDocType(node) === undefined ? unresolvedElement(collections.arrayRefusalForOwner(node)) : null)
    )
  }
  // A JavaScript ASSIGNMENT DECLARATION -- `this.updates = []` in a
  // constructor is the property's only declaration, and the node a class
  // member's carrier is asked at (memory-pager's `Pager`). The same cell as a
  // read of `this.updates`, so it asks the census the read asks.
  if (
    ts.isBinaryExpression(node) &&
    node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
    ts.isPropertyAccessExpression(node.left) &&
    ts.isArrayLiteralExpression(node.right) &&
    node.right.elements.length === 0 &&
    ts.getJSDocTypeTag(node.parent) === undefined
  ) {
    // Not asked through `isArrayType` of the target: at its own declaration
    // the checker reports the evolving array's auto type, which is not an
    // array reference. The `[]` it is assigned already is one.
    if (statesItsOwnType(checker, node.left)) return null
    return collections.arrayElementForRead(node.left) ?? unresolvedElement(collections.arrayRefusalForRead(node.left))
  }
  if (!ts.isIdentifier(node) && !ts.isPropertyAccessExpression(node)) return null
  const own = layoutTypeAt(node)
  if (!checker.isArrayType(checker.getNonNullableType(own))) return null
  if (statesItsOwnType(checker, node)) return null
  // An evolving checker read can already say number[] before the array is
  // published into an object and a later alias writes undefined. The census
  // owns only unannotated empty-array allocations and joins those alias writes;
  // its physical element must therefore survive every read of that same cell,
  // including earlier reads whose local checker view looks concrete.
  return collections.arrayElementForRead(node) ?? unresolvedElement(collections.arrayRefusalForRead(node))
}

/**
 * The array type a `new Array(n)` fills, read off the position it is written
 * into -- `contextualCollectionTypeAt` below, one constructor over.
 *
 * `lib.es5.d.ts` declares `new (arrayLength: number): any[]`, and the
 * non-generic overload is the one every `new Array(n)` selects, so the
 * element reads back `any` whatever the program assigns it to. That `any` is
 * not a statement about the elements; it is the absence of one, and there is
 * nothing for a destination to contradict: ECMA-262 10.4.2.1 makes a fresh
 * array of n HOLES, which has no elements at all. The position the
 * allocation fills DOES state the element, and the checker already checked
 * the allocation against it.
 *
 * It has to be answered here, in the type system, rather than only as the
 * invocation's published result: `partOffsets = new Array(len)` (over
 * `let partOffsets: number[] | null = null`) puts the allocation
 * behind an assignment whose own value the mapper reads from its right-hand
 * side, and the merge that cell's later reads join would otherwise publish
 * `array-object(dynamic)` against an allocation the invocation published as
 * `array-object(scalar(number))`. Two authorities over one storage, and no
 * conversion between two `array-object` carriers whose elements disagree is
 * installed or ever may be (`targets/cpp/conversions.ts` says why).
 *
 * A union destination is admitted only through its SOLE array arm, which is
 * what `T[] | null` is; two array arms state nothing this could pick between,
 * and an element the destination itself leaves `any`/`unknown` states nothing
 * either. Explicit type arguments (`new Array<T>(n)`) are a statement already
 * and never reach here.
 */
export const contextualArrayConstructTypeAt = (checker: ts.TypeChecker, node: ts.Node): ts.Type | null => {
  if (!ts.isNewExpression(node) || node.typeArguments !== undefined) return null
  if (!ts.isIdentifier(node.expression) || node.expression.text !== 'Array') return null
  const receiver = checker.getSymbolAtLocation(node.expression)
  const receiverDeclaration = receiver?.valueDeclaration
  if (!receiver || receiver.name !== 'Array' || !receiverDeclaration || !receiverDeclaration.getSourceFile().isDeclarationFile) return null
  const own = checker.getTypeAtLocation(node)
  if (!checker.isArrayType(own)) return null
  const [element] = checker.getTypeArguments(own as ts.TypeReference)
  if (!element || (element.flags & ts.TypeFlags.Any) === 0) return null
  const context = statedContextOf(checker, node)
  if (!context) return null
  const arrays = (context.isUnion() ? context.types : [context]).filter((member) => checker.isArrayType(member))
  const [filled] = arrays
  if (!filled || arrays.length !== 1) return null
  const [filledElement] = checker.getTypeArguments(filled as ts.TypeReference)
  if (!filledElement || (filledElement.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) !== 0) return null
  return filled
}

/**
 * The type a bare `new Map()`/`new Set()`/`new WeakMap()`/`new WeakSet()`
 * fills, read off the position it is written into, when its own inference
 * states nothing.
 *
 * The checker types every argument-less `new Map()` as `Map<any, any>`: the
 * constructor overload it selects is the non-generic `new (): Map<any, any>`,
 * and no contextual type changes that (`l.s ??= new Map()`, `l.t = new
 * Map()`, `const m: Map<string, number> = new Map()`, `return new Map()`
 * against `Map<string, number> | undefined` -- every one reads back
 * `Map<any, any>`, measured). Those `any`s are not a statement about the
 * keys and values; they are the absence of one. The position the allocation
 * fills DOES state them, and the checker already checked the allocation
 * against it, so the fill is the type.
 *
 * Asked after `inferredCollectionTypeArgumentsAt`: a census that watched the
 * cell's own writes has looked at more than the position's annotation has.
 * Asked only for exactly this shape -- no arguments, no explicit type
 * arguments, every inferred type argument `any`, and a contextual type that
 * is the same generic (or a union of it with absences alone) with stated
 * arguments. `new Box()` on a generic class infers `unknown`, not `any`, and
 * a contextual BASE class for a derived allocation is a different generic
 * target, so neither reaches here. tsc's `classInfo.memberInfos ??= new
 * Map()` and `links.serializedTypes ||= new Map()` are the shape: the merge
 * published the allocation's `keyed-collection(map, dynamic, dynamic)`
 * against a cell declared `Map<K, V>`, an unsatisfiable narrowing per site.
 */
export const contextualCollectionTypeAt = (checker: ts.TypeChecker, node: ts.Node): ts.Type | null => {
  if (!ts.isNewExpression(node) || node.typeArguments !== undefined || (node.arguments?.length ?? 0) > 0) return null
  const own = checker.getTypeAtLocation(node)
  const target = genericTargetOf(own)
  if (!target) return null
  const ownArguments = checker.getTypeArguments(own as ts.TypeReference)
  if (ownArguments.length === 0 || !ownArguments.every((argument) => (argument.flags & ts.TypeFlags.Any) !== 0)) return null
  const context = statedContextOf(checker, node)
  if (!context) return null
  const substantive = (context.isUnion() ? context.types : [context]).filter(
    (member) => (member.flags & (ts.TypeFlags.Undefined | ts.TypeFlags.Null | ts.TypeFlags.Void)) === 0
  )
  const [filled] = substantive
  if (!filled || substantive.length !== 1 || genericTargetOf(filled) !== target) return null
  const filledArguments = checker.getTypeArguments(filled as ts.TypeReference)
  if (filledArguments.some((argument) => (argument.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) !== 0)) return null
  return filled
}

/**
 * The stated type of an expression the checker types as a DYNAMIC collection
 * only because the allocation feeding it stated nothing -- the contextual
 * answer above, followed through the syntax that carries an allocation to
 * its use without restating it.
 *
 * `(cache || (cache = new Map())).set(key, value)` is the shape (tsc's
 * `createSymlinkCache`, `links.extendedContainersByFile`): the allocation is
 * typed by its position (`Map<string, number>`, above), but the checker's
 * type of the ASSIGNMENT is the allocation's own `Map<any, any>`, the `||`
 * subtype-REDUCES `Map<string, number> | Map<any, any>` to `Map<any, any>`
 * because the stated one is a subtype of the dynamic one (measured), and the
 * `.set` call's result -- the receiver, per `Map.prototype.set` -- is then
 * resolved off that reduced type. So a value the mapper laid out as
 * `Map<string, number>` flows through three nodes each of which the checker
 * reports as `Map<any, any>`, and the call's result was a
 * `Ref<Map<Value, Value>>` clang refused to assign the receiver into.
 *
 * Followed through exactly the carriers a value passes unchanged: the
 * parentheses, an assignment (whose value IS the RHS), the two merges that
 * yield an operand as-is (`||`, `??` -- `&&` yields the LEFT, which the
 * checker types on its own), and a member call resolved on a stated
 * receiver, whose result is re-read from the stated receiver's own member.
 * A merge whose stated arms differ is built through the checker's internal
 * union (the same guarded reach `derived-expression-type.ts` makes); a
 * checker without it, or a member with overloads this cannot pick between,
 * answers `null` and the checker's own reading stands, exactly as before.
 */
export const statedCollectionTypeAt = (checker: ts.TypeChecker, node: ts.Node): ts.Type | null => {
  if (ts.isNewExpression(node)) return contextualCollectionTypeAt(checker, node)
  if (ts.isParenthesizedExpression(node)) return statedCollectionTypeAt(checker, node.expression)
  if (ts.isBinaryExpression(node)) {
    const operator = node.operatorToken.kind
    if (operator === ts.SyntaxKind.EqualsToken) return statedCollectionTypeAt(checker, node.right)
    if (operator !== ts.SyntaxKind.BarBarToken && operator !== ts.SyntaxKind.QuestionQuestionToken) return null
    const right = statedCollectionTypeAt(checker, node.right)
    if (!right) return null
    const left = checker.getNonNullableType(statedCollectionTypeAt(checker, node.left) ?? checker.getTypeAtLocation(node.left))
    if (left === right) return right
    return checkerUnionOf(checker, [left, right])
  }
  if (!ts.isCallExpression(node) || node.questionDotToken || !ts.isPropertyAccessExpression(node.expression)) return null
  const receiver = statedCollectionTypeAt(checker, node.expression.expression)
  if (!receiver) return null
  const property = checker.getPropertyOfType(receiver, node.expression.name.text)
  if (!property) return null
  const supplied = node.arguments.length
  const signatures = checker
    .getTypeOfSymbolAtLocation(property, node.expression)
    .getCallSignatures()
    .filter((signature) => signature.getTypeParameters() === undefined && signature.getParameters().length >= supplied)
  const [signature] = signatures
  return signature && signatures.length === 1 ? signature.getReturnType() : null
}

/**
 * The type a position states for the value written into it -- the checker's
 * contextual type, except inside a callback passed to a generic call, where
 * the checker answers with the INFERENCE-TIME context: `getOrCreate(map,
 * key, () => new Map())` reads `Map<any, any>` for the arrow's body (measured)
 * because the arrow was contextually typed while `K`/`V` were still being
 * inferred, whereas the call's RESOLVED signature says `() => Map<string,
 * number>`. For a body expression or a direct `return` of an arrow that is an
 * argument of a call, the resolved parameter's own call signature's return
 * type is the statement; everything else is the contextual type as given.
 */
const statedContextOf = (checker: ts.TypeChecker, node: ts.Expression): ts.Type | undefined => {
  const contextual = checker.getContextualType(node)
  const returning = ts.isReturnStatement(node.parent) ? node.parent : node
  const callback = returning.parent
  const body =
    (ts.isArrowFunction(callback) || ts.isFunctionExpression(callback)) &&
    (callback.body === node ||
      (ts.isBlock(callback.body) && callback.body.statements.length > 0 && callback.body.statements.includes(returning as ts.Statement)))
  if (!body) return contextual
  const call = callback.parent
  if (!ts.isCallExpression(call) && !ts.isNewExpression(call)) return contextual
  const index = call.arguments?.findIndex((argument) => argument === callback) ?? -1
  if (index < 0 || call.arguments?.slice(0, index).some(ts.isSpreadElement)) return contextual
  const parameter = checker.getResolvedSignature(call)?.getParameters()[index]
  if (!parameter) return contextual
  const [signature] = checker.getTypeOfSymbolAtLocation(parameter, call).getCallSignatures()
  return signature ? signature.getReturnType() : contextual
}

const genericTargetOf = (type: ts.Type): ts.Type | null => {
  if ((type.flags & ts.TypeFlags.Object) === 0) return null
  if (((type as ts.ObjectType).objectFlags & ts.ObjectFlags.Reference) === 0) return null
  return (type as ts.TypeReference).target ?? null
}

/**
 * THE K/(V) A BARE `new Map()`/`new Set()`/`new WeakMap()`/`new WeakSet()`
 * NEVER STATES, ENTERED INTO THE TYPE SYSTEM -- `inferredArrayElementAt`'s
 * exact counterpart, one collection family over, kept in this module rather
 * than a new sibling for the same reason as every other file at the
 * directory's own 40-file architecture cap: it is the SAME question
 * (`collection-bindings.ts`'s answer entering the type system at the one
 * place a node-keyed override can reach it), asked of the census's OTHER
 * half.
 *
 * `collection-bindings.ts` has answered this since it was written --
 * `typeArgumentsAt` -- but until now nothing in the representation pipeline
 * ever asked it: `grep -rn "typeArgumentsAt" src/` found only the census's
 * own declaration, default and implementation. Unwired since its creation
 * (`a0c56f8d2`: "Add an unwired collection type-argument census (0/56 bind
 * today, by design)"). Every bare `new Map()` in the program is the SAME
 * checker type object (K and V both default to whatever the constructor's
 * own declared defaults are), so -- exactly as for `never[]` above -- only
 * the NODE says which logical collection this is.
 *
 * Three node shapes reach a collection's stored type, and all three are
 * answered from the accessor pair `collection-bindings.ts` already exposes
 * for exactly this:
 *
 * - the allocation itself (`new Map()` -- `typeArgumentsAt`);
 * - the owner's own declaration (`private store = new Map()` types the
 *   FIELD from the `PropertyDeclaration` node, a different node than the
 *   `new Map()` it holds, and a cell rebuilt in more than one place --
 *   `this.m = new Map()` again in a `reset()` method -- has no single
 *   allocation site to ask at all -- `typeArgumentsForOwner`);
 * - a later READ of the cell (`this.store` at `this.store.set(key, value)`
 *   -- `typeArgumentsForRead`).
 *
 * A fourth shape -- the RESULT of a call that returns its own receiver
 * (`Map.prototype.set` returns `this`, so `m.set(a,b).set(c,d)` chains) --
 * is NOT handled here. Recognising it would mean asking, generically, "does
 * this resolved callee return its own receiver" -- a host-protocol fact
 * `host-protocols.ts` does not yet state for the keyed-collection family,
 * and hardcoding the method name `'set'` to answer it is exactly the
 * one-off-syntax shortcut this campaign is trying to stop making. Left
 * unhandled rather than guessed at; see this session's `NOTES.md`.
 *
 * The generic (defaulted) shape this overrides is reused for everything but
 * `typeArguments`: the family, ownership policy and body-independence are
 * already correct -- `representation/collections.ts`'s
 * `deriveKeyedCollection` reads `shape.typeArguments` alone and never
 * `shape.body` at all (`Map`/`Set`'s ambient body is intentionally sealed
 * off one case above it in `representation/derive.ts`'s `'declared'` case)
 * -- so re-deriving the family/declaration here would be a second,
 * competing opinion instead of a strictly narrower one. `body: null` is
 * therefore correct, not a placeholder: nothing downstream of a
 * keyed-collection carrier ever reads it.
 */
export const inferredCollectionTypeArgumentsAt = (
  collections: CollectionBindingCensus,
  table: StructuralTypeTable,
  typeOf: (type: ts.Type) => StructuralTypeId,
  bags: ObjectBagCensus,
  own: ts.Type,
  node: ts.Node,
  closedRecordValueAt?: (node: ts.Node) => StructuralTypeId | null,
  layoutTypeAt?: (node: ts.Node) => ts.Type,
  visiting?: Set<ts.Node>
): StructuralTypeId | null => {
  if (visiting?.has(node)) return null
  const bound: CollectionTypeArguments | null = ts.isNewExpression(node)
    ? collections.typeArgumentsAt(node)
    : ts.isVariableDeclaration(node) || ts.isPropertyDeclaration(node) || ts.isParameter(node)
      ? collections.typeArgumentsForOwner(node)
      : ts.isIdentifier(node) || ts.isPropertyAccessExpression(node) || ts.isCallExpression(node)
        ? collections.typeArgumentsForRead(node)
        : isAssertionOverSameStorage(node)
          ? collections.typeArgumentsForRead(node.expression)
          : null
  if (!bound) return null
  const active = visiting ?? new Set<ts.Node>()
  active.add(node)
  try {
    const generic = table.get(typeOf(own)).shape
    const direct = isLibKeyedCollection(own)
      ? overriddenCollectionShape(collections, table, typeOf, bags, bound, generic, closedRecordValueAt, layoutTypeAt, active)
      : null
    if (direct !== null) return direct
    if (generic.kind !== 'union') return null
    const members = generic.members.map((member) => ({ id: member, shape: table.get(member).shape }))
    const payloads = members.filter((member) => member.shape.kind !== 'primitive' || !isAbsenceKeyword(member.shape.primitive))
    const collectionIds = new Set((own.isUnion() ? own.types : []).filter(isLibKeyedCollection).map(typeOf))
    const collectionsIn = payloads.filter((member) => collectionIds.has(member.id))
    const payload = payloads.length === 1 ? payloads[0]! : collectionsIn.length === 1 ? collectionsIn[0]! : null
    if (payload === null) return null
    const overridden = overriddenCollectionShape(
      collections,
      table,
      typeOf,
      bags,
      bound,
      payload.shape,
      closedRecordValueAt,
      layoutTypeAt,
      active
    )
    if (overridden === null) return null
    return table.intern({
      kind: 'union',
      members: generic.members.map((member) => (member === payload.id ? overridden : member))
    })
  } finally {
    active.delete(node)
  }
}

const isAbsenceKeyword = (primitive: string): boolean => primitive === 'undefined' || primitive === 'null'

/** One of lib's own four keyed collections -- by its declarations living in a default-lib file, so a program's own `Map` is never one. */
const isLibKeyedCollection = (type: ts.Type): boolean => {
  const symbol = type.getSymbol()
  const declarations = symbol?.getDeclarations() ?? []
  return (
    symbol !== undefined &&
    ['Map', 'Set', 'WeakMap', 'WeakSet'].includes(symbol.getName()) &&
    declarations.length > 0 &&
    declarations.every((declaration) => declaration.getSourceFile().hasNoDefaultLib)
  )
}

/** The contextual [PropertyKey,T] of a fresh Object.fromEntries argument
 * admits symbols and numbers even when the only keys actually written are
 * strings. Both levels of the literal can use the narrower, exact storage.
 * Shared arrays, computed spreads and non-string keys retain their layouts. */
export const stringEntryLayoutAt = (
  checker: ts.TypeChecker,
  table: StructuralTypeTable,
  typeOf: (type: ts.Type) => StructuralTypeId,
  node: ts.Node
): StructuralTypeId | null => {
  if (!ts.isArrayLiteralExpression(node)) return null
  const entries = ts.isArrayLiteralExpression(node.parent) ? node.parent : node
  const call = entries.parent
  if (!ts.isCallExpression(call) || call.arguments.length !== 1 || call.arguments[0] !== entries) return null
  const callee = call.expression
  if (
    !ts.isPropertyAccessExpression(callee) ||
    callee.name.text !== 'fromEntries' ||
    !isStandardGlobalValue(checker, callee.expression, 'Object') ||
    !isGlobalObjectConstructor(checker, callee.expression, checker.getTypeAtLocation(callee.expression)) ||
    !checker.getResolvedSignature(call)?.declaration?.getSourceFile().hasNoDefaultLib
  )
    return null
  const payload = checker.getIndexTypeOfType(checker.getTypeAtLocation(call), ts.IndexKind.String)
  if (!payload) return null
  for (const pair of entries.elements) {
    if (!ts.isArrayLiteralExpression(pair) || pair.elements.length !== 2) return null
    const [key, value] = pair.elements
    if (!key || !ts.isStringLiteralLike(key) || !value || ts.isSpreadElement(value) || ts.isOmittedExpression(value)) return null
    if (
      payload.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown) &&
      !(checker.getTypeAtLocation(value).flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown))
    )
      return null
  }
  const element = table.intern({
    kind: 'tuple',
    readonly: false,
    elements: [typeOf(checker.getStringType()), typeOf(payload)].map((type) => ({ type, optional: false, rest: false, variadic: false }))
  })
  return node === entries ? table.intern({ kind: 'array', element, readonly: false, extension: [] }) : element
}

/** A fresh array consumed solely by a weak constructor can hold both
 * functions and plain records. TypeScript's best common type can reduce
 * that combination to {}, which would discard the functions' identities.
 * Keep the actual alternatives in the array, each map pair and an optional
 * intermediate strong collection until the weak constructor reads them. */
export const weakSeedLayoutAt = (
  checker: ts.TypeChecker,
  table: StructuralTypeTable,
  typeOf: (type: ts.Type) => StructuralTypeId,
  typeAt: (node: ts.Node) => StructuralTypeId,
  node: ts.Node
): StructuralTypeId | null => {
  const literal = ts.isNewExpression(node) ? node.arguments?.[0] : node
  if (!literal || !ts.isArrayLiteralExpression(literal)) return null
  const seed = ts.isArrayLiteralExpression(literal.parent) ? literal.parent : literal
  const inner = seed.parent
  if (!ts.isNewExpression(inner) || inner.arguments?.length !== 1 || inner.typeArguments) return null
  const outer = ts.isNewExpression(inner.parent) && inner.parent.arguments?.[0] === inner ? inner.parent : inner
  if (outer.typeArguments || outer.arguments?.length !== 1) return null
  const family = (call: ts.NewExpression): string | undefined => {
    const symbol = checker.getSymbolAtLocation(call.expression)
    if (!symbol?.valueDeclaration?.getSourceFile().hasNoDefaultLib) return undefined
    const type = checker.getTypeAtLocation(call)
    return isLibKeyedCollection(type) ? type.symbol?.name : undefined
  }
  const weak = family(outer)
  if (weak !== 'WeakMap' && weak !== 'WeakSet') return null
  const map = weak === 'WeakMap'
  if (inner !== outer && family(inner) !== (map ? 'Map' : 'Set')) return null
  if (node !== seed && node !== inner && !map) return null
  if (node === inner && inner === outer) return null
  const storage = table.get(typeOf(checker.getTypeAtLocation(inner))).shape
  if (storage.kind !== 'declared' || !storage.typeArguments[0]) return null
  const key = table.get(storage.typeArguments[0]).shape
  if (key.kind !== 'object' || key.members.length || key.index.length || key.membersDropped) return null
  const arms = new Set<StructuralTypeId>()
  let callable = false
  for (const item of seed.elements) {
    const value = map ? (ts.isArrayLiteralExpression(item) && item.elements.length === 2 ? item.elements[0] : null) : item
    if (!value || !ts.isIdentifier(value)) return null
    const arm = typeAt(value)
    const shape = table.get(arm).shape
    if (shape.kind === 'signature') callable = true
    else if (shape.kind !== 'object') return null
    arms.add(arm)
  }
  if (!callable || arms.size < 2) return null
  const held = table.intern({ kind: 'union', members: [...arms] })
  if (node === inner) return table.intern({ ...storage, typeArguments: [held, ...storage.typeArguments.slice(1)] })
  if (map && !storage.typeArguments[1]) return null
  const element = map
    ? table.intern({
        kind: 'tuple',
        readonly: false,
        elements: [held, storage.typeArguments[1]!].map((type) => ({ type, optional: false, rest: false, variadic: false }))
      })
    : held
  return node === seed ? table.intern({ kind: 'array', element, readonly: false, extension: [] }) : element
}

/**
 * `(object as Map<unknown, unknown>)` over a cell the census bound: a program
 * that restates what `instanceof Map` already narrowed, with arguments that say
 * nothing. The assertion names the same storage, so it reads the storage's
 * own K/V -- a `Map<Value, Value>` here is a second carrier for one map, and
 * the only way to reach it is a copy. An assertion stating a real argument
 * is the program's own claim and is left to the checker.
 */
const isAssertionOverSameStorage = (node: ts.Node): node is ts.AsExpression | ts.TypeAssertion => {
  if (!ts.isAsExpression(node) && !ts.isTypeAssertionExpression(node)) return false
  const stated = node.type
  if (!ts.isTypeReferenceNode(stated) || !stated.typeArguments || stated.typeArguments.length === 0) return false
  return stated.typeArguments.every(
    (argument) => argument.kind === ts.SyntaxKind.UnknownKeyword || argument.kind === ts.SyntaxKind.AnyKeyword
  )
}

/**
 * The census's K/(V) written back over one `'declared'` collection shape, or
 * `null` when this shape was never that collection to begin with (a refusal
 * elsewhere already fired, or the node's type genuinely is not one) --
 * refuse by silence, the same as every other node the caller is asked about
 * and has nothing to say for.
 */
const overriddenCollectionShape = (
  collections: CollectionBindingCensus,
  table: StructuralTypeTable,
  typeOf: (type: ts.Type) => StructuralTypeId,
  bags: ObjectBagCensus,
  bound: CollectionTypeArguments,
  generic: StructuralShape,
  closedRecordValueAt?: (node: ts.Node) => StructuralTypeId | null,
  layoutTypeAt?: (node: ts.Node) => ts.Type,
  visiting?: Set<ts.Node>
): StructuralTypeId | null => {
  if (generic.kind !== 'declared') return null
  const keyId = bound.key ? typeOf(bound.key) : generic.typeArguments[0]
  if (keyId === undefined) return null
  const valueId = boundValueTypeId(collections, table, typeOf, bags, bound, closedRecordValueAt, layoutTypeAt, visiting)
  const typeArguments = generic.typeArguments.length >= 2 ? [keyId, valueId ?? generic.typeArguments[1]!] : [keyId]
  return table.intern({ kind: 'declared', declaration: generic.declaration, typeArguments, body: null })
}

/**
 * The VALUE slot of a bound collection, finishing the one question
 * `collection-bindings.ts` had to leave open.
 *
 * That census types a `.set` value argument through the checker and the
 * parameter census, and neither can answer `properties.set( object, map )`
 * where `map` is an object bag: the checker says `any`, and the bag census --
 * the one authority that knows -- does not exist yet when it runs
 * (`frontend.ts` places `bags` after `compose()`, because a bag's answer is an
 * `ObjectBagShape` and only `table.intern` turns one into a type). So the
 * unresolved arguments travel here as `valueEvidence`, where the table and
 * both censuses are in scope.
 *
 * ALL-OR-NOTHING, and identical across every argument. A value slot derived
 * half from this census and half from the checker's `any` would be a second
 * authority over one storage -- the defect this whole path exists to close --
 * and two bags that disagree are a real disagreement no later layer resolves,
 * so both answer nothing and the checker's own (uninformative) argument
 * stands, exactly as before.
 */
const boundValueTypeId = (
  collections: CollectionBindingCensus,
  table: StructuralTypeTable,
  typeOf: (type: ts.Type) => StructuralTypeId,
  bags: ObjectBagCensus,
  bound: CollectionTypeArguments,
  closedRecordValueAt?: (node: ts.Node) => StructuralTypeId | null,
  layoutTypeAt?: (node: ts.Node) => ts.Type,
  visiting?: Set<ts.Node>
): StructuralTypeId | null => {
  if (bound.value) return typeOf(bound.value)
  if (bound.valueEvidence.length === 0) return null
  let agreed: StructuralTypeId | null = null
  for (const evidence of bound.valueEvidence) {
    const nested =
      layoutTypeAt !== undefined
        ? inferredCollectionTypeArgumentsAt(
            collections,
            table,
            typeOf,
            bags,
            layoutTypeAt(evidence),
            evidence,
            closedRecordValueAt,
            layoutTypeAt,
            visiting
          )
        : null
    const resolved = nested ?? bagShapeTypeAt(table, typeOf, bags, evidence) ?? closedRecordValueAt?.(evidence) ?? null
    if (resolved === null || (agreed !== null && resolved !== agreed)) return null
    agreed = resolved
  }
  return agreed
}

/**
 * What `collection.get( k )` publishes, when the census -- not the checker --
 * is the one that knows what this collection holds.
 *
 * `inferredCollectionTypeArgumentsAt` above fixes the RECEIVER's own type, and
 * that is not enough: a prototype call's result comes from the CALLEE'S
 * SIGNATURE, which the checker instantiates from the receiver EXPRESSION's
 * type, never from whatever this compiler later selected for it. So
 * `properties.get( target )` over a `WeakMap` the census bound stays
 * `any`, and every `targetProperties = properties.get( ... )` in such a
 * program is a `dynamic -> record` conversion nothing installs -- while the
 * cell the value came OUT of is laid out natively. One storage, two
 * authorities, exactly one operation apart.
 *
 * `V | undefined`, because that is what `Map`/`WeakMap`'s own `get` returns
 * and the census changes only which `V`. The union is built structurally
 * rather than as a `ts.Type`: `ts.TypeChecker.getUnionType` is not public, and
 * this file already interns shapes directly for the same reason.
 *
 * Answers ONLY where a value was actually bound. A `Set`/`WeakSet` has no
 * value (`CollectionTypeArguments`'s own doc), and a `Map` the program only
 * ever reads leaves `value` null rather than inventing one -- both keep the
 * checker's answer, unchanged. The census itself admits only a bare `new
 * Map()` with no type arguments and no constructor argument, so an annotated
 * `Map<string, Foo | null>` never reaches here and the author's own statement
 * stays authoritative.
 */
export const collectionMemberResultTypeAt = (
  collections: CollectionBindingCensus,
  table: StructuralTypeTable,
  typeOf: (type: ts.Type) => StructuralTypeId,
  bags: ObjectBagCensus,
  layoutTypeAt: (node: ts.Node) => ts.Type,
  node: ts.Node,
  closedRecordValueAt?: (node: ts.Node) => StructuralTypeId | null
): StructuralTypeId | null => {
  if (!ts.isCallExpression(node)) return null
  const callee = node.expression
  if (!ts.isPropertyAccessExpression(callee)) return null
  const member = callee.name.text
  if (member !== 'get' && member !== 'set' && member !== 'add') return null
  const receiver = callee.expression
  // `typeArgumentsForRead` resolves the receiver to the DECLARATION that owns
  // the collection and answers only for one this census actually bound, so a
  // `.get`/`.set`/`.add` on anything else -- a host object, a class of the
  // program's own with a method of that name -- resolves to no owner and falls
  // through untouched.
  const bound = collections.typeArgumentsForRead(receiver)
  if (!bound) return null
  // `Map.prototype.set` and `Set.prototype.add` return the RECEIVER, so their
  // result is whatever the receiver's own narrowed shape is -- asked through
  // the same function that narrows the receiver itself rather than rebuilt
  // here, so the two cannot state different type arguments for one call. This
  // is not a nicety: `slots.set( 'a', new Slot( 4 ) )` on a bare `new Map()`
  // emitted `Ref<Map<Value, Value>> = Ref<Map<string, Ref<Slot>>>` and clang
  // rejected it outright -- the receiver had the census's answer and the call
  // that returns that same receiver had the checker's.
  if (member !== 'get')
    return inferredCollectionTypeArgumentsAt(
      collections,
      table,
      typeOf,
      bags,
      layoutTypeAt(receiver),
      receiver,
      closedRecordValueAt,
      layoutTypeAt
    )
  const value = boundValueTypeId(collections, table, typeOf, bags, bound, closedRecordValueAt, layoutTypeAt)
  if (value === null) return null
  return table.intern({ kind: 'union', members: [value, table.intern({ kind: 'primitive', primitive: 'undefined' })] })
}
