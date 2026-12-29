import { localDefinitionsOf } from '../../ir/body-operation-index.js'
import { operandsOfIrOperation } from '../../ir/queries.js'
import type { FunctionId } from '../../identity/ids.js'
import type { IrBody, IrOperation, IrOperand } from '../../ir/model.js'
import type { Representation } from '../../representation/model.js'
import { objectPrototypeMemberNames } from '../../representation/record-fields.js'
import { representationKey } from '../../representation/model.js'
import { recordRepresentation } from './records.js'
import { declaredReceiver, functionArguments } from './functions.js'
import { presentReceiver, primitive } from './operators.js'

const statics = new Set([
  'keys',
  'values',
  'entries',
  'assign',
  'fromEntries',
  'hasOwn',
  'is',
  'getOwnPropertyNames',
  'getOwnPropertyDescriptor',
  'getOwnPropertyDescriptors',
  'defineProperty',
  'defineProperties',
  'groupBy',
  'freeze',
  'seal',
  'preventExtensions',
  'isFrozen',
  'isSealed',
  'isExtensible'
])
export const objectPrototypeMethods = new Set(['toString', 'hasOwnProperty', 'propertyIsEnumerable', 'valueOf'])
export const objectInvocations = [...statics].map((name) => 'ObjectConstructor.' + name)
export const objectProtocols = ['ObjectConstructor@1']
export const objectHelpers = [
  'allocation:object-literal:dynamic',
  'protocol:spread:next:null',
  'protocol:spread:next:undefined',
  'protocol:spread:next:record',
  'protocol:spread:next:scalar',
  'protocol:spread:next:array-object',
  'allocation:object-literal:dictionary',
  'destructuring:rest-element:object-pattern:dynamic',
  'destructuring:rest-element:object-pattern:record-to-dynamic',
  'destructuring:rest-element:object-pattern:record',
  'destructuring:rest-element:object-pattern:dictionary',
  'destructuring:rest-element:object-pattern:native-record-ref',
  'protocol:enumerate:get-iterator:array-object',
  'protocol:iterator:get-method:record',
  'protocol:iterator:get-method:native-record-ref',
  'protocol:iterator:get-iterator:lua-SymbolIterator:record',
  'protocol:iterator:get-iterator:lua-SymbolIterator:native-record-ref',
  'protocol:enumerate:get-iterator:record',
  'protocol:enumerate:get-iterator:dictionary(string)',
  'protocol:enumerate:get-iterator:dictionary(number)',
  'protocol:enumerate:get-iterator:record-with-index',
  'protocol:enumerate:get-iterator:native-record-ref',
  'protocol:enumerate:next:iterator',
  'protocol:spread:next:dictionary(string->string)',
  'protocol:spread:next:record(copyable)',
  'protocol:spread:next:indexed-record<-copyable',
  'protocol:spread:next:field-record<-copyable',
  'protocol:spread:next:indexed-record(copyable)',
  'allocation:object-literal:record-with-index',
  'computation:in:static-string:record(object-prototype-member)',
  ...['static-number', 'static-string'].flatMap((key) =>
    ['own-field', 'optional-field', 'sidecar', 'unproven'].map((field) => 'computation:in:' + key + ':record(' + field + ')')
  ),
  'computation:in:string:dictionary(string)',
  'computation:in:static-string:dictionary(string)',
  'computation:in:number:dictionary(number)'
]
export const objectProperties = [
  'dynamic:define-own-property:false',
  'dynamic:get:false',
  'dynamic:get:true',
  'native-record-ref(dynamic-string):get:true',
  'native-record-ref(no-index-sidecar):get:true',
  'dynamic:delete:false',
  'dynamic:delete:true',
  'dynamic:set:false',
  'dynamic:set:true',
  ...['dictionary', 'record', 'record(optional-field)', 'native-record-ref', 'record-with-index', 'optional'].flatMap((kind) =>
    ['get', 'set', 'delete', 'define-own-property'].flatMap((op) => [kind + ':' + op + ':true', kind + ':' + op + ':false'])
  )
]

const declaredDynamic = (r: Representation) => r.kind === 'dynamic' && r.reason === 'declared-any-never-narrowed'
const constructor = (r: Representation) => r.kind === 'native-handle' && r.protocol === 'ObjectConstructor' && r.version === 1
// `Object.fromEntries` contextually types a literal pair's first slot as
// PropertyKey even when every concrete key is a string. Pass the original
// primitive through that slot. A Symbol allocation remains a separate demand.
const propertyKeyUnion = (r: Representation) =>
  r.kind === 'tagged-union' &&
  r.arms.length === 3 &&
  r.arms.some((a) => a.value.kind === 'symbol') &&
  r.arms.some((a) => a.value.kind === 'string') &&
  r.arms.some((a) => a.value.kind === 'scalar' && a.value.domain === 'number')

