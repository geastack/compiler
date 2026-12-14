import ts from '#typescript'
import { isAmbientDeclaration } from '../ambient.js'

/**
 * The host effect contract: what a BODILESS host declaration states about the
 * native implementation behind it.
 *
 * A `declare function` has no body for the host-mutation census to read, so
 * a call to one was an unknown callee, and handing it any value the census
 * could not prove non-global wildcarded every host binding and every
 * intrinsic prototype. The native WebGL upload functions only read the bytes
 * of the typed array they are given; nothing in the program could say so.
 *
 * `@gea-host-inert` on the declaration says so. It states, for the native
 * implementation, all of:
 *
 * - it does not retain any argument, or anything reachable from one, past
 *   the call;
 * - it does not write, define, delete or re-prototype a property of any
 *   JavaScript object -- the global object, an intrinsic, or an argument;
 * - it does not invoke program code (no callbacks, no accessors).
 *
 * Only the declaration can carry it, and only a declaration with no body:
 * a body is censused like any other code, and a contract beside one would be
 * a second, unverifiable authority. It is trusted the way every native
 * declaration's signature is trusted -- which is exactly why it is narrow,
 * explicit per declaration, and never inferred.
 */
export const hostInertTagName = 'gea-host-inert'

const isBodilessCallableDeclaration = (declaration: ts.Declaration): boolean =>
  ((ts.isFunctionDeclaration(declaration) || ts.isMethodDeclaration(declaration)) && declaration.body === undefined) ||
  ts.isMethodSignature(declaration) ||
  (ts.isSetAccessorDeclaration(declaration) && declaration.body === undefined)

/** This one declaration states the inert host contract. */
export const declarationStatesHostInert = (declaration: ts.Declaration): boolean =>
  isBodilessCallableDeclaration(declaration) &&
  isAmbientDeclaration(declaration) &&
  ts.getJSDocTags(declaration).some((tag) => tag.tagName.text === hostInertTagName)

/**
 * Every declaration of the symbol states the contract. An overload or merged
 * declaration without it is a callee the contract does not cover, and a
 * single uncovered declaration refuses the whole symbol.
 */
export const symbolStatesHostInert = (symbol: ts.Symbol | undefined): boolean => {
  const declarations = symbol?.declarations ?? []
  return declarations.length > 0 && declarations.every(declarationStatesHostInert)
}

const symbolStatesArgumentContract = (symbol: ts.Symbol, position: number, tagName: string): boolean => {
  const declarations = symbol.declarations ?? []
  return (
    declarations.length > 0 &&
    declarations.every(
      (declaration) =>
        isBodilessCallableDeclaration(declaration) &&
        isAmbientDeclaration(declaration) &&
        ts
          .getJSDocTags(declaration)
          .some((tag) => tag.tagName.text === tagName && typeof tag.comment === 'string' && tag.comment.trim() === String(position))
    )
  )
}

/** A native argument can remain in private host storage, but the operation
 * does not pass its identity into source code or expose it in the result. */
export const symbolBorrowsNativeArgument = (symbol: ts.Symbol, position: number): boolean =>
  symbolStatesArgumentContract(symbol, position, 'gea-host-borrow-native-argument')

/** The host does not inspect or publish a source-owned ordinary allocation
 * at this native argument position. Native target conversion is separate. */
export const symbolDoesNotPublishOrdinaryArgument = (symbol: ts.Symbol, position: number): boolean =>
  symbolStatesArgumentContract(symbol, position, 'gea-host-ordinary-argument-no-publication')

/** Reading this native property executes no source code and writes no source state. */
export const symbolStatesHostReadInert = (symbol: ts.Symbol | undefined): boolean => {
  const declarations = symbol?.declarations ?? []
  return (
    declarations.length > 0 &&
    declarations.every(
      (declaration) =>
        ts.isPropertySignature(declaration) &&
        isAmbientDeclaration(declaration) &&
        ts.getJSDocTags(declaration).some((tag) => tag.tagName.text === 'gea-host-inert-read')
    )
  )
}

