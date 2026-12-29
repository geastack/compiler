import assert from 'node:assert/strict'
import { runLuaPython } from '../scripts/lua-test-runtime.mjs'
import { resolve } from 'node:path'
import test from 'node:test'
import { compile } from '../dist/compiler.js'
import { directLuaConversion } from '../dist/targets/lua/conversions.js'

const entry = resolve(import.meta.dirname, 'lua-functions.ts')
function check(source, checks, options = {}) {
  const result = compile({
    target: 'lua',
    projectFileName: null,
    rootFileNames: [entry],
    sourceOverlay: new Map([[entry, source]]),
    ...options
  })
  assert.ok(result.luaSource, JSON.stringify(result.refusals.length ? result.refusals : result.diagnostics.diagnostics.slice(0, 3)))
  assert.equal(result.dynamicFallback.valueCount, 0)
  runLuaPython(['import sys; from lupa.lua54 import LuaRuntime; LuaRuntime().execute(sys.stdin.read())'], {
    input: 'local module = (function()\n' + result.luaSource + '\nend)()\n' + checks
  })
}

test('A class merged with an interface installs its own method body', () => {
  check(
    `
      interface Base { read(n:number):number }
      class Base { read(n:number){ return n+1 } }
      class Child extends Base { read(n:number) { return super.read(n)+1 } }
      export function run(){return new Child().read(40)}
    `,
    'assert(module.run()==42)'
  )
})

test('Bare any rest annotations keep an array frame for functions and void arguments', () => {
  check(
    `
    function accept(this:void,...args:any) {}
    type Values=any
    function count(...args:Values):number { return args.length }
    export function run(){
      accept(()=>{})
      accept(accept())
      return count()*100+count(()=>{})*10+count(accept(), undefined)
    }`,
    'assert(module.run()==12)'
  )
})

test('Function call, apply and bind preserve receivers, leading arguments and metadata', () => {
  check(
    `class Fn {
  base=10
  plus(x:number,y:number){return this.base+x+y}
  add(n:number){const f=(x:number,y:number)=>x+y;return f.call(undefined,n,2)}
  apply(n:number){const f=(x:number,y:number)=>x+y;return f.apply(undefined,[n,2])}
  bind(n:number){const f=(x:number,y:number)=>x+y;const g=f.bind(undefined,n);return g(2)}
  method(n:number){return this.plus.call(this,n,2)}
  methodApply(n:number){return this.plus.apply(this,[n,2])}
  bound(n:number){const g=this.plus.bind(this,n);return g(2)}
  arity(){return this.plus.length}
  name(){return this.plus.name}
  boundLength(){const g=this.plus.bind(this,2); return g.length}
  boundName(){const g=this.plus.bind(this,2); return g.name}
  lambdaName(){const test=(x:number)=>x*2;return test.name}
  same(){const f=()=>0;return f===f}
}
new Fn()`,
    `
local a=module.create()
assert(a:add(3)==5 and a:apply(4)==6 and a:bind(6)==8)
assert(a:method(3)==15 and a:methodApply(4)==16 and a:bound(6)==18)
assert(a:arity()==2 and a:name()=="plus")
assert(a:boundLength()==1 and a:boundName()=="bound plus")
assert(a:lambdaName()=="test" and a:same())
`
  )
})

test('Symbol identity, descriptions, registry, well-known keys and explicit string conversion', () => {
  check(
    `class Keys {
 key(){return Symbol("key")}
 get(){return Symbol.for("name")}
 lookup(){return Symbol.keyFor(Symbol.for("name"))}
 missing(){return Symbol.keyFor(Symbol("name"))}
 same(){return Symbol.for("a")===Symbol.for("a")}
 describe(){return Symbol("hello").description}
 str(){return Symbol("hi").toString()}
 cast(){return String(Symbol("x"))}
 wellKnown(){return Symbol.iterator}
}
new Keys()`,
    `
local a=module.create()
assert(a:key()~=a:key() and a:get()==a:get() and a:same())
assert(a:lookup()=="name" and a:missing()==nil)
assert(a:describe()=="hello" and a:str()=="Symbol(hi)" and a:cast()=="Symbol(x)")
assert(a:wellKnown()==a:wellKnown())
`
  )
})

test('Function.toString returns the source text published by the frontend', () => {
  check(
    `class Fn {
    f(){return 1}
    text(){return this.f.toString()}
    closure(){const twice=(n:number)=>n*2;return twice.toString()}
  } new Fn()`,
    `
local a=module.create()
assert(a:text()=='f(){return 1}')
assert(a:closure()=='(n:number)=>n*2')
`
  )
})

