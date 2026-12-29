import assert from 'node:assert/strict'
import { runLuaPython } from '../scripts/lua-test-runtime.mjs'
import { resolve } from 'node:path'
import test from 'node:test'
import { compile } from '../dist/compiler.js'
import ts from 'typescript'
import { unboundScriptGlobals } from '../scripts/tstl-lua-modules.mjs'

const entry = resolve(import.meta.dirname, 'lua-emission.ts')
function build(source, options = {}) {
  const result = compile({
    target: 'lua',
    projectFileName: null,
    rootFileNames: [entry],
    sourceOverlay: new Map([[entry, source]]),
    closedScriptScope: true,
    luaTstlSyntax: true,
    luaTstlTables: true,
    luaSourceMap: true,
    luaDebugNames: true,
    luaPreserveLocals: true,
    luaReceiverCheck: {},
    ...options
  })
  assert.ok(result.luaSource, JSON.stringify([result.refusals.at(-1), result.diagnostics.diagnostics[0]?.message]))
  return result.luaSource
}

function run(lua, check, before = '', versions = ['lua54']) {
  runLuaPython(
    [
      [
        'import sys,importlib',
        'code=sys.stdin.read()',
        'for v in sys.argv[1:]:',
        '    importlib.import_module("lupa."+v).LuaRuntime().execute(code)'
      ].join('\n'),
      ...versions
    ],
    { input: before + '\nlocal m=(function()\n' + lua + '\nend)()\n' + check }
  )
}

