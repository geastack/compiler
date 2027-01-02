import { isAbsolute, resolve } from 'node:path'
import ts from '#typescript'
import type { HostOwnedDeclaration, HostResultMethod } from '../plugins/model.js'
import type { ValueFlowIndex } from './normalize/flow/model.js'
import {
  declarationCanDescribeAbsentHostMember,
  symbolStatesHostReadInert,
  symbolReadsOrdinaryObject,
  symbolReturnsFreshOrdinaryObject,
  symbolReturnsOrdinaryObjectOrNull
} from './normalize/host-effect-contracts.js'

const sourcePaths = new WeakMap<ts.SourceFile, string>()
const hostPaths = new WeakMap<HostOwnedDeclaration, string>()
const hostMemberPaths = new WeakMap<HostOwnedDeclaration, ReadonlySet<string>>()

const sourcePathOf = (file: ts.SourceFile): string => {
  const known = sourcePaths.get(file)
  if (known !== undefined) return known
  const path = resolve(file.fileName)
  if (isAbsolute(file.fileName)) sourcePaths.set(file, path)
  return path
}

const hostPathOf = (configured: HostOwnedDeclaration): string => {
  const known = hostPaths.get(configured)
  if (known !== undefined) return known
  const path = resolve(configured.declarationFileName)
  if (isAbsolute(configured.declarationFileName)) hostPaths.set(configured, path)
  return path
}

const hostMemberPathsOf = (configured: HostOwnedDeclaration): ReadonlySet<string> => {
  const known = hostMemberPaths.get(configured)
  if (known) return known
  const declarations = [configured, ...(configured.compatibleDeclarations ?? [])]
  const paths = new Set(declarations.map(hostPathOf))
  if (declarations.every((declaration) => isAbsolute(declaration.declarationFileName))) hostMemberPaths.set(configured, paths)
  return paths
}

const matchesDeclaration = (symbol: ts.Symbol, declaration: ts.Declaration, configured: HostOwnedDeclaration): boolean =>
  configured.declarationName === symbol.name && sourcePathOf(declaration.getSourceFile()) === hostPathOf(configured)

/**
 * Authenticate a host claim against the checker's complete declaration set.
 *
 * Compatibility rows may explain declarations merged into the host's symbol,
 * but they can never create that symbol on their own: at least one declaration
 * must have the configured primary provenance. Every remaining declaration
 * must then be an explicitly named compatible partner.
 */
export const hasExactHostDeclaration = (symbol: ts.Symbol, configured: HostOwnedDeclaration): boolean => {
  const declarations = symbol.declarations ?? []
  if (!declarations.some((declaration) => matchesDeclaration(symbol, declaration, configured))) return false
  const compatible = configured.compatibleDeclarations ?? []
  return declarations.every(
    (declaration) =>
      matchesDeclaration(symbol, declaration, configured) ||
      compatible.some((candidate) => matchesDeclaration(symbol, declaration, candidate))
  )
}

/** Whether any declaration of this symbol has the claim's own provenance, compatible partners included. */
export const hasSomeHostDeclaration = (symbol: ts.Symbol, configured: HostOwnedDeclaration): boolean =>
  (symbol.declarations ?? []).some((declaration) =>
    [configured, ...(configured.compatibleDeclarations ?? [])].some((candidate) => matchesDeclaration(symbol, declaration, candidate))
  )

const nativeGlobals = new WeakMap<ValueFlowIndex, ReadonlyMap<string, HostOwnedDeclaration>>()
const nativeResultEventSetters = new WeakMap<ValueFlowIndex, ReadonlySet<string>>()
const nativeResultMethods = new WeakMap<ValueFlowIndex, ReadonlySet<string>>()
const nativeResultAbsentMembers = new WeakMap<ValueFlowIndex, ReadonlySet<string>>()
const nativeReflectedStringProperties = new WeakMap<ValueFlowIndex, ReadonlySet<string>>()
const nativeCaseNormalizedStringProperties = new WeakMap<ValueFlowIndex, ReadonlySet<string>>()
const nativeInertReflectedStringProperties = new WeakMap<ValueFlowIndex, ReadonlySet<string>>()
const nativeInertSingletonInstanceTests = new WeakMap<ValueFlowIndex, ReadonlySet<string>>()
const nativeInertResultPropertyReads = new WeakMap<ValueFlowIndex, ReadonlySet<string>>()
const untypedNativeResultMembers = new WeakMap<ValueFlowIndex, ReadonlySet<string>>()
const nativeSingletonAbsentMembers = new WeakMap<ValueFlowIndex, ReadonlySet<string>>()
const nativeSingletonAliases = new WeakMap<ValueFlowIndex, ReadonlySet<string>>()
const nativeResultOrdinaryArgumentMethods = new WeakMap<ValueFlowIndex, ReadonlyMap<string, ReadonlySet<number>>>()
const nativeResultProperties = new WeakMap<ValueFlowIndex, ReadonlySet<string>>()
const nativeCallbackScalarProperties = new WeakMap<ValueFlowIndex, ReadonlySet<string>>()
const nativeCallbackRegistrationMembers = new WeakMap<ValueFlowIndex, ReadonlySet<string>>()
const nativeOrdinaryResultProperties = new WeakMap<ValueFlowIndex, ReadonlySet<string>>()
const nativeOwningSingletonResultProperties = new WeakMap<ValueFlowIndex, ReadonlySet<string>>()
const absentGlobalMembers = new WeakMap<ValueFlowIndex, ReadonlyMap<string, ReadonlySet<string>>>()
const nativeGlobalMemberPresence = new WeakMap<ValueFlowIndex, ReadonlyMap<string, ReadonlyMap<string, boolean>>>()

