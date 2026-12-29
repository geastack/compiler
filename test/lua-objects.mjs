import assert from 'node:assert/strict'
import { runLuaPython } from '../scripts/lua-test-runtime.mjs'
import { resolve } from 'node:path'
import { test } from 'node:test'
import { compile } from '../dist/compiler.js'

const entry = resolve(import.meta.dirname, 'lua-objects.ts')
function run(source, checks, entrypoint = 'factory.create()') {
  const result = compile({ target: 'lua', projectFileName: null, rootFileNames: [entry], sourceOverlay: new Map([[entry, source]]) })
  assert.ok(result.luaSource, JSON.stringify(result.refusals.length ? result.refusals : result.diagnostics.diagnostics.slice(0, 2)))
  assert.ok(result.certificate)
  assert.equal(result.dynamicFallback.valueCount, 0)
  runLuaPython(['import sys; from lupa.lua54 import LuaRuntime; LuaRuntime().execute(sys.stdin.read())'], {
    input: 'local factory=(function()\n' + result.luaSource + '\nend)()\nlocal x=' + entrypoint + '\n' + checks
  })
}

test('Object keys, values and entries preserve the JS key order and real field presence', () => {
  run(
    `
class View {
  keys(n:number){return Object.keys({z:n,"10":2,a:0,"2":3})}
  values(n:number){return Object.values({z:n,a:0})}
  entries(n:number){return Object.entries({z:n,a:0})}
  has(k:string){return Object.hasOwn({flag:false},k)}
  own(k:string){return ({flag:false}).hasOwnProperty(k)}
  viaPrototype(k:string){return Object.prototype.hasOwnProperty.call({flag:false},k)}
  text(){return ({z:2}).toString()}
  same(a:number,b:number){return Object.is(a,b)}
  move(k:string){const d:Record<string,number>={b:2,a:3};delete d[k];d[k]=7;return Object.keys(d)}
  read(k:string){const d:Record<string,number>={b:2,a:3};d[k]=9;return d[k]}
  contains(k:string){const d:Record<string,number>={b:2,a:0};return k in d}
}
new View()`,
    `
local k=x:keys(7)
assert(k.length==4 and k[0]=="2" and k[1]=="10" and k[2]=="z" and k[3]=="a")
local v=x:values(7)
assert(v.length==2 and v[0]==7 and v[1]==0)
local e=x:entries(7)
assert(e.length==2 and e[0][0]=="z" and e[0][1]==7 and e[1][0]=="a" and e[1][1]==0)
assert(x:has("flag") and x:own("flag") and x:viaPrototype("flag"))
assert(not x:has("missing") and not x:own("missing") and not x:viaPrototype("missing"))
assert(x:text()=="[object Object]")
assert(x:same(0/0,0/0) and not x:same(-0.0,0.0))
local moved=x:move("b")
assert(moved[0]=="a" and moved[1]=="b")
assert(x:read("new")==9 and x:contains("a") and not x:contains("new"))
`
  )
})

test('Object.assign updates aliases and fromEntries handles tuples and repeated keys', () => {
  run(
    `
class View {
  merge(n:number){const target=Object.assign({}, {a:n},{b:2});return target.a+target.b}
  assign(n:number){const o={b:2,a:1};const result=Object.assign(o,{a:n});return result.a+o.a}
  roundTrip(n:number){return Object.fromEntries(Object.entries({z:n,b:1}))}
  pairs(n:number){return Object.fromEntries([["a",n],["b",2],["a",3]])}
}
new View()`,
    `
assert(x:assign(4)==8 and x:merge(7)==9)
local copy=x:roundTrip(7)
assert(copy.z==7 and copy.b==1)
local pairs=x:pairs(7)
assert(pairs.a==3 and pairs.b==2)
`
  )
})

test('literal fields keep independent attributes and explicitly undefined own values', () => {
  run(
    `export function create() {
       const items = [{ name: 'first', value: undefined }, { name: 'second', value: undefined }]
       Object.defineProperty(items[0], 'value', { enumerable: false })
       return [Object.keys(items[0]).length, Object.keys(items[1]).length,
         Object.hasOwn(items[0], 'value') ? 1 : 0, Object.hasOwn(items[1], 'value') ? 1 : 0]
     }`,
    'assert(x[0]==1 and x[1]==2 and x[2]==1 and x[3]==1)'
  )
})

