import { resolve } from 'node:path'
import assert from 'node:assert/strict'
import test from 'node:test'
import ts from 'typescript'
import { createReceiverResolver } from './structural-receiver.js'
import { indexValueFlow } from './flow/value-flow.js'
import { wholeProgram } from './reachability.js'

const source = ts.createSourceFile(
  'static-receivers.ts',
  `class Base {
    static value = 7
    static plain(value: number) { return value }
    static direct() { return this.value }
    static lexical() { return () => this.value }
    static defaulted(value = this.value) { return value }
    static nested() { return function () { return this } }
    static computed() { return { [this.value]() { return 1 } } }
    static nestedClass() { return class extends this {} }
    static get plainGetter() { return 1 }
    static get receiverGetter() { return this.value }
    static declared(value: number): number
    static declared(value: number) { return value }
  }
  class Child extends Base {
    static inherited() { return super.direct() }
  }`,
  ts.ScriptTarget.Latest,
  true
)
const host = ts.createCompilerHost({ noLib: true })
host.getSourceFile = (name) => (resolve(name) === resolve(source.fileName) ? source : undefined)
const program = ts.createProgram([source.fileName], { noLib: true }, host)
const checker = program.getTypeChecker()
const resolver = createReceiverResolver(checker, (node) => checker.getTypeAtLocation(node))
const members = source.statements.filter(ts.isClassDeclaration).flatMap((node) => [...node.members])

test('static receiver analysis distinguishes implementation effects from method syntax', () => {
  for (const name of ['plain', 'nested', 'plainGetter']) {
    const member = members.find((node) => node.name?.getText(source) === name)
    assert.ok(member && (ts.isMethodDeclaration(member) || ts.isGetAccessorDeclaration(member)))
    assert.equal(resolver.implicitReceiverOf(member), null, name)
  }
  for (const name of ['direct', 'lexical', 'defaulted', 'computed', 'nestedClass', 'receiverGetter', 'inherited']) {
    const member = members.find((node) => node.name?.getText(source) === name)
    assert.ok(member && (ts.isMethodDeclaration(member) || ts.isGetAccessorDeclaration(member)))
    assert.notEqual(resolver.implicitReceiverOf(member), null, name)
  }
})

test('an absent static implementation cannot prove its receiver unused', () => {
  const overload = members.find((node) => ts.isMethodDeclaration(node) && node.name.getText(source) === 'declared' && !node.body)
  assert.ok(overload && ts.isMethodDeclaration(overload))
  assert.notEqual(resolver.implicitReceiverOf(overload), null)
})

test('only independent extracted methods on closed classes drop their physical receiver', () => {
  const file = ts.createSourceFile(
    'detached.ts',
    `class Service {
      label = 'service'
      detached(value: string) { return value }
      directOnly(value: string) { return value }
      lexical() { return () => this.label }
      defaulted(value = this.label) { return value }
      explicit(this: Service, value: string) { return value }
    }
    class Base { inherited(): number { return 1 } }
    class Derived extends Base {}
    const obj = new Service()
    obj.directOnly('a')
    const values = [obj.detached, obj.lexical, obj.defaulted, obj.explicit, new Base().inherited]`,
    ts.ScriptTarget.Latest,
    true
  )
  const compilerHost = ts.createCompilerHost({ noLib: true })
  compilerHost.getSourceFile = (name) => (resolve(name) === resolve(file.fileName) ? file : undefined)
  const types = ts.createProgram([file.fileName], { noLib: true }, compilerHost).getTypeChecker()
  const flow = indexValueFlow(types, [file], wholeProgram)
  const receiver = createReceiverResolver(types, (node) => types.getTypeAtLocation(node), undefined, flow)
  const methods = file.statements.filter(ts.isClassDeclaration).flatMap((node) => node.members.filter(ts.isMethodDeclaration))
  assert.equal(methods.length, 6)
  for (const method of methods) {
    const name = method.name.getText(file)
    assert.equal(receiver.implicitReceiverOf(method) === null, name === 'detached', name)
  }
})
