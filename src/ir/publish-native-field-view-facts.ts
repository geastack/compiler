import type { ConversionCensus } from '../conversion/nodes.js'
import { recipeIsMaterializableWithoutPriorSourceGuard } from '../conversion/recipe-closure.js'
import type { DeclarationId, PhysicalBodyId, IrValueId, FunctionId } from '../identity/ids.js'
import { operationOfResult } from '../identity/ids.js'
import type { BindingPlacement } from '../projection/bindings.js'
import type { ClassLayout } from '../projection/classes.js'
import type { RepresentationDeriver } from '../representation/derive.js'
import { nativeCallableFlowOf } from './callable-class-flow.js'
import {
  allOperationsOf,
  type GetOperation,
  type IrBlock,
  type IrBlockId,
  type IrBody,
  type IrIteratorCloseRegion,
  type IrOperation
} from './model.js'
import {
  nativeFieldViewLivePlansOf,
  nativeFieldViewTargetSetOf,
  nativeFieldViewCarrierNeedsReceipt,
  nativeFieldViewOperationNeedsReceipt,
  isNativeOwnMembershipViewRead,
  nativeFieldViewOpenDocumentRead,
  nativeFieldViewDocumentTargetSetOf,
  nativeFieldViewReadOf,
  nativeOriginalFieldReadAuthorityOf,
  nativeOriginalFieldWriteAuthorityOf,
  nativeFieldViewWriteOf,
  nativeFieldViewReadSelectionOf,
  nativeFieldViewOpenReadOf,
  nativeFieldViewOpenWriteOf,
  nativeFieldViewWriteSelectionOf
} from './native-field-view-facts.js'
import { nativeIteratorFieldReadOf } from './native-iterator-field-views.js'
import { nativeEntryFieldReadsOf, nativeEntryFieldReadsRequired } from './native-entry-field-views.js'
import { nativeDocumentEntryOf } from './native-document-entries.js'
import type { ProgramConversionRecipe } from './program-conversions.js'
import { constantPropertyKeyTextOf } from './native-property-key-texts.js'
import type { SemanticGraph } from '../semantics/model/graph.js'
import { pairedPropertyStoreRoutesOf } from './paired-property-store.js'
import { resultOfIrOperation } from './queries.js'
import type { RetiredRecordAllocations } from './shake.js'

export interface PublishNativeFieldViewFactsInput {
  readonly bodies: ReadonlyMap<PhysicalBodyId, IrBody>
  readonly placements: ReadonlyMap<DeclarationId, BindingPlacement>
  readonly classes: ReadonlyMap<DeclarationId, ClassLayout>
  readonly conversions: ConversionCensus
  readonly deriver: RepresentationDeriver
  readonly graph: SemanticGraph
  readonly retiredRecordAllocations?: RetiredRecordAllocations
  readonly programConversions?: readonly ProgramConversionRecipe[]
}

const fieldViewBodyLookups = (body: IrBody) => {
  const keys = new Map<IrValueId, string>()
  let definitions: Map<IrValueId, IrOperation> | undefined
  for (const block of body.blocks.values())
    for (const operation of allOperationsOf(block)) {
      if (operation.kind !== 'constant') continue
      const key = constantPropertyKeyTextOf(operation)
      if (key !== null) keys.set(operation.result.id, key)
    }
  const definitionOf = (value: IrValueId): IrOperation | null => {
    if (definitions === undefined) {
      definitions = new Map()
      for (const block of body.blocks.values())
        for (const operation of allOperationsOf(block)) {
          const result = resultOfIrOperation(operation)
          if (result !== null) definitions.set(result.id, operation)
        }
    }
    return definitions.get(value) ?? null
  }
  return { keys, definitionOf }
}

const publishFieldRead = (
  operation: GetOperation,
  nativeFieldViewRead: NonNullable<GetOperation['nativeFieldViewRead']>
): GetOperation => ({
  ...operation,
  nativeFieldViewRead,
  conversionRecipes: operation.conversionRecipes?.filter((recipe) => recipe.role !== 'field-read') ?? []
})

const watchedFieldReads = process.env['GEA_NATIVE_FIELD_READ_DEBUG']?.split(',').filter(Boolean)