test('an inferred descriptor return retains the data descriptor and undefined value', () => {
  run(
    `export function create() {
       const o = {}
       Object.defineProperty(o, 'item', {})
       return Object.getOwnPropertyDescriptor(o, 'item')
     }`,
    'assert(x.value == nil and x.writable == false and x.enumerable == false and x.configurable == false)'
  )
})

test('a synchronous forwarding call preserves the returned descriptor layout', () => {
  run(
    `function read() { return Object.getOwnPropertyDescriptor({item:42}, 'item') }
     export function create() { return read() }`,
    'assert(x.value == 42 and x.writable and x.enumerable and x.configurable)'
  )
})

test('Data descriptors control enumeration, writable fields and integrity status', () => {
  run(
    `
class View {
  access(n:number){let local=n;const o={x:1};Object.defineProperty(o,"x",{get:()=>local,set:(v:number)=>{local=v}});const before=o.x;o.x=42;return before+o.x}
  desc(n:number){const o={a:n,b:1};Object.defineProperties(o,{a:{value:8},b:{value:4}});return o.a+o.b}
  lock(n:number){const o={a:n};Object.preventExtensions(o);return Object.isExtensible(o)}
  enumerable(n:number){return ({a:n}).propertyIsEnumerable("a")}
  hidden(n:number){const o={z:n,a:1};Object.defineProperty(o,"z",{enumerable:false});return Object.keys(o)}
  descriptor(n:number){return Object.getOwnPropertyDescriptor({z:n},"z")?.writable}
  descriptors(n:number){return Object.getOwnPropertyDescriptors({z:n})}
  names(n:number){const o={z:n,a:1};Object.defineProperty(o,"z",{enumerable:false});return Object.getOwnPropertyNames(o)}
  frozen(){const o={x:1};Object.freeze(o);return Object.isFrozen(o)}
  sealed(){const o={x:1};Object.seal(o);return Object.isSealed(o)}
  readonly(n:number){const o={z:n};Object.defineProperty(o,"z",{writable:false});o.z=9;return o.z}
}
new View()`,
    `
assert(x:access(5)==47)
assert(x:desc(1)==12 and not x:lock(1) and x:enumerable(1))
local k=x:hidden(7)
assert(k.length==1 and k[0]=="a")
assert(x:descriptor(7))
local d=x:descriptors(7)
assert(d.z.value==7 and d.z.writable and d.z.enumerable and d.z.configurable)
local names=x:names(7)
assert(names.length==2 and names[0]=="z" and names[1]=="a")
assert(x:frozen() and x:sealed())
assert(not pcall(x.readonly,x,7))
`
  )
})

test('Object.groupBy supplies callback index and preserves each group order', () => {
  run(
    `/// <reference lib="es2024.object" />
class View {
  group(){return Object.groupBy([3,5,8,2],(v:number,i:number)=>(v+i)%2?"odd":"even")}
}
new View()`,
    `
local grouped=x:group()
assert(grouped.odd.length==2 and grouped.odd[0]==3 and grouped.odd[1]==2)
assert(grouped.even.length==2 and grouped.even[0]==5 and grouped.even[1]==8)
`
  )
})

test('Object spread, rest, for-in and deletion preserve independent storage and enumeration order', () => {
  run(
    `
class View {
  copy(n:number){const source={a:n,b:2};const out={...source,b:4,c:8};out.a=11;return source.a+out.a+out.b+out.c}
  dynamic(n:number){const source:Record<string,number>={b:2,a:n};const out={...source};out.b=20;return source.b+out.b+out.a}
  rest(n:number){const source:Record<string,number>={b:2,a:n};const {b,...r}=source;return r}
  closed(n:number){const {a:alias,...r}={a:1,b:n};return r.b+alias}
  absent(){const s:{a:number,b?:number}={a:1};const {a,...r}=s;return Object.keys(r).length}
  empty(){const {a,...r}={a:1};return Array.isArray(r)}
  numeric(n:number){const {a,...r}={a:1,0:n};return r[0]}
  deleted(n:number){const source:{a?:number}={a:n};delete source.a;return "a" in source}
  remove(n:number){const source:{a?:number}={a:n};return delete source.a}
  keys(n:number){const source={z:n,a:1};let s="";for(const k in source){s=s+k}return s}
  skip(k:string){const source:Record<string,number>={b:2,a:1,c:3};let s="";for(const name in source){s=s+name;delete source[k]}return s}
  array(n:number){const data=[n,3,7];let s="";for(const k in data){s=s+k}return s}
}
new View()`,
    `
assert(x:copy(7)==30)
assert(x:dynamic(7)==29)
local rest=x:rest(7)
assert(rest.a==7 and rest.b==nil)
assert(x:closed(7)==8)
assert(x:absent()==0)
assert(not x:empty())
assert(x:numeric(7)==7)
assert(not x:deleted(7))
assert(x:remove(7))
assert(x:keys(7)=="za")
assert(x:skip("a")=="bc")
assert(x:array(7)=="012")
`
  )
})