test('delegated generators return completion values, forward next inputs and retain initializer results', () => {
  check(
    `function* g(){yield 1;return 4}
    function* f(){return yield* g()}
    function* values(){return yield* [2,3]}
    function* letters(){return yield* "Ω日"}
    function* exhaustion(){const completion=yield* [7];return completion}
    function* inner():Generator<number,number,number>{const x:number=yield 1;return x+1}
    function* outer():Generator<number,number,number>{const result=yield* inner();return result*2}
    class Probe {
      run(){const it=f();it.next();return it.next().value}
      read(){return f()}
      values(){return values()}
      letters(){return letters()}
      exhaustion(){return exhaustion()}
      resume(){const it=outer();it.next();return it.next(4).value}
    }
    new Probe()`,
    `local a=module.create()
    assert(a:run()==4 and a:resume()==10)
    local values,letters=a:values(),a:letters()
    assert(values:next().value==2 and values:next().value==3 and values:next().done)
    assert(letters:next().value=="Ω" and letters:next().value=="日" and letters:next().done)
    local exhaustion=a:exhaustion()
    assert(exhaustion:next().value==7)
    local completed=exhaustion:next()
    assert(completed.done==true and completed.value==nil)
    local it=a:read()
    local first=it:next()
    local second=it:next()
    assert(first.done==false and first.value==1)
    assert(second.done==true and second.value==4)
    assert(it:next().done==true and it:next().value==nil)`
  )
})

test('Erasing a this parameter preserves the concrete argument frame', () => {
  check(
    `let selfFunc: {(this:any, s:string):string}=function(s){return s}
export function run(){
 const fn:(s:string)=>string=selfFunc
 return fn("foobar")
}`,
    'assert(module.run()=="foobar")'
  )
})

test('Detached static and instance methods retain their argument positions', () => {
  check(
    `class Source {
      static echo(s:string) { return s }
      read(s:string) { return s }
      ignore(this:void,s:string) { return s }
    }
    const source = new Source()
    export function run(){
      const read:(s:string)=>string = source.read
      const echo:(s:string)=>string = Source.echo
      const ignore:(this:void,s:string)=>string = source.ignore
      return read("instance") + echo("static") + ignore("void")
    }`,
    'assert(module.run()=="instancestaticvoid")'
  )
})

test('A this:any signature accepts ordinary functions, arrows and class methods without shifting arguments', () => {
  check(
    `type Fn = (this:any, s:string) => string
    class Source { echo(s:string) { return s } }
    const source = new Source()
    function call(fn:Fn) { return fn("detached") }
    function member(obj:{fn:Fn}) { return obj.fn("member") }
    export function run(){
      const arrow:Fn = s => s
      return call(arrow) + member({fn:arrow}) + call(source.echo) + member({fn:source.echo})
    }`,
    'assert(module.run()=="detachedmemberdetachedmember")'
  )
})
test('Lua call views keep required arguments and distinct concrete receiver types incompatible', () => {
  const text = { kind: 'string' }
  const receiver = (shapeId) => ({ kind: 'native-record-ref', shapeId, native: null, ownership: 'shared-refcount' })
  function signature(self, values) {
    const parameters = values.map((value) => ({ value, ownership: 'owned', passing: 'const-ref' }))
    return { kind: 'function-value-dispatch', abi: { receiver: self, parameters, result: text, restFrom: null } }
  }
  const one = signature(null, [text])
  assert.equal(directLuaConversion(signature(null, [text, text]), one), false)
  assert.equal(directLuaConversion(signature(null, [text, { kind: 'optional', payload: text, absence: 'null' }]), one), false)
  assert.equal(directLuaConversion(signature(receiver('A'), [text]), signature(receiver('B'), [text])), false)
  const optional = (payload, absence = 'undefined') => ({ kind: 'optional', payload, absence })
  const methods = ['A', 'B'].map((name) => signature(receiver(name), [text]))
  assert.equal(directLuaConversion(optional(methods[0]), optional(methods[1])), false)
  assert.equal(directLuaConversion(optional(methods[0], 'null'), optional(one)), false)
  const arms = methods.map((value, tag) => ({ tag, value, runtimeDiscriminator: { kind: 'unverifiable-callable' } }))
  assert.equal(directLuaConversion(one, { kind: 'tagged-union', arms }), false)
  const rest = signature(null, [{ kind: 'array-object', element: text, ownership: 'shared-refcount', extension: null }])
  rest.abi.restFrom = 0
  rest.abi.result = { kind: 'void' }
  const outer = (callback) => signature(null, [callback])
  assert.equal(directLuaConversion(outer(rest), outer(signature(null, []))), true)
  assert.equal(directLuaConversion(outer(rest), outer(one)), false)
  assert.equal(directLuaConversion(outer(rest), outer(signature(receiver('A'), []))), false)
})

test('Lua array callbacks preserve both the supplied receiver and positional arguments', () => {
  check(
    `export function run(){
      const owner={tag:1}
      let result=""
      function add(this:any, value:string) { result+=value }
      function check(this:any,value:string) { return this===owner ? value : "bad" }
      const values = ["foo","bar"]
      values.forEach(add)
      return result + values.map(check,owner).join("")
    }`,
    'assert(module.run()=="foobarfoobar")'
  )
})

