import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import test from 'node:test'
import ts from '#typescript'
import { createStructuralTypeTable } from '../model/structural-type-table.js'
import { createIdentityTable } from './identities.js'
import { createStructuralMapper } from './structural.js'

test('only the open callable value shares the concrete implementation of one generic overload', () => {
  const entry = resolve('single-generic-overload.ts')
  const source = `
    function choose<T extends 'a' | 'b'>(key: T, hint: T extends 'a' ? 1 : 2): T
    function choose(key: 'a' | 'b', hint: 1 | 2): 'a' | 'b' { return key }
    function identity<T>(value: T, hint: 'public'): T
    function identity<U>(value: U, hint: string): U { return value }
    type Open = typeof choose
    type Selected = typeof choose<'a'>
    type Generic = typeof identity
  `
  const options: ts.CompilerOptions = { strict: true, noLib: true, types: [] }
  const host = ts.createCompilerHost(options)
  host.getSourceFile = (name, version) => (resolve(name) === entry ? ts.createSourceFile(name, source, version, true) : undefined)
  const program = ts.createProgram([entry], options, host)
  const checker = program.getTypeChecker()
  const file = program.getSourceFile(entry)!
  assert.deepEqual(program.getSemanticDiagnostics(file), [])
  const table = createStructuralTypeTable()
  const mapper = createStructuralMapper(checker, createIdentityTable(program, checker), table)
  const aliases = new Map(
    file.statements.filter(ts.isTypeAliasDeclaration).map((node) => [node.name.text, mapper.typeOf(checker.getTypeFromTypeNode(node.type))])
  )
  const body = file.statements.filter(ts.isFunctionDeclaration).find((node) => node.name?.text === 'choose' && node.body)!
  assert.equal(aliases.get('Open'), mapper.valueTypeAt(body))
  const selected = table.get(aliases.get('Selected')!).shape
  assert.ok(selected.kind === 'signature')
  assert.deepEqual(table.get(selected.call[0]!.parameters[1]!.type).shape, { kind: 'literal', primitive: 'number', text: '1' })
  const generic = table.get(aliases.get('Generic')!).shape
  assert.ok(generic.kind === 'signature')
  assert.deepEqual(table.get(generic.call[0]!.parameters[1]!.type).shape, { kind: 'literal', primitive: 'string', text: 'public' })
})
