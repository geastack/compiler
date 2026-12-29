import type { DeclarationId, IrValueId } from '../../identity/ids.js'
import type { IrBody, IrOperand, IrOperation } from '../../ir/model.js'
import type { Representation } from '../../representation/model.js'
import { commonStringNumberMethod, numeric, presentReceiver, primitive, stringNumberUnion } from './operators.js'

export const stringHelpers: string[] = []
export const stringProperties = ['string:get:false', 'string:get:true', 'native-handle:get:false']

const constructor = (r: Representation) => r.kind === 'native-handle' && r.protocol === 'StringConstructor'
function textOperand(r: Representation, dynamic = true): boolean {
  return (
    primitive(r) ||
    r.kind === 'null' ||
    r.kind === 'undefined' ||
    (dynamic && r.kind === 'dynamic' && (r.reason === 'thrown-error-carrier' || r.reason === 'declared-any-never-narrowed')) ||
    (r.kind === 'optional' && textOperand(r.payload, dynamic)) ||
    (r.kind === 'tagged-union' && r.arms.every((a) => textOperand(a.value, dynamic)))
  )
}
const index = (key: string) => String(Number(key)) === key && Number.isInteger(Number(key)) && Number(key) >= 0
const methods = new Set([
  'at',
  'charAt',
  'charCodeAt',
  'codePointAt',
  'concat',
  'endsWith',
  'includes',
  'indexOf',
  'lastIndexOf',
  'padEnd',
  'padStart',
  'repeat',
  'replace',
  'replaceAll',
  'slice',
  'split',
  'startsWith',
  'substr',
  'substring',
  'toLowerCase',
  'toString',
  'toUpperCase',
  'trim',
  'trimEnd',
  'trimLeft',
  'trimRight',
  'trimStart',
  'valueOf'
])
const joins = (op: IrOperation) =>
  op.kind === 'compute' &&
  (op.form === 'template' || (op.form === 'binary' && op.operator === '+' && op.result.representation.kind === 'string'))

// String | T[] has two different indexing conventions in Lua. Inspect
// the receiver once and preserve nil and false in either branch.
const stringOrArray = (r: Representation) =>
  r.kind === 'tagged-union' &&
  r.arms.some((a) => a.value.kind === 'string') &&
  r.arms.some((a) => a.value.kind === 'array-object') &&
  r.arms.every((a) => a.value.kind === 'string' || a.value.kind === 'array-object')