/** Declaration shape eligible for a separately authenticated carrier absence. */
export const declarationCanDescribeAbsentHostMember = (declaration: ts.Declaration): boolean =>
  ts.isPropertySignature(declaration) &&
  declaration.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ReadonlyKeyword) === true &&
  (declaration.questionToken !== undefined || declaration.type?.kind === ts.SyntaxKind.UndefinedKeyword)

/** Source assignment cannot replace the descriptor for this native result.
 * A writable property still needs a configured setter for its value domain. */
export const fixedNativeResultPropertyMode = (symbol: ts.Symbol): 'readonly' | 'writable' | null => {
  const declarations = symbol.declarations ?? []
  if (declarations.length === 0) return null
  let readonly = 0
  for (const declaration of declarations) {
    if (
      !ts.isPropertySignature(declaration) ||
      !ts.getJSDocTags(declaration).some((tag) => tag.tagName.text === 'gea-host-fixed-result-property')
    )
      return null
    if (declaration.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ReadonlyKeyword)) readonly++
  }
  return readonly === 0 ? 'writable' : readonly === declarations.length ? 'readonly' : null
}

/** Formats arguments synchronously through string coercion and retains no
 * source values. Callers must separately prove the coercion cannot re-enter
 * program code before treating an argument as unescaped. */
export const symbolStatesHostStringCoercionOnly = (symbol: ts.Symbol): boolean => {
  const declarations = symbol.declarations ?? []
  return (
    declarations.length > 0 &&
    declarations.every(
      (declaration) =>
        isBodilessCallableDeclaration(declaration) &&
        isAmbientDeclaration(declaration) &&
        ts.getJSDocTags(declaration).some((tag) => tag.tagName.text === 'gea-host-string-coercion-only')
    )
  )
}

/**
 * The SECOND, narrower host effect contract: `@gea-host-no-property-writes`.
 *
 * `@gea-host-inert` states three things at once, and a native that breaks any
 * one of them can carry none of it. Measured on an HTTP server program: of the natives
 * whose calls hold the global host-mutation census open, every single one
 * breaks a clause the census was not asking about --
 * `__gea_node_timer_start_timeout` and `__gea_http_serve` retain a callback
 * and later run it, `__gea_node_net_read` returns a fresh Buffer -- while none
 * of them writes a property on anything.
 *
 * So this states ONLY the middle clause: the native does not write, define,
 * delete or re-prototype a property of any JavaScript object -- the global
 * object, an intrinsic, an argument, or anything reachable from one. It says
 * nothing about retention, and nothing about invoking program code: a native
 * MAY store an argument and MAY call back into the program, because the
 * writes that callback performs are censused where that callback is WRITTEN,
 * which is the whole argument the argument stamp rests on.
 *
 * Building and returning a NEW object is not a write under this contract: the
 * object did not exist for the program to observe, and installing its own
 * initial keys changes nothing the program already held. `__gea_node_net_read`
 * returning a Buffer and `__gea_node_process_env` returning a fresh record
 * both qualify.
 *
 * Consumed at exactly one place -- the census's unknown-callee ARGUMENT stamp,
 * whose only question is which keys a callee can put on the intrinsics its
 * arguments reach. Every other consumer of a host contract keeps asking for
 * the full `@gea-host-inert`, because retention and re-entry matter to them.
 */
export const hostNoPropertyWritesTagName = 'gea-host-no-property-writes'

/** This one declaration states the no-property-writes contract. */
export const declarationStatesNoPropertyWrites = (declaration: ts.Declaration): boolean =>
  isBodilessCallableDeclaration(declaration) &&
  isAmbientDeclaration(declaration) &&
  ts.getJSDocTags(declaration).some((tag) => tag.tagName.text === hostNoPropertyWritesTagName)

