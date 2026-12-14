import ts from '#typescript'
import type { StructuralTypeId } from '../../identity/ids.js'
import type { StructuralTypeTable } from '../model/structural-type-table.js'
import type { ValueFlowIndex, ValueWrite } from './flow/model.js'
import type { ParameterBindingCensus } from './parameter-bindings.js'
import { containsUnstatedPosition } from './derived-expression-type.js'
import {
  dominatingBindingValueOf,
  functionLocalBindingWritesAreComplete,
  localBindingOverwriteBefore,
  localBranchOverwriteBefore,
  primitiveCompoundStoreOf,
  sourceBindingValuesOf
} from './flow/value-provenance.js'
import { forwardedBinaryResultOf } from './flow/expression-result.js'
import { classConstructorKeepsInstanceOf } from './flow/member-call-forwarding.js'
import { sourceExecutionGuardsOf } from './flow/private-initial-condition.js'
import { outermostErasureOf, unwrapErasedExpression } from './producers/erasure.js'
import { readsStatedDynamicValue } from './stated-dynamic-value.js'

export const freshCopyTargetCandidate = (call: ts.CallExpression): ts.ObjectLiteralExpression | undefined => {
  const target = call.arguments[0]
  return target && ts.isObjectLiteralExpression(target) && target.properties.length === 0 ? target : undefined
}

/**
 * Complete a synthesized local union in the SAME specialization view as its
 * writes. A ts.Type member list can still contain erased positions (Function
 * inside a parameter tuple); the source expression's structural type already
 * has their physical callable signatures. Storing that value must not erase it
 * back to Function. The flow index supplies every write, never a syntax scan.
 */
