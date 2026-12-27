import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import test from 'node:test'
import ts from '#typescript'
import { withStableTypeQueries } from './stable-checker.js'

test('a closure-written value survives flow joins until a reachable writer invalidates its guard', () => {
  const entry = resolve('captured-result.ts')
  const source = `
    interface Item { value: number }
    function test(value: Item, flag: boolean, other: boolean, count: number, repeats: number) {
      let result: Item | undefined = undefined
      function set() { result = value }
      function clear() { result = undefined }
      set()
      if (result === undefined) return
      const direct = result
      if (flag) count++
      const joined = result
      while (count > 0) count--
      const loop = result
      if (flag) clear()
      const reset = result
      if (result === undefined) return
      const restored = result
      if (other) result = undefined
      const assigned = result
      if (result === undefined) return
      const rechecked = result
      while (--repeats > 0) clear()
      const backedge = result
    }
  `
  const options: ts.CompilerOptions = { strict: true, noLib: true, types: [] }
  const host = ts.createCompilerHost(options)
  host.getSourceFile = (name, version) => (resolve(name) === entry ? ts.createSourceFile(name, source, version, true) : undefined)
  const program = ts.createProgram([entry], options, host)
  const checker = withStableTypeQueries(program.getTypeChecker(), program)
  const file = program.getSourceFile(entry)!
  assert.deepEqual(program.getSemanticDiagnostics(file), [])
  const owner = file.statements.find(ts.isFunctionDeclaration)!
  const item = checker.getTypeAtLocation(owner.parameters[0]!)
  const reads = new Map(
    owner
      .body!.statements.filter(ts.isVariableStatement)
      .flatMap((node) => [...node.declarationList.declarations])
      .map((node) => [node.name.getText(), checker.getTypeAtLocation(node.initializer!)])
  )
  for (const name of ['direct', 'joined', 'loop', 'restored', 'rechecked']) assert.equal(reads.get(name), item, name)
  for (const name of ['reset', 'assigned', 'backedge']) {
    const read = reads.get(name)
    assert.ok(read?.isUnion() && read.types.includes(item) && read.types.includes(checker.getUndefinedType()), name)
  }
})