function stored(r: Representation): boolean {
  switch (r.kind) {
    // A genuinely untyped data slot, e.g. PromiseRejectedResult.reason, keeps
    // the supplied Lua value. A typed-to-dynamic conversion still requires
    // its own certified conversion recipe before reaching emitObject.
    case 'dynamic':
      // A Function field stores the closure itself. Invocation still needs
      // its own receiver/argument proof, just like a typed callback.
      return r.reason === 'declared-any-never-narrowed' || r.reason === 'untyped-callable'
    case 'optional':
      return stored(r.payload)
    case 'tagged-union':
      return propertyKeyUnion(r) || r.arms.every((a) => stored(a.value))
    case 'null':
    case 'undefined':
    case 'symbol':
    case 'promise':
    case 'keyed-collection':
    case 'function-value-dispatch':
    case 'constructor-family':
    case 'class-ref':
      return true
    case 'array-object':
      return !r.recursive && !r.extension && stored(r.element)
    default:
      return primitive(r) || objectRepresentation(r)
  }
}
export function objectRepresentation(r: Representation): boolean {
  if (constructor(r) || propertyKeyUnion(r)) return true
  if (r.kind === 'dictionary') return !r.recursive && r.key !== 'symbol' && stored(r.value)
  if (r.kind === 'native-record-ref') return r.native === null
  if (r.kind === 'record-with-index')
    return r.fields.every((f) => stored(f.value)) && r.indexes.every((i) => i.key !== 'symbol' && stored(i.value))
  return r.kind === 'record' && r.accessors.every((a) => stored(a.value)) && r.fields.every((f) => stored(f.value))
}
const objectCarrier = (r: Representation) => !constructor(r) && !propertyKeyUnion(r) && objectRepresentation(r)
const functionBuiltins = new Set(['name', 'length', 'apply', 'call', 'bind', 'toString'])
export function objectRuntimeNeeded(bodies: readonly IrBody[]): boolean {
  for (const body of bodies) {
    const definitions = localDefinitionsOf(body)
    // Static accesses on the private global realm are lowered by module.ts
    // before object dispatch. Only an escaping realm needs dictionary support.
    let realm = false
    for (const [id, r] of body.values) {
      if (constructor(r) || r.kind === 'record-with-index') return true
      if (r.kind === 'dictionary') {
        if (definitions.get(id)?.kind !== 'global-this') return true
        realm = true
      }
    }
    for (const block of body.blocks.values()) {
      if (realm && operandsOfIrOperation(block.terminator).some((v) => definitions.get(v.value)?.kind === 'global-this')) return true
      for (const op of block.operations) {
        if (realm) {
          const direct =
            (op.kind === 'get' || op.kind === 'set' || op.kind === 'has-property') &&
            definitions.get(op.receiver.value)?.kind === 'global-this'
              ? op.receiver
              : undefined
          if (operandsOfIrOperation(op).some((v) => v !== direct && definitions.get(v.value)?.kind === 'global-this')) return true
          if (direct) continue
        }
        if (
          (op.kind === 'get-iterator' && (op.protocol === 'enumerate' || op.method !== null)) ||
          (op.kind === 'allocate-ordinary-object' && declaredDynamic(op.result.representation)) ||
          (op.kind === 'has-property' && objectCarrier(op.receiver.representation) && op.key.representation.kind !== 'string') ||
          (op.kind === 'define-own-property' &&
            op.receiver.representation.kind === 'native-record-ref' &&
            op.receiver.representation.native === null) ||
          (op.kind === 'compute' && op.form === 'object-rest') ||
          op.kind === 'delete' ||
          op.kind === 'spread-copy' ||
          op.kind === 'own-property-keys'
        )
          return true
        if (
          op.kind === 'get' &&
          op.receiver.representation.kind === 'class-ref' &&
          op.result.representation.kind === 'function-value-dispatch'
        ) {
          const key = definitions.get(op.key.value)
          if (key?.kind === 'constant' && key.literal === 'string' && objectPrototypeMethods.has(key.text)) return true
        }
        if ((op.kind === 'get' || op.kind === 'set') && op.receiver.representation.kind === 'function-value-dispatch') {
          const key = definitions.get(op.key.value)
          if (op.kind === 'set' || key?.kind !== 'constant' || !functionBuiltins.has(key.text)) return true
        }
        if ((op.kind === 'get' || op.kind === 'set') && declaredDynamic(op.receiver.representation)) return true
        // A default can ask a closed record for an omitted property.
        // Its read uses the presence-aware object path before the fallback.
        if (
          op.kind === 'get' &&
          op.receiver.representation.kind === 'record' &&
          objectCarrier(op.receiver.representation) &&
          op.result.representation.kind === 'optional'
        )
          return true
        if (op.kind === 'get' && objectCarrier(op.receiver.representation) && op.result.representation.kind === 'function-value-dispatch')
          return true
        // The entire module must agree on plain table storage. A structural
        // view with a computed, missing or widened field needs normal lookup.
        if ((op.kind === 'get' || op.kind === 'set' || op.kind === 'define-own-property') && op.receiver.representation.kind === 'record') {
          const layout = op.receiver.representation
          const key = definitions.get(op.key.value)
          if (!recordRepresentation(layout) || key?.kind !== 'constant' || key.literal !== 'string') return true
          const f = layout.fields.find((field) => field.key === key.text)
          const actual = op.kind === 'get' ? op.result.representation : op.value.representation
          if (!f || representationKey(f.value) !== representationKey(actual)) return true
          if (op.kind === 'define-own-property' && (!op.attributes.writable || !op.attributes.configurable || !op.attributes.enumerable))
            return true
        }
        if (op.kind === 'allocate-record' && op.objectRest) return true
        if (
          op.kind === 'allocate-record' &&
          op.ordinaryObjectPrototype &&
          objectCarrier(op.result.representation) &&
          op.result.representation.kind === 'record' &&
          !recordRepresentation(op.result.representation)
        )
          return true
      }
    }
  }
  return false
}

