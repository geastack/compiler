import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { test } from 'node:test'
import { compile } from '../dist/compiler.js'

const entry = resolve(import.meta.dirname, 'lua-input.ts')
function emit(source) {
  return compile({
    target: 'lua',
    projectFileName: null,
    rootFileNames: [entry],
    sourceOverlay: new Map([[entry, source]]),
    includeIr: true
  })
}

test('Lua retains externally invoked methods and initializers without synthetic calls', () => {
  const result = emit(`function add(n: number, d: number) { return n + d }
  class Gauge {
    reading: number = 2
    mode: string = "idle"
    adjust(delta: number) {
      this.reading = add(this.reading, delta)
      this.refresh()
    }
    refresh() {
      if (this.reading > 10 || this.reading < 0) this.mode = "alarm"
      else this.mode = "normal"
    }
    read() { return this.mode }
    pair(n: number) {
      let x = n
      const next = (delta: number) => { x = x + delta; return x }
      return next(1) + next(2)
    }
  }
  new Gauge()`)
  assert.ok(result.luaSource, JSON.stringify(result.refusals))
  assert.equal(result.certification.certified, true)
  assert.equal(result.source, null)
  for (const name of ['adjust', 'refresh', 'read']) assert.ok(result.luaSource.includes('methods["' + name + '"] = function'))
  assert.match(result.luaSource, /self\["reading"\] = /)
  assert.match(result.luaSource, /return \{create = create\}/)
  assert.equal(result.dynamicFallback.valueCount, 0)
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
      'import sys; from lupa.lua54 import LuaRuntime; LuaRuntime().execute(sys.stdin.read())'
    ],
    {
      input: `local factory = (function()
${result.luaSource}
end)()
local g = factory.create()
assert(g:read() == 'idle')
g:adjust(10)
assert(g:read() == 'alarm')
g:adjust(-3)
assert(g:read() == 'normal')
assert(g:pair(2) == 8 and g:pair(5) == 14)`
    }
  )
})

test('Lua refuses unsupported regular expressions without publishing source', () => {
  const result = emit('class A { match(s:string){return /foo/.test(s)} } new A()')
  assert.equal(result.luaSource, undefined)
  assert.equal(result.source, null)
  assert.ok(result.refusals.length)
})

test('Lua refuses a replacement decorator instead of dropping class effects', () => {
  const result = emit('function replace(c:typeof A){return c} @replace class A {x=2} export function run(){return new A().x}')
  assert.equal(result.luaSource, undefined)
  assert.ok(
    result.refusals.some((item) => item.reason.includes('unsupported decorator')),
    JSON.stringify(result.refusals)
  )
})