export const attachSourceNativeGlobals = (
  flow: ValueFlowIndex,
  declarations: ReadonlyMap<string, HostOwnedDeclaration>,
  absentMembers?: ReadonlyMap<string, ReadonlySet<string>>,
  memberPresence?: ReadonlyMap<string, ReadonlyMap<string, boolean>>
): void => {
  nativeGlobals.set(flow, declarations)
  nativeResultEventSetters.set(flow, new Set([...declarations.values()].flatMap((host) => Object.keys(host.resultEventPublications ?? {}))))
  nativeInertSingletonInstanceTests.set(flow, new Set([...declarations.values()].flatMap((host) => host.singletonInertInstanceTests ?? [])))
  nativeInertResultPropertyReads.set(flow, new Set([...declarations.values()].flatMap((host) => host.resultInertPropertyReads ?? [])))
  nativeCallbackRegistrationMembers.set(
    flow,
    new Set([...declarations.values()].flatMap((host) => Object.keys(host.deferredCallbacks ?? {})))
  )
  untypedNativeResultMembers.set(
    flow,
    new Set([...declarations.values()].flatMap((host) => Object.keys(host.untypedResultBackingDeclarations ?? {})))
  )
  const reflected = [...declarations.values()].flatMap((host) => Object.entries(host.resultReflectedStringProperties ?? {}))
  nativeReflectedStringProperties.set(flow, new Set(reflected.filter(([, property]) => !property.caseNormalizedTags).map(([name]) => name)))
  nativeCaseNormalizedStringProperties.set(
    flow,
    new Set(reflected.filter(([, property]) => property.caseNormalizedTags).map(([name]) => name))
  )
  nativeInertReflectedStringProperties.set(
    flow,
    new Set(reflected.filter(([, property]) => property.getterDoesNotPublishReceiver).map(([name]) => name))
  )
  nativeResultMethods.set(
    flow,
    new Set(
      [...declarations.values()].flatMap((host) => [
        ...(host.resultVoidMethods ?? []),
        ...(host.singletonVoidMethods ?? []),
        ...Object.keys(host.resultMethods ?? {}),
        ...Object.keys(host.singletonResultMethods ?? {}),
        ...Object.values(host.singletonResultMethods ?? {}).flatMap(({ result }) =>
          typeof result === 'object' && 'indexedElement' in result ? Object.keys(result.elementLookups ?? {}) : []
        )
      ])
    )
  )
  nativeResultAbsentMembers.set(
    flow,
    new Set(
      [...declarations.values()].flatMap((host) =>
        Object.values(host.resultPropertyPresence ?? {}).flatMap((members) =>
          [...members].filter(([, present]) => !present).map(([name]) => name)
        )
      )
    )
  )
  const ordinaryArgumentMethods = new Map<string, Set<number>>()
  for (const host of declarations.values()) {
    for (const [name, method] of Object.entries(host.resultMethods ?? {})) {
      for (const position of method.ordinaryArgumentsNeverPublish ?? []) {
        if (!method.linkedArguments?.includes(position)) continue
        let positions = ordinaryArgumentMethods.get(name)
        if (!positions) ordinaryArgumentMethods.set(name, (positions = new Set()))
        positions.add(position)
      }
    }
  }
  nativeResultOrdinaryArgumentMethods.set(flow, ordinaryArgumentMethods)
  const resultProperties = new Set<string>()
  const ordinaryProperties = new Set<string>()
  const singletonProperties = new Set<string>()
  for (const host of declarations.values()) {
    for (const properties of Object.values(host.resultProperties ?? {})) {
      for (const [key, kind] of Object.entries(properties)) {
        resultProperties.add(key)
        if (kind === 'ordinary-or-null' || kind === 'sidecar-owner-or-null') ordinaryProperties.add(key)
        if (kind === 'owning-singleton') singletonProperties.add(key)
      }
    }
  }
  nativeResultProperties.set(flow, resultProperties)
  nativeCallbackScalarProperties.set(
    flow,
    new Set(
      [...declarations.values()].flatMap((host) =>
        Object.values(host.deferredCallbacks ?? {}).flatMap((contract) =>
          Object.values(contract.argumentScalarPropertyReads ?? {}).flatMap((keys) => [...keys])
        )
      )
    )
  )
  nativeOrdinaryResultProperties.set(flow, ordinaryProperties)
  nativeOwningSingletonResultProperties.set(flow, singletonProperties)
  if (absentMembers) absentGlobalMembers.set(flow, absentMembers)
  else absentGlobalMembers.delete(flow)
  if (memberPresence) nativeGlobalMemberPresence.set(flow, memberPresence)
  else nativeGlobalMemberPresence.delete(flow)
  const singletonAbsence = new Set<string>()
  for (const members of absentMembers?.values() ?? []) for (const name of members) singletonAbsence.add(name)
  for (const members of memberPresence?.values() ?? []) for (const [name, present] of members) if (!present) singletonAbsence.add(name)
  nativeSingletonAbsentMembers.set(flow, singletonAbsence)
  nativeSingletonAliases.set(flow, new Set([...declarations.values()].flatMap((host) => Object.keys(host.singletonPropertyAliases ?? {}))))
}