test('A receiverless arrow can implement an interface method and omit a trailing optional argument', () => {
  check(
    `interface Foo { method(s:string):string }
    interface Meth { (this:Foo,s:string):string }
    export function run(){
      const meth:Meth = s => s
      const foo:Foo = {method:meth}
      const overload = (s:string, t?:string) => s+(t||"bar")
      const one:(this:any,s:string)=>string = overload
      return foo.method("foo")+one("x")
    }`,
    'assert(module.run()=="fooxbar")'
  )
})

test('Contextual receiver views preserve arrow arguments through tuple, array, object and union slots', () => {
  check(
    `interface Foo { method(s:string):string }
    interface Method { (this:Foo,s:string):string }
    interface Func { (this:void,s:string):string }
    interface Owner { method(this:this,s:string):string }
    export function run(){
      const [func,meth]:[Func,Method]=[s=>s,s=>s]
      const [first]:Method[]=[s=>s]
      const a:Foo={method:meth}
      const b:Foo={method:first}
      const c:Owner={method:s=>s}
      const u:string|number|((this:any,s:string)=>string) = s=>s
      return func("f")+a.method("a")+b.method("b")+c.method("c")+(u as (this:any,s:string)=>string)("u")
    }`,
    'assert(module.run()=="fabcu")'
  )
})

test('Repeated ambient Disposable declarations retain a captured method across finally', () => {
  check(
    `/// <reference lib="esnext" />
    export const logs: string[] = []
    function make(id:string): Disposable {
      return { [Symbol.dispose]() { logs.push(id) } }
    }
    export function run(){
      const owner=make("dispose")
      const release=owner[Symbol.dispose]
      try { logs.push("body") } finally { release.call(owner) }
      return logs.join(",")
    }`,
    'assert(module.run()=="body,dispose")'
  )
})

test('A dynamic callback read checks callability and preserves an all-any argument frame', () => {
  check(
    `export function run(){
       let foo:{} = {bar:(s:string)=>s}
       return (foo as {bar:(x:any)=>any}).bar("checked")
     }
     export function wrong(){
       let foo:{} = {bar:42}
       return (foo as {bar:(x:any)=>any}).bar("checked")
     }`,
    'assert(module.run()=="checked") local ok,err=pcall(module.wrong) assert(not ok and string.find(err,"Expected function"))'
  )
  const result = compile({
    target: 'lua',
    projectFileName: null,
    rootFileNames: [entry],
    sourceOverlay: new Map([[entry, 'export function run(obj:any){return (obj as {bar:(x:any)=>string}).bar(1)}']])
  })
  assert.equal(result.luaSource, undefined)
  assert.ok(result.refusals.some((r) => r.reason.includes('no checked dynamic Function adapter')))
})

test('Optional method calls preserve this and skip argument evaluation on absence', () => {
  check(
    `export function run(){
      const obj:{value:string;foo?(s:string):string;bar?(s:string):string} = {
        value:"value", foo(s:string){return s+this.value}
      }
      let n=0
      function next(){n++; return "prefix"}
      const result=obj.bar?.(next())??obj.foo?.(next())
      return {n,result}
    }`,
    'local r=module.run() assert(r.n==1 and r.result=="prefixvalue")'
  )
})

test('A local class optional super call selects its lexical parent and passes the live receiver', () => {
  check(
    `export function run(){
      class Parent { name="parent"; message(){return this.name} }
      class Child extends Parent { message(){return super.message?.()} }
      const child=new Child()
      child.name="child"
      return child.message()
    }`,
    'assert(module.run()=="child")'
  )
})

test('A chained optional method uses the receiver from the preceding call', () => {
  check(
    `interface Source {a?:()=>{b:{c?:()=>number}}}
    export function run(){
      const empty:Source={}
      const present:Source={a:()=>({b:{c:()=>5}})}
      return [empty.a?.().b.c?.()??0,present.a?.().b.c?.()??0]
    }`,
    'local r=module.run() assert(r[0]==0 and r[1]==5)'
  )
})

test('A dynamic optional call reads its method before evaluating arguments', () => {
  check(
    `export function run(){
      let i=0
      let obj:any={foo(v:any){return v}}
      function bar(){if(obj)obj.foo=undefined;return i++}
      const result=obj?.foo(bar())
      return {result,i,missing:obj.foo===undefined}
    }`,
    'local r=module.run() assert(r.i==1 and r.result==0 and r.missing)'
  )
})

test('Coalesced optional chains preserve values across reordered union arms', () => {
  check(
    `export function run(){
      const obj:{a?:{b?:Array<{c:number}>}}={a:{b:[{c:10}]}}
      return [obj["a"]?.["b"]?.[0]?.["c"]??"absent",obj["a"]?.["b"]?.[2]?.["c"]??"absent"]
    }`,
    'local r=module.run() assert(r[0]==10 and r[1]=="absent")'
  )
})

test('Deleting through an optional chain succeeds on absent bases and removes present keys', () => {
  check(
    `export function run(){
      const missing=undefined as {bar?:number}|undefined
      const present:{bar?:number}={bar:3}
      const a=delete missing?.bar
      const b=delete present?.bar
      return {a,b,left:"bar" in present}
    }`,
    'local r=module.run() assert(r.a and r.b and not r.left)'
  )
})