/** Enqueueing the callback runs no source code during the host call. */
export const symbolStatesDeferredCallback = (symbol: ts.Symbol): boolean => {
  const declarations = symbol.declarations ?? []
  return (
    declarations.length > 0 &&
    declarations.every(
      (declaration) =>
        declarationStatesNoPropertyWrites(declaration) &&
        ts.getJSDocTags(declaration).some((tag) => tag.tagName.text === 'gea-host-deferred-callback')
    )
  )
}

/** Every normal result is a newly allocated ordinary object. This is a
 * result-identity contract, independent of argument and callback effects. */
export const declarationReturnsFreshOrdinaryObject = (declaration: ts.Declaration): boolean =>
  (isBodilessCallableDeclaration(declaration) || (ts.isConstructorDeclaration(declaration) && !declaration.body)) &&
  isAmbientDeclaration(declaration) &&
  ts.getJSDocTags(declaration).some((tag) => tag.tagName.text === 'gea-host-fresh-ordinary-result')

export const symbolReturnsFreshOrdinaryObject = (symbol: ts.Symbol | undefined): boolean => {
  const declarations = symbol?.declarations ?? []
  return declarations.length > 0 && declarations.every(declarationReturnsFreshOrdinaryObject)
}

const nativeOrdinaryReadTags = new Set(['gea-host-read-ordinary-result', 'gea-host-read-ordinary-or-null'])
/** An authenticated native property returns an ordinary object and may
 * explicitly admit null. Its identity may change between reads. */
export const symbolReadsOrdinaryObject = (symbol: ts.Symbol): boolean => {
  const declarations = symbol.declarations ?? []
  return (
    declarations.length > 0 &&
    declarations.every(
      (declaration) =>
        ts.isPropertySignature(declaration) &&
        isAmbientDeclaration(declaration) &&
        ts.getJSDocTags(declaration).some((tag) => nativeOrdinaryReadTags.has(tag.tagName.text))
    )
  )
}

export const symbolOrdinaryReadMayBeNull = (symbol: ts.Symbol): boolean =>
  symbol.declarations?.some((declaration) =>
    ts.getJSDocTags(declaration).some((tag) => tag.tagName.text === 'gea-host-read-ordinary-or-null')
  ) === true

/** A native lookup returns an ordinary object or null and may return an existing object. */
export const symbolReturnsOrdinaryObjectOrNull = (symbol: ts.Symbol): boolean => {
  const declarations = symbol.declarations ?? []
  return (
    declarations.length > 0 &&
    declarations.every(
      (declaration) =>
        isBodilessCallableDeclaration(declaration) &&
        isAmbientDeclaration(declaration) &&
        ts.getJSDocTags(declaration).some((tag) => tag.tagName.text === 'gea-host-call-ordinary-or-null')
    )
  )
}

/** A separate layout contract: freshness alone says nothing about initial enumerable properties. */
export const freshResultHasNoEnumerableOwnProperties = (symbol: ts.Symbol): boolean =>
  symbolReturnsFreshOrdinaryObject(symbol) &&
  symbol.declarations!.every((declaration) =>
    ts.getJSDocTags(declaration).some((tag) => tag.tagName.text === 'gea-host-fresh-result-no-enumerable-own-properties')
  )

/** Primitive coercion can only use stock hooks, including the brand read inside Object.prototype.toString. */
export const freshResultUsesDefaultPrimitiveCoercion = (symbol: ts.Symbol): boolean =>
  symbolReturnsFreshOrdinaryObject(symbol) &&
  symbol.declarations!.every((declaration) =>
    ts.getJSDocTags(declaration).some((tag) => tag.tagName.text === 'gea-host-fresh-result-default-primitive-coercion')
  )

/** An allocated host object's initial own slots and host prototype chain
 * omit this key. The caller separately proves Object.prototype absence and
 * closes subsequent use of the allocation. */
export const freshResultOmitsProperty = (symbol: ts.Symbol, key: string): boolean =>
  symbolReturnsFreshOrdinaryObject(symbol) &&
  symbol.declarations!.every((declaration) =>
    ts
      .getJSDocTags(declaration)
      .some(
        (tag) =>
          tag.tagName.text === 'gea-host-fresh-result-absent-property' &&
          (ts.getTextOfJSDocComment(tag.comment) ?? '').trim() === (key.startsWith('@@') ? `Symbol.${key.slice(2)}` : key)
      )
  )

