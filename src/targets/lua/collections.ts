import type { IrBody, IrOperand, IrOperation } from '../../ir/model.js'
import type { BindingStorage } from '../../projection/bindings.js'
import type { Representation } from '../../representation/model.js'
import { primitive } from './operators.js'

const constructors = new Map([
  ['MapConstructor', 'map'],
  ['SetConstructor', 'set'],
  ['WeakMapConstructor', 'weak-map'],
  ['WeakSetConstructor', 'weak-set']
])
export const collectionProtocols = [...constructors.keys()].map((name) => name + '@1')
export const collectionProperties = ['keyed-collection:get:false']
export const collectionHelpers = [
  ...[...constructors.keys()].flatMap((k) =>
    ['scalar', 'class-ref', 'record', 'dynamic', 'keyed-collection', 'array-object', 'string'].map(
      (source) => 'computation:instanceof:' + source + ':native-handle(' + k + ')'
    )
  ),
  'protocol:iterator:get-iterator:keyed-collection',
  'protocol:iterator:get-iterator:iterator',
  'protocol:iterator:next:iterator'
]

function canStore(r: Representation): boolean {
  switch (r.kind) {
    case 'dynamic':
      return r.reason === 'declared-any-never-narrowed'
    case 'symbol':
      return true
    case 'record':
      return !r.accessors.length && r.fields.every((f) => canStore(f.value))
    case 'native-record-ref':
    case 'class-ref':
    case 'function-value-dispatch':
    case 'undefined':
    case 'null':
      return true
    case 'optional':
      return canStore(r.payload)
    case 'array-object':
      return !r.recursive && canStore(r.element)
    case 'tagged-union':
      return r.arms.every((a) => canStore(a.value))
    case 'keyed-collection':
      return collectionRepresentation(r)
    default:
      return primitive(r)
  }
}

export function collectionRepresentation(r: Representation): boolean {
  if (r.kind === 'native-handle') return r.version === 1 && constructors.has(r.protocol)
  if (r.kind !== 'keyed-collection' || r.recursive) return false
  if (r.family === 'map' || r.family === 'weak-map') return canStore(r.key) && !!r.value && canStore(r.value)
  return (r.family === 'set' || r.family === 'weak-set') && canStore(r.key) && r.value === null
}

const setOps = new Set(['union', 'intersection', 'difference', 'symmetricDifference', 'isSubsetOf', 'isSupersetOf', 'isDisjointFrom'])
function method(family: string, name: string) {
  if (name === 'has' || name === 'delete') return true
  if (name === 'get' || name === 'set') return family === 'map' || family === 'weak-map'
  if (name === 'add') return family === 'set' || family === 'weak-set'
  if (family === 'set' && setOps.has(name)) return true
  return (family === 'map' || family === 'set') && ['clear', 'forEach', 'keys', 'values', 'entries', 'size'].includes(name)
}

