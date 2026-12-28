import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { test } from 'node:test'
import { compile } from '../dist/compiler.js'

const entry = resolve(import.meta.dirname, 'lua-extensions.ts')
const header = `interface Brand<K extends string> { readonly __tstlExtension: K }
type Binary<K extends string,A,B,R> = ((a:A,b:B)=>R) & Brand<K>
type Unary<K extends string,A,R> = ((a:A)=>R) & Brand<K>
`
function build(source) {
  return compile({ target: 'lua', projectFileName: null, rootFileNames: [entry], sourceOverlay: new Map([[entry, header + source]]) })
}
function check(source, checks) {
  const result = build(source)
  assert.ok(result.luaSource, JSON.stringify([result.refusals.slice(0, 3), result.diagnostics.diagnostics.slice(0, 1)]))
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
    { input: 'local m=(function()\n' + result.luaSource + '\nend)()\n' + checks }
  )
}

test('Operator brands select native Lua arithmetic, shifts, concatenation and byte length', () => {
  const rows = [
    ['Addition', 5],
    ['Subtraction', -11],
    ['Multiplication', -24],
    ['Division', -0.375],
    ['Modulo', 5],
    ['FloorDivision', -1],
    ['Power', 6561],
    ['BitwiseAnd', 8],
    ['BitwiseOr', -3],
    ['BitwiseExclusiveOr', -11],
    ['BitwiseLeftShift', -768],
    ['BitwiseRightShift', 72057594037927935n],
    ['LessThan', true],
    ['GreaterThan', false],
    ['Concat', '"-38"']
  ]
  const source = rows
    .map(
      (
        [brand, expected],
        i
      ) => `declare const f${i}:Binary<"${brand}",number,number,${typeof expected === 'string' ? 'string' : typeof expected === 'boolean' ? 'boolean' : 'number'}>;
 export function run${i}(){return f${i}(-3,8)}`
    )
    .join('\n')
  check(
    source +
      `
 declare const bytes:Unary<'Length',string,number>
 declare const invert:Unary<'BitwiseNot',number,number>
 declare const negate:Unary<'Negation',number,number>
 export function unary(){return bytes("😀")+invert(3)+negate(5)}
 `,
    rows.map(([, expected], i) => `assert(m.run${i}()==${expected}, "operator ${i}")`).join('\n') + '\nassert(m.unary()==-5)'
  )
})
test('Class metamethods preserve operand order across static, global, element and receiver calls', () => {
  check(
    `
 let order=0
 class Item {
 constructor(public x:number){}
 __add(other:Item):Item
 __add(other:number):number
 __add(other:Item|number){return typeof other==="number"?this.x+other:new Item(this.x+other.x)}
 __lt(other:Item){return this.x<other.x}
 __len(){return this.x}
 }
 declare const plus: Binary<'Addition',Item,Item,Item> & Binary<'Addition',Item,number,number>
 declare namespace Item {export const larger:Binary<'GreaterThan',Item,Item,boolean>}
 declare interface Item {plus:Unary<'AdditionMethod',number,number> & Unary<'AdditionMethod',Item,Item>; size:(()=>number)&Brand<'LengthMethod'>}
 function item(n:number){order=10*order+n;return new Item(n)}
 export const bigger=Item["larger"](item(7),item(4))
 export const sum=plus(item(1),item(2)).x
 export const another=plus(item(3),4)
 export const method=item(5)["plus"](6)
 export const length=item(8).size()
 export const overload=new Item(11).plus(new Item(9)).x
 export const effects=order
 `,
    'assert(m.bigger and m.sum==3 and m.another==7 and m.method==11 and m.length==8 and m.overload==20 and m.effects==7412358)'
  )
})

test('A similarly named ordinary callable stays an ordinary function', () => {
  check('function LuaAddition(a:number,b:number){return a-b} export const result=LuaAddition(3,2)', 'assert(m.result==1)')
})

test('Operator extensions refuse spread and missing or incompatible class metamethods', () => {
  for (const source of [
    'declare const op:Binary<"Addition",number,number,number>; const bad:unknown=op; export const x=42',
    'declare const op:Binary<"Addition",number,number,number>;export const x=op(...[2,3] as const)',
    'class Box{} declare const op:Unary<"Length",Box,number>; export const x=op(new Box())',
    'class Box{__len(){return "invalid"}} declare const op:Unary<"Length",Box,number>; export const x=op(new Box())'
  ]) {
    const result = build(source)
    assert.equal(result.luaSource, undefined)
    assert.ok(result.refusals.length > 0)
  }
})

