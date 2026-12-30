import { localDefinitionsOf } from '../../ir/body-operation-index.js'
import { operandsOfIrOperation } from '../../ir/queries.js'
import { allOperationsOf } from '../../ir/model.js'
import type { IrValueId, SemanticResultId } from '../../identity/ids.js'
import type { IrOperation, IrOperand, IrBody } from '../../ir/model.js'
import { isArrayPatternCapable, representationKey, type Representation } from '../../representation/model.js'
import { directLuaConversion } from './conversions.js'
import { functionArguments } from './functions.js'
import { numeric, primitive, presentReceiver } from './operators.js'
import { objectRepresentation } from './objects.js'
import { recordRepresentation } from './records.js'

const arrayElement = (r: Representation): boolean =>
  primitive(r) ||
  r.kind === 'undefined' ||
  r.kind === 'null' ||
  (r.kind === 'optional' && arrayElement(r.payload)) ||
  (r.kind === 'dynamic' && r.reason === 'declared-any-never-narrowed') ||
  recordRepresentation(r) ||
  objectRepresentation(r) ||
  r.kind === 'class-ref' ||
  r.kind === 'function-value-dispatch' ||
  r.kind === 'symbol' ||
  (r.kind === 'array-object' && arrayRepresentation(r)) ||
  (r.kind === 'promise' && (r.value.kind === 'void' || arrayElement(r.value))) ||
  (r.kind === 'tagged-union' && r.arms.every((arm) => arrayElement(arm.value)))

const templateKey = 'array-object(string,shared-refcount,{raw:array-object(string,shared-refcount)})'
const templateArray = (r: Representation) => r.kind === 'array-object' && r.extension !== null && representationKey(r) === templateKey

// An absent pop/at result is nil. Explicit null uses the shared null identity.
export function arrayRepresentation(r: Representation): boolean {
  if (r.kind === 'iterator') return r.completion.kind === 'undefined' && r.resume.kind === 'undefined' && arrayElement(r.element)
  if (r.kind === 'optional') return r.absence === 'undefined' && arrayElement(r.payload)
  if (templateArray(r)) return true
  return (
    r.kind === 'array-object' &&
    !r.recursive &&
    (r.extension === null ||
      r.extension.every((field) => field.required && (primitive(field.value) || field.value.kind === 'function-value-dispatch'))) &&
    arrayElement(r.element)
  )
}

export const arrayHelpers = [
  'allocation:array-literal:array-object',
  'destructuring:rest-element:array-object',
  'destructuring:rest-element:empty-tuple',
  'destructuring:array-pattern:dynamic',
  'destructuring:array-pattern-close:dynamic',
  'destructuring:array-pattern-close:iterator',
  'destructuring:rest-element:dynamic',
  'allocation:template-object:' + templateKey
]
export const arrayProperties = ['get', 'set', 'delete'].flatMap((op) => ['array-object:' + op + ':true', 'array-object:' + op + ':false'])

// JavaScript indices start at zero. Length is independent of the last present
// entry, so neither Lua's # operator nor ipairs can describe this storage.
// Push receives geatsc's packed rest argument. The same range append primitive
// implements array spread, including the offset on destructured rest values.
const core = (tstlTables: boolean) => `array = {}
-- Typed tuple projections read "0" while array frames read 0. Keep one
-- slot for the pair produced by entries() or a tuple-valued Promise.all().
local function arrayKey(k)
  if type(k) == "string" and k:match("^%d+$") and (k=="0" or k:sub(1,1)~="0") then return tonumber(k) end
  return k
end
local arrayTag = {
  __index=function(a,k) return rawget(a,arrayKey(k)) end,
  __newindex=function(a,k,v) rawset(a,arrayKey(k),v) end
}
function array.new(a)
  return setmetatable(a or {length=0.0}, arrayTag)
end
function array.isArray(a)
  return getmetatable(a) == arrayTag
end
-- Lua nil removes a slot. Keep presence only for explicitly undefined
-- values; arrays with no such entries need no extra storage.
array.undefined = setmetatable({},{__mode="k"})
function array.present(a,k)
  return a[k] ~= nil or (array.undefined[a] and array.undefined[a][k] == true) or false
end
function array.write(a,k,v,present)
  local indices=array.undefined[a]
  if v==nil and present~=false then
    if not indices then indices={}; array.undefined[a]=indices end
    indices[k]=true
  elseif indices then indices[k]=nil end
  a[k]=v
end
local function copySlot(a,k,b,i)
  array.write(a,k,b[i],array.present(b,i))
end
array.hole={}
function array.literal(a)
  array.new(a)
  for i=0,a.length-1 do
    if a[i]==array.hole then a[i]=nil
    elseif a[i]==nil then array.write(a,i,nil) end
  end
  return a
end
function array.construct(...)
  local n = select("#",...)
  local first = ...
  if n == 1 and type(first) == "number" then
    if first < 0 or first > 4294967295.0 or first % 1 ~= 0 then error("Invalid array length") end
    return array.new({length=first+0.0})
  end
  local a = array.new({length=n+0.0})
  for i=1,n do array.write(a,i-1,(select(i,...))) end
  return a
end
function array.set(a,k,v)
  array.write(a,k,v)
  if type(k) == "number" and k >= a.length and k < 4294967295.0 and k % 1 == 0 then a.length = k + 1.0 end
  return a
end
function array.resize(a,n)
  if n < 0 or n > 4294967295.0 or n % 1 ~= 0 then error("invalid array length: "..numberText(n),0) end
  -- Iterate only present indices. Shrinking a sparse array can drop billions
  -- of absent slots, and negative / fractional keys remain own properties.
  if n < a.length then
    local indices=array.undefined[a]
    if indices then
      for k in next,indices do
        if type(k) == "number" and k >= n and k < a.length and k % 1 == 0 then indices[k]=nil end
      end
    end
    for k in next,a do
      if type(k) == "number" and k >= n and k < a.length and k % 1 == 0 then a[k] = nil end
    end
  end
  a.length = ${tstlTables ? 'math.min(n,a.length)' : 'n'} + 0.0
  return a
end
function array.append(a,b,from,dense)
  local n = a.length
  for i = from,b.length-1 do array.write(a,n,b[i],dense or array.present(b,i)); n = n+1.0 end
  if n > 4294967295.0 then error("Invalid array length") end
  a.length = n
  return a
end
local function arrayInteger(k)
  if k == nil or k == null or k ~= k then return 0 end
  if k < 0 then return math.ceil(k) end
  return math.floor(k)
end
local function arrayOffset(a,k)
  k = arrayInteger(k)
  if k < 0 then return k+a.length end
  return k
end
local function arrayBound(a,k,d)
  if k == nil then return d end
  return math.min(a.length,math.max(0,arrayOffset(a,k)))
end
local function arrayTruthy(v)
  return v ~= nil and v ~= null and v ~= false and v ~= 0 and v ~= "" and v == v
end`

