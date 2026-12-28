// Run from compiler/ with a separately installed TypeScriptToLua package.json.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import { compile } from '../dist/compiler.js'
const req = createRequire(resolve(process.argv[2]))
const t = req('typescript-to-lua'),
  ts = req('typescript')
console.log('TypeScriptToLua', req('./package.json').version, 'TypeScript', ts.version, 'Lua 5.4')
const entry = resolve('probe.ts')
const cases = [
  ['class decorator factory', 'return seen', 1, 'let seen=0;function factory(){return function(c:Function){seen++}} @factory() class C{}'],
  ['replacement constructor', 'return new C().x', 3, 'class D{x=3} function dec(c:typeof D){return D} @dec class C{x=1}'],
  [
    'legacy method decorator',
    'return seen',
    1,
    'let seen=0;function dec(t:object,k:string,d:PropertyDescriptor){seen++} class C{@dec f(){return 1}}'
  ],
  ['legacy property decorator', 'return seen', 1, 'let seen=0;function dec(t:object,k:string){seen++} class C{@dec x=2}'],
  [
    'legacy parameter decorator',
    'return seen',
    1,
    'let seen=0;function dec(t:object,k:string|symbol|undefined,i:number){seen++} class C{f(@dec x:number){return x}}'
  ],
  ['exported unknown parameter', 'return asNumber(2)', 2, 'export function asNumber(x:unknown){return x as number}'],
  [
    'delegated yield result',
    'const it=f();it.next();return it.next().value',
    4,
    'function* g(){yield 1;return 4} function* f(){return yield* g()}'
  ],
  ['unconstrained generic reuse', 'return same(2)+same("ok").length', 4, 'export function same<T>(x:T){return x}'],
  ['dynamic record', 'const v:any={x:2};return v.x', 2],
  [
    'method decorator factory',
    'return seen',
    1,
    'let seen=0;function factory(){return function(t:object,k:string,d:PropertyDescriptor){seen++}} class C{@factory() f(){return 1}}'
  ],
  ['Map grouping a set', 'return Map.groupBy(new Set([1,2]),n=>n%2).get(1)?.length', 1],
  ['Object grouping an iterator', 'return Object.groupBy([1,2].values(),n=>n%2)[1]?.length', 1],
  ['String replacement', 'return "a.b.".replaceAll(".","[$&]")', 'a[.]b[.]'],
  ['String indexOf with start', 'return "banana".indexOf("a",2)', 3],
  ['String UTF-16 length', 'return "😀".length', 2],
  ['String substring range', 'return "abc".substring(2,0)', 'ab'],

  ['static accessor', 'A.x=3;return A.x', 3, 'class A{static n=2; static get x(){return this.n} static set x(v:number){this.n=v}}'],
  ['object accessor', 'const a={x:1,get y(){return this.x+1}};return a.y', 2],
  ['object arrow', 'const o={f:(x:number)=>x*2};return o.f(4)', 8],
  ['mixed enum', 'return E.C', 'hello', 'enum E{A=2,C="hello"}'],
  ['labelled loop', 'let n=0;outer:for(let i=0;i<4;i++){for(let j=0;j<4;j++){if(j==2)break outer;n++}}return n', 2],
  ['do while', 'let x=0;do{x++}while(x<3);return x', 3],
  ['while', 'let x=0;while(x<3)x++;return x', 3],
  ['void', 'let x=0;void(x++);return x', 1],
  ['comma', 'let x=0;return (x++,x+2)', 3],
  ['logical assignment', 'let x=0;x||=3;return x', 3],
  ['destructuring defaults', 'const {x=2}:{x?:number}={};return x', 2],
  ['parameter destructuring', 'return f({x:4})', 4, 'function f({x}:{x:number}){return x}'],
  ['recursive call', 'return f(4)', 24, 'function f(n:number):number{return n===0?1:n*f(n-1)}'],
  ['anonymous function', 'const f=function(n:number){return n*2};return f(3)', 6],
  ['type assertion', 'const n:unknown=3;return n as number', 3],
  ['closure loop binding', 'const a:(()=>number)[]=[];for(let i=0;i<3;i++)a.push(()=>i);return a[1]()', 1],
  ['named function expression', 'const f=function fac(n:number):number{return n<2?1:n*fac(n-1)};return f(4)', 24],
  ['interface', 'const a:P={x:2};return a.x', 2, 'interface P{x:number}'],
  ['const enum', 'return E.A', 3, 'const enum E{A=3}'],
  ['class arrow', 'return new A().f()', 2, 'class A{x=2;f=()=>this.x}'],
  ['derived static', 'return B.f()', 5, 'class A{static x=5;static f(){return this.x}} class B extends A{}'],
  ['WeakSet', 'const k={};const w=new WeakSet<object>();w.add(k);return w.has(k)', true],
  ['Map.groupBy', 'return Map.groupBy([1,2],n=>n%2).get(1)?.length', 1],
  ['promise chain', 'return Promise.resolve(2).then(x=>x+1) instanceof Promise', true],
  ['array iterator', 'let s=0;for(const [i,x] of [1,2].entries())s+=i+x;return s', 4],
  ['Set iterator', 'let s=0;for(const i of new Set([1,2]))s+=i;return s', 3],
  ['bitwise', 'return (5^1)&7', 4],
  ['using scope', 'let n=0;{using a={[Symbol.dispose](){n++}};n+=2}return n', 3],

  ['generic function', 'return id(5)', 5, 'function id<T>(v:T){return v}'],
  ['overload', 'return id(5)', 5, 'function id(v:number):number; function id(v:number){return v}'],
  ['satisfies', 'return ({x:2} satisfies {x:number}).x', 2],
  ['union narrowing', 'return f("ok")', 2, 'function f(v:string|number){return typeof v==="string"?v.length:v}'],
  ['enum', 'return E.B', 3, 'enum E{A=2,B}'],
  ['reverse enum', 'return E[2]', 'A', 'enum E{A=2}'],
  ['namespace', 'return N.x', 2, 'namespace N{export const x=2}'],
  ['namespace merge', 'return N.f()', 3, 'namespace N{export const x=2} namespace N{export function f(){return x+1}}'],
  ['decorator', 'return hits', 1, 'let hits=0;function dec(c:Function){hits++} @dec class A{}'],
  [
    'derived class',
    'return new B(3).f()',
    7,
    'class A{constructor(public n:number){} f(){return this.n}} class B extends A{constructor(n:number){super(n*2)} f(){return super.f()+1}}'
  ],
  ['class expression', 'const A=class {x=2};return new A().x', 2],
  ['instanceof', 'return new A() instanceof A', true, 'class A{}'],
  ['static block', 'return A.x', 3, 'class A{static x=1;static{this.x+=2}}'],
  ['accessors', 'const a=new A();a.x=4;return a.x', 8, 'class A{n=0;get x(){return this.n*2} set x(v:number){this.n=v}}'],
  ['closure', 'let x=2;const f=()=>++x;f();return f()', 4],
  ['default parameter', 'return f()', 4, 'function f(x=4){return x}'],
  ['rest parameter', 'return f(1,2)', 2, 'function f(...a:number[]){return a.length}'],
  ['spread argument', 'const a=[1,2];return f(...a)', 3, 'function f(...a:number[]){return a[0]+a[1]}'],
  ['function bind', 'return f.bind(null,2)(3)', 5, 'function f(a:number,b:number){return a+b}'],
  ['optional access', 'return f()', 3, 'function f(x?:{a:number}){return x?.a??3}'],
  ['optional call', 'return f()', 3, 'function f(x?:()=>number){return x?.()??3}'],
  ['tagged template', 'return tag`abc`', 'abc', 'function tag(s:TemplateStringsArray){return s[0]}'],
  ['template literal', 'const n=2;return `x${n}`', 'x2'],
  ['object rest', 'const {a,...r}={a:1,b:2};return r.b', 2],
  ['object spread', 'const a={x:1};return {...a,y:2}.x', 1],
  ['object method', 'const a={x:2,f(){return this.x}};return a.f()', 2],
  ['computed name', 'const key="x";return {[key]:3}.x', 3],
  ['delete', 'const o:{a?:number}={a:2};delete o.a;return "a" in o', false],
  ['in', 'return "x" in {x:1}', true],
  ['array rest', 'const [a,...r]=[1,2,3];return r[0]', 2],
  ['array spread', 'const a=[1,2];return [...a,3][2]', 3],
  ['array destructuring', 'const [a,b]=[1,2];return a+b', 3],
  ['assignment destructuring', 'let a=1,b=2;[a,b]=[b,a];return a', 2],
  ['length write', 'const a=[1,2];a.length=1;return a.length', 1],
  ['for in', 'let s="";for(const k in {a:1})s+=k;return s', 'a'],
  ['for of', 'let s=0;for(const x of [1,2])s+=x;return s', 3],
  ['continue and break', 'let s=0;for(let i=0;i<5;i++){if(i===1)continue;if(i===3)break;s+=i}return s', 2],
  ['switch fallthrough', 'let x=0;switch(Number("1")){case 1:x++;case 2:x++}return x', 2],
  ['try catch finally', 'let n=0;try{throw "x"}catch{n++}finally{n++}return n', 2],
  ['error brand', 'return new TypeError("x") instanceof Error', true],
  ['generator', 'let s=0;for(const n of f())s+=n;return s', 3, 'function* f(){yield 1;yield 2}'],
  ['yield star', 'let s=0;for(const n of f())s+=n;return s', 3, 'function* f(){yield* [1,2]}'],
  ['async await', 'return f() instanceof Promise', true, 'async function f(){return await Promise.resolve(3)}'],
  ['using', 'let n=0;{using a={[Symbol.dispose](){n++}}}return n', 1],
  ['Map', 'const m=new Map<string,number>();m.set("x",2);return m.get("x")', 2],
  ['Set', 'return new Set([1,1]).size', 1],
  ['WeakMap', 'const k={};const w=new WeakMap<object,number>();w.set(k,2);return w.get(k)', 2],
  ['Symbol', 'return Symbol.keyFor(Symbol.for("x"))', 'x'],
  ['Object.keys', 'return Object.keys({x:1}).length', 1],
  ['Object.groupBy', 'return Object.groupBy([1,2],n=>n%2)[1]?.length', 1],
  ['Array.map', 'return [1,2].map(n=>n*2)[1]', 4],
  ['Array.toSorted', 'return [2,1].toSorted()[0]', 1],
  ['Math', 'return Math.trunc(1.9)', 1],
  ['Number', 'return Number.parseInt("42")', 42],
  ['String', 'return "hello".slice(1,3)', 'el'],
  ['globalThis', 'return globalThis.Math.floor(2.1)', 2]
]
const runner = `
import sys,json
from lupa.lua54 import LuaRuntime
for code,expected in json.load(sys.stdin):
    if not code: print("no emit"); continue
    try:
        actual=LuaRuntime().execute(code).probe()
        print("pass" if actual==expected and isinstance(actual,bool)==isinstance(expected,bool) else "wrong "+repr(actual)[:64])
    except Exception as e: print("error "+str(e).splitlines()[0][:90])
`
const runs = [],
  rows = []