const tableTypes = `
interface Entries extends Iterable<[string, number]> {
 readonly __tstlIterable: 'Pairs'
 set: Binary<'TableSetMethod',string,number,void>
 get: Unary<'TableGetMethod',string,number>
 has: Unary<'TableHasMethod',string,boolean>
 delete: Unary<'TableDeleteMethod',string,boolean>
 isEmpty: (()=>boolean)&Brand<'TableIsEmptyMethod'>
}
declare const Entries:(new()=>Entries)&Brand<'TableNew'>
`
test('Lua table methods preserve raw key identity, false values, deletion and fresh construction', () => {
  check(
    tableTypes +
      `
 const table=new Entries()
 table.set('a',0)
 table.set('b',2)
 export const saved=table.get('a')
 export const found=table.has('a')
 export const deleted=table.delete('a')
 export const missing=table.has('a')
 export const empty=new Entries().isEmpty()
 export const nonempty=table.isEmpty()
 declare const set:((t:{},key:{},v:boolean)=>void)&Brand<'TableSet'>
 declare namespace Values {const has:Binary<'TableHas',{},{},boolean>; const get:Binary<'TableGet',{},{},boolean>}
 const key={n:1}
 const obj={}
 set(obj,key,false)
 export const identity=Values.has(obj,key)
 export const distinct=Values.has(obj,{n:1})
 export const value=Values.get(obj,key)
 `,
    'assert(m.saved==0 and m.found and m.deleted and m.missing==false and m.empty and m.nonempty==false and m.identity and m.distinct==false and m.value==false)'
  )
})

test('Lua table keys and values are evaluated exactly once in order', () => {
  check(
    `
 declare const set:((table:{},key:string,value:string)=>void)&Brand<'TableSet'>
 declare const get:Binary<'TableGet',{},string,string>
 const table={}
 let text='a'
 set(table,text+='b',text+='c')
 export const read=get(table,'ab')
 `,
    'assert(m.read=="abc")'
  )
})

test('Extension diagnostics identify the offending expression even when the result is unused', () => {
  for (const [statement, kind, fragment] of [
    ['const invalid:unknown=op', 'invalidCallExtensionUse', 'op'],
    ['const invalid=op(...[2,3] as const)', 'invalidSpreadInCallExtension', 'op(...[2,3] as const)'],
    ['const invalid=new Entries().has', 'invalidCallExtensionUse', 'new Entries().has']
  ]) {
    const source = tableTypes + 'declare const op:Binary<"Addition",number,number,number>;' + statement + ';export const x=42'
    const result = build(source)
    assert.equal(result.luaSource, undefined)
    assert.deepEqual(result.luaExtensionDiagnostics, [
      { fileName: entry, start: (header + source).lastIndexOf(fragment), length: fragment.length, kind }
    ])
  }
})

test('Pairs iterators require a checker-selected Lua iterable brand', () => {
  const source = `
 const table=new Entries()
 table.set('foo',1)
 table.set('bar',2)
 export const result:Record<string,number>={}
 for(const [k,v] of table) result[k]=v
 `
  check(tableTypes + source, 'assert(m.result.foo==1 and m.result.bar==2)')
  assert.equal(build(tableTypes.replace("readonly __tstlIterable: 'Pairs'", '') + source).luaSource, undefined)
  const malformed = tableTypes.replace('Iterable<[string, number]>', 'Iterable<[number]>')
  assert.equal(build(malformed + 'export let n=0; for(const [value] of new Entries()) n+=value').luaSource, undefined)
})

test('Universal operator diagnostics name the Lua 5.1 compatibility floor', () => {
  const source = header + 'declare const div:Binary<"FloorDivision",number,number,number>; div(4,2)'
  const result = compile({
    target: 'lua',
    luaLanguageVersion: 'universal',
    projectFileName: null,
    rootFileNames: [entry],
    sourceOverlay: new Map([[entry, source]])
  })
  assert.deepEqual(result.luaExtensionDiagnostics, [
    {
      fileName: entry,
      start: source.indexOf('div('),
      length: 8,
      kind: 'unsupportedForTarget',
      name: 'Floor division operator',
      target: '5.1'
    }
  ])
})