test('Optional calls on intact builtins preserve arguments and shadowed bindings', () => {
  check(
    `export function run(){
      let n=0
      console?.log("3")
      console.log?.("4")
      return Number?.("3")===3 && String?.(23)==="23" && Math?.max(++n,++n)===2 && n===2 && Array?.isArray([])
    }
    export function shadow(Number?: (n:number)=>number){
      let count=0
      Number?.(++count)
      return count
    }`,
    `local messages={}
     local old=print
     print=function(v) messages[#messages+1]=v end
     assert(module.run())
     print=old
     assert(#messages==2 and messages[1]=="3" and messages[2]=="4")
     assert(module.shadow(nil)==0 and module.shadow(function(n) return n end)==1)`
  )
})

test('Optional builtin calls retain their guard after direct or aliased writes', () => {
  for (const change of [
    'globalThis.Number=undefined!; Number?.("2")',
    'Math.max=()=>7; Math.max?.(1,2)',
    'console.log=()=>{}; console.log?.(3)',
    'const alias=console; alias.log=()=>{}; console.log?.(3)'
  ]) {
    const result = compile({
      target: 'lua',
      projectFileName: null,
      rootFileNames: [entry],
      sourceOverlay: new Map([[entry, `export function run(){${change}}`]])
    })
    const calls = [...result.graph.operations.values()].filter((op) => op.family === 'invocation')
    assert.deepEqual(
      calls.map((op) => op.optionalChain),
      [true],
      change
    )
  }
})

test('Opt-in optional call diagnostics distinguish builtins, enums and user methods', () => {
  const program = `let obj:{n?:number}|undefined
    obj?.n=1
    Number?.("1")
    console?.log("1")
    ;[1].forEach?.(()=>{})
    /** @compileMembersOnly */
    enum Code { Value }
    Code?.Value
    const user={forEach:()=>1}
    user.forEach?.()
    const list=undefined as number[]|undefined
    list?.forEach(()=>{})`
  const result = compile({
    target: 'lua',
    projectFileName: null,
    rootFileNames: [entry],
    sourceOverlay: new Map([[entry, program]]),
    luaTstlSyntax: true
  })
  assert.deepEqual(
    result.luaSyntaxDiagnostics?.map(({ kind, start, length }) => [kind, program.slice(start, start + length)]),
    [
      ['notAllowedOptionalAssignment', 'obj?.n'],
      ['unsupportedBuiltinOptionalCall', 'Number?.("1")'],
      ['unsupportedBuiltinOptionalCall', 'console?.log'],
      ['unsupportedBuiltinOptionalCall', '[1].forEach?.(()=>{})'],
      ['unsupportedOptionalCompileMembersOnly', 'Code?.Value']
    ]
  )
})

test('A nested literal keeps the optional tuple position of its unique destination arm', () => {
  check(
    `type Chain=[number,[number,[number,[number,number]|undefined]]]|[number,undefined]
    export function run(){
      const a:Chain=[1,[2,[3,[4,5]]]]
      const b:Chain=[1,[2,[3,undefined]]]
      return [a[1]?.[1][1]?.[0],b[1]?.[1][1]?.[0]??0]
    }`,
    'local r=module.run() assert(r[0]==4 and r[1]==0)'
  )
})

test('Realm identity comparisons distinguish the Lua environment from undefined or a user value', () => {
  check(
    'export function run(value:any){return value===globalThis}',
    'assert(module.run(_ENV) and not module.run(nil) and not module.run({}))'
  )
  const result = compile({
    target: 'lua',
    projectFileName: null,
    rootFileNames: [entry],
    sourceOverlay: new Map([[entry, 'export function leak():any{return globalThis}']])
  })
  assert.equal(result.luaSource, undefined)
  assert.ok(result.refusals.some((r) => r.reason.includes('globalThis escapes identity comparison')))
})

test('A folded delete on an absent object still yields true', () => {
  check(
    'export function run(){const table=undefined as {bar?:number}|undefined;return [delete table?.bar,table??"nil"]}',
    'local r=module.run() assert(r[0] and r[1]=="nil")'
  )
})

test('Opt-in @noSelf ambient functions and method tables receive exactly their declared arguments', () => {
  const source = `/** @noSelf */
    interface Probe {(arg:string):number}
    /** @noSelf */
    interface Holder {fn:Probe; direct:{(arg:string):number}}
    declare const probe:Probe
    declare const holder:Holder
    export function run(){return probe("a")+holder.fn("b")+holder.direct("c")}`
  check(
    source,
    `
    function probe(...) return select("#",...) end
    holder={fn=probe,direct=probe}
    assert(module.run()==3)`,
    { luaTstlSyntax: true }
  )
  // An unprovided ambient name raises ReferenceError on GetValue, even
  // when the Lua environment happens to contain a matching global.
  const missing = (calls) => `
    local calls=0
    function probe(...) calls=calls+1 return 1 end
    holder={fn=probe,direct=probe}
    local ok,err=pcall(module.run)
    assert(not ok and err.name=="ReferenceError")
    assert(calls==${calls})`
  check(source, missing(0))
  const mixed = source.replace('direct:{(arg:string):number}', 'direct(this:Holder,arg:string):number')
  check(mixed, missing(1), { luaTstlSyntax: true })
})