/**
 * Every declaration states one of the two contracts. `@gea-host-inert` is
 * strictly stronger, so a symbol whose declarations mix the two still writes
 * no property; one declaration carrying neither refuses the whole symbol, for
 * the same reason it does above.
 */
export const symbolWritesNoHostProperty = (symbol: ts.Symbol | undefined): boolean => {
  const declarations = symbol?.declarations ?? []
  return (
    declarations.length > 0 &&
    declarations.every((declaration) => declarationStatesHostInert(declaration) || declarationStatesNoPropertyWrites(declaration))
  )
}

/**
 * The THIRD host effect contract: `@gea-host-typed-array-element-writes`.
 *
 * `@gea-host-no-property-writes` denies every write to an argument, and a
 * native whose whole job is to fill a byte buffer the program handed it --
 * node's `buf.copy( target )`, `buf.write( text )`, `buf.writeUInt32LE( v )`
 * -- cannot carry it: those store into integer-indexed elements of a typed
 * array the program already holds. This states exactly that exception and
 * nothing wider. The native writes, defines, deletes or re-prototypes no
 * property of any JavaScript object -- the global object, an intrinsic, an
 * argument, or anything reachable from one -- EXCEPT the integer-indexed
 * element storage of a typed array it receives as its receiver or an
 * argument. Like the no-property-writes contract it says nothing about
 * retention or re-entry.
 *
 * Why that exception cannot reach an intrinsic, for the one question its
 * consumer asks. A typed array's element storage is not a property table:
 * ECMA-262 10.4.5.5 [[Set]] on a TypedArray with a CanonicalNumericIndexString
 * key goes to TypedArraySetElement on the typed array ITSELF, never consults
 * the prototype chain and never defines a property (an out-of-range index is
 * a silent no-op), and the native does not even go through [[Set]] -- it
 * stores into the viewed ArrayBuffer's data block. No intrinsic object is a
 * typed array (`%TypedArray%.prototype` and `Uint8Array.prototype` are
 * ordinary objects with no [[ViewedArrayBuffer]]), and a data block is not a
 * property of anything, so such a store installs, replaces or removes no key
 * on any intrinsic, whatever prototype chain the argument's type reaches.
 *
 * A separate tag rather than a widening of `@gea-host-no-property-writes`,
 * because that one's text is a promise about ARGUMENTS too, and a future
 * consumer reading it as "the argument's contents are unchanged" must not be
 * handed a native that changes them.
 */
export const hostTypedArrayElementWritesTagName = 'gea-host-typed-array-element-writes'

/** This one declaration states the typed-array-element-writes contract. */
export const declarationStatesTypedArrayElementWrites = (declaration: ts.Declaration): boolean =>
  isBodilessCallableDeclaration(declaration) &&
  isAmbientDeclaration(declaration) &&
  ts.getJSDocTags(declaration).some((tag) => tag.tagName.text === hostTypedArrayElementWritesTagName)

/**
 * The unknown-callee ARGUMENT STAMP's own question: can this host native put
 * any key on an intrinsic its arguments reach? Every host declaration must
 * state one of the three contracts; all three answer no (see each tag's text).
 * A standard-library overload instead has its spec-defined effect below.
 * One uncovered host overload or library mutator refuses the whole symbol.
 */
export const symbolWritesNoIntrinsicProperty = (symbol: ts.Symbol | undefined): boolean => {
  const declarations = symbol?.declarations ?? []
  return (
    declarations.length > 0 &&
    declarations.every(
      (declaration) =>
        declarationStatesHostInert(declaration) ||
        declarationStatesNoPropertyWrites(declaration) ||
        declarationStatesTypedArrayElementWrites(declaration) ||
        // A native overload may merge with a standard-library declaration
        // (timers with lib.dom, for example). The library's known effect is
        // still valid for that declaration; every non-library overload must
        // independently state its host contract.
        (declaration.getSourceFile().hasNoDefaultLib && !declarationIsStandardLibraryMutator(declaration, symbol?.getName()))
    )
  )
}

