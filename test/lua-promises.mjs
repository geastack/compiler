import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import test from 'node:test'
import { compile } from '../dist/compiler.js'

const entry = resolve(import.meta.dirname, 'lua-promises.ts')
function check(source, checks, luaPromiseMode = 'queued', luaTstlTables = false) {
  const result = compile({
    target: 'lua',
    luaPromiseMode,
    luaTstlTables,
    projectFileName: null,
    rootFileNames: [entry],
    sourceOverlay: new Map([[entry, source]])
  })
  assert.ok(result.luaSource, JSON.stringify(result.refusals.length ? result.refusals : result.diagnostics.diagnostics.slice(0, 3)))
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
      input: 'local module = (function()\n' + result.luaSource + '\nend)()\n' + checks
    }
  )
}

test('Lua async functions pause before a fulfilled value and preserve FIFO jobs across nested async calls', () => {
  check(
    `class Work {
    step = 0
    async twice(n:number) { return n * 2 }
    async go(n:number) {
      this.step = 1
      const x = await Promise.resolve(n)
      this.step = 2
      const y = await this.twice(x)
      this.step = 3
      return y+1
    }
    async direct(n:number) { return await n }
    chain(n:number) { return Promise.resolve(n).then(v => v*3).finally(()=>{ this.step = 4 }) }
    create(n:number) { return new Promise<number>(resolve=>{ resolve(n); resolve(n+1) }) }
    pending() { return new Promise<number>(()=>{}) }
  } new Work()`,
    `
local w=module.create()
local x=w:go(3)
assert(x.state=='pending' and w.step==1)
local observed
local y=w:direct(9)
assert(y.state=='pending')
y["then"](y,function(v) observed=w.step; return v end)
x:drain()
assert(observed==3 and w.step==3 and x.value==7 and x.state=='fulfilled')
assert(y.state=='fulfilled' and y.value==9)
local c=w:chain(4)
assert(c.state=='pending' and w.step==3)
c:drain()
assert(c.state=='fulfilled' and c.value==12 and w.step==4)
assert(w:create(10).value==10)
local pending=w:pending()
pending:drain()
assert(pending.state=='pending')
`
  )
})

test('Lua async rejection propagates to await and finally preserves the outcome', () => {
  check(
    `class Work {
    async fail():Promise<number> { throw 42 }
    async forward() { return await this.fail() }
    recover() { return this.fail().catch(()=>7).finally(()=>{}) }
    rejected() { return Promise.reject<number>('bad') }
  } new Work()`,
    `
local w=module.create()
local x=w:forward()
local y=w:recover()
x:drain()
assert(x.state=='rejected' and x.value==42)
assert(y.state=='fulfilled' and y.value==7)
assert(w:rejected().state=='rejected' and w:rejected().value=='bad')
`
  )
})

test('Promise collection methods preserve input order and settle once', () => {
  check(
    `class Work {
    all(n:number){return Promise.all([Promise.resolve(n),Promise.resolve(2)])}
    race(n:number){return Promise.race([Promise.resolve(n),Promise.resolve(2)])}
    any(n:number){return Promise.any([Promise.resolve(n),Promise.resolve(2)])}
  } new Work()`,
    `
local w=module.create()
local a,r,v=w:all(8),w:race(8),w:any(8)
assert(a.state=='pending' and r.state=='pending' and v.state=='pending')
a:drain()
assert(a.state=='fulfilled' and a.value.length==2 and a.value[0]==8 and a.value[1]==2)
assert(r.state=='fulfilled' and r.value==8 and v.state=='fulfilled' and v.value==8)
`
  )
})

test('Promise.allSettled keeps rejection reasons and fulfillment payloads distinct', () => {
  check(
    `class Work {
    settled(n:number){return Promise.allSettled([Promise.resolve(n),Promise.reject<number>("bad")])}
    first(){return Promise.any([Promise.reject<number>("bad"),Promise.resolve(2)])}
    failed(){return Promise.any([Promise.reject<number>("a"),Promise.reject<number>("b")])}
  } new Work()`,
    `
local w=module.create()
local all,first,failed=w:settled(9),w:first(),w:failed()
all:drain()
assert(all.state=='fulfilled' and all.value[0].status=='fulfilled' and all.value[0].value==9)
assert(all.value[1].status=='rejected' and all.value[1].reason=='bad')
assert(first.state=='fulfilled' and first.value==2)
assert(failed.state=='rejected' and failed.value.name=='AggregateError')
assert(failed.value.errors[0]=='a' and failed.value.errors[1]=='b')
`
  )
})

test('Await resumes a suspended coroutine, chained thenables settle once, catch receives a rejection', () => {
  check(
    `class Tasks {
    async forward(p:Promise<number>){ return (await p)+1 }
    async call(n:number){return await Promise.resolve(n).then(x=>Promise.resolve(x+1))}
    async caught(){try{return await Promise.reject<number>('bad')}catch{return 4}}
    pass(){return Promise.reject<number>('err').finally(()=>{})}
    empty(){return Promise.resolve()}
  } new Tasks()`,
    `
local a=module.create()
local x=a:call(7)
local y=a:forward(x)
local z=a:caught()
local failure=a:pass()
assert(y.state=='pending' and z.state=='pending')
y:drain()
assert(x.state=='fulfilled' and x.value==8 and y.state=='fulfilled' and y.value==9)
assert(z.state=='fulfilled' and z.value==4)
assert(failure.state=='rejected' and failure.value=='err')
assert(a:empty().state=='fulfilled' and a:empty().value==nil)
`
  )
})