export const sourceNativeResultEventSetterKnown = (flow: ValueFlowIndex, name: string): boolean =>
  nativeResultEventSetters.get(flow)?.has(name) === true

export const sourceNativeResultMethodKnown = (flow: ValueFlowIndex, name: string): boolean =>
  nativeResultMethods.get(flow)?.has(name) === true

export const sourceNativeCallbackRegistrationKnown = (flow: ValueFlowIndex, name: string): boolean =>
  nativeCallbackRegistrationMembers.get(flow)?.has(name) === true

/** Syntactic candidate filter only. The receiver and its mutation receipt still need proof. */
export const sourceNativeResultAbsenceKnown = (flow: ValueFlowIndex, name: string): boolean =>
  nativeResultAbsentMembers.get(flow)?.has(name) === true

export const sourceNativeSingletonAbsenceKnown = (flow: ValueFlowIndex, name: string): boolean =>
  nativeSingletonAbsentMembers.get(flow)?.has(name) === true

export const sourceNativeSingletonAliasKnown = (flow: ValueFlowIndex, name: string): boolean =>
  nativeSingletonAliases.get(flow)?.has(name) === true

export const sourceNativeResultOrdinaryArgumentKnown = (flow: ValueFlowIndex, name: string, position: number): boolean =>
  nativeResultOrdinaryArgumentMethods.get(flow)?.get(name)?.has(position) === true

const nativeVoidMethod: HostResultMethod = { result: 'void' }

export const sourceNativeResultMethodOf = (host: HostOwnedDeclaration, name: string): HostResultMethod | null =>
  (host.resultMethods && Object.hasOwn(host.resultMethods, name) ? host.resultMethods[name] : undefined) ??
  (host.resultVoidMethods?.includes(name) ? nativeVoidMethod : null)

export const sourceNativeSingletonMethodOf = (host: HostOwnedDeclaration, name: string): HostResultMethod | null =>
  (host.singletonResultMethods && Object.hasOwn(host.singletonResultMethods, name) ? host.singletonResultMethods[name] : undefined) ??
  (host.singletonVoidMethods?.includes(name) ? nativeVoidMethod : null)

export const sourceNativeIndexedElementLookupOf = (host: HostOwnedDeclaration, origin: string, name: string) => {
  const result = sourceNativeSingletonMethodOf(host, origin)?.result
  if (
    !result ||
    typeof result !== 'object' ||
    !('indexedElement' in result) ||
    !result.elementLookups ||
    !Object.hasOwn(result.elementLookups, name)
  )
    return null
  return { indexedElement: result.indexedElement, parameter: result.elementLookups[name]! }
}

/**
 * `querySelectorAll<E extends Element = Element>(...)`: a type parameter the
 * method itself declares, defaulting to its own constraint, is that constraint
 * wherever a call states no argument, and an argument can only name a subtype
 * the same host result carries. Any other type parameter stays unresolved.
 */
const defaultedMethodTypeParameterOf = (checker: ts.TypeChecker, method: ts.MethodSignature, type: ts.Type): ts.Type => {
  if ((type.flags & ts.TypeFlags.TypeParameter) === 0) return type
  const parameter = type.symbol?.declarations?.[0]
  if (!parameter || !ts.isTypeParameterDeclaration(parameter) || parameter.parent !== method || !parameter.constraint || !parameter.default)
    return type
  const constraint = checker.getTypeFromTypeNode(parameter.constraint)
  return constraint === checker.getTypeFromTypeNode(parameter.default) ? constraint : type
}

export const declarationMatchesNativeResultMethod = (
  checker: ts.TypeChecker,
  declaration: ts.Declaration,
  method: HostResultMethod,
  receiver: ts.Identifier,
  host: HostOwnedDeclaration
): boolean => {
  if (!ts.isMethodSignature(declaration) || declaration.questionToken || !declaration.type) return false
  if (method.result === 'void') return declaration.type.kind === ts.SyntaxKind.VoidKeyword
  if (method.result === 'independent') return declaration.type.kind !== ts.SyntaxKind.VoidKeyword
  const result = checker.getTypeFromTypeNode(declaration.type)
  if ('nullableElement' in method.result) {
    const parameter = declaration.parameters[0]
    if (
      declaration.parameters.length !== 1 ||
      parameter?.type?.kind !== ts.SyntaxKind.StringKeyword ||
      parameter.dotDotDotToken ||
      parameter.questionToken ||
      !result.isUnion() ||
      result.types.length !== 2 ||
      !result.types.some((arm) => (arm.flags & ts.TypeFlags.Null) !== 0)
    )
      return false
    const element = result.types.find((arm) => (arm.flags & ts.TypeFlags.Null) === 0)
    const type = element && defaultedMethodTypeParameterOf(checker, declaration, element)
    const shapes = nativeGlobalResultTypes(checker, receiver, host, method.result.nullableElement)
    return type !== undefined && shapes.length !== 0 && shapes.every((shape) => shape === type)
  }
  if ('indexedElement' in method.result) {
    const indexed = checker.getIndexTypeOfType(result, ts.IndexKind.Number)
    const elements = (indexed?.isUnion() ? indexed.types.filter((arm) => (arm.flags & ts.TypeFlags.Undefined) === 0) : [indexed]).map(
      (element) => element && defaultedMethodTypeParameterOf(checker, declaration, element)
    )
    const shapes = nativeGlobalResultTypes(checker, receiver, host, method.result.indexedElement)
    return elements.length === 1 && elements[0] !== undefined && shapes.length !== 0 && shapes.every((shape) => shape === elements[0])
  }
  const parameter = declaration.parameters[method.result.argument]
  if (!parameter?.type || parameter.dotDotDotToken) return false
  const argument = checker.getNonNullableType(checker.getTypeFromTypeNode(parameter.type))
  return (
    argument === result ||
    (method.result.mayReturnNull === true &&
      result.isUnion() &&
      result.types.every((arm) => arm === argument || (arm.flags & ts.TypeFlags.Null) !== 0))
  )
}

