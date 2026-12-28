import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import test from 'node:test'
import { compile } from '../dist/compiler.js'

const entry = resolve(import.meta.dirname, 'lua-math.ts')
const encode = (x) => (typeof x === 'number' ? { n: Object.is(x, -0) ? '-0' : String(x) } : x)
const runner = `
import sys,json,math
from lupa.lua54 import LuaRuntime

def decode(v):
    return float(v['n']) if isinstance(v,dict) else v

source,cases=json.load(sys.stdin)
view=LuaRuntime().execute(source).create()
for name,inputs,expected,approx in cases:
    args=list(map(decode,inputs))
    expected=decode(expected)
    actual=view[name](view,*args)
    if type(expected)==float:
        assert type(actual) in (float,int), (name,args,actual)
        if expected==0:
            ok=actual==0 and math.copysign(1,actual)==math.copysign(1,expected)
        elif math.isnan(expected):
            ok=math.isnan(actual)
        elif approx:
            ok=math.isclose(actual,expected,rel_tol=3e-15)
        else:
            ok=actual==expected
    else:
        ok=type(actual)==type(expected) and actual==expected
    assert ok,(name,args,actual,expected)
for _ in range(10):
    assert 0<=view.random(view)<1
for field, n in [('fixed',101),('precision',0),('exponential',-1),('base',37)]:
    try:
        view[field](view,1.0,n)
    except Exception as e:
        assert 'RangeError' in str(e)
    else:
        raise AssertionError(field)
print(len(cases))
`

test('Lua Math and Number builtins match JavaScript on ordinary and exceptional inputs', () => {
  const members = ['random() {return Math.random()}']
  const cases = []
  function add(name, params, expr, inputs, expected, approx = false) {
    members.push(`${name}(${params}) { return ${expr} }`)
    for (const args of inputs) cases.push([name, args.map(encode), encode(expected(...args)), approx])
  }
  const single = 'x:number',
    pair = 'x:number,y:number'
  const values = [-0, 0, -0.5, -1.5, 1.5, 0.49999999999999994, 1, -1, 2.1, 1e-14, -1e-14, NaN, Infinity, -Infinity, 2 ** 32 + 3, 1e20].map(
    (v) => [v]
  )
  for (const fn of [
    'abs',
    'ceil',
    'floor',
    'round',
    'sign',
    'trunc',
    'clz32',
    'fround',
    'acos',
    'asin',
    'atan',
    'acosh',
    'asinh',
    'atanh',
    'cbrt',
    'sin',
    'cos',
    'tan',
    'sinh',
    'cosh',
    'tanh',
    'exp',
    'expm1',
    'log',
    'log1p',
    'log2',
    'log10',
    'sqrt'
  ])
    add(fn, single, `Math.${fn}(x)`, values, Math[fn], !['abs', 'ceil', 'floor', 'round', 'sign', 'trunc', 'clz32', 'fround'].includes(fn))
  for (const fn of ['max', 'min', 'hypot', 'pow', 'atan2', 'imul'])
    add(
      fn,
      pair,
      `Math.${fn}(x,y)`,
      [
        [0, -0],
        [-0, 0],
        [-0, -1],
        [5, 12],
        [-3, 7],
        [1, NaN],
        [Infinity, NaN],
        [-1, Infinity],
        [4294967295, 3],
        [1e300, 1e300]
      ],
      Math[fn],
      ['atan2', 'hypot', 'pow'].includes(fn)
    )
  for (const n of ['PI', 'E', 'LN10', 'LN2', 'LOG10E', 'LOG2E', 'SQRT1_2', 'SQRT2']) add(n, '', `Math.${n}`, [[]], () => Math[n])
  for (const n of [
    'EPSILON',
    'MAX_VALUE',
    'MIN_VALUE',
    'MIN_SAFE_INTEGER',
    'MAX_SAFE_INTEGER',
    'NaN',
    'NEGATIVE_INFINITY',
    'POSITIVE_INFINITY'
  ])
    add(n, '', `Number.${n}`, [[]], () => Number[n])
  for (const name of ['isInteger', 'isNaN', 'isSafeInteger', 'isFinite']) add(name, single, `Number.${name}(x)`, values, Number[name])
  const text = [
    '',
    '1.2e3',
    '1.e2',
    '1e+',
    '1e-2px',
    '0x10',
    '-0x10',
    '123abc',
    '\u00a0 -0 \ufeff',
    'Infinity',
    '+Infinityx',
    '0b11',
    '0o7',
    '-3.75',
    'NaN',
    '.9',
    '01',
    '00.1.2'
  ].map((s) => [s])
  for (const name of ['parseFloat', 'parseInt']) {
    add(name, 's:string', `Number.${name}(s)`, text, Number[name])
    add('global' + name, 's:string', `${name}(s)`, text, Number[name])
  }
  add('from', 's:string', 'Number(s)', text, Number)
  add('positive', 's:string', '+s', text, (s) => +s)
  add('negative', 's:string', '-s', text, (s) => -s)
  add('overflowLiteral', '', '1e309', [[]], () => Infinity)
  add('nullNumber', '', 'Number(null)', [[]], () => 0)
  add('undefinedNumber', '', 'Number(undefined)', [[]], () => NaN)
  add('objectNumber', '', 'Number({})', [[]], () => NaN)
  add('optionalNumber', 'n?:number', 'n?.toString()', [[42], []], (n) => n?.toString())
  for (const [name, fn] of [
    ['isFinite', isFinite],
    ['isNaN', isNaN]
  ]) {
    add(name + 'Text', 's:string', name + '(s as any)', text, fn)
    add(name + 'Boolean', 'b:boolean', name + '(b as any)', [[true], [false]], fn)
    add(name + 'Object', '', name + '({} as any)', [[]], () => fn({}))
    add(name + 'StrictText', 's:string', 'Number.' + name + '(s as any)', text, Number[name])
  }
  add('globalFinite', single, 'isFinite(x)', values, isFinite)
  add('globalNaN', single, 'isNaN(x)', values, isNaN)
  add('empty', '', 'Number()', [[]], Number)
  add('globalInfinity', '', 'Infinity', [[]], () => Infinity)
  add('globalNotNumber', '', 'NaN', [[]], () => NaN)
  add(
    'radix',
    's:string,r:number',
    'Number.parseInt(s,r)',
    [
      ['1010', 2],
      ['0xFF', 16],
      ['  -0xFFg', 16],
      ['zzz', 36],
      ['111', 1],
      ['aaaa', 2]
    ],
    Number.parseInt
  )
  add('decimal', single, 'x.toString()', values.concat([[1e-7], [1e21], [Number.MIN_VALUE], [0.00123456789]]), (x) => String(x))
  add(
    'base',
    pair,
    'x.toString(y)',
    [
      [255, 16],
      [123, 2],
      [-15, 8],
      [123.5, 16],
      [1e21, 10]
    ],
    (x, y) => x.toString(y)
  )
  for (const [name, fn] of [
    ['fixed', 'toFixed'],
    ['precision', 'toPrecision'],
    ['exponential', 'toExponential']
  ]) {
    add(
      name,
      pair,
      `x.${fn}(y)`,
      [
        [2.5, 1],
        [9.9999, 2],
        [0.000099999, 2],
        [0, 2],
        [1, 4],
        [1.005, 2],
        [-1.25, 1],
        [1.25, 1],
        [1e-8, 3],
        [1e22, 3],
        [NaN, 3],
        [Infinity, 1],
        [1.5, 100]
      ],
      (x, y) => x[fn](y)
    )
  }
  add(
    'spreadMax',
    pair,
    'Math.max(...[x,y])',
    [
      [4, 6],
      [-8, -5],
      [NaN, 1]
    ],
    Math.max
  )
  add('emptyHypot', '', 'Math.hypot()', [[]], Math.hypot)
  add('emptyMin', '', 'Math.min()', [[]], Math.min)
  add('emptyMax', '', 'Math.max()', [[]], Math.max)
  add('scope', single, 'x+1', [[7]], (x) => x + 1)
  const source = `class Calculations { ${members.join('\n')} } new Calculations()`
  const result = compile({ target: 'lua', projectFileName: null, rootFileNames: [entry], sourceOverlay: new Map([[entry, source]]) })
  assert.ok(result.luaSource, JSON.stringify([result.refusals.slice(0, 5), result.diagnostics.diagnostics.slice(0, 2)]))
  assert.equal(result.dynamicFallback.valueCount, 0)
  const checked = execFileSync('uv', ['run', '--no-project', '--with', 'lupa==2.9', 'python', '-I', '-c', runner], {
    input: JSON.stringify([result.luaSource, cases]),
    encoding: 'utf8'
  })
  assert.equal(+checked, cases.length)
})

