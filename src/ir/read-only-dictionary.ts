import type { ConversionCensus } from '../conversion/nodes.js'
import type { DeclarationId, FunctionId, IrValueId, PhysicalBodyId, SemanticResultId } from '../identity/ids.js'
import { operationOfResult } from '../identity/ids.js'
import type { BindingPlacement } from '../projection/bindings.js'
import type { CalleeRenderingInput } from '../projection/callee.js'
import type { ClassLayout } from '../projection/classes.js'
import { classMemberOf, recordFieldsOfShape } from '../projection/fields.js'
import { extendsClass } from '../projection/dispatch.js'
import type { Representation } from '../representation/model.js'
import { closedCallFrameOf, hostTemplateFrameOf } from './call-entry.js'
import { authenticatedArrayIsArrayCall, intrinsicCallFlagsMatch } from './intrinsic-call-facts.js'
import { nativeClassConstructionOf } from './native-class-construction.js'
import { nativePrototypeCallClaimsOf } from './native-prototype-calls.js'
import { allOperationsOf, type IrBlockId, type IrBody, type IrOperation } from './model.js'
import { observesNativeCarrierOnly, operandsOfIrOperation, resultOfIrOperation } from './queries.js'

interface Consumer {
  readonly body: PhysicalBodyId
  readonly block: IrBlockId
  readonly ordinal: number
  readonly lineage: SemanticResultId | null
  readonly kind: IrOperation['kind']
}

/**
 * Every use of this evaluated view stays inside a closed read frame.
 * @semanticCategory generic-primitive
 */
export interface ReadOnlyDictionaryProof {
  readonly root: IrValueId
  readonly aliases: readonly IrValueId[]
  readonly consumers: readonly Consumer[]
}

export interface ReadOnlyDictionaryInputs {
  readonly calleeRendering?: CalleeRenderingInput
  readonly bodies: ReadonlyMap<PhysicalBodyId, IrBody>
  readonly placements: ReadonlyMap<DeclarationId, BindingPlacement>
  readonly classes: ReadonlyMap<DeclarationId, ClassLayout>
  readonly conversions: Pick<ConversionCensus, 'nodeById'>
}

const holdsCollection = (value: Representation, kind: 'array-object' | 'dictionary'): boolean => {
  switch (value.kind) {
    case 'dictionary':
    case 'array-object':
      return value.kind === kind
    case 'optional':
      return holdsCollection(value.payload, kind)
    case 'borrowed-ref':
      return holdsCollection(value.referent, kind)
    case 'tagged-union':
      return value.arms.some((arm) => holdsCollection(arm.value, kind))
    default:
      return false
  }
}

interface Use extends Consumer {
  readonly operation: IrOperation
  readonly owner: IrBody
}

/**
 * Index the final executable program once; publication and certification each build their own index.
 * @semanticCategory generic-primitive
 */