export const sourceNativeResultPropertyKnown = (flow: ValueFlowIndex, name: string): boolean =>
  nativeResultProperties.get(flow)?.has(name) === true

export const sourceNativeInertSingletonInstanceTestKnown = (flow: ValueFlowIndex, name: string): boolean =>
  nativeInertSingletonInstanceTests.get(flow)?.has(name) === true

export const sourceNativeInertResultPropertyReadKnown = (flow: ValueFlowIndex, name: string): boolean =>
  nativeInertResultPropertyReads.get(flow)?.has(name) === true

export const sourceNativeCallbackScalarPropertyKnown = (flow: ValueFlowIndex, name: string): boolean =>
  nativeCallbackScalarProperties.get(flow)?.has(name) === true

export const sourceNativeOrdinaryResultPropertyKnown = (flow: ValueFlowIndex, name: string): boolean =>
  nativeOrdinaryResultProperties.get(flow)?.has(name) === true

export const sourceNativeOwningSingletonResultPropertyKnown = (flow: ValueFlowIndex, name: string): boolean =>
  nativeOwningSingletonResultProperties.get(flow)?.has(name) === true

type NamedHostValue = (ts.VariableDeclaration | ts.FunctionDeclaration | ts.ClassDeclaration | ts.ModuleDeclaration) & {
  readonly name: ts.Identifier
}
type NativeHostSymbol = ts.Symbol & { valueDeclaration: NamedHostValue }
const hostSymbols = new WeakMap<
  ts.TypeChecker,
  WeakMap<ts.Identifier, { readonly configured: HostOwnedDeclaration; readonly symbol: NativeHostSymbol | null }>
>()

const resolveNativeGlobalSymbol = (
  checker: ts.TypeChecker,
  read: ts.Identifier,
  configured: HostOwnedDeclaration,
  symbol: ts.Symbol | undefined
): NativeHostSymbol | null => {
  const declaration = symbol?.valueDeclaration
  if (
    !symbol ||
    !declaration ||
    !declaration.getSourceFile().isDeclarationFile ||
    checker.resolveName(read.text, undefined, ts.SymbolFlags.Value, false) !== symbol ||
    !hasExactHostDeclaration(symbol, configured)
  )
    return null
  if (ts.isVariableDeclaration(declaration)) {
    if (!ts.isVariableDeclarationList(declaration.parent) || (declaration.parent.flags & ts.NodeFlags.Const) === 0) return null
  } else if (
    !ts.isClassDeclaration(declaration) &&
    !ts.isModuleDeclaration(declaration) &&
    (!ts.isFunctionDeclaration(declaration) || declaration.body !== undefined)
  )
    return null
  return declaration.name && ts.isIdentifier(declaration.name) ? (symbol as NativeHostSymbol) : null
}

export const sourceNativeGlobalSymbol = (
  checker: ts.TypeChecker,
  read: ts.Identifier,
  configured: HostOwnedDeclaration
): NativeHostSymbol | null => {
  let byRead = hostSymbols.get(checker)
  if (!byRead) hostSymbols.set(checker, (byRead = new WeakMap()))
  const known = byRead.get(read)
  if (known?.configured === configured) return known.symbol
  const lexicalSymbol = checker.getSymbolAtLocation(read)
  const symbol = resolveNativeGlobalSymbol(checker, read, configured, lexicalSymbol)
  // The declaration identity is static for this checker. Mutation receipts
  // remain separate, and paths relative to the process directory stay live.
  if (
    isAbsolute(configured.declarationFileName) &&
    (configured.compatibleDeclarations ?? []).every((part) => isAbsolute(part.declarationFileName)) &&
    (lexicalSymbol?.declarations ?? []).every((part) => isAbsolute(part.getSourceFile().fileName))
  )
    byRead.set(read, { configured, symbol })
  return symbol
}

/** Read the declared alternatives separately. A type union can collapse
 * structural subtypes and hide properties available on only one layout. */
