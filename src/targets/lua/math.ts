import { bodyValueOriginsOf } from '../../ir/facts.js'
import { coercionTargetOf, type ConversionCensus } from '../../conversion/nodes.js'
import type { SlotHook } from '../../projection/slots.js'
import type { DeclarationId } from '../../identity/ids.js'
import type { IrBody, IrOperand, IrOperation } from '../../ir/model.js'
import type { BindingPlacement, BindingStorage } from '../../projection/bindings.js'
import type { Representation } from '../../representation/model.js'
import {
  commonStringNumberMethod,
  dynamicNumberAddition,
  numeric,
  numericInput,
  presentReceiver,
  stringNumberUnion,
  wordPrelude
} from './operators.js'

export const mathProtocols = ['Math@1', 'NumberConstructor@1']
export const mathHelpers: string[] = []
export const mathProperties = ['native-handle:get:false', 'scalar:get:false']
export const mathRepresentation = (r: Representation) =>
  r.kind === 'native-handle' && r.version === 1 && (r.protocol === 'Math' || r.protocol === 'NumberConstructor')

// Find the shortest precision which round trips through a binary64, then
// place the point using ECMAScript's cutoffs rather than printf's.
export const numberTextPrelude = [
  `local function numberText(x)
  if x ~= x then return "NaN" end
  if x == 0 then return "0" end
  if x < 0 then return "-" .. numberText(-x) end
  if x == math.huge then return "Infinity" end
  if x < 1e16 and x % 1 == 0 then return string.format("%.0f",x) end
  local s
  for i = 0,16 do
    s = string.format("%." .. i .. "e",x)
    if tonumber(s) == x then break end
  end
  local a,b = s:match("^(.-)e(.*)$")
  local n = tonumber(b)
  if n >= 21 or n < -6 then return a .. "e" .. (n >= 0 and "+" or "") .. n end
  local digits = a:gsub("%.","")
  if n < 0 then return "0." .. string.rep("0",-1-n) .. digits end
  if #digits <= n+1 then return digits .. string.rep("0",n+1-#digits) end
  return digits:sub(1,n+1) .. "." .. digits:sub(n+2)
end`
]