// Lua accepts neither nil nor NaN as a table key. One private sentinel for
// each preserves SameValueZero without affecting the keys passed to callbacks.
// The final empty node stays in the chain when a collection is cleared so a
// live iterator observes subsequent appends even if its next key was deleted.
const core = `local collection = {}
local collectionTag = {__index=collection}
local nanKey, absentKey = {},{}
local function keyOf(k)
  if k==nil then return absentKey end
  if k~=k then return nanKey end
  return k
end
function collection.has(c,k)
  return c.index[keyOf(k)]~=nil
end
function collection.get(c,k)
  local node=c.index[keyOf(k)]
  if node then return node.value end
end
function collection.set(c,k,v)
  local key=keyOf(k)
  if c.weak then
    if (type(k)~="table" and type(k)~="function") or k==null then error("TypeError: invalid weak key") end
    local mt=getmetatable(k)
    if mt and mt.__name=="symbol" and k.key~=nil then error("TypeError: invalid weak key") end
    c.index[key]={value=v}
    return c
  end
  local node=c.index[key]
  if not node then
    node=c.tail
    if k==0 then k=0.0 end
    node.key=k
    node.after={before=node}
    c.tail=node.after
    c.index[key]=node
    c.size=c.size+1.0
  end
  node.value=v
  return c
end
function collection.add(c,k)
  if k==0 then k=0.0 end
  return collection.set(c,k,k)
end
function collection.delete(c,k)
  local key=keyOf(k)
  local node=c.index[key]
  if not node then return false end
  c.index[key]=nil
  if not c.weak then
    node.after.before=node.before
    node.before.after=node.after
    node.before,node.value,node.key,node.deleted=nil,nil,nil,true
    c.size=c.size-1.0
  end
  return true
end
function collection.clear(c)
  while c.size>0 do collection.delete(c,c.head.after.key) end
end
function collection.forEach(c,fn)
  local node=c.head.after
  while node.after do
    if not node.deleted then fn(node.value,node.key,c) end
    node=node.after
  end
end
function collection.iterator(c,kind)
  local node=c.head.after
  kind=kind or (c.map and 3 or 2)
  local function read()
    while node and node.deleted do node=node.after end
    if not node or not node.after then node=nil;return nil end
    local current=node
    node=current.after
    if kind==1 then return true,current.key end
    if kind==2 then return true,current.value end
    return true,array.new({[0]=current.key,[1]=current.value,length=2.0})
  end
  return {read=read,next=function()
    local more,value=read()
    return {done=more==nil,value=value}
  end}
end
function collection.entries(c) return collection.iterator(c,3) end
function collection.keys(c) return collection.iterator(c,1) end
function collection.values(c) return collection.iterator(c,2) end
local function newCollection(map,weak,source)
  local c=setmetatable({map=map,weak=weak,index={}},collectionTag)
  if weak then
    setmetatable(c.index,{__mode="k"})
  else
    c.size,c.head=0.0,{}
    c.tail={before=c.head}
    c.head.after=c.tail
  end
  local function insert(v)
    if map then
      if type(v)~="table" or v==null then error("TypeError: invalid map entry") end
      collection.set(c,v[0],v[1])
    else collection.add(c,v) end
  end
  if source~=nil and source~=null then
    if getmetatable(source)==collectionTag then
      if source.weak then error("TypeError: weak collections are not iterable") end
      if source.map and map then
        collection.forEach(source,function(v,k) collection.set(c,k,v) end)
      else source=collection.iterator(source) end
    end
    if type(source)=="string" then
      for _,code in utf8.codes(source) do insert(utf8.char(code)) end
    elseif source.next then
      while true do
        local step=source:next()
        if step.done then break end
        insert(step.value)
      end
    elseif getmetatable(source)~=collectionTag then
      for i=0,source.length-1 do insert(source[i]) end
    end
  end
  return c
end
function collection.Map(s) return newCollection(true,false,s) end
function collection.Set(s) return newCollection(false,false,s) end
function collection.WeakMap(s) return newCollection(true,true,s) end
function collection.WeakSet(s) return newCollection(false,true,s) end`

// Select lazily so mutations in the callback affect the next step.
const groupBy = `function collection.groupBy(source,selector)
  local out=collection.Map()
  for i,v in iterableItems(source) do
    local k=selector(v,i)
    local group=collection.get(out,k)
    if not group then
      group=array.new()
      collection.set(out,k,group)
    end
    group[group.length]=v
    group.length=group.length+1.0
  end
  return out
end`

// Iteration order for intersection follows the smaller operand. The Set
// methods also admit a Map as a ReadonlySetLike, using its keys.
const algebra = `local function checkOperand(c)
  if getmetatable(c)~=collectionTag or c.weak then error("TypeError: expected a Set or Map operand") end
end
local function visitKeys(c,fn)
  local node=c.head.after
  while node.after do
    if not node.deleted and fn(node.key) then return true end
    node=node.after
  end
  return false
end
function collection.union(a,b)
  checkOperand(b)
  local out=collection.Set(a)
  visitKeys(b,function(k) collection.add(out,k) end)
  return out
end
function collection.intersection(a,b)
  checkOperand(b)
  if a.size>b.size then a,b=b,a end
  local out=collection.Set()
  visitKeys(a,function(k) if collection.has(b,k) then collection.add(out,k) end end)
  return out
end
function collection.difference(a,b)
  checkOperand(b)
  local out=collection.Set()
  visitKeys(a,function(k) if not collection.has(b,k) then collection.add(out,k) end end)
  return out
end
function collection.symmetricDifference(a,b)
  checkOperand(b)
  local out=collection.difference(a,b)
  visitKeys(b,function(k) if not collection.has(a,k) then collection.add(out,k) end end)
  return out
end
function collection.isSubsetOf(a,b)
  checkOperand(b)
  return a.size<=b.size and not visitKeys(a,function(k) return not collection.has(b,k) end)
end
function collection.isSupersetOf(a,b)
  checkOperand(b)
  return collection.isSubsetOf(b,a)
end
function collection.isDisjointFrom(a,b)
  checkOperand(b)
  if a.size>b.size then a,b=b,a end
  return not visitKeys(a,function(k) return collection.has(b,k) end)
end`

export function collectionPreludeFor(bodies: readonly IrBody[]): string[] {
  let used = false,
    operations = false,
    grouping = false
  for (const body of bodies) {
    if (![...body.values.values()].some(collectionRepresentation)) continue
    used = true
    for (const block of body.blocks.values())
      for (const op of block.operations) {
        if (op.kind === 'constant' && op.literal === 'string' && setOps.has(op.text)) operations = true
        if (op.kind === 'constant' && op.literal === 'string' && op.text === 'groupBy') grouping = true
      }
  }
  return used ? [core, ...(operations ? [algebra] : []), ...(grouping ? [groupBy] : [])] : []
}

