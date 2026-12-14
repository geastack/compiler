import assert from 'node:assert/strict'
import test from 'node:test'
import { resolve } from 'node:path'
import ts from 'typescript'
import { compile } from '../../compiler.js'
import { createLayoutTypeResolver } from './structural-layout-type.js'
import { createStructuralTypeTable } from '../model/structural-type-table.js'
import { indexValueFlow } from './flow/value-flow.js'
import { createIdentityTable } from './identities.js'
import { emptyParameterBindingCensus } from './parameter-bindings.js'
import { wholeProgram } from './reachability.js'
import { createStructuralMapper } from './structural.js'
import { attachDeferredIntrinsicProtocolLedger, createDeferredIntrinsicProtocolLedger } from './deferred-intrinsic-protocols.js'

test('a shaped property read does not inspect a union arm whose layout is still open', () => {
  const entry = resolve('test/fixtures/structural-layout-type.ts')
  const options: ts.CompilerOptions = { target: ts.ScriptTarget.ES2022, strict: true, types: [] }
  const host = ts.createCompilerHost(options)
  const original = host.getSourceFile.bind(host)
  host.getSourceFile = (name, version, ...rest) =>
    resolve(name) === entry
      ? ts.createSourceFile(
          name,
          `
          export {};
          interface Recursive { next: Recursive; payload: any; }
          declare const receiver: Recursive | { payload: string };
          receiver.payload;
        `,
          version,
          true
        )
      : original(name, version, ...rest)
  const program = ts.createProgram([entry], options, host)
  const checker = program.getTypeChecker()
  const file = program.getSourceFile(entry)!
  const declaration = file.statements.find(ts.isInterfaceDeclaration)!
  const statement = file.statements.find(ts.isExpressionStatement)!
  const read = statement.expression
  assert.ok(ts.isPropertyAccessExpression(read))
  const table = createStructuralTypeTable()
  const identities = createIdentityTable(program, checker)
  const owner = identities.declarationIdOf(declaration)
  // This is the named arm's reservation while a recursive layout is on
  // the stack. The receiver union itself is complete and can cite it.
  const anchor = table.anchor(`declared:${owner}:`).id
  const mapper = createStructuralMapper(checker, identities, table)
  const union = table.get(mapper.typeAt(read.expression)).shape
  assert.ok(union.kind === 'union' && union.members.includes(anchor))
  assert.equal(table.isOpen(anchor), true)
  assert.deepEqual(table.get(mapper.typeAt(read)).shape, { kind: 'primitive', primitive: 'any' })
})

test('a non-strict-null parameter shares its mutable storage carrier with its calling convention', () => {
  const entry = resolve('test/fixtures/sloppy-parameter-abi.js')
  const result = compile({
    rootFileNames: [entry],
    projectFileName: resolve('test/runtime/native-callable-readonly-set-sloppy.tsconfig.json'),
    sourceOverlay: new Map([
      [
        entry,
        `export {};
      /** @param {number} value */
      function render(value) {
        if (value < 0) value = null;
        return value === null ? 0 : value;
      }
      console.log(String(render(-1)));`
      ]
    ])
  })
  assert.ok(result.certificate)
})

