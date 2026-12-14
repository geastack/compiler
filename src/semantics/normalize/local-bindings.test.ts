import assert from 'node:assert/strict'
import test from 'node:test'
import { resolve } from 'node:path'
import ts from 'typescript'
import { compile } from '../../compiler.js'
import { attachSourceNativeGlobals } from '../host-declaration-provenance.js'
import { createProgram, defaultCompilerOptions } from '../program.js'
import { emptyCollectionBindingCensus } from './collection-bindings.js'
import { indexValueFlow } from './flow/value-flow.js'
import { attachDeferredIntrinsicProtocolLedger, createDeferredIntrinsicProtocolLedger } from './deferred-intrinsic-protocols.js'
import { censusLocalBindings } from './local-bindings.js'
import { emptyObjectBagCensus } from './object-bag-bindings.js'
import { emptyParameterBindingCensus } from './parameter-bindings.js'
import { wholeProgram } from './reachability.js'

test('a chained null initializer shares a native cell with a later for-in assignment', () => {
  const entry = resolve('test/fixtures/binding-composition.js')
  const result = compile({
    rootFileNames: [entry],
    projectFileName: null,
    javaScriptSources: true,
    sourceOverlay: new Map([
      [
        entry,
        `// @ts-nocheck
export {};
function render(selector, attrs) {
  switch (selector) {
    case 'choice': var other, key = (other = null); return key;
  }
  for (key in attrs) console.log(key);
  return null;
}
render(Math.random() > 0.1 ? 'other' : 'choice', {first: 1, second: 2});
`
      ]
    ])
  })
  assert.ok(result.diagnostics.clean, JSON.stringify(result.diagnostics.diagnostics))
  assert.ok(result.source, JSON.stringify([...result.refusals, ...result.emissionRefusals]))
})

test('complete for-in writes widen a concrete checker seed without changing the loop key', () => {
  const entry = resolve('test/fixtures/binding-composition.js')
  const check = (extra: string) => {
    const { checker, program } = createProgram({
      rootFileNames: [entry],
      projectFileName: null,
      options: { ...defaultCompilerOptions, strictNullChecks: true, types: [] },
      sourceOverlay: new Map([
        [
          entry,
          `export {};
        function visit(attrs) {
          var key = false;
          key = null;
          for (key in attrs) console.log(key);
          ${extra}
        }
        visit({name: 1});`
        ]
      ])
    })
    const file = program.getSourceFile(entry)!
    const body = file.statements.find(ts.isFunctionDeclaration)!.body!
    const declaration = body.statements.find(ts.isVariableStatement)!.declarationList.declarations[0]!
    const loop = body.statements.find(ts.isForInStatement)!
    const flow = indexValueFlow(checker, [file], wholeProgram)
    attachDeferredIntrinsicProtocolLedger(flow, createDeferredIntrinsicProtocolLedger())
    const locals = censusLocalBindings(checker, [file], wholeProgram, emptyParameterBindingCensus, emptyCollectionBindingCensus, flow)
    const storage = locals.preferredTypeAt(declaration)
    const head = locals.preferredTypeAt(loop.initializer)
    return [storage && checker.typeToString(storage), head && checker.typeToString(head)]
  }
  assert.deepEqual(check(''), ['string | false | null', 'string | false | null'])
  assert.deepEqual(check('key = opaque();'), [null, null])
})

test('a closed initializer sizes a reused local before its later callable write', () => {
  const entry = resolve('test/fixtures/field-silent-write/holder.js')
  const check = (extra: string, value = '1') => {
    const { checker, program } = createProgram({
      rootFileNames: [entry],
      projectFileName: null,
      options: { ...defaultCompilerOptions, types: [] },
      sourceOverlay: new Map([
        [
          entry,
          `export {};
          function take(holder) {
            var value = holder.lanes;
            console.log(${value === '1' ? 'value & 1' : 'value?.lane'});
            value = () => 1;
            console.log(value());
          }
          take({ lanes: ${value} });
          ${extra}`
        ]
      ])
    })
    const file = program.getSourceFile(entry)!
    const declaration = file.statements.find(ts.isFunctionDeclaration)!.body!.statements.find(ts.isVariableStatement)!.declarationList
      .declarations[0]!
    const flow = indexValueFlow(checker, [file], wholeProgram)
    attachDeferredIntrinsicProtocolLedger(flow, createDeferredIntrinsicProtocolLedger())
    const locals = censusLocalBindings(checker, [file], wholeProgram, emptyParameterBindingCensus, emptyCollectionBindingCensus, flow)
    const initializer = declaration.initializer!
    assert.ok((checker.getTypeAtLocation(initializer).flags & ts.TypeFlags.Any) !== 0)
    const recovered = locals.preferredTypeAt(initializer)
    return recovered ? checker.typeToString(recovered) : null
  }
  assert.equal(check(''), '1')
  assert.equal(check('take(unknown());'), null)
  const record = check('take({ lanes: null });', '{ lane: 1 }')
  assert.match(record ?? '', /lane: number/)
  assert.match(record ?? '', /null/)
})

