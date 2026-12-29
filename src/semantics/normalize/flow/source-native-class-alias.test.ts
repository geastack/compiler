import assert from 'node:assert/strict'
import test from 'node:test'
import { resolve } from 'node:path'
import ts from 'typescript'
import { compile } from '../../../compiler.js'
import { attachDeferredIntrinsicProtocolLedger, createDeferredIntrinsicProtocolLedger } from '../deferred-intrinsic-protocols.js'
import { wholeProgram } from '../reachability.js'
import { createLayoutTypeResolver } from '../structural-layout-type.js'
import { sourceNativeClassAliasTypeAt } from './source-native-class-alias.js'
import { sourceNativeExplicitInvocationTypeAt } from './source-native-explicit-invocation.js'
import { indexValueFlow } from './value-flow.js'

const entry = resolve('test/fixtures/source-native-class-alias.ts')
const inspect = (source: string, module = true) => {
  const options: ts.CompilerOptions = { target: ts.ScriptTarget.ES2022, strict: true, types: [] }
  const host = ts.createCompilerHost(options)
  const read = host.getSourceFile.bind(host)
  host.getSourceFile = (name, version, ...rest) =>
    resolve(name) === entry
      ? ts.createSourceFile(name, `${module ? 'export {};\n' : ''}${source}`, version, true)
      : read(name, version, ...rest)
  const program = ts.createProgram([entry], options, host)
  const checker = program.getTypeChecker()
  const file = program.getSourceFile(entry)!
  const flow = indexValueFlow(checker, [file], wholeProgram)
  const ledger = createDeferredIntrinsicProtocolLedger()
  attachDeferredIntrinsicProtocolLedger(flow, ledger)
  const declarations = new Map<string, ts.VariableDeclaration>()
  const accesses = new Map<string, ts.PropertyAccessExpression>()
  const visit = (node: ts.Node): void => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)) declarations.set(node.name.text, node)
    if (ts.isPropertyAccessExpression(node)) accesses.set(node.getText(file), node)
    ts.forEachChild(node, visit)
  }
  visit(file)
  const nominate = (node: ts.Node) => ledger.capture(() => sourceNativeClassAliasTypeAt(checker, flow, node)).value
  const layout = createLayoutTypeResolver(checker, undefined, undefined, nominate)
  const explicitFrame = (node: ts.Node) => ledger.capture(() => sourceNativeExplicitInvocationTypeAt(checker, flow, node))
  return { checker, declarations, accesses, nominate, layout, explicitFrame }
}

const widget = `class Widget { label = 'widget'; describe = (suffix: string): string => this.label + suffix; }`

test('an immutable any alias, its erased initializer and its member reads retain the exact native class carrier', () => {
  for (const alias of ['const alias: any = original', 'const alias = original as any']) {
    const checked = inspect(
      `${widget} const original = new Widget(); ${alias}; alias.describe('one'); alias.describe === original.describe;`
    )
    const declaration = checked.declarations.get('alias')!
    const member = checked.accesses.get('alias.describe')!
    const expected = checked.checker.getTypeAtLocation(checked.declarations.get('original')!.initializer!)
    assert.equal(checked.nominate(declaration) === expected, true)
    assert.equal(checked.layout(declaration.initializer!) === expected, true)
    assert.equal(checked.layout(member.expression) === expected, true)
    assert.equal(checked.checker.typeToString(checked.layout(member)), '(suffix: string) => string')
  }
})

test('mutable aliases and mixed source class families cannot nominate a native class cell', () => {
  for (const alias of [
    'let alias: any = new Widget()',
    'const alias: any = flag ? new Widget() : new Other()',
    'const alias: any = flag ? new Widget() : undefined'
  ]) {
    const checked = inspect(`${widget} class Other { describe = (_suffix: string): string => 'other'; }
      declare const flag: boolean; ${alias}; alias.describe('one');`)
    assert.equal(checked.nominate(checked.declarations.get('alias')!), null, alias)
  }
})

test('an open Script alias cannot borrow a closed native class allocation family', () => {
  const checked = inspect(`${widget} const original = new Widget(); const alias: any = original; alias.describe('one');`, false)
  assert.equal(checked.nominate(checked.declarations.get('alias')!), null)
})

test('an opaque publication anywhere in the original allocation family revokes native alias nomination', () => {
  for (const exposure of ['publish(alias)', 'publish(original)', 'export { alias }']) {
    const checked = inspect(`${widget} declare function publish(value: unknown): void;
      const original = new Widget(); const alias: any = original; alias.describe('one'); ${exposure};`)
    assert.equal(checked.nominate(checked.declarations.get('alias')!), null, exposure)
  }
})