// Intermediates entering from the Lua host can be integers. Coerce before
// negation, absolute value and shifts so Lua integer overflow cannot leak.
const mathMembers: Record<string, string> = {
  E: String(Math.E),
  LN10: String(Math.LN10),
  LN2: String(Math.LN2),
  LOG10E: String(Math.LOG10E),
  LOG2E: String(Math.LOG2E),
  PI: String(Math.PI),
  SQRT1_2: String(Math.SQRT1_2),
  SQRT2: String(Math.SQRT2),
  abs: 'function(x) return math.abs(x*1.0) end',
  acos: 'math.acos',
  asin: 'math.asin',
  atan: 'function(x) return math.atan(x) end',
  atan2: 'function(y,x) return math.atan(y,x) end',
  ceil: 'function(x) if x <= 0 and x > -1 then return x*0.0 end return math.ceil(x)*1.0 end',
  floor: 'function(x) if x==0 then return x end return math.floor(x)*1.0 end',
  trunc: 'function(x) if math.abs(x)<1 then return x*0.0 end return math.modf(x)*1.0 end',
  round: `function(x)
    if x >= -0.5 and x <= 0 then return x*0.0 end
    if math.abs(x) >= 4503599627370496.0 then return x end
    local f = math.floor(x)*1.0
    return x >= f+0.5 and f+1.0 or f
  end`,
  sign: 'function(x) if x == 0 or x ~= x then return x end return x < 0 and -1.0 or 1.0 end',
  cos: 'math.cos',
  sin: 'math.sin',
  tan: 'math.tan',
  exp: 'math.exp',
  sqrt: 'math.sqrt',
  random: 'math.random',
  log: 'function(x) return math.log(x) end',
  log2: 'function(x) return math.log(x,2) end',
  log10: 'function(x) return math.log(x,10) end',
  log1p: `function(x)
    if x == math.huge or x == -1 then return x == -1 and -math.huge or x end
    local y = 1.0+x
    if y == 1.0 then return x end
    return math.log(y) * (x / (y-1.0))
  end`,
  expm1: `function(x)
    local y = math.exp(x)
    if y == 1 then return x end
    if math.abs(x) > 0.5 then return y-1.0 end
    return (y-1.0)*x/math.log(y)
  end`,
  pow: 'function(x,y) if math.abs(x)==1 and not (math.abs(y)<math.huge) then return 0/0 end return x^y end',
  cbrt: `function(x)
    if x == 0 or math.abs(x) == math.huge then return x end
    local t = math.abs(x)^(1/3)
    t = (2*t+math.abs(x)/t/t)/3
    return x < 0 and -t or t
  end`,
  cosh: 'function(x) local y = math.exp(math.abs(x)/2); return (y/2)*y + 0.5/y/y end',
  sinh: `function(x)
    local a = math.abs(x)
    if a < 1e-8 then return x end
    local y = math.exp(a/2)
    local v = (y/2)*y - 0.5/y/y
    return x < 0 and -v or v
  end`,
  tanh: `function(x)
    if math.abs(x) < 1e-8 then return x end
    local y = math.exp(-2*math.abs(x))
    return (x < 0 and -1 or 1)*(1-y)/(1+y)
  end`,
  acosh:
    'function(x) if x<1 then return 0/0 elseif x>1e150 then return math.log(x)+math.log(2) end return math.log(x+math.sqrt((x-1)*(x+1))) end',
  asinh: `function(x)
    local a = math.abs(x)
    if a < 1e-8 then return x end
    local t = a>1e150 and math.log(a)+math.log(2) or math.log(a+math.sqrt(a*a+1))
    return x < 0 and -t or t
  end`,
  atanh: 'function(x) if math.abs(x)<1e-8 then return x end return 0.5*math.log((1.0+x)/(1.0-x)) end',
  clz32: `function(x)
    if not (math.abs(x) < math.huge) then return 32.0 end
    local n = math.modf(x) % 4294967296.0
    local bits = 32.0
    while n >= 1 do bits = bits-1.0; n = n/2 end
    return bits
  end`,
  imul: `function(a,b)
    if not (math.abs(a)<math.huge and math.abs(b)<math.huge) then return 0.0 end
    local x,y = math.modf(a)%4294967296.0,math.modf(b)%4294967296.0
    local lo = x%65536.0
    local v = lo*y+(x-lo)*(y%65536.0)
    return (v+2147483648.0)%4294967296.0-2147483648.0
  end`,
  fround: 'function(x) return (string.unpack("f",string.pack("f",x))) end',
  hypot: `function(...)
    local a = ...
    local packed = type(a)=="table"
    local n = packed and a.length or select("#",...)
    local scale, sum, nan = 0.0,0.0,false
    for i=1,n do
      local term
      if packed then term=a[i-1] else term=select(i,...) end
      local x = term==nil and 0/0 or math.abs(term*1.0)
      if x == math.huge then return x end
      if x ~= x then nan = true
      elseif x > scale then sum = 1+sum*(scale/x)^2; scale=x
      elseif x>0 then sum = sum+(x/scale)^2 end
    end
    if nan then return 0/0 end
    return scale*math.sqrt(sum)
  end`,
  max: extremum(true),
  min: extremum(false)
}

function extremum(max: boolean) {
  return `function(...)
    local a = ...
    local packed = type(a) == "table"
    local n = packed and a.length or select("#",...)
    local best = ${max ? '-' : ''}math.huge
    for i = 1,n do
      local x
      if packed then x = a[i-1] else x = select(i,...) end
      if x == nil or x ~= x then return 0/0 end
      if x ${max ? '>' : '<'} best or (x == 0 and best == 0 and 1/x ${max ? '>' : '<'} 0) then best = x end
    end
    return best
  end`
}