/**
 * The standard-library callables ECMA-262 specifies to create, delete or
 * redefine a property on an object reachable from their arguments or `this`.
 *
 * A library callable that escapes as a VALUE -- `.filter( Boolean )`,
 * `const decoder = decodeURIComponent`, `emitter.on( 'x', console.error )` --
 * is not a reason to distrust an intrinsic. These are spec-defined functions
 * whose behaviour this compiler already relies on everywhere it says
 * "intrinsic", and outside this list none of them writes a program-visible
 * key: the most any of them does is RUN program code (a callback, an
 * accessor, a `toJSON`), which is censused where that code is written. Only
 * the ones below can install a key themselves, and the census's own
 * reflection-mutator list is this table's seed.
 *
 * Keyed by DECLARING INTERFACE and member so that `Console.error` can never
 * be confused with a mutator of the same spelling, with `''` for the global
 * function declarations that have no interface. This is a statement about the
 * standard library, which is one fixed, versioned text; it is NOT the host
 * contract. `@gea-host-inert` stays per declaration and never inferred,
 * because a host native's behaviour is stated by whoever wrote the native.
 */
const LIBRARY_MUTATOR_MEMBERS: ReadonlyMap<string, ReadonlySet<string>> = new Map([
  ['ObjectConstructor', new Set(['assign', 'defineProperty', 'defineProperties', 'setPrototypeOf', 'freeze', 'seal', 'preventExtensions'])],
  ['Reflect', new Set(['set', 'defineProperty', 'deleteProperty', 'setPrototypeOf', 'preventExtensions', 'apply', 'construct'])],
  ['Array', new Set(['push', 'pop', 'shift', 'unshift', 'splice', 'sort', 'reverse', 'fill', 'copyWithin'])],
  ['Function', new Set(['call', 'apply', 'bind'])],
  ['CallableFunction', new Set(['call', 'apply', 'bind'])],
  ['NewableFunction', new Set(['call', 'apply', 'bind'])],
  ['', new Set(['eval', 'Function'])]
])
const TYPED_ARRAY_MUTATORS: ReadonlySet<string> = new Set(['set', 'sort', 'reverse', 'fill', 'copyWithin'])
const TYPED_ARRAY_INTERFACE = /^(Int8|Uint8|Uint8Clamped|Int16|Uint16|Int32|Uint32|Float16|Float32|Float64|BigInt64|BigUint64)Array$/

const declaringInterfaceName = (declaration: ts.Declaration): string => {
  const owner = declaration.parent
  if (owner && (ts.isInterfaceDeclaration(owner) || ts.isClassDeclaration(owner))) return owner.name?.text ?? ''
  if (owner && ts.isModuleBlock(owner) && ts.isModuleDeclaration(owner.parent)) return owner.parent.name.getText()
  if (owner && ts.isModuleDeclaration(owner)) return owner.name.getText()
  return ''
}

/** Does this symbol name one of those? Asked of every declaration: one match is enough. */
const declarationIsStandardLibraryMutator = (declaration: ts.Declaration, symbolName: string | undefined): boolean => {
  const member = (declaration as ts.NamedDeclaration).name
  const name = member && (ts.isIdentifier(member) || ts.isStringLiteralLike(member)) ? member.text : symbolName
  if (name === undefined) return false
  const owner = declaringInterfaceName(declaration)
  if (TYPED_ARRAY_INTERFACE.test(owner)) return TYPED_ARRAY_MUTATORS.has(name)
  return LIBRARY_MUTATOR_MEMBERS.get(owner)?.has(name) === true
}

export const symbolIsStandardLibraryMutator = (symbol: ts.Symbol | undefined): boolean =>
  (symbol?.declarations ?? []).some((declaration) => declarationIsStandardLibraryMutator(declaration, symbol?.getName()))
