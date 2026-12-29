import type { DeclarationId, IrValueId } from '../../identity/ids.js'
import type { IrBody, IrOperation } from '../../ir/model.js'
import { representationKey } from '../../representation/model.js'

// A raw rest tuple can travel through one spread without becoming a JS
// array when nothing observes the array, its cell or the argument pack.
// Keep captures, writes, conversions and protected completions on the
// ordinary path, where they see the actual array and its presence bits.
export function forwardedMultiple(body: IrBody, captured: readonly DeclarationId[] | undefined, once: (id: IrValueId) => boolean) {
  const rest = body.abi?.restFrom
  if (rest == null || body.blocks.size !== 1 || body.async || body.generator) return
  const { operations: ops, terminator: term } = body.blocks.get(body.entry)!
  if (term.kind !== 'return' || !term.value || term.conversionRecipes?.length) return
  const parameter = ops.find((op) => op.kind === 'parameter' && op.ordinal === rest)
  if (parameter?.kind !== 'parameter' || parameter.result.representation.kind !== 'array-object') return
  const write = ops.find((op) => op.kind === 'binding-write' && op.value.value === parameter.result.id)
  if (write?.kind !== 'binding-write' || captured?.includes(write.declaration)) return
  const read = ops.find((op) => op.kind === 'binding-read' && op.declaration === write.declaration)
  if (read?.kind !== 'binding-read' || read.reactive || !once(parameter.result.id) || !once(read.result.id)) return
  if (ops.some((op) => 'declaration' in op && op.declaration === write.declaration && op !== write && op !== read)) return
  const skip = new Set<IrOperation>([parameter, write, read])
  const call = ops.find((op) => op.kind === 'call' && (op.luaOperator?.name === 'MultiFunction' || op.luaMultiResult))
  if (
    call?.kind !== 'call' ||
    !call.result ||
    call.arguments.length !== 1 ||
    call.conversionRecipes?.length ||
    call.receiver ||
    call.thisArgument
  )
    return
  const argument = call.arguments[0]!
  if (
    argument.representation.kind !== 'array-object' ||
    representationKey(parameter.result.representation) !== representationKey(argument.representation)
  )
    return
  if (call.luaOperator?.name === 'MultiFunction') {
    if (!call.luaOperator.spread || argument.value !== read.result.id || ops.at(-1) !== call || term.value.value !== call.result.id) return
    skip.add(call)
    if ([...skip].some((op) => op.conversionRecipes?.length)) return
    return { skip, argument, tail: true as const }
  }
  // A single, constant numeric projection needs only one result. Preserve
  // the normal invocation and collapse select's suffix with scalar assignment.
  if (
    call.target?.kind !== 'direct' ||
    call.forwardedBuiltin ||
    call.luaOperator ||
    !call.luaMultiResult ||
    ops.at(-3) !== call ||
    call.callee.representation.kind !== 'function-value-dispatch' ||
    call.callee.representation.abi.restFrom !== 0 ||
    !once(call.result.id)
  )
    return
  const pack = ops.find((op) => op.kind === 'allocate-array-object' && op.result.id === argument.value)
  const spread = pack?.kind === 'allocate-array-object' && pack.elements.length === 1 ? pack.elements[0] : undefined
  if (!pack || spread?.kind !== 'spread' || spread.from !== 0 || spread.value.value !== read.result.id || !once(argument.value)) return
  const get = ops.at(-1)
  const key = ops.at(-2)
  if (
    get?.kind !== 'get' ||
    get.reactive ||
    get.receiver.value !== call.result.id ||
    term.value.value !== get.result.id ||
    key?.kind !== 'constant' ||
    key.literal !== 'string' ||
    key.result.id !== get.key.value ||
    !once(key.result.id) ||
    !/^(0|[1-9]\d*)$/.test(key.text) ||
    Number(key.text) >= 0x7fffffff
  )
    return
  skip.add(pack)
  skip.add(key)
  skip.add(get)
  if ([...skip].some((op) => op.conversionRecipes?.length)) return
  return { skip, argument, tail: false as const, call, result: get.result.id, position: Number(key.text) + 1 }
}

// A defined parameter passes through unchanged. Its other arm produces
// undefined, which is exactly the value already in the parameter slot.
// Only bypass a closed, effect-free diamond with this single merge.
export function identityDefault(body: IrBody, once: (id: IrValueId) => boolean) {
  if (body.blocks.size !== 4) return
  const entry = body.blocks.get(body.entry)!
  const term = entry.terminator
  const test = entry.operations.at(-1)
  if (
    term.kind !== 'branch' ||
    test?.kind !== 'test' ||
    test.predicate !== 'is-defined' ||
    test.result.id !== term.condition.value ||
    test.conversionRecipes?.length ||
    !entry.operations.some((op) => op.kind === 'parameter' && op.result.id === test.value.value)
  )
    return
  const yes = body.blocks.get(term.whenTrue)!
  const no = body.blocks.get(term.whenFalse)!
  const absent = no.operations[0]
  if (
    yes.operations.length ||
    no.operations.length !== 1 ||
    absent?.kind !== 'constant' ||
    absent.literal !== 'undefined' ||
    absent.conversionRecipes?.length ||
    yes.terminator.kind !== 'jump' ||
    no.terminator.kind !== 'jump' ||
    yes.terminator.target !== no.terminator.target ||
    yes.terminator.conversionRecipes?.length ||
    no.terminator.conversionRecipes?.length
  )
    return
  const join = body.blocks.get(yes.terminator.target)!
  const phis = join.operations.filter((op) => op.kind === 'phi')
  const phi = phis[0]
  if (
    join.terminator.kind !== 'return' ||
    phis.length !== 1 ||
    !phi ||
    phi.incoming.length !== 2 ||
    !phi.incoming.some((a) => a.block === term.whenTrue && a.value.value === test.value.value) ||
    !phi.incoming.some((a) => a.block === term.whenFalse && a.value.value === absent.result.id) ||
    !once(test.result.id) ||
    !once(absent.result.id)
  )
    return
  return { test, term, join: yes.terminator.target }
}
