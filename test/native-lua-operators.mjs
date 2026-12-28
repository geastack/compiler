import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { test } from 'node:test'
import { compile } from '../dist/compiler.js'
import { executeNative } from '../scripts/tstl-native.mjs'

const entry = resolve(import.meta.dirname, 'native-operators.ts')
const defs = resolve(import.meta.dirname, 'native-operators.d.ts')
const declarations = `
interface Brand<K extends string> {readonly __tstlExtension: K}
type Binary<K extends string,A,B,R> = ((a:A,b:B)=>R)&Brand<K>
type Unary<K extends string,A,R> = ((a:A)=>R)&Brand<K>
`
const source = `
class Item {
  constructor(public value:number){}
  __lt(other:Item) {return this.value < other.value}
  __add(other:Item) {return new Item(this.value + other.value)}
  __len() {return this.value}
}
declare namespace Item {export const larger:Binary<'GreaterThan',Item,Item,boolean>}
declare interface Item {plus:Unary<'AdditionMethod',Item,Item>}
declare const size:Unary<'Length',Item,number>
let order=0
function item(n:number){order=10*order+n;return new Item(n)}
const bigger=Item["larger"](item(7),item(4))
const length=size(item(1)["plus"](item(2)))
export const result=bigger ? 10*order + length : -1
`
const sourceOverlay = new Map([
  [entry, source],
  [defs, declarations]
])
const input = { rootFileNames: [entry, defs], sourceOverlay, projectFileName: null }

test('Private Lua prototype delegation needs a trusted host and an unobservable method table', () => {
  const source = `
    interface Base { read(n:number):number }
    class Base {}
    declare function setmetatable(this:void, table:any, mt:any):void
    const methods={read(n:number){return n+1}}
    setmetatable(Base.prototype,{__index:methods})
    export function run(){
      class Child extends Base { read(n:number){ return super.read(n)+1 } }
      return new Child().read(40)
    }`
  const request = (text) => ({ rootFileNames: [entry], sourceOverlay: new Map([[entry, text]]), projectFileName: null })
  // An unbound module declaration has a runtime ReferenceError. An
  // unsupported delegation must never install methods implicitly.
  const unbound = (text, options = {}) =>
    assert.throws(
      () => executeNative(text, request(text).sourceOverlay, entry, '.run()', options),
      (e) => e.stage === 'exception' && e.message === 'a referenced name is not defined'
    )
  unbound(source)
  const enabled = compile({ ...request(source), luaSetmetatable: true })
  assert.ok(enabled.source, JSON.stringify(enabled.refusals))
  assert.equal(enabled.dynamicFallback.valueCount, 0)
  assert.equal(executeNative(source, request(source).sourceOverlay, entry, '.run()', { luaSetmetatable: true }), 42)
  for (const other of [
    source + ';export {methods}',
    source + ';methods.read=()=>0',
    source.replace('return n+1', 'return this === methods ? 1 : 0')
  ]) {
    unbound(other, { luaSetmetatable: true })
  }
})

test('A trusted empty metatable preserves native record deletion and own keys', () => {
  const subject = `
    declare function setmetatable<T extends object>(this:void, table:T, mt:any):T
    export function read(){
      const record:{foo?:string,bar:string}={foo:'old',bar:'kept'}
      setmetatable(record,{})
      const removed=delete record.foo
      return {removed, keys:Object.keys(record),record}
    }`
  assert.deepEqual(executeNative(subject, new Map(), entry, '.read()', { luaSetmetatable: true }), {
    removed: true,
    keys: ['bar'],
    record: { bar: 'kept' }
  })
  const local = subject.replace(
    'declare function setmetatable<T extends object>(this:void, table:T, mt:any):T',
    "function setmetatable(table:{bar:string},mt:object){table.bar='called'}"
  )
  assert.equal(executeNative(local, new Map(), entry, '.read()', { luaSetmetatable: true }).record.bar, 'called')
})

