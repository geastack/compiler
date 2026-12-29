import assert from 'node:assert/strict'
import { runLuaPython } from '../scripts/lua-test-runtime.mjs'
import { resolve } from 'node:path'
import test from 'node:test'
import { compile } from '../dist/compiler.js'

const entry = resolve(import.meta.dirname, 'lua-errors.ts')
function check(source, assertions, options = {}) {
  const result = compile({
    target: 'lua',
    projectFileName: null,
    rootFileNames: [entry],
    sourceOverlay: new Map([[entry, source]]),
    ...options
  })
  assert.ok(
    result.luaSource,
    JSON.stringify([result.refusals.filter((x) => x.stage !== 'census').slice(0, 4), result.diagnostics.diagnostics.slice(0, 2)])
  )
  assert.equal(result.dynamicFallback.valueCount, 0)
  runLuaPython(['import sys;from lupa.lua54 import LuaRuntime;LuaRuntime().execute(sys.stdin.read())'], {
    input: 'local m=(function()\n' + result.luaSource + '\nend)().create()\n' + assertions
  })
}

test('Error constructors preserve branding, stack, cause, names and messages', () => {
  check(
    `class Checks{
    format(s:string){const problem=new TypeError(s);return problem.toString()}
    rename(s:string){const e=new TypeError(s); e.name="RangeError";return e instanceof TypeError && e instanceof Error && !(e instanceof RangeError)}
    message(s:string){const e=RangeError(s);return e.name+': '+e.message}
    names(){return new SyntaxError().name+new ReferenceError().name+new EvalError().name+new URIError().name}
    details(s:string){return new Error(s).stack}
    aggregate(s:string){return new AggregateError([s],"bad").message}
    empty(){return Error().message}
    fail(s:string){throw new Error(s,{cause:"bad argument"})}
 } new Checks()`,
    `
assert(m:format('bad')=='TypeError: bad' and m:format('')=='TypeError')
assert(m:rename("first") and m:message("next")=="RangeError: next")
assert(m:names()=="SyntaxErrorReferenceErrorEvalErrorURIError")
assert(m:details("test"):find("Error: test",1,true))
assert(m:empty()=="" and m:aggregate("problem")=="bad")
local ok, failure=pcall(function() m:fail("broken") end)
assert(not ok and failure.message=="broken" and failure.cause=="bad argument")
assert(tostring(failure)=="Error: broken")
`
  )
})

test('Console formats primitive values and traces without relying on debug', () => {
  check(
    `class Log {
   run(s:string,n:number) {
     console.log("name=%s value=%d",s,n)
     console.info(s,n)
     console.warn(s)
     console.error(s)
     console.debug(s)
     console.assert(n>0,"ignored")
     console.assert(n<0,"invalid")
     console.trace("trace")
   }
 } new Log()`,
    `
local out={}
local nativePrint, nativeDebug=print,debug
print=function(line) out[#out+1]=line end
debug=nil
m:run("sample",2)
debug=nativeDebug
print=nativePrint
assert(table.concat(out,"|")=="name=sample value=2|sample 2|sample|sample|sample|Assertion failed: invalid|Trace: trace",table.concat(out,"|"))
`
  )
})

test('TSTL console preserves native print arguments and formats only literal templates', () => {
  check(
    `class Log {
      write(template:string) {
        console.log()
        console.info("Hello","There")
        console.warn("Hello %%s","there")
        console.error("Hello %s","there")
        console.log(template,"there")
        console.log("invalid %q %q", "one")
      }
      fail(){ console.assert(false,"message","more") }
      escaped(){ console.assert(false,"message %%s","info") }
      formatted(){ console.assert(false,"message %s","info") }
      trace(){ console.trace() }
      message(){ console.trace("Hello","there") }
    } new Log()`,
    `
    local out={}
    local nativePrint,nativeDebug=print,debug
    print=function(...) out[#out+1]=table.pack(...) end
    m:write("Hello %s")
    assert(out[1].n==0)
    assert(out[2].n==2 and out[2][1]=="Hello" and out[2][2]=="There")
    assert(out[3].n==1 and out[3][1]=="Hello %s")
    assert(out[4].n==1 and out[4][1]=="Hello there")
    assert(out[5].n==2 and out[5][1]=="Hello %s" and out[5][2]=="there")
    assert(out[6].n==2 and out[6][1]=="invalid %q %q" and out[6][2]=="one")
    for key,message in pairs({fail="message",escaped="message %s",formatted="message info"}) do
      local ok,e=pcall(m[key],m)
      assert(not ok and e==message,tostring(e))
    end
    m:trace()
    m:message()
    assert(out[7][1]:match("^stack traceback:"))
    assert(out[8][1]:match("^Hello there"))
    debug=nil
    m:message()
    assert(out[9][1]=="Hello there")
    debug=nativeDebug
    print=nativePrint
    `,
    { luaTstlTables: true, luaTstlSyntax: true }
  )
})