test('instanceof Promise recognizes async results and rejects unrelated objects', () => {
  check(
    `async function f(){return await Promise.resolve(3)}
    class Work {
      asyncResult() { return f() instanceof Promise }
      constructed() { return new Promise<number>(resolve=>resolve(1)) instanceof Promise }
      unrelated() { return this instanceof Promise }
      array() { return [1,2] instanceof Promise }
    }
    new Work()`,
    `local a = module.create()
    assert(a:asyncResult() and a:constructed())
    assert(not a:unrelated() and not a:array())`
  )
})

test('TSTL mode runs immediate reactions and exposes numeric states without losing falsy reasons', () => {
  check(
    `
export function run(){
 const values:any[]=[]
 const p=Promise.resolve(3)
 p.then(x=>values.push(x))
 const r=Promise.reject(false)
 r.catch(reason=>values.push(reason))
 return {values,p,r}
}
export async function many(){
 let n=0
 while(n<10000) n=await Promise.resolve(n+1)
 return n
}`,
    `
local r=module.run()
assert(r.values.length==2 and r.values[0]==3 and r.values[1]==false)
assert(r.p.state==1 and r.p.value==3)
assert(r.r.state==2 and r.r.value==nil and r.r.rejectionReason==false)
assert(module.many().value==10000)
`,
    'tstl'
  )
})

test('Lua exports destructured identifiers including renamed and nested bindings', () => {
  check(
    'export const {x:renamed,nested:{a}}={x:true,nested:{a:42}}; export const [first, ,third]=[2,3,4]',
    'assert(module.renamed==true and module.x==nil and module.a==42 and module.first==2 and module.third==4)'
  )
})

test('A dynamically stored resolver remains callable and invalid dynamic calls throw', () => {
  check(
    `
export function run(){
 let resolve:any
 const p=new Promise<string>(res=>{resolve=res})
 resolve("done")
 return p
}
export function call(fn:any){fn("x")}
`,
    `
local p=module.run()
assert(p.state=="fulfilled" and p.value=="done")
local got
module.call(function(s) got=s end)
assert(got=="x")
local ok,why=pcall(module.call,42)
assert(not ok and why:find("not callable"))
`
  )
})

test('Opt-in TSTL syntax diagnostics target the declared ABI and exclude type positions', () => {
  for (const [source, kind] of [
    ['var x=3;export {x}', 'unsupportedVarDeclaration'],
    ['declare const $external:number;export const x=$external', 'invalidAmbientIdentifierName'],
    ['export const x=await Promise.resolve(3)', 'awaitMustBeInAsyncFunction'],
    ['export async function* f(){yield 1}', 'unsupportedAsyncGenerator'],
    ['export async function f(){for await(const x of [1]){} }', 'unsupportedForAwaitOf'],
    ['declare var x:number;export type T=typeof x', undefined]
  ]) {
    const result = compile({
      target: 'lua',
      projectFileName: null,
      rootFileNames: [entry],
      sourceOverlay: new Map([[entry, source]]),
      luaTstlSyntax: true
    })
    assert.deepEqual(result.luaSyntaxDiagnostics?.map((d) => d.kind) ?? [], kind ? [kind] : [], source)
    if (kind) assert.equal(result.luaSource, undefined)
  }
})

test('Promise handler merging void and undefined selects the nullish fallback', () => {
  check(
    'export const p=Promise.resolve("ok").then(()=>undefined,()=>{}).then(value=>value??"fallback")',
    'assert(module.p.value=="fallback")',
    'tstl'
  )
})
test('TSTL array pushes use the sequence border while default pushes retain trailing undefined', () => {
  const source = 'export const a:any[]=[];function add(...v:any[]){a.push(...v)}add("value",undefined)'
  check(source, 'assert(module.a.length==2 and module.a[0]=="value")')
  check(source, 'assert(module.a.length==1 and module.a[0]=="value")', 'queued', true)
})

test('TSTL table conventions are opt-in and preserve native error classes', () => {
  const source = `/// <reference lib="esnext" />
 export function run(){
 const a=[1,2,3]
 a.length=7
 const n=a.length
 const filled=[1,2,3].fill(42,0,6)
 const empty=Array.isArray({})
 const s=String({})
 let caught=false
 try{a.with(10,0)}catch(e){caught=e instanceof RangeError}
 return {n,filled,empty,s,caught}
 }`
  check(source, 'local t=module.run();assert(t.n==7 and t.filled.length==3 and not t.empty and t.s=="[object Object]" and t.caught)')
  check(
    source,
    'local t=module.run();assert(t.n==3 and t.filled.length==6 and t.empty and t.s:find("^table:") and t.caught)',
    'queued',
    true
  )
})

test('Optional array prototype calls, forwarded push arguments and empty callback receivers', () => {
  check(
    `
 export function read(a?:number[]){return a?.indexOf(2)}
 export function run(){
 const array=[0]
 function push(...args:any[]){return array.push(...args)}
 const n=push(1,2,3)
 return {array,n}
 }
 export const empty=[].filter(v=>v>1)
 `,
    `local result=module.run()
 assert(result.n==4 and result.array[3]==3)
 assert(module.read(result.array)==2 and module.read()==nil)
 assert(module.empty.length==0)`
  )
})