export function emitString(
  op: IrOperation,
  value: (operand: IrOperand) => string,
  key: (operand: IrOperand) => string | undefined,
  put: (expr: string) => void,
  lines: string[],
  refuse: (s: string) => never,
  tstlTables = false
): boolean {
  if (op.kind === 'binding-read' && constructor(op.result.representation)) {
    put('str')
    return true
  }
  if (op.kind === 'get') {
    const name = key(op.key)
    if (constructor(op.receiver.representation)) {
      if (name !== 'fromCharCode' && name !== 'fromCodePoint') return refuse('String static member ' + name)
      put('str.' + name)
      return true
    }
    if (commonStringNumberMethod(op.receiver.representation, name) && op.result.representation.kind === 'function-value-dispatch') {
      put('(type(' + value(op.receiver) + ')=="number" and jsProto.' + name + ' or str.' + name + ')')
      return true
    }
    if (stringOrArray(op.receiver.representation)) {
      const receiver = value(op.receiver)
      const length = name === 'length'
      if (!length && !numeric(op.key.representation) && !(name !== undefined && index(name))) return false
      const k = name !== undefined && index(name) ? name : value(op.key)
      const stringRead = length ? 'str.length(' + receiver + ')' : 'str.index(' + receiver + ',' + k + ')'
      const arrayRead = length ? receiver + '.length' : receiver + '[' + k + ']'
      put('(function() if type(' + receiver + ')=="string" then return ' + stringRead + ' else return ' + arrayRead + ' end end)()')
      return true
    }
    if (op.receiver.representation.kind !== 'string') return false
    const receiver = value(op.receiver)
    if (name === 'length') put('str.length(' + receiver + ')')
    else if (numeric(op.key.representation) || (name !== undefined && index(name)))
      put('str.index(' + receiver + ',' + (name ?? value(op.key)) + ')')
    else if (name && methods.has(name) && op.result.representation.kind === 'function-value-dispatch') put('str["' + name + '"]')
    // A Lua host may augment the TypeScript String interface with
    // bytewise casing. Preserve the native signature and Lua's own locale.
    else if (
      (name === 'upper' || name === 'lower') &&
      op.result.representation.kind === 'function-value-dispatch' &&
      op.result.representation.abi.parameters.length === 0 &&
      op.result.representation.abi.result.kind === 'string'
    )
      put('string.' + name)
    else return refuse('string property ' + name)
    return true
  }
  if (op.kind === 'call') {
    let expr: string
    if (
      op.thisArgument &&
      (presentReceiver(op.thisArgument.representation, (r) => r.kind === 'string') || stringNumberUnion(op.thisArgument.representation))
    ) {
      if (op.receiver || op.target || op.callee.representation.kind !== 'function-value-dispatch') return refuse('unsupported string call')
      expr = value(op.callee) + '(' + [op.thisArgument, ...op.arguments].map(value).join(',') + ')'
    } else if (constructor(op.callee.representation)) {
      const first = op.arguments[0]
      if (
        first?.representation.kind === 'record' &&
        first.representation.fields.length === 0 &&
        first.representation.accessors.length === 0
      ) {
        expr = (tstlTables ? 'tostring(' : 'str.text(') + value(first) + ')'
      } else if (first && !textOperand(first.representation, false)) return refuse('nonprimitive String conversion')
      else expr = first ? 'str.text(' + value(first) + ')' : 'str.empty()'
    } else if (op.numericRestHostCall?.protocol === 'StringConstructor') {
      const { member, wholeArray } = op.numericRestHostCall
      if (member !== 'fromCharCode' && member !== 'fromCodePoint') return refuse('String constructor operation ' + member)
      if (wholeArray) {
        const a = op.arguments[0]
        if (!a || a.representation.kind !== 'array-object' || !numeric(a.representation.element)) return refuse('String constructor spread')
        expr = value(op.callee) + '(table.unpack(' + value(a) + ',0,' + value(a) + '.length-1))'
      } else {
        if (!op.arguments.every((a) => numeric(a.representation))) return refuse('String constructor code point')
        expr = value(op.callee) + '(' + op.arguments.map(value).join(',') + ')'
      }
    } else return false
    if (op.result) put(expr)
    else lines.push(expr)
    return true
  }
  if (op.kind !== 'compute') return false
  const [a, b] = op.operands
  if (op.form === 'require-object-coercible' && a?.representation.kind === 'string') {
    put(value(a))
    return true
  }
  if (joins(op)) {
    if (!op.operands.every((p) => textOperand(p.representation))) return refuse('nonprimitive string coercion')
    const text = (operand: IrOperand) => {
      const arg = value(operand)
      return tstlTables && op.form === 'template' ? `((${arg}==nil or ${arg}==null) and "nil" or ${arg})` : arg
    }
    if (tstlTables && op.form === 'template' && a?.representation.kind === 'string' && op.operands.length === 1) {
      // One string span cannot join a surrogate pair across operands. Do
      // not invoke a host tostring override on a value already a string.
      // An erased assertion can still carry another runtime type.
      const input = value(a)
      put('(type(' + input + ')=="string" and ' + input + ' or str.text(' + text(a) + '))')
    } else put('str.join(' + op.operands.map(text).join(',') + ')')
    return true
  }
  if (
    op.form === 'binary' &&
    ['<', '>', '<=', '>='].includes(op.operator) &&
    a?.representation.kind === 'string' &&
    b?.representation.kind === 'string'
  ) {
    put('str.compare(' + value(a) + ',' + value(b) + ') ' + op.operator + ' 0')
    return true
  }
  return false
}