test('Errors cross catch and finally without losing instanceof identity', () => {
  check(
    `class Catcher{
   done=false
   report(s:string) {
     try {throw new TypeError(s)}
     catch(e){if(e instanceof Error)return e.message;return 'other'}
     finally {this.done=true}
   }
 } new Catcher()`,
    `
assert(m:report("hello")=="hello" and m.done)
`
  )
})

test('A custom Error subclass runs super and retains both class identities', () => {
  check(
    `class Issue extends Error {
   code=10
   constructor(message:string) {super(message);this.name="Issue"}
 }
 class Report {
   check(s:string){const issue=new Issue(s);return issue instanceof Issue && issue instanceof Error && issue.name==="Issue" && issue.message===s && issue.code===10}
 }
 new Report()`,
    `
assert(m:check("specific failure"))
`
  )
})

test('Error stacks retain the source names of live user frames', () => {
  check(
    `class Trace {run(){
  let stack:string|undefined
  function inner(){stack=new Error("test").stack}
  function outer(){inner()}
  outer()
  return stack
 }} new Trace()`,
    'local trace=m:run();assert(trace:find("inner") and trace:find("outer"))'
  )
})

test('Lua 5.0 stack labels follow the constructor through extra initialization frames', () => {
  check(
    `class Child extends Error {
       constructor(){ super("child") }
     }
     class Trace {
       plain(){return new Error("plain").stack}
       aggregate(){return new AggregateError(["a"],"many").stack}
       child(){return new Child().stack}
     }
     new Trace()`,
    `
      local original=debug.traceback
      debug.traceback=function(...)
        assert(select("#",...)==1)
        return (...)
      end
      local function depth(message) return tonumber(message:match("^%[Level (%d+)%]$")) end
      local plain=depth(m:plain())
      assert(plain and depth(m:aggregate())==plain+1)
      assert(depth(m:child())>plain)
      debug.traceback=original
      local library=debug
      debug=nil
      assert(m:plain()==nil)
      debug=library
    `,
    { luaTstlTables: true, luaLanguageVersion: '5.0' }
  )
})

test('Lua traceback maps translate ordinary and anonymous frames without replacing the host library', () => {
  const request = {
    target: 'lua',
    projectFileName: null,
    rootFileNames: [entry],
    sourceOverlay: new Map([[entry, 'export function trace(){ return (debug.traceback as (this:void)=>string)() }']]),
    luaTstlSyntax: true,
    luaSourceMap: true
  }
  assert.ok(!compile(request).luaSource)
  const compiled = compile({ ...request, luaHostSourceMap: true })
  assert.ok(compiled.luaSource, JSON.stringify([compiled.refusals, compiled.diagnostics.diagnostics.slice(0, 2)]))
  assert.equal(compiled.dynamicFallback.valueCount, 0)
  const input = `
    local original=debug.traceback
    local __TS__sourcemapOrigin=3
    _ENV.__TS__sourcemap={["lib.lua"]={["17"]=6}}
    local __TS__sourcemap={["app.lua"]={["17"]=8,["15"]={file="nested.ts",line=4}}}
    local m=(function()
    ${compiled.luaSource}
    end)()
    assert(debug.traceback==original)
    local current=debug.getinfo(1,"S").short_src
    debug.traceback=function()
      return current..":20: in function <app.lua:15>\\napp.lua:17: in function <app.lua:77>\\nlib.lua:17: in function <lib.lua:17>\\n[C]: in ?"
    end
    local result=m.trace()
    debug.traceback=original
    assert(result=="app.ts:8: in function <nested.ts:4>\\napp.ts:8: in function <app.lua:77>\\nlib.ts:6: in function <lib.ts:6>\\n[C]: in ?",result)
  `
  runLuaPython(['import sys;from lupa.lua54 import LuaRuntime;LuaRuntime().execute(sys.stdin.read())'], { input })
})
