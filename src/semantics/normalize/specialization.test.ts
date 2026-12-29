import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import test from 'node:test'
import ts from '#typescript'
import { compile } from '../../compiler.js'
import { nodeOfOperation } from '../../identity/ids.js'
import { allOperationsOf } from '../../ir/model.js'
import { emptyNamespacePathCensus } from './namespace-paths.js'
import { wholeProgram } from './reachability.js'
import { censusSpecializations } from './specialization.js'

test('a constrained generic with an empty intersection keeps each concrete array frame', () => {
  const entry = resolve('test/runtime/generic-structural-member-receiver.runtime.ts')
  const source = `
    export function run() {
      function size<T extends unknown[]>(items: T & {}) { return items.length }
      return size([1, 2]) + size(['a'])
    }
  `
  for (const target of ['cpp', 'lua'] as const) {
    const result = compile({ target, rootFileNames: [entry], projectFileName: null, sourceOverlay: new Map([[entry, source]]) })
    assert.deepEqual(result.diagnostics.diagnostics, [])
    assert.ok(target === 'lua' ? result.luaSource : result.source, JSON.stringify(result.refusals))
    assert.equal(result.dynamicFallback.valueCount, 0)
  }
})

test('a specialized member keeps its own Map only for a concrete copy and an inferred immutable receiver', () => {
  const entry = resolve('test/runtime/generic-structural-member-receiver.runtime.ts')
  const check = (parameter: string, local: string, setup = '') => {
    const source = `
      export {}
      interface S { clips: Pick<ReadonlyMap<string, unknown>, 'has'> }
      class Buf { id = 1 }
      class Sound { clips = new Map<string, Buf>() }
      function play${parameter} { ${local} return m.has('a') }
      const owner = new Sound()
      ${setup}
      console.log(play(owner))
    `
    const result = compile({ rootFileNames: [entry], projectFileName: null, sourceOverlay: new Map([[entry, source]]) })
    assert.deepEqual(result.diagnostics.diagnostics, [])
    return result
  }
  const generic = '<T extends S>(s:T)'
  assert.ok(check(generic, 'const m=s.clips;').source)
  for (const result of [check(generic, "const m:S['clips']=s.clips;"), check('(s:S)', 'const m=s.clips;')]) {
    assert.equal(result.source, null)
    assert.ok(result.refusals.some((row) => row.stage === 'certify' && row.key.startsWith('conversion:keyed-collection(')))
  }
  const write = 'clips={has:()=>false};'
  for (const result of [
    check(generic, `s.${write} const m=s.clips;`),
    check(generic, 'const m=s.clips;', `const alias:S=owner; alias.${write}`)
  ]) {
    assert.equal(result.certificate, null)
    assert.ok(result.refusals.some((row) => row.stage === 'certify' && row.key.startsWith('conversion:tagged-union(')))
  }
})

test('a closure captures the concrete class from a generic constructor slot', () => {
  const entry = resolve('test/runtime/generic-structural-member-receiver.runtime.ts')
  const source = `
    export {}
    class Renderer { level=1; run(n:number){this.level+=n} }
    class Game { playing=true }
    class App<R extends Pick<Renderer,'level'>> {
      renderer:R
      game=new Game()
      constructor(renderer:R){this.renderer=renderer}
    }
    interface View { renderer:{level:number;run(n:number):void};game:{playing:boolean} }
    function visit<T extends View>(s:T) {
      const r=s.renderer,g=s.game
      return () => {if(g.playing)r.run(3);return r.level}
    }
    const app=new App(new Renderer())
    console.log(visit(app)())
  `
  const result = compile({ rootFileNames: [entry], projectFileName: null, sourceOverlay: new Map([[entry, source]]), includeIr: true })
  assert.deepEqual(result.diagnostics.diagnostics, [])
  assert.ok(result.source)
  const receivers = (result.irBodies ?? [])
    .flatMap((body) => [...body.blocks.values()].flatMap(allOperationsOf))
    .flatMap((op) => {
      if (op.kind !== 'get') return []
      const origin = result.graph.results.get(op.lineage)
      if (!origin || result.textOfNode(nodeOfOperation(origin)) !== 'r.run') return []
      return [op.receiver.representation.kind]
    })
  assert.deepEqual(receivers, ['class-ref'])
})

test('receiver unions name a copy only when every substituted arm agrees', () => {
  const source = `
    class Cell<T, R extends T | null> {
      read(t: T): R | undefined { return undefined }
    }
    function inspect<T>(x: Cell<T, T | null> | Cell<number, number | null>, y: Cell<string, string | null>) {}
  `
  const entry = resolve('receiver-union.ts')
  const options: ts.CompilerOptions = { strict: true, noLib: true, types: [] }
  const host = ts.createCompilerHost(options)
  host.getSourceFile = (name, version) => (resolve(name) === entry ? ts.createSourceFile(name, source, version, true) : undefined)
  const program = ts.createProgram([entry], options, host)
  const checker = program.getTypeChecker()
  const file = program.getSourceFile(entry)!
  const inspect = file.statements.find(ts.isFunctionDeclaration)!
  const census = censusSpecializations(checker, [file], wholeProgram, emptyNamespacePathCensus)
  const receiver = checker.getTypeAtLocation(inspect.parameters[0]!)
  const parameter = checker.getTypeAtLocation(inspect.typeParameters![0]!)
  assert.ok(receiver.isUnion())
  const withArgument = (argument: ts.Type) => census.specializationOfInstance(receiver, (type) => (type === parameter ? argument : type))
  const closed = receiver.types.map((arm) => census.specializationOfInstance(arm)).find((copy) => copy !== null)
  assert.ok(closed)
  assert.deepEqual(withArgument(checker.getNumberType()), closed)
  assert.equal(withArgument(checker.getStringType()), null)
  assert.equal(census.specializationOfInstance(receiver), null)
})

const compilePublication = (member: string, extra = '') => {
  const entry = resolve('test/runtime/generic-object-array-method.runtime.ts')
  const source = `
    export {}
    interface Sample { x: number; enabled?: boolean }
    class Point { x = 1 }
    class Axis { x = 2; scale = 3 }
    function controller() {
      const state = { value: 0 }
      function update<S extends Sample>(points: S[]) {
        for (const point of points) state.value += point.x
      }
      return { state, ${member} }
    }
    const handler = controller()
    handler.update([new Point()])
    ${extra}
    console.log(handler.state.value)
  `
  return compile({
    rootFileNames: [entry],
    projectFileName: resolve('test/runtime/tsconfig.json'),
    sourceOverlay: new Map([[entry, source]])
  })
}

test('an inferred generic data property publishes the same unique copy as its call', () => {
  for (const member of ['update', 'update: update']) {
    const result = compilePublication(member)
    assert.ok(result.diagnostics.clean)
    assert.ok(result.certificate)
    assert.ok(result.source)
  }
})

test('a generic literal method never chooses one of two incompatible allocations', () => {
  const method = 'update<S extends Sample>(points: S[]) { for (const point of points) state.value += point.x }'
  const single = compilePublication(method)
  assert.ok(single.certificate)
  const multiple = compilePublication(method, 'handler.update([new Axis()])')
  assert.equal(multiple.certificate, null)
  assert.ok(multiple.diagnostics.diagnostics.some((row) => row.message.includes('requires one admitted allocation')))
})