test('a closed module cursor joins its constructor and both absent values across recursive writes', () => {
  const entry = resolve('test/fixtures/field-silent-write/holder.js')
  for (const opaque of [false, true]) {
    const { checker, program } = createProgram({
      rootFileNames: [entry],
      projectFileName: null,
      options: { ...defaultCompilerOptions, strictNullChecks: true, types: [] },
      sourceOverlay: new Map([
        [
          entry,
          `
        export {};
        class Cell { constructor(child) { this.child = child; } }
        let cursor = null;
        function walk(seed) {
          cursor = seed;
          while (null !== cursor) {
            if (cursor === void 0) break;
            const pending = cursor;
            cursor = pending.child;
          }
        }
        walk(new Cell(new Cell(null)));
        walk(new Cell(void 0));
        ${opaque ? 'walk(unknown());' : ''}
      `
        ]
      ])
    })
    const file = program.getSourceFile(entry)!
    const declaration = file.statements.find(ts.isVariableStatement)!.declarationList.declarations[0]!
    const flow = indexValueFlow(checker, [file], wholeProgram)
    attachDeferredIntrinsicProtocolLedger(flow, createDeferredIntrinsicProtocolLedger())
    const locals = censusLocalBindings(checker, [file], wholeProgram, emptyParameterBindingCensus, emptyCollectionBindingCensus, flow)
    const type = locals.preferredTypeAt(declaration)
    if (opaque) assert.equal(type, null)
    else {
      assert.ok(type?.isUnion())
      assert.deepEqual(new Set(type.types.map((arm) => checker.typeToString(arm))), new Set(['Cell', 'null', 'undefined']))
    }
  }
})

test('a reused local property initializer retains only authenticated native carriers', () => {
  const entry = resolve('test/fixtures/field-silent-write/holder.js')
  const hostFile = resolve('test/fixtures/field-silent-write/host.d.ts')
  const check = (origin: string, extra = '', point = 'initializer', bypass = false) => {
    const { checker, program } = createProgram({
      rootFileNames: [entry, hostFile],
      projectFileName: null,
      options: { ...defaultCompilerOptions, strictNullChecks: true, types: [] },
      sourceOverlay: new Map([
        [
          entry,
          `
          export {};
          function take(holder, okay) {
            ${bypass ? 'if (Math.random() > 0.1) { var instance = holder.stateNode; }' : 'var instance = holder.stateNode;'}
            okay ? ((instance.onclick = noop), (instance = !0)) : (instance = !1);
            void instance.onclick;
            return instance;
          }
          function noop() {}
          take({stateNode: ${origin}}, true);
          ${extra}
        `
        ],
        [
          hostFile,
          `
          interface NativeNode { readonly marker: string }
          declare const nativeHost: {
            /** @gea-host-fresh-ordinary-result */
            create(): NativeNode;
            /** @gea-host-read-ordinary-or-null */
            readonly node: NativeNode | null;
          };
          declare function opaque(): unknown;
        `
        ]
      ])
    })
    const file = program.getSourceFile(entry)!
    let initializer: ts.Expression | null = null
    const receivers: ts.Expression[] = []
    const visit = (node: ts.Node): void => {
      if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === 'instance')
        initializer = node.initializer ?? null
      if (ts.isPropertyAccessExpression(node) && node.name.text === 'onclick') receivers.push(node.expression)
      ts.forEachChild(node, visit)
    }
    visit(file.statements.find(ts.isFunctionDeclaration)!)
    assert.ok(initializer && receivers.length === 2)
    const flow = indexValueFlow(checker, [file], wholeProgram)
    const ledger = createDeferredIntrinsicProtocolLedger()
    attachDeferredIntrinsicProtocolLedger(flow, ledger)
    attachSourceNativeGlobals(
      flow,
      new Map([
        ['nativeHost', { declarationName: 'nativeHost', declarationFileName: hostFile, resultsInitiallyClosedPropertySurface: ['create'] }]
      ])
    )
    const locals = censusLocalBindings(checker, [file], wholeProgram, emptyParameterBindingCensus, emptyCollectionBindingCensus, flow)
    assert.ok((checker.getTypeAtLocation(initializer).flags & ts.TypeFlags.Any) !== 0)
    const preferred = locals.preferredTypeAt(point === 'initializer' ? initializer : receivers[point === 'before' ? 0 : 1]!)
    return preferred ? checker.typeToString(preferred) : null
  }
  assert.equal(check('nativeHost.create()'), 'NativeNode')
  assert.equal(check('nativeHost.node'), 'NativeNode | null')
  assert.equal(check('nativeHost.create()', '', 'before'), 'NativeNode')
  assert.equal(check('nativeHost.create()', '', 'after'), null)
  assert.equal(check('nativeHost.create()', '', 'before', true), null)
  assert.equal(check('nativeHost.create()', 'take({stateNode: opaque()}, false);'), null)
})