const numberMembers: Record<string, string> = {
  MAX_VALUE: String(Number.MAX_VALUE),
  MIN_VALUE: String(Number.MIN_VALUE),
  EPSILON: String(Number.EPSILON),
  MAX_SAFE_INTEGER: '9007199254740991.0',
  MIN_SAFE_INTEGER: '-9007199254740991.0',
  POSITIVE_INFINITY: 'math.huge',
  NEGATIVE_INFINITY: '-math.huge',
  NaN: '0/0',
  isNaN: 'function(x) return x~=x end',
  isFinite: 'function(x) return type(x)=="number" and math.abs(x*1.0)<math.huge end',
  isSafeInteger: 'function(x) return type(x)=="number" and math.abs(x*1.0)<=9007199254740991.0 and x%1==0 end',
  isInteger: 'function(x) return type(x)=="number" and x%1==0 end',
  parseFloat: 'function(s) return (decimalPrefix(trimNumber(s))) end',
  parseInt: `function(s,radix)
    s = trimNumber(s)
    local sign = s:sub(1,1) == "-" and -1.0 or 1.0
    s = s:gsub("^[+-]","")
    local base = radix or 0
    base = math.abs(base)<math.huge and math.modf(base)%4294967296.0 or 0
    if base ~= 0 and (base < 2 or base > 36) then return 0/0 end
    if (base == 0 or base == 16) and s:find("^0[xX]") then base=16; s=s:sub(3) end
    if base == 0 then base=10 end
    return sign*readDigits(s,base,false)
  end`
}

// tonumber accepts non-ECMAScript hexadecimal floats and wraps integer hex
// inputs. Validate the token before delegating the decimal rounding step.
const numericParsers = `local function trimNumber(s)
  local function ws(i)
    local cp = utf8.codepoint(s,i,i,true)
    return (cp>=9 and cp<=13) or cp==32 or cp==160 or cp==5760 or (cp>=8192 and cp<=8202)
      or cp==8232 or cp==8233 or cp==8239 or cp==8287 or cp==12288 or cp==65279
  end
  local a,b = 1,#s
  while a<=b and ws(a) do a=utf8.offset(s,2,a) end
  while b>=a and ws(utf8.offset(s,0,b)) do b=utf8.offset(s,0,b)-1 end
  return s:sub(a,b)
end
local function readDigits(s,base,strict)
  local v,n = 0.0,0
  for i=1,#s do
    local c = s:byte(i)
    local d = c>=48 and c<=57 and c-48 or c>=65 and c<=90 and c-55 or c>=97 and c<=122 and c-87 or 36
    if d>=base then break end
    v,n = v*base+d,i
  end
  if n==0 or (strict and n<#s) then return 0/0 end
  if base==10 then return tonumber(s:sub(1,n).."e0") end
  return v
end
local function decimalPrefix(s)
  local inf = s:match("^[+-]?Infinity")
  if inf then return inf:sub(1,1)=="-" and -math.huge or math.huge, #inf end
  local m = s:match("^[+-]?%d+%.?%d*") or s:match("^[+-]?%.%d+")
  if not m then return 0/0,0 end
  local e = s:sub(#m+1):match("^[eE][+-]?%d+") or ""
  return tonumber(m..(e=="" and "e0" or e)), #m+#e
end
local function numberFrom(...)
  if select("#",...) == 0 then return 0.0 end
  local v = ...
  if type(v)=="number" then return v*1.0 end
  if type(v)=="boolean" then return v and 1.0 or 0.0 end
  if v==nil then return 0/0 end
  if v==null then return 0.0 end
  if type(v)=="table" then
    if v.valueOf~=nil or v.toString~=nil then error("unsupported numeric object conversion") end
    return 0/0
  end
  local s = trimNumber(v)
  if s=="" then return 0.0 end
  local base = ({["0x"]=16,["0o"]=8,["0b"]=2})[s:sub(1,2):lower()]
  if base then return readDigits(s:sub(3),base,true) end
  local x,n = decimalPrefix(s)
  if n==#s then return x end
  return 0/0
end`

