import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import test from 'node:test'
import ts from 'typescript'
import { linkLuaHeader } from '../scripts/tstl-lua-modules.mjs'

const entry = resolve(import.meta.dirname, 'subject.ts')
const header = `
  function measure(...)
    return select("#", ...) * 10 + #(select(1, ...))
  end
  holder = setmetatable({}, {__index = function(t, k) if k == 'fn' then return measure end end})
`

function link(code, luaHeader = header) {
  const options = { noLib: true, target: ts.ScriptTarget.ESNext }
  const host = ts.createCompilerHost(options)
  host.getSourceFile = (name) => (name === entry ? ts.createSourceFile(name, code, options.target, true) : undefined)
  const getProgram = () => ts.createProgram([entry], options, host)
  return linkLuaHeader(ts, { luaHeader, getProgram }, entry)
}

test('A receiverless signature forwards just the declared operands to the live Lua header', () => {
  const code = [
    '/** @noSelf */',
    'interface Measure { (s:string):number }',
    'interface Holder { fn:Measure }',
    'declare const measure:Measure',
    'declare const holder:Holder',
    'export const a = measure("hi")',
    'export const b = holder.fn("abc")'
  ].join('\n')
  const modules = link(code)
  const linked = modules.linkEntry(code)
  assert.equal(modules.bindings.length, 2)
  for (const { id, params, type } of modules.bindings) {
    assert.equal(type, 'number')
    assert.deepEqual(params, ['string'])
    assert.ok(linked.includes('declare function ' + id + '(this:void,p0:string):number'))
  }
  const [direct, member] = modules.bindings.map((b) => b.id)
  assert.ok(linked.includes('a = ' + direct + '("hi")'))
  assert.ok(linked.includes('b = ' + member + '("abc")'))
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
      'import sys;from lupa import lua51,lua54;src=sys.stdin.read();lua51.LuaRuntime().execute(src);lua54.LuaRuntime().execute(src)'
    ],
    {
      input:
        modules.lua +
        `
      assert(${direct}("hi") == 12)
      assert(${member}("abc") == 13)
      holder.fn = function(s) return #s end
      assert(${member}("abc") == 3)
    `
    }
  )
  assert.equal(link(code, ''), undefined)
})

test('Header calls with an implicit receiver, different binding, or effectful operand are not rewritten', () => {
  for (const src of [
    'interface Measure { (s:string):number }\ndeclare const measure:Measure\nmeasure("hi")',
    '/** @noSelf */\ninterface Measure { (this:unknown,s:string):number }\ndeclare const measure:Measure\nmeasure("hi")',
    '/** @noSelf */\ninterface Measure { (s:string):number }\ndeclare const measure:Measure\nfunction f(measure:Measure){return measure("hi")}',
    '/** @noSelf */\ninterface Measure { (s:string):number }\ndeclare const measure:Measure\ndeclare function effect():string\nmeasure(effect())'
  ])
    assert.equal(link(src), undefined)
})
