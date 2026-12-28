import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import test from 'node:test'
import { compile } from '../dist/compiler.js'

const entry = resolve(import.meta.dirname, 'lua-collections.ts')
function check(source, assertions) {
  const result = compile({ target: 'lua', projectFileName: null, rootFileNames: [entry], sourceOverlay: new Map([[entry, source]]) })
  assert.ok(
    result.luaSource,
    JSON.stringify([result.refusals.filter((x) => x.stage !== 'census').slice(0, 5), result.diagnostics.diagnostics.slice(0, 1)])
  )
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
    { input: 'local m=(function()\n' + result.luaSource + '\nend)().create()\n' + assertions }
  )
}

test('Map.groupBy preserves group order, callback indices, identity keys and live source length', () => {
  check(
    `/// <reference lib="es2024.collection" />
class Groups {
  count(){return Map.groupBy([1,2],n=>n%2).get(1)?.length}
  run(){return Map.groupBy([7,3,4,8],(v,i)=>i%2)}
  identities(){const key={id:1};return Map.groupBy([5,6],()=>key).get(key)?.length}
  live(){
    const source=[1,2]
    return Map.groupBy(source,(v,i)=>{if(i===0)source.push(3);return v%2})
  }
} new Groups()`,
    `assert(m:count()==1 and m:identities()==2)
local groups=m:run()
assert(groups.size==2 and groups:keys():next().value==0)
assert(groups:get(0)[0]==7 and groups:get(0)[1]==4 and groups:get(1)[1]==8)
assert(m:live():get(1)[1]==3)`
  )
})

test('Lua Map and Set use SameValueZero, distinct missing values, live insertion order, and mutable aliases', () => {
  check(
    `class Registry {
  map=new Map<number, boolean>()
  set=new Set<number>()
  add(k:number,v:boolean){this.set.add(k); return this.map.set(k,v).size}
  read(k:number){return this.map.get(k)}
  has(k:number){return this.map.has(k)&&this.set.has(k)}
  remove(k:number){return this.map.delete(k)&&this.set.delete(k)}
  visit(){
    let result=0
    this.map.forEach((v,k)=>{
      if(k===1){ this.map.delete(2);this.map.set(4,true) }
      if(v) result=result*10+k
    })
    return result
  }
  order(){
    let result=0
    this.set.forEach(v=>{result=result*10+v})
    return result
  }
  clear(){this.set.clear();this.map.clear();return this.set.size+this.map.size}
 } new Registry()`,
    `
local nan=0/0
assert(m:read(1)==nil and not m:has(1))
assert(m:add(nan,false)==1 and m:read(nan)==false and m:has(nan))
assert(m:add(0/0,true)==1 and m:read(nan)==true)
assert(m:add(-0.0,true)==2 and m:add(0,false)==2)
assert(m:remove(0) and not m:remove(0) and m:remove(nan))
assert(m:add(1,true)==1 and m:add(2,true)==2 and m:add(3,true)==3)
assert(m:visit()==134 and m:order()==123)
assert(m:remove(1) and m:add(1,true)==3 and m:order()==231)
assert(m:clear()==0 and not m:has(3))
`
  )
})

test('Lua WeakMap and WeakSet retain object identity with weak keys', () => {
  check(
    `class Cache {
  cache = new WeakMap<{id:number},boolean>()
  members = new WeakSet<{id:number}>()
  put(k:{id:number}) {this.cache.set(k,false);this.members.add(k)}
  read(k:{id:number}){return this.cache.get(k)}
  contains(k:{id:number}){return this.cache.has(k)&&this.members.has(k)}
  drop(k:{id:number}){return this.cache.delete(k)&&this.members.delete(k)}
 } new Cache()`,
    `
local one,two={id=1},{id=1}
m:put(one)
assert(m:contains(one) and m:read(one)==false and not m:contains(two))
assert(m:drop(one) and not m:drop(one))
m:put(two)
assert(m:contains(two))
two=nil
collectgarbage("collect")
collectgarbage("collect")
assert(next(m.cache.index)==nil and next(m.members.index)==nil)
`
  )
})