test('Lua bytewise string casing requires opt-in and a matching augmented String method', () => {
  const subject = `
    declare global {interface String { upper(): string; lower(): string }}
    export const result='aßé'.upper()+':'+ 'BÉ'.lower()
  `
  const sources = new Map([[entry, subject]])
  const request = { rootFileNames: [entry], sourceOverlay: sources, projectFileName: null }
  assert.ok(!compile(request).source)
  const native = compile({ ...request, luaTstlTables: true })
  assert.ok(native.source, JSON.stringify(native.refusals))
  assert.equal(native.dynamicFallback.valueCount, 0)
  assert.equal(executeNative(subject, sources, entry, '.result'), 'Aßé:bÉ')
  const wrong = subject.replace('upper(): string', 'upper(): number')
  assert.ok(!compile({ ...request, sourceOverlay: new Map([[entry, wrong]]), luaTstlTables: true }).source)
})

test('Native extension operators require explicit opt-in and retain typed class representations', () => {
  assert.ok(!compile(input).source)
  const result = compile({ ...input, luaExtensions: true })
  assert.ok(result.source, JSON.stringify([result.refusals.slice(0, 2), result.diagnostics.diagnostics.slice(0, 2)]))
  assert.equal(result.dynamicFallback.valueCount, 0)
})
test('Native extension dispatch evaluates each operand once and in source order, even for reversed __lt', () => {
  assert.equal(executeNative(source, sourceOverlay, entry, '.result', { declarations: [defs] }), 74123)
})

test('Lua select counts positional nils and only expands explicit multiple-return spreads', () => {
  const subject = `
    declare function select<T>(this:void, index:'#', ...values:T[]):number
    type Multi<T extends unknown[]> = T & {readonly __tstlMultiReturn: true}
    declare const multi: (<T extends unknown[]>(...args:T)=>Multi<T>) & Brand<'MultiFunction'>
    let order = 0
    function item(n:number){order = order*10+n;return n}
    function pair():Multi<[number,number]>{return multi(item(3),item(4))}
    function local(){function select(mode:string,n:number){return n}return select('#',7)}
    export const result = select('#')+':'+select('#',undefined,undefined)+':'+select('#',item(1),item(2))+':'+
      select('#',pair())+':'+select('#',...pair())+':'+local()+':'+order
  `
  const sources = new Map([
    [entry, subject],
    [defs, declarations]
  ])
  assert.equal(executeNative(subject, sources, entry, '.result', { declarations: [defs] }), '0:2:2:1:2:7:123434')
})

test('A tuple rest is fresh, and a dynamic prefix update converts the old value once', () => {
  const subject = `
    function step(x:any){const next=++x;return next + (--x)}
    function row():[string,number,number] {return ["x",1,2]}
    const values=row()
    const [label,...rest]=values
    rest[0]=7
    export const result=label + ":" + values[1] + ":" + rest[0] + ":" + step("4")
  `
  assert.equal(executeNative(subject, new Map([[entry, subject]]), entry, '.result'), 'x:1:7:9')
})

test('A range computes its bounds once and continues with a private descending cursor', () => {
  const subject = `
    declare const range: ((a:number,b:number,step:number)=>Iterable<number>) & Brand<'RangeFunction'>
    let order=0
    function arg(n:number){order=10*order+n;return n}
    let seen=0
    for(let i of range(arg(7),arg(1),-arg(2))){
      if(i===5)continue
      seen=10*seen+i
      i=0
    }
    function zeroStep(){
      try {
        for(const i of range(1,2,0)){ return "unexpected" + i }
        return "missing"
      } catch { return "caught" }
    }
    let last = -1
    for(last of (range(1,5,2))) { if(last===3) break }
    let sum = 0
    for(const n of range(1,3,1) as number[]) sum += n
    export const result=order+":"+seen+":"+zeroStep()+":"+last+":"+sum
  `
  const sources = new Map([
    [entry, subject],
    [defs, declarations]
  ])
  assert.equal(executeNative(subject, sources, entry, '.result', { declarations: [defs] }), '712:731:caught:3:6')
})