const sourceNativeCallbackType = (
  checker: ts.TypeChecker,
  receiver: ts.Identifier,
  host: HostOwnedDeclaration,
  name: string
): { declaration: ts.InterfaceDeclaration; type: ts.Type } | null => {
  const binding = sourceNativeGlobalSymbol(checker, receiver, host)
  if (!binding) return null
  const files = new Set(binding.declarations?.map((declaration) => declaration.getSourceFile()))
  const interfaces = [...files].flatMap((file) =>
    file.statements.filter(
      (statement): statement is ts.InterfaceDeclaration => ts.isInterfaceDeclaration(statement) && statement.name.text === name
    )
  )
  if (interfaces.length !== 1) return null
  const declaration = interfaces[0]!
  const symbol = checker.getSymbolAtLocation(declaration.name)
  if (!symbol || symbol.declarations?.length !== 1) return null
  return { declaration, type: checker.getDeclaredTypeOfSymbol(symbol) }
}

export const sourceNativeCallbackArgumentType = (
  checker: ts.TypeChecker,
  receiver: ts.Identifier,
  host: HostOwnedDeclaration,
  name: string
): ts.Type | null => sourceNativeCallbackType(checker, receiver, host, name)?.type ?? null

export const sourceNativeCallbackArgumentVoidMethod = (
  checker: ts.TypeChecker,
  receiver: ts.Identifier,
  host: HostOwnedDeclaration,
  registration: string,
  argument: number,
  name: string
): ts.Symbol | null => {
  const callbacks = host.deferredCallbacks
  const callback = callbacks && Object.hasOwn(callbacks, registration) ? callbacks[registration] : undefined
  const typeName = callback?.argumentTypes?.[argument]
  if (!typeName || callback?.argumentVoidMethods?.[argument]?.includes(name) !== true) return null
  const found = sourceNativeCallbackType(checker, receiver, host, typeName)
  if (!found) return null
  const method = checker.getPropertyOfType(found.type, name)
  if (!method || (method.flags & (ts.SymbolFlags.Method | ts.SymbolFlags.Optional)) !== ts.SymbolFlags.Method) return null
  const declarations = method.getDeclarations()
  if (
    !declarations?.length ||
    !declarations.every(
      (declaration) => ts.isMethodSignature(declaration) && declaration.getSourceFile() === found.declaration.getSourceFile()
    )
  )
    return null
  const signatures = checker.getTypeOfSymbolAtLocation(method, receiver).getCallSignatures()
  return signatures.length &&
    signatures.every((signature) => !signature.parameters.length && (signature.getReturnType().flags & ts.TypeFlags.Void) !== 0)
    ? method
    : null
}

export const sourceNativeCallbackPropertyLayout = (
  checker: ts.TypeChecker,
  receiver: ts.Identifier,
  host: HostOwnedDeclaration,
  name: string
): { readonly names: ReadonlySet<string>; readonly scalars: ReadonlySet<string>; readonly arrays: ReadonlyMap<string, ts.Type> } | null => {
  const found = sourceNativeCallbackType(checker, receiver, host, name)
  if (!found) return null
  const { declaration, type: map } = found
  if (checker.getIndexInfosOfType(map).length !== 0) return null
  const variants = checker.getPropertiesOfType(map)
  if (variants.length === 0) return null
  const names = new Set<string>()
  const nonScalars = new Set<string>()
  const arrays = new Map<string, ts.Type>()
  const nonArrays = new Set<string>()
  for (const variant of variants) {
    const type = checker.getTypeOfSymbolAtLocation(variant, declaration)
    for (const alternative of type.isUnion() ? type.types : [type]) {
      if ((alternative.flags & ts.TypeFlags.Object) === 0 || checker.getIndexInfosOfType(alternative).length !== 0) return null
      for (const property of checker.getPropertiesOfType(alternative)) {
        names.add(property.name)
        const type = checker.getTypeOfSymbolAtLocation(property, declaration)
        const exactDeclaration =
          property.declarations?.length &&
          property.declarations.every((member) => ts.isPropertySignature(member) && member.getSourceFile() === declaration.getSourceFile())
        const previousArray = arrays.get(property.name)
        if (exactDeclaration && checker.isArrayType(type) && (previousArray === undefined || previousArray === type))
          arrays.set(property.name, type)
        else nonArrays.add(property.name)
        if (
          !property.declarations?.length ||
          property.declarations.some(
            (member) => !ts.isPropertySignature(member) || member.getSourceFile() !== declaration.getSourceFile()
          ) ||
          (type.isUnion() ? type.types : [type]).some(
            (arm) => (arm.flags & (ts.TypeFlags.NumberLike | ts.TypeFlags.StringLike | ts.TypeFlags.BooleanLike)) === 0
          )
        )
          nonScalars.add(property.name)
      }
    }
  }
  for (const name of nonArrays) arrays.delete(name)
  return { names, scalars: new Set([...names].filter((name) => !nonScalars.has(name))), arrays }
}

export const sourceNativeGlobalOf = (flow: ValueFlowIndex, read: ts.Identifier): HostOwnedDeclaration | undefined =>
  nativeGlobals.get(flow)?.get(read.text)

/** A host reflected property can exist on a subset of its native results. */
export const sourceNativeReflectedStringPropertyKnown = (flow: ValueFlowIndex, name: string, sealed = false): boolean =>
  nativeReflectedStringProperties.get(flow)?.has(name) === true ||
  (sealed && nativeCaseNormalizedStringProperties.get(flow)?.has(name) === true)