// Table traversal has no specified order in Lua. Record each key when it is
// first defined, even when its value is undefined. Integer-index keys enumerate
// first in ascending order, remaining keys in creation order. Weak ownership
// avoids retaining records or polluting the user's own property namespace.
const objectCode = (tstlTables: boolean) => `local object = {}
local metadata = setmetatable({}, {__mode="k"})
local function propertyKey(k)
  if type(k)=="number" then return numberText(k) end
  if k==null then return "null" end
  if k==nil then return "undefined" end
  return tostring(k)
end
local function indexKey(s)
  local n=tonumber(s)
  if n and n>=0 and n%1==0 and n<4294967295.0 and numberText(n)==s then return n end
end
-- Class methods live in dispatch tables and accessors have no raw slot.
-- Record their descriptors separately so registering a method doesn't
-- snapshot class fields before the module evaluates static initializers.
local classDescriptors=setmetatable({},{__mode="k"})
function object.classMember(o,k,get,set)
  local members=classDescriptors[o]
  if not members then members={} classDescriptors[o]=members end
  if get or set then members[k]={accessor=true,get=get,set=set,enumerable=false,configurable=true}
  else members[k]={writable=true,enumerable=false,configurable=true} end
end
local function meta(o)
  local m=metadata[o]
  if not m then
    m={order={}, flags={}, extensible=true}
    metadata[o]=m
    -- Keep properties on the closure's weak-key metadata. A closure
    -- used through an object view keeps its original identity.
    if type(o)=="function" then
      m.properties={length=functionInfo.length(o),name=functionInfo.name(o)}
      m.order={"length","name"}
      for _,k in ipairs(m.order) do m.flags[k]={enumerable=false,writable=false,configurable=true} end
      return m
    end
    -- A table injected by a host does not carry creation order. Numeric keys
    -- still have a specified order, use a stable lexical order for host names.
    for k in pairs(o) do
      if type(k)=="string" and not (k=="length" and array.isArray(o)) then
        m.order[#m.order+1]=k
        m.flags[k]={enumerable=true,configurable=true,writable=true}
      end
    end
    if classDescriptors[o] then
      for k,d in pairs(classDescriptors[o]) do
        if not m.flags[k] then m.order[#m.order+1]=k end
        m.flags[k]=d
      end
    end
    table.sort(m.order)
  end
  return m
end
local function properties(o)
  if type(o)=="function" then return meta(o).properties end
  return o
end
local function actual(o,k)
  if array.isArray(o) then return indexKey(k) or k end
  return k
end
local function flags(o,k)
  if type(o)=="string" then
    if k=="length" then return {enumerable=false,writable=false,configurable=false} end
    local i=indexKey(k)
    if i and i<str.length(o) then return {enumerable=true,writable=false,configurable=false} end
    return nil
  end
  if (type(o)~="table" and type(o)~="function") or o==null then return nil end
  if array.isArray(o) and k=="length" then return {enumerable=false,writable=true,configurable=false} end
  local m=meta(o)
  if m.flags[k] then return m.flags[k] end
  if rawget(properties(o),actual(o,k))~=nil or (array.isArray(o) and array.present(o,actual(o,k))) then return {enumerable=true,writable=true,configurable=true} end
end
function object.instance(x)
  if type(x)=="function" then return true end
  if type(x)~="table" or x==null or (getmetatable(x) or {}).__name=="symbol" then return false end
  return not (metadata[x] and metadata[x].nullPrototype)
end
function object.is(a,b)
  if a==0 and b==0 then return 1.0/a==1.0/b end
  return rawequal(a,b) or (a~=a and b~=b)
end
function object.hasOwn(o,k)
  if o==nil or o==null then error("Cannot convert undefined or null to object") end
  return flags(o,propertyKey(k))~=nil
end
function object.hasOwnProperty(o,k) return object.hasOwn(o,k) end
function object.propertyIsEnumerable(o,k)
  local f=flags(o,propertyKey(k))
  return f~=nil and f.enumerable
end
function object.toString() return "[object Object]" end
function object.valueOf(o) return o end
-- Named record fields use their own string slot. Accessors, absent slots
-- and callable structural views still need the descriptor-aware lookup.
function object.field(o,k)
  if type(o)=="table" then
    local v=rawget(o,k)
    if v~=nil then return v end
  end
  return object.get(o,k)
end
function object.get(o,k)
  k=propertyKey(k)
  if type(o)=="string" then
    if k=="length" then return str.length(o) end
    local n=indexKey(k)
    if n then return str.index(o,n) end
    return nil
  end
  local d=flags(o,k)
  if d and d.accessor then
    if d.get then return invokeWithReceiver(d.get,o) end
    return nil
  end
  return properties(o)[actual(o,k)]
end
-- Explicit any/unknown values stay in their original Lua representation.
-- An absent property is undefined, but null and undefined cannot be read.
function object.liveData(o,k,expected)
  local v=object.get(o,k)
  if v~=nil and type(v)~=expected then error("Unexpected function property type") end
  return v
end
local stringToString=withReceiver(function(s)
  if type(s)~="string" then error("String.prototype.toString requires a string") end
  return s
end)
function object.dynamicGet(o,k)
  if type(o)=="string" and k=="toString" then return stringToString end
  if o==nil or o==null then error("Cannot read property of null or undefined") end
  if type(o)=="table" or type(o)=="function" or type(o)=="string" then return object.get(o,k) end
  if type(o)=="number" or type(o)=="boolean" then return ${tstlTables ? 'o[k]' : 'nil'} end
  error("Unsupported dynamic property receiver")
end
function object.maybe(o,k)
  if o==nil or o==null then return nil end
  return object.get(o,k)
end
function object.set(o,k,v)
  k=propertyKey(k)
  local m=meta(o)
  local d=flags(o,k)
  if not d then
    if not m.extensible then error("Object is not extensible") end
    if not (m.reserved and m.reserved[k]) then m.order[#m.order+1]=k end
    m.flags[k]={writable=true,configurable=true,enumerable=true}
  elseif d.accessor then
    if not d.set then error("No setter") end
    invokeWithReceiver(d.set,o,v)
    return o
  elseif not d.writable then error("Read only property") end
  properties(o)[actual(o,k)]=v
  return o
end
-- A private order table preserves undefined own fields and key order
-- without a descriptor call per entry. Flags must not alias across fields.
function object.data(o,order)
  local fields={}
  for _,k in ipairs(order) do fields[k]={writable=true,configurable=true,enumerable=true} end
  metadata[o]={order=order,flags=fields,extensible=true}
  return o
end
function object.literal(...)
  local o={}
  for i=1,select("#",...),2 do object.set(o,select(i,...),select(i+1,...)) end
  return o
end
-- The allocated record and its data-property definitions are separate IR
-- operations. Reserve their source positions without making absent keys own.
function object.accessors(o,order,...)
  local m=meta(o)
  m.order,m.reserved=order,{}
  for _,k in ipairs(order) do m.reserved[k]=true end
  for i=1,select("#",...),3 do
    local k,get,set=select(i,...)
    m.flags[k]={accessor=true,get=get,set=set,enumerable=true,configurable=true}
  end
  return o
end
function object.rest(source,...)
  local o={}
  for i=1,select("#",...),2 do
    local k,v=select(i,...)
    if object.propertyIsEnumerable(source,k) then object.set(o,k,v) end
  end
  return o
end
function object.copyRest(source,...)
  local skip,out={},{}
  for i=1,select("#",...) do skip[propertyKey(select(i,...))]=true end
  local keys=object.keys(source)
  for i=0,keys.length-1 do
    local k=keys[i]
    if not skip[k] and object.propertyIsEnumerable(source,k) then object.set(out,k,object.get(source,k)) end
  end
  return out
end
function object.remove(o,k,strict)
  if o==nil or o==null then error(jsError.TypeError("Cannot convert undefined or null to object"),0) end
  k=propertyKey(k)
  local d=flags(o,k)
  if not d then return true end
  if not d.configurable then
    if strict then error(jsError.TypeError("Cannot delete property"),0) end
    return false
  end
  local m=meta(o)
  if array.isArray(o) then array.write(o,actual(o,k),nil,false) else properties(o)[k]=nil end
  m.flags[k]=nil
  if m.reserved then m.reserved[k]=nil end
  for i,key in ipairs(m.order) do if key==k then table.remove(m.order,i);break end end
  return true
end
local function names(o,all)
  if o==null or o==nil then error("Cannot convert undefined or null to object") end
  local out=array.new()
  local function append(k)
    out[out.length]=k
    out.length=out.length+1.0
  end
  if type(o)=="string" then
    for i=0,str.length(o)-1 do append(numberText(i)) end
    if all then append("length") end
  elseif type(o)=="table" or type(o)=="function" then
    local m=meta(o)
    local numbers={}
    if array.isArray(o) then
      if array.undefined[o] then
        for i in pairs(array.undefined[o]) do if type(i)=="number" and i>=0 and i<o.length and i%1==0 then numbers[#numbers+1]=i end end
      end
      for i in pairs(o) do if type(i)=="number" and i>=0 and i<o.length and i%1==0 then numbers[#numbers+1]=i end end
    end
    for _,k in ipairs(m.order) do
      local n=indexKey(k)
      if n and not array.isArray(o) and m.flags[k] and (all or m.flags[k].enumerable) then numbers[#numbers+1]=n end
    end
    table.sort(numbers)
    for _,i in ipairs(numbers) do append(numberText(i)) end
    if all and array.isArray(o) then append("length") end
    for _,k in ipairs(m.order) do if not indexKey(k) and m.flags[k] and (all or m.flags[k].enumerable) then append(k) end end
  end
  return out
end
function object.keys(o) return names(o,false) end
-- Snapshot the enumerable key candidates, then check presence at each step.
-- Deleting a not-yet-visited key must remove it from this traversal.
function object.enumerate(o)
  local keys=names(o,false)
  local pos=0
  return {next=function()
    while pos<keys.length do
      local k=keys[pos]
      pos=pos+1
      if object.hasOwn(o,k) then return {done=false,value=k} end
    end
    return {done=true}
  end}
end
function object.getOwnPropertyNames(o) return names(o,true) end
function object.values(o)
  local out=names(o,false)
  for i=0,out.length-1 do out[i]=object.get(o,out[i]) end
  return out
end
function object.entries(o)
  local out=names(o,false)
  for i=0,out.length-1 do
    local k=out[i]
    out[i]=array.new({length=2.0,[0]=k,[1]=object.get(o,k)})
  end
  return out
end
function object.assign(o,...)
  if o==nil or o==null then error("Invalid assignment target") end
  for i=1,select("#",...) do
    local source=select(i,...)
    if source~=nil and source~=null then
      local keys=names(source,false)
      for j=0,keys.length-1 do local k=keys[j];object.set(o,k,object.get(source,k)) end
    end
  end
  return o
end
function object.fromEntries(entries)
  local out={}
  for _,pair in iterableItems(entries) do
    if type(pair)~="table" or pair==null then error("Expected a key/value pair") end
    object.set(out,object.get(pair,"0"),object.get(pair,"1"))
  end
  return out
end
function object.groupBy(items,fn)
  local out={}
  meta(out).nullPrototype=true
  for i,v in iterableItems(items) do
    local k=propertyKey(fn(v,i))
    if out[k]==nil then object.set(out,k,array.new()) end
    local group=out[k]
    group[group.length]=v
    group.length=group.length+1.0
  end
  return out
end`

