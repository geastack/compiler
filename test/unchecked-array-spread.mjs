import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import test from 'node:test'
import ts from '../dist/semantics/typescript.js'
import { uncheckedWriteMemberDeclarations } from '../dist/semantics/unchecked-write-member-declarations.js'

test('Only fresh, privately filled arrays with an explicit unchecked rest source admit mixed storage', () => {
  const cases = [
    ['const result=[] as number[]; result.push(...args)', true],
    ['const result={values:[] as string[]}; result.values.push(...args)', true],
    ['const result=[] as string[]; const alias=result; result.push(...args)', false],
    ['const result=[] as string[]; result.push("x"); result.push(...args)', false],
    ['const result=["x"] as string[]; result.push(...args)', false],
    ['const result=[] as string[]; result.push(...typed)', false],
    ['const result=[] as string[]; result.push(...(typed as any[]))', false],
    ['const result=[] as string[]; result.push(...args); result[0].toLowerCase()', false],
    ['const result={values:[] as string[]}; result.values=[]; result.values.push(...args)', false],
    ['const result={values:[] as string[]}; const alias={result}; result.values.push(...args)', false]
  ]
  const files = new Map(
    cases.map(([body], n) => [
      resolve(import.meta.dirname, 'spread-' + n + '.ts'),
      'export function collect(typed:string[], ...args:any[]){' + body + '; return result}'
    ])
  )
  const options = { strict: true, target: ts.ScriptTarget.ESNext, skipLibCheck: true, types: [] }
  const host = ts.createCompilerHost(options)
  const read = host.readFile.bind(host)
  host.readFile = (path) => files.get(path) ?? read(path)
  const program = ts.createProgram([...files.keys()], options, host)
  assert.deepEqual(
    program.getSemanticDiagnostics().map((d) => d.messageText),
    []
  )
  const edits = uncheckedWriteMemberDeclarations(program, program.getTypeChecker())
  for (const [index, path] of [...files.keys()].entries()) {
    assert.equal(edits.has(path), cases[index][1], cases[index][0])
    if (edits.has(path)) assert.match(edits.get(path), /unknown/)
  }
})
