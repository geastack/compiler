import assert from 'node:assert/strict'
import { runLuaPython } from '../scripts/lua-test-runtime.mjs'
import { resolve } from 'node:path'
import test from 'node:test'
import { compile } from '../dist/compiler.js'

// Compile once, then compare the same public methods against JavaScript with
// nonconstant inputs. JSON alone loses negative zero and nonfinite numbers.
const encode = (x) => (typeof x === 'number' ? { number: Object.is(x, -0) ? '-0' : String(x) } : x)
const runner = `
import json, math, sys
from lupa.lua54 import LuaRuntime

def decode(v):
    if not isinstance(v, dict):
        return v
    x = float(v['number'])
    if math.isfinite(x) and x != 0 and x.is_integer() and abs(x) < 2**53:
        return int(x)
    return x

module, checks = json.load(sys.stdin)
view = LuaRuntime().execute(module).create()
for name, args, expected in checks:
    result = view[name](view, *map(decode, args))
    expected = decode(expected)
    if type(expected) in (float, int):
        ok = type(result) in (float, int) and (
            (math.isnan(result) and math.isnan(expected)) or
            (result == expected and math.copysign(1, result) == math.copysign(1, expected)))
    else:
        ok = type(result) is type(expected) and result == expected
    assert ok, (name, args, expected, result)
print(len(checks))
`

test('Lua primitive operators match JavaScript including NaN, signed zero, fmod and 32-bit shifts', () => {
  const members = []
  const checks = []
  function add(name, parameters, body, inputs, expected) {
    members.push(`${name}(${parameters}) { ${body} }`)
    for (const args of inputs) checks.push([name, args.map(encode), encode(expected(...args))])
  }
  const numbers = [0, -0, 1, -3.5, 2 ** 32 + 3, NaN, Infinity, -Infinity].map((x) => [x])
  const text = [[''], ['0'], ['é']]
  add('numberTest', 'x: number', 'if (x) return true; return false', numbers, Boolean)
  add('stringTest', 'x: string', 'if (x) return true; return false', text, Boolean)
  add('numberNot', 'x: number', 'return !x', numbers, (x) => !x)
  add('stringNot', 'x: string', 'return !x', text, (x) => !x)
  add('negate', 'x: number', 'return -x', numbers, (x) => -x)
  add('positive', 'x: number', 'return +x', numbers, (x) => +x)
  add('invert', 'x: number', 'return ~x', numbers, (x) => ~x)
  add(
    'concat',
    'x: string, y: string',
    'return x + y',
    [
      ['', 'hi'],
      ['a', 'β']
    ],
    (x, y) => x + y
  )
  add('interpolate', 'x: string', 'return \`a\${x}z\`', text, (x) => `a${x}z`)
  add(
    'dynamicAdd',
    'x: any, y: any',
    'return x + y',
    [
      [2, 3],
      ['a', 1],
      [true, 'a'],
      [false, 2],
      ['', false],
      ['x', 'y']
    ],
    (x, y) => x + y
  )
  add('increment', 'x: number', 'return ++x', numbers, (x) => x + 1)
  add('decrement', 'x: number', 'return --x', numbers, (x) => x - 1)
  const pair = 'x: number, y: number'
  add(
    'mod',
    pair,
    'return x % y',
    [
      [-5, 2],
      [5, -2],
      [-4, 2],
      [-4.25, 2],
      [1, 0],
      [1, Infinity]
    ],
    (x, y) => x % y
  )
  add(
    'power',
    pair,
    'return x ** y',
    [
      [2, 3],
      [-2, 3],
      [1, NaN],
      [-1, Infinity],
      [NaN, 0],
      [0, -1]
    ],
    (x, y) => x ** y
  )
  const words = [
    [-1, 0],
    [1, 2],
    [-1, 1],
    [-2147483648.25, 30],
    [-2147483649.75, 4],
    [0x7fffffff, -1],
    [2 ** 31, 31],
    [2 ** 32 + 3, 35],
    [-9.5, -31.4],
    [Infinity, NaN],
    [NaN, 1],
    [1, 31]
  ]
  add('left', pair, 'return x << y', words, (x, y) => x << y)
  add('right', pair, 'return x >> y', words, (x, y) => x >> y)
  add('unsigned', pair, 'return x >>> y', words, (x, y) => x >>> y)
  add('mask', pair, 'return x & y', words, (x, y) => x & y)
  add('union', pair, 'return x | y', words, (x, y) => x | y)
  add('xor', pair, 'return x ^ y', words, (x, y) => x ^ y)
  run(members, checks)
})