const descriptorCode = `function object.getOwnPropertyDescriptor(o,key)
  local k=propertyKey(key)
  local d=flags(o,k)
  if not d then return nil end
  if d.accessor then return object.literal("get",d.get,"set",d.set,"enumerable",d.enumerable,"configurable",d.configurable) end
  return object.literal("value",object.get(o,k),"writable",d.writable,"enumerable",d.enumerable,"configurable",d.configurable)
end
function object.getOwnPropertyDescriptors(o)
  local out={}
  local keys=names(o,true)
  for i=0,keys.length-1 do
    local k=keys[i]
    object.set(out,k,object.getOwnPropertyDescriptor(o,k))
  end
  return out
end
-- IR data definitions already carry all three attributes. Their descriptor
-- is private, so it can become the stored flags without reflecting on a
-- temporary JS object or losing an explicitly undefined value.
local function defineProperty(o,key,desc,knownData)
  if (type(o)~="table" and type(o)~="function") or o==null then error("Invalid descriptor target") end
  local accessor=not knownData and (object.hasOwn(desc,"get") or object.hasOwn(desc,"set"))
  local data=knownData or object.hasOwn(desc,"value") or object.hasOwn(desc,"writable")
  if accessor and data then error("Invalid mixed descriptor") end
  if (desc.get~=nil and type(desc.get)~="function") or (desc.set~=nil and type(desc.set)~="function") then error("Expected accessor function") end
  local k=propertyKey(key)
  local m=meta(o)
  local d=flags(o,k)
  -- Existing array slots keep their values in the zero-based backing
  -- table. Configurability and enumerability live in the descriptor map.
  if array.isArray(o) and (not d or not indexKey(k) or accessor or data) then
    error(jsError.TypeError("Unsupported array descriptor"),0)
  end
  if not d then
    if not m.extensible then error("Object is not extensible") end
    if not (m.reserved and m.reserved[k]) then m.order[#m.order+1]=k end
    if knownData then
      properties(o)[k]=desc.value
      desc.value=nil
      m.flags[k]=desc
      return o
    end
    d={writable=false,enumerable=false,configurable=false}
  elseif not d.configurable then
    if desc.configurable or (desc.enumerable~=nil and desc.enumerable~=d.enumerable) or
      (accessor and not d.accessor) or (data and d.accessor) or
      (object.hasOwn(desc,"get") and d.get~=desc.get) or (object.hasOwn(desc,"set") and d.set~=desc.set) or
      (not d.writable and (desc.writable or ((knownData or object.hasOwn(desc,"value")) and not object.is(desc.value,properties(o)[k]))))
      then error("Cannot redefine property") end
  end
  if accessor then
    d.accessor,d.writable,properties(o)[k]=true,nil,nil
    if object.hasOwn(desc,"get") then d.get=desc.get end
    if object.hasOwn(desc,"set") then d.set=desc.set end
  elseif data and d.accessor then
    d.accessor,d.get,d.set,d.writable=nil,nil,nil,false
  end
  local fields={"writable","configurable","enumerable"}
  for _,field in ipairs(fields) do if desc[field]~=nil then d[field]=desc[field] end end
  m.flags[k]=d
  if knownData or object.hasOwn(desc,"value") then properties(o)[k]=desc.value end
  return o
end
function object.defineProperty(o,key,desc) return defineProperty(o,key,desc,false) end
function object.defineData(o,key,desc) return defineProperty(o,key,desc,true) end
function object.defineProperties(o,descs)
  local keys=names(descs,false)
  for i=0,keys.length-1 do local k=keys[i];object.defineProperty(o,k,descs[k]) end
  return o
end
function object.preventExtensions(o)
  if (type(o)=="table" or type(o)=="function") and o~=null then meta(o).extensible=false end
  return o
end
function object.isExtensible(o)
  return (type(o)=="table" or type(o)=="function") and o~=null and meta(o).extensible
end
local function integrity(o,frozen,modify)
  if (type(o)~="table" and type(o)~="function") or o==null then if modify then return o end;return true end
  if array.isArray(o) then error("Array integrity unsupported") end
  local m=meta(o)
  if modify then m.extensible=false elseif m.extensible then return false end
  for _,d in pairs(m.flags) do
    if modify then
      d.configurable=false
      if frozen then d.writable=false end
    elseif d.configurable or (frozen and d.writable) then return false end
  end
  if modify then return o end
  return true
end
function object.freeze(o) return integrity(o,true,true) end
function object.seal(o) return integrity(o,false,true) end
function object.isFrozen(o) return integrity(o,true,false) end
function object.isSealed(o) return integrity(o,false,false) end`