const shareable = {
  map: {
    params: 'a,fn,self',
    dependencies: 'array,arrayCallback',
    sequence: `
  if array==nil then
    local out={}
    for i=1,#a do out[i]=fn(self,a[i],i-1,a) end
    return out
  end`,
    body: `
  local out = array.new({length=a.length})
  for i = 0.0,a.length-1 do
    if array.present(a,i) then array.write(out,i,(arrayCallback(fn,self,a[i],i,a))) end
  end
  return out
end`
  },
  indexOf: {
    params: 'a,v,start',
    dependencies: 'array,arrayOffset',
    sequence: `
  if array==nil then
    local n=#a
    local first=start or 0
    if first~=first then first=0 end
    first=first<0 and math.ceil(first) or math.floor(first)
    if first<0 then first=math.max(0,n+first) end
    for i=first+1,n do if a[i]==v then return i-1 end end
    return -1
  end`,
    body: `
  for i = math.max(0,arrayOffset(a,start)),a.length-1 do
    if array.present(a,i) and a[i] == v then return i+0.0 end
  end
  return -1.0
end`
  }
}
function inlineMethod(name: keyof typeof shareable) {
  const { params, body } = shareable[name]
  return 'function array.' + name + '(' + params + ')' + body
}

const methods: Record<string, string> = {
  push: `function array.push(a,b)
  return array.append(a,b,0).length
end`,
  pop: `function array.pop(a)
  if a.length == 0 then return nil end
  local i = a.length-1.0
  local v = a[i]
  array.write(a,i,nil,false)
  a.length=i
  return v
end`,
  at: `function array.at(a,k)
  local i = arrayOffset(a,k)
  if i >= 0 and i < a.length then return a[i] end
  return nil
end`,
  map: inlineMethod('map'),
  filter: `function array.filter(a,fn,self)
  local out = array.new()
  for i = 0.0,a.length-1 do
    local v = a[i]
    if array.present(a,i) and arrayTruthy(arrayCallback(fn,self,v,i,a)) then array.set(out,out.length,v) end
  end
  return out
end`,
  forEach: `function array.forEach(a,fn,self)
  for i = 0.0,a.length-1 do
    if array.present(a,i) then arrayCallback(fn,self,a[i],i,a) end
  end
end`,
  some: `function array.some(a,fn,self)
  for i = 0.0,a.length-1 do
    if array.present(a,i) and arrayTruthy(arrayCallback(fn,self,a[i],i,a)) then return true end
  end
  return false
end`,
  every: `function array.every(a,fn,self)
  for i = 0.0,a.length-1 do
    if array.present(a,i) and not arrayTruthy(arrayCallback(fn,self,a[i],i,a)) then return false end
  end
  return true
end`,
  indexOf: inlineMethod('indexOf'),
  includes: `function array.includes(a,v,start)
  for i = math.max(0,arrayOffset(a,start)),a.length-1 do
    if a[i] == v or (a[i] ~= a[i] and v ~= v) then return true end
  end
  return false
end`,
  lastIndexOf: `function array.lastIndexOf(a,v,start)
  local i = start == nil and a.length-1 or math.min(a.length-1,arrayOffset(a,start))
  for j = i,0,-1 do
    if array.present(a,j) and a[j] == v then return j+0.0 end
  end
  return -1.0
end`,
  find: `function array.find(a,fn,self)
  for i = 0.0,a.length-1 do
    local v = a[i]
    if arrayTruthy(arrayCallback(fn,self,v,i,a)) then return v end
  end
  return nil
end`,
  findIndex: `function array.findIndex(a,fn,self)
  for i = 0.0,a.length-1 do
    if arrayTruthy(arrayCallback(fn,self,a[i],i,a)) then return i end
  end
  return -1.0
end`,
  reduce: `function array.reduce(a,fn,...)
  local has = select("#",...) ~= 0
  local acc = ...
  for i = 0.0,a.length-1 do
    local v = a[i]
    if array.present(a,i) then
      if has then acc = arrayCallback(fn,nil,acc,v,i,a) else acc,has = v,true end
    end
  end
  if not has then error("Reduce of empty array with no initial value") end
  return acc
end`,
  reduceRight: `function array.reduceRight(a,fn,...)
  local has = select("#",...) ~= 0
  local acc = ...
  for i = a.length-1.0,0,-1 do
    local v = a[i]
    if array.present(a,i) then
      if has then acc = arrayCallback(fn,nil,acc,v,i,a) else acc,has = v,true end
    end
  end
  if not has then error("Reduce of empty array with no initial value") end
  return acc
end`,
  shift: `function array.shift(a)
  if a.length == 0 then return nil end
  local first = a[0]
  for i = 1,a.length-1 do copySlot(a,i-1,a,i) end
  a.length = a.length-1.0
  array.write(a,a.length,nil,false)
  return first
end`,
  unshift: `function array.unshift(a,b)
  local n = b.length
  if a.length+n > 4294967295.0 then error("Invalid array length") end
  for i = a.length-1,0,-1 do copySlot(a,i+n,a,i) end
  for i = 0,n-1 do array.write(a,i,b[i]) end
  a.length = a.length+n
  return a.length
end`,
  slice: `function array.slice(a,start,stop)
  local i = arrayBound(a,start,0)
  local n = math.max(0,arrayBound(a,stop,a.length)-i)
  local out = array.new({length=n+0.0})
  for j = 0,n-1 do copySlot(out,j,a,i+j) end
  return out
end`,
  splice: `function array.splice(a,start,...)
  local count,items = ...
  local i = arrayBound(a,start,0)
  local n = a.length
  local removed = select("#",...) == 0 and n-i or math.min(n-i,math.max(0,arrayInteger(count)))
  local added = items and items.length or 0
  local delta = added-removed
  if n+delta > 4294967295.0 then error("Invalid array length") end
  local out = array.new({length=removed+0.0})
  for j = 0,removed-1 do copySlot(out,j,a,i+j) end
  if delta < 0 then
    for j = i+removed,n-1 do copySlot(a,j+delta,a,j) end
    for j = n+delta,n-1 do array.write(a,j,nil,false) end
  elseif delta > 0 then
    for j = n-1,i+removed,-1 do copySlot(a,j+delta,a,j) end
  end
  for j = 0,added-1 do array.write(a,i+j,items[j]) end
  a.length = n+delta
  return out
end`,
  reverse: `function array.reverse(a)
  for i = 0,math.floor(a.length/2)-1 do
    local j = a.length-1-i
    local v,present=a[i],array.present(a,i)
    copySlot(a,i,a,j)
    array.write(a,j,v,present)
  end
  return a
end`,
  fill: `function array.fill(a,v,start,stop)
  for i = arrayBound(a,start,0),arrayBound(a,stop,a.length)-1 do array.write(a,i,v) end
  return a
end`,
  concat: `function array.concat(a,items)
  local out = array.append(array.new(),a,0)
  for i = 0,items.length-1 do
    local item = items[i]
    if array.isArray(item) then array.append(out,item,0) else array.set(out,out.length,item) end
  end
  return out
end`,
  flat: `function array.flat(a,depth)
  local out = array.new()
  local function visit(input,level)
    for i = 0,input.length-1 do
      local v = input[i]
      if level > 0 and array.isArray(v) then visit(v,level-1)
      elseif array.present(input,i) then array.set(out,out.length,v) end
    end
  end
  visit(a,depth == nil and 1 or arrayInteger(depth))
  return out
end`,
  flatMap: `function array.flatMap(a,fn,self)
  local out = array.new()
  for i = 0.0,a.length-1 do
    if array.present(a,i) then
      local mapped = arrayCallback(fn,self,a[i],i,a)
      if array.isArray(mapped) then
        for j = 0,mapped.length-1 do
          if array.present(mapped,j) then array.set(out,out.length,mapped[j]) end
        end
      else array.set(out,out.length,mapped) end
    end
  end
  return out
end`,
  join: `local function elementText(v)
  if v == nil or v == null then return "" end
  if type(v) == "number" then return numberText(v) end
  if array.isArray(v) then return array.join(v) end
  if type(v) == "table" then return "[object Object]" end
  return tostring(v)
end
function array.join(a,separator)
  local parts = {}
  for i = 0,a.length-1 do parts[i+1] = elementText(a[i]) end
  return table.concat(parts,separator or ",")
end`,
  toString: `function array.toString(a)
  return array.join(a)
end`,
  // Sort a snapshot with a stable merge, writing back only after comparisons.
  // A missing slot sorts after every present value, without invoking the callback.
  sort: `function array.sort(a,fn)
  local n = a.length
  local values,work = {},{}
  local count,missing = 0,0
  for i=0,n-1 do
    if nil~=a[i] then count = count+1; values[count] = a[i] elseif array.present(a,i) then missing=missing+1 end
  end
  local function before(a,b)
    if fn then return arrayCallback(fn,nil,a,b) < 0 end
    return str.compare(elementText(a),elementText(b)) < 0
  end
  local span = 1
  while span < count do
    for start=1,count,2*span do
      local mid = math.min(start+span,count+1)
      local stop = math.min(mid+span,count+1)
      local l,r = start,mid
      for j=start,stop-1 do
        if r < stop and (l >= mid or before(values[r],values[l])) then
          work[j],r = values[r],r+1
        else
          work[j],l = values[l],l+1
        end
      end
    end
    values,work = work,values
    span = span*2
  end
  for i=1,count do array.set(a,i-1,values[i]) end
  for i=count,n-1 do array.write(a,i,nil,i<count+missing) end
  return a
end`,
  copyWithin: `function array.copyWithin(a,target,start,stop)
  local to = arrayBound(a,target,0)
  local from = arrayBound(a,start,0)
  local n = math.min(arrayBound(a,stop,a.length)-from,a.length-to)
  if from < to and to < from+n then
    for i = n-1,0,-1 do copySlot(a,to+i,a,from+i) end
  else
    for i = 0,n-1 do copySlot(a,to+i,a,from+i) end
  end
  return a
end`,
  toReversed: `function array.toReversed(a)
  return array.reverse(array.append(array.new(),a,0,true))
end`,
  toSorted: `function array.toSorted(a,fn)
  return array.sort(array.append(array.new(),a,0,true),fn)
end`,
  toSpliced: `function array.toSpliced(a,...)
  local copy = array.append(array.new(),a,0,true)
  array.splice(copy,...)
  return copy
end`,
  with: `function array.with(a,index,v)
  local i = arrayOffset(a,index)
  if i < 0 or i >= a.length then error(jsError.RangeError("Invalid index"),0) end
  local copy = array.append(array.new(),a,0,true)
  array.write(copy,i,v)
  return copy
end`,
  keys: `function array.keys(a)
  return array.iterator(a,1)
end`,
  values: `function array.values(a)
  return array.iterator(a,2)
end`,
  entries: `function array.entries(a)
  return array.iterator(a,3)
end`
}

