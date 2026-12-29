import type { DeclarationId, FunctionId, IrValueId } from '../identity/ids.js'
import { classLayoutsConstructedBy, constructedBaseOf, type ClassLayout } from '../projection/classes.js'
import type { BindingPlacement } from '../projection/bindings.js'
import type { Representation } from '../representation/model.js'
import type { RepresentationDeriver } from '../representation/derive.js'
import { allOperationsOf, type IrBody, type IrOperation } from './model.js'
import { operandsOfIrOperation } from './queries.js'
import { stringConstantsOf } from './dead-values.js'
import { plainRecordFieldsOf } from './spread-copy-elision.js'

const payload = (rep: Representation) => (rep.kind === 'optional' ? rep.payload : rep)

export interface RecordReuse {
  readonly owner: IrValueId
  readonly clear: readonly string[]
}

/** One pooled slot can serve successive scalar option literals when the
 * entire use of each is a synchronous constructor reading its data fields.
 * Follow direct calls and super, never an unknown entry, a capture or a
 * store. Only completed calls release their slot for the next literal. */
export const reusableRecordStorageOf = (
  bodies: readonly IrBody[],
  classes: ReadonlyMap<DeclarationId, ClassLayout>,
  deriver: RepresentationDeriver,
  placements: ReadonlyMap<DeclarationId, BindingPlacement>,
  privateLocal: (cell: DeclarationId) => boolean,
  unobservedOrder: ReadonlySet<string>
): ReadonlyMap<IrValueId, RecordReuse> => {
  const reuse = new Map<IrValueId, RecordReuse>()
  const entries = new Map<string, IrBody[]>()
  for (const body of bodies) {
    const key = String(body.sourceOwner)
    const group = entries.get(key)
    if (group) group.push(body)
    else entries.set(key, [body])
  }
  const index = (body: IrBody) => {
    const uses = new Map<IrValueId, IrOperation[]>()
    const reads = new Map<DeclarationId, IrValueId[]>()
    const params = new Map<number, IrValueId>()
    for (const block of body.blocks.values())
      for (const op of allOperationsOf(block)) {
        for (const operand of operandsOfIrOperation(op)) {
          const list = uses.get(operand.value)
          if (list) list.push(op)
          else uses.set(operand.value, [op])
        }
        if (op.kind === 'parameter') params.set(op.ordinal, op.result.id)
        if (op.kind === 'binding-read') {
          const list = reads.get(op.declaration)
          if (list) list.push(op.result.id)
          else reads.set(op.declaration, [op.result.id])
        }
      }
    return { uses, reads, params, keys: stringConstantsOf(body) }
  }
  const indexes = new Map<IrBody, ReturnType<typeof index>>()
  const facts = (body: IrBody) => {
    let found = indexes.get(body)
    if (!found) indexes.set(body, (found = index(body)))
    return found
  }
  for (const body of bodies) {
    if (body.blocks.size !== 1 || body.generator || body.async || body.tryRegions.length) continue
    const ops = body.blocks.get(body.entry)?.operations
    if (!ops || ops.filter((op) => op.kind === 'allocate-record').length < 2) continue
    const slots = new Map<string, { owner: IrValueId; written: Set<string> }>()
    for (const [i, allocation] of ops.entries()) {
      if (
        allocation.kind !== 'allocate-record' ||
        allocation.fields.length ||
        allocation.sharedEmpty ||
        allocation.objectRest ||
        allocation.accessorImplementations?.length
      )
        continue
      const rep = allocation.result.representation
      if (
        rep.kind !== 'native-record-ref' ||
        rep.native !== null ||
        rep.recursive !== undefined ||
        rep.ownership !== 'shared-refcount' ||
        !unobservedOrder.has(rep.shapeId)
      )
        continue
      const fields = plainRecordFieldsOf(rep, deriver)
      if (!fields?.length || !fields.every((f) => !f.required && payload(f.value).kind === 'scalar')) continue
      const same = (value: Representation) => {
        const held = payload(value)
        return held.kind === rep.kind && held.shapeId === rep.shapeId && held.ownership === rep.ownership
      }
      const { uses, keys } = facts(body)
      const aliases = new Set([allocation.result.id])
      const written = new Set<string>()
      let end = i + 1
      for (; end < ops.length; end++) {
        const op = ops[end]!
        if (op.kind === 'constant' || (op.kind === 'convert' && payload(op.result.representation).kind === 'scalar')) continue
        if (
          op.kind !== 'define-own-property' ||
          !aliases.has(op.receiver.value) ||
          !op.result ||
          !same(op.result.representation) ||
          !fields.some((f) => f.key === keys.get(op.key.value)) ||
          payload(op.value.representation).kind !== 'scalar'
        )
          break
        written.add(keys.get(op.key.value)!)
        aliases.add(op.result.id)
      }
      const wrap = ops[end]
      const call = ops[end + 1]
      if (
        aliases.size < 2 ||
        wrap?.kind !== 'convert' ||
        !aliases.has(wrap.source.value) ||
        !same(wrap.result.representation) ||
        wrap.result.representation.kind !== 'optional' ||
        call?.kind !== 'construct' ||
        call.target.kind !== 'exact' ||
        call.target.target.kind !== 'function' ||
        call.entry ||
        call.reflectedNewTargetPrototype ||
        uses.get(wrap.result.id)?.length !== 1
      )
        continue
      if (
        [...aliases].some((id) =>
          uses
            .get(id)
            ?.some(
              (op) =>
                op !== wrap && !(op.kind === 'define-own-property' && op.result && aliases.has(op.result.id) && op.receiver.value === id)
            )
        )
      )
        continue
      const visited = new Set<IrValueId>()
      const enters = (fn: FunctionId, position: number): boolean => {
        const targets = entries.get(String(fn))
        return (
          position >= 0 &&
          !!targets?.length &&
          targets.every((target) => {
            if (
              target.async ||
              target.generator ||
              target.abi?.argumentsFrame ||
              target.construct?.argumentsFrame ||
              target.abi?.restFrom != null ||
              target.construct?.restFrom != null
            )
              return false
            const param = facts(target).params.get(position)
            return param !== undefined && readsOnly(target, param)
          })
        )
      }
      const readsOnly = (owner: IrBody, id: IrValueId): boolean => {
        if (visited.has(id)) return true
        visited.add(id)
        const info = facts(owner)
        return (info.uses.get(id) ?? []).every((op) => {
          switch (op.kind) {
            case 'binding-write': {
              const storage = placements.get(op.declaration)?.storage
              return (
                storage?.kind === 'local' &&
                storage.owner === owner.sourceOwner &&
                privateLocal(op.declaration) &&
                (info.reads.get(op.declaration) ?? []).every((read) => readsOnly(owner, read))
              )
            }
            case 'convert':
              return (
                op.source.value === id &&
                same(op.source.representation) &&
                same(op.result.representation) &&
                !op.rebuild &&
                readsOnly(owner, op.result.id)
              )
            case 'get':
              return (
                op.receiver.value === id &&
                same(op.receiver.representation) &&
                !op.reactive &&
                !op.hostMethod &&
                !op.typedComputedRead &&
                fields.some((f) => f.key === info.keys.get(op.key.value)) &&
                payload(op.result.representation).kind === 'scalar'
              )
            case 'compute':
              return (
                op.form === 'equality' && op.operands.some((o) => o.representation.kind === 'undefined' || o.representation.kind === 'null')
              )
            case 'call':
            case 'super-initialize': {
              const at = op.arguments.findIndex((a) => a.value === id)
              if (at < 0 || op.arguments.filter((a) => a.value === id).length !== 1) return false
              if (op.kind === 'call')
                return (
                  op.target?.kind === 'direct' &&
                  !op.argumentsAreSpread &&
                  op.receiver?.value !== id &&
                  op.thisArgument?.value !== id &&
                  enters(op.target.functionId, at)
                )
              const owners = classLayoutsConstructedBy(classes, owner.sourceOwner)
              return (
                owners.length > 0 &&
                owners.every((layout) => {
                  const base = constructedBaseOf(layout)
                  const ctor = base && classes.get(base)?.constructor
                  return !!ctor && enters(ctor, at)
                })
              )
            }
            default:
              return false
          }
        })
      }
      if (
        !enters(
          call.target.target.functionId,
          call.arguments.findIndex((a) => a.value === wrap.result.id)
        )
      )
        continue
      const slot = slots.get(rep.shapeId)
      // Initializers overwrite their own fields before the constructor can
      // see them. Only fields dropped since the preceding call need a reset.
      if (slot) {
        reuse.set(allocation.result.id, { owner: slot.owner, clear: [...slot.written].filter((key) => !written.has(key)) })
        // The last use can move the handle. Only a literal with a later
        // reader must keep the storage alive after its constructor returns.
        slot.owner = allocation.result.id
        slot.written = written
      } else slots.set(rep.shapeId, { owner: allocation.result.id, written })
    }
  }
  return reuse
}