test('Table extensions respect lexical bindings and intrinsic mutations', () => {
  for (const prefix of ['const Object={hasOwn(){return false}}', 'Object.hasOwn=()=>false']) {
    const subject = `
      ${prefix}
      declare const has: Binary<'TableHas',{},string,boolean>
      const table={x:1}
      export const result=has(table,"x")
    `
    const sourceOverlay = new Map([
      [entry, subject],
      [defs, declarations]
    ])
    const result = compile({ ...input, sourceOverlay, luaExtensions: true })
    assert.ok(!result.source, 'must refuse a shadowed or mutated presence test')
  }
})

test('Pairs snapshots own keys when the extension library overloads Object.keys', () => {
  const subject = `
    const data={a:1,b:2} as unknown as Pairs<string,number>
    let result=""
    for(const [key,value] of data)result+=key+value
    export {result}
  `
  const library =
    declarations +
    `
    type Pairs<K extends string,V> = Iterable<[K,V]> & {readonly __tstlIterable:'Pairs'}
    interface ObjectConstructor { keys<K extends string>(data:Pairs<K,unknown>):K[] }
  `
  const sources = new Map([
    [entry, subject],
    [defs, library]
  ])
  assert.equal(executeNative(subject, sources, entry, '.result', { declarations: [defs] }), 'a1b2')
})

test('Native module arguments preserve string boundaries, lexical shadows and imported module names', () => {
  const subject = `
    import {name} from './sub/part'
    function local(args:string[]){return [...args].join('/')}
    export const result = [...args].join('|') + ':' + name + ':' + local(['own'])
  `
  const sources = new Map([
    [entry, subject],
    [resolve(import.meta.dirname, 'sub/part.ts'), "export const name = [...args].join('/')"],
    [defs, declarations + "declare const args: string[] & Brand<'VarargConstant'>"]
  ])
  const context = { declarations: [defs], moduleArguments: ['', 'a"b', 'c'] }
  assert.equal(executeNative(subject, sources, entry, '.result', context), '|a"b|c:sub.part:own')
})

test('Native module arguments reject non-spread and nested references before reachability', () => {
  for (const subject of ['const unused = args', 'function unused(){return [...args]}']) {
    const sourceOverlay = new Map([
      [entry, subject],
      [defs, declarations + "declare const args: string[] & Brand<'VarargConstant'>"]
    ])
    const result = compile({ ...input, sourceOverlay, luaExtensions: true, luaModuleArguments: { entry, values: ['one'] } })
    assert.ok(!result.source)
    assert.ok(result.diagnostics.diagnostics.some((d) => d.message.includes('Module arguments must be spread')))
  }
})

test('assigning an empty branded tuple extracts undefined before conversion to an untyped binding', () => {
  const subject = `
    type Multi<T extends unknown[]> = T & {readonly __tstlMultiReturn:true}
    function empty(): Multi<[]> {return [] as [] as Multi<[]>}
    let item
    ;[item] = empty()
    export {item}
    console.log(item)
  `
  const result = compile({
    ...input,
    sourceOverlay: new Map([
      [entry, subject],
      [defs, declarations]
    ]),
    luaExtensions: true,
    includeIr: true
  })
  assert.ok(result.source, JSON.stringify(result.refusals))
  const step = [...result.graph.operations.values()].find(
    (op) => op.family === 'destructuring' && op.results.some((v) => v.role === 'value')
  )
  assert.ok(step)
  assert.deepEqual(result.graph.structuralTypes.get(step.results[0].type).shape, { kind: 'primitive', primitive: 'undefined' })
})

test('Native pairs bind a fresh mutable tuple, preserving value identity and loop order', () => {
  const subject = `
    const shared={n:1}
    const data={a:shared,b:shared,c:shared} as unknown as Pairs<string,{n:number}>
    let result=""
    for(const entry of data){
      result+=entry[0]
      if(entry[0]==="a"){entry[0]="changed";continue}
      if(entry[1]===shared)entry[1].n++
      break
    }
    let previous:[string,{n:number}]=["",shared]
    const first=previous
    for(previous of data){result+=previous[0]}
    export const answer=result+(first!==previous)+previous[0]+shared.n
  `
  const library = declarations + "type Pairs<K extends string,V> = Iterable<[K,V]> & {readonly __tstlIterable:'Pairs'}"
  const sources = new Map([
    [entry, subject],
    [defs, library]
  ])
  assert.equal(executeNative(subject, sources, entry, '.answer', { declarations: [defs] }), 'ababctruec2')
})

