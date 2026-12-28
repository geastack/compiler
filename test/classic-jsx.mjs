import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import test from 'node:test'
import { compile } from '../dist/compiler.js'
import { executeNative } from '../scripts/tstl-native.mjs'

test('Classic JSX calls the configured factory with typed attributes on both targets', () => {
  const entry = resolve(import.meta.dirname, 'classic.tsx')
  const src = `
    function h(tag:string, props:{value:number}) {return tag + props.value}
    export function __main(){return <item value={42}/>}
  `
  const sourceOverlay = new Map([[entry, src]])
  const classicJsx = { jsxFactory: 'h' }
  const result = compile({ rootFileNames: [entry], projectFileName: null, target: 'lua', classicJsx, sourceOverlay })
  assert.ok(result.luaSource, JSON.stringify([result.refusals.slice(0, 2), result.diagnostics.diagnostics.slice(0, 2)]))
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
      'import sys;from lupa.lua54 import LuaRuntime;LuaRuntime().execute(sys.stdin.read())'
    ],
    { input: 'local m=(function()\n' + result.luaSource + '\nend)()\nassert(m.__main()=="item42")' }
  )
  assert.equal(executeNative(src, sourceOverlay, entry, '.__main()', { classicJsx }), 'item42')
})
