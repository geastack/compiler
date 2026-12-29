import type { IrBody, IrOperation, IrOperand } from '../../ir/model.js'
import type { IrValueId } from '../../identity/ids.js'
import type { BindingStorage } from '../../projection/bindings.js'
import type { Representation } from '../../representation/model.js'

const names = ['Error', 'TypeError', 'RangeError', 'ReferenceError', 'EvalError', 'URIError', 'SyntaxError', 'AggregateError']
const constructors = new Map(names.map((name) => [name + 'Constructor', name]))
const consoleMembers = ['log', 'info', 'warn', 'error', 'debug', 'trace', 'assert']
export const errorProtocols = [...constructors.keys(), 'Console'].map((p) => p + '@1')
export const errorProperties = ['native-handle:get:false', 'native-record-ref:get:false', 'native-record-ref:set:false']
export const errorInvocations = consoleMembers.map((member) => 'Console.' + member)
export const errorHelpers = [...constructors.keys()].flatMap((protocol) =>
  ['class-ref', 'native-record-ref', 'dynamic', 'record', 'optional', 'tagged-union', 'undefined', 'null', 'string', 'scalar'].map(
    (kind) => 'computation:instanceof:' + kind + ':native-handle(' + protocol + ')'
  )
)
export const isErrorProtocol = (protocol: string) => constructors.has(protocol)
const constructor = (r: Representation) => r.kind === 'native-handle' && r.version === 1 && isErrorProtocol(r.protocol)
const consoleReceiver = (r: Representation) => r.kind === 'native-handle' && r.version === 1 && r.protocol === 'Console'
export const errorRepresentation = (r: Representation) => constructor(r) || consoleReceiver(r)

// Error and its subclasses can share a structural instance shape. Derive
// accepted identities from the host constructors, never the carrier spelling.
export function errorResultShapes(reps: Iterable<Representation>): ReadonlySet<string> {
  const shapes = new Set<string>()
  for (const rep of reps)
    if (rep.kind === 'native-handle' && constructor(rep)) {
      for (const abi of [rep.call, rep.construct]) if (abi?.result.kind === 'native-record-ref') shapes.add(abi.result.shapeId)
    }
  return shapes
}
export function errorShapes(bodies: readonly IrBody[]): ReadonlySet<string> {
  return errorResultShapes(bodies.flatMap((body) => [...body.values.values()]))
}

const traceback = `local function jsTraceback(message)
  if debug and debug.traceback then
    if debug.getinfo and functionInfo then
      local frames={message,"stack traceback:"}
      local level=3
      while true do
        local frame=debug.getinfo(level,"fSl")
        if not frame then break end
        if frame.what=="main" or functionInfo.registered(frame.func) then
          local name=functionInfo.name(frame.func)
          local label=frame.what=="main" and "main chunk" or (name=="" and "<anonymous>" or name)
          frames[#frames+1]="\\t"..frame.short_src..":"..frame.currentline..": in "..label
        end
        level=level+1
      end
      if #frames>2 then return table.concat(frames,"\\n") end
    end
    return debug.traceback(message,3)
  end
  return message
end`

// Lua 5.0 accepts only a message in debug.traceback. TSTL records the
// first level above the constructor in that message. Locate the real
// __call closure, including any intervening super or aggregate initializers.
const legacyErrorStack = `local function legacyErrorStack(self,base)
  if not debug or not debug.traceback then return nil end
  if not debug.getinfo then return debug.traceback() end
  local class=getmetatable(self).class or base
  local constructor=getmetatable(class).__call
  local level=1
  while true do
    local entry=debug.getinfo(level,"f")
    if not entry then return debug.traceback() end
    level=level+1
    if entry.func==constructor then break end
  end
  return debug.traceback("[Level "..tostring(level).."]")
end`

// A separate brand preserves instanceof after assignments to .name, while
// weak keys ensure that the runtime does not retain completed exceptions.
const errors = (tstlTables: boolean, legacy: boolean) => `local jsError={}
local errorBrands=setmetatable({},{__mode="k"})
local function errorString(e)
  local name=e.name or "Error"
  local message=e.message or ""
  if name=="" then return message end
  if message=="" then return name end
  return name..": "..message
end
local function isErrorInstance(value,constructor)
  local brand=errorBrands[value]
  return brand~=nil and (brand==constructor or constructor==jsError.Error)
end
local function registerError(name)
  local class,methods={}, {toString=errorString}
  local function initialize(self,message,options)
    errorBrands[self]=class
    self.name=name
    self.message=message==nil and "" or message
    if options and options~=null then self.cause=options.cause end
    self.stack=${legacy ? 'legacyErrorStack(self,class)' : (tstlTables ? 'debug and ' : '') + 'jsTraceback(errorString(self))'}
  end
  local info={class=class,methods=methods,getters={},setters={},initialize=initialize,parent=classInfo[jsError.Error]}
  classInfo[class]=info
  local meta={__index=methods,__tostring=errorString}
  setmetatable(class,{__call=function(_, ...)
    local e=setmetatable({},meta)
    info.initialize(e,...)
    return e
  end})
  jsError[name]=class
end
registerError("Error")`