test('Native multiple-value iteration keeps yielded objects and evaluates the iterator once per step', () => {
  const subject = `
    const shared={n:1}
    let calls=0
    function rows(this:void):Values<Multi<[string,{n:number}]>>{
      const data=[["a",shared],["b",shared],["c",shared]]
      let i=0
      return (()=>{
        calls++
        const row=data[i++]
        if(row)return many(...row)
      }) as any
    }
    let result=""
    for(const item of rows()){
      result+=item[0]
      if(item[0]==="a")continue
      if(item[1]===shared)item[1].n++
      break
    }
    let previous:[string,{n:number}]=["",shared]
    for(previous of rows()){result+=previous[0]}
    export const answer=result+previous[0]+shared.n+calls
  `
  const library =
    declarations +
    `
    type Multi<T extends unknown[]> = T & {readonly __tstlMultiReturn:true}
    declare const many:(<T extends unknown[]>(...args:T)=>Multi<T>) & Brand<'MultiFunction'>
    type Values<T>=Iterable<T>&((this:void)=>T)&{ readonly __tstlIterable:'Iterable' }
  `
  const sources = new Map([
    [entry, subject],
    [defs, library]
  ])
  assert.equal(executeNative(subject, sources, entry, '.answer', { declarations: [defs] }), 'ababcc26')
})

test('Native range syntax rejects an escaped extension before pruning and preserves erased for-of controls', () => {
  const library = declarations + "declare const count:((start:number,limit:number,step?:number)=>Iterable<number>)&Brand<'RangeFunction'>"
  const emit = (source) =>
    compile({
      ...input,
      sourceOverlay: new Map([
        [entry, source],
        [defs, library]
      ]),
      luaExtensions: true
    })
  const valid = emit(`
    type Alias = typeof count
    function shadow(count:number){ return count }
    let i=0
    for(i of (count(1,3))) {}
    for(const n of count(3,5) as number[]) i+=n
    export const result=shadow(i)
  `)
  assert.ok(valid.source, JSON.stringify([valid.refusals, valid.diagnostics.diagnostics]))
  assert.equal(valid.dynamicFallback.valueCount, 0)
  for (const body of ['const fn=count', 'const result=count(1,3)', 'const items=[...count(1,3)]', 'for(const k in count(1,3)){}']) {
    const invalid = emit('function unused(){' + body + '} export const result=1')
    assert.ok(!invalid.source, body)
    assert.ok(
      invalid.diagnostics.diagnostics.some((d) => d.message.includes('A range extension requires a direct numeric for-of loop')),
      body
    )
  }
})

test('Native async multiple returns carry typed tuples through both branches of a try and an arrow', () => {
  const subject = `
    async function pair(fail:boolean): Promise<Multi<[string,string]>> {
      try {
        await Promise.resolve()
        if (fail) throw "failure"
        return many("first","second")
      } catch {
        return many("caught","failure")
      }
    }
    const arrow = async ():Promise<Multi<[string,string]>> => many("left","right")
    export function read(){
      const result:string[]=[]
      pair(false).then(v=>{const [a,b]=v; result.push(a,b)})
      pair(true).then(v=>{const [a,b]=v; result.push(a,b)})
      arrow().then(v=>{const [a,b]=v; result.push(a,b)})
      return result
    }
  `
  const library =
    declarations +
    `
    type Multi<T extends unknown[]> = T & {readonly __tstlMultiReturn:true}
    declare const many:(<T extends unknown[]>(...args:T)=>Multi<T>) & Brand<'MultiFunction'>
  `
  const sources = new Map([
    [entry, subject],
    [defs, library]
  ])
  assert.deepEqual(executeNative(subject, sources, entry, '.read()', { declarations: [defs] }), [
    'first',
    'second',
    'caught',
    'failure',
    'left',
    'right'
  ])
})
