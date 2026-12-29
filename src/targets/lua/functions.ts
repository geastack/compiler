import type { IrValueId } from '../../identity/ids.js'
import type { CallOperation, IrBody, IrOperation, IrOperand } from '../../ir/model.js'
import { isArrayPatternCapable, representationKey, type Representation } from '../../representation/model.js'

const members = ['expando', 'length', 'name', 'apply', 'call', 'bind-direct', 'toString-direct']
export const functionProperties = [
  ...members.map((name) => 'function-value-dispatch(' + name + '):get:false'),
  'function-value-dispatch:set:false',
  'symbol:get:false'
]
const wellKnown = new Set([
  'asyncIterator',
  'hasInstance',
  'isConcatSpreadable',
  'iterator',
  'match',
  'matchAll',
  'replace',
  'search',
  'species',
  'split',
  'toPrimitive',
  'toStringTag',
  'unscopables',
  'dispose',
  'asyncDispose'
])
export const symbolInvocations = [...wellKnown, 'for', 'keyFor'].map((member) => 'SymbolConstructor.' + member)
const constructor = (r: Representation) => r.kind === 'native-handle' && r.protocol === 'SymbolConstructor' && r.version === 1

export const usesSymbols = (bodies: readonly IrBody[]) =>
  bodies.some((body) => [...body.values.values()].some((r) => constructor(r) || r.kind === 'symbol'))

export function usesFunctionMetadata(bodies: readonly IrBody[]): boolean {
  for (const body of bodies)
    for (const block of body.blocks.values())
      for (const op of block.operations)
        if (op.kind === 'bind-callable' || (op.kind === 'get' && op.receiver.representation.kind === 'function-value-dispatch')) return true
  return false
}

export function usesFunctionSource(bodies: readonly IrBody[]): boolean {
  for (const body of bodies) {
    const keys = new Set<IrValueId>()
    for (const block of body.blocks.values())
      for (const op of block.operations)
        if (op.kind === 'constant' && op.literal === 'string' && op.text === 'toString') keys.add(op.result.id)
    for (const block of body.blocks.values())
      for (const op of block.operations)
        if (op.kind === 'get' && op.receiver.representation.kind === 'function-value-dispatch' && keys.has(op.key.value)) return true
  }
  return false
}

// Name and length belong to a Function object, not its structural call
// signature. Two otherwise identical signatures can have different names or
// stop counting parameters at different defaults.
export function withFunctionMetadata(
  body: IrBody,
  lines: readonly string[],
  quote: (s: string) => string,
  includeSource = false
): string[] {
  if (body.functionLength === undefined || body.functionName === undefined) return [...lines]
  const source = includeSource && body.functionSource !== undefined ? ',' + quote(body.functionSource) : ''
  return ['functionInfo.wrap(', ...lines, ',' + quote(body.functionName) + ',' + body.functionLength + source + ')']
}

// A TSTL function with an implicit receiver may have no physical this slot
// when it never reads it. Record that distinction on the function itself.
// A receiverless call supplies only the explicit arguments, so the first
// occupies that omitted slot. Ordinary calls still use invokeWithReceiver.
export const receiverlessPrelude = [
  'local function withOmittedReceiver(f) receivers[f]=false return f end',
  // Class methods always have a physical self slot, even when declared
  // this:void or @noSelf. Pad the unused slot without wrapping the method.
  'local function withPaddedReceiver(f) receivers[f]="pad" return f end',
  'local function invokeReceiverless(f,...) local mode=receivers[f]; if mode==false then return f(select(2,...)) end if mode=="pad" then return f(nil,...) end return f(...) end'
]

export const receiverPrelude = [
  'local receivers=setmetatable({},{__mode="k"})',
  'local function withReceiver(f) if type(f)=="function" then receivers[f]=true end return f end',
  'local function invokeWithReceiver(f,self,...) if receivers[f] then return f(self,...) end return f(...) end'
]

