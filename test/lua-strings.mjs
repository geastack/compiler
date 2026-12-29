import assert from 'node:assert/strict'
import { runLuaPython } from '../scripts/lua-test-runtime.mjs'
import { resolve } from 'node:path'
import { test } from 'node:test'
import { compile } from '../dist/compiler.js'

const entry = resolve(import.meta.dirname, 'lua-strings.ts')
const emit = (source) =>
  compile({ target: 'lua', projectFileName: null, rootFileNames: [entry], sourceOverlay: new Map([[entry, source]]) })

const methods = `
export {}
declare global { interface String { upper(): string; lower(): string } }
class Words {
  length(s:string) { return s.length }
  index(s:string,i:number) { return s[i] }
  at(s:string,i:number) { return s.at(i) }
  charAt(s:string,i:number) { return s.charAt(i) }
  charCodeAt(s:string,i:number) { return s.charCodeAt(i) }
  point(s:string,i:number) { return s.codePointAt(i) }
  units(a:number,b:number) { return String.fromCharCode(a,b) }
  scalar(a:number) { return String.fromCodePoint(a) }
  less(s:string,t:string) { return s<t }
  slice(s:string,a:number,b:number) { return s.slice(a,b) }
  substring(s:string,a:number,b:number) { return s.substring(a,b) }
  substr(s:string,a:number,b:number) { return s.substr(a,b) }
  has(s:string,q:string,i:number) { return s.includes(q,i) }
  starts(s:string,q:string,i:number) { return s.startsWith(q,i) }
  ends(s:string,q:string,i:number) { return s.endsWith(q,i) }
  first(s:string,q:string,i:number) { return s.indexOf(q,i) }
  last(s:string,q:string,i:number) { return s.lastIndexOf(q,i) }
  split(s:string,q:string,n:number) { return s.split(q,n) }
  replace(s:string,q:string,x:string) { return s.replace(q,x) }
  all(s:string,q:string,x:string) { return s.replaceAll(q,x) }
  substitute(s:string,q:string) { return s.replaceAll(q,x=>x.toUpperCase()) }
  pad(s:string,n:number,q:string) { return s.padStart(n,q) }
  padRight(s:string,n:number,q:string) { return s.padEnd(n,q) }
  repeatText(s:string,n:number) { return s.repeat(n) }
  trim(s:string) { return s.trim() }
  start(s:string) { return s.trimStart() }
  trimEnding(s:string) { return s.trimEnd() }
  left(s:string) { return s.trimLeft() }
  right(s:string) { return s.trimRight() }
  nativeUpper(s:string) {return s.upper()}
  nativeLower(s:string) {return s.lower()}
  optional(s?:string) {return s?.toUpperCase()}
  nullable(s:string|null|undefined) {return s?.toUpperCase()}
  upper(s:string) { return s.toUpperCase() }
  lower(s:string) { return s.toLowerCase() }
  join(s:string,t:string) { return s.concat(" ",t) }
  value(s:string) { return s.valueOf().toString() }
  rejoin(s:string) { return s.charAt(0)+s.charAt(1) }
  format(n:number,b:boolean) { return \`x=\${n} \${b}\` }
  convert(n:number) { return String(n) }
  plus(n:number) { return "Count " + n }
}
new Words()`