export const sourceNativeInertReflectedStringPropertyKnown = (flow: ValueFlowIndex, name: string): boolean =>
  nativeInertReflectedStringProperties.get(flow)?.has(name) === true

export const sourceUntypedNativeResultMemberKnown = (flow: ValueFlowIndex, name: string): boolean =>
  untypedNativeResultMembers.get(flow)?.has(name) ?? false

export const sourceNativeGlobalMemberName = (
  checker: ts.TypeChecker,
  flow: ValueFlowIndex,
  name: string,
  matches: (symbol: ts.Symbol, receiver: ts.Identifier) => boolean
): boolean => {
  const declarations = nativeGlobals.get(flow)
  if (!declarations) return false
  for (const [global, configured] of declarations) {
    const declaration = checker.resolveName(global, undefined, ts.SymbolFlags.Value, false)?.valueDeclaration
    const identifier = declaration && ts.getNameOfDeclaration(declaration)
    if (!identifier || !ts.isIdentifier(identifier)) continue
    const member = sourceNativeGlobalMember(checker, identifier, configured, name)
    if (member && matches(member, identifier)) return true
  }
  return false
}

export const sourceNativeGlobalMember = (
  checker: ts.TypeChecker,
  receiver: ts.Identifier,
  configured: HostOwnedDeclaration,
  name: string
): ts.Symbol | null => {
  if (sourceNativeGlobalSymbol(checker, receiver, configured) === null) return null
  const member = checker.getPropertyOfType(checker.getTypeAtLocation(receiver), name)
  if (!member?.declarations?.length) return null
  const files = hostMemberPathsOf(configured)
  return member.declarations.every((declaration) => files.has(sourcePathOf(declaration.getSourceFile()))) ? member : null
}

const nativeGlobalResultTypes = (
  checker: ts.TypeChecker,
  receiver: ts.Identifier,
  configured: HostOwnedDeclaration,
  origin: string
): readonly ts.Type[] => {
  const operation = sourceNativeGlobalMember(checker, receiver, configured, origin)
  if (!operation) return []
  const type = checker.getTypeOfSymbolAtLocation(operation, receiver)
  const types = symbolReadsOrdinaryObject(operation)
    ? [type]
    : symbolReturnsFreshOrdinaryObject(operation) || symbolReturnsOrdinaryObjectOrNull(operation)
      ? type.getCallSignatures().map((signature) => checker.getReturnTypeOfSignature(signature))
      : []
  return types.map((result) => checker.getNonNullableType(result))
}

export const sourceNativeGlobalResultMember = (
  checker: ts.TypeChecker,
  receiver: ts.Identifier,
  configured: HostOwnedDeclaration,
  origin: string,
  name: string
): ts.Symbol | null => {
  const method = sourceNativeResultMethodOf(configured, name)
  const indexedLookup = sourceNativeIndexedElementLookupOf(configured, origin, name)
  if (!indexedLookup && !method && !Object.hasOwn(configured.resultProperties?.[origin] ?? {}, name)) return null
  const results = nativeGlobalResultTypes(checker, receiver, configured, origin)
  if (configured.resultBooleanAccessors?.[origin]?.includes(name)) {
    // A member declared only on specialized results needs the exact factory
    // overload. Never project it onto the factory's general return type.
    const access = receiver.parent
    if (!ts.isPropertyAccessExpression(access) || access.expression !== receiver || access.name.text !== origin) return null
    const call = access.parent
    if (!ts.isCallExpression(call) || call.expression !== access || call.arguments.length !== 1) return null
    const tag = call.arguments[0]!
    if (!ts.isStringLiteralLike(tag)) return null
    const signature = checker.getResolvedSignature(call)
    const parameter = signature?.getParameters()[0]
    if (!signature || !parameter) return null
    const literal = checker.getTypeOfSymbolAtLocation(parameter, tag)
    if (!literal.isStringLiteral() || literal.value !== tag.text) return null
    const selected = checker.getReturnTypeOfSignature(signature)
    if (!results.includes(selected)) return null
    const property = checker.getPropertyOfType(selected, name)
    const declarations = property?.declarations
    if (
      !property ||
      declarations?.length !== 1 ||
      !ts.isPropertySignature(declarations[0]!) ||
      !hostMemberPathsOf(configured).has(sourcePathOf(declarations[0]!.getSourceFile())) ||
      declarations[0]!.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ReadonlyKeyword) ||
      !(checker.getTypeOfSymbolAtLocation(property, receiver).flags & ts.TypeFlags.Boolean)
    )
      return null
    return property
  }
  const members = results.map((result) => checker.getPropertyOfType(result, name))
  const member = members[0]
  if (!member || !members.every((candidate) => candidate === member)) return null
  const hostFiles = hostMemberPathsOf(configured)
  // A host setter can change the value while preserving the published result
  // domain. The receipt still checks mutations for both kinds of property.
  return member?.declarations?.length &&
    member.declarations.every(
      (declaration) =>
        hostFiles.has(sourcePathOf(declaration.getSourceFile())) &&
        (indexedLookup
          ? declarationMatchesIndexedLookup(checker, declaration, receiver, configured, indexedLookup)
          : method
            ? declarationMatchesNativeResultMethod(checker, declaration, method, receiver, configured)
            : ts.isPropertySignature(declaration) &&
              (declaration.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ReadonlyKeyword) ||
                ts.getJSDocTags(declaration).some((tag) => tag.tagName.text === 'gea-host-fixed-result-property')))
    )
    ? member
    : null
}

