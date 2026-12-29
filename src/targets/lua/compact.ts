import type { IrValueId } from '../../identity/ids.js'
import type { IrBody, IrOperation } from '../../ir/model.js'
import { operandsOfIrOperation } from '../../ir/queries.js'

type DataField = Extract<IrOperation, { kind: 'define-own-property' }>

// Reuse only frame-local SSA temporaries with a complete straight-line
// lifetime. Mutable binding cells, protected edges and closures keep their
// existing storage. Do not recycle an input until the entire operation ends.
export function compactFrame(body: IrBody) {
  const block = body.blocks.get(body.entry)!
  if (body.blocks.size !== 1 || block.terminator.kind !== 'return') return
  const ops = block.operations
  const last = new Map<IrValueId, number>()
  const pinned = new Set<IrValueId>()
  const constants = new Set<IrValueId>()
  const uses = new Map<IrValueId, number>()
  for (const [i, op] of [...ops, block.terminator].entries()) {
    if (op.kind === 'constant') constants.add(op.result.id)
    const dense = op.kind === 'allocate-array-object' && op.elements.every((e) => e.kind === 'element' || e.kind === 'hole')
    for (const operand of operandsOfIrOperation(op)) {
      const id = operand.value
      last.set(id, i)
      uses.set(id, (uses.get(id) ?? 0) + 1)
      const field = op.kind === 'define-own-property' && op.receiver.value !== id
      if (!field && !dense) constants.delete(id)
      if (!field && !dense && op.kind !== 'define-own-property' && op.kind !== 'binding-write' && op.kind !== 'return') pinned.add(id)
    }
  }

  // A fresh data literal can be built in a single Lua constructor. Only
  // consume consecutive constant key/value definitions. An accessor,
  // computed key, repeated name or observable intermediate ends the group.
  const groups = new Map<IrOperation, DataField[]>()
  const omit = new Map<IrValueId, IrValueId>()
  for (const [i, op] of ops.entries()) {
    if (
      op.kind !== 'allocate-record' ||
      !op.ordinaryObjectPrototype ||
      op.fields.length ||
      op.objectRest ||
      op.result.representation.kind !== 'record' ||
      op.result.representation.accessors.length
    )
      continue
    const fields: DataField[] = []
    const names = new Set<string>()
    for (let j = i + 1; j + 2 < ops.length; j += 3) {
      const k = ops[j]!,
        v = ops[j + 1]!,
        d = ops[j + 2]!
      if (
        k.kind !== 'constant' ||
        k.literal !== 'string' ||
        v.kind !== 'constant' ||
        d.kind !== 'define-own-property' ||
        !d.result ||
        d.receiver.value !== op.result.id ||
        d.key.value !== k.result.id ||
        d.value.value !== v.result.id ||
        !constants.has(k.result.id) ||
        !constants.has(v.result.id) ||
        !d.attributes.writable ||
        !d.attributes.configurable ||
        !d.attributes.enumerable ||
        names.has(k.text) ||
        d.typedComputedWrite
      )
        break
      fields.push(d)
      names.add(k.text)
      if (uses.has(d.result.id)) break
    }
    if (!fields.length || uses.get(op.result.id) !== fields.length) continue
    omit.set(op.result.id, fields[fields.length - 1]!.result!.id)
    for (const d of fields.slice(0, -1)) omit.set(d.result!.id, fields[fields.length - 1]!.result!.id)
    groups.set(fields[fields.length - 1]!, fields)
  }

  const registers = new Map<IrValueId, string>()
  const expire = new Map<number, string[]>()
  const free: string[] = []
  let next = 0
  for (const [i, op] of ops.entries()) {
    const id = 'result' in op && op.result ? op.result.id : undefined
    if (id && !omit.has(id) && !constants.has(id)) {
      const slot = free.pop() ?? 'v' + next++
      registers.set(id, slot)
      if (!pinned.has(id)) {
        const end = last.get(id) ?? i
        const names = expire.get(end) ?? []
        names.push(slot)
        expire.set(end, names)
      }
    }
    const names = expire.get(i)
    if (names) free.push(...names)
  }
  for (const id of body.values.keys()) if (!registers.has(id) && !omit.has(id) && !constants.has(id)) registers.set(id, 'v' + next++)
  return { registers, constants, omit, groups }
}
