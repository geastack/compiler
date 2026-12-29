import assert from 'node:assert/strict'
import test from 'node:test'
import { resolve } from 'node:path'
import ts from 'typescript'
import { createIdentityTable } from './identities.js'
import { createMemberRules } from './structural-members.js'

test('ambient nullary duplicates must agree on every result and keep the interface method set closed', () => {
  const entry = resolve('test/fixtures/duplicate-ambient-members.d.ts')
  const options: ts.CompilerOptions = { noLib: true, types: [] }
  const host = ts.createCompilerHost(options)
  const source = `
    interface Same { close():void; close():void; finish():number }
    interface Results { close():void; close():number; finish():number }
    interface Arguments { close():void; close(value:number):void; finish():number }
    interface Generic { close():void; close<T>():void; finish():number }
    interface Receiver { close():void; close(this:Receiver):void; finish():number }
  `
  host.getSourceFile = (name, version) => (resolve(name) === entry ? ts.createSourceFile(name, source, version, true) : undefined)
  const program = ts.createProgram([entry], options, host)
  const checker = program.getTypeChecker()
  const rules = createMemberRules(createIdentityTable(program, checker), checker)
  for (const statement of program.getSourceFile(entry)!.statements) {
    assert.ok(ts.isInterfaceDeclaration(statement))
    const members = checker.getTypeAtLocation(statement).getProperties()
    const kept = members.filter(rules.keeperFor(members, 'interface'))
    assert.deepEqual(
      kept.map((member) => member.getName()),
      statement.name.text === 'Same' ? ['close', 'finish'] : [],
      statement.name.text
    )
    assert.deepEqual(members.filter(rules.keeperFor(members, 'data-only')), [])
  }
})