test('Receiverless Lua namespace member names follow the host through const aliases', () => {
  check(
    `/** @noSelf */
    declare namespace Host {
      /**
       * @customName pass
       * A description following the key.
       */
      function fail():number
    }
    export function run(){
      const alias = Host
      const fn = alias.fail
      const other: typeof Host = {fail: () => 1}
      return Host.fail() + alias.fail() + fn() + other.fail()
    }`,
    `Host={pass=function(...) assert(select("#",...)==0) return 7 end}
     assert(module.run()==22)
     Host.pass=function(...) assert(select("#",...)==0) return 8 end
     assert(module.run()==25)`,
    { luaTstlSyntax: true, luaReceiverCheck: {} }
  )
})

test('A receiverless ambient class reads named and indexed static methods from its host', () => {
  check(
    `/** @noSelf */
    declare class Actions {
      static [key:string]: (value:number) => number
      static increment(value:number):number
    }
    export function run(){return Actions.increment(10)+Actions.double(15)}`,
    `Actions={
      increment=function(...) assert(select("#",...)==1) return (...) + 1 end,
      double=function(...) assert(select("#",...)==1) return (...) * 2 end
    }
    assert(module.run()==41)
    Actions.double=function(x) return x*3 end
    assert(module.run()==56)`,
    { luaTstlSyntax: true, luaReceiverCheck: {} }
  )
})

test('An ambient iterator factory receives its implicit self and yields native multiple values', () => {
  const source = `
    type Multi<T extends unknown[]> = T & {readonly __tstlMultiReturn:true}
    type Rows = {label:string} & (()=>Multi<[string,string]>) &
      Iterable<Multi<[string,string]>> & {readonly __tstlIterable:'Iterable'}
    declare function rows(n:number):Rows
    export function run(){let out="";for(const [a,b] of rows(2))out+=a+b;return out}`
  check(
    source,
    `function rows(self,n)
       assert(self==nil and n==2)
       return function()
         if n>0 then n=n-1; return "item",string.format("%d",n) end
       end
     end
     assert(module.run()=="item1item0")`,
    { luaTstlSyntax: true }
  )
})

test('A receiverless generic Lua host may invoke a nullary callback with extra arguments', () => {
  check(
    `/** @noSelf */
    declare namespace Host {
      export function invoke<T extends (...args:any[])=>void>(callback:T):void
    }
    export function run(){
      let n=0
      Host.invoke(()=>{ n++ })
      const callback=()=>{ n+=2 }
      Host.invoke(callback)
      return n
    }`,
    'Host={invoke=function(fn) fn("extra",42) end} assert(module.run()==3)',
    { luaTstlSyntax: true }
  )
})

test('Optional call and apply project the guarded function and keep the original argument frame', () => {
  check(
    `export function run(){
      function foo(this:unknown, arg:unknown){return [this,arg]}
      const bar=foo as typeof foo|undefined
      return bar?.call(1,2)
    }`,
    'local r=module.run() assert(r[0]==1 and r[1]==2)'
  )
  check(
    `function call(f?:()=>number){return f?.apply(3)}
    export function run(){return [call(()=>4),call(undefined)??0]}`,
    'local r=module.run() assert(r[0]==4 and r[1]==0)'
  )
})

test('An uninitialized module callback is undefined when first read in a function', () => {
  check(
    `let pending:((s:string)=>string)|undefined
    export function run(){
      const fn=pending || ((s:string)=>s)
      return fn("fallback")
    }`,
    'assert(module.run()=="fallback")'
  )
})

test('A namespace installs its function on the existing class constructor', () => {
  check(
    `class Source { label() {return "class"} }
    namespace Source { export function echo(s:string) {return s} }
    export function run() {
      const read:(s:string)=>string = Source.echo
      return read("merged") + new Source().label()
    }`,
    'assert(module.run()=="mergedclass")'
  )
})

test('Closed over declarations without writes stay undefined in their owning frame', () => {
  check(
    `export function __main() {
        let x, y, z, rest;
        function test({ x }: { x: boolean }) {
            return { x, y, z, rest };
        }

        return test({x:true});
    }`,
    'local r=module.__main() assert(r.x and r.y==nil and r.z==nil and r.rest==nil)'
  )
})

