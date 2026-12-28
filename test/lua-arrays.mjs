import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import test from 'node:test'
import { compile } from '../dist/compiler.js'

const entry = resolve(import.meta.dirname, 'lua-arrays.ts')
const emit = (source, options = {}) =>
  compile({
    target: 'lua',
    projectFileName: null,
    rootFileNames: [entry],
    sourceOverlay: new Map([[entry, source]]),
    ...options
  })

test('Lua arrays preserve zero-based indexing, aliasing, independent lengths and spread copies', () => {
  const result = emit(`class Sequence {
    items: number[] = [10, 20]
    add(n: number) { return this.items.push(n, 40) }
    remove() { return this.items.pop() }
    size() { return this.items.length }
    first() { return this.items[0] }
    read(i: number) { return this.items[i] }
    replace(i: number, n: number) { const alias = this.items; alias[i] = n }
    relative(i: number) { return this.items.at(i) }
    contains(n: number) { return this.items.includes(n) }
    find(n: number) { return this.items.indexOf(n) }
    scaled() { return this.items.map((n, i) => n * 2 + i) }
    large() { return this.items.filter(n => n > 15) }
    valid() { return this.items.every(n => n > 0) && this.items.some(n => n > 10) }
    visit() { const target = [0,0]; this.items.forEach((v,i) => { target[i] = v }); return target }
    copy() { return [5, ...this.items, 50] }
    same() { const clone = [...this.items]; return this.items !== clone }
    rows(i: number) { const rows = [{n: 1}, {n: 2}]; return rows[i].n }
    matrix(i: number) { const values = [[1, 2], [3, 4]]; return values[i][1] }
    empty() { const values: number[] = []; return values.push(6) }
    flags() { const flags = [true, false]; return flags.pop() }
    names() { const names = ['Gea']; names.push('Lua'); return names[1] }
  }
  new Sequence()`)
  assert.ok(result.luaSource, JSON.stringify(result.refusals))
  assert.equal(result.dynamicFallback.valueCount, 0)
  const checks = `
local instance = module.create()
assert(instance:size() == 2 and instance:first() == 10)
assert(instance:same() and instance:rows(1) == 2 and instance:matrix(1) == 4)
assert(instance:scaled()[1] == 41 and instance:large()[0] == 20 and instance:valid())
assert(instance:visit()[1] == 20)
assert(instance:empty() == 1)
assert(instance:flags() == false and instance:names() == 'Lua')
assert(instance:add(30) == 4 and instance:relative(-1) == 40)
assert(instance:relative(-2.2) == 30 and instance:relative(-5) == nil)
assert(instance:find(20) == 1 and not instance:contains(999))
local copy = instance:copy()
instance:replace(0, 7)
assert(instance:first() == 7 and module.create():first() == 10)
assert(copy.length == 6 and copy[0] == 5 and copy[1] == 10 and copy[5] == 50)
instance:replace(-1, 21)
assert(instance:read(-1) == 21 and instance:size() == 4)
instance:replace(5, 0/0)
assert(instance:read(4) == nil and instance:size() == 6)
assert(instance:contains(0/0) and instance:find(0/0) == -1)
local nan = instance:remove()
assert(nan ~= nan and instance:remove() == nil)
assert(instance:remove() == 40 and instance:remove() == 30)
assert(instance:remove() == 20 and instance:remove() == 7)
assert(instance:size() == 0 and instance:remove() == nil)
`
  run(result, checks)
})

