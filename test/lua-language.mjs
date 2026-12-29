import assert from 'node:assert/strict'
import { runLuaPython } from '../scripts/lua-test-runtime.mjs'
import { resolve } from 'node:path'
import test from 'node:test'
import { compile } from '../dist/compiler.js'
import ts from 'typescript'
import { closedNamespaceValues } from '../dist/semantics/closed-namespace-values.js'

const entry = resolve(import.meta.dirname, 'entry.ts')
function check(source, assertions, imports = {}) {
  const sources = new Map([[entry, source]])
  for (const [name, text] of Object.entries(imports)) sources.set(resolve(import.meta.dirname, name), text)
  const result = compile({ target: 'lua', rootFileNames: [entry], projectFileName: null, sourceOverlay: sources })
  return run(result, assertions)
}

function run(result, assertions) {
  assert.ok(
    result.luaSource,
    JSON.stringify(result.refusals.length ? result.refusals.slice(0, 5) : result.diagnostics.diagnostics.slice(0, 3))
  )
  assert.equal(result.dynamicFallback.valueCount, 0)
  return runLuaPython(['import sys; from lupa.lua54 import LuaRuntime; LuaRuntime().execute(sys.stdin.read())'], {
    input: 'local m=(function()\n' + result.luaSource + '\nend)()\n' + assertions
  })
}

test('dynamic strict comparisons preserve primitive type and symbol identity in both orders', () => {
  check(
    `export const token = Symbol('token')
     export function number(x:any){return x === 31}
     export function text(x:any){return "31" !== x}
     export function flag(x:any){return x !== false}
     export function same(x:any){return token === x}`,
    `assert(m.number(31) and not m.number("31") and not m.number(0/0))
     assert(m.text(31) and not m.text("31"))
     assert(not m.flag(false) and m.flag(nil) and m.flag(0))
     assert(m.same(m.token) and not m.same(setmetatable({}, {__eq=function() return true end})))`
  )
})

test('ordinary Lua resolves ambient shorthand by exact host key and preserves local shadows', () => {
  const host = resolve(import.meta.dirname, 'host.d.ts')
  const result = compile({
    target: 'lua',
    rootFileNames: [entry, host],
    projectFileName: null,
    sourceOverlay: new Map([
      [host, 'declare var local: any; declare const end: number'],
      [
        entry,
        `export function read(){const foo={local,end}; return foo}
     export function shadow(local:number){return {local}}`
      ]
    ])
  })
  run(
    result,
    `_ENV["local"] = {key=7}; _ENV["end"] = 31
     local first=m.read()
     assert(first["local"]==_ENV["local"] and first["end"]==31)
     _ENV["local"]=false; _ENV["end"]=42
     assert(m.read()["local"]==false and m.read()["end"]==42)
     assert(m.shadow(5)["local"]==5)`
  )
})

test('TSTL syntax permits signed shifts and local names requiring Lua escaping', () => {
  const build = (luaLanguageVersion, source) =>
    compile({
      target: 'lua',
      rootFileNames: [entry],
      projectFileName: null,
      sourceOverlay: new Map([[entry, source]]),
      luaLanguageVersion,
      luaTstlSyntax: true
    })
  for (const version of ['5.3', '5.4', 'universal']) {
    const result = build(
      version,
      `
      const local = 1, $offset = 1, λ = 0
      const keys = {local, $offset, λ}
      export function shift(value: number) {
        value >>= keys.local
        return value >> (keys.$offset + keys.λ)
      }`
    )
    assert.deepEqual(result.luaSyntaxDiagnostics ?? [], [])
    run(result, 'assert(m.shift(-9)==-3 and m.shift(16)==4)')
  }
  for (const version of ['5.0', '5.1']) {
    const result = build(version, 'export function mask(a:number){a &= 31; return ~a}')
    assert.deepEqual(
      result.luaSyntaxDiagnostics?.map((d) => [d.kind, d.name, d.target]),
      [
        ['unsupportedForTarget', 'Bitwise operations', version],
        ['unsupportedForTarget', 'Bitwise operations', version]
      ]
    )
    assert.equal(result.luaSource, undefined)
  }
  for (const source of ['export const x=local', 'export const x={local}']) {
    const result = build('5.4', source)
    assert.deepEqual(
      result.luaSyntaxDiagnostics?.map((d) => [d.kind, d.name, d.start]),
      [['invalidAmbientIdentifierName', 'local', source.indexOf('local')]]
    )
    assert.equal(result.luaSource, undefined)
  }
})