export function emitCollection(
  op: IrOperation,
  value: (o: IrOperand) => string,
  key: (o: IrOperand) => string | undefined,
  put: (expr: string) => void,
  lines: string[],
  refuse: (detail: string) => never,
  storage: BindingStorage | undefined
): boolean {
  if (op.kind === 'compute' && op.form === 'instanceof') {
    const [instance, ctor] = op.operands
    if (!instance || ctor?.representation.kind !== 'native-handle' || !collectionRepresentation(ctor.representation)) return false
    const family = constructors.get(ctor.representation.protocol)!
    const v = value(instance)
    put(
      '(getmetatable(' +
        v +
        ')==collectionTag and ' +
        v +
        '.map==' +
        family.endsWith('map') +
        ' and ' +
        v +
        '.weak==' +
        family.startsWith('weak-') +
        ')'
    )
    return true
  }
  if (
    op.kind === 'get' &&
    op.receiver.representation.kind === 'native-handle' &&
    op.receiver.representation.protocol === 'MapConstructor'
  ) {
    if (key(op.key) !== 'groupBy') return refuse('unknown static Map member')
    put('collection.groupBy')
    return true
  }
  if (
    op.kind === 'call' &&
    op.thisArgument?.representation.kind === 'native-handle' &&
    op.thisArgument.representation.protocol === 'MapConstructor'
  ) {
    const callback = op.arguments[1]?.representation
    if (op.receiver || op.target || op.arguments.length !== 2 || callback?.kind !== 'function-value-dispatch' || callback.abi.receiver)
      return refuse('Map.groupBy callback frame')
    const call = value(op.callee) + '(' + op.arguments.map(value).join(',') + ')'
    if (op.result) put(call)
    else lines.push(call)
    return true
  }
  if (
    op.kind === 'binding-read' &&
    op.result.representation.kind === 'native-handle' &&
    collectionRepresentation(op.result.representation) &&
    storage?.kind === 'host-class' &&
    storage.linkageName + 'Constructor' === op.result.representation.protocol
  ) {
    put('collection.' + storage.linkageName)
    return true
  }
  if (op.kind === 'construct' && op.callee.representation.kind === 'native-handle' && collectionRepresentation(op.callee.representation)) {
    if (op.newTarget.value !== op.callee.value || op.arguments.length > 1) return refuse('collection constructor frame')
    if (
      op.result &&
      (op.result.representation.kind !== 'keyed-collection' ||
        op.result.representation.family !== constructors.get(op.callee.representation.protocol))
    )
      return refuse('collection constructor family')
    const arg = op.arguments[0]?.representation
    if (arg && !['null', 'undefined', 'array-object', 'keyed-collection', 'iterator', 'string'].includes(arg.kind))
      return refuse('collection constructor source ' + arg.kind)
    const call = value(op.callee) + '(' + op.arguments.map(value).join(',') + ')'
    if (op.result) put(call)
    else lines.push(call)
    return true
  }
  if (op.kind === 'compute' && op.form === 'require-object-coercible' && op.operands[0]?.representation.kind === 'keyed-collection') {
    put(value(op.operands[0]))
    return true
  }
  if (op.kind === 'get-iterator' && op.receiver.representation.kind === 'keyed-collection') {
    if (op.protocol !== 'iterator' || op.method || op.receiver.representation.family.startsWith('weak-'))
      return refuse('collection iterator')
    put('collection.iterator(' + value(op.receiver) + ')')
    return true
  }
  if (op.kind === 'get' && op.receiver.representation.kind === 'keyed-collection') {
    const name = key(op.key)
    const family = op.receiver.representation.family
    const dynamic = op.result.representation.kind === 'dynamic' && op.result.representation.reason === 'declared-any-never-narrowed'
    if (name && dynamic && family.startsWith('weak-') && !method(family, name) && method(family === 'weak-map' ? 'map' : 'set', name)) {
      // Weak containers have no public size or iteration protocol. Do not
      // expose the runtime implementation's private fields through any.
      put('nil')
      return true
    }
    if (!name || !method(family, name)) return refuse('collection member ' + name)
    const member = (name === 'size' ? value(op.receiver) : 'collection') + '.' + name
    put(dynamic && name !== 'size' ? 'withReceiver(' + member + ')' : member)
    return true
  }
  if (op.kind === 'call' && op.thisArgument?.representation.kind === 'keyed-collection') {
    if (op.receiver || op.target || op.callee.representation.kind !== 'function-value-dispatch') return refuse('collection method frame')
    if (op.arguments.some((a) => a.representation.kind === 'function-value-dispatch' && a.representation.abi.receiver !== null))
      return refuse('collection callback requiring this')
    const call = value(op.callee) + '(' + [op.thisArgument, ...op.arguments].map(value).join(',') + ')'
    if (op.result) put(call)
    else lines.push(call)
    return true
  }
  return false
}
