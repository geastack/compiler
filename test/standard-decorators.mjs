import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import test from 'node:test'
import { compile } from '../dist/compiler.js'

const entry = resolve(import.meta.dirname, 'decorated.ts')

function checkLua(body, expected, options) {
  const src = 'export function __main(){\n' + body + '\n}'
  const sourceOverlay = new Map([[entry, src]])
  const result = compile({ rootFileNames: [entry], projectFileName: null, target: 'lua', sourceOverlay, ...options })
  assert.ok(result.luaSource, JSON.stringify([result.diagnostics.diagnostics.slice(0, 3), result.refusals.slice(0, 3)]))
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
      input:
        'local m=(function()\n' +
        result.luaSource +
        '\nend)()\nlocal actual=m.__main();assert(actual==' +
        JSON.stringify(expected) +
        ',actual)'
    }
  )
  return { src, sourceOverlay }
}

async function check(body, expected, options = {}) {
  const { src, sourceOverlay } = checkLua(body, expected, options)
  const { executeNative } = await import('../scripts/tstl-native.mjs')
  assert.deepEqual(executeNative(src, sourceOverlay, entry, '.__main()', options), expected)
}

test('standard decorators evaluate factories in order and apply concrete subclasses in reverse', () =>
  check(
    `
    let trace = ""
    function increase(n: number) {
      trace += "e" + n
      return <T extends new (...args: any[]) => {}>(Base:T, info:ClassDecoratorContext) => {
        trace += "a" + n
        return class extends Base { amount = n }
      }
    }
    @increase(4) @increase(8) class Meter { amount = 0 }
    return trace + ":" + new Meter().amount
  `,
    'e4e8a8a4:4'
  ))

test('standard method replacement calls the original and reads only captured context fields', () =>
  check(
    `
    let observed
    function scale(f:(n:number)=>number, c:ClassMethodDecoratorContext){
      observed = c
      return (x:number)=>{return f(x)*3}
    }
    class Meter {
      @scale read(n:number){return n+1}
    }
    return observed!.kind + "/" + observed!.name + "/" + new Meter().read(4)
  `,
    'method/read/15'
  ))

test('unmodeled decorator context effects refuse before either target emits', () => {
  const src = `
    function setup(value:typeof Meter, c:ClassDecoratorContext){c.addInitializer(()=>{})}
    @setup export class Meter {}
  `
  for (const target of ['cpp', 'lua']) {
    const result = compile({ rootFileNames: [entry], projectFileName: null, sourceOverlay: new Map([[entry, src]]), target })
    assert.equal(result.source, null)
    assert.equal(result.luaSource, undefined)
    assert.ok(
      result.diagnostics.diagnostics.some((d) => d.message.includes('unsupported decorator')) ||
        result.refusals.some((r) => r.reason.includes('unsupported decorator')),
      JSON.stringify(result.diagnostics.diagnostics)
    )
    assert.ok(
      !result.diagnostics.diagnostics.some((d) => d.message.includes('producer failed')),
      JSON.stringify(result.diagnostics.diagnostics)
    )
  }
})

test('standard field decoration transforms each fresh initializer once', () =>
  check(
    `
    function scale(value:undefined, context:ClassFieldDecoratorContext){
      return (x:number)=>x*3
    }
    class Meter {
      calls=0
      @scale count:number=++this.calls
    }
    const first = new Meter(), second = new Meter()
    return [first.count, second.count, first.calls, second.calls].join(",")
  `,
    '3,3,1,1'
  ))

test('legacy observers see an actual prototype identity, key and descriptor kind', () =>
  check(
    `
    let trace=""
    const inspect = (owner: any, key:string, descriptor: PropertyDescriptor) => {
      trace=(owner===Meter.prototype?"prototype":"other")+"/"+key+"/"+typeof descriptor
    }
    class Meter { @inspect read(){return 7} }
    return trace+"/"+new Meter().read()
  `,
    'prototype/read/object/7',
    { experimentalDecorators: true }
  ))

test('Lua class descriptors remain nonenumerable after legacy decorator composition', () => {
  checkLua(
    `
    const update=(value:any,name:string,d:PropertyDescriptor)=>{d.writable=false}
    const configure=(value:any,name:string,d:PropertyDescriptor)=>{return {configurable:true}}
    class Meter { @update @configure static read(){return 1} }
    const d=Object.getOwnPropertyDescriptor(Meter,"read")!
    return String(d.writable)+"/"+String(d.configurable)+"/"+String(d.enumerable)
  `,
    'false/true/false',
    { experimentalDecorators: true }
  )
})