test('Lua bit masks retain exact integer storage across shifts, OR and XOR on narrow hosts', () => {
  const entry = resolve(import.meta.dirname, 'lua-operators.ts')
  const program = `
    export function bits(width: number) {
      let mask = 0
      for (let x = 0; x < width; x++) mask |= 1 << x
      return mask
    }
    export function low(value: number) { return (((value | (1 << 30)) ^ 2) >> 1) & 7 }
  `
  const result = compile({
    target: 'lua',
    projectFileName: null,
    rootFileNames: [entry],
    sourceOverlay: new Map([[entry, program]])
  })
  assert.ok(result.luaSource, JSON.stringify([result.refusals, result.diagnostics.diagnostics]))
  // Checking the value alone on a desktop VM misses the float32 rounding
  // introduced by forcing the result of a native operator through * 1.0.
  runLuaPython(
    [
      `
import sys
from lupa.lua54 import LuaRuntime
vm = LuaRuntime()
m = vm.execute(sys.stdin.read())
vm.execute('''
  local m = ...
  for width=1,31 do
    local mask = m.bits(width)
    assert(math.type(mask) == "integer" and mask == (1 << width) - 1)
  end
  assert(m.bits(32) == -1)
  assert(m.low(13) == 7)
''', m)
`
    ],
    { input: result.luaSource }
  )
})

test('Lua typeof handles literal operands without any bindings of their types', () => {
  const literals = ['0', '30_000', 'true', 'false', 'null', 'undefined']
  run(
    literals.map((literal, i) => `literal${i}() { return typeof ${literal} }`),
    ['number', 'number', 'boolean', 'boolean', 'object', 'undefined'].map((expected, i) => ['literal' + i, [], expected])
  )
})

test('Lua logical literals preserve the selected value and gate side effects', () => {
  const cases = [
    ['1 && 2', 2],
    ['1 || 2', 1],
    ['false || true ? 3 : 4', 3],
    ['0 && ++i', 0],
    ['1 || ++i', 1],
    ['0 || ++i', 11],
    ['null ?? ++i', 11],
    ['undefined ?? ++i', 11],
    ['0 ?? ++i', 0],
    ['(false ?? true) ? 1 : 2', 2]
  ]
  run(
    cases.map(
      ([expression], i) => `logical${i}() {
      let i = 0
      ${expression.includes('??') ? '// @ts-expect-error Deliberately redundant nullish coalescing' : ''}
      const value = ${expression}
      return value + 10 * i
    }`
    ),
    cases.map(([, expected], i) => ['logical' + i, [], encode(expected)])
  )
})

test('Lua in checks required fields and the prototype on plain records', () => {
  const cases = [
    ['"key"', false],
    ['"existingKey"', true],
    ['"toString"', true],
    ['"constructor"', true]
  ]
  run(
    cases.map(([key], i) => `has${i}() { const obj = { existingKey: false }; return ${key} in obj }`),
    cases.map(([, expected], i) => ['has' + i, [], expected])
  )
})

test('Lua in converts numeric keys and checks descriptors without reading accessors', () => {
  run(
    [
      `missing() { const obj = { existingKey: false }; return 0 in obj }`,
      `numeric() { const obj = { 9: 0 }; return 9 in obj }`,
      `accessor() { let n = 0; const obj = { get x() { return ++n } }; return "x" in obj && n === 0 }`
    ],
    [
      ['missing', [], false],
      ['numeric', [], true],
      ['accessor', [], true]
    ]
  )
})

test('Lua forwards rest arrays to functions read from an object', () => {
  run(
    [
      `forward() {
      const obj = { pick: (...args: string[]) => args[1] }
      function getObj() { return obj }
      function invoke(...args: string[]) { return getObj().pick(...args) }
      return invoke('a', 'b', 'c')
    }`
    ],
    [['forward', [], 'b']]
  )
})

function run(members, checks) {
  const entry = resolve(import.meta.dirname, 'lua-operators.ts')
  const program = `class Operations { ${members.join('\n')} } new Operations()`
  const result = compile({
    target: 'lua',
    projectFileName: null,
    rootFileNames: [entry],
    sourceOverlay: new Map([[entry, program]])
  })
  assert.ok(result.luaSource, JSON.stringify([result.refusals, result.diagnostics.diagnostics]))
  const output = runLuaPython([runner], {
    input: JSON.stringify([result.luaSource, checks]),
    encoding: 'utf8'
  })
  assert.equal(Number(output), checks.length)
}

test('Lua addition with one dynamic input classifies string and numeric results', () => {
  run(
    [
      'append(x:any) { return x + 1 }',
      'prepend(x:any) { return 1 + x }',
      'mapped() { const a = [1,2,3] as any[] | undefined; return a?.map(x => x + 1)?.[1] }'
    ],
    [
      ['append', ['2'], '21'],
      ['prepend', ['2'], '12'],
      ['append', [false], encode(1)],
      ['prepend', [true], encode(2)],
      ['append', [encode(7)], encode(8)],
      ['mapped', [], encode(3)]
    ]
  )
})