const numberMethods: Record<string, string> = {
  valueOf: 'function(x) return x end',
  toString: `function(x,radix)
    local base = integerArg(radix,10,2,36)
    if base==10 or not (math.abs(x)<math.huge) or x==0 then return numberText(x) end
    local alphabet = "0123456789abcdefghijklmnopqrstuvwxyz"
    local function digit(n) return alphabet:sub(n+1,n+1) end
    local whole,part = math.modf(math.abs(x*1.0))
    local text = ""
    repeat
      text = digit(whole%base)..text
      whole = math.floor(whole/base)*1.0
    until whole == 0
    if part~=0 then
      text = text.."."
      local ulp = 2.0^(math.floor(math.log(math.abs(x),2))-53)
      repeat
        part=part*base
        ulp=ulp*base
        text=text..digit(math.floor(part))
        part=part%1
      until part==0 or part<=ulp or #text>1100
    end
    return (x<0 and "-" or "")..text
  end`,
  toFixed: `function(x,f)
    f = integerArg(f,0,0,100)
    if not (math.abs(x)<1e21) then return numberText(x) end
    local digits,pos = exactDecimal(x)
    local n = pos + f
    if n < 0 then digits="0"
    else digits=roundDigits(digits,n) end
    digits = string.rep("0",math.max(0,f+1-#digits))..digits
    if f>0 then digits=digits:sub(1,-f-1).."."..digits:sub(-f) end
    return (x<0 and "-" or "")..digits
  end`,
  toExponential: `function(x,f)
    if not (math.abs(x)<math.huge) then return numberText(x) end
    if f==nil then
      if x==0 then return "0e+0" end
      for i=0,16 do
        local s=string.format("%."..i.."e",x)
        if tonumber(s)==x then return (s:gsub("e([+-])0+([0-9])","e%1%2")) end
      end
    end
    return precisionText(x,integerArg(f,0,0,100)+1,true)
  end`,
  toPrecision: `function(x,p)
    if p==nil or not (math.abs(x)<math.huge) then return numberText(x) end
    return precisionText(x,integerArg(p,1,1,100),false)
  end`
}

const integerArg = `local function integerArg(x,default,lo,hi)
  if x==nil then return default end
  x=x==x and math.modf(x) or 0
  if x<lo or x>hi then error("RangeError: number argument out of range") end
  return x
end`

// Fixed precision needs ties rounded away from zero, and must use the
// actual binary64 value (1.005 is below the decimal halfway point).
// Each binary denominator factor of 2 trades for 5 and a decimal place.
const decimalFormatting = `local function exactDecimal(x)
  if x==0 then return "0",1 end
  local n = math.abs(x*1.0)
  local scale=0
  while n%1~=0 do n=n*2; scale=scale+1 end
  local s=string.format("%.0f",n)
  for _=1,scale do
    local carry,t=0,{}
    for i=#s,1,-1 do
      local v=(s:byte(i)-48)*5+carry
      t[i]=string.char(48+v%10)
      carry=math.floor(v/10)
    end
    s=(carry>0 and tostring(carry) or "")..table.concat(t)
  end
  return s,#s-scale
end
local function roundDigits(s,n)
  if n>=#s then return s..string.rep("0",n-#s) end
  if s:byte(n+1)<53 then return s:sub(1,n) end
  local i=n
  while i>0 and s:byte(i)==57 do i=i-1 end
  local head=i==0 and "1" or s:sub(1,i-1)..string.char(s:byte(i)+1)
  return head..string.rep("0",n-i)
end
local function precisionText(x,p,force)
  local digits,pos = exactDecimal(x)
  digits=roundDigits(digits,p)
  if #digits>p then pos=pos+1; digits=digits:sub(1,p) end
  local sign=x<0 and "-" or ""
  if force or pos>p or pos< -5 then
    local exp=pos-1
    return sign..digits:sub(1,1)..(p>1 and "."..digits:sub(2) or "").."e"..(exp>=0 and "+" or "")..exp
  end
  if pos<=0 then return sign.."0."..string.rep("0",-pos)..digits end
  return sign..digits:sub(1,pos)..(pos<p and "."..digits:sub(pos+1) or "")
end`

export const mathInvocations = [
  ...Object.keys(mathMembers).map((name) => 'Math.' + name),
  ...Object.keys(numberMembers).map((name) => 'NumberConstructor.' + name)
]