test('Empty unconditional loops repeat without re-running their prelude', () => {
  check(
    `export let count=0
     export function head(){count++;while(true){}}
     export function tail(){count++;do{}while(true)}
     export function forever(){count++;for(;;){}}
     export function finite(){while(false){};do{}while(false);return 42}`,
    `local sentinel={}
     local function bounded(f)
       debug.sethook(function() debug.sethook();error(sentinel) end,"",10000)
       local ok,res=pcall(f)
       debug.sethook()
       return ok,res
     end
     for i,f in ipairs({m.head,m.tail,m.forever}) do
       local ok,res=bounded(f)
       assert(not ok and res==sentinel and m.count==i)
     end
     local ok,res=bounded(m.finite)
     assert(ok and res==42)`
  )
})

test('A field decorator transforms the initializer once for each instance', () => {
  check(
    `function scale(_:undefined, context:ClassFieldDecoratorContext){return (initial:number)=>initial*12}
     class Meter { calls=0; @scale value:number=++this.calls }
     export const a=new Meter()
     export const b=new Meter()`,
    'assert(m.a.value==12 and m.b.value==12 and m.a.calls==1 and m.b.calls==1)'
  )
})

test('Side-effect imports retain dependency evaluation after every local statement is pruned', () => {
  for (const [main, dependency] of [
    ['const unused="foo"', 'const other="bar"'],
    ['export const answer=42', 'const other="bar"'],
    ['export const answer=42', 'export {}']
  ]) {
    const sourceOverlay = new Map([
      [entry, 'import "./other";' + main],
      [resolve(import.meta.dirname, 'other.ts'), dependency]
    ])
    const result = compile({ target: 'lua', rootFileNames: [entry], projectFileName: null, sourceOverlay, closedScriptScope: true })
    run(result, main.startsWith('export') ? 'assert(m.answer==42)' : 'assert(type(m)=="table")')
  }
})

test('live ESM exports, named imports, default functions and recursion', () => {
  check(
    `import {scale} from './support'
  export let calls=0
  export default function count(n:number):number { calls++; return n<=1?1:n*count(n-1) }
  export function twice(n:number){return scale(n)}`,
    'assert(m.calls==0 and m.default(5)==120 and m.calls==5 and m.twice(7)==14)',
    { 'support.ts': 'export function scale(n:number) {return n*2}' }
  )
})

test('Abstract methods have no prototype descriptor and dispatch through the concrete subclass', () => {
  check(
    `import {calculate, Operation} from './operations'
     export const value=calculate(false,calculate(true,3,4),calculate(false,5,6))
     export const own=Object.getOwnPropertyDescriptor(Operation.prototype,'calc')!==undefined`,
    'assert(m.value==23 and m.own==false)',
    {
      'operations.ts': `
      export abstract class Operation {
        constructor(protected a:number,protected b:number){}
        abstract calc(): number
      }
      class Sum extends Operation { calc(){return this.a+this.b} }
      class Product extends Operation { calc(){return this.a*this.b} }
      function choose(product:boolean,a:number,b:number):Operation {
        if(product)return new Product(a,b)
        return new Sum(a,b)
      }
      export function calculate(product:boolean,a:number,b:number){
        return choose(product,a,b).calc()
      }
    `
    }
  )
})

test('multiple classes, constructor parameters, inherited methods and accessors', () => {
  check(
    `export class Point {
    x:number
    constructor(x:number){this.x=x}
    get value(){return this.x}
    set value(n:number){this.x=n}
    move(n:number){this.x+=n}
  }
  export class Child extends Point {y=2; sum(){return this.x+this.y}}
  export function fresh(n:number){return new Point(n)}`,
    'local a=m.fresh(1); local b=m.Child(8); a.value=10; b:move(3);assert(a.value==10 and b:sum()==13 and b.value==11)'
  )
})