test('Optional method extension diagnostics both identify the entire invocation', () => {
  const call = 'new Entries().has?.("x")'
  const source = tableTypes + call
  const site = { fileName: entry, start: (header + source).indexOf(call), length: call.length }
  assert.deepEqual(build(source).luaExtensionDiagnostics, [
    { ...site, kind: 'unsupportedBuiltinOptionalCall' },
    { ...site, kind: 'invalidMethodCallExtensionUse' }
  ])
})

test('Range loops include the bound, support negative steps and evaluate bounds once', () => {
  const source = `declare const range:((start:number,limit:number,step?:number)=>Iterable<number>)&Brand<'RangeFunction'>
 let seen=0
 function take(n:number){seen++;return n}
 export const numbers:number[]=[]
 for(const n of range(1,3))numbers.push(n)
 for(const n of range(take(5),take(1),take(-2)))numbers.push(n)
 for(const n of range(1,5,-1))numbers.push(n)
 export const calls=seen
 `
  check(
    source,
    'assert(m.calls==3 and m.numbers.length==6 and m.numbers[0]==1 and m.numbers[2]==3 and m.numbers[3]==5 and m.numbers[5]==1)'
  )
  for (const [text, kind] of [
    ['const invalid=range(1,2)', 'invalidRangeUse'],
    ['let n:number;for(n of range(1,2)){}', 'invalidRangeControlVariable']
  ]) {
    const result = build(source + text)
    assert.equal(result.luaExtensionDiagnostics[0].kind, kind)
    assert.equal(result.luaSource, undefined)
  }
})

test('PairsKey yields bare keys while Pairs requires destructuring', () => {
  const source = ` const t=new Entries();t.set('foo',0);t.set('bar',3)
 export const result:Record<string,boolean>={}
 for(const k of t)result[k]=true`
  check(
    tableTypes.replace("'Pairs'", "'PairsKey'").replace('Iterable<[string, number]>', 'Iterable<string>') + source,
    'assert(m.result.foo and m.result.bar)'
  )
  assert.equal(
    build(tableTypes + 'const table=new Entries(); for (const p of table){}').luaExtensionDiagnostics[0].kind,
    'invalidPairsIterableWithoutDestructuring'
  )
})

test('Pairs views require string keys and compatible stored values', () => {
  const source = `type Pairs<K,V>=Iterable<[K,V]>&{readonly __tstlIterable:'Pairs'}
 const table={a:'foo',b:'bar'} as unknown as Pairs<string,string>
 export const result:Record<string,string>={}
 for(const [k,v] of table)result[k]=v`
  check(source, 'assert(m.result.a=="foo" and m.result.b=="bar")')
  assert.equal(build(source.replace("b:'bar'", 'b:10')).luaSource, undefined)
  assert.equal(build(source.replace('Pairs<string,string>', 'Pairs<number,string>')).luaSource, undefined)
})

test('Stateless Lua iterators stop on nil and return false as a value', () => {
  check(
    `
 type Values<T>=Iterable<T>&((this:void)=>T)&{ readonly __tstlIterable:'Iterable' }
 function values(this:void):Values<boolean>{
   const data=[false,true,false]
   let n=0
   return (()=>data[n++]) as any
 }
 export const result:boolean[]=[]
 for(const value of values())result.push(value)
 `,
    'assert(m.result.length==3 and m.result[0]==false and m.result[1] and m.result[2]==false)'
  )
})

test('Manual Lua iterators treat nil as the end of a typed sequence', () => {
  check(
    `
 type Values<T>=Iterable<T>&((this:void)=>T)&{ readonly __tstlIterable:'Iterable' }
 function values(this:void):Values<string>{const items=['a'];let i=0;return (()=>items[i++]) as any}
 function numbers(this:void):Values<number>{const items=[1];let i=0;return (()=>items[i++]) as any}
 const it=values();const numeric=numbers()
 export const first=it(),second=!it(),n=numeric(),end=!numeric()
 `,
    'assert(m.first=="a" and m.second and m.n==1 and m["end"])'
  )
})