test('Method receivers and positional arguments survive storing different callable kinds', () => {
  run(
    `
class View {
  method(n:number){const o={x:7,f(v:number){return this.x+v}};return o.f(n)}
  arrow(n:number){const o={f:(v:number)=>v+1};return o.f(n)}
  plain(n:number){const o={f:function(v:number){return v+2}};return o.f(n)}
}
new View()`,
    `
assert(x:method(5)==12)
assert(x:arrow(5)==6)
assert(x:plain(5)==7)
`
  )
})

test('Literal accessors use their own receiver, captures and source key order', () => {
  run(
    `
class View {
  literal(n:number){const o={x:7,get f(){return this.x},set f(v:number){this.x=v}};o.f=n;return o.f}
  capture(n:number){const o={get x(){return n+1}};return o.x}
  keys(){const o={a:3,get g(){return 8},b:2};return Object.keys(o)}
}
new View()`,
    `
assert(x:literal(5)==5)
assert(x:capture(4)==5 and x:capture(7)==8)
local k=x:keys()
assert(k.length==3 and k[0]=="a" and k[1]=="g" and k[2]=="b")
`
  )
})

test('Explicit any records preserve native values and exported unknown parameters check assertions', () => {
  run(
    `
export function asNumber(x:unknown){return x as number}
export function probe(){const v:any={x:2};return v.x}
export function lookup(k:string){const v:any={x:false};return v[k]}
export function check(){return asNumber(2)}
`,
    `
assert(x.probe()==2 and x.check()==2)
assert(x.lookup("x")==false and x.lookup("missing")==nil)
assert(x.asNumber(4)==4)
assert(not pcall(x.asNumber,"4"))
assert(not pcall(x.asNumber,false))
assert(not pcall(x.asNumber,{}))
`,
    'factory'
  )
})

test('Class names and arities survive Lua keywords and inherited Object calls preserve the receiver', () => {
  run(
    `
 export function inspect(){
   class and {field=true;constructor(n:number){}}
   class Child extends and {toString(){return "derived"}}
   const parent=new and(1)
   const child=new Child(1)
   return [and.name, and.length, Child.name, parent.hasOwnProperty("field"),child.hasOwnProperty("toString"),parent.toString(),child.toString()]
 }
 `,
    `local info=x.inspect()
 assert(info[0]=="and" and info[1]==1 and info[2]=="Child")
 assert(info[3]==true and info[4]==false and info[5]=="[object Object]" and info[6]=="derived")`,
    'factory'
  )
})

test('Class property reads and writes evaluate a computed string key once', () => {
  run(
    `
 export function run(){
   const key:"field"="field"
   class A {field=1}
   const x=new A()
   x[key]=4
   return x[key]
 }`,
    'assert(x.run()==4)',
    'factory'
  )
})

test('An erased function object keeps its own properties and stays callable', () => {
  run(
    `
 export function run(){
   function add(n:number){return n+1}
   const view:{}=add
   Object.defineProperty(view,"label",{value:"kept",enumerable:true,configurable:true})
   return {keys:Object.keys(view),name:Object.hasOwn(view,"name"),n:add(4)}
 }`,
    'local r=x.run();assert(r.keys.length==1 and r.keys[0]=="label" and r.name and r.n==5)',
    'factory'
  )
})

test('Computed class definitions and their uses agree on an earlier literal const', () => {
  run(
    `
 export function run(){
 const field:"value"="value"
 const method:"read"="read"
 class Example { [field]=4; [method](){return 5} }
 const ex=new Example()
 return ex[field]+ex[method]()
 }`,
    'assert(x.run()==9)',
    'factory'
  )
})

test('Super accessor lookup starts at the base while reads and writes keep the derived receiver', () => {
  run(
    `
 export function run(){
 class A {raw=1;get x(){return this.raw}set x(v:number){this.raw=v}}
 class B extends A {override get x(){return super.x+1} override set x(v:number){super.x=v+2}}
 const b=new B()
 b.x=4
 return b.x
 }`,
    'assert(x.run()==7)',
    'factory'
  )
})