test('Opt-in Lua receiver checks preserve the assignment site, nested callback path and explicit receiver', () => {
  function diagnose(program, noImplicitSelf = false) {
    const output = compile({
      target: 'lua',
      projectFileName: null,
      rootFileNames: [entry],
      sourceOverlay: new Map([[entry, program]]),
      luaReceiverCheck: { noImplicitSelf }
    })
    const diagnostics = output.luaReceiverDiagnostics ?? []
    if (diagnostics.length) assert.equal(output.luaSource, undefined)
    return diagnostics.map(({ kind, start, length, name }) => [kind, program.slice(start, start + length), name])
  }
  const plain = 'function echo(this:void,s:string) {return s}'
  const implicit = 'function echo(s:string) {return s}'
  const assignment = 'const fn:(s:string)=>string = echo'
  assert.deepEqual(diagnose(plain + assignment), [['unsupportedSelfFunctionConversion', 'echo', undefined]])
  assert.deepEqual(diagnose(plain + assignment, true), [])
  assert.deepEqual(diagnose('/** @noSelfInFile */ ' + plain + assignment), [])
  assert.deepEqual(diagnose('/** @noSelfInFile */\n\n/** @internal */\n' + plain + assignment), [])
  assert.deepEqual(
    diagnose(`interface Events { a():void; [key:string]:(this:void)=>void }
      declare function handle<T extends "a" | "b">(callback:Events[T]):void
      handle<"a">(() => {})`),
    [['unsupportedOverloadAssignment', '() => {}', 'callback']]
  )
  assert.deepEqual(diagnose(implicit + 'const fn:(this:void,s:string)=>string = echo'), [
    ['unsupportedNoSelfFunctionConversion', 'echo', undefined]
  ])
  assert.deepEqual(diagnose(plain + 'declare function call(obj:{fn:(s:string)=>string}):void; call({fn:echo})'), [
    ['unsupportedSelfFunctionConversion', '{fn:echo}', 'obj.fn']
  ])
  assert.deepEqual(diagnose('interface Mixed { (this:any,s:string):string; (this:void):string } declare const echo:Mixed;' + assignment), [
    ['unsupportedOverloadAssignment', 'echo', undefined]
  ])
  assert.deepEqual(diagnose('/** @noSelf */ namespace N { export function echo(s:string){return s} } const fn:(s:string)=>string=N.echo'), [
    ['unsupportedSelfFunctionConversion', 'N.echo', undefined]
  ])
})
test('pairs reads live module exports after a write', () => {
  check(
    'export let n=1;export function inc(){n++}',
    'module.inc() local seen={} for k,v in pairs(module) do seen[k]=v end assert(seen.n==2 and seen.inc==module.inc)'
  )
})

test('Own properties stay on the original closure through hoisting, aliases and recursion', () => {
  check(
    `
 export function run(){
   foo.suffix="!"
   function foo(n:number):string{return n?foo(n-1)+foo.suffix:"ok"}
   const alias=foo
   foo.suffix="?"
   return alias(2)+alias.suffix
 }`,
    'assert(module.run()=="ok???")'
  )
})

test('An exported uninitialized binding owns a live cell even without a module read', () => {
  check('let a:any; export {a}; export function change(){a=42}', 'assert(module.a==nil);module.change();assert(module.a==42)')
})

test('Function constrains the callable but permits any arguments and result', () => {
  check(
    `export function run(){
    const f:Function=(n:number,s:string)=>n+s
    return f(4,"b")
  }`,
    'assert(module.run()=="4b")'
  )
})
test('Forwarded calls accept string and erased record receivers without selecting an intrinsic', () => {
  check(
    `export function run(){
    function join(this:string, suffix:string){return this+suffix}
    const fn:(...args:any)=>any=function(this:{a:number},s:string){return this.a+s}
    return [join.call("foo","bar"),fn.apply({a:4},["b"]),fn.call({a:5},"c")]
  }`,
    'local r=module.run() assert(r[0]=="foobar" and r[1]=="4b" and r[2]=="5c")'
  )
})

test('A function reads its current property on each call, including before installation', () => {
  check(
    `
    export function run(){
      function foo(s:string){return s+foo.bar}
      const before=foo("first:")
      foo.bar="bar"
      return before+"/"+foo("foo")+foo.bar
    }`,
    'assert(module.run()=="first:undefined/foobarbar")'
  )
})

test('Direct Function forwarding preserves scalar receivers and evaluates apply arguments once', () => {
  check(
    `export function run(){
    let i=0
    const f:Function=function(this:number,n:number){return this+n}
    const g:(...values:any)=>any=function(this:number){return this+3}
    return [f.apply(4,[++i]),f.call(6,++i),g.apply(9),i]
  }`,
    'local r=module.run() assert(r[0]==5 and r[1]==8 and r[2]==12 and r[3]==2)'
  )
})

test('Binding an immutable Function or rest view captures the finite closure and receiver', () => {
  check(
    `export function run(){
    const a:Function=function(this:{v:number},s:string,t:string){return this.v+s+t}
    const b:(...args:any)=>any=function(this:{v:number},s:string,t:string){return this.v+s+t}
    return [a.bind({v:1},"b")("c"),b.bind({v:2},"d")("e")]
  }`,
    'local r=module.run() assert(r[0]=="1bc" and r[1]=="2de")'
  )
})