test('a rest-only multiple return and a single tuple projection forward Lua varargs', () => {
  const lua = build(`
    type Multi<T extends any[]> = T & { readonly __tstlMultiReturn: any }
    declare const many: (<T extends any[]>(...args:T)=>Multi<T>) & { readonly __tstlExtension: 'MultiFunction' }
    export function forward(...args:string[]) { return many(...args) }
    export function second(...args:string[]) { return forward(...args)[1] }
    export function mutated(...args:string[]) { args[1] = 'changed'; return many(...args) }
  `)
  assert.match(lua, /return \.\.\. end/)
  assert.match(lua, / = select\(2,/)
  run(
    lua,
    `
    assert(select("#",m.forward()) == 0)
    local tuple=table.pack(m.forward("a",nil,"c",nil))
    assert(tuple.n==4 and tuple[1]=="a" and tuple[2]==nil and tuple[3]=="c" and tuple[4]==nil)
    assert(m.second("a","b","c")=="b" and select("#",m.second("a","b","c"))==1)
    assert(m.second("a")==nil and m.second("a",nil,"c")==nil)
    local a,b,c=m.mutated("a","b","c")
    assert(a=="a" and b=="changed" and c=="c")
  `
  )
})

test('an undefined default reuses the incoming parameter but a null default still runs', () => {
  const lua = build('export function identity(x:string | undefined=undefined){return x}')
  assert.doesNotMatch(lua, /~= nil/)
  run(lua, 'assert(m.identity()==nil and m.identity("given")=="given")')
  run(build('export function fallback(x:string | null=null){return x}'), 'assert(m.fallback()~=nil and m.fallback("given")=="given")')
})

test('Math.atan2 uses both arguments across quadrants and preserves the sign of zero', () => {
  const code = 'export function angle(y:number,x:number) { return Math.atan2(y,x) }'
  const check = `
    assert(math.abs(m.angle(4,5)-0.6747409422235526)<1e-15)
    assert(math.abs(m.angle(4,-5)-2.4668517113662407)<1e-15)
    assert(math.abs(m.angle(-4,-5)+2.4668517113662407)<1e-15)
    assert(math.abs(m.angle(-4,5)+0.6747409422235526)<1e-15)
    local negativeZero = -1/math.huge
    assert(m.angle(negativeZero,-1)==-math.pi)
    assert(m.angle(0,-1)==math.pi)
    assert(1/m.angle(negativeZero,1)==-math.huge)
    assert(1/m.angle(0,1)==math.huge)
  `
  const current = build(code)
  run(current, check)
  assert.equal(current, build(code, { luaLanguageVersion: '5.4' }))
  run(build(code, { luaLanguageVersion: 'universal' }), check, '', ['lua51', 'lua52', 'lua53', 'lua54', 'lua55'])
})

test('Unpacking and destructuring preserve rest offsets, tuple values and omitted positions', () => {
  const source = `
    function split(a:number,b:number,...rest:number[]) { return {a,b,rest} }
    const input=[0,1,2,3] as const
    export const call=split(...input)
    export const literal=[...[0,1,2]]
    const array=[3,5,1]
    const [a,b,c]=array
    export const values={a,b,c}
    const tuple:[string]|[]=["bar"]
    let x:string
    ;[x]=tuple
    export const text=x
    const [first,,last]=array
    export const skipped=[first,last]
  `
  const check = `
    assert(m.call.a==0 and m.call.b==1 and m.call.rest.length==2)
    assert(m.call.rest[0]==2 and m.call.rest[1]==3)
    assert(m.literal.length==3 and m.literal[0]==0 and m.literal[1]==1 and m.literal[2]==2)
    assert(m.values.a==3 and m.values.b==5 and m.values.c==1)
    assert(m.text=="bar" and m.skipped[0]==3 and m.skipped[1]==1)
  `
  run(build(source), check)
  run(build(source, { luaLanguageVersion: 'universal' }), check, '', ['lua51', 'lua52', 'lua54'])
})

test('String template spans preserve contents and do not call host tostring on strings', () => {
  const source = [
    'const msg = "" as string',
    'const quoted = "" as "literal"',
    'const intersection = "" as string & unknown',
    'export const a = `\${msg}`',
    'export const b = `\${quoted}`',
    'export const c = `\${intersection}`',
    'export function copy(s:string){return `\${s}`}'
  ].join('\n')
  const check = 'assert(m.a=="" and m.b=="" and m.c=="" and m.copy("表𐐷")=="表𐐷")'
  const before = 'local original=tostring;function tostring(s) assert(type(s)~="string"); return original(s) end'
  run(build(source), check, before)
  run(build(source, { luaLanguageVersion: 'universal' }), check, before, ['lua51', 'lua52', 'lua54'])
})

test('An opt-in script host exposes only its top-level declarations, with live reads and writes', () => {
  const code = 'function foo() {}\nconst bar = 123;'
  const absent = 'assert(foo==nil and bar==nil)'
  run(build(code), absent)
  run(build(code, { luaScriptGlobals: true, luaTstlSyntax: false }), absent)
  run(build(code, { luaScriptGlobals: true }), 'assert(type(foo)=="function" and bar==123);foo()')
  run(build(code + '\nexport {}', { luaScriptGlobals: true }), absent)
  run(
    build('const type="user";const and=123;const $=42', { luaScriptGlobals: true }),
    'assert(type(type)=="function" and ____type=="user" and ____and==123 and _____24==42)'
  )
  run(
    build('let state=1;function bump(){return ++state} for(let val=0;val<2;++val){}', { luaScriptGlobals: true, luaSourceMap: false }),
    'assert(state==1 and val==nil);state=40;assert(bump()==41 and state==41)'
  )
})

test('A script publishes destructuring leaves including aliases, nested names and array positions', () => {
  const code = `
    const obj = { value1:1, value2:2 }
    const {value2} = obj
    let {inner:{field:value4}} = {inner:{field:4}}
    let [,sixth] = [5,6]
    function sum(){ return value2 + value4 + sixth }
    { const {hidden} = {hidden:42} }
  `
  run(
    build(code, { luaScriptGlobals: true }),
    'assert(value2==2 and value4==4 and sixth==6 and field==nil and hidden==nil); value4=40; assert(sum()==48)'
  )
  run(build(code + 'export {}', { luaScriptGlobals: true }), 'assert(value2==nil and value4==nil and sixth==nil and sum==nil)')
})

test('Both LuaIterable forms deliver distinct return slots and stop on a nil first return', () => {
  const declarations = `
    type Multi<T extends unknown[]> = T & { readonly __tstlMultiReturn:any }
    type Values<T>=Iterable<T>&((this:void)=>T)&{ readonly __tstlIterable:'Iterable' }
    type Pairs=Values<Multi<[number,number]>>
    declare const iterable:Pairs
    declare function iterator():{ a:string } & Values<Multi<[string,string]>>
  `
  const code =
    declarations +
    `
    export const seen:string[]=[]
    for(const [a,b] of iterable) seen.push(String(a)+":"+String(b))
    for(const [a,b] of iterator()) seen.push(a+":"+b)
  `
  const before = `
    local numeric,words=0,0
    function iterable()
      numeric=numeric+1
      if numeric<3 then return numeric,3*numeric end
      return nil,99
    end
    function iterator()
      return function()
        words=words+1
        if words<3 then return "x"..words,"y"..words end
        return nil,"unused"
      end
    end
  `
  run(
    build(code),
    `
    assert(numeric==3 and words==3 and m.seen.length==4)
    assert(m.seen[0]=="1:3" and m.seen[1]=="2:6" and m.seen[2]=="x1:y1" and m.seen[3]=="x2:y2")
    assert(a==nil and b==nil)
  `,
    before
  )
})

test('The adapter retains explicitly branded iterator hosts in scripts with empty loop bodies (#1591)', () => {
  const source = `
    type Multi<T extends unknown[]> = T & { readonly __tstlMultiReturn:any }
    type Values<T>=Iterable<T>&((this:void)=>T)&{ readonly __tstlIterable:'Iterable' }
    type Alias = Values<Multi<[number,number]>>
    declare const iterable: Alias
    declare function iterator(): { a:string } & Values<Multi<[string,string]>>
    declare const plain: Iterable<number>
    declare const wrong: {readonly __tstlIterable:'Unrelated'} & (()=>number)
    declare function overloaded(): Alias
    declare function overloaded(n:number): number
    for (const [a,b] of iterable) {}
    for (const [a,b] of iterator()) {}
  `
  const options = { strict: true, types: [], target: ts.ScriptTarget.ESNext }
  const host = ts.createCompilerHost(options)
  const read = host.getSourceFile
  host.getSourceFile = (name, ...args) => (name === entry ? ts.createSourceFile(name, source, options.target, true) : read(name, ...args))
  const program = ts.createProgram([entry], options, host)
  const builder = { getProgram: () => program }
  assert.deepEqual(program.getSemanticDiagnostics(program.getSourceFile(entry)), [])
  const linkage = []
  const native = unboundScriptGlobals(ts, builder, entry, linkage, false)
  assert.deepEqual(linkage, [])
  const unbound = unboundScriptGlobals(ts, builder, entry, linkage, true)
  assert.deepEqual(unbound, native)
  assert.deepEqual(linkage, ['iterable', 'iterator'])
  const missing = new Set([...unbound].filter((name) => !linkage.includes(name)))
  assert.deepEqual([...missing], ['plain', 'wrong', 'overloaded'])
  const lua = build(source, { luaScriptGlobals: true, unboundScriptGlobals: missing })
  run(
    lua,
    'assert(n==3 and words==3 and factory==1 and a==nil and b==nil)',
    `
    local n,words,factory=0,0,0
    function iterable()
      n=n+1;assert(n<=3)
      if n==3 then return nil,99 end
      return n,3*n
    end
    function iterator()
      factory=factory+1
      return function()
        words=words+1;assert(words<=3)
        if words==3 then return nil,"unused" end
        return "x","y"
      end
    end
  `
  )
})

test('Only explicit empty TSTL namespaces publish a host table, preserving existing script objects', () => {
  const code = 'namespace TestSpace {}'
  const script = build(code, { luaScriptGlobals: true })
  run(script, 'assert(type(TestSpace)=="table" and next(TestSpace)==nil)')
  run(script, 'assert(rawequal(TestSpace,original))', 'local original={existing=true}; TestSpace=original')
  run(build('export ' + code), 'assert(TestSpace==nil and type(m.TestSpace)=="table" and next(m.TestSpace)==nil)')
  run(build('export ' + code, { luaTstlSyntax: false }), 'assert(TestSpace==nil and m.TestSpace==nil)')
  run(
    build('declare namespace Declared {} namespace Types { export type T=number }', { luaScriptGlobals: true }),
    'assert(Declared==nil and Types==nil)'
  )
})

test('Annotated enum values remain readable directly and through a namespace', () => {
  const source = `
    /** @compileMembersOnly */
    enum Local { A=0, B=2, C, D="D" }
    namespace Test {
      /** @compileMembersOnly */
      export enum Inner { A="A", B="B" }
    }
    export const values={a:Local.A,b:Local.B,c:Local.C,d:Local.D}
    export const name=Test.Inner.A
  `
  run(build(source), 'assert(m.values.a==0 and m.values.b==2 and m.values.c==3 and m.values.d=="D" and m.name=="A")')
})

test('Member-only enum exports project the existing enum cells at both public boundaries', () => {
  const code = `
    /** @compileMembersOnly */
    export enum Code { Zero=0, One, Tag="tag" }
    export namespace Test {
      /** @compileMembersOnly */
      export enum Inner { A="A", B="B" }
    }
    export const observed=Test.Inner.A
  `
  const check = `
    assert(m.observed=="A" and m.Test.A=="A" and m.Test.B=="B")
    assert(m.Test.Inner==nil and m.Code==nil)
    assert(m.Zero==0 and m.One==1 and m.Tag=="tag" and m[0]==nil)
  `
  run(build(code), check)
  run(build(code, { luaSourceMap: false }), check)
  run(build(code, { luaTstlSyntax: false }), 'assert(m.Test.Inner.A=="A" and m.Test.A==nil and m.Code.One==1 and m.One==nil)')
})

test('A script exposes its decorator and the live namespace containing its replacement class (#1634)', () => {
  const code = `
    function myDecorator(target: {new(): any}, context: ClassDecoratorContext) {
      return class extends target {foo(){return "overridden"}}
    }
    class Top {value=23}
    namespace ns {
      @myDecorator
      export class MyClass {foo(){return "foo"}}
      export class Parent {value = 19; inherited(){return this.value}}
    }
  `
  const check = `
    assert(type(myDecorator)=="function" and ns.MyClass():foo()=="overridden")
    local replacement=myDecorator(ns.Parent,{})
    local instance=replacement()
    assert(instance:foo()=="overridden" and instance:inherited()==19)
    assert(myDecorator(Top,{})().value==23)
    local ok,err=pcall(myDecorator,{},{})
    assert(not ok and err=="Invalid class heritage")
    ok,err=pcall(myDecorator,nil,{})
    assert(not ok and err=="Invalid class heritage")
  `
  run(build(code, { luaScriptGlobals: true, luaDecoratorClassNames: true }), check)
  run(build(code, { luaDecoratorClassNames: true }), 'assert(myDecorator==nil and ns==nil and Top==nil)')
})

test('Constructor parameter heritage grants no direct dynamic construction capability', () => {
  for (const body of ['return new target()', 'new target(); return class extends target {}']) {
    assert.throws(
      () => build(`function make(target:new()=>any) { ${body} }`, { luaScriptGlobals: true }),
      /constructor-value-dispatch|unsupported method ABI|unsupported construction/
    )
  }
})

test('An unbound superclass stops script execution before the host can use the derived constructor', () => {
  const script = build('const before=17;\n// @ts-ignore\nclass Bar extends Foo { constructor(){super();} }\nconst after=23;', {
    luaScriptGlobals: true
  })
  run(
    'local ok,err=pcall(function()\n' + script + '\nend)\nreturn {ok=ok,err=err}',
    'assert(not m.ok and m.err.name=="ReferenceError" and before==17 and Bar==nil and after==nil)'
  )
})

test('literal namespaces preserve aliases, false, quoted names and read-only iteration without cells', () => {
  const lua = build('export const answer = 42, enabled = false; export { answer as "end" }')
  assert.doesNotMatch(lua, /local cells/)
  run(
    lua,
    `
    assert(m.answer == 42 and m.enabled == false and m["end"] == 42)
    local n=0
    for k,v in pairs(m) do assert(m[k]==v) n=n+1 end
    assert(n==3 and not pcall(function() m.answer=0 end))
  `
  )
  const live = build('export let answer=42; export function inc(){answer++}')
  run(live, 'm.inc() assert(m.answer==43)')
})

test('single literal spans need no string runtime and erased values still convert', () => {
  const lua = build('export function show(){ const text="42" as string; return `${text}` }')
  assert.doesNotMatch(lua, /str\.text|tostring|utf8\.codes/)
  run(lua, 'assert(m.show()=="42")')
  const dynamic = build('export function show(text:string){return `${text}`}')
  run(dynamic, 'assert(m.show(false)=="false")')
})
