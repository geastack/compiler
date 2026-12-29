import type { BindingPlacement } from '../../projection/bindings.js'
import type { IrBody, IrOperand, IrOperation } from '../../ir/model.js'
import { luaOperatorReferences } from '../../ir/lua-operator-references.js'
import { numeric } from './operators.js'
import type { ClassLayout } from '../../projection/classes.js'
import { luaArityMatches, luaOperators, luaTableOperators } from '../../semantics/model/lua-operators.js'
import type { IrValueId, DeclarationId } from '../../identity/ids.js'

export function operatorExtensions(
  bodies: readonly IrBody[],
  classes: ReadonlyMap<DeclarationId, ClassLayout>,
  placements: ReadonlyMap<DeclarationId, BindingPlacement>,
  refuse: (s: string) => never
) {
  let multiple = false
  const namespaces = new Set<IrValueId>()
  const reads = new Set<IrValueId>(),
    methods = new Map<DeclarationId, Set<string>>()
  for (const body of bodies)
    for (const block of body.blocks.values())
      for (const op of block.operations) {
        if (op.kind === 'construct' && op.luaTableNew) {
          if (!luaOperatorReferences(body).has(op.callee.value)) refuse('table constructor used as a value')
          reads.add(op.callee.value)
        }
        if (
          op.kind === 'get-iterator' &&
          (op.luaIteration === 'Pairs' || op.luaIteration === 'PairsKey') &&
          op.receiver.representation.kind === 'class-ref'
        ) {
          const id = op.receiver.representation.declaration
          let layout = classes.get(id)
          while (layout && !layout.methods.some((m) => m.key === '__pairs')) layout = layout.base ? classes.get(layout.base) : undefined
          if (!layout) refuse('a Pairs class requires __pairs')
          const active = methods.get(id) ?? new Set<string>()
          active.add('__pairs')
          methods.set(id, active)
        }
        if (op.kind === 'get-iterator' && op.luaIteration === 'MultiIterable') multiple = true
        if (op.kind === 'call' && (op.luaMultiResult || op.luaOperator?.name === 'MultiFunction')) multiple = true
        if (op.kind !== 'call' || !op.luaOperator) continue
        const { name, method } = op.luaOperator
        if (
          !luaArityMatches(name, op.arguments.length + (method ? 1 : 0)) ||
          op.target ||
          !!op.argumentsAreSpread !== !!op.luaOperator.spread ||
          (method && !op.thisArgument)
        )
          refuse('invalid operator frame')
        if (!luaOperatorReferences(body).has(op.callee.value)) refuse('operator used as value')
        reads.add(op.callee.value)
        if (!method && op.thisArgument) namespaces.add(op.thisArgument.value)
        if (name === 'MultiFunction' || name === 'RangeFunction' || name in luaTableOperators) continue
        const receiver = (name === 'GreaterThan' ? op.arguments.at(-1) : method ? op.thisArgument : op.arguments[0])?.representation
        if (receiver?.kind === 'class-ref') {
          const active = methods.get(receiver.declaration) ?? new Set<string>()
          active.add(luaOperators[name as keyof typeof luaOperators][1])
          methods.set(receiver.declaration, active)
        }
      }
  function methodsFor(layout: ClassLayout) {
    const active = new Set<string>()
    for (let current: ClassLayout | undefined = layout; current; current = current.base ? classes.get(current.base) : undefined) {
      for (const name of methods.get(current.declaration) ?? []) active.add(name)
    }
    return active
  }
  function emit(op: IrOperation, value: (o: IrOperand) => string, put: (e: string) => void, lines: string[]) {
    if ((op.kind === 'get' || op.kind === 'binding-read' || op.kind === 'unresolvable-reference') && op.result && reads.has(op.result.id))
      return true
    if (op.kind === 'construct' && op.luaTableNew) {
      put('{}')
      return true
    }
    if (op.kind === 'binding-read' && namespaces.has(op.result.id) && placements.get(op.declaration)?.storage.kind === 'external') {
      // A declared namespace contributes no runtime value. The receiver
      // check preceding this static extension access needs only presence.
      put('{}')
      return true
    }
    if (op.kind !== 'call' || !op.luaOperator) return false
    const { name, method } = op.luaOperator
    const operands = method ? [op.thisArgument!, ...op.arguments] : op.arguments
    // geatsc spells every JS number as a Lua double. Native Lua concat
    // would append .0 to integral values; recover the integer subtype
    // only for primitive concatenation, never before a user metamethod.
    const concat = name === 'Concat' && operands.every((x) => numeric(x.representation) || x.representation.kind === 'string')
    const args = operands.map((x) =>
      concat && numeric(x.representation) ? '(math.tointeger(' + value(x) + ') or ' + value(x) + ')' : value(x)
    )
    if (name === 'MultiFunction') {
      if (!op.result) return refuse('multiple return without a result slot')
      if (op.luaOperator.spread) {
        if (args.length !== 1 || operands[0]?.representation.kind !== 'array-object')
          return refuse('expected one Lua multiple return spread')
        put('packMultiple(table.unpack(' + args[0] + ',0,' + args[0] + '.length-1))')
      } else put('packMultiple(' + args.join(',') + ')')
      return true
    }
    if (name === 'RangeFunction') {
      // Lazy and inclusive. Argument temporaries have already been evaluated
      // left-to-right, including a nonconstant or negative step.
      put(
        '(function(i,limit,step) step=step or 1.0; if step==0 then error("range step is zero",0) end; return {next=function() local n=i; if not ((step>0 and n<=limit) or (step<0 and n>=limit)) then return {done=true} end; i=n+step; return {done=false,value=n} end} end)(' +
          args.join(',') +
          ')'
      )
      return true
    }
    if (name in luaTableOperators) {
      const [table, key, item] = args
      const slot = table + '[' + key + ']'
      if (name === 'TableSet' || name === 'TableAddKey' || name === 'TableDelete') {
        lines.push(slot + '=' + (name === 'TableSet' ? item : name === 'TableDelete' ? 'nil' : 'true'))
        if (op.result) put(name === 'TableDelete' ? 'true' : 'nil')
      } else {
        const expr = name === 'TableGet' ? slot : name === 'TableHas' ? '(' + slot + '~=nil)' : '(next(' + table + ')==nil)'
        if (op.result) put(expr)
        else lines.push('do local ignored=' + expr + ' end')
      }
      return true
    }
    const token = luaOperators[name as keyof typeof luaOperators][0]
    const expr = '(' + (args.length === 1 ? token + args[0] : args.join(' ' + token + ' ')) + ')'
    if (op.result) put(expr)
    else lines.push('do local ignored=' + expr + ' end')
    return true
  }
  return { emit, methodsFor, multiple }
}

// A protected region and each SSA assignment have one result slot. Retain
// the exact count (including nil slots) until the function returns to Lua.
// The tag is private and does not add a property to users' arrays.
export const multiplePrelude = `local multiple=setmetatable({},{__mode="k"})
local function packMultiple(...)
  local n=select("#",...)
  local a=array.new({length=n})
  for i=1,n do array.write(a,i-1,(select(i,...))) end
  multiple[a]=true
  return a
end
local function returnMultiple(a)
  if type(a)=="table" and multiple[a] then return table.unpack(a,0,a.length-1) end
  return a
end`