// A detached call supplies undefined, while a property call may carry the
// original object and its converted physical argument in distinct slots.
export function declaredReceiver(op: CallOperation): boolean {
  const callee = op.callee.representation.kind === 'optional' ? op.callee.representation.payload : op.callee.representation
  const frame = op.receiver?.representation
  if (frame?.kind === 'record' || (frame?.kind === 'native-record-ref' && frame.native === null))
    return (
      op.receiver?.value === op.thisArgument?.value &&
      callee.kind === 'function-value-dispatch' &&
      !!callee.abi.receiver &&
      representationKey(callee.abi.receiver) === representationKey(frame)
    )
  return (
    frame?.kind === 'dynamic' &&
    frame.reason === 'declared-any-never-narrowed' &&
    callee.kind === 'function-value-dispatch' &&
    callee.abi.receiver?.kind === 'dynamic' &&
    callee.abi.receiver.reason === frame.reason
  )
}

export const functionPrelude = [
  `local functionInfo = {}
do
  local info = setmetatable({}, {__mode="k"})
  function functionInfo.wrap(fn,name,length,source)
    info[fn] = {name=name,length=length,source=source}
    return fn
  end
  function functionInfo.registered(fn) return info[fn]~=nil end
  function functionInfo.name(fn)
    return info[fn] and info[fn].name or ""
  end
  function functionInfo.length(fn)
    return info[fn] and info[fn].length or 0
  end
  function functionInfo.toString(fn)
    if type(fn) ~= "function" then error("Invalid Function.toString receiver") end
    return info[fn] and info[fn].source or "function () { [native code] }"
  end
  function functionInfo.bound(fn,self,...)
    local prefix = table.pack(...)
    local function bound(...)
      local args = {}
      for i=1,prefix.n do args[i]=prefix[i] end
      for i=1,select("#",...) do args[prefix.n+i]=select(i,...) end
      local n=prefix.n+select("#",...)
      return invokeWithReceiver(fn,self,table.unpack(args,1,n))
    end
    return functionInfo.wrap(bound,"bound "..functionInfo.name(fn),math.max(0,functionInfo.length(fn)-prefix.n))
  end
  -- Direct uses are lowered to an authenticated call frame or bind-callable.
  -- Reading a function-prototype member still has stable identity, but a
  -- detached invocation has no callable receiver.
  function functionInfo.call() error("Invalid Function.call receiver") end
  function functionInfo.apply() error("Invalid Function.apply receiver") end
  function functionInfo.bind() error("Invalid Function.bind receiver") end
end`
]

export const symbolPrelude = (tstlTables: boolean) => [
  `local symbol = {}
do
  local registry,wellKnown = {},{}
  local symbolMeta={__name="symbol",__tostring=function(s) return symbol.toString(s) end}
  function symbol.new(description)
    ${tstlTables ? '' : 'if type(description) == "number" then description=numberText(description) end'}
    return setmetatable({description=description},symbolMeta)
  end
  function symbol.wellKnown(key)
    if not wellKnown[key] then wellKnown[key]=symbol.new("Symbol."..key) end
    return wellKnown[key]
  end
  symbol["for"] = function(key)
    if not registry[key] then
      local value=symbol.new(key)
      value.key=key
      registry[key]=value
    end
    return registry[key]
  end
  function symbol.keyFor(value) return value.key end
  function symbol.toString(value) return "Symbol("..(type(value.description)=="number" and numberText(value.description) or value.description or "")..")" end
  function symbol.valueOf(value) return value end
end`
]

// User functions receive Lua varargs at their rest slot. Runtime intrinsic
// methods consume the original packed IR array directly.
export function functionArguments(
  op: CallOperation,
  value: (o: IrOperand) => string,
  refuse: (s: string) => never,
  forwardsVarargs?: (o: IrOperand) => boolean
): string[] {
  const values = op.arguments.map(value)
  const callee = op.callee.representation.kind === 'optional' ? op.callee.representation.payload : op.callee.representation
  const rest = callee.kind === 'function-value-dispatch' ? callee.abi.restFrom : null
  if (rest !== null && values[rest]) {
    const a = values[rest]
    const frame = op.arguments[rest]?.representation
    if (!frame || (frame.kind !== 'array-object' && !(frame.kind === 'record' && isArrayPatternCapable(frame))))
      return refuse('unpacked rest argument')
    values[rest] = forwardsVarargs?.(op.arguments[rest]!) ? '...' : 'table.unpack(' + a + ',0,' + a + '.length-1)'
  }
  return values
}