const multiTypes = `
 type Multi<T extends any[]> = T & {readonly __tstlMultiReturn:any}
 declare const many:(<T extends any[]>(...args:T)=>Multi<T>) & Brand<'MultiFunction'>
`
test('Multiple returns preserve positional values, nil and forwarding', () => {
  check(
    multiTypes +
      `
 export function pair():Multi<[string,number]>{return many('abc',2)}
 export function forward(){const x=pair();return x}
 export function nils(){return many(1,undefined,false)}
 export function empty(){return many()}
 export const [a,b]=forward()
 `,
    'local a,b=m.forward();assert(a=="abc" and b==2 and m.a=="abc" and m.b==2);local p=table.pack(m.nils());assert(p.n==3 and p[1]==1 and p[2]==nil and p[3]==false);assert(select("#",m.empty())==0)'
  )
})
test('Multiple returns diagnose invalid calls, argument placement and property reads', () => {
  for (const [text, kind] of [
    ['const invalid=many(1)', 'invalidMultiFunctionUse'],
    ['function f():[number]{return many(1)}', 'invalidMultiFunctionReturnType'],
    ['async function f():Promise<[number]>{return many(1)}', 'invalidMultiFunctionReturnType'],
    ['function f(){return many(1)} const invalid=f().length', 'invalidMultiReturnAccess']
  ]) {
    const result = build(multiTypes + text)
    assert.equal(result.luaExtensionDiagnostics[0].kind, kind)
    assert.equal(result.luaSource, undefined)
  }
})

test('Async multiple returns settle with the complete tuple in both protected branches', () => {
  check(
    multiTypes +
      `
    export async function direct():Promise<Multi<[number,number]>>{return many(6,7)}
    export async function read(fail:boolean):Promise<Multi<[number,number]>>{
      try { await Promise.resolve(); if(fail) throw 1; return many(2,3) }
      catch { return many(4,5) }
    }`,
    'local p=m.read(false); local q=m.read(true); local r=m.direct(); p:drain(); assert(p.value[0]==2 and p.value[1]==3); assert(q.value[0]==4 and q.value[1]==5); assert(r.value[0]==6 and r.value[1]==7)'
  )
})

test('Multiple returns preserve variadic forwarding through protected regions', () => {
  check(
    multiTypes +
      `
 export function forward(...numbers:number[]){return many(...numbers)}
 export function safe(fail:boolean):Multi<[string, number]>{
   try{ if(fail)throw 'fail';return many('ok',3) }
   catch{ return many('error',4) }
 }
 `,
    'local a,b,c=m.forward(1,2,3); assert(a==1 and b==2 and c==3); local s,n=m.safe(false); assert(s=="ok" and n==3); s,n=m.safe(true); assert(s=="error" and n==4)'
  )
})

test('Callable multi-value iterators preserve their tuple and require destructuring', () => {
  const source =
    multiTypes +
    `
 type Values<T>=Iterable<T>&((this:void)=>T)&{ readonly __tstlIterable:'Iterable' }
 function values(this:void):Values<Multi<[string,number]>>{
   return (()=>many('foo',7)) as any
 }
 export let result=0
 `
  check(source + 'for(const [k,v] of values()){result=v;break}', 'assert(m.result==7)')
  assert.equal(build(source + 'for(const item of values()){}').luaExtensionDiagnostics[0].kind, 'invalidMultiIterableWithoutDestructuring')
})

test('Non-null assertions keep the full multiple return from a protected region', () => {
  check(
    multiTypes +
      `
 function pair(){try{return many(1,2)}catch{}}
 const [x,y]=pair()!
 export const result=x+y
 `,
    'assert(m.result==3)'
  )
})

test('State iterators call the step with the stored state and the last yielded value', () => {
  check(
    multiTypes +
      `
 type State<T,S>=Iterable<T>&Multi<[(this:void,state:S,last:T)=>T,S,T]>&{readonly __tstlIterable:'Iterable'}
 function step(this:void,data:string[],last:string){return data[data.indexOf(last)+1]}
 const iter=(()=>many(step,['a','b','c'],'')) as (()=>State<string,string[]>)
 export const result:string[]=[]
 for(const value of iter())result.push(value)
 `,
    'assert(m.result.length==3 and m.result[0]=="a" and m.result[2]=="c")'
  )
})