test('a late native parameter proof supplies the same entry type as the callable ABI', () => {
  const entry = resolve('test/fixtures/structural-layout-type.js')
  const options: ts.CompilerOptions = { target: ts.ScriptTarget.ES2022, strict: true, allowJs: true, types: [] }
  const host = ts.createCompilerHost(options)
  const original = host.getSourceFile.bind(host)
  const source = `
    export {};
    class Child { constructor() { this.label = 'Counter'; } }
    function mount(name, child) { return child; }
    const actual = Math.random() > 0.5 ? new Child() : null;
    mount('child', actual);
    const bound = mount.bind(null, 'child');
  `
  host.getSourceFile = (name, version, ...rest) =>
    resolve(name) === entry ? ts.createSourceFile(name, source, version, true) : original(name, version, ...rest)
  const program = ts.createProgram([entry], options, host)
  const checker = program.getTypeChecker()
  const file = program.getSourceFile(entry)!
  const owner = file.statements.find(ts.isFunctionDeclaration)!
  const parameter = owner.parameters[1]!
  const read = (owner.body!.statements[0] as ts.ReturnStatement).expression!
  const actual = file.statements.find(ts.isVariableStatement)!.declarationList.declarations[0]!
  const bound = checker.getTypeAtLocation(actual)
  const flow = indexValueFlow(checker, [file], wholeProgram)
  let bindIntact = true
  const ledger = createDeferredIntrinsicProtocolLedger((requirement) => bindIntact || requirement.intrinsic !== 'Function')
  attachDeferredIntrinsicProtocolLedger(flow, ledger)
  const boundCell = file.statements.filter(ts.isVariableStatement)[1]!.declarationList.declarations[0]!
  const bind = boundCell.initializer!
  const table = createStructuralTypeTable()
  let settled = false
  const parameters = {
    ...emptyParameterBindingCensus,
    typeAt: (node: ts.Node) => (settled && (node === parameter || node === read) ? bound : null)
  }
  const mapper = createStructuralMapper(
    checker,
    createIdentityTable(program, checker),
    table,
    undefined,
    undefined,
    parameters,
    undefined,
    undefined,
    undefined,
    flow,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    (work) => ledger.capture(work).value
  )
  const early = mapper.typeAt(parameter)
  assert.deepEqual(table.get(early).shape, { kind: 'primitive', primitive: 'any' })
  assert.equal(mapper.typeAt(read), early)
  settled = true
  const callable = table.get(mapper.valueTypeAt(owner)).shape
  assert.equal(callable.kind, 'signature')
  if (callable.kind !== 'signature') return
  const slot = callable.call[0]!.parameters[1]!
  assert.notEqual(slot.type, early)
  assert.equal(slot.type, slot.slot)
  assert.equal(mapper.typeAt(parameter), slot.type)
  assert.equal(mapper.typeAt(read), slot.type)
  const result = mapper.boundCallResultAt(bind)
  assert.ok(result)
  const shape = table.get(result).shape
  assert.ok(shape.kind === 'signature')
  assert.equal(shape.call[0]!.parameters[0]!.slot, slot.slot)
  assert.equal(mapper.typeAt(boundCell), result)
  bindIntact = false
  const rejected = mapper.boundCallResultAt(bind)
  assert.ok(rejected)
  assert.notEqual(rejected, result)
})

const inspect = (source: string) => {
  const entry = resolve('test/fixtures/structural-layout-type.ts')
  const options: ts.CompilerOptions = { target: ts.ScriptTarget.ES2022, strict: true, types: [] }
  const host = ts.createCompilerHost(options)
  const original = host.getSourceFile.bind(host)
  host.getSourceFile = (name, version, ...rest) =>
    resolve(name) === entry ? ts.createSourceFile(name, source, version, true) : original(name, version, ...rest)
  const program = ts.createProgram([entry], options, host)
  const checker = program.getTypeChecker()
  const file = program.getSourceFile(entry)!
  const layout = createLayoutTypeResolver(checker)
  const receivers = new Map<string, ts.Expression>()
  const declarations = new Map<string, ts.VariableDeclaration>()
  const visit = (node: ts.Node): void => {
    if (ts.isPropertyAccessExpression(node)) receivers.set(node.getText(file), node.expression)
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)) declarations.set(node.name.text, node)
    ts.forEachChild(node, visit)
  }
  visit(file)
  return { checker, layout, receivers, declarations }
}

test('later document reads cannot replace an earlier Array.isArray view of a stated binding', () => {
  const { checker, layout, receivers } = inspect(`
    interface Doc { [key: string]: any }
    function parameter(hint?: string | Doc) {
      if (Array.isArray(hint)) hint.forEach(() => {});
      else if (hint != null && typeof hint === 'object') for (const key in hint) hint[key];
    }
    declare const incoming: string | Doc;
    let local: string | Doc = incoming;
    if (Array.isArray(local)) local.forEach(() => {});
    else if (typeof local === 'object') for (const key in local) local[key];
  `)
  for (const text of ['hint.forEach', 'local.forEach']) {
    const receiver = receivers.get(text)
    assert.ok(receiver, text)
    const raw = checker.getTypeAtLocation(receiver)
    assert.equal(checker.isArrayType(raw), true, text)
    assert.equal(layout(receiver) === raw, true, text)
  }
})