// A native Lua string remains UTF-8 at both host boundaries. JS indexes UTF-16
// code units, including a half pair. Keep isolated surrogates as WTF-8 internally
// and recombine pairs on concatenation. Aligned plain searches never interpret
// user input as Lua patterns or match half a code unit.
// LuaJIT and Lua 5.1 have no utf8 library. Keep the two primitives local
// to this chunk. Like utf8.codes(s,true), accept isolated surrogate code
// points so concatenating halves can reconstruct an astral character.
const legacyUtf8 = `local utf8 = utf8 or {
  codes = function(s)
    local i=1
    return function()
      local start=i
      local c=s:byte(i)
      if not c then return end
      i=i+1
      if c<128 then return start,c end
      local count,min
      if c<194 or c>244 then error("invalid UTF-8 code")
      elseif c<224 then count,min,c=1,128,c-192
      elseif c<240 then count,min,c=2,2048,c-224
      else count,min,c=3,65536,c-240 end
      for j=1,count do
        local b=s:byte(i)
        if not b or b<128 or b>191 then error("invalid UTF-8 code") end
        c=c*64+b-128
        i=i+1
      end
      if c<min or c>1114111 then error("invalid UTF-8 code") end
      return start,c
    end
  end,
  char = function(c)
    if c<128 then return string.char(c) end
    local last=128+c%64
    c=math.floor(c/64)
    if c<32 then return string.char(192+c,last) end
    local middle=128+c%64
    c=math.floor(c/64)
    if c<16 then return string.char(224+c,middle,last) end
    return string.char(240+math.floor(c/64),128+c%64,middle,last)
  end
}`

// The common array prelude references these helpers even on paths that
// never decode a string. Older Lua parsers cannot load the // operator.
const unitPrelude = (legacy: boolean) => `local str = {}
local function integer(x,default)
  if x == nil then return default or 0 end
  if x ~= x then return 0 end
  return x < 0 and math.ceil(x) or math.floor(x)
end
local function unit(c) return string.char(${legacy ? 'math.floor(c/256)' : 'c // 256'},c % 256) end
local function wide(s)
  local t = {}
  for _,c in utf8.codes(s,true) do
    if c >= 65536 then
      c = c - 65536
      t[#t+1] = unit(55296+${legacy ? 'math.floor(c/1024)' : 'c//1024'})
      c = 56320+c%1024
    end
    t[#t+1] = unit(c)
  end
  return table.concat(t)
end
local function read(w,i)
  local a,b = w:byte(2*i+1,2*i+2)
  return a*256+b
end
local function pair(w,i)
  local c = read(w,i)
  if c >= 55296 and c < 56320 and 2*i+2 < #w then
    local d = read(w,i+1)
    if d >= 56320 and d < 57344 then return 65536+(c-55296)*1024+d-56320 end
  end
  return c
end
local function narrow(w)
  local t,i = {},0
  while i*2 < #w do
    local c = pair(w,i)
    t[#t+1] = utf8.char(c)
    i = i+(c>=65536 and 2 or 1)
  end
  return table.concat(t)
end
local function clip(i,n) return math.min(n,math.max(0,i)) end
local function relative(i,n) return clip(i < 0 and n+i or i,n) end
local function part(w,i,j) return w:sub(2*i+1,2*j) end
local function find(w,q,i)
  local k = 2*i+1
  while k <= #w+1 do
    local p = w:find(q,k,true)
    if not p then break end
    if p%2==1 then return (p-1)${legacy ? '/' : '//'}2 end
    k = p+1
  end
  return -1
end
function str.length(s) return #wide(s)${legacy ? '/' : '//'}2 end
function str.index(s,n)
  if n>=0 and n%1==0 then
    local w=wide(s)
    if 2*n < #w then return utf8.char(read(w,n)) end
  end
  return nil
end
function str.charAt(s,n) return str.index(s,integer(n)) or "" end
function str.charCodeAt(s,n)
  local w = wide(s)
  n = integer(n)
  if n<0 or 2*n>=#w then return 0/0 end
  return read(w,n)
end
function str.codePointAt(s,n)
  local w = wide(s)
  n = integer(n)
  if n<0 or 2*n>=#w then return nil end
  return pair(w,n)
end
function str.at(s,n)
  n=integer(n)
  return str.index(s,n<0 and str.length(s)+n or n)
end
function str.compare(a,b)
  a,b=wide(a),wide(b)
  for i=1,math.min(#a,#b) do
    local d = a:byte(i)-b:byte(i)
    if d~=0 then return d end
  end
  return #a-#b
end
function str.toString(s) return s end
str.valueOf=str.toString
function str.empty() return "" end
function str.text(x)
  if type(x)=="number" then return numberText(x) end
  if x==nil then return "undefined" end
  if x==null then return "null" end
  if type(x)=="table" and not (getmetatable(x) and getmetatable(x).__tostring) then
    if x.toString~=nil or x.valueOf~=nil then error("Unsupported object conversion") end
    return "[object Object]"
  end
  return tostring(x)
end
function str.join(...)${legacy ? '\n  if select("#",...)==1 then return str.text(...) end' : ''}
  local t={}
  for i=1,select("#",...) do t[i]=str.text(select(i,...)) end
  return narrow(wide(table.concat(t)))
end
function str.concat(s,t)
  local out={s}
  for i=0,t.length-1 do out[#out+1]=t[i] end
  return narrow(wide(table.concat(out)))
end
function str.fromCharCode(...)
  local t={}
  for i=1,select("#",...) do
    local c=integer(select(i,...))
    t[i]=unit(math.abs(c)<math.huge and c%65536 or 0)
  end
  return narrow(table.concat(t))
end
function str.fromCodePoint(...)
  local t={}
  for i=1,select("#",...) do
    local c=select(i,...)
    if c<0 or c>1114111 or c%1~=0 then error("Invalid code point") end
    t[i]=utf8.char(c)
  end
  return narrow(wide(table.concat(t)))
end`
const units = unitPrelude(false)
const legacyUnits = legacyUtf8 + '\n' + unitPrelude(true)