const declarationMatchesIndexedLookup = (
  checker: ts.TypeChecker,
  declaration: ts.Declaration,
  receiver: ts.Identifier,
  host: HostOwnedDeclaration,
  lookup: NonNullable<ReturnType<typeof sourceNativeIndexedElementLookupOf>>
): boolean => {
  if (
    !ts.isMethodSignature(declaration) ||
    declaration.questionToken ||
    declaration.parameters.length !== 1 ||
    !declaration.type ||
    !ts.isUnionTypeNode(declaration.type)
  )
    return false
  const parameter = declaration.parameters[0]!
  const kind = lookup.parameter === 'number' ? ts.SyntaxKind.NumberKeyword : ts.SyntaxKind.StringKeyword
  if (parameter.type?.kind !== kind || parameter.dotDotDotToken || parameter.questionToken) return false
  const results = declaration.type.types.filter((part) => !ts.isLiteralTypeNode(part) || part.literal.kind !== ts.SyntaxKind.NullKeyword)
  if (declaration.type.types.length !== 2 || results.length !== 1) return false
  const result = checker.getTypeFromTypeNode(results[0]!)
  const shapes = nativeGlobalResultTypes(checker, receiver, host, lookup.indexedElement)
  return shapes.length !== 0 && shapes.every((shape) => shape === result)
}

export const sourceNativeGlobalResultReadIsInert = (
  checker: ts.TypeChecker,
  receiver: ts.Identifier,
  configured: HostOwnedDeclaration,
  origin: string,
  name: string,
  through?: string
): boolean => {
  if (!configured.resultInertPropertyReads?.includes(name)) return false
  const link = through === undefined ? null : sourceNativeGlobalResultMember(checker, receiver, configured, origin, through)
  const types = link
    ? [checker.getNonNullableType(checker.getTypeOfSymbolAtLocation(link, receiver))]
    : through === undefined
      ? nativeGlobalResultTypes(checker, receiver, configured, origin)
      : []
  const hostFiles = hostMemberPathsOf(configured)
  return (
    types.length > 0 &&
    types.every((type) => {
      const member = checker.getPropertyOfType(type, name)
      return (
        symbolStatesHostReadInert(member) &&
        member?.declarations?.every((declaration) => hostFiles.has(sourcePathOf(declaration.getSourceFile()))) === true
      )
    })
  )
}

const sourceNativeMemberWithPresence = (
  checker: ts.TypeChecker,
  flow: ValueFlowIndex,
  receiver: ts.Identifier,
  key: string,
  present: boolean
): HostOwnedDeclaration | undefined => {
  const stated =
    nativeGlobalMemberPresence.get(flow)?.get(receiver.text)?.get(key) ??
    (absentGlobalMembers.get(flow)?.get(receiver.text)?.has(key) ? false : undefined)
  if (stated !== present) return undefined
  const configured = sourceNativeGlobalOf(flow, receiver)
  if (!configured) return undefined
  const member = sourceNativeGlobalMember(checker, receiver, configured, key)
  return member?.declarations?.every((declaration) => {
    if (!ts.isPropertySignature(declaration) || !declaration.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ReadonlyKeyword))
      return false
    if (present) return !declaration.questionToken
    // The exact carrier supplies a stronger absence fact than the optional
    // member's source type, which also describes hosts that implement it.
    return (
      declaration.type?.kind === ts.SyntaxKind.UndefinedKeyword ||
      (configured.nativePropertyCarrier !== undefined && declaration.questionToken !== undefined)
    )
  })
    ? configured
    : undefined
}

export const sourceNativeAbsentMemberOf = (
  checker: ts.TypeChecker,
  flow: ValueFlowIndex,
  receiver: ts.Identifier,
  key: string
): HostOwnedDeclaration | undefined => sourceNativeMemberWithPresence(checker, flow, receiver, key, false)

export const sourceNativePresentMemberOf = (
  checker: ts.TypeChecker,
  flow: ValueFlowIndex,
  receiver: ts.Identifier,
  key: string
): HostOwnedDeclaration | undefined => sourceNativeMemberWithPresence(checker, flow, receiver, key, true)

export const sourceNativeGlobalOrdinaryProperty = (
  checker: ts.TypeChecker,
  receiver: ts.Identifier,
  configured: HostOwnedDeclaration,
  name: string
): ts.Symbol | null => {
  const member = sourceNativeGlobalMember(checker, receiver, configured, name)
  return member && symbolReadsOrdinaryObject(member) ? member : null
}

export const sourceNativeGlobalInitiallyLacksMember = (
  checker: ts.TypeChecker,
  receiver: ts.Identifier,
  configured: HostOwnedDeclaration,
  name: string
): boolean => {
  if (!configured.initiallyClosedPropertySurface || !sourceNativeGlobalSymbol(checker, receiver, configured)) return false
  const type = checker.getTypeAtLocation(receiver)
  return (
    (type.flags & ts.TypeFlags.Object) !== 0 && !checker.getPropertyOfType(type, name) && checker.getIndexInfosOfType(type).length === 0
  )
}