const iterator = `function array.iterator(a,kind)
  local i = 0.0
  local function nextValue()
    if not a or i >= a.length then a = nil; return nil end
    local k = i
    i = i+1.0
    if kind == 1 then return k,k end
    if kind == nil or kind == 2 then return k,a[k] end
    return k,array.literal({length=2.0,[0]=k,[1]=a[k]})
  end
  return {next=function()
    local key,value = nextValue()
    return {done=key==nil,value=value}
  end}
end`

const statics: Record<string, string> = {
  isArray: '',
  of: `function array.of(items)
  return items or array.new()
end`,
  from: `function array.appendIterable(out,input,fn,self)
  local function insert(v)
    local i = out.length
    if fn then v = arrayCallback(fn,self,v,i) end
    array.set(out,i,v)
  end
  if type(input) == "string" then
    for _,code in utf8.codes(input) do insert(utf8.char(code)) end
  elseif type(input.next) == "function" then
    while true do
      local item = input:next()
      if item.done then break end
      insert(item.value)
    end
  else
    local n = arrayInteger(input.length)
    for i=0,n-1 do
      if array.isArray(input) then insert(input[i]) else insert(input[tostring(i)]) end
    end
  end
  return out
end
function array.from(input,fn,self)
  return array.appendIterable(array.new(),input,fn,self)
end`
}

