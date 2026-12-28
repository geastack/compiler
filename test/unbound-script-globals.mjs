import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import ts from 'typescript'
import { compile } from '../dist/compiler.js'
import { executeNative } from '../scripts/tstl-native.mjs'

const entry = resolve('script.ts')
const unboundScriptGlobals = new Set(['invoke', 'items', 'Missing'])
const source = `
declare function invoke(arg: { n: number }): void
declare const items: string[]
declare class Missing {
  static [key: string]: (n: number) => void
  static invoke(n: number): void
}
let trace = 0
function callMissing() {
  trace = 1
  Missing.invoke(++trace)
  Missing.other(++trace)
  trace = 99
}
try { callMissing() } catch (e) { if (e instanceof ReferenceError) trace += 2 }
if (trace !== 3) throw Error('unbound class evaluation order')
let caught = 0
try { invoke({n:1}) } catch (e) { if (e instanceof ReferenceError) caught++ }
try { items.length } catch (e) { if (e instanceof ReferenceError) caught++ }
if (caught !== 2) throw Error('missing ReferenceError')
if (typeof invoke !== 'undefined' || typeof items !== 'undefined') throw Error('unexpected global')
function local(invoke: number) { return invoke }
if (local(7) !== 7) throw Error('local shadowed')
`
const sourceOverlay = new Map([[entry, source]])
const request = { rootFileNames: [entry], projectFileName: null, sourceOverlay, closedScriptScope: true }
const lua = compile({ ...request, target: 'lua', unboundScriptGlobals })
assert.ok(lua.luaSource, JSON.stringify([lua.refusals.slice(0, 3), lua.diagnostics.diagnostics.slice(0, 3)]))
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
  { input: lua.luaSource }
)
const host = ts.createCompilerHost({})
const read = host.readFile
host.readFile = (name) => sourceOverlay.get(name) ?? read(name)
const program = ts.createProgram([entry], {}, host)
assert.deepEqual(executeNative(source, sourceOverlay, entry, '', { program, ts, unboundScriptGlobals }), {})
console.log('PASS missing script globals, typeof, ReferenceError and shadowing on Lua and C++')

// A bare call supplies the Script realm only when its target is non-strict.
// Keep the script's top-level return, as used by the upstream VM driver.
const script = `
;(globalThis as any).receiverValue = 'realm'
function readRealm(this:any) { return this.receiverValue }
function readExplicit(this:any) { return this.receiverValue }
const owner = JSON.parse('{"receiverValue":"own"}')
// @ts-ignore the host observes the chunk result
return [readRealm(), readExplicit.call(owner)]
`
const overlay = new Map([[entry, script]])
const scriptHost = ts.createCompilerHost({})
const readSource = scriptHost.readFile
scriptHost.readFile = (name) => overlay.get(name) ?? readSource(name)
const scriptProgram = ts.createProgram([entry], {}, scriptHost)
assert.deepEqual(executeNative(script, overlay, entry, '', { program: scriptProgram, ts }), ['realm', 'own'])
for (const [prefix, alwaysStrict, body = ''] of [
  ['"use strict";', false],
  ['', false, '"use strict";'],
  ['export {};', false],
  ['', true]
]) {
  const text = prefix + 'function read(this:any) { ' + body + 'return this.value }; console.log(read())'
  const result = compile({ ...request, alwaysStrict, sourceOverlay: new Map([[entry, text]]) })
  assert.ok(result.source, JSON.stringify([result.refusals.slice(0, 3), result.diagnostics.diagnostics.slice(0, 3)]))
  assert.doesNotMatch(result.source, /gea::runtime::globalThis\(\)/)
}
console.log('PASS direct Script, strict and explicit receivers on C++')
