import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import test from 'node:test'
import ts from '#typescript'
import { namespaceExportCellOf } from './targets.js'

test('only imported namespaces and their re-exports authorize export cell reads', () => {
  const entry = resolve('test/runtime/destructured-module-export.runtime.ts')
  const program = ts.createProgram([entry], {
    strict: true,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    types: []
  })
  const checker = program.getTypeChecker()
  const file = program.getSourceFile(entry)!
  const sources = file.statements
    .filter(ts.isVariableStatement)
    .flatMap((statement) => [...statement.declarationList.declarations])
    .filter((node) => ts.isObjectBindingPattern(node.name))
    .map((node) => node.initializer!)
  const [barrel, direct, local] = sources
  assert.ok(barrel && direct && local)
  const member = namespaceExportCellOf(checker, direct, 'revision')
  assert.ok(member?.valueDeclaration && ts.isVariableDeclaration(member.valueDeclaration))
  assert.equal(namespaceExportCellOf(checker, barrel, 'revision'), member)
  assert.equal(checker.getTypeAtLocation(local), checker.getTypeAtLocation(direct))
  assert.equal(namespaceExportCellOf(checker, local, 'revision'), null)
  assert.equal(namespaceExportCellOf(checker, direct, 'missing'), null)
})