test('A namespace initializes the original function object exactly once', () => {
  check(
    `
    let calls=0
    function value(){calls++;return "bar"}
    function foo(s:string){return s}
    namespace foo { export const bar=value() }
    export function run(){return foo("foo")+foo.bar+calls}
  `,
    'assert(module.run()=="foobar1")'
  )
})

test('Global augmentations share cells with properties without exposing the Lua environment', () => {
  check(
    `
    declare global {var published:string;var action:()=>string}
    export function run(){
      globalThis.published="ok"
      action=()=>published
      return globalThis.action()
    }
  `,
    'assert(module.run()=="ok" and _ENV.published==nil and _ENV.action==nil)'
  )
})
test('Missing identifiers throw while typeof sees undefined', () => {
  check(
    `
    declare const absent:string
    export function run(){return absent}
    export function kind(){return typeof absent}
  `,
    'local ok,e=pcall(module.run);assert(not ok and e.name=="ReferenceError");assert(module.kind()=="undefined")'
  )
})

test('A host-declared alias of the realm uses the same identity and respects shadowing', () => {
  check(
    `
      declare const _G:typeof globalThis
      export function same(){return globalThis === _G}
      export function shadow(){const _G={};return globalThis === _G}
    `,
    'assert(module.same() and not module.shadow())',
    { globalThisAliases: ['_G'] }
  )
})

test('Static calls resolve during field initialization and through lexical super', () => {
  check(
    `export function run(){
      class Parent {
        static label=Parent.message("field")
        static message(text:string){return "parent:"+text}
      }
      class Child extends Parent {
        static message(text:string){return super.message(text)+":child"}
      }
      return Parent.label+" "+Child.message("call")
    }`,
    'assert(module.run()=="parent:field parent:call:child")'
  )
})

test('Replacing a method with an arrow preserves its arguments and identity', () => {
  check(
    `export function run(){
      class Source {read(x:number){return x+1}}
      const source=new Source()
      const replacement=(n:number)=>n+2
      source.read=replacement
      return source.read===replacement && source.read(40)===42
    }`,
    'assert(module.run())'
  )
})

test('A variadic higher-order function can invoke a void callback through an any result', () => {
  check(
    `export function run(){
      let total=0
      const wrap=(fn:(...args:any[])=>any)=>(...args:any[])=>fn(...args)
      const fn=wrap((x,y,z)=>{total=7})
      return fn.length===0 && fn(1,2,3)===undefined && total===7
    }`,
    'assert(module.run())'
  )
})

test('An anonymous default class exposes its constructor name', () => {
  check('export default class {static message(){return "ready"}}', 'assert(module.default.name=="default")')
})

test('Constructors initialize the base selected by a single factory evaluation', () => {
  check(
    `export function run(){
      let calls=0
      function base() {
        calls++
        return class {
          n:number
          constructor(value:number){this.n=value}
          read(){return this.n}
        }
      }
      class Child extends base() {
        constructor(value:number){super(value)}
        read(){return super.read()+1}
      }
      const a=new Child(10)
      const b=new Child(30)
      return [calls,a.read(),b.read()]
    }`,
    'local values=module.run() assert(values[0]==1 and values[1]==11 and values[2]==31)'
  )
})

test('Local class assertions retain the instance through repeated method calls', () => {
  check(
    `export function run(){
      class Add { add(out:{n:number}){out.n+=2} }
      let value:any = new Add()
      const out = {n:0}
      ;(value as Add).add(out)
      ;(value as Add).add(out)
      return out.n
    }`,
    'assert(module.run()==4)'
  )
})

test('Default null preserves the explicit null arm and distinguishes it from omission', () => {
  check(
    `function select(x=null){return x}
    export const omitted=select()===null
    export const provided=select(null)===null
    export const missing=select(undefined)===null`,
    'assert(module.omitted and module.provided and module.missing)'
  )
})

test('realm presence distinguishes undefined globals from local and host names', () => {
  check(
    `export function read() {
    { let hidden = 1 }
    (globalThis as any).written = undefined
    return !("hidden" in globalThis) && !("print" in globalThis) && "written" in globalThis
  }`,
    'assert(module.read())'
  )
})

test('Lua ambient environment survives shorthand and local shadowing', () => {
  check(
    `declare const _G:any
  export function read(){return ({_G})._G.sample}
  export function shadow(){const _G={sample:5};return ({_G})._G.sample}`,
    'sample=9;assert(module.read()==9 and module.shadow()==5)',
    { luaTstlSyntax: true, globalThisAliases: ['_G'] }
  )
})

test('dynamic compound addition preserves string or number and evaluates the base once', () => {
  check(
    `export function read(value:any){
    let visits=0
    const obj={value}
    function get(){visits++;return obj}
    get().value+=4
    return visits===1 ? obj.value : undefined
  }`,
    'assert(module.read(3)==7 and module.read("x")=="x4")'
  )
})

