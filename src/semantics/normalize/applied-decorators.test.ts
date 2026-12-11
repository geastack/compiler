import assert from 'node:assert/strict'
import test from 'node:test'
import { resolve } from 'node:path'
import ts from 'typescript'
import { compile } from '../../compiler.js'
import { censusReachability } from './reachability.js'

const entry = resolve('test/fixtures/applied-decorators.ts')

const reachabilityOf = (source: string) => {
  const options: ts.CompilerOptions = { target: ts.ScriptTarget.ES2022, strict: true, experimentalDecorators: true }
  const host = ts.createCompilerHost(options)
  const read = host.getSourceFile
  host.getSourceFile = (fileName, language, ...rest) =>
    fileName === entry ? ts.createSourceFile(fileName, source, language) : read(fileName, language, ...rest)
  host.fileExists = (
    (exists) => (fileName: string) =>
      fileName === entry || exists(fileName)
  )(host.fileExists)
  const program = ts.createProgram([entry], options, host)
  const file = program.getSourceFile(entry)!
  return { file, reachable: censusReachability({ checker: program.getTypeChecker(), files: [file], entries: [file] }) }
}

const classNamed = (file: ts.SourceFile, name: string): ts.ClassDeclaration =>
  file.statements.find((statement): statement is ts.ClassDeclaration => ts.isClassDeclaration(statement) && statement.name?.text === name)!

const mark = `function mark(_target: object, _key: string | symbol | undefined, _index: number): void {}`

test('a static method whose only decorator is on a parameter is not pruned', () => {
  const { file, reachable } = reachabilityOf(`${mark}
    class Point { x = 1; static scaled(@mark factor: number): number { return factor } static plain(factor: number): number { return factor } }
    console.log(new Point().x)`)
  const [, scaled, plain] = classNamed(file, 'Point').members
  assert.equal(reachable.memberIsPruned(scaled!), false)
  // The control: the same method without the decorator is pruned.
  assert.equal(reachable.memberIsPruned(plain!), true)
})

test('a class nothing references is kept when a member parameter is decorated', () => {
  const { file, reachable } = reachabilityOf(`${mark}
    class Used { m(@mark value: number): number { return value } }
    class Unused { m(value: number): number { return value } }
    console.log('end')`)
  const live = reachable.statementsOf(file)
  assert.ok(live.includes(classNamed(file, 'Used')))
  assert.ok(!live.includes(classNamed(file, 'Unused')))
})

const compiled = (source: string) => compile({ rootFileNames: [entry], projectFileName: null, sourceOverlay: new Map([[entry, source]]) })

const refusedAsDecorator = (source: string) => {
  const result = compiled(source)
  assert.equal(result.certificate, null)
  assert.match(JSON.stringify({ refusals: result.refusals, diagnostics: result.diagnostics }), /a decorator is not lowered/)
}

const tag = `function tag<C>(value: C, _context: ClassDecoratorContext): C { console.log('tagged'); return value }`

test('a decorated class expression is refused', () => {
  refusedAsDecorator(`${tag}
    const Point = @tag class { x = 1 }
    console.log(new Point().x)`)
})

test('a decorated generic class nothing instantiates is refused', () => {
  refusedAsDecorator(`${tag}
    @tag class Box<T> { constructor(readonly value: T) {} }
    console.log('end')`)
})

test('a decorated field of a class nothing constructs is refused', () => {
  refusedAsDecorator(`function doubled(_value: undefined, _context: ClassFieldDecoratorContext): (initial: number) => number {
      return (initial) => initial * 2
    }
    class Unused { @doubled size = 4 }
    console.log('end')`)
})

// Only the computed key makes `Derived` live, so `Unused` is live through
// its heritage alone and its instance field initializer is pruned.
test('a decorator inside the pruned field initializer of a class nothing constructs is not refused', () => {
  const result = compiled(`${tag}
    class Unused { inner = @tag class {} }
    function key(): string { return 'k' }
    class Derived extends Unused { [key()](): number { return 1 } }
    console.log('end')`)
  assert.ok(result.certificate, JSON.stringify({ refusals: result.refusals, diagnostics: result.diagnostics }))
})
