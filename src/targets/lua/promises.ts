import type { IrBody, IrOperation, IrOperand } from '../../ir/model.js'
import type { Representation } from '../../representation/model.js'
import { promisePrototypeMethods } from '../../representation/prototype-domains.js'

const constructor = (r: Representation) => r.kind === 'native-handle' && r.protocol === 'PromiseConstructor' && r.version === 1
const statics = new Set(['resolve', 'reject', 'all', 'race', 'allSettled', 'any'])

export const promiseHelpers = [
  'promise',
  'class-ref',
  'array-object',
  'dynamic',
  'record',
  'native-record-ref',
  'tagged-union',
  'optional',
  'function-value-dispatch',
  'keyed-collection'
].map((k) => 'computation:instanceof:' + k + ':native-handle(PromiseConstructor)')

export const usesPromises = (bodies: readonly IrBody[]) =>
  bodies.some((body) => body.async || [...body.values.values()].some((r) => r.kind === 'promise' || constructor(r)))

export function emitPromise(
  op: IrOperation,
  value: (o: IrOperand) => string,
  key: (o: IrOperand) => string | undefined,
  put: (e: string) => void,
  lines: string[],
  refuse: (s: string) => never,
  tstlPromises: boolean
): boolean {
  const invoke = (expr: string) => {
    if ('result' in op && op.result) put(expr)
    else lines.push(expr)
    return true
  }
  if (op.kind === 'binding-read' && constructor(op.result.representation)) {
    put('promise')
    return true
  }
  if (op.kind === 'compute' && op.form === 'instanceof' && op.operands.length === 2 && constructor(op.operands[1]!.representation)) {
    put('promise.isPromise(' + value(op.operands[0]!) + ')')
    return true
  }
  if (op.kind === 'await') return invoke('promise.await(' + value(op.operand) + ')')
  if (op.kind === 'compute' && op.form === 'require-object-coercible' && op.operands[0]?.representation.kind === 'promise') {
    put(value(op.operands[0]))
    return true
  }
  if (op.kind === 'get') {
    const receiver = op.receiver.representation
    const methods = constructor(receiver) ? statics : receiver.kind === 'promise' ? promisePrototypeMethods : null
    if (!methods) return false
    const member = key(op.key)
    if (tstlPromises && receiver.kind === 'promise' && (member === 'state' || member === 'value' || member === 'rejectionReason')) {
      put(value(op.receiver) + '.' + member)
      return true
    }
    if (!member || !methods.has(member) || op.result.representation.kind !== 'function-value-dispatch')
      return refuse('unsupported Promise property')
    put('promise["' + member + '"]')
    return true
  }
  if (op.kind === 'construct' && constructor(op.callee.representation)) {
    if (
      op.arguments.length !== 1 ||
      op.newTarget.value !== op.callee.value ||
      op.arguments[0]?.representation.kind !== 'function-value-dispatch' ||
      op.arguments[0].representation.abi.receiver
    )
      return refuse('invalid Promise executor')
    return invoke('promise.new(' + value(op.arguments[0]) + ')')
  }
  if (op.kind === 'call' && op.thisArgument) {
    const instance = op.thisArgument.representation.kind === 'promise'
    if (!instance && !constructor(op.thisArgument.representation)) return false
    if (
      op.target ||
      (op.receiver && op.receiver.value !== op.thisArgument.value) ||
      op.callee.representation.kind !== 'function-value-dispatch'
    )
      return refuse('unsupported Promise call')
    if (instance && op.arguments.some((a) => a.representation.kind === 'function-value-dispatch' && a.representation.abi.receiver))
      return refuse('Promise callback receiver')
    return invoke(value(op.callee) + '(' + (instance ? [op.thisArgument, ...op.arguments] : op.arguments).map(value).join(',') + ')')
  }
  return false
}