test('a later property snapshot contributes its constructed object to a reused local', () => {
  const entry = resolve('test/fixtures/field-silent-write/holder.js')
  const { checker, program } = createProgram({
    rootFileNames: [entry],
    projectFileName: null,
    options: { ...defaultCompilerOptions, types: [] },
    sourceOverlay: new Map([
      [
        entry,
        `export {};
        class Child { parent = null; }
        function take(holder) {
          var value = holder.tag;
          console.log(value & 1);
          value = holder.child;
          if (value !== null) console.log(value.parent);
        }
        take({ tag: 1, child: new Child() });
        take({ tag: 2, child: null });`
      ]
    ])
  })
  const file = program.getSourceFile(entry)!
  const body = file.statements.find(ts.isFunctionDeclaration)!.body!
  const statement = body.statements[2]!
  assert.ok(ts.isExpressionStatement(statement) && ts.isBinaryExpression(statement.expression))
  const propertyRead = statement.expression.right
  assert.ok((checker.getTypeAtLocation(propertyRead).flags & ts.TypeFlags.Any) !== 0)
  const flow = indexValueFlow(checker, [file], wholeProgram)
  attachDeferredIntrinsicProtocolLedger(flow, createDeferredIntrinsicProtocolLedger())
  const locals = censusLocalBindings(checker, [file], wholeProgram, emptyParameterBindingCensus, emptyCollectionBindingCensus, flow)
  const snapshot = locals.preferredTypeAt(propertyRead)
  assert.ok(snapshot)
  assert.equal(checker.typeToString(snapshot), 'Child | null')
})

test('silent local writes preserve a prior dynamic carrier while fully typed writes can refine it', () => {
  const entry = resolve('test/fixtures/field-silent-write/holder.js')
  const { checker, program } = createProgram({
    rootFileNames: [entry],
    projectFileName: null,
    options: { ...defaultCompilerOptions, types: [] },
    sourceOverlay: new Map([
      [
        entry,
        `
        function explain(read) {
          let uncertain = null;
          uncertain = read();
          let certain = 1;
          certain = 2;
          return [uncertain, certain];
        }
        explain(() => 3);
      `
      ]
    ])
  })
  const file = program.getSourceFile(entry)!
  const body = file.statements.find(ts.isFunctionDeclaration)!.body!
  const [uncertain, certain] = body.statements.filter(ts.isVariableStatement).map((statement) => statement.declarationList.declarations[0]!)
  const flow = indexValueFlow(checker, [file], wholeProgram)
  const prior = {
    ...emptyParameterBindingCensus,
    typeAt: (node: ts.Node) => (node === uncertain || node === certain ? checker.getAnyType() : null)
  }
  const locals = censusLocalBindings(
    checker,
    [file],
    wholeProgram,
    emptyParameterBindingCensus,
    emptyCollectionBindingCensus,
    flow,
    emptyObjectBagCensus,
    prior
  )
  assert.equal(locals.bindingTypeAt(uncertain!), checker.getAnyType())
  assert.equal(locals.bindingTypeAt(certain!) ?? checker.getTypeAtLocation(certain!.name), checker.getNumberType())
})

test('an allocated empty holder and a later class object occupy distinct local carrier arms', () => {
  const entry = resolve('test/fixtures/field-silent-write/holder.js')
  const { checker, program } = createProgram({
    rootFileNames: [entry],
    projectFileName: null,
    options: { ...defaultCompilerOptions, types: [] },
    sourceOverlay: new Map([
      [
        entry,
        `
        class Style { setProperty() {} }
        let style = {};
        if (Date.now() > 0) style = new Style();
        console.log('setProperty' in style);
      `
      ]
    ])
  })
  const file = program.getSourceFile(entry)!
  const binding = file.statements.find(ts.isVariableStatement)!.declarationList.declarations[0]!
  const flow = indexValueFlow(checker, [file], wholeProgram)
  const locals = censusLocalBindings(checker, [file], wholeProgram, emptyParameterBindingCensus, emptyCollectionBindingCensus, flow)
  assert.equal(checker.typeToString(checker.getTypeAtLocation(binding)), '{}')
  assert.deepEqual(
    locals.unionArmsAt(binding)?.map((arm) => checker.typeToString(arm)),
    ['{}', 'Style']
  )
})