const fieldRecipeNeedsOriginalSource = (operation: GetOperation, conversions: ConversionCensus): boolean =>
  operation.conversionRecipes?.some((recipe) => {
    if (recipe.role !== 'field-read') return false
    if (recipe.source.kind === 'dynamic' && recipe.target.kind !== 'dynamic') return true
    const node = conversions.nodeById(recipe.conversion)
    return node !== null && !recipeIsMaterializableWithoutPriorSourceGuard(node, conversions.nodeById)
  }) ?? false

/** Final native heap facts replace public-layout guesses after every operation recipe is published. */
export const publishNativeFieldViewFacts = (input: PublishNativeFieldViewFactsInput): ReadonlyMap<PhysicalBodyId, IrBody> =>
  publishFieldFacts(input, true)

const publishFieldFacts = (input: PublishNativeFieldViewFactsInput, prepublishCopies: boolean): ReadonlyMap<PhysicalBodyId, IrBody> => {
  const plans = nativeFieldViewLivePlansOf([...input.bodies.values()], input.conversions, input.programConversions)
  const targets = nativeFieldViewTargetSetOf(plans)
  const documents = nativeFieldViewDocumentTargetSetOf(plans)
  if (
    targets.size === 0 &&
    ![...input.graph.operations.values()].some(
      (op) =>
        op.family === 'property' &&
        (op.nativePairedStore || op.nativeOwnSlot?.sealedOrdinaryRead || op.nativeOwnSlots?.every((slot) => slot.sealedOrdinaryRead))
    )
  )
    return input.bodies
  const flow = nativeCallableFlowOf(
    [...input.bodies.values()],
    input.placements,
    input.classes,
    input.conversions,
    undefined,
    input.deriver,
    input.programConversions
  )
  const abis = new Map(
    [...input.bodies.values()].flatMap((body) => (body.abi === null ? [] : [[body.sourceOwner as FunctionId, body.abi] as const]))
  )
  const originalRead = nativeOriginalFieldReadAuthorityOf({ ...input, bodies: input.bodies.values(), plans, flow })
  const originalWrite = nativeOriginalFieldWriteAuthorityOf({ ...input, bodies: input.bodies.values() })
  if (prepublishCopies && flow.nativeFieldViewOrigins?.size) {
    const updated = new Map<PhysicalBodyId, IrBody>()
    for (const [id, body] of input.bodies) {
      let lookups: ReturnType<typeof fieldViewBodyLookups> | undefined
      const changed = new Map<IrBlockId, IrBlock>()
      for (const [blockId, block] of body.blocks) {
        let changedOperations = false
        const operations = block.operations.map((operation) => {
          if (
            operation.kind !== 'get' ||
            operation.nativeObjectDataSlot ||
            !flow.nativeFieldViewOrigins?.has(operation.result.id) ||
            !operation.conversionRecipes?.some(({ role }) => role === 'field-read')
          )
            return operation
          const { keys, definitionOf } = (lookups ??= fieldViewBodyLookups(body))
          const key = keys.get(operation.key.value)
          if (key === undefined || nativeFieldViewOpenDocumentRead(operation, key, targets, documents)) return operation
          const original =
            originalRead(operation, key, definitionOf, true) ??
            (fieldRecipeNeedsOriginalSource(operation, input.conversions) &&
            !nativeFieldViewOperationNeedsReceipt(operation, targets, body.hostNamespaceCensus, key, input.deriver, flow)
              ? originalRead(operation, key, definitionOf)
              : null)
          if (original === null) return operation
          changedOperations = true
          return publishFieldRead(operation, original)
        })
        if (changedOperations) changed.set(blockId, { ...block, operations })
      }
      if (changed.size > 0) updated.set(id, { ...body, blocks: new Map([...body.blocks, ...changed]) })
    }
    // The independently sealed original reads replace generic result adapters.
    // Downstream receipts must use the flow after those adapters disappear.
    if (updated.size > 0) return publishFieldFacts({ ...input, bodies: new Map([...input.bodies, ...updated]) }, false)
  }
  return new Map(
    [...input.bodies].map(([id, body]): [PhysicalBodyId, IrBody] => {
      const { keys, definitionOf } = fieldViewBodyLookups(body)
      const publish = (operation: IrOperation): IrOperation => {
        let output = operation
        if ((operation.kind === 'get' || operation.kind === 'set') && operation.nativeObjectDataSlot !== undefined) return operation
        // One rest per kind: a rest over `get | set` has no single record layout.
        if (operation.kind === 'get') {
          const { nativeDocumentEntry: _previous, nativeInheritedOwnMembership: _previousMembership, ...ordinary } = operation
          const key = keys.get(operation.key.value)
          if (isNativeOwnMembershipViewRead(ordinary, key, targets, input.classes, input.deriver)) {
            const source = input.graph.operations.get(operationOfResult(operation.lineage))
            if (source?.family === 'property' && source.internalMethod === 'get' && source.inheritedOwnMembership === true) {
              const { nativeFieldViewRead: _previousRead, ...inherited } = ordinary
              return {
                ...inherited,
                nativeInheritedOwnMembership: true,
                conversionRecipes: operation.conversionRecipes?.filter((recipe) => recipe.role !== 'field-read') ?? []
              }
            }
          }
          const nativeDocumentEntry = nativeDocumentEntryOf(ordinary, flow, input.conversions, input.deriver, key)
          if (nativeDocumentEntry !== null)
            return {
              ...ordinary,
              nativeDocumentEntry,
              conversionRecipes: operation.conversionRecipes?.filter((recipe) => recipe.role !== 'field-read') ?? []
            }
          output = ordinary
        } else if (operation.kind === 'set') {
          const { nativeDocumentEntry: _previous, ...ordinary } = operation
          const nativeDocumentEntry = nativeDocumentEntryOf(ordinary, flow, input.conversions, input.deriver, keys.get(operation.key.value))
          if (nativeDocumentEntry !== null)
            return {
              ...ordinary,
              nativeDocumentEntry,
              conversionRecipes: operation.conversionRecipes?.filter((recipe) => recipe.role !== 'field-write') ?? []
            }
          output = ordinary
        }
        if (operation.kind === 'construct') {
          const { nativeEntryFieldReads: previousReads, ...ordinary } = operation
          const nativeEntryFieldReads = nativeEntryFieldReadsRequired(operation, targets)
            ? nativeEntryFieldReadsOf(operation, plans, input.conversions)
            : null
          return nativeEntryFieldReads === null ? ordinary : { ...ordinary, nativeEntryFieldReads }
        }
        if (operation.kind === 'get-iterator') {
          const { nativeNextMethodRead: previousRead, ...ordinary } = operation
          const receiver = { value: operation.result.id, representation: operation.result.representation }
          const nativeNextMethodRead =
            operation.protocol !== 'enumerate' && nativeFieldViewCarrierNeedsReceipt(receiver.representation, targets)
              ? nativeIteratorFieldReadOf(receiver, 'next', input.deriver, abis, flow, input.conversions)
              : null
          return nativeNextMethodRead === null ? ordinary : { ...ordinary, nativeNextMethodRead }
        }
        if (operation.kind === 'iterator-next' || operation.kind === 'iterator-close') {
          const nativeMethodRead = nativeFieldViewCarrierNeedsReceipt(operation.iterator.representation, targets)
            ? nativeIteratorFieldReadOf(
                operation.iterator,
                operation.kind === 'iterator-next' ? 'next' : 'return',
                input.deriver,
                abis,
                flow,
                input.conversions
              )
            : null
          // One rest per kind: a rest over `iterator-next | iterator-close` has no single record layout.
          if (operation.kind === 'iterator-next') {
            const { nativeMethodRead: _previous, ...ordinary } = operation
            return nativeMethodRead === null ? ordinary : { ...ordinary, nativeMethodRead }
          }
          const { nativeMethodRead: _previous, ...ordinary } = operation
          return nativeMethodRead === null ? ordinary : { ...ordinary, nativeMethodRead }
        }
        if (operation.kind !== 'get' && operation.kind !== 'set') return output
        const key = keys.get(operation.key.value)
        const paired =
          operation.kind === 'set' && key !== undefined ? pairedPropertyStoreRoutesOf(input.graph, operation, key, input.deriver) : null
        const storedOriginalRead =
          operation.kind === 'get'
            ? originalRead(
                operation,
                key,
                definitionOf,
                key !== undefined && operation.nativeFieldViewRead?.originalAllocationRead !== true
              )
            : null
        const requiresView = nativeFieldViewOperationNeedsReceipt(operation, targets, body.hostNamespaceCensus, key, input.deriver, flow)
        // A broad layout can suggest a Dynamic reader for an ordinary slot
        // even though the source has exact, native original allocations.
        // Ask the original allocation authority when this ordinary recipe
        // would need a Dynamic route or cannot render its result.
        const originalDataRead =
          !storedOriginalRead && !requiresView && operation.kind === 'get' && fieldRecipeNeedsOriginalSource(operation, input.conversions)
            ? originalRead(operation, key, definitionOf)
            : null
        if (operation.kind === 'get' && watchedFieldReads?.some((pattern) => operation.lineage.includes(pattern))) {
          console.error(
            '[NATIVE-FIELD-READ-PUBLISH]',
            JSON.stringify({
              at: operation.lineage,
              key: key ?? null,
              requiresView,
              stored: storedOriginalRead !== null,
              original: originalDataRead !== null,
              previous: operation.nativeFieldViewRead ?? null
            })
          )
        }
        if (!storedOriginalRead && !originalDataRead && !paired && !requiresView) {
          if (output.kind === 'get' && output.nativeFieldViewRead !== undefined) {
            const { nativeFieldViewRead: _previous, ...ordinary } = output
            return ordinary
          }
          return output
        }
        if (nativeFieldViewOpenDocumentRead(operation, key, targets, documents)) {
          // Only a `get` carries a field-view read to drop.
          if (output.kind !== 'get') return output
          const { nativeFieldViewRead: _previous, ...open } = output
          return open
        }
        if (operation.kind === 'get') {
          const { nativeDocumentEntry: previous, ...ordinary } = operation
          const read =
            storedOriginalRead ??
            originalDataRead ??
            (key !== undefined
              ? (nativeFieldViewReadOf(operation, key, flow, input.conversions) ?? originalRead(operation, key, definitionOf))
              : (nativeFieldViewReadSelectionOf(operation, operation.provenKeyTexts ?? [], flow, input.conversions) ??
                nativeFieldViewOpenReadOf(operation, flow, input.conversions)))
          if (read === null && key !== undefined && nativeFieldViewOpenDocumentRead(operation, key, targets, documents, flow)) {
            const { nativeFieldViewRead: previousRead, ...open } = ordinary
            return open
          }
          return read === null ? ordinary : publishFieldRead(ordinary, read)
        }
        const { nativeDocumentEntry: previous, ...ordinary } = operation
        const write =
          key !== undefined
            ? (originalWrite(operation, key, definitionOf) ?? nativeFieldViewWriteOf(operation, key, flow, input.conversions, paired))
            : (nativeFieldViewWriteSelectionOf(operation, operation.provenKeyTexts ?? [], flow, input.conversions) ??
              nativeFieldViewOpenWriteOf(operation, flow, input.conversions, operation.provenKeyTexts))
        // An open write's plain indexed allocation stores through the ordinary
        // sidecar route, which keeps its own field-write recipes.
        return write === null
          ? ordinary
          : {
              ...ordinary,
              nativeFieldViewWrite: write,
              conversionRecipes:
                write.openKeys === true
                  ? (operation.conversionRecipes ?? [])
                  : (operation.conversionRecipes?.filter((recipe) => recipe.role !== 'field-write') ?? [])
            }
      }
      return [
        id,
        {
          ...body,
          ...(body.iteratorCloseRegions === undefined
            ? {}
            : {
                // Field by field, not a rest spread: both arms then build the
                // one declared region record, so the array is of that record.
                iteratorCloseRegions: body.iteratorCloseRegions.map((region): IrIteratorCloseRegion => {
                  const nativeMethodRead = nativeFieldViewCarrierNeedsReceipt(region.iterator.representation, targets)
                    ? nativeIteratorFieldReadOf(region.iterator, 'return', input.deriver, abis, flow, input.conversions)
                    : null
                  return {
                    loop: region.loop,
                    lineage: region.lineage,
                    iterator: region.iterator,
                    entry: region.entry,
                    blocks: region.blocks,
                    dismissTargets: region.dismissTargets,
                    onlyIfOpen: region.onlyIfOpen,
                    ...(region.completeOnStepAbrupt === undefined ? {} : { completeOnStepAbrupt: region.completeOnStepAbrupt }),
                    bodyEntry: region.bodyEntry,
                    ...(nativeMethodRead === null ? {} : { nativeMethodRead })
                  }
                })
              }),
          blocks: new Map(
            [...body.blocks].map(([blockId, block]): [IrBlockId, IrBlock] => [
              blockId,
              { ...block, operations: block.operations.map((operation) => publish(operation) as typeof operation) }
            ])
          )
        }
      ]
    })
  )
}