const arrayConstructor = (r: Representation) => r.kind === 'native-handle' && r.protocol === 'ArrayConstructor' && r.version === 1

// Only publish code reachable through a typed property read. Lua limits the
// size of both the loaded chunk and each function on small devices.
export function arrayPreludeFor(
  bodies: readonly IrBody[],
  trackReceivers: boolean,
  tstlTables: boolean,
  hasHostArrays = false,
  shared?: Map<string, string>
) {
  let templates = false
  const members = new Set<string>()
  const constructors = new Set<string>()
  for (const body of bodies) {
    const keys = new Map<IrValueId, string>()
    for (const { operations } of body.blocks.values())
      for (const op of operations) if (op.kind === 'constant' && op.literal === 'string') keys.set(op.result.id, op.text)
    for (const { operations } of body.blocks.values())
      for (const op of operations) {
        if (op.kind === 'allocate-template-object') templates = true
        if (op.kind === 'get-iterator') members.add('values')
        if (
          op.kind === 'allocate-array-object' &&
          op.elements.some(
            (item) => item.kind === 'gather' || (item.kind === 'spread' && item.value.representation.kind !== 'array-object')
          )
        )
          constructors.add('from')
        if (op.kind !== 'get') continue
        const k = keys.get(op.key.value)
        if (!k) continue
        if (op.receiver.representation.kind === 'array-object') members.add(k)
        if (arrayConstructor(op.receiver.representation)) constructors.add(k)
      }
  }
  if (members.has('toSorted')) members.add('sort')
  if (members.has('toReversed')) members.add('reverse')
  if (members.has('toSpliced')) members.add('splice')
  if (members.has('sort') || members.has('toString')) members.add('join')
  // Invoke only actual callback parameters through the receiver registry.
  // A callable passed as data (e.g. includes(fn)) must retain its identity.
  const result = [
    core(tstlTables),
    trackReceivers ? 'local arrayCallback=invokeWithReceiver' : 'local function arrayCallback(fn,_,...) return fn(...) end'
  ]
  if (hasHostArrays)
    result.push(`
-- One view per foreign table preserves aliases. Element traffic goes
-- through its actual numeric slots and host methods see the table itself.
local arrayViews=setmetatable({},{__mode="kv"})
array.host=setmetatable({},{__mode="k"})
local function hostKey(k)
  k=arrayKey(k)
  if type(k)=="number" and k>=0 and k%1==0 then return k+1 end
  return k
end
local hostTag={
  __index=function(a,k)
    local t=array.host[a]
    if k=="length" then return #t+0.0 end
    return t[hostKey(k)]
  end,
  __newindex=function(a,k,v)
    local t=array.host[a]
    if k=="length" then
      for i=#t,v+1,-1 do t[i]=nil end
    else t[hostKey(k)]=v end
  end
}
function array.fromHost(t)
  if not t then return t end
  if arrayViews[t] then return arrayViews[t] end
  local a=setmetatable({},hostTag)
  array.host[a]=t
  arrayViews[t]=a
  return a
end
function array.isArray(a)
  local tag=getmetatable(a)
  return tag==arrayTag or tag==hostTag
end`)
  if (tstlTables)
    result.push(`function array.sequence(a)
    while a.length>0 do
      local i=a.length-1.0
      if a[i]~=nil and a[i]~=null then break end
      array.write(a,i,nil,false)
      a.length=i
    end
    return a
  end`)
  if (tstlTables && constructors.has('isArray'))
    result.push(`function array.isSequence(a)
    if array.isArray(a) then return a.length==0 or a[0]~=nil end
    return type(a)=="table" and (a[1]~=nil or next(a)==nil)
  end`)
  if (templates) result.push('local templateCache = {}')
  if (constructors.has('from') || members.has('entries') || members.has('values') || members.has('keys')) result.push(iterator)
  // TSTL pushes a sequence, using the Lua length of the argument table.
  // Keep the explicit JS length in the default ABI, including trailing undefined.
  for (const [name, source] of Object.entries(methods))
    if (members.has(name)) {
      // Share the actual method body, keeping the module's private array
      // tag, presence bits, numeric conversions and callback ABI as inputs.
      if (shared && (name === 'map' || name === 'indexOf')) {
        const symbol = '__TS__Array' + name[0]!.toUpperCase() + name.slice(1)
        const { params: parameters, dependencies, sequence, body } = shareable[name]
        const helper = 'local function ' + symbol + '(' + parameters + ',' + dependencies + ')' + sequence + body
        shared.set(symbol, helper)
        result.push(
          'do local method=require("lualib_bundle").' +
            symbol +
            '\nfunction array.' +
            name +
            '(' +
            parameters +
            ') return method(' +
            parameters +
            ',' +
            dependencies +
            ') end end'
        )
        continue
      }
      if (tstlTables && name === 'join') {
        result.push(`local function elementText(v)
          if type(v)=="number" then return numberText(v) end
          return tostring(v)
        end
        function array.join(a,separator)
          local parts={}
          for i=0,a.length-1 do parts[i+1]=elementText(a[i]) end
          return table.concat(parts,separator or ",")
        end`)
        continue
      }
      if (tstlTables && name === 'fill') {
        result.push(`function array.fill(a,v,start,stop)
          local last=stop==nil and a.length or arrayOffset(a,stop)
          if last>4294967295.0 then error("Invalid array length") end
          for i=arrayBound(a,start,0),last-1 do array.set(a,i,v) end
          return a
        end`)
        continue
      }
      result.push(
        name === 'push' && tstlTables
          ? `function array.push(a,b)
      local items={}
      for i=0,b.length-1 do items[i+1]=b[i] end
      for i=1,#items do array.set(a,a.length,items[i]) end
      return a.length
    end`
          : source
      )
    }
  for (const [name, source] of Object.entries(statics)) if (constructors.has(name) && source) result.push(source)
  return { lines: result, needsRangeError: members.has('with') }
}