for (const [name, body, expected, before = ''] of cases) {
  const src = '/// <reference lib="esnext" />\n' + before + '\nexport function probe(){' + body + '}'
  // Check the expected scalar against JavaScript using only this file's
  // fixed fixtures. The two Lua compilers receive the original TypeScript.
  const js = ts.transpileModule(src, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, experimentalDecorators: true }
  })
  const reference = {}
  new Function('exports', js.outputText)(reference)
  assert.equal(reference.probe(), expected, name)
  let a,
    b,
    da = '',
    db = ''
  try {
    const r = compile({ rootFileNames: [entry], sourceOverlay: new Map([[entry, src]]), projectFileName: null, target: 'lua' })
    a = r.luaSource
    da = JSON.stringify(r.refusals[0] ?? r.diagnostics.diagnostics[0] ?? '').slice(0, 200)
  } catch (e) {
    da = String(e)
  }
  try {
    const r = t.transpileString(src, {
      strict: true,
      target: ts.ScriptTarget.ES2022,
      lib: ['lib.esnext.d.ts'],
      luaTarget: t.LuaTarget.Lua54,
      luaLibImport: t.LuaLibImportKind.Inline,
      experimentalDecorators: true
    })
    const d = r.diagnostics.find((d) => d.category === ts.DiagnosticCategory.Error)
    if (d) db = ts.flattenDiagnosticMessageText(d.messageText, ' ')
    else b = r.file.lua
  } catch (e) {
    db = String(e)
  }
  runs.push([a, expected], [b, expected])
  rows.push([name, da, db])
}
const results = execFileSync('uv', ['run', '--no-project', '--with', 'lupa==2.9', 'python', '-I', '-c', runner], {
  input: JSON.stringify(runs),
  encoding: 'utf8'
})
  .trim()
  .split('\n')
assert.equal(results.length, 2 * cases.length)
let g = 0,
  u = 0,
  both = 0
for (const [i, [name, da, db]] of rows.entries()) {
  const a = results[i * 2],
    b = results[i * 2 + 1]
  if (a === 'pass') g++
  if (b === 'pass') u++
  if (a === 'pass' && b === 'pass') both++
  console.log(name, '|', a, '|', b, process.env.VERBOSE ? [a === 'no emit' ? da : '', b === 'no emit' ? db : ''].join(' ') : '')
}
console.log(rows.length, 'cases, geatsc', g, 'TSTL', u, 'both', both)

if (g !== rows.length) process.exitCode = 1