export function emitFunction(
  op: IrOperation,
  value: (o: IrOperand) => string,
  key: (o: IrOperand) => string | undefined,
  put: (e: string) => void,
  lines: string[],
  refuse: (s: string) => never
): boolean {
  const invoke = (expr: string) => {
    if ('result' in op && op.result) put(expr)
    else lines.push(expr)
    return true
  }
  if (op.kind === 'bind-callable') {
    if (op.source.representation.kind !== 'function-value-dispatch' || op.shadowArguments?.length) return refuse('unsupported bind source')
    if (op.sourceAbi.receiver && !op.receiver) return refuse('missing bind receiver')
    put('functionInfo.bound(' + [value(op.source), op.receiver ? value(op.receiver) : 'nil', ...op.bound.map(value)].join(',') + ')')
    return true
  }
  if (op.kind === 'binding-read' && constructor(op.result.representation)) {
    put('symbol')
    return true
  }
  if (op.kind === 'compute') {
    const [a, b] = op.operands
    if (!a || (a.representation.kind !== 'symbol' && a.representation.kind !== 'function-value-dispatch')) return false
    if (op.form === 'require-object-coercible') {
      put(value(a))
      return true
    }
    if (
      op.form === 'equality' &&
      b &&
      ['===', '!==', '==', '!='].includes(op.operator) &&
      b.representation.kind === a.representation.kind
    ) {
      put((op.operator[0] === '!' ? 'not ' : '') + 'rawequal(' + value(a) + ',' + value(b) + ')')
      return true
    }
    return false
  }
  if (op.kind === 'get') {
    const receiver = op.receiver.representation
    const name = key(op.key)
    if (receiver.kind === 'function-value-dispatch') {
      if (name === 'name' || name === 'length') put('functionInfo.' + name + '(' + value(op.receiver) + ')')
      else if (name === 'apply' || name === 'call' || name === 'bind' || name === 'toString') put('functionInfo.' + name)
      else return false
      return true
    }
    if (constructor(receiver)) {
      if (name === 'for' || name === 'keyFor') put('symbol["' + name + '"]')
      else if (name && wellKnown.has(name)) put('symbol.wellKnown("' + name + '")')
      else return refuse('unsupported Symbol member')
      return true
    }
    if (receiver.kind === 'symbol') {
      if (name === 'description') put(value(op.receiver) + '.description')
      else if (name === 'toString' || name === 'valueOf') put('symbol.' + name)
      else return refuse('unsupported symbol property')
      return true
    }
  }
  if (op.kind === 'call') {
    if (constructor(op.callee.representation)) return invoke('symbol.new(' + op.arguments.map(value).join(',') + ')')
    if (
      op.callee.representation.kind === 'native-handle' &&
      op.callee.representation.protocol === 'StringConstructor' &&
      op.arguments[0]?.representation.kind === 'symbol'
    )
      return invoke('symbol.toString(' + value(op.arguments[0]) + ')')
    const receiver = op.thisArgument
    if (
      receiver?.representation.kind === 'function-value-dispatch' &&
      !op.receiver &&
      !op.target &&
      !op.arguments.length &&
      op.result?.representation.kind === 'string'
    ) {
      return invoke(value(op.callee) + '(' + value(receiver) + ')')
    }
    if (!receiver || (!constructor(receiver.representation) && receiver.representation.kind !== 'symbol')) return false
    if (op.target || (op.receiver && op.receiver.value !== receiver.value)) return refuse('unsupported symbol call')
    const args = receiver.representation.kind === 'symbol' ? [receiver, ...op.arguments] : op.arguments
    return invoke(value(op.callee) + '(' + args.map(value).join(',') + ')')
  }
  return false
}