function run(result, checks) {
  assert.ok(result.luaSource, JSON.stringify(result.refusals))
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

test('Lua typed array methods preserve JS order, sparse slots and explicit seeds', () => {
  const result = emit(`class Sequence {
    items: number[] = [10, 2, 3, 2]
    sum() { return this.items.reduce((v,n) => v+n, 0) }
    difference() { return this.items.reduceRight((v,n) => v-n) }
    empty() { const e: number[] = []; return e.reduce((x,y) => x+y) }
    minimum(n:number) { return this.items.find(x=>x>n) }
    position(n:number) { return this.items.findIndex(x=>x>n) }
    last(n:number) { return this.items.lastIndexOf(n, -2) }
    section(start:number,end:number) { return this.items.slice(start,end) }
    add() { return this.items.unshift(8,9) }
    remove() { return this.items.shift() }
    reverse() { return this.items.reverse() }
    replace() { return this.items.splice(-3,1,7,8,9) }
    cut() { return this.items.splice(-2) }
    fill() { return this.items.fill(4,-3,-1) }
    text() { return this.items.join('|') }
    str() { return this.items.toString() }
    order() { return this.items.sort() }
    sorted() { return this.items.sort((a,b)=>a-b) }
    appended() { return this.items.concat([4,5],[6]) }
    flat() { return [[1,2],[],[3]].flat() }
    pairs() { return this.items.flatMap(x=>[x,x+1]) }
    stable() { return [23,11,14,20].sort((a,b)=>a%2-b%2) }
    unicode() { return ['\uE000','😀','a'].sort().join(',') }
  }
  new Sequence()`)
  run(
    result,
    `
local a = module.create()
assert(a:sum() == 17 and a:difference() == -13)
assert(not pcall(a.empty,a))
assert(a:minimum(2) == 10 and a:minimum(12) == nil)
assert(a:position(2) == 0 and a:position(12) == -1)
assert(a:last(2) == 1 and a:last(8) == -1)
local section=a:section(-3,-1)
assert(section.length == 2 and section[0]==2 and section[1]==3)
assert(a:section(4,1).length == 0)
assert(a:str()=='10,2,3,2' and a:text()=='10|2|3|2')
assert(a:order()==a.items and a:text()=='10|2|2|3')
assert(a:sorted()==a.items and a:text()=='2|2|3|10')
local stable=a:stable()
assert(stable[0]==14 and stable[1]==20 and stable[2]==23 and stable[3]==11)
assert(a:unicode()=='a,😀,\uE000')
assert(a:reverse()==a.items and a:text()=='10|3|2|2')
assert(a:add()==6 and a:remove()==8 and a:text()=='9|10|3|2|2')
local removed=a:replace()
assert(removed.length==1 and removed[0]==3 and a:text()=='9|10|7|8|9|2|2')
assert(a:cut().length==2 and a:text()=='9|10|7|8|9')
assert(a:fill()==a.items and a:text()=='9|10|4|4|9')
local more=a:appended()
assert(more.length==8 and more[5]==4 and more[7]==6 and a.items.length==5)
local flat=a:flat()
assert(flat.length==3 and flat[0]==1 and flat[2]==3)
local pairs=a:pairs()
assert(pairs.length==10 and pairs[0]==9 and pairs[1]==10 and pairs[9]==10)
`
  )
})

test('Lua concat accepts mixed item and array inputs without boxing values', () => {
  const result = emit(`class Sequence {
    items: number[] = [1,2,3,4,5]
    mixed() { return this.items.concat(1, [2,3], 4) }
    varied() { const a: (number|string)[] = [1,"yes"]; a[0]="no"; return a.join("/") }
  }
  new Sequence()`)
  run(
    result,
    `
local a = module.create()
local mixed = a:mixed()
assert(mixed.length==9 and mixed[5]==1 and mixed[6]==2 and mixed[7]==3 and mixed[8]==4)
assert(a:varied()=='no/yes')
`
  )
})

test('Lua Array static methods and iterators use tagged array values and code points', () => {
  const result = emit(`class Factory {
    items: number[] = [10,20]
    of() { return Array.of(8) }
    from() { return Array.from(this.items,(v,i)=>v+i) }
    points() { return Array.from("a😀") }
    keys() { return Array.from(this.items.keys()) }
    values() { return Array.from(this.items.values()) }
    entries() { return Array.from(this.items.entries()) }
    tagged() { return Array.isArray(this.items) && !Array.isArray({length: 1}) }
    filled(n:number) { return new Array<number>(n).fill(5) }
    sparse() { const a = Array<number>(4); a[2] = 3; return a.join(':') }
    ctor() { return new Array(1,2,3) }
    single() { return new Array("one") }
  }
  new Factory()`)
  run(
    result,
    `
local a=module.create()
assert(a:of().length==1 and a:of()[0]==8)
assert(a:from()[1]==21 and a:from()~=a.items)
assert(a:points().length==2 and a:points()[1]=='😀')
assert(a:keys()[0]==0 and a:keys()[1]==1 and a:values()[1]==20)
local pairs = a:entries()
assert(pairs[1][0]==1 and pairs[1][1]==20)
assert(a:tagged())
assert(a:filled(4)[3]==5 and a:filled(0).length==0 and not pcall(a.filled,a,-1))
assert(a:sparse()=='::3:')
assert(a:ctor().length==3 and a:ctor()[2]==3 and a:single()[0]=='one')
`
  )
})

test('Lua refuses array protocols without an implementation', () => {
  const result = emit('class Order { values: number[] = [2,1]; text() { return this.values.toLocaleString() } } new Order()')
  assert.equal(result.luaSource, undefined)
  assert.ok(result.refusals.length)
})

test('ES2023 array copy methods leave the input intact, copyWithin handles overlapping spans', () => {
  const result = emit(`/// <reference lib="es2023" />
class Copies {
 xs:number[]=[9,2,11,4]
 reversed(){return this.xs.toReversed()}
 sorted(){return this.xs.toSorted((a,b)=>a-b)}
 strings(){return this.xs.toSorted()}
 changed(i:number){return this.xs.with(i,5)}
 spliced(){return this.xs.toSpliced(1,2,6,7,8)}

 tail(){return this.xs.toSpliced(2)}
 copy(){return this.xs.copyWithin(1,0,3)}
}
new Copies()`)
  run(
    result,
    `
local a = module.create()
local reverse,sorted,lexical=a:reversed(),a:sorted(),a:strings()
assert(reverse[0]==4 and reverse[3]==9 and reverse~=a.xs)
assert(sorted[0]==2 and sorted[3]==11 and lexical[0]==11 and lexical[3]==9)
local changed=a:changed(-1)
assert(changed[3]==5 and not pcall(a.changed,a,-5) and not pcall(a.changed,a,4))
local spliced=a:spliced()
assert(spliced.length==5 and spliced[0]==9 and spliced[1]==6 and spliced[3]==8 and spliced[4]==4)
assert(a:tail().length==2 and a:tail()[1]==2)
assert(a.xs.length==4 and a.xs[0]==9 and a.xs[1]==2 and a.xs[2]==11 and a.xs[3]==4)
local copy=a:copy()
assert(copy==a.xs and copy[0]==9 and copy[1]==9 and copy[2]==2 and copy[3]==11)
`
  )
})

test('Array.from reads generators, collection iterators and default Map entries', () => {
  const result = emit(`class More {
    *source(){yield 2;yield 3}
    copy(){return Array.from(this.source())}
    keys(){const map = new Map<number,string>(); map.set(3,'hi'); map.set(4,'ok'); return Array.from(map.keys())}
    map(){const map = new Map<number,string>(); map.set(3,'hi'); map.set(4,'ok'); return Array.from(map)}
    total(){let total=0;for (const x of [1,2,3]) total+=x;return total}
  }
  new More()`)
  run(
    result,
    `
local a = module.create()
local copy,keys,pairs = a:copy(),a:keys(),a:map()
assert(copy.length==2 and copy[0]==2 and copy[1]==3)
assert(keys.length==2 and keys[0]==3 and keys[1]==4)
assert(pairs.length==2 and pairs[0][0]==3 and pairs[1][1]=='ok')
assert(a:total()==6)
`
  )
})

test('Writing array length truncates only indexed properties and rejects invalid sizes before mutation', () => {
  const result = emit(`class Size {
    items:number[]=[2,4,6]
    resize(n:number){this.items.length=n;return this.items.length}
    write(i:number,v:number){ this.items[i]=v }
    read(i:number){return this.items[i]}
  } new Size()`)
  run(
    result,
    `
local a = module.create()
a:write(-1,4)
a:write(1.5,8)
a:write(4294967295,12)
assert(a:resize(1)==1 and a:read(1)==nil and a:read(0)==2)
assert(a:resize(4294967295)==4294967295 and a:read(2)==nil)
a:write(4294967294,10)
assert(a:resize(0)==0 and a:read(4294967294)==nil)
assert(a:read(-1)==4 and a:read(1.5)==8 and a:read(4294967295)==12)
a:write(2,7)
for _,n in ipairs({-1,2.5,4294967296,0/0,math.huge}) do
  assert(not pcall(a.resize,a,n) and a.items.length==3 and a:read(2)==7)
end
`
  )
})

test('array rest bindings copy the selected suffix into an independent array', () => {
  run(
    emit(`class Sequence {
      read() { const [a,...r]=[1,2,3];return r[0] }
      skip() { const source=[1,2,3,4];const [,,...tail]=source;source[2]=9;return tail }
      empty() { const [,,...tail]=[1,2];return tail.length }
    }
    new Sequence()`),
    `local a=module.create()
    local tail=a:skip()
    assert(a:read()==2 and a:empty()==0)
    assert(tail.length==2 and tail[0]==3 and tail[1]==4)`
  )
})

test('tagged templates cache both arrays per site and preserve raw and cooked segments', () => {
  run(
    emit(`function tag(s:TemplateStringsArray){return s}
      function first(s:TemplateStringsArray){return s[0]}
      function parts(s:TemplateStringsArray,n:number){return s[0]+s.raw[0]+n+s[1]}
      class Sequence {
        read(){return first\`abc\`}
        a(){return tag\`hello\`}
        b(){return tag\`hello\`}
        invalid(){return tag\`abc\\xg\`}
        text(n:number){return parts\`a\\n\${n}b\`}
      }
      new Sequence()`),
    `local a=module.create()
    local t=a:a()
    assert(a:read()=="abc" and t==a:a() and t.raw==a:a().raw and t~=a:b())
    assert(t[0]=="hello" and t.length==1 and t.raw.length==1)
    local invalid=a:invalid()
    assert(invalid.length==1 and invalid[0]==nil and invalid.raw[0]=="abc\\\\xg")
    assert(a:text(5)=="a\\na\\\\n5b")`
  )
})

test('indexed functions receive ordinary arguments and unpack rest parameters', () => {
  run(
    emit(`class Sequence {
      read() { const a=[()=>4,()=>5];return a[1]() }
      invoke(i:number,n:number) {
        const a:((x:number)=>number)[]=[]
        a.push(x=>x+1,x=>x*2)
        return a[i](n)
      }
      capture(n:number) { const a=[(x:number)=>n+x];const f=a[0];return f(3) }
      rest() { const a=[(...xs:number[])=>xs[1]];return a[0](1,2) }
      loop() { const a:(()=>number)[]=[];for(let i=0;i<3;i++)a.push(()=>i);return a[1]() }
    }
    new Sequence()`),
    `local a=module.create()
    assert(a:read()==5 and a:invoke(0,4)==5 and a:invoke(1,4)==8)
    assert(a:capture(4)==7 and a:rest()==2 and a:loop()==1)`
  )
})

test('omitted and deleted elements leave holes without shortening the array', () => {
  run(
    emit(`export function holes() {
      const values = [1,,3]
      return {first:values[0], missing:values[1], last:values[2], size: values.length}
    }
    export function remove(i: number) {
      const values = [1,2,3]
      const success = delete values[i]
      return {success,values}
    }`),
    `local sparse=module.holes()
    assert(sparse.first==1 and sparse.missing==nil and sparse.last==3 and sparse.size==3)
    local result=module.remove(1)
    assert(result.success and result.values.length==3 and result.values[0]==1 and result.values[1]==nil and result.values[2]==3)
    assert(module.remove(9).success)`
  )
})

test('splice distinguishes omitted count from explicit null and undefined', () => {
  run(
    emit(`export function insert() {
      const values = [1,2,3]
      values.splice(1,null as any,9)
      values.splice(2,undefined as any,8)
      const removed = values.splice(3)
      return { values, removed }
    }`),
    `local result=module.insert()
    assert(result.values.length==3 and result.values[0]==1 and result.values[1]==9 and result.values[2]==8)
    assert(result.removed.length==2 and result.removed[0]==2 and result.removed[1]==3)`
  )
})

test('spread drains typed iterators, sets and Unicode code points in order', () => {
  run(
    emit(`export function entries(){ return [...["a","b"].entries()] }
    export function points(){ return ["start",..."a😀","end"] }
    export function unique(){ return [...new Set([2,1,2])] }`),
    `local entries=module.entries()
    assert(entries.length==2 and entries[0][0]==0 and entries[0][1]=='a' and entries[1][0]==1 and entries[1][1]=='b')
    local points=module.points()
    assert(points.length==4 and points[0]=='start' and points[1]=='a' and points[2]=='😀' and points[3]=='end')
    local unique=module.unique()
    assert(unique.length==2 and unique[0]==2 and unique[1]==1)`
  )
})

test('string spreads preserve Unicode code points in mixed arrays and rest arguments', () => {
  run(
    emit(`export function mixed() {
      let i=0
      return [i,..."a😀",i++]
    }
    export function rest() {
      function args(...values:unknown[]) { return values }
      let i=1
      return args(i++,..."a😀",..."z",i)
    }`),
    `local a,b=module.mixed(),module.rest()
     assert(a.length==4 and a[0]==0 and a[1]=="a" and a[2]=="😀" and a[3]==0)
     assert(b.length==5 and b[0]==1 and b[1]=="a" and b[2]=="😀" and b[3]=="z" and b[4]==2)`
  )
})

test('declared any arrays retain identity and concatenate mixed values', () => {
  run(
    emit(`export function join(){
      const original = [1,2]
      const alias: any[] = original
      alias[0] = 7
      return { first:original[0], values:alias.concat("x",[3,4],{n:5}) }
    }`),
    `local result=module.join()
    local a=result.values
    assert(result.first==7 and a.length==6 and a[0]==7 and a[1]==2 and a[2]=='x' and a[3]==3 and a[4]==4 and a[5].n==5)`
  )
})

test('length validation still runs on a discarded array literal', () => {
  run(
    emit(`export function resize(n:number){[1,2,3].length=n}
      export function invalid(){[1,2,3].length=-1}`),
    `assert(pcall(module.resize,7))
    for _,n in ipairs({-7,0.1,0/0,math.huge,-math.huge}) do assert(not pcall(module.resize,n)) end
    local ok,message=pcall(module.invalid)
    assert(not ok and message=="invalid array length: -1")`
  )
})

test('positional tuple records expose length and support mixed array and tuple reads', () => {
  run(
    emit(`export function tuple(){ const values:[number,number,number]=[3,5,1]; return values.length }
      export function union(){ const values:number[]|[number,number,number]=[3,5,1]; return values[1] }`),
    `assert(module.tuple()==3 and module.union()==5)`
  )
})

test('discarded spreads still consume shared iterators and resume generators', () => {
  run(
    emit(`export function remaining(){
      const iterator=[1,2].values()
      ;[...iterator]
      return Array.from(iterator).length
    }
    export function calls(){
      let count=0
      function* source(){ count++; yield 2; count++ }
      const iterator=source()
      ;[...iterator]
      return count
    }`),
    `assert(module.remaining()==0 and module.calls()==2)`
  )
})

test('named fields added to arrays keep their runtime type checks', () => {
  run(
    emit(`export function read() {
      const values = Object.assign([3,5,1], { foo: "bar", visible: false })
      return { foo:values.foo, visible:values.visible, n:values.length, first:values[0] }
    }
    export function checked() {
      const values = Object.assign([3], { foo: "bar" })
      Object.assign(values, { foo: 42 })
      return values.foo
    }`),
    `local result=module.read()
    assert(result.foo=='bar' and result.visible==false and result.n==3 and result.first==3)
    local ok,message=pcall(module.checked)
    assert(not ok and message:match("Expected string"))`
  )
})

test('Array.from reads array-like record lengths and numeric keys', () => {
  run(
    emit(`export function indices(){return Array.from({length:3},(_,i)=>i+1)}
      export function values(){return Array.from({length:2,0:10,1:20},(x:number,i:number)=>x+i)}
      export function copy(){return Array.from({1:false,0:true,length:2} as any)}
      export function packed(){const original = [1,2]; const xs = Array.of(...original,3); xs[0]=4; return [Array.of().length, original[0], ...xs]}`),
    `local indices,values=module.indices(),module.values()
    assert(indices.length==3 and indices[0]==1 and indices[1]==2 and indices[2]==3)
    assert(values.length==2 and values[0]==10 and values[1]==21)
    local copy,packed=module.copy(),module.packed()
    assert(copy.length==2 and copy[0]==true and copy[1]==false)
    assert(packed.length==5 and packed[0]==0 and packed[1]==1 and packed[2]==4 and packed[4]==3)`
  )
})

test('nullable arrays preserve null in sets and distinguish undefined slots from holes', () => {
  run(
    emit(`export function absent(){return new Set<string|null>(["a","c"]).has(null)}
    export function present(){return new Set<string|null>(["a",null]).has(null)}
    export function joined(){return [1,null,undefined].join(":")}
    export function sparse(){
      const values = [1,,undefined,3]
      return { keys:Object.keys(values), first:values.indexOf(undefined), mapped:values.map((_,i)=>i), spread:[...values].indexOf(undefined) }
    }
    export function mutate(){
      const values = [1,,undefined,3]
      values[1] = undefined
      delete values[2]
      values.reverse()
      const first=values.indexOf(undefined)
      values.length=1
      values.length=4
      return {first,remaining:values.indexOf(undefined)}
    }`),
    `assert(not module.absent() and module.present() and module.joined()=="1::")
    local r=module.sparse()
    assert(r.keys.length==3 and r.keys[0]=="0" and r.keys[1]=="2" and r.keys[2]=="3")
    assert(r.first==2 and r.spread==1 and r.mapped[1]==nil and r.mapped[2]==2)
    local changed=module.mutate()
    assert(changed.first==2 and changed.remaining==-1)`
  )
})

test('array mutators, sorting, copying and iteration preserve undefined positions', () => {
  run(
    emit(`/// <reference lib="es2023" />
    export function copies(){
      const a=[3,,undefined,1]
      return {
        filtered:a.filter(()=>true).length, copied:a.slice().indexOf(undefined),
        sorted:a.toSorted().lastIndexOf(undefined), reversed:a.toReversed().lastIndexOf(undefined),
        edited:a.toSpliced(0,1).indexOf(undefined), replaced:a.with(0,undefined).indexOf(undefined),
        counted:a.reduce<number>(count=>count+1,0), right:a.reduceRight<number>(count=>count+1,0)
      }
    }
    export function moves(){
      const a=[3,,undefined,1]
      const removed=a.splice(1,2,undefined)
      a.unshift(undefined)
      a.shift()
      const middle=a.indexOf(undefined)
      a.copyWithin(0,1,2)
      const first=a.indexOf(undefined)
      a.sort()
      const last=a.lastIndexOf(undefined)
      a.pop()
      a.push(2)
      return {middle,first,last,after:a.lastIndexOf(undefined),removed:removed.indexOf(undefined)}
    }`),
    `local a=module.copies()
    assert(a.filtered==3 and a.copied==2 and a.sorted==3 and a.reversed==2)
    assert(a.edited==0 and a.replaced==0 and a.counted==3 and a.right==3)
    local b=module.moves()
    assert(b.middle==1 and b.first==0 and b.last==2 and b.after==1 and b.removed==1)`
  )
})

test('dynamic array destructuring shares one cursor across skips, defaults, and rest', () => {
  run(
    emit(`export function values(){
      const input:any=[false,1,2,3,4]
      const [x=true,,y,...rest]=input
      return {x,y,rest}
    }
    export function text(){
      const input:any='😀ok'
      const [first,...rest]=input
      return {first,rest}
    }
    export function invalid(){const input:any={length:1};const [x]=input;return x}
    export function receiver(){
      function test(this:any){const [x,y]=this; return {x,y}}
      return test.call(["a","b"])
    }`),
    `local a=module.values()
    assert(a.x==false and a.y==2 and a.rest.length==2 and a.rest[0]==3 and a.rest[1]==4)
    local text=module.text()
    assert(text.first=="😀" and text.rest.length==2 and text.rest[0]=="o" and text.rest[1]=="k")
    assert(not pcall(module.invalid))
    local receiver=module.receiver()
    assert(receiver.x=="a" and receiver.y=="b")`
  )
})

test('dynamic object rest excludes renamed properties before reading accessors', () => {
  run(
    emit(`export function copy(){
      let calls=0
      const input:any={get x(){calls++;return 7}, y:false, z:"test"}
      const {x:value,...other}=input
      return {value,other,calls}
    }`),
    `local a=module.copy()
    assert(a.value==7 and a.calls==1 and a.other.x==nil and a.other.y==false and a.other.z=="test")`
  )
})

test('object assignment reuses the source value for nested writes and rest', () => {
  run(
    emit(`export function nested(){
      let x="",y="",z=false
      const input={row:["a","b"],flags:{enabled:true}}
      const result=({row:[x,y],flags:{enabled:z}}=input)
      return {x,y,z,result,input}
    }
    export function rest(){
      let x,other
      const input:any={x:1,y:2}
      const original=({x,...other}=input)
      return {x,other,original}
    }`),
    `local a=module.nested()
    assert(a.x=="a" and a.y=="b" and a.z==true and a.result==a.input)
    local b=module.rest()
    assert(b.x==1 and b.other.x==nil and b.other.y==2 and b.original.x==1 and b.original~=b.other)`
  )
})

test('assignment defaults are lazy and preserve false', () => {
  run(
    emit(`export function read(input:{x?:boolean}){
      let x=false
      let calls=0
      function fallback(){calls++;return true}
      const result=({x=fallback()}=input)
      return {x,calls,result}
    }
    export function absent(){ const [value=true]=[];return value }
    export function target(){const obj={prop:false}; ({x:obj.prop=true}={}); return obj.prop}`),
    `local input={x=false}
    local a=module.read(input)
    assert(a.calls==0 and a.x==false and a.result==input)
    local b=module.read({})
    assert(b.calls==1 and b.x==true)
    assert(module.absent() and module.target())`
  )
})

test('dynamic array assignment checks defaults before narrowing, collects a fresh rest', () => {
  run(
    emit(`export function read(input:any){
      let x,y,rest
      ;[x=true,[y],...rest]=input
      return {x,y,rest}
    }
    export function check(){ return read([false,["ok"],"tail"]) }
    export function checkNull(){ return read([null,["ok"]]).x===null }`),
    `local result=module.check()
    assert(result.x==false and result.y=="ok" and result.rest.length==1 and result.rest[0]=="tail")
    assert(module.checkNull())`
  )
})

test('object targets inside arrays are checked before reading the property', () => {
  run(
    emit(`export function nested(){
      const obj={prop:false}
      ;[{x:obj.prop}]=[{x:true}]
      return obj.prop
    }
    export function deeper(input:any) {
      let y
      ;({x:[{y}]}=input)
      return y
    }
    export function check(){ return deeper({x:[{y:'found'}]}) }
    export function missing(){return deeper({x:[]})}`),
    `assert(module.nested() and module.check()=="found" and not pcall(module.missing))`
  )
})

test('computed string assignment keys are evaluated once', () => {
  run(
    emit(`export function read(input:any) {
       let y, calls=0
       function key(){calls++;return "3"}
       ;({x:{[key()]:y}}=input)
       return {calls,y}
     }`),
    `local result=module.read({x={["3"]=false}})
     assert(result.calls==1 and result.y==false)`
  )
})

test('destructuring a tuple still evaluates unbound void elements', () => {
  run(
    emit(`export function read() {
      let called=false
      const set=()=>{called=true}
      const [head]=["first",set()]
      return {head,called}
    }`),
    `local result=module.read()
     assert(result.head=="first" and result.called)`
  )
})

test('nested literal layouts reflect the supplied elements through a destructuring pattern', () => {
  run(
    emit(`export function read() {
      const {y:[z=true]}={y:[false]}
      const {x:[{value}]}={x:[{value:"present"}]}
      return {z,value}
    }`),
    `local result=module.read()
     assert(result.z==false and result.value=="present")`
  )
})

test('a nested empty property array evaluates the fallback', () => {
  run(emit('export const {y:[z=true]}={y:[]}'), 'assert(module.z==true)')
})

test('destructured exports default an omitted property on a closed record', () => {
  run(emit('export const {x,y=true}={x:false}'), 'assert(module.x==false and module.y==true)')
})

test('a narrow rest assignment target cannot discard enumerable properties', () => {
  const result = emit(`export function copy(){
    let rest:{y:number}={y:0}
    ;({...rest}={y:1,z:2})
    return rest
  }`)
  assert.equal(result.luaSource, undefined)
  assert.ok(result.diagnostics.diagnostics.some((r) => r.message.includes('does not describe the copied keys')))
})

test('an any array recovered from a dynamic source retains its identity and brand', () => {
  run(
    emit(`export function read(input:any):any[]{return input}
    export function check(){
      const input:any[]=[1,undefined]
      return read(input)===input
    }`),
    `assert(module.check() and not pcall(module.read,{length=2}))`
  )
})

test('spread inserts heterogeneous elements without flattening and preserves trailing holes', () => {
  run(
    emit(`export function mixed(){return [1,...[[2]],3]}
     export function sparse(){return [1,2,...[3],5,,6]}
     export function text(){return ((...args:any[])=>args)(..."😀x",..."yz")}`),
    `local a=module.mixed()
     assert(a.length==3 and a[1][0]==2 and a[2]==3)
     local b=module.sparse()
     assert(b.length==6 and b[2]==3 and b[3]==5 and b[4]==nil and b[5]==6)
     local c=module.text()
     assert(c.length==4 and c[0]=="😀" and c[1]=="x" and c[2]=="y" and c[3]=="z")`
  )
})

test('do while false exits after the body or continue and preserves a spread return', () => {
  run(
    emit(`export function read() {
      function pick(...args:string[]){return args[1]}
      function spread(...args:string[]){do { return pick(...args) } while(false)}
      return spread("a","b","c")
    }
    export function once(skip:boolean){
      let n=0
      do { n++; if(skip && n<2)continue; n++ } while(false)
      return n
    }`),
    `assert(module.read()=="b" and module.once(true)==1 and module.once(false)==2)`
  )
})

test('tuple rest calls retain values returned through a void signature', () => {
  run(
    emit(`export function direct(){
      function test<A extends any[]>(fn:(...args:A)=>void, ...args:A){return fn(...args)}
      return test((s:string)=>s,"ok")
    }
    export function indirect(){
      function test<A extends any[]>(o:{fn:(...args:A)=>void}, ...args:A){const fn=o.fn;return fn(...args)}
      return test({fn:(s:string)=>s},"also")
    }
    export function discard(){
      function test(fn:()=>void){fn();return}
      return test(()=>"discard")
    }`),
    `assert(module.direct()=="ok" and module.indirect()=="also" and module.discard()==nil)`
  )
})

test('generic closures recover an indexed result from their specialized rest tuple', () => {
  run(
    emit(`export function read() {
      function test<A extends any[]>(...args:A){
        const fn:(...args:A)=>A[0]=(...args)=>args[0]
        return fn(...args)
      }
      return test("first")
    }`),
    `assert(module.read()=="first")`
  )
})

test('object spreads skip nullish sources while retaining surrounding fields', () => {
  run(
    emit(`export function read(){return {...(null as any),...(undefined as any),...{a:1},b:false}}`),
    `local result=module.read()
     assert(result.a==1 and result.b==false)`
  )
})

test('fresh literal rest is an independent empty array once all positions are consumed', () => {
  run(
    emit(`export function read(){const [x,...rest]=["x"];return {x,rest}}`),
    `local a=module.read()
     assert(a.x=="x" and a.rest.length==0 and a.rest~=module.read().rest)`
  )
})

test('for of assignment reads the default from an empty inner array', () => {
  run(emit(`let foo="";export {foo};for([foo="bar"] of [[]]){}`), `assert(module.foo=="bar")`)
})

test('object spreads use only the selected logical operand and preserve side effects', () => {
  run(
    emit(`export function read() {
      let calls=0
      function field(){calls++;return 42}
      const absent={b:false,...((false && {x:field()}) as any)}
      const present={...((true && {x:field()}) as any)}
      return {absent,present,calls}
    }`),
    `local result=module.read()
     assert(result.absent.x==nil and result.absent.b==false and result.present.x==42 and result.calls==1)`
  )
})

test('conditional spreads use the selected generator or array cursor', () => {
  run(
    emit(`export function fromGenerator() {
      function* values(){yield "a";yield "b"}
      const choose:boolean=true
      return [...(choose ? values() : ["c","d"])]
    }
    export function fromArray() {
      function* values(){yield "a";yield "b"}
      const choose:boolean=false
      return [...(choose ? values() : ["c","d"])]
    }`),
    `local a,b=module.fromGenerator(),module.fromArray()
     assert(a.length==2 and a[0]=="a" and a[1]=="b")
     assert(b.length==2 and b[0]=="c" and b[1]=="d")`
  )
})

test('object spread copies only present array indices into its own numeric dictionary', () => {
  run(
    emit(`export function read() {
      const input=[1,,undefined,4]
      const object={...input}
      input[0]=9
      const direct={...[5,6]}
      return {first:object[0],last:object[3],indices:Object.keys(object),next:direct[1]}
    }`),
    `local result=module.read()
     local keys=result.indices
     assert(result.first==1 and result.last==4 and result.next==6)
     assert(keys.length==3 and keys[0]=="0" and keys[1]=="2" and keys[2]=="3")`
  )
})

test('spreading fresh array indices into a dictionary respects surrounding writes and holes', () => {
  run(
    emit(`export function read() {
      let i=0
      const literal:Record<string,unknown>={a:i,...[i++,,i++],b:i++}
      return literal
    }`),
    `local result=module.read()
     assert(result.a==0 and result["0"]==0 and result["1"]==nil and result["2"]==1 and result.b==2)`
  )
})

test('string and numeric property keys select their original toString and valueOf methods', () => {
  run(
    emit(`export function text(key:string|number) { return key.toString() }
    export function read(key:string|number) { return key.valueOf() }`),
    `assert(module.text(0.0)=="0" and module.text(12.5)=="12.5" and module.text("01")=="01")
     assert(module.read(8)==8 and module.read("8")=="8")`
  )
})

test('for of over a constant array annotated as Iterable preserves its yielded arrays', () => {
  run(
    emit(`export function read() {
      const rows:Iterable<string[]>=[["a"],["b"],["c"]]
      let n=0
      for(const [] of rows) n++
      for([] of rows) n++
      let text=""
      for(const [x] of rows) text+=x
      return {n,text}
    }`),
    `local result=module.read();assert(result.n==6 and result.text=="abc")`
  )
})

test('declared iterators preserve their receiver and stop before reading the completion value', () => {
  run(
    emit(`export function read() {
      const cursor={
        index:0,
        [Symbol.iterator](){return this},
        next(){return {done:this.index===3,value:++this.index}}
      }
      const result=[...cursor]
      return {result,count:cursor.index}
    }`),
    `local a=module.read();assert(a.result.length==3 and a.result[0]==1 and a.result[2]==3 and a.count==4)`
  )
})

test('a custom iterator saves next once and closes on break but not exhaustion', () => {
  run(
    emit(`export function read(early:boolean) {
      const cursor={
        i:0, closed:0,
        [Symbol.iterator](){return this},
        next(){this.next=()=>({value:-1,done:true});return {value:++this.i,done:this.i>3}},
        return(){this.closed++;return {done:true,value:0}}
      }
      let sum=0
      for(const x of cursor){sum+=x;if (early) break}
      return {sum,count:cursor.i,closed:cursor.closed}
    }`),
    `local a=module.read(true);assert(a.sum==1 and a.count==1 and a.closed==1)
    local b=module.read(false);assert(b.sum==6 and b.count==4 and b.closed==0)`
  )
})

test('iterator cleanup preserves a body exception and skips a failed step', () => {
  run(
    emit(`export function read(mode:number) {
      const cursor={
        i:0, closed:0,
        [Symbol.iterator](){return this},
        next(){if(mode===1)throw "next";return {value:++this.i,done:this.i>3}},
        return(){this.closed++;if(mode===2||mode===3)throw "close";return {done:true,value:0}}
      }
      let outcome="ok"
      try {for(const x of cursor){if(mode===2||mode===4)throw "body";if(mode===3) break;continue}}
      catch(e){outcome=e as string}
      return {outcome,count:cursor.i,closed:cursor.closed}
    }`),
    `for i,outcome in ipairs({"next","body","close","body"}) do
      local result=module.read(i)
      assert(result.outcome==outcome and result.closed==(i==1 and 0 or 1))
    end
    local normal=module.read(0)
    assert(normal.count==4 and normal.closed==0)`
  )
})

test('a loop steps a typed IterableIterator until its done flag', () => {
  run(
    emit(`export function read(){
      function iter():IterableIterator<string> {
        let i=0
        const rows=["a","b","c"]
        return {[Symbol.iterator](){return this},next(){return {value:rows[i],done:i++>=rows.length}}}
      }
      let result=""
      for(const row of iter()) result+=row
      return result
    }`),
    'assert(module.read()=="abc")'
  )
})

test('popping nullable elements preserves null and distinguishes an empty array', () => {
  run(
    emit(`export function take(values: (number | null)[]) {
    const value = values.pop()
    return [value, values.length]
  }
  export function read() {
    const full = take([1, null])
    const empty = take([])
    return full[0] === null && full[1] === 1 && empty[0] === undefined && empty[1] === 0
  }`),
    'assert(module.read())'
  )
})

test('flattening an empty inner array keeps the empty element type', () => {
  run(emit(`export function read() { return [[]].flat().length + [[]].flatMap(v => v).length }`), 'assert(module.read()==0)')
})

test('ambient Array interfaces preserve host identity, one-based indices and method receivers', () => {
  const source = `interface Sequence<T> extends Array<T> {
    title: string
    first(): number
  }
  declare const array: Sequence<number>
  export function read() {
    const alias=array
    alias[0]=23
    array[1]=7
    return alias===array && array.title==="items" && alias.first()===23 && array[1]===7 && array.length===2
  }`
  run(
    compile({
      target: 'lua',
      projectFileName: null,
      rootFileNames: [entry],
      sourceOverlay: new Map([[entry, source]]),
      luaTstlSyntax: true,
      luaTstlTables: true
    }),
    `array={title="items",first=function(self) assert(self==array) return self[1] end}
    assert(module.read() and array[1]==23 and array[2]==7 and array[0]==nil)`
  )
})

test('TSTL array literals discard only the completed sequence’s nullish suffix', () => {
  const source = `
    export function take() {
      const a=[1,2,3,null,undefined]
      const value=a.pop()
      return [value,a.length]
    }
    export function check() {
      const x=[null,undefined]
      const y=[false,null]
      const z=[0,undefined]
      return x.length===0 && y.length===1 && y[0]===false && z.length===1 && z[0]===0
    }
    export function spread(nil:number | undefined) {
      const middle=[1,nil,...[3]]
      return middle.length===3 && middle[1]===undefined && middle[2]===3
    }
    function count(...values:(number|undefined)[]){return values.length}
    export function packed(){return count(1,undefined)}
  `
  run(
    emit(source, { luaTstlTables: true, luaTstlSyntax: true }),
    `
    local result=module.take()
    assert(result[0]==3 and result[1]==2 and module.check())
    assert(module.spread(nil) and module.packed()==2)
  `
  )
  run(
    emit(source),
    `
    local result=module.take()
    assert(result[0]==nil and result[1]==4 and not module.check())
    assert(module.spread(nil) and module.packed()==2)
  `
  )
})

test('TSTL syntax diagnoses interior nil elements and only the standard length constructor', () => {
  const diagnostics = (source) => emit(source, { luaTstlSyntax: true }).luaSyntaxDiagnostics ?? []
  const source = 'export const a=[undefined,null,1,null,undefined]'
  assert.deepEqual(
    diagnostics(source).map((d) => [d.kind, source.slice(d.start, d.start + d.length)]),
    [
      ['undefinedInArrayLiteral', 'undefined'],
      ['undefinedInArrayLiteral', 'null']
    ]
  )
  assert.deepEqual(
    diagnostics('export const a=new Array<string>(10)').map((d) => d.kind),
    ['unsupportedArrayWithLengthConstructor']
  )
  assert.deepEqual(diagnostics('export const a=new Array("x"), b=new Array(1,2), c=new Array<number>()'), [])
  assert.deepEqual(diagnostics('export function read(undefined:number){return [undefined,2,null]}'), [])
})

test('shared array methods retain private Gea arrays and accept Lua sequences', () => {
  const source = `export function find(n:number) {
    return [1,2,3].map((x,i)=>x+i).indexOf(n,-2)
  }`
  const result = emit(source, { luaSharedArrays: true })
  const helpers = result.luaArrayHelpers
  assert.ok(result.luaSource && helpers)
  assert.deepEqual([...helpers.keys()].sort(), ['__TS__ArrayIndexOf', '__TS__ArrayMap'])
  const plain = emit(source)
  assert.equal(plain.luaArrayHelpers, undefined)
  assert.doesNotMatch(plain.luaSource, /lualib_bundle/)
  const library = [...helpers.values(), 'return {' + [...helpers.keys()].map((k) => k + '=' + k).join(',') + '}'].join('\n')
  const program = `
    package.preload.lualib_bundle=function()
    ${library}
    end
    local lib=require("lualib_bundle")
    local seq=lib.__TS__ArrayMap({1,2,3},function(_,x,i) return x+i end)
    assert(lib.__TS__ArrayIndexOf(seq,3,-2)==1 and lib.__TS__ArrayIndexOf(seq,1,-2)==-1)
    local m=(function()
    ${result.luaSource}
    end)()
    assert(m.find(3)==1 and m.find(1)==-1 and m.find(5)==2)
  `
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
    { input: program }
  )
})