const aggregate = `local initAggregate=classInfo[jsError.AggregateError].initialize
classInfo[jsError.AggregateError].initialize=function(self,list,message,options)
  initAggregate(self,message,options)
  local errors=array.new()
  for i,v in iterableItems(list) do errors[i]=v; errors.length=i+1.0 end
  self.errors=errors
end`

// TSTL preserves print's argument boundaries. Only a literal format
// operand enters string.format; values supplied by the program stay data.
const luaConsole = `local console={}
function console.format(...)
  local ok,text=pcall(string.format,...)
  if ok then return text end
  return ...
end
function console.log(...) print(...) end
console.debug,console.info,console.warn,console.error=console.log,console.log,console.log,console.log
function console.trace(...)
  local n=select("#",...)
  if n==0 and debug and debug.traceback then print(debug.traceback(nil,2)); return end
  -- Further console arguments are message parts, not a traceback level.
  local parts={}
  for i=1,n do parts[i]=tostring((select(i,...))) end
  print(jsTraceback(table.concat(parts," ")))
end
function console.assert(x,message)
  if x==nil or x==null or x==false then
    if message==nil then message="assertion failed!" end
    error(message,0)
  end
end`

const consoleRuntime = `local console={}
local function consoleText(v)
  if v==nil then return "undefined" end
  if v==null then return "null" end
  if type(v)=="number" then return numberText(v) end
  return tostring(v)
end
local function formatConsole(...)
  local n=select("#",...)
  if n==0 then return "" end
  local args={...}
  local i=2
  local first=consoleText(args[1])
  if n>1 and type(args[1])=="string" then
    first=first:gsub("%%([%%sdifocO])",function(code)
      if code=="%" then return "%" end
      if i>n then return "%"..code end
      local v=args[i]
      i=i+1
      if code=="c" then return "" end
      if code=="d" or code=="f" or code=="i" then
        local x=tonumber(v)
        if not x then return "NaN" end
        if code=="i" then x=math.modf(x) end
        return numberText(x)
      end
      return consoleText(v)
    end)
  end
  local parts={first}
  for j=i,n do parts[#parts+1]=consoleText(args[j]) end
  return table.concat(parts," ")
end
function console.log(...) print(formatConsole(...)) end
console.debug,console.info,console.warn,console.error=console.log,console.log,console.log,console.log
function console.trace(...)
  local message=formatConsole(...)
  print(jsTraceback(message=="" and "Trace" or "Trace: "..message))
end
function console.assert(x,...)
  if x==nil or x==null or x==false or x==0 or x=="" or x~=x then
    local message=formatConsole(...)
    print(message=="" and "Assertion failed" or "Assertion failed: "..message)
  end
end`

export function errorPreludeFor(
  bodies: readonly IrBody[],
  needsRangeError = false,
  tstlTables = false,
  languageVersion?: string
): string[] {
  const selected = new Set<string>()
  if (needsRangeError) selected.add('RangeError')
  if (
    bodies.some((b) =>
      [...b.blocks.values()].some((k) =>
        k.operations.some(
          (o) =>
            o.kind === 'delete' || (o.kind === 'compute' && o.form === 'instanceof' && o.operands[1]?.representation.kind === 'dynamic')
        )
      )
    )
  )
    selected.add('TypeError')
  if (bodies.some((b) => [...b.blocks.values()].some((k) => k.operations.some((o) => o.kind === 'unresolvable-reference'))))
    selected.add('ReferenceError')
  let logger = false
  for (const body of bodies)
    for (const r of body.values.values()) {
      if (consoleReceiver(r)) logger = true
      if (r.kind === 'native-handle' && constructor(r)) selected.add(constructors.get(r.protocol)!)
    }
  if (!logger && !selected.size) return []
  const legacy = tstlTables && languageVersion === '5.0'
  const lines = logger || !legacy ? [traceback] : []
  if (selected.size) {
    if (legacy) lines.push(legacyErrorStack)
    lines.push(errors(tstlTables, legacy))
    for (const name of selected) if (name !== 'Error') lines.push('registerError("' + name + '")')
    if (selected.has('AggregateError')) lines.push(aggregate)
  }
  if (logger) lines.push(tstlTables ? luaConsole : consoleRuntime)
  return lines
}

