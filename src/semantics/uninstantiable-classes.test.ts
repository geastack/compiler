import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import test from 'node:test'
import ts from 'typescript'
import { indexValueFlow } from './normalize/flow/value-flow.js'
import { createIdentityTable } from './normalize/identities.js'
import { wholeProgram } from './normalize/reachability.js'
import { unobservedClassesAfterControlOf } from './uninstantiable-classes.js'

const unobservedClassCount = (source: string): number => {
  const entry = resolve('test/fixtures/unobserved-module-class.ts')
  const options = { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext, types: [] }
  const host = ts.createCompilerHost(options)
  const normal = host.getSourceFile.bind(host)
  host.getSourceFile = (name, version, ...args) =>
    name === entry ? ts.createSourceFile(name, source, version, true) : normal(name, version, ...args)
  const program = ts.createProgram([entry], options, host)
  const checker = program.getTypeChecker()
  const file = program.getSourceFile(entry)!
  const identities = createIdentityTable(program, checker)
  const flow = indexValueFlow(checker, [file], wholeProgram)
  return unobservedClassesAfterControlOf(checker, identities, flow, [file], (expression) => {
    const statement = expression.parent.parent
    return ts.isIfStatement(statement) && ts.isIdentifier(statement.expression) && statement.expression.text === 'sealedFalse'
  }).size
}

test('closed false construction proves a private class and prototype unobservable', () => {
  const source = `export {};
    declare const sealedFalse: boolean;
    class Private { method() { return 1 } }
    if (sealedFalse) new Private();`
  assert.equal(unobservedClassCount(source), 1)
  for (const suffix of [
    `new Private();`,
    `console.log(Private.prototype.method);`,
    `Reflect.get(Private, 'prototype');`,
    `const value = { Private }; void value;`,
    `export { Private };`,
    `eval('Private');`,
    `class Subclass extends Private {}`
  ])
    assert.equal(unobservedClassCount(`${source}\n${suffix}`), 0, suffix)
  for (const declaration of [
    `class Private extends Error { method() { return 1 } }`,
    `class Private { static method() { return 1 } }`,
    `class Private { [String('key')]() { return 1 } }`
  ])
    assert.equal(unobservedClassCount(source.replace('class Private { method() { return 1 } }', declaration)), 0, declaration)
})
