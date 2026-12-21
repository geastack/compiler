import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import test from 'node:test'
import ts from '#typescript'
import { compile } from '../../compiler.js'
import { emptyNamespacePathCensus } from './namespace-paths.js'
import { wholeProgram } from './reachability.js'
import { censusSpecializations } from './specialization.js'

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