export const numericUpdateSlot: SlotHook = ({ carrierOf }, op, arg) => {
  // The prefix form folds ToNumeric into the update. The postfix form
  // publishes its own ToNumeric operation before the update.
  if (op.family === 'computation' && op.form === 'update' && arg.role === 'operand') {
    const source = carrierOf(op, arg)
    if (source?.kind === 'dynamic' && source.reason === 'declared-any-never-narrowed')
      return { kind: 'coerce', operation: 'ToNumber', representation: coercionTargetOf('ToNumber') }
  }
  return null
}

export function toNumberConversion(op: IrOperation, conversions: ConversionCensus) {
  if (op.kind !== 'convert') return false
  const capability = conversions.nodeById(op.conversionUse)?.capability
  return capability?.kind === 'coercion' && capability.operation === 'ToNumber' && capability.materializer.id === 'lua-to-number'
}

const globals = (s?: BindingStorage) => {
  if (s?.kind === 'host-class' && s.linkageName === 'Number') return 'jsNumber'
  if (s?.kind === 'host-singleton' && s.linkageName === 'Math') return 'jsMath'
  if (s?.kind === 'host-constant') {
    if (s.linkageName === 'Infinity') return 'math.huge'
    if (s.linkageName === 'NaN') return '(0/0)'
  }
  if (s?.kind === 'host-function' && ['parseFloat', 'parseInt', 'isNaN', 'isFinite'].includes(s.linkageName))
    return 'jsNumber.' + s.linkageName
  return null
}

const numberConstructor = (r: Representation) => r.kind === 'native-handle' && r.protocol === 'NumberConstructor' && r.version === 1
export const mathNeedsNumberText = (bodies: readonly IrBody[]) =>
  bodies.some((body) =>
    [...body.blocks.values()].some((block) =>
      block.operations.some(
        (op) =>
          dynamicNumberAddition(op) ||
          (op.kind === 'get' && (numeric(op.receiver.representation) || stringNumberUnion(op.receiver.representation)))
      )
    )
  )

export function mathPreludeFor(
  bodies: readonly IrBody[],
  placements: ReadonlyMap<DeclarationId, BindingPlacement>,
  refuse: (s: string) => never,
  conversions: ConversionCensus,
  languageVersion?: string
): string[] {
  const builtins = new Set<string>()
  const constants = new Map<string, string>()
  let words = false,
    parsing = false,
    dynamicPair = false,
    dynamicNumeric = false
  for (const body of bodies) {
    const ordinary = bodyValueOriginsOf(body).emptyOrdinaryLiterals
    for (const block of body.blocks.values())
      for (const op of block.operations) {
        if (op.kind === 'constant' && op.literal === 'string') constants.set(op.result.id, op.text)
      }
    for (const block of body.blocks.values())
      for (const op of block.operations) {
        if (op.kind === 'compute' && ['~', '&', '|', '^', '<<', '>>', '>>>'].includes(op.operator)) words = true
        if (op.kind === 'binding-read') {
          const name = globals(placements.get(op.declaration)?.storage)
          if (name) builtins.add(name)
        }
        if (op.kind === 'get') {
          const name = constants.get(op.key.value)
          if (!name) continue
          const r = op.receiver.representation
          if (mathRepresentation(r)) builtins.add((numberConstructor(r) ? 'jsNumber.' : 'jsMath.') + name)
          if (numeric(r) || commonStringNumberMethod(r, name)) builtins.add('jsProto.' + name)
        }
        // An empty tuple and an empty object share a record layout but
        // ToNumber([]) is zero. Only accept proven ordinary allocations.
        const operand =
          op.kind === 'convert' && toNumberConversion(op, conversions)
            ? op.source
            : op.kind === 'call' && numberConstructor(op.callee.representation)
              ? op.arguments[0]
              : undefined
        if (operand?.representation.kind === 'record' && !ordinary.has(operand.value)) refuse('unproven object conversion to number')
        if (op.kind === 'compute' && dynamicNumberAddition(op) && op.operands.every((p) => p.representation.kind === 'dynamic'))
          dynamicPair = true
        if (
          dynamicNumberAddition(op) ||
          operand?.representation.kind === 'dynamic' ||
          (op.kind === 'compute' && op.form === 'unary' && op.operator === 'ToNumeric' && op.operands[0]?.representation.kind === 'dynamic')
        )
          dynamicNumeric = true
        if (operand || (op.kind === 'call' && numberConstructor(op.callee.representation))) parsing = true
      }
  }
  const lines: string[] = []
  if (words) lines.push(wordPrelude)
  if (parsing || dynamicNumeric || builtins.has('jsNumber.parseInt') || builtins.has('jsNumber.parseFloat')) lines.push(numericParsers)
  if (dynamicNumeric)
    lines.push(`local function numericPrimitive(v)
  if v~=nil and v~=null and type(v)~="string" and type(v)~="number" and type(v)~="boolean" then error("Unsupported numeric object conversion",0) end
  return numberFrom(v)
end`)
  if (dynamicPair)
    lines.push(`local function additionText(v)
  if v==nil then return "undefined" end
  if v==null then return "null" end
  if type(v)=="number" then return numberText(v) end
  if type(v)=="string" or type(v)=="boolean" then return tostring(v) end
  error("Unsupported string object conversion",0)
end`)
  if (Object.keys(numberMethods).some((k) => builtins.has('jsProto.' + k))) lines.push(integerArg)
  if (['toFixed', 'toPrecision', 'toExponential'].some((k) => builtins.has('jsProto.' + k))) lines.push(decimalFormatting)
  for (const [namespace, members] of [
    ['jsMath', mathMembers],
    ['jsNumber', numberMembers],
    ['jsProto', numberMethods]
  ] as const) {
    if (!builtins.has(namespace) && ![...builtins].some((n) => n.startsWith(namespace + '.'))) continue
    lines.push('local ' + namespace + ' = {}')
    for (const [name, expression] of Object.entries(members)) {
      if (!builtins.has(namespace + '.' + name)) continue
      // Lua 5.1 and 5.2 accept and discard a second math.atan argument.
      // A compatible chunk can run on a newer VM without math.atan2, too.
      if (namespace === 'jsMath' && name === 'atan2' && languageVersion && !['5.3', '5.4', '5.5'].includes(languageVersion))
        lines.push('if math.atan2 then jsMath.atan2 = function(y,x) return math.atan2(y,x) end else jsMath.atan2 = ' + expression + ' end')
      else lines.push(namespace + '.' + name + ' = ' + expression)
    }
  }
  return lines
}