export const sourceNativeGlobalInitiallyLacksPrefix = (
  checker: ts.TypeChecker,
  receiver: ts.Identifier,
  configured: HostOwnedDeclaration,
  prefix: string
): boolean => {
  if (!prefix || !configured.initiallyClosedPropertySurface || !sourceNativeGlobalSymbol(checker, receiver, configured)) return false
  const type = checker.getTypeAtLocation(receiver)
  return (
    (type.flags & ts.TypeFlags.Object) !== 0 &&
    checker.getIndexInfosOfType(type).length === 0 &&
    type.getProperties().every((member) => !member.name.startsWith(prefix))
  )
}

const sourceNativeGlobalResultInitiallyLacksKeys = (
  checker: ts.TypeChecker,
  receiver: ts.Identifier,
  configured: HostOwnedDeclaration,
  origin: string,
  matches: (name: string) => boolean,
  through?: string
): boolean => {
  if (through === undefined && !configured.resultsInitiallyClosedPropertySurface?.includes(origin)) return false
  if (
    Object.entries(configured.resultReflectedStringProperties ?? {}).some(
      ([name, property]) =>
        matches(name) && (through !== undefined || !property.possibleOrigins || property.possibleOrigins.includes(origin))
    )
  )
    return false
  if (
    through !== undefined &&
    (!configured.sourceOwnsPropertySidecar || configured.resultProperties?.[origin]?.[through] !== 'sidecar-owner-or-null')
  )
    return false
  const link = through === undefined ? null : sourceNativeGlobalResultMember(checker, receiver, configured, origin, through)
  const types = link
    ? [checker.getNonNullableType(checker.getTypeOfSymbolAtLocation(link, receiver))]
    : through === undefined
      ? nativeGlobalResultTypes(checker, receiver, configured, origin)
      : []
  return (
    types.length > 0 &&
    types.every((type) => {
      const alternatives = type.isUnion() ? type.types : [type]
      return alternatives.every(
        (result) =>
          (result.flags & ts.TypeFlags.Object) !== 0 &&
          checker.getIndexInfosOfType(result).length === 0 &&
          result.getProperties().every((member) => !matches(member.name))
      )
    })
  )
}

export const sourceNativeGlobalResultInitiallyLacksPrefix = (
  checker: ts.TypeChecker,
  receiver: ts.Identifier,
  configured: HostOwnedDeclaration,
  origin: string,
  prefix: string,
  through?: string
): boolean =>
  !!prefix && sourceNativeGlobalResultInitiallyLacksKeys(checker, receiver, configured, origin, (name) => name.startsWith(prefix), through)

export const sourceNativeGlobalResultInitiallyLacksMember = (
  checker: ts.TypeChecker,
  receiver: ts.Identifier,
  configured: HostOwnedDeclaration,
  origin: string,
  member: string,
  through?: string
): boolean =>
  (through === undefined && sourceNativeResultAbsentMemberSymbols(checker, receiver, configured, origin, member) !== null) ||
  sourceNativeGlobalResultInitiallyLacksKeys(
    checker,
    receiver,
    configured,
    origin,
    (name) => name === member || (member.startsWith('@@') && name.startsWith(`__@${member.slice(2)}@`)),
    through
  )

/** A host-owned readonly declaration can spell a member the result carrier omits. */
export const sourceNativeResultAbsentMemberSymbols = (
  checker: ts.TypeChecker,
  receiver: ts.Identifier,
  configured: HostOwnedDeclaration,
  origin: string,
  name: string
): readonly ts.Symbol[] | null => {
  if (
    configured.resultPropertyPresence?.[origin]?.get(name) !== false ||
    !configured.resultsInitiallyClosedPropertySurface?.includes(origin)
  )
    return null
  const results = nativeGlobalResultTypes(checker, receiver, configured, origin)
  const files = hostMemberPathsOf(configured)
  const symbols = new Set<ts.Symbol>()
  for (const result of results) {
    for (const alternative of result.isUnion() ? result.types : [result]) {
      if ((alternative.flags & ts.TypeFlags.Object) === 0 || checker.getIndexInfosOfType(alternative).length !== 0) return null
      const member = checker.getPropertyOfType(alternative, name)
      if (
        !member?.declarations?.length ||
        !member.declarations.every(
          (declaration) => files.has(sourcePathOf(declaration.getSourceFile())) && declarationCanDescribeAbsentHostMember(declaration)
        )
      )
        return null
      symbols.add(member)
    }
  }
  return symbols.size === 0 ? null : [...symbols]
}

export const sourceNativeConstructionInitiallyLacksMember = (
  checker: ts.TypeChecker,
  receiver: ts.Identifier,
  configured: HostOwnedDeclaration,
  member: string
): boolean => {
  if (!configured.constructionResultInitiallyClosedPropertySurface) return false
  const symbol = sourceNativeGlobalSymbol(checker, receiver, configured)
  if (!symbol || !ts.isClassDeclaration(symbol.valueDeclaration)) return false
  const instance = checker.getDeclaredTypeOfSymbol(symbol)
  return (
    (instance.flags & ts.TypeFlags.Object) !== 0 &&
    checker.getIndexInfosOfType(instance).length === 0 &&
    !checker.getPropertyOfType(instance, member)
  )
}