// A coroutine suspends at every await, including an already fulfilled value.
// Reactions run as FIFO jobs only after the current stack unwinds. The host
// may continue to drive a pending promise with p:drain() at event boundaries.
export const promisePrelude = (tstl: boolean) => [
  `local promise = {}
do
  local immediate = ${tstl}
  local queue,first,last,running = {},1,0,false
  local function enqueue(fn)
    if immediate then return fn() end
    last = last+1
    queue[last] = fn
  end
  function promise.drain()
    if running then return end
    running = true
    while first <= last do
      local task = queue[first]
      queue[first] = nil
      first = first+1
      task()
    end
    first,last,running = 1,0,false
  end
  local tag = {__index=promise}
  function promise.isPromise(value)
    return getmetatable(value) == tag
  end
  local function pending()
    return setmetatable({state=immediate and 0 or "pending",listeners={}},tag)
  end
  local function notify(p,listener)
    if p.listeners then
      local q = p.listeners
      q[#q+1] = listener
    else
      local state = immediate and (p.state==1 and "fulfilled" or "rejected") or p.state
      local value = p.value
      if immediate and state=="rejected" then value=p.rejectionReason end
      return enqueue(function() return listener(state,value) end)
    end
  end
  local function finish(p,state,value)
    local listeners=p.listeners
    if not listeners then return end
    p.listeners=nil
    if immediate then
      if state=="fulfilled" then p.state,p.value=1,value
      else p.state,p.rejectionReason=2,value end
    else p.state,p.value = state,value end
    for _,listener in ipairs(listeners) do notify(p,listener) end
  end
  local function adopt(p,value)
    if value == p then
      finish(p,"rejected","Chaining cycle detected for promise")
    elseif promise.isPromise(value) then
      enqueue(function()
        notify(value,function(state,v) finish(p,state,v) end)
      end)
    else
      finish(p,"fulfilled",value)
    end
  end
  function promise.new(executor)
    local p,called = pending(),false
    local function resolve(v)
      if called then return end
      called = true
      adopt(p,v)
    end
    local function reject(v)
      if called then return end
      called = true
      finish(p,"rejected",v)
    end
    local ok,reason = pcall(executor,resolve,reject)
    if not ok then reject(reason) end
    return p
  end
  function promise.resolve(value)
    if promise.isPromise(value) then return value end
    local p = pending()
    finish(p,"fulfilled",value)
    return p
  end
  function promise.reject(value)
    local p = pending()
    finish(p,"rejected",value)
    return p
  end
  function promise.toString() return "[object Promise]" end
  promise["then"] = function(p,fulfilled,rejected)
    local result = pending()
    notify(p,function(state,value)
      local fn = fulfilled
      if state == "rejected" then fn = rejected end
      if type(fn) ~= "function" then finish(result,state,value); return end
      local ok,v = pcall(fn,value)
      if ok then adopt(result,v) else finish(result,"rejected",v) end
    end)
    return result
  end
  function promise.catch(p,rejected)
    return promise["then"](p,nil,rejected)
  end
  function promise.finally(p,action)
    if type(action) ~= "function" then return promise["then"](p) end
    local function pass(v)
      return promise["then"](promise.resolve(action()),function() return v end)
    end
    local function fail(v)
      return promise["then"](promise.resolve(action()),function() error(v,0) end)
    end
    return promise["then"](p,pass,fail)
  end
  function promise.async(fn)
    return function(...)
      local p,thread = pending(),coroutine.create(fn)
      local function step(...)
        local ok,value = coroutine.resume(thread,...)
        if not ok then finish(p,"rejected",value)
        elseif coroutine.status(thread) == "dead" then adopt(p,value)
        else return notify(value,step) end
      end
      step(...)
      return p
    end
  end
  function promise.await(v)
    local state,value = coroutine.yield(promise.resolve(v))
    if state == "rejected" then error(value,0) end
    return value
  end
  local function combine(kind,items)
    local p = pending()
    if type(items)=="string" or not items.length then
      local copy=array.new()
      for i,v in iterableItems(items) do copy[i]=v; copy.length=i+1.0 end
      items=copy
    end
    local remaining = items.length
    local rejected=0
    local out = array.new({length=remaining})
    local function complete()
      if kind=="any" then finish(p,"rejected",{name="AggregateError",message="All Promises rejected",errors=out})
      elseif kind~="race" then finish(p,"fulfilled",out) end
    end
    if immediate and remaining==0 and kind=="any" then
      finish(p,"rejected","No promises to resolve with .any()")
    elseif remaining==0 then complete() end
    for i=0,remaining-1 do
      notify(promise.resolve(items[i]),function(state,v)
        if kind=="race" or (kind=="any" and state=="fulfilled") or (kind=="all" and state=="rejected") then
          finish(p,state,v)
          return
        end
        if kind=="allSettled" then
          if state=="fulfilled" then out[i]={status=state,value=v} else out[i]={status=state,reason=v} end
        elseif immediate and kind=="any" then
          array.write(out,rejected,v)
          rejected=rejected+1
        else array.write(out,i,v) end
        remaining=remaining-1
        if remaining==0 then complete() end
      end)
    end
    return p
  end
  function promise.all(items) return combine("all",items) end
  function promise.race(items) return combine("race",items) end
  function promise.any(items) return combine("any",items) end
  function promise.allSettled(items) return combine("allSettled",items) end
end`
]