test('Lua strings preserve JS UTF-16 indices, scalar conversion, replacement semantics, whitespace and Unicode casing', () => {
  const r = emit(methods)
  assert.ok(r.luaSource, JSON.stringify(r.refusals))
  assert.equal(r.dynamicFallback.valueCount, 0)
  const checks = `
local x = factory.create()
local s = "A😀ß"
assert(x:length(s)==4 and x:index(s,3)=="ß" and x:index(s,-1)==nil)
assert(x:charCodeAt(s,1)==55357 and x:charCodeAt(s,2)==56832)
assert(x:charAt(s,1)==x:index(s,1) and x:charAt(s,5)=="")
local nan = x:charCodeAt(s,5)
assert(nan~=nan)
assert(x:at(s,-1)=="ß" and x:at(s,-10)==nil)
assert(x:point(s,1)==128512 and x:point(s,2)==56832 and x:point(s,4)==nil)
assert(x:units(55357,56832)=="😀" and x:units(65,65536+66)=="AB" and x:scalar(128512)=="😀")
assert(not pcall(x.scalar,x,1114112))
assert(x:less("😀","\uE000") and not x:less("a","a"))
assert(x:slice(s,-3,-1)=="😀" and x:substring(s,3,1)=="😀" and x:substr(s,-3,2)=="😀")
assert(x:has(s,"😀",1) and not x:has(s,"😀",2))
assert(x:starts(s,"😀",1) and x:ends(s,"😀",3))
assert(x:first(s,"ß",0)==3 and x:first(s,"",99)==4 and x:last(s..s,"😀",7)==5)
local parts=x:split("a..b..","..",99)
assert(parts.length==3 and parts[0]=="a" and parts[1]=="b" and parts[2]=="")
assert(x:split("a,b,c",",",2).length==2 and x:split("😀","",9).length==2)
assert(x:split("","",99).length==0 and x:split("",":",99).length==1)
assert(x:replace("a.b.",".","[$&]")=="a[.]b.")
assert(x:replace("abc","b","$$|$&|$"..string.char(96).."|$'")=="a$|b|a|cc")
assert(x:all("a.a.",".","%")=="a%a%" and x:all("ab","","-")=="-a-b-")
assert(x:substitute("a.b.b","b")=="a.B.B")
assert(x:pad("😀",5,"ab")=="aba😀" and x:padRight("😀",5,"ab")=="😀aba")
assert(x:repeatText("ab",2.5)=="abab" and not pcall(x.repeatText,x,"x",-1))
assert(x:trim("\uFEFF\u00A0a\u3000")=="a")
assert(x:start(" a ")=="a " and x:trimEnding(" a ")==" a" and x:left(" a ")=="a " and x:right(" a ")==" a")
assert(x:nativeUpper("test")=="TEST" and x:nativeLower("TEST")=="test")
assert(x:optional("ok")=="OK" and x:optional()==nil)
assert(x:nullable("ok")=="OK" and x:nullable(nil)==nil)
assert(x:upper("straße éş")=="STRASSE ÉŞ" and x:lower("İΣ ΣΟΣ")=="i\u0307ς σος")
assert(x:join("a","b")=="a b" and x:value(s)==s and x:rejoin("😀")=="😀")
assert(x:format(42,true)=="x=42 true" and x:plus(-0.0)=="Count 0")
assert(x:convert(1e-7)=="1e-7" and x:convert(0/0)=="NaN")
`
  runLuaPython(['import sys; from lupa.lua54 import LuaRuntime; LuaRuntime().execute(sys.stdin.read())'], {
    input: 'local factory=(function()\n' + r.luaSource + '\nend)()\n' + checks
  })
})

test('Legacy Lua string helpers work without a host utf8 library', () => {
  const source = `
    export function call(s: string) {
      function 𝛼𝛽𝚫(arg: string) { return "foo" + arg }
      const object = { ɥɣɎɌͼƛಠ(arg: string) { return 𝛼𝛽𝚫(arg) } }
      return object.ɥɣɎɌͼƛಠ(s)
    }
    export function halves(s: string) { return s.charAt(0) + s.charAt(1) }
    export function edit(s: string) { return s.slice(1, -1).trim().toLowerCase() }
  `
  const result = compile({
    target: 'lua',
    projectFileName: null,
    rootFileNames: [entry],
    sourceOverlay: new Map([[entry, source]]),
    luaLanguageVersion: '5.1'
  })
  assert.ok(result.luaSource, JSON.stringify(result.refusals))
  const checks = `
    assert(utf8 == nil)
    assert(m.call("bar") == "foobar")
    assert(m.call("é漢😀") == "fooé漢😀")
    assert(m.halves("😀") == "😀")
    assert(m.edit("! ΣΟΣ 😀 !") == "σος 😀")
    local bytes = string.char
    for _,s in ipairs({bytes(128),bytes(192,128),bytes(224,128,128),bytes(240,128,128,128),bytes(244,144,128,128),bytes(224,128)}) do
      assert(not pcall(m.call,s))
    end
  `
  runLuaPython(['import sys; from lupa.lua51 import LuaRuntime; LuaRuntime().execute(sys.stdin.read())'], {
    input: 'local m=(function()\n' + result.luaSource + '\nend)()\n' + checks
  })
})

test('Unimplemented string protocols fail before emission', () => {
  const result = emit('class T { normalize(s:string) {return s.normalize()} } new T()')
  assert.equal(result.luaSource, undefined)
  assert.ok(result.refusals.length)
})

test('A native push can forward any rest values to a write-only result but cannot feed unchecked typed reads', () => {
  const source = `export function run(){
 const result={args:[] as string[], text:""}
 function capture(...args:any[]){result.args.push(...args);return "X"}
 result.text="abc".replace("b",capture)
 return result
 }`
  const r = emit(source)
  assert.ok(r.luaSource, JSON.stringify(r.refusals))
  runLuaPython(['import sys; from lupa.lua54 import LuaRuntime; LuaRuntime().execute(sys.stdin.read())'], {
    input:
      'local m=(function()\n' +
      r.luaSource +
      '\nend)()\nlocal v=m.run();assert(v.text=="aXc" and v.args[0]=="b" and v.args[1]==1 and v.args[2]=="abc")'
  })
  const read = emit(source.replace('return result', 'return result.args[1]!.toUpperCase()'))
  assert.equal(read.luaSource, undefined)
  assert.ok(read.refusals.some((r) => r.reason.includes('conversion in allocate-array-object')))
})