export const createLocalUnionResolver = (
  checker: ts.TypeChecker,
  table: StructuralTypeTable,
  census: ParameterBindingCensus,
  flow: ValueFlowIndex | undefined,
  read: (node: ts.Node) => StructuralTypeId,
  refinedSourceAt: (node: ts.Node) => StructuralTypeId | null = () => null,
  sourceCallResultAt: (node: ts.Node) => StructuralTypeId | null = () => null,
  sourcePropertyWriterAt: (node: ts.PropertyAccessExpression, allowSourceConstruction?: boolean) => StructuralTypeId | null = () => null,
  propertySnapshotTypeAt: (node: ts.PropertyAccessExpression) => StructuralTypeId | null = () => null,
  sourceNumberCompletionsOf: (values: readonly ts.Expression[]) => boolean = () => false,
  freshCopyResultAt: (node: ts.Expression) => StructuralTypeId | null = () => null,
  copyWriterIsUnentered: (store: ts.BinaryExpression) => boolean = () => false,
  sourceCallCandidateAt?: (node: ts.Expression) => boolean,
  bindingReadExcludesUndefined: (read: ts.Identifier) => boolean = () => false,
  mapClassInstance?: (type: ts.InterfaceType) => StructuralTypeId
): {
  readonly typeAt: (node: ts.Node) => StructuralTypeId | null
  readonly reachingTypeAt: (read: ts.Identifier) => StructuralTypeId | null
  readonly presentTypeAt: (read: ts.Identifier) => StructuralTypeId | null
  readonly overwrittenTypeAt: (read: ts.Expression) => StructuralTypeId | null
  readonly inferredInitializerTypeAt: (read: ts.Expression) => StructuralTypeId | null
  readonly freshCopyReadTypeAt: (read: ts.Identifier) => StructuralTypeId | null
  readonly numericLoopInitializerTypeAt: (read: ts.Identifier) => StructuralTypeId | null
} => {
  // Created on first use: one resolver is built per structural view (907 on
  // a 48K-line app) and most never resolve a local, so four empty hash tables
  // per view were held for the whole compile.
  let memo: Map<ts.VariableDeclaration, StructuralTypeId | null> | undefined
  let freshCopyRefined: WeakSet<ts.VariableDeclaration> | undefined
  let pending: Set<ts.VariableDeclaration> | undefined
  let sourceRefined: Set<ts.VariableDeclaration> | undefined
  let sourceCallRefined: Set<ts.VariableDeclaration> | undefined
  let nativeWriteRefined: Set<ts.VariableDeclaration> | undefined
  let writeTypes: WeakMap<ts.VariableDeclaration, ReadonlyMap<ts.Expression, StructuralTypeId>> | undefined
  let reachingTypes: WeakMap<ts.Identifier, StructuralTypeId | null> | undefined
  let numericLoopTypes: WeakMap<ts.VariableDeclaration, StructuralTypeId | null> | undefined
  const localOf = (node: ts.Node): ts.VariableDeclaration | null => {
    if (!ts.isIdentifier(node)) return null
    const declarations = checker.getSymbolAtLocation(node)?.declarations
    const declaration = declarations?.length === 1 ? declarations[0] : undefined
    return declaration && ts.isVariableDeclaration(declaration) ? declaration : null
  }
  let sourceCallSeeds: WeakMap<ts.VariableDeclaration, boolean> | undefined
  const hasSourceCallSeed = (declaration: ts.VariableDeclaration): boolean => {
    if (!flow || !sourceCallCandidateAt) return true
    const seeds = (sourceCallSeeds ??= new WeakMap())
    const seed = seeds.get(declaration)
    if (seed !== undefined) return seed
    const inventory = new Set([declaration])
    for (const binding of inventory) {
      const known = seeds.get(binding)
      if (known === false) continue
      if (known === true) {
        seeds.set(declaration, true)
        return true
      }
      for (const write of flow.writesToDeclaration(binding)) {
        if (write.slot !== 'whole' || !write.value) continue
        if (sourceCallCandidateAt(write.value)) {
          seeds.set(declaration, true)
          return true
        }
        const upstream = localOf(write.value)
        if (upstream) inventory.add(upstream)
      }
    }
    // Nothing in a closed alias cycle can supply a source-call refinement
    // unless a writer is itself a candidate. These are syntax facts only.
    for (const binding of inventory) seeds.set(binding, false)
    return false
  }
  const overwrittenLocalSource = (expression: ts.Expression): ts.Expression | null => {
    let value = unwrapErasedExpression(expression)
    while (ts.isBinaryExpression(value)) {
      const source = forwardedBinaryResultOf(value)
      if (source === null) break
      value = unwrapErasedExpression(source)
    }
    if (!flow || !ts.isIdentifier(value)) return null
    const declaration = localOf(value)
    if (!declaration || localBindingOverwriteBefore(flow, declaration, value) < 0) return null
    const origins = sourceBindingValuesOf(checker, flow, declaration, undefined, value)
    const origin = origins?.length === 1 ? origins[0] : undefined
    return origin && origin !== declaration.initializer && origin !== expression ? origin : null
  }
  const recurrenceWriterSourceOf = (expression: ts.Expression, destination: ts.VariableDeclaration): ts.Expression => {
    if (!flow) return expression
    let value = unwrapErasedExpression(expression)
    const seen = new Set([destination])
    while (ts.isIdentifier(value)) {
      const declaration = localOf(value)
      if (!declaration || seen.has(declaration) || localBindingOverwriteBefore(flow, declaration, value) < 0) break
      const origins = sourceBindingValuesOf(checker, flow, declaration, undefined, value)
      if (origins?.length !== 1) break
      seen.add(declaration)
      value = unwrapErasedExpression(origins[0]!)
    }
    return value
  }
  const concreteRefinement = (id: StructuralTypeId, requireMemberTypes: boolean, visited = new Set<StructuralTypeId>()): boolean => {
    if (visited.has(id)) return true
    if (table.isOpen(id)) return false
    visited.add(id)
    const shape = table.get(id).shape
    if (shape.kind === 'primitive') return shape.primitive !== 'any' && shape.primitive !== 'unknown'
    if (shape.kind === 'union') return shape.members.every((member) => concreteRefinement(member, requireMemberTypes, visited))
    if (shape.kind === 'object' && requireMemberTypes)
      return shape.members.every((member) => concreteRefinement(member.type, requireMemberTypes, visited))
    return shape.kind !== 'unresolved' && shape.kind !== 'type-parameter'
  }
  const resolve = (declaration: ts.VariableDeclaration): StructuralTypeId | null => {
    if (!flow || declaration.type || !ts.isIdentifier(declaration.name)) return null
    const cached = memo?.get(declaration)
    if (cached !== undefined) {
      if (cached === null || table.reusable(cached)) return cached
      memo?.delete(declaration)
      writeTypes?.delete(declaration)
      sourceRefined?.delete(declaration)
      sourceCallRefined?.delete(declaration)
      nativeWriteRefined?.delete(declaration)
      freshCopyRefined?.delete(declaration)
    }
    if (pending?.has(declaration)) return null
    const writes = flow.writesToDeclaration(declaration).filter((write) => write.slot === 'whole')
    if (writes.some((write) => write.edge === 'compound-assignment'))
      return numericLoopTypeOf(declaration, writes) ?? numericRecurrenceStorageOf(declaration, writes)
    if (
      !writes.length ||
      writes.some((write) => !write.value || (write.edge !== 'declaration-initializer' && write.edge !== 'identifier-assignment'))
    )
      return null
    const inFlight = (pending ??= new Set())
    inFlight.add(declaration)
    try {
      return resolveWrites(flow, declaration, writes)
    } finally {
      inFlight.delete(declaration)
    }
  }
  const resolveWrites = (
    flow: ValueFlowIndex,
    declaration: ts.VariableDeclaration,
    allWrites: readonly ValueWrite[]
  ): StructuralTypeId | null => {
    const privateInferredJavaScript =
      (declaration.getSourceFile().flags & ts.NodeFlags.JavaScriptFile) !== 0 &&
      ts.getJSDocType(declaration) === undefined &&
      functionLocalBindingWritesAreComplete(flow, declaration)
    const copies = privateInferredJavaScript ? allWrites.map((write) => freshCopyResultAt(write.value!)) : []
    const hasFreshCopy = copies.some((result) => result !== null)
    // A copy loop can have a native entry seed and native backedge while an
    // unentered assignment still contributes a checker-erased value.
    const included = hasFreshCopy
      ? allWrites.map(
          (write, index) =>
            copies[index] !== null ||
            write.edge !== 'identifier-assignment' ||
            !ts.isBinaryExpression(write.site) ||
            !copyWriterIsUnentered(write.site)
        )
      : null
    const writes = included ? allWrites.filter((_, index) => included[index]) : allWrites
    const freshCopies = included ? copies.filter((_, index) => included[index]) : copies
    const initialized = declaration.initializer
    if (
      privateInferredJavaScript &&
      writes.length === 1 &&
      initialized &&
      writes[0]!.value === initialized &&
      (ts.isPropertyAccessExpression(initialized) || ts.isElementAccessExpression(initialized)) &&
      !ts.isOptionalChain(initialized) &&
      (checker.getTypeAtLocation(initialized).flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) !== 0 &&
      !readsStatedDynamicValue(census.statedTypeAt, initialized)
    ) {
      const actual = read(initialized)
      if (table.reusable(actual) && concreteRefinement(actual, false)) {
        // The only write copies the evaluated field carrier. The checker’s
        // erased view of the same expression cannot change this local cell.
        ;(nativeWriteRefined ??= new Set()).add(declaration)
        ;(memo ??= new Map()).set(declaration, actual)
        return actual
      }
    }
    // A proved own Function replacement can have a different result from the
    // checker's inherited .call signature. It owns this writer's value; every
    // other writer still contributes its actual structural type. An inferred
    // value alias carries that same result domain, not the old checker answer.
    const sourceCalls = writes.map((write) => {
      const value = write.value as ts.Expression
      const direct = sourceCallResultAt(value)
      if (direct !== null) return direct
      const alias = localOf(value)
      const result = alias && hasSourceCallSeed(alias) ? resolve(alias) : null
      return alias && sourceCallRefined?.has(alias) ? result : null
    })
    const hasSourceCall = sourceCalls.some((result) => result !== null)
    const unionArms = census.unionArmsAt(declaration)
    // Through a whole-local copy or chained assignment, a sequenced store
    // names the exact value the destination receives. A broader upstream
    // union can still size the temporary, but cannot supply more values to
    // this write than its executable definition can reach.
    const overwritten = privateInferredJavaScript ? writes.map((write) => overwrittenLocalSource(write.value!)) : []
    const initializer = declaration.initializer
    const snapshot =
      privateInferredJavaScript && initializer && ts.isPropertyAccessExpression(initializer) ? propertySnapshotTypeAt(initializer) : null
    let usedOverwrittenSource = false
    const readWriter = (value: ts.Expression, ordinal: number): StructuralTypeId => {
      if (snapshot !== null && value === initializer) {
        usedOverwrittenSource = true
        return snapshot
      }
      const source = overwritten[ordinal]
      if (source !== null && source !== undefined) {
        const reported = read(source)
        const type =
          hasFreshCopy &&
          !concreteRefinement(reported, false) &&
          ts.isPropertyAccessExpression(source) &&
          !ts.isPropertyAccessChain(source) &&
          !readsStatedDynamicValue(census.statedTypeAt, source)
            ? (sourcePropertyWriterAt(source) ?? reported)
            : reported
        if (concreteRefinement(type, false)) {
          usedOverwrittenSource = true
          return type
        }
      }
      const observed = read(value)
      const field = unwrapErasedExpression(value)
      if (
        privateInferredJavaScript &&
        !concreteRefinement(observed, false) &&
        ts.isPropertyAccessExpression(field) &&
        !ts.isPropertyAccessChain(field) &&
        localOf(unwrapErasedExpression(field.expression)) === declaration &&
        !readsStatedDynamicValue(census.statedTypeAt, field)
      ) {
        // Reading via this cell's layout during its own census can see only
        // the checker's erased view. The source completion proof already
        // follows the reaching definition of the receiver and its own slot.
        const stored = sourcePropertyWriterAt(field)
        if (stored !== null) {
          usedOverwrittenSource = true
          return stored
        }
      }
      return observed
    }
    let nativeWrites: StructuralTypeId[] | undefined
    if (!unionArms && !hasSourceCall && !hasFreshCopy) {
      // Descriptor queries refine an ambient return only when every writer
      // establishes the same concrete descriptor. The own-call result proof
      // above is separate and does not broaden this descriptor authority.
      const refinements = writes.map((write) => refinedSourceAt(write.value as ts.Expression))
      const first = refinements[0]
      if (first && refinements.every((id) => id === first) && concreteRefinement(first, true)) {
        ;(sourceRefined ??= new Set()).add(declaration)
      } else {
        // The checker can consider a JS assignment to a concrete cell
        // silent even when source layout already knows the value it stores.
        // Let that same layout size the complete local writer set.
        if (privateInferredJavaScript) {
          const copied = overwritten.some((source, i) => {
            if (source === null) return false
            const reported = checker.getTypeAtLocation(writes[i]!.value!)
            const actual = checker.getTypeAtLocation(source)
            return actual !== reported && !checker.isTypeAssignableTo(actual, reported)
          })
          const ambiguous =
            writes.length > 1 &&
            writes.some(
              (write) =>
                (checker.getTypeAtLocation(write.value!).flags &
                  (ts.TypeFlags.Any | ts.TypeFlags.Unknown | ts.TypeFlags.Null | ts.TypeFlags.Undefined)) !==
                0
            )
          const actual =
            copied || ambiguous || snapshot !== null
              ? writes.map((write, i) =>
                  snapshot !== null && write.value === initializer ? snapshot : read(overwritten[i] ?? write.value!)
                )
              : []
          const recoveredArrayField = actual.some((type, i) => {
            const value = unwrapErasedExpression(writes[i]!.value!)
            if (
              !ts.isPropertyAccessExpression(value) ||
              ts.isPropertyAccessChain(value) ||
              (checker.getTypeAtLocation(value).flags & ts.TypeFlags.Any) === 0 ||
              table.isOpen(type)
            )
              return false
            const shape = table.get(type).shape
            if (shape.kind === 'array') return true
            if (shape.kind !== 'union' || shape.members.some((arm) => table.isOpen(arm))) return false
            const members = shape.members.map((arm) => table.get(arm).shape)
            return (
              members.filter((arm) => arm.kind === 'array').length === 1 &&
              members.every((arm) => arm.kind === 'array' || (arm.kind === 'primitive' && ['null', 'undefined'].includes(arm.primitive)))
            )
          })
          // A cursor that is repeatedly replaced by an own field can outgrow
          // its initializer before the checker can infer a stable local type.
          // The same source field census that types its reads supplies only
          // the still-open writers, without treating a different view of the
          // field as a runtime conversion.
          if (
            actual.some((type) => !concreteRefinement(type, false)) &&
            (recoveredArrayField ||
              writes.some((write) => {
                const value = unwrapErasedExpression(write.value!)
                return ts.isPropertyAccessExpression(value) && localOf(unwrapErasedExpression(value.expression)) === declaration
              }))
          ) {
            for (const [i, type] of actual.entries()) {
              if (concreteRefinement(type, false)) continue
              const value = unwrapErasedExpression(overwritten[i] ?? writes[i]!.value!)
              if (
                ts.isPropertyAccessExpression(value) &&
                !ts.isPropertyAccessChain(value) &&
                (!recoveredArrayField || !readsStatedDynamicValue(census.statedTypeAt, value.expression))
              )
                actual[i] = sourcePropertyWriterAt(value, recoveredArrayField) ?? type
            }
          }
          // A record with an explicitly open field still has a native
          // layout. Only the writer's own carrier has to be concrete here.
          if ((copied || snapshot !== null || new Set(actual).size > 1) && actual.every((id) => concreteRefinement(id, false)))
            nativeWrites = actual
          if (nativeWrites === undefined && ambiguous) {
            const declared = census.typeAt(declaration) ?? checker.getTypeAtLocation(declaration)
            const onlyAbsent = (type: ts.Type): boolean => (type.flags & (ts.TypeFlags.Null | ts.TypeFlags.Undefined)) !== 0
            if ((declared.isUnion() ? declared.types : [declared]).every(onlyAbsent)) {
              // An untyped recurrence may copy a genuinely dynamic result
              // into a cell otherwise written only with nullish values.
              // The nullish seeds cannot make the storage an assertion.
              const writers = writes.map((write) => read(write.value!))
              const kinds = writers.map((id) => (table.isOpen(id) ? null : table.get(id).shape))
              if (
                kinds.every((shape) => shape?.kind === 'primitive' && ['null', 'undefined', 'any', 'unknown'].includes(shape.primitive)) &&
                kinds.some((shape) => shape?.kind === 'primitive' && (shape.primitive === 'any' || shape.primitive === 'unknown'))
              ) {
                const dynamic = table.intern({ kind: 'primitive', primitive: 'any' })
                ;(nativeWriteRefined ??= new Set()).add(declaration)
                ;(memo ??= new Map()).set(declaration, dynamic)
                return dynamic
              }
            }
          }
        }
        if (nativeWrites === undefined) {
          return null
        }
        ;(nativeWriteRefined ??= new Set()).add(declaration)
      }
    }
    if (hasSourceCall) (sourceCallRefined ??= new Set()).add(declaration)
    if (hasFreshCopy) {
      ;(nativeWriteRefined ??= new Set()).add(declaration)
      ;(freshCopyRefined ??= new WeakSet()).add(declaration)
    }
    const members =
      nativeWrites ??
      writes.map(
        (write, ordinal) =>
          sourceCalls[ordinal] ??
          freshCopies[ordinal] ??
          (unionArms || (hasFreshCopy && overwritten[ordinal] != null) ? readWriter(write.value!, ordinal) : read(write.value!))
      )
    if (ts.isIdentifier(declaration.name) && declaration.name.text === process.env.GEA_LOCAL_STORAGE_DEBUG) {
      const file = declaration.getSourceFile()
      const lineOf = (node: ts.Node): number => file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1
      const shapesOf = (id: StructuralTypeId): unknown => {
        const describe = (type: StructuralTypeId) => {
          const shape = table.get(type).shape
          return [type, shape.kind === 'primitive' ? shape.primitive : shape.kind]
        }
        const shape = table.get(id).shape
        return shape.kind === 'union' ? shape.members.map(describe) : describe(id)
      }
      let ordinal = 0
      const writers = allWrites.map((write, index) => {
        const retained = included?.[index] !== false
        const type = retained ? members[ordinal++] : undefined
        return {
          line: lineOf(write.site),
          value: write.value!.getText(file).slice(0, 170),
          ...(type === undefined ? { excluded: true } : { carriers: shapesOf(type) })
        }
      })
      console.error('[LOCAL-WRITERS]', JSON.stringify({ file: file.fileName, line: lineOf(declaration), hasFreshCopy, writers }))
    }
    if (usedOverwrittenSource && members.every((id) => concreteRefinement(id, false))) {
      ;(nativeWriteRefined ??= new Set()).add(declaration)
    }
    if (new Set(members).size > 1) {
      ;(writeTypes ??= new WeakMap()).set(declaration, new Map(writes.map((write, i) => [write.value as ts.Expression, members[i]!])))
    }
    // An uninitialized lexical binding holds undefined until its first write.
    if (!declaration.initializer) members.push(table.intern({ kind: 'primitive', primitive: 'undefined' }))
    const result = table.intern({ kind: 'union', members })
    ;(memo ??= new Map()).set(declaration, result)
    return result
  }
  const numericLoopTypeOf = (declaration: ts.VariableDeclaration, writes: readonly ValueWrite[]): StructuralTypeId | null => {
    const known = numericLoopTypes?.get(declaration)
    if (known !== undefined) return known
    const prove = (): StructuralTypeId | null => {
      if (!flow || declaration.type || ts.getJSDocType(declaration) || !ts.isIdentifier(declaration.name)) return null
      const { parent } = declaration
      const loop = parent.parent
      const initial = declaration.initializer
      if (
        !initial ||
        !ts.isIdentifier(unwrapErasedExpression(initial)) ||
        !ts.isVariableDeclarationList(parent) ||
        !ts.isForStatement(loop) ||
        loop.initializer !== parent ||
        (declaration.getSourceFile().flags & ts.NodeFlags.JavaScriptFile) === 0 ||
        !functionLocalBindingWritesAreComplete(flow, declaration) ||
        !writes.some((write) => write.edge === 'compound-assignment')
      )
        return null
      const values: ts.Expression[] = [initial]
      for (const reference of flow.referencesToDeclaration(declaration)) {
        if (reference === declaration.name) continue
        if (
          reference.getStart() < parent.end ||
          reference.end > loop.end ||
          ts.findAncestor(reference, ts.isFunctionLike) !== ts.findAncestor(declaration, ts.isFunctionLike)
        )
          return null
      }
      for (const write of writes) {
        if (write.edge === 'declaration-initializer' && write.site === declaration && write.value === initial) continue
        if (write.edge !== 'compound-assignment') return null
        const store = primitiveCompoundStoreOf(write.site)
        if (!store || store.getStart() < parent.end || store.end > loop.end) return null
        values.push(store)
      }
      return sourceNumberCompletionsOf(values) ? table.intern({ kind: 'primitive', primitive: 'number' }) : null
    }
    const result = prove()
    ;(numericLoopTypes ??= new WeakMap()).set(declaration, result)
    return result
  }
  const reachingNumberRecurrence = (declaration: ts.VariableDeclaration, values: readonly ts.Expression[]): StructuralTypeId | null => {
    if (!flow || !functionLocalBindingWritesAreComplete(flow, declaration)) return null
    const sources = new Set(values)
    let seeded = false
    let updates = false
    for (const value of sources) {
      // Other primitive numeric expressions can be added by their own
      // normal-result evidence. A literal seed needs no recursive type read.
      if (ts.isNumericLiteral(unwrapErasedExpression(value))) {
        seeded = true
        continue
      }
      const store = primitiveCompoundStoreOf(value)
      if (!store || store.operatorToken.kind === ts.SyntaxKind.PlusEqualsToken) return null
      const left = unwrapErasedExpression(store.left)
      if (!ts.isIdentifier(left) || flow.targetOf(left)?.declaration !== declaration) return null
      // The update must itself read only this domain. Looking at the
      // downstream read misses values replaced by an intervening update.
      const inputs = sourceBindingValuesOf(checker, flow, declaration, undefined, left)
      if (!inputs?.length || inputs.some((source) => !sources.has(source))) return null
      // These compound operators either retain the Number domain of their
      // left value or throw. The RHS's coercion still runs at the operation.
      updates = true
    }
    return seeded && updates ? table.intern({ kind: 'primitive', primitive: 'number' }) : null
  }
  const numericRecurrenceStorageOf = (declaration: ts.VariableDeclaration, writes: readonly ValueWrite[]): StructuralTypeId | null => {
    if (
      !flow ||
      !declaration.initializer ||
      !ts.isPropertyAccessExpression(unwrapErasedExpression(declaration.initializer)) ||
      (declaration.getSourceFile().flags & ts.NodeFlags.JavaScriptFile) === 0 ||
      ts.getJSDocType(declaration) !== undefined ||
      !functionLocalBindingWritesAreComplete(flow, declaration)
    )
      return null
    const writerTypes = new Map<ts.Expression, StructuralTypeId>()
    const direct: ts.Expression[] = []
    for (const write of writes) {
      if (write.edge === 'declaration-initializer' || write.edge === 'identifier-assignment') {
        if (!write.value) return null
        direct.push(write.value)
        continue
      }
      if (write.edge !== 'compound-assignment') return null
      const store = primitiveCompoundStoreOf(write.site)
      if (!store || store.operatorToken.kind === ts.SyntaxKind.PlusEqualsToken) return null
      const left = unwrapErasedExpression(store.left)
      if (!ts.isIdentifier(left) || flow.targetOf(left)?.declaration !== declaration) return null
      const inputs = sourceBindingValuesOf(checker, flow, declaration, undefined, left)
      const type = inputs && reachingNumberRecurrence(declaration, inputs)
      if (type === null) return null
      writerTypes.set(store, type)
    }

    // The local's placement holds the same closed field result its point
    // reads select. Each regular recurrence contributes its proved Number.
    const inFlight = (pending ??= new Set())
    inFlight.add(declaration)
    try {
      for (const source of direct) {
        const reaching = recurrenceWriterSourceOf(source, declaration)
        const layout = read(reaching)
        const projected =
          !concreteRefinement(layout, false) && ts.isPropertyAccessExpression(reaching) ? sourcePropertyWriterAt(reaching, true) : null
        const type = projected ?? (reaching === source || concreteRefinement(layout, false) ? layout : read(source))
        if (!concreteRefinement(type, false)) return null
        writerTypes.set(source, type)
      }
      const members = [...new Set(writerTypes.values())]
      if (members.length < 2) return null
      const result = table.intern({ kind: 'union', members })
      if (ts.isIdentifier(declaration.name) && declaration.name.text === process.env.GEA_LOCAL_STORAGE_DEBUG) {
        const writers = [...writerTypes].map(([source, type]) => [source.getText(), type, table.get(type).shape])
        process.stderr.write(`[LOCAL-STORAGE] ${declaration.name.text} recurrence result=${result} writers=${JSON.stringify(writers)}\n`)
      }
      ;(writeTypes ??= new WeakMap()).set(declaration, writerTypes)
      ;(nativeWriteRefined ??= new Set()).add(declaration)
      ;(memo ??= new Map()).set(declaration, result)
      return result
    } finally {
      inFlight.delete(declaration)
    }
  }
  const reachingTypeAt = (node: ts.Identifier): StructuralTypeId | null => {
    const declaration = localOf(node)
    if (!flow || !declaration || node === declaration.name) return null
    const savedStorage = memo?.get(declaration)
    if (savedStorage && !table.reusable(savedStorage)) resolve(declaration)
    const carriers = writeTypes?.get(declaration)
    // A later arithmetic write can prevent the inferred whole-cell join.
    // Its separate, earlier read can still name one exact dominating value.
    const pointOnly =
      !carriers &&
      !declaration.type &&
      (declaration.getSourceFile().flags & ts.NodeFlags.JavaScriptFile) !== 0 &&
      ts.getJSDocType(declaration) === undefined &&
      flow.writesToDeclaration(declaration).some((write) => write.slot === 'whole' && write.edge === 'compound-assignment')
    if (!carriers && !pointOnly) return null
    const cached = reachingTypes?.get(node)
    if (cached !== undefined && (cached === null || table.reusable(cached))) return cached
    const branch = localBranchOverwriteBefore(flow, node, declaration)
    const overwritten = localBindingOverwriteBefore(flow, declaration, node)
    const values = branch?.values ?? (overwritten >= 0 ? sourceBindingValuesOf(checker, flow, declaration, undefined, node) : null)
    const types = carriers ? (values?.map((value) => carriers.get(value)) ?? []) : []
    const certain = types.length > 0 && types.every((type): type is StructuralTypeId => type !== undefined) ? [...new Set(types)] : []
    let type = certain.length === 1 ? certain[0]! : branch && certain.length > 1 ? table.intern({ kind: 'union', members: certain }) : null
    if (type === null && certain.length > 1 && certain.every((id) => !table.isOpen(id))) {
      // A regular backedge may supply false while the initial entry supplies
      // an arbitrary Boolean. Both have one physical primitive domain, even
      // though their structural literal and primitive IDs differ.
      const domains = certain.map((id) => {
        const shape = table.get(id).shape
        if (shape.kind === 'literal') return shape.primitive
        if (shape.kind !== 'primitive') return null
        const value = shape.primitive
        return value === 'boolean' || value === 'number' || value === 'bigint' || value === 'string' ? value : null
      })
      const domain = domains[0]
      if (domain && domains.every((value) => value === domain)) type = table.intern({ kind: 'primitive', primitive: domain })
    }
    if (type === null && carriers) {
      // Evaluating a condition can complete a store even when no preceding
      // statement or unconditional operand independently replaced the cell.
      const stored = dominatingBindingValueOf(flow, node, declaration, false, 'condition')
      const selected = stored === null ? undefined : carriers.get(stored)
      if (selected !== undefined && concreteRefinement(selected, false)) type = selected
    }
    if (type === null && pointOnly) {
      const stored = dominatingBindingValueOf(flow, node, declaration)
      if (stored !== null) {
        const selected = read(stored)
        if (concreteRefinement(selected, false)) type = selected
      }
      if (type === null && values !== null) type = reachingNumberRecurrence(declaration, values)
    }
    if (node.text === process.env.GEA_LOCAL_STORAGE_DEBUG) {
      const file = node.getSourceFile()
      const line = file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1
      process.stderr.write(
        `[LOCAL-STORAGE] ${node.text} ${file.fileName}:${line} reaching=${type ?? 'none'} mapped=${carriers !== undefined} overwrite=${overwritten} sources=${JSON.stringify(
          values?.map((value) => [value.getText(), carriers?.get(value)])
        )}\n`
      )
    }
    ;(reachingTypes ??= new WeakMap()).set(node, type)
    return type
  }
  const projectDefinedRead = (read: ts.Identifier, type: StructuralTypeId | null): StructuralTypeId | null => {
    if (!type || table.isOpen(type)) return null
    const shape = table.get(type).shape
    if (shape.kind !== 'union') return null
    const members = shape.members.filter((id) => {
      if (table.isOpen(id)) return true
      const member = table.get(id).shape
      return member.kind !== 'primitive' || member.primitive !== 'undefined'
    })
    if (!members.length || members.length === shape.members.length || !bindingReadExcludesUndefined(read)) return null
    return members.length === 1 ? members[0]! : table.intern({ kind: 'union', members })
  }
  const presentTypeAt = (read: ts.Identifier): StructuralTypeId | null => {
    const declaration = localOf(read)
    if (!declaration || read === declaration.name) return null
    return projectDefinedRead(read, reachingTypeAt(read) ?? memo?.get(declaration) ?? null)
  }
  const instanceTypeAt = (read: ts.Identifier, declaration: ts.VariableDeclaration, storage: StructuralTypeId): StructuralTypeId | null => {
    if (!flow || !mapClassInstance || !declaration.initializer || (declaration.parent.flags & ts.NodeFlags.Const) === 0) return null
    const shape = table.get(storage).shape
    if (
      shape.kind !== 'union' ||
      flow
        .writesToDeclaration(declaration)
        .some((write) => write.slot === 'whole' && (write.edge !== 'declaration-initializer' || write.site !== declaration))
    )
      return null
    const objects = shape.members.filter((member) => table.get(member).shape.kind === 'class-instance')
    const [instance] = objects
    if (!instance || objects.length !== 1) return null
    // A default instanceof rejects primitives. It cannot discard another
    // object carrier, which might have acquired the selected prototype.
    for (const member of shape.members) {
      if (member === instance) continue
      const arm = table.get(member).shape
      if (arm.kind === 'literal') continue
      if (arm.kind !== 'primitive' || !['null', 'undefined', 'boolean', 'number', 'string', 'bigint', 'symbol'].includes(arm.primitive))
        return null
    }
    const binding = checker.getSymbolAtLocation(read)
    for (const { selector, truth } of sourceExecutionGuardsOf(read)) {
      const test = unwrapErasedExpression(selector)
      if (!truth || !ts.isBinaryExpression(test) || test.operatorToken.kind !== ts.SyntaxKind.InstanceOfKeyword) continue
      const left = unwrapErasedExpression(test.left)
      const right = unwrapErasedExpression(test.right)
      if (!binding || !ts.isIdentifier(left) || checker.getSymbolAtLocation(left) !== binding || !ts.isIdentifier(right)) continue
      const owner = checker.getSymbolAtLocation(right)
      if (!owner?.valueDeclaration || !ts.isClassDeclaration(owner.valueDeclaration)) continue
      const type = checker.getDeclaredTypeOfSymbol(owner)
      if (type.isClass() && classConstructorKeepsInstanceOf(checker, flow, type) && mapClassInstance(type) === instance) return instance
    }
    return null
  }
  // The kinds of value a checker type admits, coarse enough that the census's
  // own members can be sorted into them without mapping either type system
  // onto the other. `array` is split from other objects because
  // `Array.isArray` is exactly that split.
  type ValueKind = 'boolean' | 'number' | 'string' | 'bigint' | 'symbol' | 'null' | 'undefined' | 'array' | 'object'
  const kindsOf = (type: ts.Type): ReadonlySet<ValueKind> | null => {
    const kinds = new Set<ValueKind>()
    for (const member of type.isUnion() ? type.types : [type]) {
      const flags = member.flags
      if (flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown | ts.TypeFlags.TypeParameter | ts.TypeFlags.Instantiable)) return null
      if (flags & ts.TypeFlags.BooleanLike) kinds.add('boolean')
      else if (flags & ts.TypeFlags.NumberLike) kinds.add('number')
      else if (flags & ts.TypeFlags.StringLike) kinds.add('string')
      else if (flags & ts.TypeFlags.BigIntLike) kinds.add('bigint')
      else if (flags & ts.TypeFlags.ESSymbolLike) kinds.add('symbol')
      else if (flags & ts.TypeFlags.Null) kinds.add('null')
      else if (flags & (ts.TypeFlags.Undefined | ts.TypeFlags.Void)) kinds.add('undefined')
      else if (flags & ts.TypeFlags.Never) continue
      else if (checker.isArrayType(member) || checker.isTupleType(member)) kinds.add('array')
      else if (flags & ts.TypeFlags.Object && member.getCallSignatures().length === 0) {
        // `object`, `Object`, `{}` and array-like interfaces may hold an array.
        const symbol = member.getSymbol()
        if (symbol && (symbol.flags & ts.SymbolFlags.Class) !== 0) kinds.add('object')
        else if (member.getProperties().some((property) => property.name === 'length')) return null
        else kinds.add('object')
      } else return null
    }
    return kinds
  }
  const allKinds: ReadonlySet<ValueKind> = new Set<ValueKind>([
    'boolean',
    'number',
    'string',
    'bigint',
    'symbol',
    'null',
    'undefined',
    'array',
    'object'
  ])
  const memberKindOf = (id: StructuralTypeId): ValueKind | null => {
    const shape = table.get(id).shape
    if (shape.kind === 'primitive' || shape.kind === 'literal')
      return ['boolean', 'number', 'string', 'bigint', 'symbol', 'null', 'undefined'].includes(shape.primitive)
        ? (shape.primitive as ValueKind)
        : null
    if (shape.kind === 'unique-symbol') return 'symbol'
    if (shape.kind === 'array' || shape.kind === 'tuple') return 'array'
    if (shape.kind === 'object' || shape.kind === 'object-anchor' || shape.kind === 'class-instance') return 'object'
    return null
  }
  // A writer union completed from source is the cell's storage, not the value
  // at one read: `if (x instanceof Grid)` and `if (!Array.isArray(x)) throw`
  // narrow the read, and the checker's type there already carries that
  // narrowing. Drop a member only for a kind the binding's own declared type
  // admits and this read's type no longer does, so a checker that is stale
  // about the writes (the reason this census owns them) never removes one.
  // three's `WebGLRenderer` reads `volume.texture` under
  // `volume instanceof NativeLightProbeGrid`, `volume` holding
  // `boolean | NativeLightProbeGrid | null`: without this the read kept the
  // boolean arms and had no native `texture` to read off them.
  const narrowedAtRead = (node: ts.Identifier, declaration: ts.VariableDeclaration, result: StructuralTypeId): StructuralTypeId => {
    const shape = table.get(result).shape
    if (shape.kind !== 'union' || ts.isCallExpression(node.parent)) return result
    const atRead = kindsOf(checker.getTypeAtLocation(node))
    if (atRead === null) return result
    // A binding the checker could only type `any` admits every kind, and a
    // read of it that is not `any` was narrowed by a runtime guard.
    const declaredType = checker.getTypeAtLocation(declaration.name)
    const declared = (declaredType.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) !== 0 ? allKinds : kindsOf(declaredType)
    if (declared === null) return result
    const kept = shape.members.filter((id) => {
      const kind = memberKindOf(id)
      return kind === null || atRead.has(kind) || !declared.has(kind)
    })
    if (kept.length === shape.members.length || kept.length === 0) return result
    return kept.length === 1 ? kept[0]! : table.intern({ kind: 'union', members: kept })
  }
  const typeAt = (node: ts.Node): StructuralTypeId | null => {
    if (ts.isVariableDeclaration(node)) return resolve(node)
    if (!ts.isIdentifier(node)) return null
    const declaration = localOf(node)
    if (!declaration) return null
    // Resolve the narrow candidate before asking the checker for this read's
    // potentially enormous instantiated type. Almost every identifier is not
    // such a candidate; querying all of them overflowed TypeScript's own
    // conditional-type instantiation stack on a library's deeply conditional types.
    const result = resolve(declaration)
    if (node === declaration.name) return result
    const reaching = reachingTypeAt(node)
    const present = projectDefinedRead(node, reaching ?? result)
    if (present !== null) return present
    if (reaching !== null) return reaching
    if (!result) return null
    if (nativeWriteRefined?.has(declaration)) {
      const instance = instanceTypeAt(node, declaration, result)
      if (instance !== null) return instance
    }
    // The checker inferred these locals from a different executable source.
    // Even its nullish exclusions may be stale. Preserve the complete actual
    // writer domain; later control-flow proofs may narrow that native value.
    if (sourceCallRefined?.has(declaration) || nativeWriteRefined?.has(declaration) || numericLoopTypes?.get(declaration) === result)
      return narrowedAtRead(node, declaration, result)
    // Calling a union-held local does not first convert the cell into the
    // checker's common signature. The callable value remains whichever arm
    // was stored, and [[Call]] dispatches through that arm's own convention.
    // Preserve the physical union at the direct callee site so the invocation
    // lowering can perform its existing per-arm dispatch, including dropping
    // arguments for a zero-parameter arm. Any non-callable or incompatible
    // arm still fails closed in that lowering.
    if (ts.isCallExpression(node.parent) && node.parent.expression === node) return result
    const raw = checker.getTypeAtLocation(node)
    // `Array.isArray(local)` deliberately narrows the true branch to `any[]`,
    // even when this census already knows the local's sole array write arm and
    // its concrete element type. The predicate selects that existing arm; it
    // neither allocates a new Array<any> nor converts the elements. Recover it
    // from the physical write union when exactly one array carrier is possible.
    // A union with two array arms remains ambiguous and keeps the checker's
    // view, as does a genuinely declared any[] cell whose physical shape is
    // already just that array.
    if (checker.isArrayType(raw)) {
      const [element] = checker.getTypeArguments(raw as ts.TypeReference)
      const shape = table.get(result).shape
      if (element && (element.flags & ts.TypeFlags.Any) !== 0 && shape.kind === 'union') {
        const arrays = shape.members.filter((id) => table.get(id).shape.kind === 'array')
        if (arrays.length === 1) return arrays[0] ?? null
      }
    }
    // A real flow narrowing keeps its own type. An erased Function/any at a
    // read is not such a narrowing, but may still prove nullish exclusion.
    if (!sourceRefined?.has(declaration) && !containsUnstatedPosition(checker, node, raw)) return null
    if ((raw.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) !== 0) return result
    if ((raw.flags & ts.TypeFlags.Undefined) !== 0) return table.intern({ kind: 'primitive', primitive: 'undefined' })
    if ((raw.flags & ts.TypeFlags.Null) !== 0) return table.intern({ kind: 'primitive', primitive: 'null' })
    const shape = table.get(result).shape
    if (shape.kind !== 'union') return result
    const rawMembers = raw.isUnion() ? raw.types : [raw]
    const allows = (flag: ts.TypeFlags): boolean => rawMembers.some((member) => (member.flags & flag) !== 0)
    const kept = shape.members.filter((id) => {
      const member = table.get(id).shape
      if (member.kind !== 'primitive') return true
      if (member.primitive === 'undefined') return allows(ts.TypeFlags.Undefined)
      if (member.primitive === 'null') return allows(ts.TypeFlags.Null)
      return true
    })
    return kept.length === 1 ? (kept[0] ?? null) : table.intern({ kind: 'union', members: kept })
  }
  const overwrittenTypeAt = (expression: ts.Expression): StructuralTypeId | null => {
    const source = overwrittenLocalSource(expression)
    if (source === null) return null
    const type = read(source)
    return concreteRefinement(type, false) ? type : null
  }
  const inferredInitializerTypeAt = (expression: ts.Expression): StructuralTypeId | null => {
    const overwritten = overwrittenTypeAt(expression)
    if (overwritten !== null) return overwritten
    const read = unwrapErasedExpression(expression)
    if (!ts.isIdentifier(read) || !flow) return null
    const declaration = localOf(read)
    if (!declaration || ts.getJSDocType(declaration) !== undefined || !functionLocalBindingWritesAreComplete(flow, declaration)) return null
    const type = typeAt(read)
    return type !== null && concreteRefinement(type, false) ? type : null
  }
  const numericLoopInitializerTypeAt = (read: ts.Identifier): StructuralTypeId | null => {
    const operand = outermostErasureOf(read)
    const declaration = operand.parent
    if (!flow || !ts.isVariableDeclaration(declaration) || declaration.initializer !== operand) return null
    return numericLoopTypeOf(
      declaration,
      flow.writesToDeclaration(declaration).filter((write) => write.slot === 'whole')
    )
  }
  const freshCopyReadTypeAt = (read: ts.Identifier): StructuralTypeId | null => {
    const declaration = localOf(read)
    if (!flow || !declaration) return null
    if (
      !freshCopyRefined?.has(declaration) &&
      !flow.writesToDeclaration(declaration).some((write) => {
        if (write.slot !== 'whole' || !write.value) return false
        const value = unwrapErasedExpression(write.value)
        return ts.isCallExpression(value) && freshCopyTargetCandidate(value) !== undefined
      })
    )
      return null
    const result = typeAt(read)
    return result !== null && freshCopyRefined?.has(declaration) && table.reusable(result) && concreteRefinement(result, false)
      ? result
      : null
  }
  return {
    typeAt,
    reachingTypeAt,
    presentTypeAt,
    overwrittenTypeAt,
    inferredInitializerTypeAt,
    freshCopyReadTypeAt,
    numericLoopInitializerTypeAt
  }
}