export const createReadOnlyDictionaryAuthority = (input: ReadOnlyDictionaryInputs) => {
  const uses = new Map<IrValueId, Use[]>()
  const definitions = new Map<IrValueId, IrOperation>()
  const representations = new Map<IrValueId, Representation>()
  const cellReads = new Map<DeclarationId, { readonly value: IrValueId; readonly owner: IrBody['sourceOwner'] }[]>()
  const capturedCells = new Map<DeclarationId, Set<IrBody>>()
  const readingBodies = new Map<DeclarationId, Set<IrBody>>()
  const cellWrites = new Map<DeclarationId, number>()
  const bodiesOfFunction = new Map<FunctionId, IrBody[]>()
  const parameters = new Map<IrBody, ReadonlyMap<number, IrValueId>>()
  const observed = new Set<IrValueId>()
  for (const body of input.bodies.values()) {
    for (const declaration of body.facts?.capturedDeclarations ?? []) {
      const capturing = capturedCells.get(declaration) ?? new Set<IrBody>()
      capturing.add(body)
      capturedCells.set(declaration, capturing)
    }
    const source = body.sourceOwner as FunctionId
    const implementations = bodiesOfFunction.get(source) ?? []
    implementations.push(body)
    bodiesOfFunction.set(source, implementations)
    const formals = new Map<number, IrValueId>()
    for (const block of body.blocks.values())
      for (const [ordinal, operation] of [...allOperationsOf(block)].entries()) {
        const use: Use = {
          body: body.owner,
          block: block.id,
          ordinal,
          lineage: operation.lineage,
          kind: operation.kind,
          operation,
          owner: body
        }
        for (const operand of operandsOfIrOperation(operation)) {
          const list = uses.get(operand.value) ?? []
          if (!list.some((known) => known.operation === operation)) list.push(use)
          uses.set(operand.value, list)
          observed.add(operand.value)
        }
        const result = resultOfIrOperation(operation)
        if (result !== null) {
          definitions.set(result.id, operation)
          representations.set(result.id, result.representation)
        }
        if (operation.kind === 'parameter') formals.set(operation.ordinal, operation.result.id)
        if (operation.kind === 'binding-write') cellWrites.set(operation.declaration, (cellWrites.get(operation.declaration) ?? 0) + 1)
        if (operation.kind === 'binding-read') {
          const list = cellReads.get(operation.declaration) ?? []
          list.push({ value: operation.result.id, owner: body.sourceOwner })
          cellReads.set(operation.declaration, list)
          const reading = readingBodies.get(operation.declaration) ?? new Set<IrBody>()
          reading.add(body)
          readingBodies.set(operation.declaration, reading)
        }
      }
    parameters.set(body, formals)
  }

  const bodyOf = (id: FunctionId): IrBody | null => {
    const bodies = bodiesOfFunction.get(id)
    const body = bodies?.length === 1 ? bodies[0] : null
    return body && !body.async && !body.generator && !body.generatorPrologueBoundary ? body : null
  }

  const formal = (id: FunctionId, ordinal: number): IrValueId | null => {
    const body = bodyOf(id)
    return body === null ? null : (parameters.get(body)?.get(ordinal) ?? null)
  }

  // Follow stores of a view into a native data field to *all* its reads,
  // including a base-class method reading a field written by a descendant.
  // A computed lookup, copying the holder or passing it out through a
  // reflective boundary cannot be accounted for by the direct read census.
  const fieldReads = new Map<DeclarationId, Map<string, readonly IrValueId[] | null>>()
  const readsOfField = (store: Extract<IrOperation, { kind: 'set' }>): readonly IrValueId[] | null => {
    const receiver = store.receiver.representation
    const key = definitions.get(store.key.value)
    if (receiver.kind !== 'class-ref' || key?.kind !== 'constant' || key.literal !== 'string') return null
    const member = classMemberOf(input.classes, receiver.declaration, key.text)
    if (member?.kind !== 'field') return null
    const field = input.classes.get(member.owner)?.fields.find((entry) => entry.key === key.text)
    if (!field || field.syntheticSubclassMemberOverlay || field.representation?.kind !== 'array-object') return null
    const cache = fieldReads.get(member.owner) ?? new Map<string, readonly IrValueId[] | null>()
    fieldReads.set(member.owner, cache)
    if (cache.has(key.text)) return cache.get(key.text)!
    cache.set(key.text, null)
    const family = new Set([member.owner])
    for (const id of input.classes.keys()) {
      if (extendsClass(input.classes, id, member.owner)) {
        const inherited = classMemberOf(input.classes, id, key.text)
        if (inherited?.kind !== 'field' || inherited.owner !== member.owner) return null
        family.add(id)
      } else if (extendsClass(input.classes, member.owner, id)) family.add(id)
    }
    const related = (carrier: Representation): boolean => {
      if (carrier.kind === 'class-ref') return family.has(carrier.declaration)
      if (carrier.kind === 'optional') return related(carrier.payload)
      if (carrier.kind === 'borrowed-ref') return related(carrier.referent)
      return carrier.kind === 'tagged-union' && carrier.arms.some(({ value }) => related(value))
    }
    const exposes = (carrier: Representation): boolean => {
      if (carrier.kind === 'class-ref') return !family.has(carrier.declaration)
      if (carrier.kind === 'optional') return exposes(carrier.payload)
      if (carrier.kind === 'tagged-union') return carrier.arms.some(({ value }) => exposes(value))
      if (carrier.kind === 'record') return carrier.fields.some((entry) => entry.key === key.text)
      if (carrier.kind === 'native-record-ref' && input.calleeRendering) {
        const fields = recordFieldsOfShape(input.calleeRendering.deriver, carrier.shapeId)
        return fields === null || fields.some((entry) => entry.key === key.text)
      }
      return carrier.kind !== 'undefined' && carrier.kind !== 'null'
    }
    const reads: IrValueId[] = []
    for (const [value, carrier] of representations) {
      if (!related(carrier)) continue
      for (const { operation } of uses.get(value) ?? []) {
        if (operation.kind === 'get' && operation.receiver.value === value) {
          const held = definitions.get(operation.key.value)
          if (held?.kind !== 'constant') return null
          if (held.literal === 'string' && held.text === key.text) {
            if (operation.result.representation.kind !== 'array-object') return null
            reads.push(operation.result.id)
          }
        } else if (operation.kind === 'convert' && operation.source.value === value && exposes(operation.result.representation)) return null
        else if (operation.kind === 'spread-copy' && operation.source.value === value) return null
        else if (operation.kind === 'call' && operation.hostTemplate && operation.arguments.some((arg) => arg.value === value)) return null
      }
    }
    cache.set(key.text, reads)
    return reads
  }

  const proofOf = (root: IrValueId): ReadOnlyDictionaryProof | null => {
    const representation = representations.get(root)
    const array =
      representation?.kind === 'array-object' || (representation?.kind === 'optional' && representation.payload.kind === 'array-object')
    const holdsHandle = (value: Representation): boolean => holdsCollection(value, array ? 'array-object' : 'dictionary')
    if (representation === undefined || !holdsHandle(representation)) return null
    const aliases = new Set<IrValueId>()
    const consumers = new Map<string, Consumer>()
    const pending = [root]
    const cursors = new Set<IrValueId>()
    const flattened = new Set<IrValueId>()
    // Fresh objects the handle was stored into as a field (`{ params: view }`):
    // the handle is reachable through each, so each is followed like an alias,
    // and every use of it must be one that cannot expose or mutate the handle.
    const containers = new Set<IrValueId>()
    const retain = (value: IrValueId): boolean => {
      const carrier = representations.get(value)
      if (carrier === undefined || carrier.kind === 'dynamic') return false
      if (holdsHandle(carrier) || cursors.has(value) || containers.has(value)) pending.push(value)
      return true
    }
    const contain = (value: IrValueId): boolean => {
      const carrier = representations.get(value)
      if (carrier === undefined || carrier.kind === 'dynamic') return false
      containers.add(value)
      pending.push(value)
      return true
    }
    // Every alias step from a holder keeps following it as a holder.
    let followingHolder = false
    const follow = (value: IrValueId): boolean => (followingHolder ? holderStep(value) : retain(value))
    // A value reached from a holder can itself be a holder (a nested object, a
    // phi of two holders, a holder handed to a closed callee's parameter).
    const objectLike = (carrier: Representation): boolean =>
      carrier.kind === 'optional'
        ? objectLike(carrier.payload)
        : carrier.kind === 'borrowed-ref'
          ? objectLike(carrier.referent)
          : carrier.kind === 'tagged-union'
            ? carrier.arms.some((arm) => objectLike(arm.value))
            : carrier.kind === 'record' ||
              carrier.kind === 'record-with-index' ||
              carrier.kind === 'native-record-ref' ||
              carrier.kind === 'class-ref' ||
              carrier.kind === 'array-object'
    const holderStep = (value: IrValueId): boolean => {
      const carrier = representations.get(value)
      if (carrier === undefined || carrier.kind === 'dynamic') return false
      return holdsHandle(carrier) ? retain(value) : objectLike(carrier) ? contain(value) : true
    }
    const freshObject = (value: IrValueId): boolean => {
      const definition = definitions.get(value)
      return definition?.kind === 'allocate-record' || definition?.kind === 'allocate-ordinary-object'
    }
    while (pending.length) {
      const value = pending.pop()!
      if (aliases.has(value)) continue
      aliases.add(value)
      for (const use of uses.get(value) ?? []) {
        const operation = use.operation
        consumers.set(`${use.body}:${use.block}:${use.ordinal}`, {
          body: use.body,
          block: use.block,
          ordinal: use.ordinal,
          lineage: use.lineage,
          kind: use.kind
        })
        if (cursors.has(value)) {
          if (
            (operation.kind === 'iterator-next' && operation.iterator.value === value && operation.value?.value !== value) ||
            ((operation.kind === 'iterator-done' || operation.kind === 'iterator-close') && operation.iterator.value === value)
          )
            continue
          return null
        }
        // A temporary literal consumed by the stock one-level flat reads
        // its nested arrays immediately. No reference to one of them can
        // escape through the result, which consists of their elements.
        if (flattened.has(value)) {
          if (operation.kind === 'get' && operation.receiver.value === value && operation.key.value !== value) {
            const calls = uses.get(operation.result.id)
            if (
              !calls?.length ||
              !calls.every(
                ({ operation: call }) =>
                  call.kind === 'call' &&
                  call.callee.value === operation.result.id &&
                  (call.receiver?.value === value || call.thisArgument?.value === value)
              )
            )
              return null
            continue
          }
          if (
            operation.kind !== 'call' ||
            operation.arguments.length ||
            operation.argumentsAreSpread ||
            (operation.receiver?.value !== value && operation.thisArgument?.value !== value)
          )
            return null
          const method = definitions.get(operation.callee.value)
          if (method?.kind !== 'get' || method.receiver.value !== value) return null
          const claims = nativePrototypeCallClaimsOf(operation, (id) => definitions.get(id) ?? null, input.classes)
          if (claims?.length !== 1 || claims[0]?.kind !== 'array-object' || claims[0].member !== 'flat') return null
          continue
        }
        if (
          array &&
          operation.kind === 'allocate-array-object' &&
          !containers.has(value) &&
          operation.elements.every((entry) => entry.kind === 'element')
        ) {
          flattened.add(operation.result.id)
          pending.push(operation.result.id)
          continue
        }
        // The handle stored as a field of a fresh object: that object now
        // reaches it, so it is followed in its turn.
        if (operation.kind === 'define-own-property' && operation.value.value === value && !containers.has(value)) {
          if (operation.receiver.value === value || operation.key.value === value || !freshObject(operation.receiver.value)) return null
          if (!contain(operation.receiver.value)) return null
          if (operation.result !== null && !contain(operation.result.id)) return null
          continue
        }
        if (operation.kind === 'allocate-record' && !containers.has(value)) {
          if (!contain(operation.result.id)) return null
          continue
        }
        followingHolder = containers.has(value)
        if (array && !followingHolder && operation.kind === 'set' && operation.value.value === value) {
          if (operation.receiver.value === value || operation.key.value === value || operation.nativeFieldViewWrite) return null
          const reads = readsOfField(operation)
          if (!reads || !reads.every(retain) || (operation.result !== null && !retain(operation.result.id))) return null
          continue
        }
        if (containers.has(value)) {
          switch (operation.kind) {
            // Writing another value into the holder neither reads nor exposes
            // the handle; a read of a member hands out at most the handle
            // itself, which is then followed as an alias.
            case 'define-own-property':
            case 'set':
              if (operation.receiver.value !== value || operation.key.value === value || operation.value.value === value) return null
              continue
            case 'get':
              if (operation.receiver.value !== value || operation.key.value === value || !holderStep(operation.result.id)) return null
              continue
            case 'has-property':
              if (operation.receiver.value !== value || operation.key.value === value) return null
              continue
            case 'own-property-keys':
              if (operation.receiver.value !== value) return null
              continue
            // A holder converted to another record carrier still reaches the
            // handle (a view, or a copy of the field), so the result is a
            // holder too; into `dynamic` it escapes.
            case 'convert': {
              if (operation.source.value !== value || operation.rebuild !== undefined) return null
              const node = input.conversions.nodeById(operation.conversionUse)
              if (node === null || node.capability.kind === 'never' || !contain(operation.result.id)) return null
              continue
            }
            default:
              // phi, cell writes, closed calls, constructions, converts and
              // tests: the same rules as for the handle itself, below.
              break
          }
        }
        switch (operation.kind) {
          case 'phi':
            if (!follow(operation.result.id)) return null
            break
          case 'binding-write': {
            const storage = input.placements.get(operation.declaration)?.storage
            if (
              operation.value.value !== value ||
              (storage?.kind !== 'local' && storage?.kind !== 'region') ||
              storage.owner !== use.owner.sourceOwner
            )
              return null
            // A cell a closure captures is read from other bodies too. When this
            // is the cell's only write, every read anywhere yields this value, so
            // following all of them covers every path to the handle -- provided
            // each capturing body reads it itself. A capture fact with no read in
            // its body is transitive (a nested closure, or reads this IR no
            // longer shows), so those reads cannot be followed.
            const capturing = capturedCells.get(operation.declaration)
            const captured = capturing !== undefined
            if (
              captured &&
              (cellWrites.get(operation.declaration) !== 1 ||
                [...capturing].some((body) => readingBodies.get(operation.declaration)?.has(body) !== true))
            )
              return null
            for (const read of cellReads.get(operation.declaration) ?? [])
              if ((!captured && read.owner !== use.owner.sourceOwner) || !follow(read.value)) return null
            break
          }
          case 'convert': {
            if (operation.source.value !== value || operation.rebuild !== undefined) return null
            const node = input.conversions.nodeById(operation.conversionUse)
            if (node === null || node.capability.kind === 'never' || operation.result.representation.kind === 'dynamic') return null
            // A native tag/absence projection may discard the dictionary arm.
            // It cannot expose the readonly handle through a foreign carrier.
            if (!holdsHandle(operation.result.representation)) {
              if (array) return null
              if (
                node.capability.kind !== 'identity' &&
                (!('materializer' in node.capability) ||
                  node.capability.materializer.nativeFieldProtocol !== 'unused' ||
                  node.capability.materializer.nativePayloadTransport !== 'preserved')
              )
                return null
            } else if (!follow(operation.result.id)) return null
            break
          }
          case 'merge-live-arm-rebuild':
            if (operation.source.value !== value || operation.nativeTransport === undefined || !follow(operation.result.id)) return null
            break
          case 'get':
            if (operation.receiver.value !== value || operation.key.value === value || !follow(operation.result.id)) return null
            break
          case 'has-property':
            if (operation.receiver.value !== value || operation.key.value === value) return null
            break
          case 'own-property-keys':
            if (operation.receiver.value !== value) return null
            break
          case 'get-iterator':
            if (
              operation.receiver.value !== value ||
              (operation.protocol !== 'enumerate' &&
                !(array && operation.protocol === 'iterator' && operation.receiver.representation.kind === 'array-object')) ||
              operation.method !== null
            )
              return null
            cursors.add(operation.result.id)
            pending.push(operation.result.id)
            break
          case 'spread-copy':
            if (operation.source.value !== value || operation.receiver.value === value) return null
            break
          case 'test':
          case 'branch':
            break
          case 'compute':
            if (!observesNativeCarrierOnly(operation)) return null
            if (
              operation.form === 'require-object-coercible' ||
              operation.form === 'require-iterable-present' ||
              operation.form === 'require-tagged-union-arm'
            )
              if (!follow(operation.result.id)) return null
            break
          case 'call': {
            const rendering = input.calleeRendering
            const semantic =
              operation.lineage === null || rendering === undefined
                ? null
                : (rendering.graph.operations.get(operationOfResult(operation.lineage)) ?? null)
            // Sequence iterators retain a live source but expose only indices
            // and elements. A mapper or predicate receives the source as argument 3,
            // so authenticate the exact callback that cannot observe it.
            if (
              array &&
              !followingHolder &&
              operation.thisArgument?.value === value &&
              operation.receiver === null &&
              operation.thisArgument.representation.kind === 'array-object' &&
              !operation.argumentsAreSpread &&
              operation.arguments.every((argument) => argument.value !== value)
            ) {
              const method = definitions.get(operation.callee.value)
              if (method?.kind !== 'get' || method.receiver.value !== value) return null
              const claims = nativePrototypeCallClaimsOf(operation, (id) => definitions.get(id) ?? null, input.classes)
              const claim = claims?.length === 1 ? claims[0] : undefined
              if (claim?.kind !== 'array-object') return null
              if (operation.arguments.length === 0 && ['entries', 'values', 'keys'].includes(claim.member)) break
              if (
                claim.member === 'join' &&
                operation.arguments.length <= 1 &&
                operation.arguments.every((argument) => argument.representation.kind === 'string')
              )
                break
              const callback = operation.arguments[0]
              const allocation = callback && definitions.get(callback.value)
              if (
                (claim.member === 'map' || claim.member === 'find') &&
                operation.arguments.length === 1 &&
                semantic?.family === 'invocation' &&
                allocation?.kind === 'allocate-callable' &&
                allocation.functionId === semantic.readingArrayCallback
              )
                break
              return null
            }
            if (
              operation.callee.value === value ||
              operation.receiver?.value === value ||
              operation.thisArgument?.value === value ||
              operation.argumentsAreSpread
            )
              return null
            if (
              operation.hostTemplate === 'array-is-array' &&
              authenticatedArrayIsArrayCall(operation, semantic, rendering, (id) => definitions.get(id) ?? null) &&
              hostTemplateFrameOf(operation, input.conversions, null, input.classes) === true
            )
              break
            // `Object.keys`/`getOwnPropertyNames`/`hasOwn` read the queried
            // object's own keys exactly as `own-property-keys` does and return
            // fresh strings or a boolean, never the object or a value from it.
            if (
              operation.intrinsicOwnKeys === true &&
              operation.arguments[0]?.value === value &&
              operation.arguments.slice(1).every((argument) => argument.value !== value) &&
              intrinsicCallFlagsMatch(operation, semantic, rendering, (id) => definitions.get(id) ?? null)
            )
              break
            const identity = operation.closedCallee
            if (!identity || identity.nativeEntryAbi !== undefined) return null
            // A factory may supply one of several implementations. Prove
            // that the callee and call agree on the entire dispatch family
            // and trace each actual parameter in every possible target.
            const ids = identity.kind === 'exact' ? [identity.functionId] : identity.functionIds
            // A rest frame puts the handle inside an array. Its element aliases
            // need their own proof before this authority can follow that frame.
            if (ids.length === 0 || ids.some((id) => bodyOf(id)?.abi?.restFrom !== null)) return null
            const producer = definitions.get(operation.callee.value)
            const held = producer?.kind === 'binding-read' || producer?.kind === 'get' ? producer.closedCallable : null
            const actual =
              producer?.kind === 'allocate-callable'
                ? [producer.functionId]
                : held?.kind === 'exact'
                  ? [held.functionId]
                  : held?.functionIds
            if (
              !actual ||
              actual.length !== ids.length ||
              actual.some((id) => !ids.includes(id)) ||
              ids.some((id) => !actual.includes(id)) ||
              closedCallFrameOf(operation, identity, (id) => bodyOf(id)?.abi ?? null, observed, input.conversions) === undefined
            )
              return null
            for (const [ordinal, argument] of operation.arguments.entries()) {
              if (argument.value !== value) continue
              for (const id of ids) {
                const target = formal(id, ordinal)
                if (target === null || !follow(target)) return null
              }
            }
            break
          }
          case 'construct': {
            if (operation.callee.value === value || operation.newTarget.value === value) return null
            const branches = nativeClassConstructionOf(operation, input.classes, bodyOf, input.conversions)
            if (branches === null) return null
            for (const branch of branches)
              for (const entry of branch.entries)
                for (const [ordinal, argument] of entry.arguments.entries()) {
                  if (argument.value !== value) continue
                  const target = formal(entry.functionId, ordinal)
                  if (target === null || !follow(target)) return null
                }
            break
          }
          default:
            return null
        }
      }
    }
    return {
      root,
      aliases: [...aliases].sort(),
      consumers: [...consumers.entries()].sort(([left], [right]) => left.localeCompare(right)).map(([, use]) => use)
    }
  }

  const matches = (root: IrValueId, proof: ReadOnlyDictionaryProof | undefined): boolean => {
    const expected = proofOf(root)
    return (
      proof !== undefined &&
      expected !== null &&
      proof.root === expected.root &&
      proof.aliases.length === expected.aliases.length &&
      proof.aliases.every((alias, index) => alias === expected.aliases[index]) &&
      proof.consumers.length === expected.consumers.length &&
      proof.consumers.every((use, index) => {
        const actual = expected.consumers[index]!
        return (
          use.body === actual.body &&
          use.block === actual.block &&
          use.ordinal === actual.ordinal &&
          use.lineage === actual.lineage &&
          use.kind === actual.kind
        )
      })
    )
  }
  return { proofOf, matches }
}