test('Lua script result preserves false instead of returning an empty namespace', () => {
  check(
    `{const hidden=true}
  // @ts-ignore
  return "hidden" in globalThis`,
    'assert(module==false)',
    { luaTstlTables: true, luaTstlSyntax: true }
  )
})

test('TSTL uses the calling signature after a callback passes through any', () => {
  const source = `
    export function read() {
      const relay:any=(fn:(this:void,...args:any[])=>any,...args:any[])=>fn(...args)
      const contextual:(this:void,s:string)=>string = s=>s
      return {
        arrow: relay((s:string)=>s,0,"arrow"),
        explicit: relay(function(this:any,s:string){return s},0,"self"),
        plain: relay(function(this:void,s:string){return s},"plain"),
        contextual: relay(contextual,"contextual")
      }
    }`
  const checks = 'local r=module.read(); assert(r.plain=="plain" and r.contextual=="contextual"); '
  check(source, checks + 'assert(r.arrow==0 and r.explicit==0)')
  check(source, checks + 'assert(r.arrow=="arrow" and r.explicit=="self")', { luaTstlSyntax: true, luaReceiverCheck: {} })
  check(source, checks + 'assert(r.arrow==0 and r.explicit=="self")', { luaTstlSyntax: true, luaReceiverCheck: { noImplicitSelf: true } })
})

test('TSTL receiverless overloads preserve the guarded primitive occupying self', () => {
  const source = `
    class Label {
      prefix="label:"
      format(s:string):string
      format(this:void,prefix:string,s:string):string
      format(s:string) {
        if(typeof this==="string") return this+s
        return this.prefix+s
      }
    }
    export function read(){
      const label=new Label()
      return [label.format("one"), label.format("given:", "two")]
    }`
  check(source, 'local r=module.read(); assert(r[0]=="label:one" and r[1]=="label:given:")')
  check(source, 'local r=module.read(); assert(r[0]=="label:one" and r[1]=="given:two")', { luaTstlSyntax: true, luaReceiverCheck: {} })
})

test('TSTL bare calls receive private realm globals only in non-strict scripts', () => {
  const options = { luaTstlTables: true, luaTstlSyntax: true, luaReceiverCheck: {}, closedScriptScope: true }
  const source = `
    ;(globalThis as any).label="realm"
    function read(this:any) { return this===undefined ? "strict" : this.label }
  `
  const script = source + '\n// @ts-ignore\nreturn read()'
  check(script, 'assert(module=="realm" and _G.label==nil)', options)
  check('"use strict";' + script, 'assert(module=="strict")', options)
  check(source + 'export const value=read()', 'assert(module.value=="strict")', options)
})

test('Debug calls retain names for fixed receiverless closures and float semantics for consumed arguments', () => {
  const other = resolve(import.meta.dirname, 'lua-debug-import.ts')
  const result = compile({
    target: 'lua',
    projectFileName: null,
    rootFileNames: [entry],
    sourceOverlay: new Map([
      [
        entry,
        'import { answer, square, x } from "./lua-debug-import"; export const a=answer(41); export const b=square(4294967296); export const c=x'
      ],
      [
        other,
        `/** @noSelfInFile **/
        export const answer:Function=()=>42;
        export const square:Function=(n:number)=>n*n;
        export const x=answer(11);`
      ]
    ]),
    luaTstlSyntax: true,
    luaTstlTables: true,
    luaSourceMap: true,
    luaDebugNames: true,
    luaReceiverCheck: {}
  })
  assert.ok(result.luaSource, JSON.stringify(result.refusals))
  assert.ok(result.luaSource.includes('answer(41)'))
  assert.ok(result.luaSource.includes('answer(11)'))
  assert.ok(result.luaSource.includes('square(4294967296.0)'))
  runLuaPython(['import sys; from lupa.lua54 import LuaRuntime; LuaRuntime().execute(sys.stdin.read())'], {
    input: 'local m=(function()\n' + result.luaSource + '\nend)()\nassert(m.a==42 and m.b==2.0^64 and m.c==42)'
  })
})

test('Receiverless class methods keep their argument positions across callback boundaries', () => {
  const source = `
    /** @noSelf */
    class Label {
      prefix(s:string) { return "p:"+s }
      static suffix(s:string) { return s+":s" }
    }
    class Text {
      static read(this:void,s:string) { return s }
      read(this:void,s:string) { return s }
    }
    const label=new Label()
    const text=new Text()
    function call(fn:(this:void,s:string)=>string){return fn("value")}
    export function read(){
      const fn:(this:void,s:string)=>string=label.prefix
      const group:{run:(this:void,s:string)=>string}={run:Label.suffix}
      return [fn("one"),group.run("two"),call(text.read),call(Text.read),label.prefix("three"),Label.suffix("four")]
    }`
  const checks =
    'local r=module.read(); assert(r[0]=="p:one" and r[1]=="two:s" and r[2]=="value" and r[3]=="value" and r[4]=="p:three" and r[5]=="four:s")'
  check(source, checks)
  check(source, checks, { luaTstlSyntax: true, luaReceiverCheck: {} })
})
