import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { test } from 'node:test'
import { compile } from '../dist/compiler.js'

const entry = resolve(import.meta.dirname, 'lua-records.ts')
const emit = (source) =>
  compile({
    target: 'lua',
    projectFileName: null,
    rootFileNames: [entry],
    sourceOverlay: new Map([[entry, source]])
  })

test('Lua record methods retain aliases and distinguish own false values from missing keys', () => {
  const result = emit(`class Form {
  data = { name: 'One', active: false, point: { x: 2, y: 1 } }
  adjust(n: number) {
    const point = this.data.point
    const delta = { x: n, y: 3 }
    delta.x = delta.x + 2
    point.x = point.x + delta.x
    this.data.active = point.x > 0
    return point.x + delta.y
  }
  hasFlag() { return 'active' in this.data }
  samePoint(p: {x:number, y:number}) { return this.data.point === p }
  snapshot() { return this.data }
}
new Form()`)
  assert.ok(result.luaSource, JSON.stringify(result.refusals))
  assert.ok(result.certificate)
  assert.equal(result.dynamicFallback.valueCount, 0)
  const checks = `
local factory = (function()
${result.luaSource}
end)()
local first, second = factory.create(), factory.create()
local snapshot = first:snapshot()
assert(first:hasFlag() and snapshot.active == false)
assert(snapshot.name == 'One' and snapshot.point.y == 1)
assert(first:samePoint(snapshot.point) and not first:samePoint(second:snapshot().point))
assert(first:adjust(3) == 10)
assert(snapshot == first:snapshot() and snapshot.point.x == 7 and snapshot.active)
assert(first:adjust(-12) == 0)
assert(snapshot.point.x == -3 and snapshot.active == false)
assert(second:snapshot().point.x == 2 and second:snapshot() ~= snapshot)
`
  runLua(checks)
})

function runLua(checks) {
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
    { input: checks }
  )
}

test('Lua invokes a record getter stored in a class field', () => {
  const result = emit('class Model { data = { get count() { return 1 } }; read() { return this.data.count } } new Model()')
  assert.ok(result.luaSource, JSON.stringify(result.refusals))
  assert.ok(result.certificate)
  assert.equal(result.dynamicFallback.valueCount, 0)
  runLua('local factory=(function()\n' + result.luaSource + '\nend)()\nassert(factory.create():read()==1)')
})
