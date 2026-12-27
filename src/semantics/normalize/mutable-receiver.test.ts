import assert from 'node:assert/strict'
import test from 'node:test'
import { resolve } from 'node:path'
import { compile } from '../../compiler.js'
import { allOperationsOf } from '../../ir/model.js'
import { nodeOfOperation } from '../../identity/ids.js'

const check = (body: string) => {
  const entry = resolve('test/fixtures/mutable-method-receiver.ts')
  const text = `
    class A { x=1; copy(a:A){this.x=a.x;return this} }
    class B { y=1; copy(b:B){this.y=b.y;return this} set(b:B){this.y=b.y} }
    interface Cell {value:A|B|boolean|Float32Array|null}
    interface Table {[key:string]: Cell}
    interface Slots {a:{value:A};b:{value:B};buffer:{value:Float32Array}}
    function wrap(slots:Slots){const table:Table={...slots};return table}
    export function assign(cell:Cell,v:Cell['value']) { cell.value=v }
    ${body}`
  const result = compile({ rootFileNames: [entry], projectFileName: null, sourceOverlay: new Map([[entry, text]]), includeIr: true })
  assert.deepEqual(result.diagnostics.diagnostics, [])
  return result
}

const table = `
    const u:Slots={a:{value:new A()},b:{value:new B()},buffer:{value:new Float32Array(2)}}
    const t=wrap(u);
`

test('a monomorphic call checks its receiver without changing the open writer storage', () => {
  const result = check(
    table +
      `
    u.a.value.copy(new A());
    u.buffer.value.set(new Float32Array(2));
    u.buffer.value[1]=5;
    console.log(t.a!.value===u.a.value,t.buffer!.value===u.buffer.value,u.buffer.value[1])
  `
  )
  assert.ok(result.certificate)
  assert.ok(result.source)
  const reads = new Map<string, string[]>()
  for (const body of result.irBodies ?? [])
    for (const op of [...body.blocks.values()].flatMap(allOperationsOf)) {
      if (op.kind !== 'get') continue
      const origin = result.graph.results.get(op.lineage)
      if (!origin) continue
      const text = result.textOfNode(nodeOfOperation(origin))
      if (text) reads.set(text, [op.receiver.representation.kind, op.result.representation.kind])
    }
  assert.equal(reads.get('u.a.value')?.[1], 'optional')
  assert.equal(reads.get('u.a.value.copy')?.[0], 'class-ref')
  assert.equal(reads.get('u.buffer.value.set')?.[0], 'typed-array')
  assert.equal(reads.get('u.buffer.value[1]')?.[0], 'typed-array')
})

test('only an unmodified constructed view supplies the narrow source of a native set', () => {
  const copy = 'const out = new Float32Array(2); out.set(u.buffer.value); console.log(out[0]);'
  const result = check(table + copy)
  assert.ok(result.certificate)
  assert.ok(result.source)
  const claims = [...result.graph.operations.values()].flatMap((operation) =>
    operation.family === 'invocation' ? operation.operands.filter((operand) => operand.constructedTypedArrayInput === true) : []
  )
  assert.equal(claims.length, 1)
  for (const body of [
    table + 't.buffer!.value = false;' + copy,
    table + 'const own = {set(view:Float32Array){console.log(view.length)}}; own.set(u.buffer.value);',
    table + 'const out = new Float32Array(2); out.set(t.buffer!.value as Float32Array);'
  ]) {
    const invalid = check(body)
    for (const operation of invalid.graph.operations.values())
      if (operation.family === 'invocation') assert.ok(operation.operands.every((operand) => !operand.constructedTypedArrayInput))
  }
})

test('a real alias write or explicitly asserted sum cannot authenticate a monomorphic call', () => {
  for (const source of [
    'const slot={value:new A()}; const alias:Cell=slot; alias.value=new B(); slot.value.copy(new A());',
    table + 't.a!.value = new B(); u.a.value.copy(new A()); console.log(t.a!.value, u.a.value);',
    table +
      `
      function store(key:string,value:Cell['value']) { t[key]!.value=value }
      store("a",new B());
      u.a.value.copy(new A());
      console.log(t.a!.value,u.a.value)
    `,
    table + '(t.a!.value as A).copy(new A()); console.log(t.a!.value===u.a.value)'
  ]) {
    const result = check(source)
    assert.equal(result.source, null)
    assert.ok(result.refusals.some((row) => row.stage === 'certify' && row.key.startsWith('conversion:')))
  }
})
