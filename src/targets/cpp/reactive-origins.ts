import type { IrBody, IrOperation } from '../../ir/model.js'
import { allOperationsOf } from '../../ir/model.js'
import { operandsOfIrOperation } from '../../ir/queries.js'
import { elementsPrimitive, primitive, readOnlyMethodVerdict } from '../../ir/mutated-class-fields.js'
import type { DeclarationId, IrValueId } from '../../identity/ids.js'
import { representationKey } from '../../representation/model.js'
import type { EmitContext, ReactiveRevisionOrigin } from './emit-context.js'
import { reactiveAccessorClaim, reactiveClassFieldClaim } from './class-properties/emit-class-properties.js'
import { reactiveRecordFieldClaim, reactiveRecordRevisionClaim } from './emit-properties.js'

export interface ReactiveOrigins {
  readonly origins: ReadonlyMap<IrValueId, ReactiveRevisionOrigin>
  readonly bindingOrigins: ReadonlyMap<DeclarationId, ReactiveRevisionOrigin>
  readonly fieldReads: ReadonlyMap<IrValueId, ReactiveRevisionOrigin>
}

/**
 * Which values in one body carry a reactive revision cell, and which reads owe
 * a subscription -- settled before the body renders a line.
 *
 * Distinct from `reactive-dependencies.ts`, which answers a whole-program
 * question for the JSX caller (which fields does this THUNK read, and through
 * what nameable owner). This is the per-body flow: which SSA values in THIS
 * body came out of reactive state, so that a store through one of them ticks
 * the right cell.
 *
 * The channel used to be five render-time side effects: two seeds inside
 * resolvers deep in the get ladder, and three relays (`emitGet`,
 * `arrayMemberText`, `emitBindingRead`/`emitBindingWrite`) that copied an
 * origin from one value to the next as each happened to render. That made the
 * printer's own visiting order the authority over a dataflow fact, and it made
 * the seeds conditional on which rung of the ladder answered the access --
 * exactly the way a fact goes missing.
 *
 * The seeds are now two claims (`reactiveClassFieldClaim`,
 * `reactiveRecordFieldClaim`) living with the layout each asks about, and this
 * is their single walk. The relay is stated once, here: an origin is a property
 * of the VALUE, so anything read THROUGH a value that came out of reactive
 * array state keeps that state's revision cell -- `this.cells[i]` is the
 * element, `cell.color` is a field of it, and a write to either has to tick the
 * same cell. It survives the local a program parks it in, which is what the
 * binding pair carries.
 *
 * Deliberately ONE forward pass in `blockOrder`, not a fixed point. A fixed
 * point is the stronger dataflow answer and would additionally reach a binding
 * whose only write is later in the body than its read -- around a loop back
 * edge, say. That is a real difference in what gets subscribed, so it is a
 * change to make on its own evidence and gate on its own, not something to
 * smuggle in under a refactor whose whole claim is that the emitted set does
 * not move.
 */
export const reactiveOriginsOf = (ctx: EmitContext, body: IrBody): ReactiveOrigins => {
  const origins = new Map<IrValueId, ReactiveRevisionOrigin>()
  const bindingOrigins = new Map<DeclarationId, ReactiveRevisionOrigin>()
  const fieldReads = new Map<IrValueId, ReactiveRevisionOrigin>()
  const byResult = new Map<IrValueId, IrOperation>()
  for (const block of body.blocks.values()) {
    for (const operation of allOperationsOf(block)) {
      const result = 'result' in operation ? operation.result : null
      if (result) byResult.set(result.id, operation)
    }
  }
  for (const blockId of body.blockOrder) {
    const block = body.blocks.get(blockId)
    if (block === undefined) continue
    for (const operation of allOperationsOf(block)) {
      if (operation.kind === 'get') {
        // The relay runs BEFORE the seeds: a field that is itself reactive
        // state names its own cell, and that outranks the one it was reached
        // through -- `cell.filled = 1` notifies the props that read that field,
        // not every row of the list the cell belongs to.
        const inherited = origins.get(operation.receiver.value)
        if (inherited !== undefined) origins.set(operation.result.id, inherited)
        const classField = reactiveClassFieldClaim(ctx, operation)
        if (classField !== null) {
          if (classField.kind === 'revision') origins.set(operation.result.id, classField.origin)
          else fieldReads.set(operation.result.id, classField.origin)
        }
        const recordField = reactiveRecordFieldClaim(ctx, operation)
        if (recordField !== null) fieldReads.set(operation.result.id, recordField)
        const recordRevision = reactiveRecordRevisionClaim(ctx, operation)
        if (recordRevision !== null) origins.set(operation.result.id, recordRevision)
        const accessor = reactiveAccessorClaim(ctx, operation)
        if (accessor !== null) origins.set(operation.result.id, accessor)
        continue
      }
      // Presence narrowing unwraps the same object, rather than allocating a
      // new record. Array element aliases must retain their owning revision
      // across this optional-to-payload conversion before entering a binding.
      if (
        operation.kind === 'convert' &&
        operation.source.representation.kind === 'optional' &&
        representationKey(operation.source.representation.payload) === representationKey(operation.result.representation)
      ) {
        const origin = origins.get(operation.source.value)
        if (origin !== undefined) origins.set(operation.result.id, origin)
        continue
      }
      if (operation.kind === 'binding-read') {
        const origin = bindingOrigins.get(operation.declaration)
        if (origin !== undefined) origins.set(operation.result.id, origin)
        continue
      }
      // A value that still holds the same element objects keeps the origin:
      // a copy (`slice()`), an element accessor (`at()`, a Map's `get`), an
      // iterator over the elements and what it yields, and a merge of such
      // values. A write into one of those objects changes what the field holds
      // -- the same relay `ir/mutated-class-fields.ts` makes to decide that the
      // field is a cell at all, so a field kept a cell for such a write is also
      // ticked by it.
      if (operation.kind === 'call' && operation.result !== null && !primitive(operation.result.representation)) {
        const callee = byResult.get(operation.callee.value)
        if (callee?.kind === 'get') {
          const origin = origins.get(callee.receiver.value)
          const name = ctx.staticKeyTexts.get(callee.key.value)
          if (origin !== undefined && name !== undefined && !elementsPrimitive(callee.receiver.representation)) {
            const verdict = readOnlyMethodVerdict(callee.receiver.representation, name)
            if (verdict === 'fresh' || verdict === 'element') origins.set(operation.result.id, origin)
          }
        }
        continue
      }
      if ((operation.kind === 'get-iterator' || operation.kind === 'iterator-next') && operation.result !== null) {
        for (const operand of operandsOfIrOperation(operation)) {
          const origin = origins.get(operand.value)
          if (origin !== undefined && !primitive(operation.result.representation)) {
            origins.set(operation.result.id, origin)
            break
          }
        }
        continue
      }
      if (operation.kind === 'phi' && !primitive(operation.result.representation)) {
        for (const edge of operation.incoming) {
          const origin = origins.get(edge.value.value)
          if (origin !== undefined) {
            origins.set(operation.result.id, origin)
            break
          }
        }
        continue
      }
      if (operation.kind === 'binding-write') {
        const written = origins.get(operation.value.value)
        if (written !== undefined) bindingOrigins.set(operation.declaration, written)
      }
    }
  }
  return { origins, bindingOrigins, fieldReads }
}