export function emitError(
  op: IrOperation,
  value: (o: IrOperand) => string,
  key: (o: IrOperand) => string | undefined,
  put: (expr: string) => void,
  lines: string[],
  refuse: (detail: string) => never,
  storage: BindingStorage | undefined,
  shapes: ReadonlySet<string>,
  luaDefinitions?: ReadonlyMap<IrValueId, IrOperation>
): boolean {
  const instance = (r: Representation) => r.kind === 'native-record-ref' && shapes.has(r.shapeId)
  if (op.kind === 'binding-read') {
    const rep = op.result.representation
    if (consoleReceiver(rep) && storage?.kind === 'host-singleton' && storage.linkageName === 'console') {
      put('console')
      return true
    }
    if (
      rep.kind === 'native-handle' &&
      constructor(rep) &&
      storage?.kind === 'host-class' &&
      constructors.get(rep.protocol) === storage.linkageName
    ) {
      put('jsError.' + storage.linkageName)
      return true
    }
  }
  if (op.kind === 'compute' && op.form === 'instanceof') {
    const [left, right] = op.operands
    if (!left || !right || !constructor(right.representation)) return false
    put('isErrorInstance(' + value(left) + ',' + value(right) + ')')
    return true
  }
  if (op.kind === 'get' && consoleReceiver(op.receiver.representation)) {
    const name = key(op.key)
    if (!name || !consoleMembers.includes(name)) return refuse('unsupported console method ' + name)
    put(value(op.receiver) + '.' + name)
    return true
  }
  if ((op.kind === 'get' || op.kind === 'set') && instance(op.receiver.representation)) {
    const name = key(op.key)
    if (!name || !['message', 'name', 'stack', 'toString', 'cause', 'errors'].includes(name))
      return refuse('unsupported error member ' + name)
    const slot = value(op.receiver) + '.' + name
    if (op.kind === 'get') put(slot)
    else {
      lines.push(slot + ' = ' + value(op.value))
      if (op.result) put(value(op.receiver))
    }
    return true
  }
  if (op.kind === 'call' || op.kind === 'construct') {
    const args = op.arguments.map(value)
    const callee = op.callee.representation
    if (constructor(callee)) {
      if (op.kind === 'construct' && op.callee.value !== op.newTarget.value) return refuse('custom error new target')
      if (
        callee.kind === 'native-handle' &&
        callee.protocol === 'AggregateErrorConstructor' &&
        !['array-object', 'keyed-collection', 'string', 'iterator'].includes(op.arguments[0]?.representation.kind ?? '')
      )
        return refuse('AggregateError requires a supported iterable')
    } else if (op.kind === 'call' && op.thisArgument && !op.receiver && !op.target) {
      if (instance(op.thisArgument.representation)) args.unshift(value(op.thisArgument))
      else if (!consoleReceiver(op.thisArgument.representation)) return false
      else if (luaDefinitions) {
        const method = luaDefinitions.get(op.callee.value)
        const index = method?.kind === 'get' && key(method.key) === 'assert' ? 1 : 0
        const format = op.arguments[index]
        if (format && key(format)?.includes('%'))
          args.splice(index, args.length - index, 'console.format(' + args.slice(index).join(',') + ')')
      }
    } else return false
    const call = value(op.callee) + '(' + args.join(',') + ')'
    if (op.result) put(call)
    else lines.push(call)
    return true
  }
  return false
}

// Keep the host library untouched. The host can prepend a wrapper to the
// generated chunk, and reports its line count in __TS__sourcemapOrigin.
// File-backed traceback entries can also come from other loaded modules.
export const mappedTracebackPrelude = `local mappedDebug={}
do
  local info=debug and debug.getinfo and debug.getinfo(1,"S")
  local current=info and info.short_src
  local maps=__TS__sourcemap or {}
  local generated=next(maps)
  local function rewrite(file,line,offset,external)
    local map=(external and _ENV.__TS__sourcemap and _ENV.__TS__sourcemap[file]) or maps[file]
    local row=map and map[tostring(tonumber(line)-offset)]
    if type(row)=="number" then return (file:gsub("%.lua$",".ts"))..":"..tostring(row) end
    if type(row)=="table" then return row.file..":"..tostring(row.line) end
  end
  function mappedDebug.traceback()
    -- Match a direct call from the user frame. The adapter has no TS source.
    local trace=debug.traceback(nil,2)
    if current and generated then
      local pattern=current:gsub("(%W)","%%%1")
      trace=trace:gsub(pattern..":(%d+)",function(line)
        return rewrite(generated,line,__TS__sourcemapOrigin or 0)
      end)
    end
    return (trace:gsub("([^%s<]+%.lua):(%d+)",function(file,line)
      return rewrite(file,line,0,true)
    end))
  end
end`
