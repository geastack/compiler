import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { test } from 'node:test'
import ts from 'typescript'
import { nativeRelease } from '../scripts/native-optimization.mjs'
import { linkLuaHeader } from '../scripts/tstl-lua-modules.mjs'
import { emitNative, executeNative } from '../scripts/tstl-native.mjs'

const entry = resolve('observer.ts')

function link(src, luaHeader) {
  const options = { target: ts.ScriptTarget.ESNext, noLib: true }
  const host = ts.createCompilerHost(options)
  host.getSourceFile = (name) => (name === entry ? ts.createSourceFile(name, src, options.target, true) : undefined)
  const getProgram = () => ts.createProgram([entry], options, host)
  return linkLuaHeader(ts, { luaHeader, getProgram }, entry)
}

// Only the optimized build can discard a bare self-jump for lack of
// forward progress. executeNative bounds the process to ten seconds.
if (nativeRelease) {
  test('An optimized empty loop cannot fall through', () => {
    assert.throws(
      () => executeNative('export function head(){while(true){}}', new Map(), entry, '.head()'),
      (error) => error.stage === 'runtime' && error.cause?.code === 'ETIMEDOUT'
    )
  })
}

test('Cyclic ES module lexical reads throw at the read and lazy reads remain live', () => {
  const src = 'import {early,lazy} from "./other"; export const value=true; export const result=early && lazy()'
  const other = resolve('other.ts')
  const files = new Map([[other, 'import * as o from "./observer";export const early=o.value;export const lazy=()=>o.value']])
  assert.throws(() => executeNative(src, files, entry, '.result'), {
    stage: 'exception',
    message: 'Cannot access binding before initialization'
  })
  files.set(
    other,
    `import {value} from "./observer";export let early=false
    try { early=value } catch(e) { early=e instanceof ReferenceError }
    export const lazy=()=>value`
  )
  assert.equal(executeNative(src, files, entry, '.result'), true)
})

test('A bundled require re-enters only before initialization completes', () => {
  const src = 'import {lazy} from "./other"; export const n=42; export const result=lazy()'
  const other = resolve('other.ts')
  const files = new Map([[other, 'import {n} from "./observer";export const lazy=()=>n']])
  const bundle = { luaBundle: true }
  assert.equal(executeNative(src, files, entry, '.result'), 42)
  assert.throws(() => executeNative(src, files, entry, '.result', bundle), { stage: 'exception', message: 'stack overflow' })
  files.set(resolve('first.ts'), 'export {}; throw new Error("prior failure")')
  assert.throws(() => executeNative('import "./first";' + src, files, entry, '.result', bundle), {
    stage: 'exception',
    message: 'prior failure'
  })
})

test('A shorthand copy of an ambient Lua global table keeps live VM reads and writes', () => {
  const src = `
    declare const _G: any
    const alias = ({_G})._G
    _G.input = 37
    export const result = alias.self === _G ? alias.calculated : -1
  `
  const header = `
    self = _G
    setmetatable(_G,{__index = function(t,k)
      if k == "calculated" then return rawget(t,"input")+5 end
    end})
  `
  assert.equal(executeNative(src, new Map(), entry, '.result', { luaModules: link(src, header) }), 42)
  assert.equal(link('const _G={input:1};export const result=_G.input', header), undefined)
})

test('Computed destructuring preserves undefined entries and distinguishes JSON null from omission', () => {
  const src = `
    export function read() {
      const table: Record<string, string> = { present: "value", result: "" }
      const nullable: Record<string, string | null> = { result: null }
      function alias() { return table }
      let key = "absent"
      ;({[key]: alias().result} = alias())
      const missing = table.result === undefined ? JSON.stringify(table) : "bad"
      const keys = Object.keys(table).join(",")
      table.result = ""
      const restored = JSON.stringify(table)
      key = "present"
      ;({[key]: alias().result} = alias())
      return [missing, keys, restored, JSON.stringify(nullable), table]
    }`
  const cpp = emitNative(src, new Map(), entry, '.read()')
  assert.match(cpp, /Dictionary<gea::Optional<std::string>>/)
  assert.doesNotMatch(cpp, /gea::Value::box\(/)
  assert.deepEqual(executeNative(src, new Map(), entry, '.read()'), [
    '{"present":"value"}',
    'present,result',
    '{"present":"value","result":""}',
    '{"result":null}',
    { present: 'value', result: 'value' }
  ])
})

test('A direct stack read sees live function names and respects the Lua debug environment', () => {
  const src = `
    function finished(){return 1}
    function innerFunction(){return new Error('trace').stack}
    function outerFunction(){return innerFunction()}
    export function read(){finished();return outerFunction()}
  `
  const context = { luaTraceTarget: '5.4' }
  const trace = executeNative(src, new Map(), entry, '.read()', context)
  assert.match(trace, /stack traceback:[\s\S]*innerFunction[\s\S]*outerFunction/)
  assert.doesNotMatch(trace, /finished|__TS__New|createRuntimeError/)
  const luaModules = link(src, 'local enabled=false; if not enabled then debug=nil end')
  assert.equal(executeNative(src, new Map(), entry, '.read()', { ...context, luaModules }), undefined)
})

test('Fixture error projection preserves overrides without changing subject JSON', () => {
  const result = executeNative(
    `
    export function read(){
      const e:any=new Error("original")
      const before=JSON.stringify(e)
      e.name="Custom"
      e.message="modified"
      const after=JSON.stringify(e)
      // Gea creates no stack property on a fresh Error. A dynamic
      // assignment creates an ordinary enumerable own property.
      e.stack="user stack"
      const withStack=JSON.stringify(e)
      return {before,after,withStack,error:e}
    }
  `,
    new Map(),
    entry,
    '.read()'
  )
  assert.deepEqual(result, {
    before: '{}',
    after: '{}',
    withStack: '{"stack":"user stack"}',
    error: { name: 'Custom', message: 'modified', stack: 'user stack' }
  })
})

test('Custom constructors call the Lua factory once and read the scalar through its metatable', () => {
  const luaHeader = `
    local count = 0
    function MakePoint(x,label,enabled)
      count = count + 1
      return setmetatable({}, {__index = function(_, k)
        if k == 'x' and enabled then return x + #label + count end
      end})
    end
  `
  const header = `
    /** @customConstructor MakePoint */
    class Point {
      x!: number
      constructor(x:number, label:string, enabled:boolean) {}
    }
  `
  const src = header + `export function read(){ return new Point(2,'foo',true).x * 10 + new Point(2,'bar',true).x }`
  const luaModules = link(src, luaHeader)
  assert.equal(executeNative(src, new Map(), entry, '.read()', { luaModules }), 67)
  for (const body of ["export const escaped = new Point(2,'foo',true)", "new Point(2,'foo',true).x = 4"]) {
    const input = header + body
    assert.throws(() => link(input, luaHeader).linkEntry(input), /Unsupported Lua custom constructor/)
  }
})