test('asserted class types and an unfilled generic class cannot fabricate a native source family', () => {
  for (const setup of [
    'declare const incoming: unknown; const alias: any = incoming as Widget;',
    'declare const incoming: Widget; const alias: any = incoming;',
    'function generic<T>(value: T) { class Box { held = value; } const alias: any = new Box(); alias.held; }'
  ]) {
    const checked = inspect(`${widget} ${setup}`)
    assert.equal(checked.nominate(checked.declarations.get('alias')!), null, setup)
  }
})

test('closed native class aliases preserve lazy callable field origins through the full compiler', () => {
  const result = compile({
    rootFileNames: [entry],
    projectFileName: null,
    includeIr: true,
    sourceOverlay: new Map([
      [
        entry,
        `export {}; ${widget} const original = new Widget(); const alias: any = original;
        console.log(alias.describe('first')); console.log(alias.describe === original.describe);`
      ]
    ])
  })
  assert.equal(result.diagnostics.clean, true, JSON.stringify(result.diagnostics.diagnostics))
  assert.notEqual(result.source, null, JSON.stringify(result.refusals))
  assert.equal(
    (result.irBodies ?? []).some((body) =>
      [...body.blocks.values()].some((block) =>
        block.operations.some(
          (one) => one.kind === 'convert' && one.source.representation.kind === 'class-ref' && one.result.representation.kind === 'dynamic'
        )
      )
    ),
    false
  )
})

test('a setter-only interface view can keep its exact class for direct writes but never for reads or escapes', () => {
  const source = `class Counter { n=0; set value(n:number){this.n=n} }
 interface View { n:number; value:number }
 const alias:View = new Counter()
 alias.value=5`
  const accepted = inspect(source + ';alias.n')
  assert.equal(
    accepted.nominate(accepted.declarations.get('alias')!) ===
      accepted.checker.getTypeAtLocation(accepted.declarations.get('alias')!.initializer!),
    true
  )
  for (const use of ['alias.value', 'alias.value++', 'const other=alias']) {
    const rejected = inspect(source + ';' + use)
    assert.equal(rejected.nominate(rejected.declarations.get('alias')!) === null, true)
  }
})

test('only single-write local let aliases can erase assertions back to their exact allocation', () => {
  const local = (use: string) =>
    inspect(`${widget}
    class Other { label = 'other'; describe = (suffix: string) => suffix }
    function run() { let alias:any = new Widget(); ${use}; return (alias as Widget).label }`)
  const ok = local('(alias as Widget).describe("hi")')
  const alias = ok.declarations.get('alias')!
  assert.equal(ok.nominate(alias) === ok.checker.getTypeAtLocation(alias.initializer!), true)
  for (const use of ['alias = new Widget()', '(alias as Other).label', 'alias.describe("hi")', 'function replace(){alias=new Other()}']) {
    const bad = local(use)
    assert.equal(bad.nominate(bad.declarations.get('alias')!) === null, true, use)
  }
})

test('variadic callback annotations defer to a closed explicit receiver only for complete call frames', () => {
  const local = (use: string) =>
    inspect(`function read(){
    const callback: (...args:any)=>any = function(this:number){return this+3}
    ${use}
    return callback.apply(4)
  }`)
  const ok = local('callback.call(2);callback.apply(5,[])')
  const binding = ok.declarations.get('callback')!
  const accepted = ok.explicitFrame(binding)
  assert.equal(accepted.value === ok.checker.getTypeAtLocation(binding.initializer!), true)
  assert.ok(accepted.requirements.some((r) => r.intrinsic === 'Function' && r.prototypeKeys?.names?.includes('apply')))
  for (const use of ['const g=callback', 'callback.apply("bad")', 'callback.apply(2,[1])', 'callback.apply(2,[] as any[])', 'callback()']) {
    const bad = local(use)
    assert.equal(bad.explicitFrame(bad.declarations.get('callback')!).value === null, true, use)
  }
})

test('the enclosing return keeps the closed method primitive across the overloaded apply boundary', () => {
  const result = compile({
    rootFileNames: [entry],
    projectFileName: null,
    sourceOverlay: new Map([
      [
        entry,
        `export function read() {
      const method:{(...args:any):any} = function(this:number){return this+3}
      return method.apply(4)
    }
    console.log(read())`
      ]
    ])
  })
  assert.ok(result.source, JSON.stringify(result.refusals.slice(0, 2)))
  assert.doesNotMatch(result.source, /gea::Value/)
})