test('Lua Map and Set constructors, entry tuples and for-of loops preserve order', () => {
  check(
    `class Values{
   map = new Map<string,number>([['a',1],['b',2],['a',3]])
   set = new Set([3,5,3])
   clone(){return new Map(this.map)}
   copy(){return new Set(this.set)}
   fromKeys(){return new Set(this.map.keys())}
   text(){return new Set('a😀a')}
   sum(){ let n=0; for(const x of this.set) n=n+x; return n }
   values(){let n=0;for(const x of this.map.values())n=n*10+x;return n}
   keys(){let text='';for(const k of this.map.keys())text=text+k;return text}
   entries(){let n=0;for(const [k,v] of this.map)if(k==='a')n=v;return n}
 } new Values()`,
    `
assert(m:sum()==8 and m:values()==32 and m:keys()=="ab" and m:entries()==3)
local clone=m:clone()
local copy=m:copy()
assert(clone:get("a")==3 and copy:has(3) and copy.size==2)
clone:set("a",10)
copy:clear()
assert(m:entries()==3 and m:sum()==8)
assert(m:fromKeys():has("a") and m:text().size==2)
local iter=clone:entries()
local step=iter:next()
assert(not step.done and step.value[0]=="a" and step.value[1]==10)
clone:clear()
clone:set("c",7)
assert(iter:next().value[0]=="c")
assert(iter:next().done)
clone:set("d",9)
assert(iter:next().done)
`
  )
})

test('Lua Set algebra preserves insertion order and leaves both operands unchanged', () => {
  check(
    `/// <reference lib="esnext.collection" />
 class Sets{
  left=new Set([1,2,3])
  right=new Set([3,2,4,5])
  union(){return this.left.union(this.right)}
  intersection(){return this.left.intersection(this.right)}
  difference(){return this.left.difference(this.right)}
  symmetric(){return this.left.symmetricDifference(this.right)}
  relations(){return !this.left.isDisjointFrom(this.right) && this.left.isSubsetOf(this.union()) && this.right.isSupersetOf(this.intersection())}
  size(){return this.left.size+this.right.size}
 } new Sets()`,
    `
local function order(c)
  local v=0
  c:forEach(function(n) v=v*10+n end)
  return v
end
assert(order(m:union())==12345 and order(m:intersection())==23)
assert(order(m:difference())==1 and order(m:symmetric())==145)
assert(m:relations() and m:size()==7)
`
  )
})

test('Collection instanceof checks the concrete runtime family', () => {
  check(
    `class Probe {
   number(){const n=3 as any;return n instanceof Set}
   yes(){const s=new Set<number>();return s instanceof Set}
   no(){const s=new Set<number>();return s instanceof Map}
 } new Probe()`,
    'assert(m:number()==false and m:yes()==true and m:no()==false)'
  )
})

test('Set cursors yield pairs and retain ordering across mutation and empty unions', () => {
  check(
    `/// <reference lib="esnext" />
 class Sets{
   pairs(){let sum=0; for(const [k,v] of new Set([1,2,3]).entries())sum+=k+v;return sum}
   live(){const s=new Set([1,2,3]);const it=s.values();it.next();s.delete(2);s.add(4);return [...it]}
   union(){return [...new Set([1,2]).union(new Set([]))]}
 }new Sets()`,
    `assert(m:pairs()==12)
 local live=m:live()
 assert(live.length==2 and live[0]==3 and live[1]==4)
 local u=m:union()
 assert(u.length==2 and u[0]==1 and u[1]==2)`
  )
})

test('Weak collection symbols retain identity and registered symbols cannot be inserted', () => {
  check(
    `/// <reference lib="esnext" />
 class WeakKeys {
   run(){
     const set=new WeakSet<symbol>()
     const key=Symbol("x")
     set.add(key)
     return set.has(key) && !set.has(Symbol("x"))
   }
   invalid(){const map=new WeakMap<symbol,number>();map.set(Symbol.for("x"),1)}
 }new WeakKeys()`,
    `assert(m:run())
 local ok,reason=pcall(m.invalid,m)
 assert(not ok and reason:find("invalid weak key"))`
  )
})

test('Heterogeneous object keys preserve callback identity without wrapping the function', () => {
  check(
    `class Keys {
 run(){
   let a={}
   let f=()=>{}
   const weak=new WeakMap([[a,1],[f,2]])
   return weak.has(a)&&weak.has(f)&&weak.delete(f)&&!weak.has(f)&&weak.has(a)
 }
 }new Keys()`,
    'assert(m:run())'
  )
})

test('A weak collection viewed through any exposes only its real public methods', () => {
  check(
    `class Keys {
 absent(){return (new WeakSet() as any).size}
 missing(){(new WeakMap() as any).clear()}
 } new Keys()`,
    'assert(m:absent()==nil and not pcall(m.missing,m))'
  )
})