export function objectPreludeFor(bodies: readonly IrBody[], tstlTables: boolean, full: boolean): string[] {
  const prelude = full ? [objectCode(tstlTables), descriptorCode] : []
  // Required record fields need only a raw table lookup. Avoid pulling in
  // descriptors, arrays and iterators for a string membership test alone.
  if (bodies.some((body) => [...body.blocks.values()].some((block) => block.operations.some((op) => op.kind === 'has-property')))) {
    const own = full
      ? `k=propertyKey(k)
  if object.hasOwn(o,k) then return true end
  if meta(o).nullPrototype then return false end`
      : 'if type(o)=="function" then return k=="length" or k=="name" or prototypeKeys[k]~=nil end if rawget(o,k)~=nil then return true end'
    prelude.push(`local prototypeKeys={${[...objectPrototypeMemberNames].map((name) => '[' + JSON.stringify(name) + ']=true').join(',')}}
local function hasProperty(o,k)
  ${own}
  if prototypeKeys[k] then return true end
  -- Structural views can retain class methods. Check descriptors without calling getters.
  local mt=getmetatable(o)
  local info=mt and classInfo[mt.class]
  return info~=nil and (info.methods[k]~=nil or info.getters[k]~=nil or info.setters[k]~=nil)
end`)
  }
  return prelude
}

