import assert from 'node:assert/strict'
import test from 'node:test'
import { resolve } from 'node:path'
import ts from 'typescript'
import { indexValueFlow } from './value-flow.js'
import { wholeProgram } from '../reachability.js'
import { exactClassReadOf } from './exact-class-read.js'

const FAMILY = "class A { toString() { return '5' } } class B extends A { valueOf() { return 7 } }"

/** The class `exactClassReadOf` answers for the identifier `probe` in `source`. */
const exactClassOf = (source: string): string | null => {
  const entry = resolve('test/fixtures/exact-class-read.ts')
  const options: ts.CompilerOptions = { target: ts.ScriptTarget.ES2022, types: [] }
  const host = ts.createCompilerHost(options)
  const original = host.getSourceFile.bind(host)
  host.getSourceFile = (name, version, ...rest) =>
    resolve(name) === resolve(entry)
      ? ts.createSourceFile(name, `export {};\n${FAMILY}\n${source}`, version, true)
      : original(name, version, ...rest)
  const program = ts.createProgram([entry], options, host)
  const checker = program.getTypeChecker()
  const file = program.getSourceFile(entry)!
  const flow = indexValueFlow(checker, [file], wholeProgram)
  let read: ts.Identifier | undefined
  const visit = (node: ts.Node): void => {
    const use = node.parent
    const named = ts.isIdentifier(node) && node.text === 'probe'
    if (named && !ts.isVariableDeclaration(use) && !ts.isParameter(use) && !(ts.isBinaryExpression(use) && use.left === node)) read ??= node
    ts.forEachChild(node, visit)
  }
  visit(file)
  assert.ok(read)
  const answer = exactClassReadOf(checker, flow, read, (source) => program.isSourceFileDefaultLibrary(source))
  return answer ? (answer.name?.text ?? '(anonymous)') : null
}

test('a ToPrimitive read of a cell holding only one class names that class', () => {
  assert.equal(exactClassOf('const probe = new A(); console.log(+probe)'), 'A')
  assert.equal(exactClassOf('const probe = new A(); console.log(`${probe}`, String(probe))'), 'A')
  assert.equal(exactClassOf("const probe = new A(); console.log('n=' + probe)"), 'A')
})

test('a read that can hold a subclass instance has no exact class', () => {
  assert.equal(exactClassOf('let probe: A = new A(); if (Math.random() < 2) probe = new B(); console.log(+probe)'), null)
  assert.equal(exactClassOf('function f(probe: A) { console.log(+probe); probe = new A() } f(new B()); f(new A())'), null)
  assert.equal(exactClassOf('declare const external: A; const probe = external; console.log(+probe)'), null)
})

test('only a ToPrimitive operand typed as a class with a subclass is asked', () => {
  assert.equal(exactClassOf('const probe = new A(); console.log(probe)'), null)
  assert.equal(exactClassOf('class P {} const probe = new P(); console.log(+probe)'), null)
})

test('parentheses around a ToPrimitive operand keep its exact class', () => {
  assert.equal(exactClassOf('const probe = new A(); console.log(+(probe))'), 'A')
  assert.equal(exactClassOf('const probe = new A(); console.log(-((probe)))'), 'A')
  assert.equal(exactClassOf('const probe = new A(); console.log(`${(probe)}`)'), 'A')
  assert.equal(exactClassOf('const probe = new A(); console.log(String((probe)))'), 'A')
  assert.equal(exactClassOf("const probe = new A(); console.log('n=' + (probe))"), 'A')
  assert.equal(exactClassOf('const probe = new A(); console.log((probe))'), null)
})

test('type wrappers around a ToPrimitive operand keep its exact class but never prove it', () => {
  assert.equal(exactClassOf('const probe = new A(); console.log(+(probe as A))'), 'A')
  assert.equal(exactClassOf('const probe = new A(); console.log(+probe!)'), 'A')
  assert.equal(exactClassOf('const probe = new A(); console.log(Number((probe satisfies A)))'), 'A')
  assert.equal(exactClassOf('const probe = new A(); console.log(+(<A>probe))'), 'A')
  assert.equal(exactClassOf('let probe: A = new A(); if (Math.random() < 2) probe = new B(); console.log(+(probe as A))'), null)
  assert.equal(exactClassOf('const probe: A = new B(); console.log(+(probe as A)!)'), 'B')
})