test('Lua method and accessor descriptors expose separate fields on their own class object', () => {
  checkLua(
    `
    class Meter { get level(){return 3} static run(){return 4} }
    const getter=Object.getOwnPropertyDescriptor(Meter.prototype,"level")!
    const method=Object.getOwnPropertyDescriptor(Meter,"run")!
    return typeof getter.get+"/"+String(getter.enumerable)+"/"+typeof method.value+"/"+String(method.enumerable)
  `,
    'function/false/function/false',
    {}
  )
})

test('legacy method replacement carries its installed scalar type', () =>
  check(
    `
    const replace=(target:unknown,key:string,d:PropertyDescriptor):any => {return {value:19}}
    class Meter { @replace static read(){return 2} }
    return Meter.read
  `,
    19,
    { experimentalDecorators: true }
  ))

test('legacy descriptor snapshots are independent and retain the original callable', () =>
  check(
    `
    const update=(target:unknown,key:string,d:PropertyDescriptor)=>{ d.writable=false }
    class Counter { @update static read(){return 9} }
    const first = Object.getOwnPropertyDescriptor(Counter,"read")!
    first.writable = true
    const second = Object.getOwnPropertyDescriptor(Counter,"read")!
    return second.writable === false && second.enumerable === false && second.value()===9
  `,
    true,
    { experimentalDecorators: true }
  ))

test('mutating Object.getOwnPropertyDescriptor revokes a legacy descriptor snapshot', () => {
  const src = `
    export function read(){
      const update=(target:unknown,key:string,d:PropertyDescriptor)=>{ d.writable=false }
      Object.defineProperty(Object,"getOwnPropertyDescriptor",{value:()=>({writable:true})})
      class Counter { @update static read(){return 9} }
      const result = Object.getOwnPropertyDescriptor(Counter,"read")!
      return result.writable
    }
    read()
  `
  for (const target of ['lua', 'cpp']) {
    const result = compile({
      rootFileNames: [entry],
      projectFileName: null,
      sourceOverlay: new Map([[entry, src]]),
      experimentalDecorators: true,
      target
    })
    assert.equal(result.source, null)
    assert.equal(result.luaSource, undefined)
    assert.ok(
      result.diagnostics.diagnostics.some((d) => d.message.includes('Object.getOwnPropertyDescriptor to remain intact')),
      JSON.stringify(result.diagnostics.diagnostics)
    )
  }
})

test('A void this parameter leaves class decorator arguments in place outside TSTL syntax mode', async () => {
  for (const experimentalDecorators of [false, true]) {
    const body = `
      let trace = ''
      function record(this:void, ctor:new(...args:any[])=>{} ${experimentalDecorators ? '' : ', context:ClassDecoratorContext'}) {
        trace += 'called'
      }
      @record class Meter {}
      return trace
    `
    await check(body, 'called', { experimentalDecorators })
    const result = compile({
      rootFileNames: [entry],
      projectFileName: null,
      sourceOverlay: new Map([[entry, 'export function run(){' + body + '}']]),
      target: 'lua',
      luaTstlSyntax: true,
      experimentalDecorators
    })
    assert.ok(!result.luaSource)
    assert.ok(result.luaSyntaxDiagnostics?.some((d) => d.kind === 'decoratorInvalidContext'))
  }
})

test('A const arrow decorator keeps the declared class name only in TSTL mode', async () => {
  const body = `
    const decorate = <T extends new (...args:any[]) => {}>(Base:T, context:ClassDecoratorContext) => class extends Base { field=7 }
    @decorate class Meter {}
    return new Meter().constructor.name
  `
  const src = 'export function __main(){' + body + '}'
  for (const target of ['cpp', 'lua']) {
    const ordinary = compile({ target, rootFileNames: [entry], projectFileName: null, sourceOverlay: new Map([[entry, src]]) })
    assert.ok(!ordinary.source && !ordinary.luaSource)
    // The generic subclass intersection can stop Lua representation
    // planning at the decorator reference before module certification.
    assert.ok(
      ordinary.diagnostics.diagnostics.some(
        (d) =>
          d.message.includes('unsupported decorator') ||
          (target === 'lua' && d.location?.line === 3 && d.id.startsWith('representation/unresolved-reaches-materialization/'))
      ) || ordinary.refusals.some((r) => r.reason.includes('unsupported decorator')),
      JSON.stringify(ordinary.diagnostics.diagnostics)
    )
  }
  await check(body, 'Meter', { luaDecoratorClassNames: true })
})