// Indexed functions and array prototype methods can have identical ABIs.
// Distinguish them by the property read that supplied the callee.
export function arrayElementReads(body: IrBody, keys: ReadonlyMap<IrValueId, string>) {
  const reads = new Map<IrValueId, 'element' | 'method'>()
  for (const block of body.blocks.values())
    for (const op of block.operations) {
      if (
        op.kind !== 'get' ||
        op.receiver.representation.kind !== 'array-object' ||
        op.result.representation.kind !== 'function-value-dispatch'
      )
        continue
      const name = keys.get(op.key.value)
      if (name && op.receiver.representation.extension?.some((field) => field.key === name)) reads.set(op.result.id, 'method')
      else if (!name || !Object.hasOwn(methods, name)) reads.set(op.result.id, 'element')
    }
  return reads
}

export function emitArray(
  op: IrOperation,
  value: (operand: IrOperand) => string,
  key: (operand: IrOperand) => string | undefined,
  put: (expr: string) => void,
  lines: string[],
  refuse: (s: string) => never,
  quote: (s: string) => string,
  arrayElements: ReadonlyMap<IrValueId, 'element' | 'method'>,
  tstlTables: boolean,
  arrayLiteral?: (lineage: SemanticResultId) => boolean
): boolean {
  if (op.kind === 'allocate-template-object') {
    if (!templateArray(op.result.representation) || op.raw.length !== op.cooked.length) return refuse('invalid template array')
    // A site retains both identities. Invalid escapes occupy a cooked slot
    // whose value is undefined, with the original segment preserved in raw.
    const site = 'templateCache[' + quote(op.lineage) + ']'
    const slot = (text: string, i: number) => '[' + i + ']=' + text
    const raw = op.raw.map((text, i) => slot(quote(text), i))
    const cooked = op.cooked.map((part, i) => slot(part.kind === 'undefined' ? 'nil' : quote(part.text), i))
    const start = 'array.new({length=' + op.raw.length + '.0,'
    lines.push(site + ' = ' + site + ' or ' + start + 'raw=' + start + raw.join(',') + '}),' + cooked.join(',') + '})')
    put(site)
    return true
  }
  if (op.kind === 'binding-read' && arrayConstructor(op.result.representation)) {
    put('array')
    return true
  }
  if (op.kind === 'get' && arrayConstructor(op.receiver.representation)) {
    const name = key(op.key)
    if (!name || !Object.hasOwn(statics, name) || op.result.representation.kind !== 'function-value-dispatch')
      return refuse('unsupported Array member')
    put('array.' + (tstlTables && name === 'isArray' ? 'isSequence' : name))
    return true
  }
  if ((op.kind === 'construct' || op.kind === 'call') && arrayConstructor(op.callee.representation)) {
    if (op.kind === 'construct' && op.newTarget.value !== op.callee.value) return refuse('distinct Array newTarget')
    const call = 'array.construct(' + op.arguments.map(value).join(',') + ')'
    if (op.result) put(call)
    else lines.push(call)
    return true
  }
  if (op.kind === 'call' && op.thisArgument && arrayConstructor(op.thisArgument.representation)) {
    if (op.receiver || op.target || op.callee.representation.kind !== 'function-value-dispatch')
      return refuse('unsupported Array invocation')
    const args = op.arguments.map(value)
    if (op.arguments[0]?.representation.kind === 'keyed-collection' && !op.intrinsicCarrierPredicate)
      args[0] = 'collection.iterator(' + args[0] + ')'
    const call = value(op.callee) + '(' + args.join(',') + ')'
    if (op.result) put(call)
    else lines.push(call)
    return true
  }
  if (op.kind === 'allocate-array-object') {
    const rep = op.result.representation
    const gather = op.elements.length === 1 ? op.elements[0] : undefined
    if (
      gather?.kind === 'gather' &&
      gather.iterator.representation.kind === 'dynamic' &&
      gather.iterator.representation.reason === 'declared-any-never-narrowed'
    ) {
      const element = rep.kind === 'array-object' && arrayRepresentation(rep) ? rep.element : rep
      if (element.kind !== 'dynamic' || element.reason !== 'declared-any-never-narrowed') return refuse('typed iterator gather')
      put('array.from(' + value(gather.iterator) + ')')
      return true
    }
    if (rep.kind !== 'array-object' || !arrayRepresentation(rep)) return refuse('unsupported array element')
    const carrier = representationKey(rep.element)
    let result = ''
    let slots: string[] = []
    // Lua numbers list fields from one. Spell just the JS zero slot
    // explicitly, and leave register headroom on very large constructors.
    const addSlot = (expression: string) => {
      const index = slots.length
      slots.push(index > 0 && index <= 32 ? expression : '[' + index + ']=' + expression)
    }
    const flush = () => {
      if (!slots.length && result) return
      const part = 'array.literal({length=' + slots.length + '.0,' + slots.join(',') + '})'
      result = result ? 'array.append(' + result + ',' + part + ',0)' : part
      slots = []
    }
    for (const item of op.elements) {
      if (item.kind === 'hole') addSlot('array.hole')
      else if (item.kind === 'element' && directLuaConversion(item.value.representation, rep.element)) {
        addSlot(value(item.value))
      } else if (
        item.kind === 'spread' &&
        item.value.representation.kind === 'array-object' &&
        ((!item.element && representationKey(item.value.representation.element) === carrier) ||
          (item.element &&
            (item.element.kind === 'dynamic' || item.element.kind === 'optional' || item.element.kind === 'tagged-union') &&
            representationKey(item.element) === carrier &&
            directLuaConversion(item.value.representation.element, item.element)))
      ) {
        flush()
        result = 'array.append(' + result + ',' + value(item.value) + ',' + item.from + ',true)'
      } else if (
        item.kind === 'spread' &&
        item.from === 0 &&
        (!item.element || (item.value.representation.kind === 'string' && representationKey(item.element) === carrier))
      ) {
        const source = item.value.representation
        const element =
          source.kind === 'iterator'
            ? source.element
            : source.kind === 'string'
              ? source
              : source.kind === 'keyed-collection' && source.family === 'set'
                ? source.key
                : null
        if (!element || !directLuaConversion(element, rep.element)) return refuse('unsupported iterable element conversion')
        const input = source.kind === 'keyed-collection' ? 'collection.iterator(' + value(item.value) + ')' : value(item.value)
        flush()
        result = 'array.appendIterable(' + result + ',' + input + ')'
      } else return refuse('iterator or unsupported element conversion')
    }
    flush()
    // Trim only a completed source literal. Spread fragments and packed
    // arguments must retain their exact positional arity.
    put(arrayLiteral?.(op.lineage) ? 'array.sequence(' + result + ')' : result)
    return true
  }
  if (op.kind === 'compute' && op.form === 'equality' && ['===', '!==', '==', '!='].includes(op.operator)) {
    const [a, b] = op.operands
    if (a?.representation.kind !== 'array-object' || b?.representation.kind !== 'array-object') return false
    put((op.operator[0] === '!' ? 'not ' : '') + 'rawequal(' + value(a) + ',' + value(b) + ')')
    return true
  }
  if (op.kind === 'compute' && op.form === 'require-object-coercible' && op.operands[0]?.representation.kind === 'array-object') {
    put(value(op.operands[0]))
    return true
  }
  if (op.kind === 'call' && op.thisArgument && presentReceiver(op.thisArgument.representation, (r) => r.kind === 'array-object')) {
    // flat's explicit TypeScript this parameter gives the typed ABI a
    // receiver as well as a logical this argument. Both name one SSA slot.
    if (
      (op.receiver && op.receiver.value !== op.thisArgument.value) ||
      op.target ||
      op.callee.representation.kind !== 'function-value-dispatch'
    )
      return refuse('unsupported array call')
    let args: string[]
    if (arrayElements.get(op.callee.value) === 'method') {
      const receiver = value(op.thisArgument)
      args = ['(array.host and array.host[' + receiver + '] or ' + receiver + ')', ...functionArguments(op, value, refuse)]
    } else if (arrayElements.has(op.callee.value)) {
      args = functionArguments(op, value, refuse)
      if (op.callee.representation.abi.receiver) {
        if (!op.receiver) return refuse('missing array element receiver')
        args.unshift(value(op.receiver))
      }
    } else {
      args = [op.thisArgument, ...op.arguments].map(value)
    }
    const call = value(op.callee) + '(' + args.join(',') + ')'
    if (op.result) put(call)
    else lines.push(call)
    return true
  }
  // Tuple literals have positional record carriers but use the same tagged
  // Lua table as arrays. Read their actual arity, including omitted tails.
  if (op.kind === 'get' && op.receiver.representation.kind !== 'array-object' && isArrayPatternCapable(op.receiver.representation)) {
    const name = key(op.key)
    if (name === 'length' && numeric(op.result.representation)) {
      put(value(op.receiver) + '.length')
      return true
    }
    // Another position may contain the void result of an effectful call.
    // Only the requested slot's representation is relevant to this read.
    if (op.receiver.representation.kind === 'record' && name !== undefined && /^(0|[1-9][0-9]*)$/.test(name)) {
      const field = op.receiver.representation.fields[Number(name)]
      if (field?.required && representationKey(field.value) === representationKey(op.result.representation)) {
        put(value(op.receiver) + '[' + quote(name) + ']')
        return true
      }
    }
    if (op.receiver.representation.kind === 'tagged-union' && name !== undefined && /^(0|[1-9][0-9]*)$/.test(name)) {
      put(value(op.receiver) + '[' + quote(name) + ']')
      return true
    }
  }
  if ((op.kind !== 'get' && op.kind !== 'set') || op.receiver.representation.kind !== 'array-object') return false
  const name = key(op.key)
  const receiver = value(op.receiver)
  if (op.kind === 'get' && name === 'length') put(receiver + '.length')
  else if (
    op.kind === 'get' &&
    name &&
    op.receiver.representation.extension?.some(
      (field) => field.required && field.key === name && representationKey(field.value) === representationKey(op.result.representation)
    )
  )
    put(receiver + '[' + quote(name) + ']')
  else if (op.kind === 'get' && name === 'raw' && templateArray(op.receiver.representation)) put(receiver + '.raw')
  else if (op.kind === 'set' && templateArray(op.receiver.representation)) return refuse('assignment to template array')
  else if (op.kind === 'set' && name === 'length') {
    const size = op.value.representation
    if (size.kind === 'optional' && numeric(size.payload))
      lines.push('if type(' + value(op.value) + ')~="number" then error("Invalid array length") end')
    else if (!numeric(size)) return refuse('array length requires a number')
    const resize = 'array.resize(' + receiver + ',' + value(op.value) + ')'
    if (op.result) put(resize)
    else lines.push(resize)
  } else if (op.kind === 'get' && name && Object.hasOwn(methods, name) && op.result.representation.kind === 'function-value-dispatch')
    put('array.' + (tstlTables && name === 'isArray' ? 'isSequence' : name))
  else {
    let index: string
    if (numeric(op.key.representation)) {
      const k = value(op.key)
      index = '(' + k + ' == ' + k + ' and ' + k + ' or "NaN")'
    } else if (name !== undefined && String(Number(name)) === name && Number.isFinite(Number(name)))
      index = name + (/[.e]/.test(name) ? '' : '.0')
    else return refuse('unsupported array key ' + name)
    if (op.kind === 'get') put(receiver + '[' + index + ']')
    else {
      if (!directLuaConversion(op.value.representation, op.receiver.representation.element)) return refuse('array element write')
      const set = 'array.set(' + receiver + ',' + index + ',' + value(op.value) + ')'
      if (op.result) put(set)
      else lines.push(set)
    }
  }
  return true
}

