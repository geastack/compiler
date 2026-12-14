import assert from 'node:assert/strict'
import test from 'node:test'
import { resolve } from 'node:path'
import ts from 'typescript'
import { isAmbientSymbol } from './ambient.js'

test('JavaScript expando writes do not redeclare an ambient receiver binding', () => {
  const fileName = resolve('test/fixtures/ambient-expando.js')
  const text = 'export {}; Error.prepareStackTrace = undefined; let local = {}; local.extension = 1;'
  const options = { allowJs: true, checkJs: true, types: [], lib: ['lib.es2022.d.ts'] }
  const host = ts.createCompilerHost(options)
  const original = host.getSourceFile.bind(host)
  host.getSourceFile = (name, version, ...rest) =>
    resolve(name) === fileName ? ts.createSourceFile(name, text, version, true, ts.ScriptKind.JS) : original(name, version, ...rest)
  const program = ts.createProgram([fileName], options, host)
  const file = program.getSourceFile(fileName)!
  const checker = program.getTypeChecker()
  const receivers = new Map<string, ts.Symbol>()
  const visit = (node: ts.Node): void => {
    if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression)) {
      const symbol = checker.getSymbolAtLocation(node.expression)
      if (symbol) receivers.set(node.expression.text, symbol)
    }
    ts.forEachChild(node, visit)
  }
  visit(file)
  const builtin = receivers.get('Error')!
  assert.ok(builtin.declarations?.some(ts.isIdentifier))
  assert.ok(isAmbientSymbol(builtin))
  assert.equal(isAmbientSymbol(receivers.get('local')!), false)
})