test('only an inferred empty array binding settles to its later concrete array element', () => {
  const { checker, layout, declarations } = inspect(`
    let values = [];
    values.push(7);
    const settled = values;
    const explicit: any[] = [];
    const explicitRead = explicit;
  `)
  const values = declarations.get('values')!
  const explicit = declarations.get('explicit')!
  // With no collection census, the empty literal has no element evidence.
  // The binding declaration is the evolving placeholder this resolver owns.
  assert.equal(checker.typeToString(layout(values.initializer!)), 'never[]')
  assert.equal(checker.typeToString(layout(values)), 'number[]')
  assert.equal(checker.typeToString(layout(explicit.initializer!)), 'any[]')
})

test('an annotated awaited array chooses element storage only for an authenticated unshared result', () => {
  const { checker, layout, declarations } = inspect(`
    class Source {
      held: any[] = [];
      async fresh(): Promise<any[]> { const values: any[] = []; values.push(1); return values; }
      async shared(): Promise<any[]> { return this.held; }
    }
    async function read(source: Source) {
      const fresh: number[] = await source.fresh();
      const shared: number[] = await source.shared();
      return [fresh, shared];
    }
  `)
  const fresh = declarations.get('fresh')!
  const shared = declarations.get('shared')!
  assert.equal(checker.typeToString(layout(fresh.initializer!)), 'number[]')
  assert.equal(checker.typeToString(layout(shared.initializer!)), 'any[]')
})

test('an open document array branch uses the native checked alias view in the full compiler', () => {
  const result = compile({
    rootFileNames: [resolve('test/runtime/evolving-let-object-literal-hint.runtime.ts')],
    projectFileName: resolve('test/runtime/tsconfig.json'),
    closedScriptScope: true,
    includeIr: true
  })
  assert.equal(result.certification?.certified, true, JSON.stringify(result.certification?.refusals))
  assert.equal(result.emissionRefusals.length, 0, JSON.stringify(result.emissionRefusals))
  assert.equal(result.source !== null, true)
  assert.equal(result.source?.includes('gea::dictionary::aliasedObject'), true)
})

for (const [mode, annotation, write] of [
  ['stated with writes', '/** @param {undefined[] | null} items */', 'items.push(undefined);'],
  ['stated without writes', '/** @param {undefined[] | null} items */', ''],
  ['inferred without writes', '', '']
] as const)
  test(`an assigned empty array shares the nullable parameter element layout (${mode})`, () => {
    const entry = resolve('test/runtime/assigned-empty-array-parameter.runtime.js')
    const result = compile({
      rootFileNames: [entry],
      projectFileName: resolve('test/runtime/tsconfig.json'),
      sourceOverlay: new Map([
        [
          entry,
          `export {};
          const holder = { list: null };
          ${annotation}
          function append(items) {
            if (items !== null) {
              ${write}
              console.log(items.length);
            }
          }
          function store(owner) {
            append(owner.list = []);
            console.log(owner.list.length);
          }
          append(null);
          store(holder);
          console.log(holder.list !== null);`
        ]
      ]),
      closedScriptScope: true
    })
    assert.equal(result.certification?.certified, true, JSON.stringify(result.certification?.refusals))
    assert.equal(result.emissionRefusals.length, 0, JSON.stringify(result.emissionRefusals))
    assert.ok(result.source)
    assert.match(result.source, /gea::makeRef<gea::ArrayObject<gea::Undefined>>\(\)/)
  })

for (const [file, project] of [
  ['array-from-typed-array-local-carrier.runtime.js', 'array-from-typed-array-local-carrier.tsconfig.json'],
  ['await-any-array-into-annotated-binding.runtime.ts', 'tsconfig.json']
] as const)
  test(`the complete native array storage census remains authoritative for ${file}`, () => {
    const result = compile({
      rootFileNames: [resolve('test/runtime', file)],
      projectFileName: resolve('test/runtime', project),
      closedScriptScope: true
    })
    assert.equal(result.certification?.certified, true, JSON.stringify(result.certification?.refusals))
    assert.equal(result.emissionRefusals.length, 0, JSON.stringify(result.emissionRefusals))
    assert.equal(result.source !== null, true)
  })