test('optional values, default parameters, nullish coalescing, switch and loops', () => {
  check(
    `export function sum(n:number=4){let total=0; for(let i=0;i<n;++i){if(i===2)continue;total+=i}return total}
  export function pick(n?:number){switch(n??2){case 0:return 3;case 2:return 4;default:return 5}}`,
    'assert(m.sum()==4 and m.sum(2)==1 and m.pick()==4 and m.pick(0)==3 and m.pick(7)==5)'
  )
})

test('generator and for-of over arrays and Unicode strings', () => {
  check(
    `export function* values(){yield 1; yield 2}
  export function count(s:string){let n=0;for(const c of s){n++}return n}
  export function sum(){let n=0;for(const x of [1,2,3]){n+=x}return n}`,
    'local it=m.values();assert(it:next().value==1 and it:next().value==2 and it:next().done);assert(m.sum()==6 and m.count("A😀")==2)'
  )
})

test('throw, catch and finally on early return', () => {
  check(
    `export let attempts=0
    export function run(n:number){try{if(n<0)throw "negative";return n}catch(e){return 0}finally{attempts++}}`,
    'assert(m.run(-1)==0 and m.attempts==1 and m.run(4)==4 and m.attempts==2)'
  )
})

test('numeric enums and union narrowing', () => {
  check(
    `enum Mode{A,B}
    export function read(n:number|string){return typeof n==="string"? n.length:n+Mode.B}`,
    'assert(m.read("abc")==3 and m.read(8)==9)'
  )
})

test('mixed enum lookup normalizes numeric keys and preserves missing values', () => {
  check(
    `export enum Mode{A=2,B,C="hello",D=3,Negative=-1.5}
    export function literal(){return Mode[2]}
    export function read(n:number){return Mode[n]}
    export function forward(){return Mode.C}
    export function number(){return Mode.A}`,
    `assert(m.literal()=="A" and m.read(2)=="A" and m.read(3)=="D")
    assert(m.read(-1.5)=="Negative" and m.read(99)==nil)
    assert(m.forward()=="hello" and m.number()==2)
    m.Mode.C=nil
    assert(m.forward()==nil)`
  )
})

test('one generic export preserves identity when its specializations erase to the same closure', () => {
  check(
    `export function same<T>(x:T){return x}
    export function probe(){return same(2)+same("ok").length}`,
    'local value={}; assert(m.probe()==4 and m.same(2)==2 and m.same("ok")=="ok" and m.same(value)==value and m.same==m.same)'
  )
})

test('generic exports refuse a choice between different specialized functions', () => {
  const source = `export function len<T extends string|number[]>(x:T){return x.length}
    export function probe(){return len([2])+len("ok")}`
  const result = compile({ target: 'lua', rootFileNames: [entry], projectFileName: null, sourceOverlay: new Map([[entry, source]]) })
  assert.ok(!result.luaSource)
  assert.ok(result.refusals.some((x) => x.reason.includes('ambiguous export len')))
})

test('instantiated generic functions, tuples and local closures', () => {
  check(
    `export function id<T>(v:T){return v}
  export const value=id(3)
  export function pair(){const a:[number,string]=[2,"t"];return a[1]}
  export function adder(n:number){return (d:number)=>n+d}`,
    'assert(m.value==3 and m.id(8)==8 and m.pair()=="t" and m.adder(3)(4)==7)'
  )
})

test('derived constructors and super dispatch', () =>
  check(
    `export class A {constructor(public n:number){} get(){return this.n}} export class B extends A{ z=3;constructor(n:number){super(n*2)} get(){return super.get()+this.z} } export function isA(a:A){return a instanceof A}`,
    'local b=m.B(5);assert(b:get()==13 and m.isA(b))'
  ))
test('static fields and methods', () =>
  check('export class A{ static twice(n:number){return n*2} static base=3; test(){return A.twice(A.base)}}', 'assert(m.A():test()==6)'))
test('optional property chain', () =>
  check('export function read(n?:{x:number}){return n?.x??0}', 'assert(m.read()==0 and m.read({x=9})==9)'))