test('A Lua pairs metamethod supplies the iterator and preserves multi-value entries', () => {
  check(
    multiTypes +
      `
 class Pairs{
   __pairs(){const values=[['a','A'],['b','B']];let i=0;return ()=>{if(i<values.length){const [k,v]=values[i++];return many(k,v)}}}
 }
 type Entries=Iterable<[string,string]>&{readonly __tstlIterable:'Pairs'}
 const entries=new Pairs() as Pairs&Entries
 export const result:Record<string,string>={}
 for(const [k,v] of entries)result[k]=v
 `,
    'assert(m.result.a=="A" and m.result.b=="B")'
  )
})

test('Iterable assignment patterns read the actual yielded array', () => {
  check(
    `
 type Values<T>=Iterable<T>&((this:void)=>T)&{ readonly __tstlIterable:'Iterable' }
 function values(this:void):Values<string[]>{
   const items=[['a','b'],['c','d']]
   let i=0
   return (()=>items[i++]) as any
 }
 export const result:string[]=[]
 let x:string,y:string
 for([x,y] of values())result.push(x,y)
 `,
    'assert(m.result.length==4 and m.result[0]=="a" and m.result[3]=="d")'
  )
})

test('A spread iterator checks the actual slot order before exposing a typed tuple', () => {
  check(
    multiTypes +
      `
 type Values<T>=Iterable<T>&((this:void)=>T)&{ readonly __tstlIterable:'Iterable' }
 function values(this:void,bad:boolean):Values<Multi<[string,{a:string}]>>{
  const rows=bad?[[{a:'wrong'},'key']]:[['a',{a:'A'}],['b',{a:'B'}]]
  let i=0
  return (()=>{const row=rows[i++];if(row)return many(...row)}) as any
 }
 export function read(bad:boolean){
   let result=''
   for(const [k,v] of values(bad))result+=k+v.a
   return result
 }
 `,
    'assert(m.read(false)=="aAbB");local ok,err=pcall(m.read,true);assert(not ok and err=="Invalid iterator tuple")'
  )
})

test('An overload that returns an ordinary array keeps distinct Lua return conventions', () => {
  check(
    multiTypes +
      `
 function pair(flag:true):Multi<[string,number]>
 function pair(flag:false):[string,number]
 function pair(flag:boolean){
   if(flag)return many('foo',4)
   return ['bar',7]
 }
 export function pick(){const [a,b]=pair(true); const [c,d]=pair(false);return a==='foo'&&c==='bar'&&b===4&&d===7}
 `,
    'assert(m.pick())'
  )
})

test('A dynamically selected multi-result function checks both arity and element types', () => {
  check(
    multiTypes +
      `
 export function read(fn:any){
   const [a,b]=(fn as (...args:any)=>Multi<[number,number]>)(4,3)
   return a*10+b
 }
 `,
    'assert(m.read(function(a,b)return b,a end)==34);local ok,e=pcall(m.read,function()return 1 end);assert(not ok and e=="Invalid multiple return count");ok,e=pcall(m.read,function()return "x",2 end);assert(not ok and e=="Invalid multiple return value")'
  )
})

test('A direct tail call preserves multiple return values through an erased assertion', () => {
  check(
    multiTypes +
      `
 function pair(){return many(1,2) as any}
 export function forward(){return pair()}
 `,
    'local a,b=m.forward();assert(a==1 and b==2)'
  )
})

test('Private pair spreads use one-based keys and preserve local functions named pairs', () => {
  check(
    `
    type Multi<T extends unknown[]> = T & {readonly __tstlMultiReturn:unknown}
    type Steps<T> = Iterable<T> & (()=>T) & {readonly __tstlIterable:'Iterable'}
    declare function ipairs<T>(this:void,table:T[]):Steps<Multi<[number,T]>>
    export function run(){
      const items=[false,true];
      return [...ipairs(items)]
    }
    export function local(){
      function pairs(input:number[]){return [input[0]+7]}
      const x=[3]
      return [...pairs(x)]
    }
  `,
    'local r=m.run();assert(r.length==2 and r[0][0]==1 and r[0][1]==false and r[1][0]==2 and r[1][1]==true and m["local"]()[0]==10)'
  )
})