export function emitMath(
  op: IrOperation,
  value: (operand: IrOperand) => string,
  key: (operand: IrOperand) => string | undefined,
  put: (expr: string) => void,
  lines: string[],
  refuse: (s: string) => never,
  storage: BindingStorage | undefined
): boolean {
  if (op.kind === 'binding-read') {
    const name = globals(storage)
    if (!name) return false
    put(name)
    return true
  }
  if (op.kind === 'get') {
    const rep = op.receiver.representation
    const name = key(op.key)
    if (mathRepresentation(rep)) {
      if (!name || !Object.hasOwn(numberConstructor(rep) ? numberMembers : mathMembers, name))
        return refuse('unsupported numeric member ' + name)
      put(value(op.receiver) + '.' + name)
      return true
    }
    if (numeric(rep) && name && Object.hasOwn(numberMethods, name)) {
      put('jsProto.' + name)
      return true
    }
    return false
  }
  if (op.kind !== 'call' || op.receiver || op.target) return false
  const args = op.arguments.map(value)
  let fn = value(op.callee)
  if (numberConstructor(op.callee.representation)) {
    if (op.arguments.some((a) => !numericInput(a.representation))) return refuse('unsupported Number argument')
    fn = 'numberFrom'
  } else if (op.numericRestHostCall?.protocol === 'Math') {
    // The host may receive individual numeric operands or one borrowed
    // array. Neither shape is the generic JS rest-parameter calling ABI.
    if (!['min', 'max', 'hypot'].includes(op.numericRestHostCall.member)) return refuse('unknown numeric rest method')
  } else if (op.thisArgument && presentReceiver(op.thisArgument.representation, numeric)) {
    args.unshift(value(op.thisArgument))
  } else if (!op.thisArgument || !mathRepresentation(op.thisArgument.representation)) return false
  const invocation = fn + '(' + args.join(',') + ')'
  if (op.result) put(invocation)
  else lines.push(invocation)
  return true
}