export function emitObject(
  op: IrOperation,
  value: (operand: IrOperand) => string,
  key: (operand: IrOperand) => string | undefined,
  put: (expr: string) => void,
  lines: string[],
  refuse: (s: string) => never,
  quote: (s: string) => string,
  enabled: boolean,
  accessor: (id: FunctionId) => string,
  body: IrBody
): boolean {
  if (op.kind === 'has-property' && objectCarrier(op.receiver.representation)) {
    put('hasProperty(' + value(op.receiver) + ',' + value(op.key) + ')')
    return true
  }
  // The actual [[Delete]] may be unreachable after folding a nullish
  // optional guard. Its boolean result needs no object runtime.
  if (
    op.kind === 'compute' &&
    op.form === 'unary' &&
    op.operator === 'delete' &&
    op.operands[0]?.representation.kind === 'scalar' &&
    op.operands[0].representation.domain === 'boolean'
  ) {
    put(value(op.operands[0]))
    return true
  }
  if (!enabled) return false
  if (op.kind === 'get-iterator' && op.method !== null) {
    if (
      op.protocol !== 'iterator' ||
      op.method?.representation.kind !== 'function-value-dispatch' ||
      op.result.representation.kind !== 'iterator' ||
      !objectCarrier(op.receiver.representation)
    )
      return refuse('invalid declared iterator')
    put(`(function(method,source)
      local cursor=invokeWithReceiver(method,source)
      if type(cursor)~="table" or cursor==null then error("Invalid iterator",0) end
      local advance=object.get(cursor,"next")
      return {
        next=function()
          local item=invokeWithReceiver(advance,cursor)
          if type(item)~="table" or item==null then error("Invalid iterator result",0) end
          if object.get(item,"done") then return {done=true} end
          return {done=false,value=object.get(item,"value")}
        end,
        close=function()
          local finish=object.get(cursor,"return")
          if finish~=nil and finish~=null then
            local item=invokeWithReceiver(finish,cursor)
            if type(item)~="table" or item==null then error("Invalid iterator return",0) end
          end
        end
      }
    end)(${value(op.method)},${value(op.receiver)})`)
    return true
  }
  if (op.kind === 'get-iterator' && op.protocol === 'enumerate') {
    if (!objectCarrier(op.receiver.representation) && op.receiver.representation.kind !== 'array-object')
      return refuse('unsupported enumeration source')
    put('object.enumerate(' + value(op.receiver) + ')')
    return true
  }
  if (op.kind === 'binding-read' && constructor(op.result.representation)) {
    put('object')
    return true
  }
  if (op.kind === 'get' && constructor(op.receiver.representation)) {
    const name = key(op.key)
    if (!name || !statics.has(name)) return refuse('unimplemented Object static member ' + name)
    put('object.' + name)
    return true
  }
  if (op.kind === 'call' && op.thisArgument) {
    const receiver = op.thisArgument
    const staticCall = constructor(receiver.representation)
    const callee = op.callee.representation
    if (!staticCall && !presentReceiver(receiver.representation, objectCarrier)) return false
    // The presence test is a separate IR branch. The call in its true arm
    // still refers to the original optional property value.
    const frame = !staticCall && callee.kind === 'optional' ? callee.payload : callee
    if (op.target || (op.receiver && (staticCall || !declaredReceiver(op))) || frame.kind !== 'function-value-dispatch')
      return refuse('unsupported object invocation')
    const call = staticCall
      ? value(op.callee) + '(' + op.arguments.map(value).join(',') + ')'
      : 'invokeWithReceiver(' + [value(op.callee), value(op.receiver ?? receiver), ...functionArguments(op, value, refuse)].join(',') + ')'
    if (op.result) put(call)
    else lines.push(call)
    return true
  }
  // Object-rest allocations are structural records (fixed fields) or
  // dictionaries (spread-copy followed by excluded-key deletion). Unlike
  // literal records neither carries the ObjectLiteral prototype marker.
  if (op.kind === 'allocate-ordinary-object' && op.ordinaryObjectPrototype && declaredDynamic(op.result.representation)) {
    put('object.literal()')
    return true
  }
  if (op.kind === 'allocate-record' && (op.ordinaryObjectPrototype || op.objectRest) && objectCarrier(op.result.representation)) {
    const layout = op.result.representation
    const args = op.fields.flatMap((f) => [quote(f.key), value(f.value)])
    if (op.objectRest && layout.kind === 'record' && layout.fields.some((f) => !f.required)) {
      // A load of an absent optional field produces undefined. Test the
      // source's own enumerable flag as well before creating a property.
      const fields = new Set(op.fields.map((f) => f.value.value))
      const read = [...body.blocks.values()].flatMap((b) => b.operations).find((o) => o.kind === 'get' && fields.has(o.result.id))
      if (read?.kind !== 'get') return refuse('missing object-rest source')
      put('object.rest(' + [value(read.receiver), ...args].join(',') + ')')
      return true
    }
    const literal = 'object.literal(' + args.join(',') + ')'
    if (layout.kind === 'record' && layout.accessors.length) {
      const order: string[] = []
      const descriptors: string[] = []
      for (let i = 0; i <= layout.fields.length; i++) {
        for (const member of layout.accessors) {
          if (Math.min(member.precedingFields ?? layout.fields.length, layout.fields.length) !== i) continue
          order.push(quote(member.key))
          const selected = op.accessorImplementations?.find((choice) => choice.key === member.key)
          const implementation = member.implementers ? selected && member.implementers[selected.implementer] : member
          if (!implementation) return refuse('missing per-object accessor implementation')
          if (!('getter' in implementation)) continue
          descriptors.push(
            quote(member.key),
            implementation.getter ? accessor(implementation.getter) : 'nil',
            implementation.setter ? accessor(implementation.setter) : 'nil'
          )
        }
        if (i < layout.fields.length) order.push(quote(layout.fields[i]!.key))
      }
      put('object.accessors(' + [literal, '{' + order.join(',') + '}', ...descriptors].join(',') + ')')
    } else put(literal)
    return true
  }
  if (op.kind === 'compute') {
    const [a, b] = op.operands
    if (!a) return false
    if (op.form === 'object-rest') {
      if (
        !(declaredDynamic(a.representation) || (a.representation.kind === 'record' && objectCarrier(a.representation))) ||
        !declaredDynamic(op.result.representation) ||
        op.operands
          .slice(1)
          .some((k) => k.representation.kind !== 'string' && !(k.representation.kind === 'scalar' && k.representation.domain === 'number'))
      )
        return refuse('unsupported object rest carrier')
      put('object.copyRest(' + op.operands.map(value).join(',') + ')')
      return true
    }
    if (!objectCarrier(a.representation)) return false
    if (op.form === 'require-object-coercible') {
      put(value(a))
      return true
    }
    if (op.form === 'equality' && b && objectCarrier(b.representation)) {
      put((op.operator[0] === '!' ? 'not ' : '') + 'rawequal(' + value(a) + ',' + value(b) + ')')
      return true
    }
    return false
  }
  if (op.kind === 'spread-copy' && (objectCarrier(op.receiver.representation) || declaredDynamic(op.receiver.representation))) {
    // CopyDataProperties skips null and undefined without coercing them.
    if (op.source.representation.kind === 'null' || op.source.representation.kind === 'undefined') return true
    // Number and Boolean wrappers have no enumerable own properties.
    if (
      op.source.representation.kind === 'scalar' &&
      (op.source.representation.domain === 'number' || op.source.representation.domain === 'boolean')
    )
      return true
    if (declaredDynamic(op.receiver.representation) && !objectCarrier(op.source.representation))
      return refuse('unsupported object spread source')
    lines.push('object.assign(' + value(op.receiver) + ',' + value(op.source) + ')')
    return true
  }
  if (op.kind === 'own-property-keys' && objectCarrier(op.receiver.representation)) {
    put('object.getOwnPropertyNames(' + value(op.receiver) + ')')
    return true
  }
  if (op.kind !== 'get' && op.kind !== 'set' && op.kind !== 'define-own-property' && op.kind !== 'delete') return false
  const layout = op.receiver.representation
  const slot = value(op.receiver) + ',' + value(op.key)
  if (layout.kind === 'function-value-dispatch' && (op.kind === 'get' || op.kind === 'set')) {
    const name = key(op.key)
    if (name === undefined || functionBuiltins.has(name)) return false
    const r = op.kind === 'get' && !op.nativeCallableDataSlot ? op.result.representation : null
    const tag = r?.kind === 'string' ? 'string' : r?.kind === 'scalar' ? r.domain : null
    const expr =
      op.kind === 'set'
        ? 'object.set(' + slot + ',' + value(op.value) + ')'
        : tag
          ? 'object.liveData(' + slot + ',"' + tag + '")'
          : 'object.get(' + slot + ')'
    if (op.result) put(expr)
    else lines.push(expr)
    return true
  }
  if (op.kind === 'set' && declaredDynamic(layout)) {
    if (op.key.representation.kind !== 'string') return refuse('unsupported dynamic property write')
    const receiver = value(op.receiver)
    lines.push('if type(' + receiver + ')~="table" or ' + receiver + '==null then error("Invalid property receiver") end')
    const expr = 'object.set(' + slot + ',' + value(op.value) + ')'
    if (op.result) put(expr)
    else lines.push(expr)
    return true
  }
  if (op.kind === 'get' && layout.kind === 'optional' && objectCarrier(layout.payload)) {
    put('object.maybe(' + slot + ')')
    return true
  }
  if (op.kind === 'get' && declaredDynamic(layout)) {
    if (!declaredDynamic(op.result.representation)) return refuse('dynamic property read requires a checked conversion')
    const k = op.key.representation
    if (k.kind !== 'string' && !(k.kind === 'scalar' && k.domain === 'number')) return refuse('unsupported dynamic property key')
    put('object.dynamicGet(' + slot + ')')
    return true
  }
  if (
    !objectCarrier(layout) &&
    !(layout.kind === 'array-object' && op.kind === 'delete') &&
    !(
      declaredDynamic(layout) &&
      op.kind === 'delete' &&
      (op.key.representation.kind === 'string' || (op.key.representation.kind === 'scalar' && op.key.representation.domain === 'number'))
    ) &&
    !(declaredDynamic(layout) && op.kind === 'define-own-property' && op.key.representation.kind === 'string')
  )
    return false
  if (op.kind === 'get') {
    const name = key(op.key)
    if (
      name &&
      objectPrototypeMethods.has(name) &&
      op.result.representation.kind === 'function-value-dispatch' &&
      !(layout.kind === 'record' && layout.fields.some((f) => f.key === name))
    )
      put('withReceiver(object.' + name + ')')
    else if (name && layout.kind === 'record' && /^[A-Za-z_$]/.test(name) && layout.fields.some((f) => f.key === name))
      put('object.field(' + slot + ')')
    else put('object.get(' + slot + ')')
    return true
  }
  let expr: string
  if (op.kind === 'delete') expr = 'object.remove(' + slot + ',' + op.strict + ')'
  else if (op.kind === 'define-own-property') {
    const { writable, configurable, enumerable } = op.attributes
    expr =
      'object.defineData(' +
      slot +
      ',{value=' +
      value(op.value) +
      ',writable=' +
      writable +
      ',configurable=' +
      configurable +
      ',enumerable=' +
      enumerable +
      '})'
  } else expr = 'object.set(' + slot + ',' + value(op.value) + ')'
  if (op.result) put(expr)
  else lines.push(expr)
  return true
}
