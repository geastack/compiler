import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import test from 'node:test'
import { resolve } from 'node:path'
import { compile } from '../../compiler.js'

function check(expected: string, source: string) {
  const entry = resolve('test/fixtures/desktop-calls.ts')
  const result = compile({
    rootFileNames: [entry],
    projectFileName: null,
    closedScriptScope: true,
    sourceOverlay: new Map([[entry, source]])
  })
  assert.ok(
    result.certificate && result.source,
    JSON.stringify({ refusals: result.refusals.slice(0, 3), diagnostics: result.diagnostics.diagnostics.slice(0, 3) })
  )
  const binary = resolve(process.platform === 'win32' ? 'measurements/desktop-calls.exe' : 'measurements/desktop-calls')
  const built = spawnSync('clang++', ['-std=c++20', '-x', 'c++', '-', '-I', resolve('src/targets/cpp/runtime'), '-o', binary], {
    input: result.source + '\nint main() { __gea_top_level(); return 0; }\n',
    encoding: 'utf8'
  })
  assert.equal(built.status, 0, built.stderr)
  const ran = spawnSync(binary, [], { encoding: 'utf8' })
  assert.equal(ran.status, 0, ran.stderr)
  assert.equal(ran.stdout.replaceAll('\r\n', '\n').trim(), expected)
}

test('a defaulted class parameter retains the base class even with only subclass callers', () => {
  check(
    '1',
    `class Parent { x = 1 }
class Child extends Parent { y = 2 }
function fit(model:Parent,prepare:(n:number)=>void,group=model){prepare(group.x)}
fit(new Parent(),x=>console.log(x),new Child())`
  )
})

test('a dictionary of closed triples spreads into three positional constructor slots', () => {
  check(
    '1.579\nmissing',
    `type Triple=readonly [number,number,number]
const joints:Readonly<Record<string,Triple>>={Head:[0,1.579,.002], Neck:[0,1.4,0]}
class Vector {constructor(public x:number=0,public y:number=0,public z:number=0){}}
export const point = new Vector(...joints.Head)
console.log(point.y)
try {
  const absent = new Vector(...joints.Missing)
  console.log(absent.y)
} catch { console.log('missing') }`
  )
})

test('a union of readonly literal triples and a mutable fallback preserves each position', () => {
  check(
    '0 0.066',
    `const dyes={trousers:[[.040,.054,.080],[.033,.047,.0715]],blouse:[null,[.052,.066,.080]]} as const
class Vector {constructor(public x:number=0,public y:number=0,public z:number=0){}}
export function make(key:string,index:number){
 const dyed=key==='trousers'?dyes.trousers[index]:key==='blouse'?dyes.blouse[index]:null
 return new Vector(...dyed??[0,0,0])
}
console.log(make('blouse',0).x,make('blouse',1).y)`
  )
})

test('fixed union positions retain required numbers in conditional and indexed destructuring', () => {
  check(
    '-0.25\n0.5449999999999999',
    `const a=[-.2,-.05] as const,b=[-.42,-.2] as const
export function light(on:boolean){const [x,y]=on?a:b;return x+y}
console.log(light(true))
const points=[[0,.49],[.06,.485],[.1,.462]] as const
export function value(i:number){const [x,y]=points[i]!;return x+y}
console.log(value(1))`
  )
})

test('a replacement method forwards its class receiver', () => {
  check(
    '5',
    `class Hook { x=2; run(y:number){return this.x+y} }
function wrap(h:Hook){const before=h.run;h.run=function(y){return before.call(this,y)+1}}
const h=new Hook(); wrap(h);console.log(h.run(2))`
  )
})

test('an arrow captures an explicitly typed outer receiver', () => {
  check(
    '5',
    `class Hook { x=2; run(y:number){return this.x+y} prepare(){} }
function wrap(h:Hook){h.prepare=function(this:Hook){this.run=(y)=>this.x+y+1}}
const h=new Hook();wrap(h);h.prepare();console.log(h.run(2))`
  )
})

test('regex destructuring preserves absent captures and failed matches', () => {
  check(
    'a Left\nb undefined\nundefined undefined',
    `function parse(name:string){const [,base,end]=name.match(/^(.+?)(Left|Right)?$/)??[];console.log(base,end)}
parse('aLeft');parse('b');parse('')`
  )
})

test('tuple arms with different native storage read the same positions', () => {
  check(
    '3 9 2',
    `const a=[1,2] as const,b=[4,5] as const;const other:readonly number[]=a
function get(k:boolean){const [x,y]=k?a:b;return x+y}
console.log(get(true),get(false),other.length)`
  )
})

test('a destructured typed-array union preserves both arrays', () => {
  check('0 2\n1 3', `for(const [x,data] of [[0,new Uint8Array(2)],[1,new Float32Array(3)]] as const) console.log(x,data.length)`)
})

test('a readonly optional tuple accepts a shared required default', () => {
  check(
    '1.052\n2\n3\n4',
    `export type LampCast=readonly [side:number,down:number,font:number,lid:number]
export const houseCast:LampCast=[.052,2.5,.82,0]
export type OnPeople=readonly [lamps:number,bounce:number,cloth?:number]
export const housePeople:Required<OnPeople>=[1,1,1]
class V {constructor(public x=0,public y=0,public z=0,public w=0){} set(x:number,y:number,z:number,w?:number){this.x=x}}
export function create(){
 const c=new V(...houseCast),p=new V(...housePeople)
 return {hang(cast:LampCast=houseCast,people:OnPeople=housePeople){
 c.set(...cast)
 p.set(people[0],people[1],people[2]??1)
 return c.x+p.x
 }}
}
console.log(create().hang())
const others:readonly [number,number,number]=[2,3,4];others.forEach(x=>console.log(x))`
  )
})

test('destructuring distinguishes null from an exhausted array', () => {
  check(
    '2 true true',
    `class Cap {x=2}
function read(list:(Cap|null)[]){const [x,y,z]=list;console.log(x?.x,y===null,z===undefined)}
read([new Cap(),null])`
  )
})

test('required positions keep their values in a tuple with an optional tail', () => {
  check(
    '6\n9',
    `type T=readonly [number,number,number?]
function f(t:T){const [a,b,c=1]=t;console.log(a+b+c)}
f([2,3]);f([2,3,4])`
  )
})

test('coalesced record arrays keep aliasing and producer-only fields at a readonly consumer', () => {
  check(
    '0\n8 1\n-1',
    `interface Foot {width:number,length:number,centre:number,heel?:number,tip?:number,rise?:number}
function use(p?:readonly Foot[]){return p?.[0]?.heel??-1}
interface Full{width:number,length:number,centre:number,heel:number,tip:number,rise:number,print:{sole:number[],heel:number[]}}
interface Worn{fits:Full[]}
function fit(a:number){if(a===0)return;return [a].map(x=>({width:x,length:x,centre:x}))}
function choose(worn:Worn|undefined,a:number){const boots=worn?.fits??fit(a);console.log(use(boots));if(worn){worn.fits[0].heel=8;console.log(use(boots),worn.fits[0].print.sole.length)}}
choose({fits:[{width:3,length:2,centre:1,heel:0,tip:1,rise:1,print:{sole:[4],heel:[]}}]},1);choose(undefined,1)`
  )
})