test('rest arguments through internal and exported calls', () =>
  check(
    'export function sum(...ns:number[]){return ns.length} export function demo(){return sum(1,2)}',
    'assert(m.sum(1,2,3)==3 and m.demo()==2)'
  ))
test('array binding pattern', () =>
  check('export function f(a:number[]){const [x,y]=a;return x+y} export function demo(){return f([2,4])}', 'assert(m.demo()==6)'))

test('iterable views retain group order and Promise.all reads non-array values', () => {
  check(
    `/// <reference lib="esnext" />
    export function grouped(){return Map.groupBy(new Set([1,2]),n=>n%2).get(1)?.length}
    export function fromSet(){return Object.groupBy(new Set([1,2]),n=>n%2)[1]?.length}
    export function text(){return Map.groupBy("abc",s=>s).get("b")?.length}
    export function values(){return Object.groupBy([1,2].values(),n=>n%2)[1]?.length}
    export function pending(){return Promise.all(new Set([1,2]))}
    export function errors(){return new AggregateError(new Set([1,2])).errors.length}`,
    'assert(m.grouped()==1 and m.fromSet()==1 and m.text()==1 and m.values()==1 and m.errors()==2); local p=m.pending(); p:drain(); assert(p.state=="fulfilled" and p.value[0]==1 and p.value[1]==2)'
  )
})

test('loop closures share each iteration cell and retain separate values across iterations', () => {
  check(
    'export function probe(){const a:(()=>number)[]=[];for(let i=0;i<3;i++){a.push(()=>++i);a.push(()=>i)}return a}',
    'local a=m.probe(); assert(a[0]()==1 and a[1]()==1 and a[2]()==2 and a[3]()==2 and a[5]()==2)'
  )
})

test('an assertion on an unknown local checks the runtime tag', () => {
  check(
    'export function asNumber(v:number){const x:unknown=v;return x as number} export function bad(){const x:unknown="3";return x as number}',
    'assert(m.asNumber(3)==3); assert(not pcall(m.bad))'
  )
})

test('documented Lua module example', () => {
  check(
    `export class Meter {
    constructor(public level: number) {}
    raise() { this.level++ }
  }
  export function twice(n:number){return n*2}`,
    'local meter=m.Meter(2);meter:raise();assert(m.twice(meter.level)==6)'
  )
})

test('legacy decorator factories run before applications, with member keys and parameter positions', () => {
  check(
    `let trace=""
  function factory(k:string){
    trace+=k
    return function(t:object,key:string){trace+=key+k}
  }
  function param(t:object,key:string|symbol|undefined,index:number){trace+=index}
  class A {
    @factory("a") @factory("b") x=2
    sum(a:number,@param b:number){return a+b}
  }
  export function read(){return trace}`,
    'assert(m.read()=="abxbxa1",m.read())'
  )
})

test('legacy class decoration can replace a constructor with a compatible one', () => {
  check(
    `class B {n=7}
  function replace(c:typeof B){return B}
  @replace class A {n=3}
  export function run(){return new A().n}`,
    'assert(m.run()==7)'
  )
})

test('switch chooses an entry before falling through a non-final default', () => {
  check(
    `export function run(x:number) {
      let n=0
      function label(){ return n++ }
      let out=""
      switch(x) {
        case label():out+="a"
        default:out+="d"
        case label():out+="b";break
        case label():out+="c";break
      }
      return out+n
    }
    export function first(x:number) {
      switch(x) { default: return "miss";case 2: return "hit" }
    }`,
    `assert(m.run(0)=="adb1" and m.run(1)=="b2" and m.run(2)=="c3" and m.run(3)=="db3")
     assert(m.first(2)=="hit" and m.first(5)=="miss")`
  )
})

test('A standalone generic instantiation retains the original callable', () => {
  check('export function run(){function foo<T>(x:T):T{return x};const bar=foo<number>;return bar(3)}', 'assert(m.run()==3)')
})

test('A standalone generic reference keeps its declaration reachable and selects the requested copies', () => {
  check(
    `function identity<T>(v:T):T{return v}
     export function run(){
       const numberId=identity<number>
       const stringId=identity<string>
       return numberId(4)+stringId("abc").length
     }`,
    'assert(m.run()==7)'
  )
})