// A rest pack exists only to transport arguments to the native push call.
// In a write-only array module no typed consumer observes those elements:
// the host sees the original Lua values, including values supplied by any[].
// Refuse the optimization if any array element can be read through a typed
// operation, or if the pack has another use. Never install any -> T globally.
export function writeOnlyPushPacks(bodies: readonly IrBody[]): ReadonlyMap<IrOperation, IrOperand> {
  const packs = new Map<IrOperation, IrOperand>()
  const blocked = new Map<IrOperation, IrOperand>()
  // A conversion out of a primitive array itself counts as a use. A
  // separate empty/dynamic pack can never provide a typed read of it.
  function typedArray(r: Representation): boolean {
    if (r.kind === 'optional') return typedArray(r.payload)
    if (r.kind === 'tagged-union') return r.arms.some((a) => typedArray(a.value))
    return r.kind === 'array-object' && primitive(r.element)
  }
  const compares = new Set(['indexOf', 'includes', 'lastIndexOf'])
  for (const body of bodies) {
    const defs = localDefinitionsOf(body)
    const uses = new Map<IrValueId, number>()
    const ops = [...body.blocks.values()].flatMap(allOperationsOf)
    for (const op of ops) for (const arg of operandsOfIrOperation(op)) uses.set(arg.value, (uses.get(arg.value) ?? 0) + 1)
    for (const op of ops) {
      if (!operandsOfIrOperation(op).some((v) => typedArray(v.representation))) continue
      if (op.kind === 'binding-write' || op.kind === 'return' || op.kind === 'define-own-property' || op.kind === 'test') continue
      if (
        op.kind === 'convert' &&
        op.source.representation.kind === 'optional' &&
        representationKey(op.source.representation.payload) === representationKey(op.result.representation)
      )
        continue
      if (op.kind === 'get' && typedArray(op.receiver.representation)) {
        const prop = defs.get(op.key.value)
        if (
          prop?.kind === 'constant' &&
          prop.literal === 'string' &&
          (prop.text === 'length' || prop.text === 'push' || compares.has(prop.text))
        )
          continue
      }
      // A membership query compares raw values. No unchecked value
      // reaches an element-typed use or a typed callback.
      if (op.kind === 'call' && op.thisArgument && typedArray(op.thisArgument.representation)) {
        const get = defs.get(op.callee.value)
        const name = get?.kind === 'get' && defs.get(get.key.value)
        if (name && name.kind === 'constant' && name.literal === 'string' && compares.has(name.text)) continue
      }
      if (op.kind !== 'call' || op.thisArgument?.representation.kind !== 'array-object' || op.arguments.length !== 1) return blocked
      const method = defs.get(op.callee.value)
      if (method?.kind !== 'get' || method.receiver.value !== op.thisArgument.value) return blocked
      const key = defs.get(method.key.value)
      if (key?.kind !== 'constant' || key.literal !== 'string' || key.text !== 'push') return blocked
      const pack = defs.get(op.arguments[0]!.value)
      if (
        pack?.kind !== 'allocate-array-object' ||
        pack.elements.length !== 1 ||
        uses.get(pack.result.id) !== 1 ||
        op.lineage !== pack.lineage
      )
        continue
      const spread = pack.elements[0]!
      const recipe = pack.conversionRecipes?.[0]
      if (
        spread.kind === 'spread' &&
        spread.from === 0 &&
        spread.value.representation.kind === 'array-object' &&
        spread.value.representation.element.kind === 'dynamic' &&
        spread.value.representation.element.reason === 'declared-any-never-narrowed' &&
        pack.conversionRecipes?.length === 1 &&
        recipe?.role === 'array-element' &&
        recipe.source.kind === 'dynamic' &&
        recipe.source.reason === 'declared-any-never-narrowed' &&
        primitive(recipe.target) &&
        representationKey(recipe.target) === representationKey(op.thisArgument.representation.element)
      )
        packs.set(pack, spread.value)
    }
  }
  return packs
}