test('Structural views dispatch accessors on the same instance and constructor', () => {
  run(
    `
    class Cell {
      value="empty"
      get text(){return this.value}
      set text(v:string){this.value=v}
      static get kind(){return "Cell"}
    }
    interface Writer { text:string }
    interface Reader { readonly kind:string }
    export function create(){
      const original=new Cell()
      const view:Writer=original
      const type:Reader=Cell
      view.text="ok"
      return type.kind+":"+view.text+":"+original.value
    }
  `,
    'assert(x=="Cell:ok:ok")'
  )
})

test('a nonconfigurable array entry rejects strict deletion without losing the element', () => {
  run(
    `export function attempt() {
    const values=[1,2,3]
    Object.defineProperty(values, 0, {configurable:false})
    try {delete values[0]} catch {return values[0]}
    return -1
  }`,
    'assert(x.attempt()==1)',
    'factory'
  )
})

test('indexed object literals preserve spread order, fields and dictionary aliasing', () => {
  run(
    `export function create() {
       let n = 0
       const x: Record<string,unknown> = {a:n, ...{b:n++}, c:n}
       const y = x
       y.d = ++n
       return [x.a, x.b, x.c, x.d]
     }`,
    'assert(x[0]==0 and x[1]==0 and x[2]==1 and x[3]==2)'
  )
})

test('Function-valued fields survive an any rest parameter without changing identity', () => {
  run(
    `function node(tag: string | Function, ...children: any[]) { return {tag,children} }
     function child() { return 7 }
     export function create() {
       const root = node("r", node(child))
       return root.children[0].tag === child
     }`,
    'assert(x==true)'
  )
})

test('plain data uses native tables without spilling constant temporaries or losing JS key order', () => {
  const rows = Array.from({ length: 50 }, (_, i) => `{ "end": ${i}, z: undefined, "2": false, a: "value" }`)
  const source = `const data = [${rows.join(',')}]
    export function keys(i:number) { return Object.keys(data[i]) }
    export function create() { return data }`
  const result = compile({ target: 'lua', projectFileName: null, rootFileNames: [entry], sourceOverlay: new Map([[entry, source]]) })
  assert.ok(result.luaSource, JSON.stringify(result.refusals))
  assert.match(result.luaSource, /= object\.data\(\{/)
  assert.doesNotMatch(result.luaSource, /__spill/)
  runLuaPython(['import sys; from lupa.lua54 import LuaRuntime; LuaRuntime().execute(sys.stdin.read())'], {
    input: `local mod=(function()\n${result.luaSource}\nend)()
local a=mod.create()
assert(a.length==50 and a[0]["end"]==0 and a[49]["end"]==49 and a[0]~=a[1])
local keys=mod.keys(7)
assert(keys.length==4 and keys[0]=="2" and keys[1]=="end" and keys[2]=="z" and keys[3]=="a")`
  })
})

test('typed named field reads preserve false values and structural accessor receivers', () => {
  const source = `type Row={ visible:boolean }
    export function visible(row:Row){ return row.visible }
    export function keys(row:Row){ return Object.keys(row) }
    export function create(){return {visible:false}}
    export function accessor(){return {flag:true, get visible(){return this.flag}}}`
  const result = compile({ target: 'lua', projectFileName: null, rootFileNames: [entry], sourceOverlay: new Map([[entry, source]]) })
  assert.ok(result.luaSource, JSON.stringify(result.refusals))
  assert.match(result.luaSource, /= object\.field\(/)
  runLuaPython(['import sys; from lupa.lua54 import LuaRuntime; LuaRuntime().execute(sys.stdin.read())'], {
    input: `local factory=(function()\n${result.luaSource}\nend)()
local x=factory.create()
assert(factory.visible(x)==false)
x.visible=true
assert(factory.visible(x)==true)
local y=factory.accessor()
assert(factory.visible(y)==true)
y.flag=false
assert(factory.visible(y)==false)`
  })
})

test('Nested required records in arrays use direct fields and independent storage', () => {
  const source = `const data={rows:[{label:'first',active:false},{label:'second',active:true}]};
    export function create(){data.rows[0].active=true;return data.rows}`
  const result = compile({ target: 'lua', projectFileName: null, rootFileNames: [entry], sourceOverlay: new Map([[entry, source]]) })
  assert.ok(result.luaSource, JSON.stringify(result.refusals))
  assert.doesNotMatch(result.luaSource, /function object\.(field|data)\(/)
  run(source, 'assert(x[0].active and x[1].active and x[0].label=="first" and x[1].label=="second")')
})