test('A local numeric signature keeps its checked argument slot when it shadows a global predicate', () => {
  const source = 'export function test(){ function isFinite(n:number){ return n===1 } return isFinite("1" as any) }'
  const result = compile({ target: 'lua', projectFileName: null, rootFileNames: [entry], sourceOverlay: new Map([[entry, source]]) })
  assert.equal(result.luaSource, undefined)
  assert.ok(result.refusals.some((r) => r.key === 'conversion:string->scalar(number)'))
})

test('An erased object parameter cannot certify the numeric conversion of an ordinary object literal', () => {
  const source = 'export function test(o:{}){return Number(o)}'
  const result = compile({ target: 'lua', projectFileName: null, rootFileNames: [entry], sourceOverlay: new Map([[entry, source]]) })
  assert.equal(result.luaSource, undefined)
  assert.ok(result.refusals.some((r) => r.reason.includes('object conversion') || r.reason.includes('Number argument')))
})

test('Dynamic prefix and postfix updates convert a primitive before writeback', () => {
  const source = `export function prefix(a:any){return ++a} export function postfix(a:any){return a--} export function after(a:any){a--;return a}`
  const result = compile({ target: 'lua', projectFileName: null, rootFileNames: [entry], sourceOverlay: new Map([[entry, source]]) })
  assert.ok(result.luaSource, JSON.stringify(result.refusals.slice(-3)))
  execFileSync(
    'uv',
    [
      'run',
      '--no-project',
      '--with',
      'lupa==2.9',
      'python',
      '-I',
      '-c',
      'import sys;from lupa.lua54 import LuaRuntime;LuaRuntime().execute(sys.stdin.read())'
    ],
    {
      input:
        'local m=(function()\n' +
        result.luaSource +
        '\nend)()\n' +
        'assert(m.prefix("11")==12 and m.prefix(true)==2 and m.prefix(2)==3 and m.postfix("4")==4 and m.after("4")==3);local v=m.prefix(nil);assert(v~=v);local ok,e=pcall(m.prefix,{});assert(not ok and e=="Unsupported numeric object conversion")'
    }
  )
})