const search = `function str.slice(s,a,b)
  local w = wide(s)
  local n = #w//2
  return narrow(part(w,relative(integer(a),n),relative(integer(b,n),n)))
end
function str.substring(s,a,b)
  local w = wide(s)
  local n = #w//2
  a,b = clip(integer(a),n),clip(integer(b,n),n)
  return narrow(part(w,math.min(a,b),math.max(a,b)))
end
function str.substr(s,a,b)
  local w = wide(s)
  local n = #w//2
  a = relative(integer(a),n)
  return narrow(part(w,a,math.min(n,a+clip(integer(b,n),n))))
end
function str.startsWith(s,q,i)
  local w,u = wide(s),wide(q)
  i = clip(integer(i),#w//2)
  return part(w,i,i+#u//2)==u
end
function str.endsWith(s,q,i)
  local w,u = wide(s),wide(q)
  i = clip(integer(i,#w//2),#w//2)
  local start = i-#u//2
  return start>=0 and part(w,start,i)==u
end
function str.indexOf(s,q,i)
  local w = wide(s)
  return find(w,wide(q),clip(integer(i),#w//2))
end
function str.includes(s,q,i) return str.indexOf(s,q,i)>=0 end
function str.lastIndexOf(s,q,i)
  local w,u=wide(s),wide(q)
  if i~=i then i=nil end
  i = clip(integer(i,#w//2),#w//2)
  for j=math.min(i,(#w-#u)//2),0,-1 do
    if part(w,j,j+#u//2)==u then return j end
  end
  return -1
end
function str.split(s,sep,limit)
  local out=array.new({length=0.0})
  if limit==nil then limit=4294967295.0
  elseif math.abs(limit)<math.huge then limit=integer(limit)%4294967296.0
  else limit=0 end
  if limit==0 then return out end
  if sep==nil then out[0],out.length=s,1.0; return out end
  local w,u=wide(s),wide(sep)
  local start,n = 0,#w//2
  while start<=n and out.length<limit do
    if #u==0 and start==n then break end
    local j=#u==0 and start+1 or find(w,u,start)
    out[out.length]=narrow(part(w,start,j<0 and n or j))
    out.length=out.length+1.0
    if j<0 then break end
    start=j+#u//2
  end
  return out
end`