test('switch shares direct function bindings across labels and skips unreachable breaks', () => {
  check(
    `export function read(x:number) {
      switch(x) {
        case pick():return answer();break
        case 2:function pick(){return 1};return 20;break
        default:function answer(){return 42};return 30
      }
    }
    export function use(x:number) {
      let result=""
      switch(x) {
        case 1:function call(){return readValue()};result=call();break
        case 2:function readValue(){return "ok"};break
      }
      return result
    }`,
    `assert(m.read(1)==42 and m.read(2)==20 and m.read(4)==30)
     assert(m.use(1)=="ok" and m.use(2)=="")`
  )
})

test('unreachable lexical initializers leave no operation after a break', () => {
  check(
    `export function read() {
      let count=0
      function touch(){count++;return count}
      while(true) { break; const unused=touch() }
      do { break; let unused=touch() } while(true)
      for (let i=0;i<10;i++){count+=i;break;const unused=touch()}
      switch(count) {
        case 0: count++; break; let later=touch()
        default: count+=10; break; const other=touch()
      }
      return count
    }`,
    'assert(m.read()==1)'
  )
})

test('nullish guards test presence across literal assertions and generic arguments', () => {
  check(
    `export function fromAny() {
      const value=false as any
      return value ?? "wrong"
    }
    export function fromUnknown() {
      const value=false as unknown
      return value ?? "wrong"
    }
    export function fromUnion() {
      const value=false as number|false
      return value ?? "wrong"
    }
    export function generic() {
      function pick<A,B>(a:A,b:B){return a ?? b}
      return pick(null,"right")
    }
    export function count() {
      let n=0
      const value=0 as number|undefined
      function add(){return ++n}
      const selected=value ?? add()
      return n+selected
    }`,
    `assert(m.fromAny()==false and m.fromUnknown()==false and m.fromUnion()==false)
     assert(m.generic()=="right" and m.count()==0)`
  )
})

test('Lua constant diagnostic exclusions are code-specific and retain unrelated errors', () => {
  const request = (source, luaAllowedConstantDiagnostics) =>
    compile({
      target: 'lua',
      rootFileNames: [entry],
      projectFileName: null,
      sourceOverlay: new Map([[entry, source]]),
      luaAllowedConstantDiagnostics
    })
  const source =
    'export function read(){let count=0;function add(){return ++count};const a=null ?? add();const b=false ?? add();return {a,b,count}}'
  assert.ok(!request(source, []).luaSource)
  assert.ok(!request(source, [2869]).luaSource)
  assert.ok(!request(source, [2871]).luaSource)
  const result = request(source, [2869, 2871])
  run(result, 'local r=m.read();assert(r.a==1 and r.b==false and r.count==1)')
  assert.ok(!request('export const invalid:number="a"', [2322, 2869, 2871, 2872]).luaSource)
  assert.ok(!request('export const broken=;', [1109, 2869, 2871, 2872]).luaSource)
})

test('sibling enum declarations update the original object and reverse names', () => {
  check(
    `export function run(){
      enum State{["First"]=1,Alias=2}
      const original=State
      enum State{Last=2,Repeat=First}
      return original[2]+State.Repeat
    }`,
    'assert(m.run()=="Last1")'
  )
})

test('for-in on a numeric enum sees both reverse names and forward members', () => {
  check(
    `export function run(){
      enum State{A,B,C=1}
      let names=""
      for(const key in State) names+=key
      return names
    }`,
    'assert(m.run()=="01ABC")'
  )
})

test('ambient const enum references fold before looking for a runtime object', () => {
  check(
    `declare const enum Phase{First,Label="phase"}
      export function run(){return Phase["Label"]+Phase.First}`,
    'assert(m.run()=="phase0")'
  )
})

test('an enum read through an any view dispatches numeric and named keys', () => {
  check(
    `export function run(){
      enum State{A,B,C=1}
      const values:any={}
      for(const key in State) values[key]=(State as any)[key]
      return values
    }`,
    'local values=m.run();assert(values["0"]=="A" and values["1"]=="C" and values.A==0 and values.B==1 and values.C==1)'
  )
})

