import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import test from 'node:test'
import ts from '#typescript'
import { censusInstantiations } from './instantiation.js'
import { emptyNamespacePathCensus } from './namespace-paths.js'
import { wholeProgram } from './reachability.js'
import { censusSpecializations } from './specialization.js'

test('only the optional call expression gets a synthetic undefined result', () => {
  const source = `
    class Example {
      echo<T>(arg:T):T { return arg }
      read<T>():T | undefined { return undefined }
    }
    declare const example:Example | undefined
    example?.echo<number>(42)
    example?.read?.<null>()
    example?.read?.<undefined>()
    example?.read?.<number | null>()
  `
  const entry = resolve('optional-generic-calls.ts')
  const options: ts.CompilerOptions = { strict: true, noLib: true, types: [] }
  const host = ts.createCompilerHost(options)
  host.getSourceFile = (name, version) => (resolve(name) === entry ? ts.createSourceFile(name, source, version, true) : undefined)
  const program = ts.createProgram([entry], options, host)
  const checker = program.getTypeChecker()
  const file = program.getSourceFile(entry)!
  const instances = censusInstantiations(checker, [file], wholeProgram)
  const copies = censusSpecializations(checker, [file], wholeProgram, emptyNamespacePathCensus, instances)
  const methods = file.statements.find(ts.isClassDeclaration)!.members.filter(ts.isMethodDeclaration)
  const [echo, read] = methods
  assert.ok(echo && read)
  assert.equal(instances.bindingOf(echo.typeParameters![0]!), checker.getNumberType())
  assert.equal(instances.bindingOf(read.typeParameters![0]!), null)
  const siteTypes = file.statements.filter(ts.isExpressionStatement).map((statement) => {
    const site = copies.specializationAt(statement.expression)
    assert.ok(site)
    const copy = copies.specializationsOf(site.declaration)[site.ordinal]!
    return checker.typeToString(copy.arguments[0]!)
  })
  assert.deepEqual(siteTypes, ['number', 'null', 'undefined', 'number | null'])
})