const edit = `local function replace(s,pattern,repl,all)
  local w,q=wide(s),wide(pattern)
  local n=#w//2
  local out,start,pos={},0,0
  while pos<=n do
    local i=find(w,q,pos)
    if i<0 then break end
    local j=i+#q//2
    out[#out+1]=part(w,start,i)
    if type(repl)=="function" then
      out[#out+1]=wide(str.text(repl(pattern,i,s)))
    else
      local text=repl:gsub("%$([%$&'"..string.char(96).."])", function(c)
        if c=="$" then return "$" end
        if c=="&" then return pattern end
        if c=="'" then return narrow(part(w,j,n)) end
        return narrow(part(w,0,i))
      end)
      out[#out+1]=wide(text)
    end
    start,pos=j,math.max(i+1,j)
    if not all then break end
  end
  out[#out+1]=part(w,start,n)
  return narrow(table.concat(out))
end
function str.replace(s,q,r) return replace(s,q,r,false) end
function str.replaceAll(s,q,r) return replace(s,q,r,true) end
str["repeat"]=function(s,n)
  n=integer(n)
  if n<0 or n==math.huge then error("Invalid count value") end
  if #s==0 then return "" end
  return narrow(wide(s):rep(n))
end
local function pad(s,n,fill,before)
  n=integer(n)-str.length(s)
  if n<=0 or fill=="" then return s end
  local w=wide(fill or " ")
  local extra=w:rep(math.ceil(2*n/#w)):sub(1,2*n)
  return narrow(before and extra..wide(s) or wide(s)..extra)
end
function str.padStart(s,n,fill) return pad(s,n,fill,true) end
function str.padEnd(s,n,fill) return pad(s,n,fill,false) end
local function space(c)
  return c>=9 and c<=13 or c==32 or c==160 or c==5760 or c>=8192 and c<=8202 or c==8232 or c==8233 or c==8239 or c==8287 or c==12288 or c==65279
end
local function trim(s,left,right)
  local w=wide(s)
  local a,b=0,#w//2
  if left then while a<b and space(read(w,a)) do a=a+1 end end
  if right then while a<b and space(read(w,b-1)) do b=b-1 end end
  return narrow(part(w,a,b))
end
function str.trim(s) return trim(s,true,true) end
function str.trimStart(s) return trim(s,true,false) end
function str.trimEnd(s) return trim(s,false,true) end
str.trimLeft,str.trimRight=str.trimStart,str.trimEnd`

// Every division here is a length in pairs of bytes. The dividend is
// always even, including the difference of two wide string lengths.
const legacySearch = search.replaceAll('//2', '/2')
const legacyEdit = edit.replaceAll('//2', '/2')

// Generate mappings from the build host's Unicode data, only for apps using
// casing. Lua's string.upper/lower operate on individual bytes. The one default
// context-sensitive mapping, Greek final sigma, uses the neighboring cased
// characters after case-ignorable code points are skipped.
function casePrelude(lower: boolean, upper: boolean, legacy: boolean): string {
  const lowerMap: string[] = []
  const upperMap: string[] = []
  const cased: number[] = []
  const ignored: number[] = []
  function appendRange(t: number[], cp: number) {
    if (t.at(-1) === cp - 1) t[t.length - 1] = cp
    else t.push(cp, cp)
  }
  for (let cp = 0; cp <= 0x10ffff; cp++) {
    const c = String.fromCodePoint(cp)
    if (lower) {
      const mapped = c.toLowerCase()
      if (mapped !== c) lowerMap.push('[' + cp + ']="' + mapped + '"')
      if (/\p{Cased}/u.test(c)) appendRange(cased, cp)
      if (/\p{Case_Ignorable}/u.test(c)) appendRange(ignored, cp)
    }
    if (upper) {
      const mapped = c.toUpperCase()
      if (mapped !== c) upperMap.push('[' + cp + ']="' + mapped + '"')
    }
  }
  const lines: string[] = []
  if (upper)
    lines.push(`local upperMap={${upperMap.join(',')}}
function str.toUpperCase(s)
  local t={}
  for _,c in utf8.codes(s,true) do t[#t+1]=upperMap[c] or utf8.char(c) end
  return table.concat(t)
end`)
  if (lower)
    lines.push(`local lowerMap={${lowerMap.join(',')}}
local cased={${cased.join(',')}}
local ignored={${ignored.join(',')}}
local function contains(ranges,c)
  local a,b=1,#ranges${legacy ? '/' : '//'}2
  while a<=b do
    local mid=${legacy ? 'math.floor((a+b)/2)' : '(a+b)//2'}
    if c<ranges[2*mid-1] then b=mid-1
    elseif c>ranges[2*mid] then a=mid+1
    else return true end
  end
  return false
end
local function neighboringCase(t,i,step)
  i=i+step
  while t[i] and contains(ignored,t[i]) do i=i+step end
  return t[i] and contains(cased,t[i])
end
function str.toLowerCase(s)
  local t,out={},{}
  for _,c in utf8.codes(s,true) do t[#t+1]=c end
  for i,c in ipairs(t) do
    if c==931 and neighboringCase(t,i,-1) and not neighboringCase(t,i,1) then out[i]="ς"
    else out[i]=lowerMap[c] or utf8.char(c) end
  end
  return table.concat(out)
end`)
  return lines.join('\n')
}