test('an enum alias retains its numeric initializer without repeating the update', () => {
  check(
    `export function run(){
      let n=0
      enum Sequence{First=n++,Second=First}
      return n+":"+Sequence.First+":"+Sequence.Second+":"+Sequence[0]
    }`,
    'assert(m.run()=="1:0:0:Second")'
  )
})

test('assignment-mode initializers observe parameter properties after defaults and super, before the body', () => {
  for (const [source, expected] of [
    ['export function f(){class Test {public foo=this.bar;constructor(public bar:string){}}return (new Test("baz")).foo}', '"baz"'],
    [
      'export function f(){class Base {constructor(public n:number){}}class Child extends Base {total=this.a+this.b+this.n;constructor(public a=2,public b=5){super(3);this.a=99}}return new Child().total}',
      '10'
    ]
  ]) {
    run(
      compile({
        target: 'lua',
        rootFileNames: [entry],
        projectFileName: null,
        useDefineForClassFields: false,
        sourceOverlay: new Map([[entry, source]])
      }),
      'assert(m.f() == ' + expected + ')'
    )
  }
})

test('instanceof consults the current class hook and distinguishes functions, objects and primitives', () => {
  check(
    `/// <reference lib="esnext" />
export function f(){class C{static [Symbol.hasInstance](instance:unknown){return false}}const c=new C();const old=c instanceof C; C[Symbol.hasInstance]=()=>true;return {old,new:c instanceof C}}
export function plain(){return {} instanceof Object && (()=>{}) instanceof Object && !((null as any) instanceof Object)}
export function invalid(){return {} instanceof (undefined as any)}`,
    'local r=m.f() assert(r.old==false and r.new==true) assert(m.plain()) local ok,e=pcall(m.invalid) assert(not ok and e.name=="TypeError")'
  )
})

test('Closed namespace imports share one object for all aliases and reject snapshots of live bindings', () => {
  const compileFragments = (kind, closedScriptScope = true) =>
    compile({
      target: 'lua',
      projectFileName: null,
      rootFileNames: [entry],
      closedScriptScope,
      sourceOverlay: new Map([
        [
          entry,
          `import './first'
      import './second'
      export const first = Shared.Inner
      export const second = Shared.Inner
      export const same = first === second`
        ],
        [resolve(import.meta.dirname, 'first.ts'), `namespace Shared {export namespace Inner {export ${kind} a=5}}`],
        [resolve(import.meta.dirname, 'second.ts'), `namespace Shared {export namespace Inner {export const b='hi'}}`]
      ])
    })
  run(compileFragments('const'), "assert(m.same and rawequal(m.first,m.second) and m.first.a==5 and m.first.b=='hi')")
  assert.ok(!compileFragments('let').luaSource)
  assert.ok(!compileFragments('const', false).luaSource)
})

test('Namespace receiver analysis resolves only candidate identifiers once per file', () => {
  function count(methods, unrelated) {
    const names = Array.from({ length: methods }, (_, i) => 'get' + i)
    const source = [
      'export {}; namespace Counter { export const value=1;',
      ...names.map((name) => 'export function ' + name + '(this:typeof Counter){return this.value}'),
      '}',
      ...names.map((name) => 'Counter.' + name + '();'),
      ...Array.from({ length: unrelated }, (_, i) => 'const unrelated' + i + '=' + i + ';')
    ].join('\n')
    const options = { strict: true, noLib: true, types: [] }
    const host = ts.createCompilerHost(options)
    host.getSourceFile = (name) => (name === entry ? ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true) : undefined)
    const program = ts.createProgram([entry], options, host)
    assert.deepEqual(program.getSemanticDiagnostics(), [])
    const checker = program.getTypeChecker()
    let lookups = 0
    const observed = Object.create(checker)
    observed.getSymbolAtLocation = (node) => {
      lookups++
      return checker.getSymbolAtLocation(node)
    }
    const input = Object.create(program)
    input.getTypeChecker = () => observed
    const result = closedNamespaceValues({ program: input }, false)
    assert.equal(result.get(entry)?.match(/return Counter\.value/g)?.length, methods)
    return lookups
  }
  // One check for each candidate reference, including its body and call
  // site, plus the namespace itself. No wall-clock threshold or per-method scan.
  for (const methods of [1, 8, 32]) {
    const baseline = count(methods, 0)
    assert.ok(baseline <= 10 * methods + 2)
    assert.equal(count(methods, 500), baseline)
  }
})

test('Qualified namespace methods read live export cells only when no other receiver is possible', () => {
  const declaration = `namespace Counter {
    export let n=1
    export function value(this:typeof Counter, by:number){return this.n+by}
    export function increment(){n++}
  }`
  check(
    declaration +
      `
    export const first=Counter.value(2)
    Counter.increment()
    export const next=Counter.value(2)`,
    'assert(m.first==3 and m.next==4)'
  )
  const escaped = compile({
    target: 'lua',
    projectFileName: null,
    rootFileNames: [entry],
    sourceOverlay: new Map([
      [
        entry,
        declaration +
          `
      const get=Counter.value
      export const result=Counter.value(2)
      export const other=get.call({...Counter,n:7},1)`
      ]
    ])
  })
  assert.ok(!escaped.luaSource)
  assert.ok(escaped.diagnostics.diagnostics.some((d) => d.message.includes('requires its original namespace receiver')))
})

test('negating literal booleans selects the live logical arm without converting a dead boolean', () => {
  check(
    `export const a = (!false) && "left"
         export const b = (!!false) || "right"
         export const c = (!true) && "unreachable"`,
    'assert(m.a=="left" and m.b=="right" and m.c==false)'
  )
})

test('immediate dynamic import retains live function reads and rejects effectful or thenable modules', () => {
  const path = resolve(import.meta.dirname, 'library.ts')
  const src = `export let result = 0
    import('./library').then(m=>{result=m.answer()})`
  const build = (dependency, mode = 'tstl') =>
    compile({
      target: 'lua',
      luaPromiseMode: mode,
      rootFileNames: [entry],
      projectFileName: null,
      sourceOverlay: new Map([
        [entry, src],
        [path, dependency]
      ])
    })
  const pure = 'export function answer(){return 42}'
  run(build(pure), 'assert(m.result==42)')
  for (const result of [
    build(pure, 'queued'),
    build('console.log(1);' + pure),
    build('export function then(resolve: (x: {answer(): number}) => void){resolve({answer})} ' + pure)
  ]) {
    assert.ok(
      result.refusals.some((item) => item.reason.includes('dynamic-language')),
      JSON.stringify(result.refusals)
    )
  }
})

test('a bare import schedules dependency effects once with no entry operations', () => {
  const output = check("import './first'; import './other'", '', {
    'first.ts': "import './other'",
    'other.ts': "console.log('once'); export {}"
  })
  assert.equal(output.toString().trim(), 'once')
})

test('TSTL module names, type tags, console and template conversion remain opt-in', () => {
  const source = `
    class C {}
    /** @customName renamed */
    export const original = 3
    export function observe() {
      return [typeof C, typeof null, \`x=\${undefined}\`].join('|')
    }
    export function assertion(){console.assert(false, 'message')}
  `
  const options = { target: 'lua', rootFileNames: [entry], projectFileName: null, sourceOverlay: new Map([[entry, source]]) }
  run(compile(options), 'assert(m.original==3 and m.renamed==nil);assert(m.observe()=="function|object|x=undefined")')
  run(
    compile({ ...options, luaTstlSyntax: true, luaTstlTables: true }),
    'assert(m.renamed==3 and m.original==nil);assert(m.observe()=="object|undefined|x=nil");local ok,msg=pcall(m.assertion);assert(not ok and msg=="message")'
  )
})

test('optional dynamic reads and missing methods preserve the selected host semantics', () => {
  const source = `
    export function read(){const o:any=false;return o?.name}
    export function call(){const o:any={};o?.absent()}
  `
  const options = { target: 'lua', rootFileNames: [entry], projectFileName: null, sourceOverlay: new Map([[entry, source]]) }
  run(compile(options), 'assert(m.read()==nil);assert(not pcall(m.call))')
  run(
    compile({ ...options, luaTstlTables: true }),
    `assert(not pcall(m.read));local ok,msg=pcall(m.call);assert(not ok and msg=="attempt to call a nil value (method 'absent')")`
  )
})