function* operations(bodies: readonly IrBody[]) {
  for (const body of bodies) for (const block of body.blocks.values()) yield* block.operations
}

export function needsNumberText(bodies: readonly IrBody[]): boolean {
  for (const op of operations(bodies)) {
    if (op.kind === 'compute' && joins(op) && op.operands.some((p) => numeric(p.representation) || !primitive(p.representation)))
      return true
    if (op.kind === 'call' && constructor(op.callee.representation) && op.arguments.some((p) => numeric(p.representation))) return true
  }
  return false
}

export function stringPreludeFor(
  bodies: readonly IrBody[],
  usesArrays = false,
  legacy = false,
  directSpans: Set<IrOperation>,
  scriptBindings?: ReadonlyMap<DeclarationId, string>
): string[] {
  let needed = usesArrays
  const names = new Set<string>()
  for (const body of bodies) {
    const keys = new Map<IrValueId, string>()
    // A type assertion can hide a non-string value. Elide coercion only
    // for a literal SSA value or a read immediately following its store.
    // A host can intercept writes through a script global.
    for (const block of body.blocks.values()) {
      let previous: IrOperation | undefined
      const literalReads = new Set<IrValueId>()
      for (const op of block.operations) {
        if (op.kind === 'constant' && op.literal === 'string') keys.set(op.result.id, op.text)
        if (
          op.kind === 'binding-read' &&
          previous?.kind === 'binding-write' &&
          previous.declaration === op.declaration &&
          !scriptBindings?.has(op.declaration) &&
          !previous.conversionRecipes?.length &&
          keys.has(previous.value.value)
        )
          literalReads.add(op.result.id)
        if (op.kind === 'compute' && op.form === 'template' && op.operands.length === 1) {
          const span = op.operands[0]!
          if (span.representation.kind === 'string' && (keys.has(span.value) || literalReads.has(span.value))) directSpans.add(op)
        }
        previous = op
      }
    }
    for (const op of operations([body])) {
      if (
        op.kind === 'get' &&
        (op.receiver.representation.kind === 'string' ||
          stringOrArray(op.receiver.representation) ||
          commonStringNumberMethod(op.receiver.representation, keys.get(op.key.value)))
      ) {
        needed = true
        const name = keys.get(op.key.value)
        if (name !== undefined) names.add(name)
      }
      if (op.kind === 'binding-read' && constructor(op.result.representation)) needed = true
      if (
        op.kind === 'compute' &&
        !directSpans.has(op) &&
        (joins(op) || (op.form === 'binary' && op.operands[0]?.representation.kind === 'string'))
      )
        needed = true
    }
  }
  if (!needed) return []
  const result = [legacy ? legacyUnits : units]
  if (
    ['slice', 'substring', 'substr', 'startsWith', 'endsWith', 'includes', 'indexOf', 'lastIndexOf', 'split'].some((name) =>
      names.has(name)
    )
  )
    result.push(legacy ? legacySearch : search)
  if (
    ['replace', 'replaceAll', 'repeat', 'padStart', 'padEnd', 'trim', 'trimStart', 'trimEnd', 'trimLeft', 'trimRight'].some((name) =>
      names.has(name)
    )
  )
    result.push(legacy ? legacyEdit : edit)
  const lower = names.has('toLowerCase'),
    upper = names.has('toUpperCase')
  if (lower || upper) result.push(casePrelude(lower, upper, legacy))
  return result
}