test('false loop guards bypass the body and update while retaining initializer effects', () => {
  check(
    `
    export function f() {
      while (false) { return 9 }
      let n = 0
      for (n++; false; n++) { n+=10; if(n>10)break; continue }
      do {n++} while(false)
      return n
    }
  `,
    'assert(m.f()==2)'
  )
})

test('portable block dispatch preserves continue targets, switch exits and loop updates on Lua 5.1', () => {
  const source = `
    export function count(n:number){
      let sum=0
      for(let i=0;i<n;++i){
        if(i===2) continue
        switch(i){
          case 1: sum+=10;break
          case 3: sum+=30;break
          default: sum+=i
        }
      }
      return sum
    }`
  const options = { target: 'lua', rootFileNames: [entry], projectFileName: null, sourceOverlay: new Map([[entry, source]]) }
  const assertions = 'assert(m.count(0)==0 and m.count(5)==44)'
  const direct = compile({ ...options, luaLanguageVersion: '5.4' })
  run(direct, assertions)
  assert.match(direct.luaSource, /::__continue\d+::/)
  for (const luaLanguageVersion of ['5.1', 'universal']) {
    const result = compile({ ...options, luaLanguageVersion })
    assert.ok(result.luaSource)
    assert.doesNotMatch(result.luaSource, /\bgoto\b/)
    runLuaPython(['import sys;from lupa.lua51 import LuaRuntime;LuaRuntime().execute(sys.stdin.read())'], {
      input: 'local m=(function()\n' + result.luaSource + '\nend)()\n' + assertions,
      timeout: 10000
    })
  }
})

test('Constructor selection precedes argument updates and dispatches the chosen class', () => {
  check(
    `
    class A { val = 3; constructor(x: number) { this.val += x } }
    class B { val = 5; constructor(x: number) { this.val += 10*x } }
    function choose(x: number) { return x > 0 ? B : A }
    export function run() {
      let i = 0
      const first = new (choose(i))(i++).val
      const second = new (choose(i))(i++).val
      return first + ':' + second + ':' + i
    }
  `,
    'assert(m.run()=="3:15:2")'
  )
})

test('large Lua frames preserve nested array values, back edges and caller state across recursion', () => {
  const rows = Array.from({ length: 32 }, (_, i) => '[' + Array.from({ length: 8 }, (_, j) => i * 8 + j).join(',') + ']')
  check(
    `export function sum(n: number): number {
      const rows = [${rows.join(',')}]
      let result = 0
      for (let i = 0; i < rows.length; i++) result += rows[i][n]
      return n > 0 ? result + sum(n-1) + rows[31][n] : result
    }`,
    'assert(m.sum(0)==3968 and m.sum(2)==12499)'
  )
})

test('oversized Lua frames preserve mutable bindings across protected blocks and closure calls', () => {
  const values = Array.from({ length: 205 }, (_, i) => 'let x' + i + '=seed+' + i)
  const captures = values.map((_, i) => 'if (x' + i + ' < 0) return -1')
  check(
    `export function make(seed: number) {
      ${values.join(';')}
      const add = (step: number) => {
        ${captures.join(';')}
        try {
          if (step < 0) throw step
          x204 += step
        } catch { x204 = x0 }
        return x204
      }
      return add
    }`,
    'local a=m.make(3); local b=m.make(12); assert(a(1)==208 and b(2)==218 and a(-1)==3 and a(2)==5)'
  )
})

test('Direct Lua fallthrough preserves joins, simultaneous values, and back edges', () => {
  const source = `
    export function choose(ok:boolean){return ok ? "yes" : "no"}
    export function loop(n:number){
      let x=0,y=1
      for(let i=0;i<n;i++){ if(i===2)continue;const old=x;x=y;y+=old }
      return x*100+y
    }`
  const result = compile({ target: 'lua', rootFileNames: [entry], projectFileName: null, sourceOverlay: new Map([[entry, source]]) })
  run(result, 'assert(m.choose(true)=="yes" and m.choose(false)=="no");assert(m.loop(0)==1 and m.loop(5)==305)')
  assert.doesNotMatch(result.luaSource, /goto (b\d+)\s+::\1::/)
})
